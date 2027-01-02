"""Words that could stand in place of one another, for the type case.

WordNet says which words share a sense, which are particular kinds of a thing,
and which are its opposite. The vectors say how near two words really are, and
add neighbours WordNet never thought of. For each word we keep the few best.
"""
import os, re, struct
import numpy as np
from sources import *

DIM = 96
# So many ways to say the same, and so many particular kinds.
SAME, KINDS = 9, 9
# Never offered: words that demean, and words that only look like an answer.
NEVER = set("""negro negroes negress homo queer jewess mulatto cripple gypsy savage squaw eskimo coolie colored coloured
heathen infidel tramp whore slut harlot missy charwoman female males male broad dame chick wench hag crone spinster
oriental midget dwarf lunatic madman idiot moron imbecile retard spastic invalid illegitimate bastard bitch crap shit
fuck screw ass arse nigger fag dyke tranny jap kraut paki spic chink""".split())
# Words for groups of people are left alone.
ALONE = set("""black white jew jewish gay lesbian homosexual asian african arab muslim christian indian mexican chinese
foreigner immigrant blind deaf disabled brown yellow""".split())
POS = {"n": "noun", "v": "verb", "a": "adj", "r": "adv"}


def vectors():
    b = open(os.path.join(ROOT, "fitted/vectors.bin"), "rb").read()
    a, l, d = struct.unpack("<III", b[:12])
    weight = np.frombuffer(b[12:12 + a + l], np.uint8).astype(np.float32)
    rows = np.frombuffer(b[12 + a + l:], np.int8).reshape(a + l, d).astype(np.float32)
    first, later = open(os.path.join(ROOT, "fitted/pieces.txt")).read().split("\n\n")
    first = {p: i for i, p in enumerate(first.split("\n"))}
    later = {p: a + i for i, p in enumerate(later.strip().split("\n"))}

    def of(word):
        s, i = np.zeros(d, np.float32), 0
        while i < len(word):
            j, table = len(word), first if i == 0 else later
            while j > i and word[i:j] not in table:
                j -= 1
            if j > i:
                k = table[word[i:j]]
                s += rows[k] * weight[k]
                i = j
            else:
                i += 1
        n = np.linalg.norm(s)
        return s / n if n else s
    return of, set(first)


def wordnet():
    """For each part of speech: the senses of each lemma, and the synsets."""
    folder = os.path.join(SOURCES, "wordnet/package/dict")
    senses, sets = {}, {}
    for p, name in POS.items():
        for line in open(os.path.join(folder, "index." + name), encoding="latin-1"):
            if line[0] == " ":
                continue
            f = line.split()
            count = int(f[2])
            senses[f[0], p] = [(p, int(o)) for o in f[-count:]]
        for line in open(os.path.join(folder, "data." + name), encoding="latin-1"):
            if line[0] == " ":
                continue
            f = line.split("|")[0].split()
            n = int(f[3], 16)
            words = [re.sub(r"\(.*\)", "", w).lower() for w in f[4:4 + 2 * n:2]]
            at = 4 + 2 * n
            links = []
            for k in range(int(f[at])):
                sign, offset, pos, ends = f[at + 1 + 4 * k:at + 5 + 4 * k]
                links.append((sign, ("a" if pos == "s" else pos, int(offset)), int(ends[:2], 16), int(ends[2:], 16)))
            sets[p, int(f[0])] = (words, links)
    return senses, sets


