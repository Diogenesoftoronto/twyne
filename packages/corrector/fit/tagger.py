"""Fit the tagger's weights: a softmax over the tags each word can have.

tagger.py <features folder> [passes]. Writes `fitted/tagger.bin`.
"""
import os, sys, time
import numpy as np
from sources import *
from tags import *

DIM, SHAPES = 96, 16
COUNT = len(TAGS)
TELLS = DIM + COUNT + SHAPES
CANNOT, EDGE = 118, 8
BIT = np.log(2)


class Features:
    def __init__(self, folder):
        read = lambda name, kind: np.fromfile(os.path.join(folder, name), kind)
        self.vector = read("rows.vector", np.int8).reshape(-1, DIM)
        self.share = read("rows.share", np.uint8).reshape(-1, COUNT)
        self.prior = read("rows.prior", np.uint8).reshape(-1, WORDS)
        self.row = read("tokens.row", "<u4").astype(np.int64)
        self.shape = read("tokens.shape", "<u2")
        self.tag = read("tokens.tag", np.uint8)
        first = read("tokens.first", np.uint8)
        self.sentence = np.cumsum(first)
        n = len(self.row)
        # one flat table: what a neighbour of this row tells, without its shape
        self.told = np.concatenate([self.vector.astype(np.float32), self.share.astype(np.float32)], 1) / 127
        bits = (self.shape[:, None] >> np.arange(SHAPES)) & 1
        self.bits = bits.astype(np.float32)
        self.n = n

    def window(self, at):
        """The 5 x 156 numbers around each of these tokens."""
        out = np.zeros((len(at), 5 * TELLS), np.float32)
        for w, o in enumerate((-2, -1, 0, 1, 2)):
            j = at + o
            ok = (j >= 0) & (j < self.n)
            j = np.clip(j, 0, self.n - 1)
            ok &= self.sentence[j] == self.sentence[at]
            row = np.where(ok, self.row[j], EDGE)
            part = out[:, w * TELLS:(w + 1) * TELLS]
            part[:, :DIM + COUNT] = self.told[row]
            part[:, DIM + COUNT:] = self.bits[j] * ok[:, None]
            if o == 0:
                part[:, DIM:DIM + COUNT] = 0
        return out


def fit(f, at, passes, l2=2e-6, batch=2048):
    rng = np.random.default_rng(3)
    d = 5 * TELLS
    W, b = np.zeros((d, WORDS), np.float32), np.zeros(WORDS, np.float32)
    m, v, mb, vb = np.zeros_like(W), np.zeros_like(W), np.zeros_like(b), np.zeros_like(b)
    step, total = 0, passes * (len(at) // batch)
    began, loss = time.time(), 0
    for _ in range(passes):
        order = rng.permutation(at)
        for a in range(0, len(order) - batch, batch):
            i = order[a:a + batch]
            X = f.window(i)
            prior = f.prior[f.row[i]]
            S = X @ W + b - prior.astype(np.float32) * (BIT / 12)
            S[prior >= CANNOT] = -1e9
            S -= S.max(1, keepdims=True)
            P = np.exp(S)
            P /= P.sum(1, keepdims=True)
            gold = f.tag[i]
            loss = 0.99 * loss + 0.01 * float(-np.log(P[np.arange(batch), gold] + 1e-9).mean()) if step else 1.0
            P[np.arange(batch), gold] -= 1
            g = X.T @ P / batch + l2 * W
            gb = P.mean(0)
            step += 1
            rate = 0.004 * (1 - step / (total + 1)) + 1e-5
            m = 0.9 * m + 0.1 * g
            v = 0.999 * v + 0.001 * g * g
            mb = 0.9 * mb + 0.1 * gb
            vb = 0.999 * vb + 0.001 * gb * gb
            c = np.sqrt(1 - 0.999 ** step) / (1 - 0.9 ** step)
            W -= rate * c * m / (np.sqrt(v) + 1e-7)
            b -= rate * c * mb / (np.sqrt(vb) + 1e-7)
            if step % 200 == 0:
                print(f"\r{step}/{total} loss {loss:.4f} {time.time() - began:.0f}s", end="", flush=True)
    print()
    return W, b


def main():
    f = Features(sys.argv[1])
    passes = int(sys.argv[2]) if len(sys.argv) > 2 else 3
    prior = f.prior[f.row]
    can = (prior < CANNOT).sum(1)
    word = (f.row != EDGE) & (f.row > EDGE) & (f.tag < WORDS)
    allowed = np.zeros(f.n, bool)
    w = np.flatnonzero(word)
    allowed[w] = prior[w, f.tag[w]] < CANNOT
    print(f"{word.sum()} words; {(word & (can > 1)).sum()} in doubt; gold allowed {allowed[w].mean():.4%}; usual tag right {(prior[w].argmin(1) == f.tag[w]).mean():.4%}")
    held = np.arange(f.n) > f.n * 0.88
    train = np.flatnonzero(word & allowed & (can > 1) & ~held)
    W, b = fit(f, train, passes)
    test = np.flatnonzero(word & held)
    right = 0
    for a in range(0, len(test), 8192):
        i = test[a:a + 8192]
        S = f.window(i) @ W + b - f.prior[f.row[i]].astype(np.float32) * (BIT / 12)
        S[f.prior[f.row[i]] >= CANNOT] = -1e9
        right += (S.argmax(1) == f.tag[i]).sum()
    print(f"held out, word by word: {right / len(test):.4%}")

    # What follows what, beyond how common each is.
    pairs = np.ones((COUNT, COUNT)) * 0.3
    t = f.tag.astype(np.int64)
    same = f.sentence[1:] == f.sentence[:-1]
    np.add.at(pairs, (t[:-1][same], t[1:][same]), 1)
    first = np.flatnonzero(np.diff(f.sentence, prepend=0))
    np.add.at(pairs, (np.full(len(first), ID["STOP"]), t[first]), 1)
    row, column = pairs.sum(1, keepdims=True), pairs.sum(0, keepdims=True)
    follow = np.log(pairs * pairs.sum() / (row * column))
    np.savez(os.path.join(sys.argv[1], "tagger.npz"), W=W, b=b, follow=follow)
    save(W, b, follow, 0.3)


def save(W, b, follow, share):
    unit = 64 / BIT
    w = np.clip(np.round(W.T * unit * 2048 / 127), -32767, 32767).astype("<i2")  # tag by weight
    c = np.round(b * unit).astype("<i2")[:, None]
    with open(os.path.join(ROOT, "fitted/tagger.bin"), "wb") as out:
        out.write(np.concatenate([w, c], 1).astype("<i2").tobytes())
        out.write(np.round(follow * share * unit).astype("<i2").tobytes())


if __name__ == "__main__":
    main()
