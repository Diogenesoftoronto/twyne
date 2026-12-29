"""Fit the weights that tell one confusable word from another.

confuse.py <contexts folder> <part> <parts>        fits every <parts>th set
confuse.py <contexts folder> <part> <parts> bars   sets the bars again, with the weights as they are
confuse.py <contexts folder> join                  writes `fitted/confuse.bin`

One softmax for each set, over what the three words either side mean and can be
and what the sentence is about. How far ahead another word must be is set on
held-out text that had an editor (Wikipedia, Project Gutenberg): the web's own
slips would count as right uses and push the bar too high.

A right use may be questioned only as often as the slip itself is likely. Where
*breathe* is meant, *breath* is sometimes written; *sew* is hardly ever meant at
all, so *so* is hardly ever questioned. SLIPS says how many times the other word
is written wrongly among all the times it is meant, less what we would miss and
with two or three true marks wanted for each false one.
"""
import os, struct, sys, time
import numpy as np
from scipy.optimize import minimize
from sources import *
from tags import *

DIM, COUNT, PLACES = 96, len(TAGS), 6
NEAR = DIM + COUNT
NUMBERS = PLACES * NEAR + DIM
KIND = np.dtype([("set", "<u2"), ("word", "u1"), ("text", "u1"), ("near", "<u4", 6), ("mean", "i1", DIM)])
# For words that everybody mixes up, for others that sound alike, and for a slip
# of the finger; and the largest share of right uses that may be questioned.
SLIPS = {"!": 2.5e-3, "": 2.5e-3, "~": 5e-5}
MOST = {"!": 0.01, "": 0.01, "~": 0.0015}
# Written, meant: slips that hardly anyone makes, though the two words share a set.
SELDOM = {"two to", "two too", "too two", "to two", "know no", "buy by", "by bye", "buy bye", "bye buy", "through thought", "thought through"}
TEXTS = ["c4", "wiki", "gut"]


def sets():
    out, seen = [], set()
    for line in authored("confusables.txt"):
        words, _, note = line.partition(" | ")
        slip = words[0] if words[:2] in ("~ ", "! ") else ""
        words = words.removeprefix("~ ").removeprefix("! ").split()
        if tuple(sorted(words)) in seen:
            continue
        seen.add(tuple(sorted(words)))
        out.append((slip, words, note.strip()))
    return out


def fit(X, y, k, decay=3e-5, steps=45):
    n = len(y)
    share = np.bincount(y, minlength=k) / n
    weight = (1 / (k * np.maximum(share, 0.02)))[y].astype(np.float32)
    F = X.shape[1]
    Y = np.zeros((n, k), np.float32)
    Y[np.arange(n), y] = 1

    def loss(v):
        v = v.astype(np.float32)
        W, b = v[:F * k].reshape(F, k), v[F * k:]
        P = X @ W + b
        P -= P.max(1, keepdims=True)
        P = np.exp(P)
        P /= P.sum(1, keepdims=True)
        value = -(weight * np.log(np.maximum((P * Y).sum(1), 1e-9))).mean() + decay * (W * W).sum()
        E = (P - Y) * weight[:, None] / n
        return float(value), np.concatenate([(X.T @ E + 2 * decay * W).ravel(), E.sum(0)]).astype(np.float64)

    v = minimize(loss, np.zeros(F * k + k), jac=True, method="L-BFGS-B", options=dict(maxiter=steps, maxcor=8)).x
    return v[:F * k].reshape(F, k).astype(np.float32), v[F * k:].astype(np.float32)


