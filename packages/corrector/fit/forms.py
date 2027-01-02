"""Work out which words are forms of which, and how each dialect spells them.

Reads `fitted/lexicon.tsv`; writes `fitted/forms.tsv` and `fitted/spellings.tsv`.
"""
import os, re
from sources import *

VOWELS = "aeiou"
# Forms that are usually a word of their own.
OWN = set("""ground bore bit wound lay bound dove rose stove slew building meaning morning evening ceiling wedding clothing
nothing something anything everything during according including concerning lodging railing stocking pudding bedding
species series news thanks goods clothes glasses means trousers scissors shorts pants arms
seed breed speed bleed feed need weed reed deed heed creed greed steed indeed
wicked naked sacred hundred kindred hatred
number paper water power matter corner manner shoulder dinner summer winter proper offer order border finger tower flower
shower river cover liver silver lower upper inner outer former latter other rather either
better best worst least most more less later latest""".split())


def load():
    rows = {}
    for line in open(os.path.join(ROOT, "fitted/lexicon.tsv"), encoding="utf8"):
        k, shown, level, kinds, frequency, sound = line.rstrip("\n").split("\t")
        rows[k] = dict(level=level, kinds=kinds, frequency=int(frequency), sound=sound)
    return rows


def doubled(w):
    """stop -> stopp, when the last three letters could double"""
    if len(w) > 2 and w[-1] not in "aeiouwxyh" and w[-2] in VOWELS and (w[-3] not in VOWELS or w[-3:-1] in ("ui",)):
        return w + w[-1]
    return None


def with_s(w):
    if re.search(r"(s|x|z|ch|sh)$", w):
        return [w + "es", w + "s"] if w.endswith("ch") else [w + "es"] + ([w + w[-1] + "es"] if w[-1] in "sz" else [])
    if re.search(r"[^aeiou]y$", w):
        return [w[:-1] + "ies"]
    if w.endswith("o"):
        return [w + "es", w + "s"]
    return [w + "s"]


def with_ed(w):
    if w.endswith("e"):
        return [w + "d"]
    if re.search(r"[^aeiou]y$", w):
        return [w[:-1] + "ied"]
    out = [w + "ed"]
    if doubled(w):
        out.append(doubled(w) + "ed")
    if w.endswith("c"):
        out.append(w + "ked")
    return out


def with_ing(w):
    if w.endswith("ie"):
        return [w[:-2] + "ying"]
    if w.endswith("e") and not re.search(r"(ee|ye|oe)$", w) and w != "be":
        return [w[:-1] + "ing"] + ([w + "ing"] if w in ("singe", "binge", "tinge", "age") else [])
    out = [w + "ing"]
    if doubled(w):
        out.append(doubled(w) + "ing")
    if w.endswith("c"):
        out.append(w + "king")
    return out


def with_er(w, end):
    if w.endswith("e"):
        return [w + end[1:]]
    if re.search(r"[^aeiou]y$", w):
        return [w[:-1] + "i" + end]
    out = [w + end]
    if doubled(w):
        out.insert(0, doubled(w) + end)
    return out


