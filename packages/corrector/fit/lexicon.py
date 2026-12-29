"""Settle which words there are, where each is at home, and how often it is used.

Writes `fitted/lexicon.tsv`: one word a line, sorted by its bytes.

  key  shown  dialects  kinds  frequency  sounds
"""
import collections, math, os, re, sys, unicodedata
from sources import *

NAMES_AT = 45


def fold(word):
    return "".join(c for c in unicodedata.normalize("NFD", word) if unicodedata.category(c) != "Mn")


def dialects(sc, rows):
    """key -> [US, GB, CA, AU], 0 not used, 1 the usual spelling, 2 also right"""
    out = {}
    for k, entries in sc.items():
        level = [0, 0, 0, 0]

        def give(places, n):
            for p in places:
                level[p] = n if level[p] == 0 else min(level[p], n)

        for _, category, _, _ in entries:
            if category == "english":
                give((0, 1, 2, 3), 1)
            elif category == "american":
                give((0,), 1)
            elif category in ("british", "british_z"):
                give((1,), 1)
            elif category == "canadian":
                give((2,), 1)
            elif category == "australian":
                give((3,), 1)
            elif category.startswith("british_variant"):
                give((1,), 2)
            elif category.startswith("canadian_variant"):
                give((2,), 2)
            elif category.startswith("australian_variant"):
                give((3,), 2)
            elif category == "variant_1":
                give((0,), 2)
        if level == [0, 0, 0, 0]:
            level = [2, 2, 2, 2]
        out[k] = level
    # The spelling map knows more than the lists do.
    mapped = {}
    for note, words in rows:
        if "(-)" in note:
            continue
        for word, levels in words.items():
            m = mapped.setdefault(key(word), [9, 9, 9, 9])
            for i, tags in enumerate(("A", "BZ", "C", "D")):
                for tag in tags:
                    m[i] = min(m[i], levels.get(tag, 9))
    for k, m in mapped.items():
        if k not in out:
            continue
        # "english" means everywhere, and the lists keep that for words with one spelling.
        if any(e[1] == "english" and e[3] <= 70 for e in sc[k]):
            continue
        home = [i for i in range(4) if m[i] == 1]
        level = []
        for i in range(4):
            if m[i] <= 2:
                level.append(m[i])
            elif m[i] == 3:
                # Seldom used here: right only if it is nobody else's own spelling.
                level.append(0 if home else 2)
            else:
                level.append(0)
        out[k] = level
    return out