def bar(lead, rate):
    """The lead that only `rate` of the right uses goes beyond.

    Beyond the uses at hand the tail is taken to fall away evenly, at the speed
    it has over its furthest fiftieth.
    """
    lead = np.sort(lead)[::-1]
    n = len(lead)
    if n * rate >= 20:
        return float(lead[int(n * rate)])
    k = min(max(20, n // 50), n - 1)
    past = max(float((lead[:k] - lead[k]).mean()), 12.0)
    return float(lead[k]) + past * float(np.log(k / n / rate))


def load(folder):
    """All the texts' uses as one table, and what is told about each word."""
    vectors, shares, uses, rows = [], [], [], 0
    for t in TEXTS:
        vector = np.fromfile(os.path.join(folder, t, "rows.vector"), np.int8).reshape(-1, DIM)
        vectors.append(vector)
        shares.append(np.fromfile(os.path.join(folder, t, "rows.share"), np.uint8).reshape(-1, COUNT))
        uses.append((np.memmap(os.path.join(folder, t, "contexts.bin"), KIND, "r"), rows))
        rows += len(vector)
    told = np.concatenate([np.concatenate(vectors), np.concatenate(shares).astype(np.int8)], 1)
    return told, uses


def main():
    folder = sys.argv[1]
    told, uses = load(folder)
    kinds = [np.array(u["set"]) for u, _ in uses]
    often = {}
    for line in open(os.path.join(ROOT, "fitted/lexicon.tsv")):
        f = line.split("\t")
        often[f[0]] = 2 ** (int(f[4]) / 10) / 247e6
    part, parts = int(sys.argv[2]), int(sys.argv[3])
    again = sys.argv[4:] == ["bars"]
    out = {}
    before = {}
    if again:
        for name in sorted(os.listdir(folder)):
            if name.startswith("fit.") and name.endswith(".npz"):
                before.update(np.load(os.path.join(folder, name)))
    began = time.time()
    for s, (slip, words, _) in enumerate(sets()):
        if s % parts != part:
            continue
        k = len(words)
        rng = np.random.default_rng(s)
        near, about, y, text = [], [], [], []
        for t, (u, first) in enumerate(uses):
            rows = u[np.flatnonzero(kinds[t] == s)]
            near.append(rows["near"].astype(np.int64) + first)
            about.append(rows["mean"])
            y.append(rows["word"].astype(np.int64))
            text.append(np.full(len(rows), t))
        near, about, y, text = (np.concatenate(v) for v in (near, about, y, text))
        order = rng.permutation(len(y))
        near, about, y, text = near[order], about[order], y[order], text[order]
        # a third of the edited texts is kept back, all of it if words are few
        held = (text > 0) & (np.arange(len(y)) % 3 == 0)
        unit = 64 / np.log(2)
        if again:
            near, about = near[held], about[held]
        X = np.concatenate([told[near].reshape(len(near), -1), about], 1).astype(np.float32) / 127
        if again:
            W, b = before[f"W{s}"] * 127 / unit, before[f"b{s}"] / unit
            S = (X @ W + b) * unit
        else:
            W, b = fit(X[~held], y[~held], k)
            S = (X[held] @ W + b) * unit
        gold = y[held]
        margins = np.full((4, 4), 32767)
        found = np.zeros((4, 4))
        told_of = []
        for a in range(k):
            for c in range(k):
                if a == c:
                    continue
                rate = min(MOST[slip], SLIPS[slip] * often[words[c]] / max(often[words[a]], 1e-9))
                if f"{words[a]} {words[c]}" in SELDOM:
                    rate /= 10
                right, wrong = S[gold == a], S[gold == c]
                if len(right) < 30 or len(wrong) < 30:
                    continue
                # `a` was written and is right: how far ahead does `c` get anyway?
                margins[a, c] = int(np.clip(np.ceil(max(bar(right[:, c] - right[:, a], rate), 0) + 8), 1, 32766))
                # `c` was meant and `a` was written: how many are caught?
                found[a, c] = ((wrong[:, c] - wrong[:, a]) > margins[a, c]).mean()
                told_of.append(f"{words[a]} for {words[c]} {found[a, c]:.0%}")
        out[f"W{s}"], out[f"b{s}"], out[f"m{s}"], out[f"r{s}"] = W * unit / 127, b * unit, margins, found
        right = (S.argmax(1) == gold).mean() if len(gold) else 0
        print(f"{s} {' '.join(words)}: {len(y)} uses, {right:.1%} right; {', '.join(told_of)}", flush=True)
    np.savez(os.path.join(folder, f"fit.{part}.npz"), **out)
    print(f"{time.time() - began:.0f} s")


def join():
    folder = sys.argv[1]
    got = {}
    for name in sorted(os.listdir(folder)):
        if name.startswith("fit.") and name.endswith(".npz"):
            got.update(np.load(os.path.join(folder, name)))
    names, weights, margins = [], b"", b""
    kept, dropped = 0, []
    for s, (slip, words, _) in enumerate(sets()):
        W, b, m, found = got[f"W{s}"], got[f"b{s}"], got[f"m{s}"], got[f"r{s}"]
        # a pair that catches next to nothing is not worth its false alarms
        m = np.where(found < 0.05, 32767, m)
        if (m == 32767).all():
            dropped.append(" ".join(words))
            m = np.full((4, 4), 32767)
            names.append("")
            margins += m.astype("<u2").tobytes()
            continue
        names.append(" ".join(words))
        kept += 1
        margins += m.astype("<u2").tobytes()
        for c in range(len(words)):
            w = W[:, c]
            top = max(np.abs(w).max(), 1e-6)
            q = np.clip(np.round(w / top * 127), -127, 127).astype(np.int8)
            weights += struct.pack("<ii", int(round(top / 127 * (1 << 20))), int(round(b[c]))) + q.tobytes()
    with open(os.path.join(ROOT, "fitted/confuse.txt"), "w") as f:
        f.write("\n".join(names) + "\n")
    with open(os.path.join(ROOT, "fitted/confuse.bin"), "wb") as f:
        f.write(struct.pack("<II", len(names), len(weights)))
        f.write(margins)
        f.write(weights)
    print(kept, "sets kept,", len(weights), "bytes; dropped:", "; ".join(dropped))


if __name__ == "__main__":
    join() if sys.argv[2] == "join" else main()
