"""Label sampled paragraphs with parts of speech.

label.py <sample> <out> [part of parts]

Uses spaCy's small English pipeline (MIT). One line a sentence: `word<TAB>tag`
pairs joined by spaces, our tokens, our tags. See `TAGS`.
"""
import sys, re, time

TAGS = ("CC CD DT EX FW IN JJ JJR JJS MD NN NNP NNPS NNS PDT PRP PRP$ RB RBR RBS RP TO UH VB VBD VBG VBN VBP VBZ "
        "WDT WP WP$ WRB NPS PRV NVC STOP COMMA DASH COLON OPEN CLOSE BRACKET OTHER").split()
CLITIC = re.compile(r"^(.+?)(n['’]t|['’](?:s|ll|d|ve|re|m)|(?<=s)['’])$", re.I)
PRONOUNS = {"PRP", "WP", "WDT", "WRB", "EX", "DT", "PRP$", "WP$"}


def merge(first, second):
    if second == "POS":
        return "NPS"
    if second == "RB":
        return first
    if first in ("VB", "VBP") and second == "PRP":
        return "MD"
    return "PRV" if first in PRONOUNS else "NVC"


def point(text, flags):
    c = text[0]
    if flags & 32:
        return "OPEN"
    if flags & 64:
        return "CLOSE"
    if c in ".!?…":
        return "STOP"
    if c == ",":
        return "COMMA"
    if c in "–—-":
        return "DASH"
    if c in ":;":
        return "COLON"
    if c in "()[]{}":
        return "BRACKET"
    return "OTHER"


NOT = dict(do="VBP", does="VBZ", did="VBD", ai="VBZ", **{"is": "VBZ"}, are="VBP", was="VBD", were="VBD", has="VBZ", have="VBP", had="VBD")
PRONOUN = set("i you he she it we they who that this there what where how when why here somebody someone everyone nobody one these those".split())


def repair(word, tag):
    """The labeller stumbles over curly apostrophes. The word itself settles most of it."""
    w = word.lower().replace("’", "'")
    if w.endswith("n't"):
        return tag if tag in ("VB", "VBP", "VBZ", "VBD", "MD") else NOT.get(w[:-3], "MD")
    for end in ("'ve", "'re", "'ll", "'m", "'d"):
        if w.endswith(end):
            if w[: -len(end)] in PRONOUN:
                return "PRV"
            # turn'd, call'd: an old way to write -ed
            return "VBD" if end == "'d" and len(w) > 5 and w[-3] not in "aeiou" and tag == "NVC" else ("NVC" if tag not in ("NVC", "PRV") else tag)
    if w.endswith("in'"):
        return "VBG" if tag in ("NVC", "NPS", "NN", "NNP") else tag
    if w.endswith("s'") and tag not in ("NPS",):
        return "NPS"
    return tag


def main():
    import spacy
    from spacy.tokens import Doc

    nlp = spacy.load("en_core_web_md", exclude=["ner", "lemmatizer", "attribute_ruler", "parser"])
    part, parts = (int(sys.argv[3]), int(sys.argv[4])) if len(sys.argv) > 4 else (0, 1)
    sentences = []
    with open(sys.argv[1], "rb") as f:
        n = 0
        while True:
            text, marks = f.readline().rstrip(b"\n"), f.readline()
            if not marks:
                break
            n += 1
            if n % parts != part:
                continue
            for sentence in marks.decode().split("|")[1:]:
                row = []
                for t in sentence.split():
                    a, b, kind, gap, flags = map(int, t.split(":"))
                    row.append((text[a:b].decode("utf8", "replace"), kind, gap, flags))
                if 3 <= len(row) <= 90:
                    sentences.append(row)

    def docs():
        for row in sentences:
            words, spaces = [], []
            for i, (w, kind, _, _) in enumerate(row):
                after = i + 1 < len(row) and row[i + 1][2] != 0
                split = CLITIC.match(w) if kind == 1 else None
                if split:
                    words += [split[1], split[2]]
                    spaces += [False, after]
                else:
                    words.append(w)
                    spaces.append(after)
            yield Doc(nlp.vocab, words=words, spaces=spaces)

    began = time.time()
    out = open(sys.argv[2], "w", encoding="utf8")
    done = 0
    for row, doc in zip(sentences, nlp.pipe(docs(), batch_size=256)):
        i, line = 0, []
        for w, kind, gap, flags in row:
            split = CLITIC.match(w) if kind == 1 else None
            if split:
                tag = merge(doc[i].tag_, doc[i + 1].tag_)
                i += 2
            else:
                tag = doc[i].tag_
                i += 1
            if kind == 3:
                tag = point(w, flags)
            elif kind in (5, 6):
                tag = "OTHER"
            elif tag not in TAGS:
                tag = {"LS": "CD", "SYM": "OTHER", "ADD": "OTHER", "AFX": "JJ", "XX": "FW", "GW": "NN", "POS": "NPS"}.get(tag, "NN")
                if kind == 1 and tag == "OTHER":
                    tag = "NN"
            if kind == 1 and ("'" in w or "’" in w):
                tag = repair(w, tag)
            line.append(f"{w}\t{kind}:{gap}:{flags}\t{tag}")
        out.write("\x1f".join(line) + "\n")
        done += len(row)
    print(done, "tokens in", round(time.time() - began), "s")


if __name__ == "__main__":
    main()
