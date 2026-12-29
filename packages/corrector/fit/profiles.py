"""What parts of speech each word can be, and how often it is each.

Counts from labelled text, eased towards what the dictionaries and the word's
last letters suggest when the text has seen little of it. A profile holds
-12 log2 p for each tag; words that behave alike share one.
"""
import collections, os, struct, sys
import numpy as np
from sources import *
from tags import *

OWN, SHARED = 2200, 1800
np.random.seed(5)


def main():
    tally = sys.argv[1]
    counts = collections.defaultdict(lambda: np.zeros(WORDS))
    ends = collections.defaultdict(lambda: np.zeros(WORDS))
    for line in open(tally, encoding="utf8"):
        word, ending, tags = line.rstrip("\n").split("\t")
        row = np.zeros(WORDS)
        for item in tags.split():
            t, n = item.rsplit(":", 1)
            if ID[t] < WORDS:
                row[ID[t]] += int(n)
        if word[0] in "~^":
            ends[word] += row
        elif ending == "0":
            counts[word] += row

    rows = [l.rstrip("\n").split("\t") for l in open(os.path.join(ROOT, "fitted/lexicon.tsv"), encoding="utf8")]
    rows.sort(key=lambda r: r[0].encode())
    parts = wordnet()
    forms = collections.defaultdict(set)
    for line in open(os.path.join(ROOT, "fitted/forms.tsv"), encoding="utf8"):
        kind, *f = line.rstrip("\n").split("\t")
        if kind == "v":
            for w, t in zip(f, (("VB", "VBP"), ("VBZ",), ("VBD",), ("VBN",), ("VBG",))):
                forms[w] |= set(t)
        elif kind == "n":
            forms[f[0]].add("NN")
            forms[f[1]].add("NNS")
        elif kind == "a":
            forms[f[1]].add("JJR")
            forms[f[2]].add("JJS")

    # What words with these last letters turn out to be, one vote a word.
    votes = collections.defaultdict(lambda: np.zeros(WORDS))
    for w, c in counts.items():
        n = c.sum()
        if 1 <= n <= 40 and w.isalpha():
            for size in range(0, 5):
                votes[w[len(w) - size:]] += c / n

    def by_ending(w):
        p = votes[""] / votes[""].sum()
        for size in range(1, 5):
            v = votes.get(w[len(w) - size:]) if len(w) > size else None
            if v is None:
                break
            p = (v + 6 * p) / (v.sum() + 6)
        return p

    shares = dict(NN=4, NNS=4, VB=1.6, VBP=0.9, VBZ=1.2, VBD=2, VBN=2, VBG=3, JJ=3, RB=3, JJR=3, JJS=3)
    P = np.zeros((len(rows), WORDS))
    for i, (w, shown, level, kinds, frequency, sound) in enumerate(rows):
        prior = np.zeros(WORDS)
        if "w" in kinds:
            for t in forms.get(w, ()):
                prior[ID[t]] += shares[t]
            wn = parts.get(w, ())
            if "a" in wn:
                prior[ID["JJ"]] += 3
            if "r" in wn:
                prior[ID["RB"]] += 3
            if "n" in wn and "NN" not in forms.get(w, ()) and "NNS" not in forms.get(w, ()):
                prior[ID["NNS" if w.endswith("s") and not w.endswith(("ss", "us", "is")) else "NN"]] += 3
            e = by_ending(w)
            prior = prior / prior.sum() * 0.93 + 0.07 * e if prior.sum() else e
        if "n" in kinds or "a" in kinds:
            name = np.zeros(WORDS)
            name[ID["NNP"]] = 0.93
            name[ID["NNPS" if w.endswith("s") else "NN"]] += 0.04
            name[ID["JJ"]] += 0.03
            prior = name if "w" not in kinds else 0.75 * prior + 0.25 * name
        c = counts.get(w)
        ease = 3.0
        P[i] = prior if c is None else (c + ease * prior) / (c.sum() + ease)
    # A tag the text has never once shown for a word it has seen often is out.
    L = np.where(P > 0, np.minimum(255, np.round(-12 * np.log2(np.maximum(P, 1e-9)))), 255).astype(np.int32)

    seen = np.array([counts[r[0]].sum() if r[0] in counts else 0 for r in rows])
    order = np.argsort(-seen, kind="stable")
    alone, rest = order[:OWN], order[OWN:]
    table = {}
    ids = np.zeros(len(rows), np.int64)
    for i in alone:
        ids[i] = table.setdefault(tuple(L[i]), len(table))
    # The rest share: a few rounds of k-means over square roots of probabilities.
    X = np.sqrt(P[rest]).astype(np.float32)
    centres = X[np.random.choice(len(X), SHARED, replace=False, p=(seen[rest] + 0.2) / (seen[rest] + 0.2).sum())]
    weight = np.log1p(seen[rest]).astype(np.float32) + 0.3
    for _ in range(14):
        near = np.concatenate([(X[a:a + 8192] @ centres.T * 2 - (centres ** 2).sum(1)).argmax(1) for a in range(0, len(X), 8192)])
        for k in range(SHARED):
            m = near == k
            if m.any():
                centres[k] = np.average(X[m], axis=0, weights=weight[m])
    C = centres ** 2
    C /= C.sum(1, keepdims=True)
    LC = np.where(C > 1e-7, np.minimum(255, np.round(-12 * np.log2(np.maximum(C, 1e-9)))), 255).astype(np.int32)
    for i, k in zip(rest, near):
        ids[i] = table.setdefault(tuple(LC[k]), len(table))

    special = []

    def add(p):
        p = np.asarray(p, float)
        p = p / p.sum()
        l = np.where(p > 0, np.minimum(255, np.round(-12 * np.log2(np.maximum(p, 1e-9)))), 255).astype(int)
        return table.setdefault(tuple(l), len(table))

    make = lambda **k: [k.get(t.replace("$", "_"), 0) for t in TAGS[:WORDS]]
    unknown = [("", add(by_ending("")))]
    settled = {}
    for w, v in sorted(ends.items(), key=lambda e: (len(e[0]), e[0])):
        if v.sum() >= 25:
            # a class the text shows, eased by the words we do know with that ending
            if w[0] == "~":
                p = (v + 12 * by_ending(w[1:])) / (v.sum() + 12)
            else:
                p = v / v.sum()
            shorter = settled.get(w[0] + w[2:]) if len(w) > 2 else None
            if shorter is not None and (p * np.log2(np.maximum(p, 1e-9) / np.maximum(shorter, 1e-6))).sum() < 0.08:
                settled[w] = shorter
                continue
            settled[w] = p
            unknown.append((w, add(p)))
    unknown.append(("^", add(make(NNP=90, NNPS=3, NN=4, NNS=1, JJ=2))))
    names = dict(number=make(CD=96, NN=1, NNS=1.5, JJ=1.5), mixed=make(NN=45, NNP=35, CD=12, JJ=8), foreign=make(FW=60, NNP=30, NN=10),
                 noun_s=make(NPS=94, NVC=6), pronoun_s=make(PRV=97, NPS=3), plural=make(NPS=100), noun_verb=make(NVC=100), pronoun_verb=make(PRV=100), old_ed=make(VBD=60, VBN=40))
    special = [(k, add(v)) for k, v in names.items()]

    keys = sorted(table, key=table.get)
    with open(os.path.join(ROOT, "fitted/profiles.bin"), "wb") as f:
        f.write(struct.pack("<II", len(rows), len(keys)))
        f.write(ids.astype("<u2").tobytes())
        f.write(np.array(keys, np.uint8).tobytes())
    with open(os.path.join(ROOT, "fitted/unknown.tsv"), "w", encoding="utf8") as f:
        for w, i in unknown[:1] + sorted(unknown[1:], key=lambda x: x[0].encode()):
            f.write(f"{w or '~'}\t{i}\n")
        for k, i in special:
            f.write(f"={k}\t{i}\n")
    # how much the sharing costs, in bits a word
    Q = 2.0 ** (-np.array(keys)[ids] / 12)
    kl = (P * np.log2(np.maximum(P, 1e-9) / np.maximum(Q, 1e-9))).sum(1)
    print(len(keys), "profiles;", "cost by use", round(float((kl * seen).sum() / seen.sum()), 4), "by word", round(float(kl.mean()), 4), "unknown classes", len(unknown))


main()
