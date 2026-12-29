"""Fit the published static vectors into the pack.

`potion-base-8M` (Model2Vec, MIT) gives each of 29,528 pieces of words 256
numbers. We turn them so that most of what they say is in the first 96 (a
principal-component rotation), keep those as whole numbers, and drop the pieces
that no word of ours is made of. Nothing about the vectors is trained here.
"""
import json, os, struct, unicodedata
import numpy as np
from sources import *

DIM, NORM = 96, 256


def main():
    folder = os.path.join(SOURCES, "potion-base-8M")
    vocab = json.load(open(os.path.join(folder, "tokenizer.json")))["model"]["vocab"]
    f = open(os.path.join(folder, "model.safetensors"), "rb")
    n = struct.unpack("<Q", f.read(8))[0]
    head = json.loads(f.read(n))
    name = next(k for k in head if k != "__metadata__")
    a, b = head[name]["data_offsets"]
    f.seek(8 + n + a)
    full = np.frombuffer(f.read(b - a), dtype="<f4").reshape(head[name]["shape"]).astype(np.float32)

    def simple(w):
        w = w.lower().replace("æ", "ae").replace("œ", "oe").replace("ß", "ss")
        return "".join(c for c in unicodedata.normalize("NFD", w) if unicodedata.category(c) != "Mn")

    def pieces(w):
        out, i = [], 0
        while i < len(w):
            j = len(w)
            while j > i:
                p = w[i:j] if i == 0 else "##" + w[i:j]
                if p in vocab:
                    out.append(p)
                    break
                j -= 1
            if j == i:
                i += 1
            else:
                i = j
        return out

    words = [l.split("\t") for l in open(os.path.join(ROOT, "fitted/lexicon.tsv"), encoding="utf8")]
    used, common = set("abcdefghijklmnopqrstuvwxyz") | {"##" + c for c in "abcdefghijklmnopqrstuvwxyz"}, set()
    for row in words:
        for part in simple(row[0]).replace("'", " ").split():
            p = pieces(part)
            used |= set(p)
            if int(row[4]) >= 60:
                common |= set(p)
    # Unlisted words are made of pieces too: keep every short one.
    used |= {p for p in vocab if p.isascii() and p.lstrip("#").isalpha() and len(p.lstrip("#")) <= 4}
    used = {p for p in used if p in vocab}
    basis = full[[vocab[p] for p in sorted(common) if p in vocab]]
    _, s, turn = np.linalg.svd(basis, full_matrices=False)
    kept = float((s[:DIM] ** 2).sum() / (s ** 2).sum())
    first = sorted((p for p in used if not p.startswith("##")), key=str.encode)
    later = sorted((p[2:] for p in used if p.startswith("##")), key=str.encode)
    table = full[[vocab[p] for p in first] + [vocab["##" + p] for p in later]] @ turn[:DIM].T
    size = np.linalg.norm(table, axis=1)
    rows = np.clip(np.round(table / size[:, None] * NORM), -127, 127).astype(np.int8)
    weight = np.clip(np.round(size / np.percentile(size, 99.9) * 255), 1, 255).astype(np.uint8)
    with open(os.path.join(ROOT, "fitted/vectors.bin"), "wb") as f:
        f.write(struct.pack("<III", len(first), len(later), DIM))
        f.write(weight.tobytes())
        f.write(rows.tobytes())
    with open(os.path.join(ROOT, "fitted/pieces.txt"), "w") as f:
        f.write("\n".join(first) + "\n\n" + "\n".join(later) + "\n")
    print(len(first), "first pieces,", len(later), "later;", f"{kept:.1%} of the variance kept;", "clipped", int((np.abs(rows) == 127).sum()))


main()