def main():
    sc, ct, rows = scowl(), counts(), varcon()
    level = dialects(sc, rows)
    sounds, parts = cmudict(), wordnet()

    def used(k):
        c = ct.get(k, [0] * 12)
        return [sum(c[i::4]) for i in range(4)]  # small, capital, starting, capitals

    words = {}  # key -> dict
    for k, entries in sc.items():
        size = min(e[3] for e in entries)
        small, capital, _, _ = used(k)
        ordinary = any(e[2] in ("words", "contractions") for e in entries)
        if size <= 70 or (size == 80 and (small >= 3 if ordinary else capital >= 5)) or (
            size == 95 and ((small >= 400 if ordinary else capital >= 60))
        ):
            kinds = set()
            shown = set()
            for form, _, kind, s in entries:
                if s > max(size, 70) and s > 80:
                    continue
                if kind == "words" and form.islower():
                    kinds.add("w")
                elif kind == "contractions":
                    kinds.add("c")
                    if form.islower():
                        kinds.add("w")
                elif kind == "abbreviations":
                    kinds.add("a")
                    shown.add(form)
                else:
                    kinds.add("w" if form.islower() else "n")
                if not form.islower() and kind != "abbreviations":
                    kinds.add("n")
                    if form != form[0].upper() + form[1:].lower():
                        shown.add(form)
            if size >= 70:
                kinds.add("r")
            words[k] = dict(level=level[k], kinds=kinds, shown=shown)

    for line in authored("words.txt"):
        if line.startswith("@"):
            place, *rest = line.split()
            for k in map(key, rest):
                if k in words and words[k]["level"][DIALECTS.index(place[1:])] == 0:
                    words[k]["level"][DIALECTS.index(place[1:])] = 2
            continue
        for item in line.split():
            if item.startswith("-"):
                words.pop(key(item[1:]), None)
                continue
            pair = item.split("|")
            for at, form in enumerate(pair):
                k = key(form)
                if "-" in k:
                    continue
                w = words.setdefault(k, dict(level=[1, 1, 1, 1], kinds=set(), shown=set()))
                w["kinds"].discard("r")
                if "'" in k:
                    w["kinds"].add("c")
                if form.islower():
                    w["kinds"].add("w")
                else:
                    w["kinds"].add("n")
                    if form != form[0].upper() + form[1:].lower():
                        w["shown"].add(form)
                if len(pair) == 2:
                    ize = "z" in pair[0] and pair[0].replace("z", "s") == pair[1]
                    w["level"] = ([1, 2 if ize else 0, 1 if ize else 2, 0] if at == 0 else [0, 1, 2, 1])

    # Names the texts know and the lists do not.
    for k, c in ct.items():
        if k in words or not re.fullmatch(r"[^\W\d_]+(['’][^\W\d_]+)?", k):
            continue
        small, capital, starting, capitals = used(k)
        total = small + capital + starting + capitals
        if capital >= NAMES_AT and small * 8 < capital and len(k) > 2 and capital * 3 > starting:
            words[k] = dict(level=[1, 1, 1, 1], kinds={"n", "t"}, shown=set())
        elif capitals >= 60 and capitals > 0.9 * total and 2 <= len(k) <= 6:
            words[k] = dict(level=[1, 1, 1, 1], kinds={"a", "t"}, shown={k.upper()})

    for name in ("profane.1", "profane.3", "offensive.1", "offensive.2"):
        for form in open(os.path.join(SCOWL, "../misc", name), encoding="latin1").read().split():
            if key(form) in words:
                words[key(form)]["kinds"].add("q")
    for k in ("a", "i"):
        words[k]["kinds"] |= {"w"}
    for k, w in words.items():
        small, capital, starting, capitals = used(k)
        total = small + capital + starting + capitals
        # Listed both ways, but the texts only ever write it one way.
        if {"w", "n"} <= w["kinds"]:
            if capital > 60 * max(small, 1) and k != "i" and "c" not in w["kinds"]:
                w["kinds"].discard("w")
            elif small > 400 * max(capital, 1):
                w["kinds"].discard("n")
        if "w" not in w["kinds"]:
            w["level"] = [1, 1, 1, 1]
        w["frequency"] = 0 if total == 0 else max(1, min(250, round(10 * math.log2(total))))
        plain = fold(k)
        beats, vowel = sounds.get(k) or sounds.get(plain) or (0, None)
        w["beats"], w["vowel"] = beats, vowel
    # An accented word is the plain one's equal.
    out = open(os.path.join(ROOT, "fitted/lexicon.tsv"), "w", encoding="utf8")
    for k in sorted(words, key=lambda k: k.encode()):
        w = words[k]
        shown = sorted(w["shown"], key=lambda f: -sum(map(str.isupper, f)))[:1]
        sound = (str(w["beats"]) if w["beats"] else "") + ({True: "v", False: "c", None: ""}[w["vowel"]])
        out.write("\t".join([k, shown[0] if shown else "", "".join(map(str, w["level"])), "".join(sorted(w["kinds"])), str(w["frequency"]), sound]) + "\n")
    out.close()

    kinds = collections.Counter("".join(sorted(w["kinds"])) for w in words.values())
    print(len(words), "words", kinds.most_common(14))
    if "-v" in sys.argv:
        for i, d in enumerate(DIALECTS):
            flagged = [k for k, w in words.items() if w["level"][i] == 0 and any(w["level"])]
            flagged.sort(key=lambda k: -words[k]["frequency"])
            print("\n##", d, len(flagged), " ".join(f"{k}:{words[k]['frequency']}" for k in flagged[:260]))


main()