def main():
    rows, parts = load(), wordnet()
    irregular = {"verbs": {}, "nouns": {}, "adjectives": {}, "mass": set()}
    part = None
    for line in authored("irregular.txt"):
        if line.startswith("["):
            part = line[1:].split("]")[0]
        elif part == "mass":
            irregular["mass"] |= set(line.split())
        else:
            base, *rest = line.split()
            irregular[part][base] = [r.split("|") for r in rest]

    known = lambda forms: [f for f in forms if f in rows and "w" in rows[f]["kinds"]]
    out, plain = [], {}

    def own(form, base, sure):
        """`form` is a form of `base`"""
        if form == base or form in OWN:
            return
        if form in plain and not sure:
            return
        plain[form] = base

    verbs = {k for k in rows if "w" in rows[k]["kinds"] and (k in irregular["verbs"] or ("v" in parts.get(k, ()) and k.isalpha()))}
    verbs -= {"wast", "wert", "art", "ware", "don", "won", "outer", "species", "less", "more", "most", "being", "been", "was", "were"}
    for k in sorted(verbs):
        if k == "be":
            continue
        s, ing = known(with_s(k)), known(with_ing(k))
        if k == "have":
            s = ["has"]
        if k in irregular["verbs"]:
            past, done = irregular["verbs"][k]
        else:
            past = done = known(with_ed(k))
        if not s or not ing or not past:
            continue
        # A form of another verb is not a verb: "felled" is not from "feel".
        s.sort(key=lambda f: -rows[f]["frequency"])
        if k not in irregular["verbs"]:
            past = done = sorted(past, key=lambda f: -rows[f]["frequency"])
        ing.sort(key=lambda f: -rows[f]["frequency"])
        # stoped is not a way to write stopped
        best = lambda forms: [f for f in forms if rows.get(f, {}).get("frequency", 0) > rows[forms[0]]["frequency"] - 55 or k in irregular["verbs"]] if forms[0] in rows else forms
        past, done, ing = best(past), best(done), best(ing)
        for i in range(max(len(past), len(done), len(ing), 1)):
            at = lambda f: f[min(i, len(f) - 1)]
            out.append(("v", k, s[0], at(past), at(done), at(ing)))
        for f in s[:1] + past + done + ing:
            own(f, k, k in irregular["verbs"])
    out.append(("v", "be", "is", "was", "been", "being"))
    for f in ("is", "am", "are", "was", "were", "been", "being"):
        plain[f] = "be"

    for k, r in sorted(rows.items()):
        if "w" not in r["kinds"] or not ("n" in parts.get(k, ()) or k in irregular["nouns"]) or k in plain and plain[k] != k and k not in OWN and k.endswith("s"):
            continue
        if k in irregular["nouns"]:
            many = irregular["nouns"][k][0]
        elif k.endswith("man") and k[:-3] + "men" in rows and k not in ("human", "german", "roman", "shaman", "talisman", "ottoman", "caiman"):
            many = [k[:-3] + "men"]
        else:
            many = sorted(known(with_s(k)), key=lambda f: -rows[f]["frequency"])[:1]
            if k.endswith(("ss", "x", "ch", "sh")) and many and not many[0].endswith("es"):
                many = []
        for m in many:
            out.append(("n", k, m))
            own(m, k, k in irregular["nouns"])
        if k in irregular["mass"]:
            out.append(("m", k))

    for k, r in sorted(rows.items()):
        if "w" not in r["kinds"] or not (parts.get(k, set()) & {"a", "r"}) or k.endswith(("er", "est")) and k not in ("clever", "tender", "slender", "sober", "bitter"):
            continue
        if k in irregular["adjectives"]:
            for i in range(2):
                more, most = [f[min(i, len(f) - 1)] for f in irregular["adjectives"][k]]
                if ("a", k, more, most) not in out:
                    out.append(("a", k, more, most))
            continue
        if len(k) > 8:
            continue
        more, most = known(with_er(k, "er")), known(with_er(k, "est"))
        if more and most and rows[most[0]]["frequency"] > 20:
            out.append(("a", k, more[0], most[0]))
            for f in (more[0], most[0]):
                if rows[f]["frequency"] < rows[k]["frequency"] + 10:
                    own(f, k, False)

    # A plain form is never itself a form of something else.
    for f in list(plain):
        base = plain[f]
        while base in plain and plain[base] != base and base != plain.get(plain[base]):
            base = plain[base]
        plain[f] = base
    with open(os.path.join(ROOT, "fitted/forms.tsv"), "w", encoding="utf8") as f:
        for row in out:
            f.write("\t".join(row) + "\n")
        for form, base in sorted(plain.items()):
            f.write(f"p\t{form}\t{base}\n")

    spelled = {}
    for note, words in varcon():
        if "(-)" in note:
            continue
        here = {key(w): levels for w, levels in words.items() if not w.endswith("'s")}
        best = []
        for tags in (("A",), ("B", "Z"), ("C",), ("D",)):
            choice = "-"
            for tag in tags:
                found = [w for w, levels in here.items() if levels.get(tag) == 1 and w in rows]
                if found:
                    choice = found[0]
                    break
            best.append(choice)
        for w in here:
            if w in rows and "0" in rows[w]["level"] and w not in spelled and any(b not in ("-", w) for b in best):
                spelled[w] = best
    for line in authored("words.txt"):
        for item in line.split() if not line.startswith("@") else []:
            if "|" in item:
                us, gb = item.split("|")
                ca = us if us.replace("z", "s") == gb else gb
                for w in (us, gb):
                    spelled[w] = [us, gb, ca, gb]
    with open(os.path.join(ROOT, "fitted/spellings.tsv"), "w", encoding="utf8") as f:
        for w, best in sorted(spelled.items()):
            f.write("\t".join([w] + best) + "\n")
    import collections
    print(collections.Counter(r[0] for r in out), len(plain), "forms", len(spelled), "spellings")


main()
