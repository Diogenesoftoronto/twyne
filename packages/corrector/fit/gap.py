"""Fit what part of speech a gap calls for, from its neighbours alone.

gap.py <features folder>. Writes `fitted/gap.bin`. Used to choose between
spellings: the word that belongs in the sentence is one of the right kind.
"""
import os, sys, time
import numpy as np
from tagger import Features, TELLS, BIT
from sources import *
from tags import *


def main():
    f = Features(sys.argv[1])
    word = np.flatnonzero((f.row > 8) & (f.tag < WORDS))
    rng = np.random.default_rng(9)
    word = rng.permutation(word)[:1500000]
    held, train = word[:60000], word[60000:]
    share = np.bincount(f.tag[word], minlength=WORDS) + 20.0
    base = np.log(share / share.sum()).astype(np.float32)
    d = 5 * TELLS
    W, b = np.zeros((d, WORDS), np.float32), base.copy()
    m, v = np.zeros_like(W), np.zeros_like(W)
    batch, step, total = 2048, 0, len(train) // 2048
    began = time.time()

    def window(i):
        X = f.window(i)
        X[:, 2 * TELLS:3 * TELLS] = 0
        return X

    for a in range(0, len(train) - batch, batch):
        i = train[a:a + batch]
        X = window(i)
        S = X @ W + b
        S -= S.max(1, keepdims=True)
        P = np.exp(S)
        P /= P.sum(1, keepdims=True)
        P[np.arange(batch), f.tag[i]] -= 1
        g = X.T @ P / batch + 2e-6 * W
        step += 1
        rate = 0.005 * (1 - step / (total + 1)) + 1e-5
        m = 0.9 * m + 0.1 * g
        v = 0.999 * v + 0.001 * g * g
        W -= rate * np.sqrt(1 - 0.999 ** step) / (1 - 0.9 ** step) * m / (np.sqrt(v) + 1e-7)
        b -= rate * 0.3 * P.mean(0) * 10
    S = window(held) @ W + b
    print(f"{(S.argmax(1) == f.tag[held]).mean():.1%} of gaps guessed; {(np.argsort(-S, 1)[:, :3] == f.tag[held][:, None]).any(1).mean():.1%} in three; {time.time() - began:.0f}s")
    unit = 64 / BIT
    keep = np.r_[0:2 * TELLS, 3 * TELLS:5 * TELLS]
    w = np.clip(np.round(W[keep].T * unit * 2048 / 127), -32767, 32767).astype("<i2")
    with open(os.path.join(ROOT, "fitted/gap.bin"), "wb") as out:
        out.write(np.concatenate([w, np.round(b * unit).astype("<i2")[:, None]], 1).astype("<i2").tobytes())
        # how common each tag is, in the same units
        out.write(np.round(base * unit).astype("<i2").tobytes())


main()
