"""The open word sources, read into plain Python structures.

They are not in the repository. `README.md` says where each one comes from and
under what licence; `SOURCES` is the folder that holds them.
"""
import collections, glob, os, re

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
CACHE = os.environ.get("CORRECTOR_CACHE", os.path.join(ROOT, ".cache"))
SOURCES = os.path.join(CACHE, "sources")
TEXT = os.path.join(CACHE, "text")
SCOWL = os.path.join(SOURCES, "scowl/scowl-2020.12.07/final")
DIALECTS = ("US", "GB", "CA", "AU")


def key(word):
    return word.lower().replace("’", "'")


def scowl():
    """key -> [(form, category, kind, size)]"""
    out = collections.defaultdict(list)
    for path in sorted(glob.glob(os.path.join(SCOWL, "*"))):
        stem, size = os.path.basename(path).rsplit(".", 1)
        if stem.startswith("special"):
            continue
        category, _, kind = stem.partition("-")
        for form in open(path, encoding="latin1").read().split():
            if not form.endswith("'s"):
                out[key(form)].append((form, category, kind, int(size)))
    return out


def counts():
    """key -> twelve counts: small, capital, starting, all capitals, for each text"""
    out = {}
    for line in open(os.path.join(TEXT, "counts.tsv"), encoding="utf8"):
        parts = line.rstrip("\n").split("\t")
        out[parts[0]] = [int(n) for n in parts[1:]]
    return out


LEVEL = {"": 1, ".": 1, "v": 2, "V": 3, "-": 4, "x": 5}


def varcon():
    """[(group note, {word: {A,B,Z,C,D: level}})], one for each line of the map"""
    rows = []
    for line in open(os.path.join(SOURCES, "varcon/varcon.txt"), encoding="latin1"):
        line = line.rstrip("\n")
        if not line or line.startswith("#"):
            continue
        body, _, note = line.partition(" | ")
        words = {}
        used = set()
        for part in body.split(" / "):
            tags, _, word = part.partition(": ")
            word = word.strip()
            for tag in tags.split():
                found = re.fullmatch(r"([ABZCD_])([.vVx-]?)\d*", tag)
                if not found:
                    continue
                words.setdefault(word, {})[found[1]] = LEVEL[found[2]]
                used.add(found[1])
        for levels in words.values():
            if "Z" not in used and "B" in levels:
                levels["Z"] = levels["B"]
            if "C" not in used and "Z" in levels:
                levels["C"] = levels["Z"]
            if "D" not in used and "B" in levels:
                levels["D"] = levels["B"]
        rows.append((note.strip(), words))
    return rows


def authored(name):
    """Lines of one of our own files, without comments."""
    for line in open(os.path.join(ROOT, "data", name), encoding="utf8"):
        line = line.split(" #")[0].strip() if not line.startswith("#") else ""
        if line:
            yield line


def cmudict():
    """key -> (syllables, starts with a vowel sound)"""
    out = {}
    for line in open(os.path.join(SOURCES, "cmudict/cmudict.dict"), encoding="latin1"):
        word, *sounds = line.split(" #")[0].split()
        if word.endswith(")"):
            continue
        out[word] = (sum(s[-1].isdigit() for s in sounds), sounds[0][-1].isdigit())
    return out


def wordnet():
    """key -> set of parts of speech: n v a r"""
    out = collections.defaultdict(set)
    for name, part in (("noun", "n"), ("verb", "v"), ("adj", "a"), ("adv", "r")):
        for line in open(os.path.join(SOURCES, "wordnet/package/dict/index." + name)):
            if not line.startswith(" "):
                word = line.split(" ", 1)[0]
                if "_" not in word:
                    out[word].add(part)
    return out