def main():
    of, whole = vectors()
    senses, sets = wordnet()
    known = {}
    for line in open(os.path.join(ROOT, "fitted/lexicon.tsv"), encoding="utf8"):
        f = line.rstrip("\n").split("\t")
        if "w" in f[3] and "q" not in f[3] and f[0].isalpha() and f[0].isascii() and len(f[0]) > 1:
            known[f[0]] = int(f[4])
    family = {}
    for line in open(os.path.join(ROOT, "data/families.txt"), encoding="utf8"):
        if line[0] != "#" and "|" in line:
            head, p, words = (x.strip() for x in line.split("|"))
            family[head, p] = words.split()
            for w in words.split():
                if w not in known:
                    print("families.txt: not in the list:", w)
    total, out = 0, []
    for p in POS:
        lemmas = sorted(w for (w, q) in senses if q == p and known.get(w, 0) >= 62)
        table = np.stack([of(w) for w in lemmas])
        place = {w: i for i, w in enumerate(lemmas)}
        # the nearest words of the same kind, a block at a time
        near = {}
        for a in range(0, len(lemmas), 1024):
            like = table[a:a + 1024] @ table.T
            for i, row in enumerate(like):
                best = np.nonzero(row >= 0.62)[0]
                w = lemmas[a + i]
                # made of the same pieces is not near in meaning
                near[w] = [(lemmas[k], float(row[k])) for k in best if k != a + i and w in whole and lemmas[k] in whole and lemmas[k][:4] != w[:4]]
        for w in lemmas:
            if w in ALONE and p != "v":
                continue
            met, never = {}, {w} | NEVER

            def offer(words, kind, bonus, least, direct=False):
                for other in words:
                    often = known.get(other, 0)
                    if other == w or often < 58 or len(w) > 3 and w in other and len(other) > len(w) + 2:
                        continue
                    alike = float(table[place[w]] @ (table[place[other]] if other in place else of(other)))
                    # a rare word is a sum of pieces, and says little: WordNet is the better judge
                    if direct and other not in whole:
                        alike = max(alike, 0.30)
                    # have, make, give: too general to be an answer
                    if alike < (max(least, 0.38) if often >= 176 else least):
                        continue
                    score = alike * 1000 + bonus
                    # the rarer the kind, the more it shows
                    if direct and kind == 2:
                        score += max(0, 110 - often) * 3
                    if other not in met or met[other][0] < score:
                        met[other] = (score, kind if other not in met else min(kind, met[other][1]))

            for rank, s in enumerate(senses[w, p][:8]):
                words, links = sets[s]
                offer(words, 0, 330 - rank * 45, 0.12 if rank < 2 else 0.22, rank < 3)
                for sign, target, src, _ in links:
                    others, their = sets[target]
                    if sign == "!" and (src == 0 or words[src - 1] == w):
                        never |= set(others)
                        for sign2, target2, _, _ in their:
                            if sign2 == "&":
                                never |= set(sets[target2][0])
                    elif sign == "&":
                        offer(others, 1, 90 - rank * 30, 0.30)
                        for sign2, target2, _, _ in their:
                            if sign2 == "&":
                                offer(sets[target2][0], 1, 0, 0.45)
                            elif sign2 == "!":
                                never |= set(sets[target2][0])
                    elif sign == "$":
                        offer(others, 1, 60, 0.30)
                    elif sign == "~" and rank < 4:
                        offer(others, 2, 160 - rank * 40, 0.12 if rank == 0 and p == "v" else 0.30, rank < 2)
                        if p == "v" and rank < 3:
                            for sign2, target2, _, _ in their:
                                if sign2 == "~":
                                    offer(sets[target2][0], 2, 60, 0.28)
                    elif sign == "@" and rank < 2:
                        offer(others, 3, -60, 0.40)
                        for sign2, target2, _, _ in their:
                            if sign2 == "~" and p == "v":
                                offer(sets[target2][0], 1, -40, 0.50)
                                for sign3, target3, _, _ in sets[target2][1]:
                                    if sign3 == "~":
                                        offer(sets[target3][0], 2, 0, 0.34)
            for other, alike in near[w]:
                offer([other], 1, -40, 0.62)
            # what was written down by hand comes first
            hand = [w2 for w2 in family.get((w, p), []) if w2 in known]
            for other in hand:
                met.pop(other, None)
            ranked = sorted((-score, kind, other) for other, (score, kind) in met.items() if other not in never and score >= 270)
            best = [(other, kind) for _, kind, other in ranked if kind != 2][:SAME] + [(other, kind) for _, kind, other in ranked if kind == 2][:KINDS]
            best = [(other, 2) for other in hand] + best[:max(5, 18 - len(hand))]
            if best:
                total += len(best)
                out.append((w, p, " ".join(f"{kind}{other}" for other, kind in best)))
    out.sort(key=lambda r: (r[0].encode(), "nvar".index(r[1])))
    with open(os.path.join(ROOT, "fitted/synonyms.tsv"), "w") as f:
        for r in out:
            f.write("\t".join(r) + "\n")
    print(len(out), "words with", total, "others")


main()
