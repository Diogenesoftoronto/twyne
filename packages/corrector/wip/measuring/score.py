"""How much two correctors find in LanguageTool's sentences, and how often they mark a right one.

python3 -I score.py <lt.jsonl> <ours.jsonl> <harper.jsonl> [least sureness of ours, 1 to 3]

Writes missed.json and false.json beside ours.jsonl: what ours did not find, and the right sentences it marked.
Notes about style are left out on both sides, because the sentences are about mistakes.
"""
import collections, json, os, re, sys

sentences, ours, harper = ([json.loads(line) for line in open(path, encoding="utf-8")] for path in sys.argv[1:4])
least = int(sys.argv[4]) if len(sys.argv) > 4 else 1
OUR_STYLE = {"tighten", "words", "voice", "house"}
THEIR_STYLE = {"Readability", "Enhancement", "Style", "Repetition", "WordChoice2", "Redundancy"}
keep_ours = lambda found: [f for f in found if f["pass"] not in OUR_STYLE and f["sure"] >= least]
keep_theirs = lambda found: [f for f in found if f["code"] not in THEIR_STYLE]


def plain(text):
    return re.sub(r"\s+", " ", text.replace("’", "'").replace("“", '"').replace("”", '"')).strip()


def put(text, start, end, words):
    return (text[:start] + words.encode() + text[end:]).decode(errors="replace")


def run(name, all_found, keep):
    hit, mended, total = collections.Counter(), collections.Counter(), collections.Counter()
    other = marked = right = 0
    missed, false = [], []
    for sentence, found in zip(sentences, all_found, strict=True):
        found = keep(found)
        if "fix" not in sentence:
            right += 1
            if found:
                marked += 1
                false.append((sentence, found))
            continue
        text, start, end, kind = sentence["text"].encode(), sentence["start"], sentence["end"], sentence["cat"]
        total[kind] += 1
        wanted = {plain(put(text, start, end, fix)) for fix in sentence["fix"]}
        there = [
            f
            for f in found
            if f["from"] < max(end, start + 1) and f["to"] > start or f["to"] == start or f["from"] == end
        ]
        if there:
            hit[kind] += 1
        else:
            missed.append(sentence)
        if any(plain(put(text, f["from"], f["to"], fix)) in wanted for f in there for fix in f["fixes"]):
            mended[kind] += 1
        other += len(found) - len(there)
    n = total.total()
    print(
        f"{name}: found {hit.total() / n:.1%}, with the right correction {mended.total() / n:.1%}, "
        f"other marks per wrong sentence {other / n:.3f}, right sentences marked {marked / right:.1%}"
    )
    return hit, mended, total, missed, false


hit, mended, total, missed, false = run("ours  ", ours, keep_ours)
their_hit, their_mended, *_ = run("harper", harper, keep_theirs)
print(f"\n{'':22} {'n':>6} {'ours':>7} {'fix':>7} {'harper':>7} {'fix':>7}")
for kind, n in total.most_common():
    shares = " ".join(f"{100 * c[kind] / n:6.0f}%" for c in (hit, mended, their_hit, their_mended))
    print(f"{kind:22} {n:6} {shares}")

beside = os.path.dirname(os.path.abspath(sys.argv[2]))
cut = lambda s: (s["text"].encode()[: s["start"]], s["text"].encode()[s["start"] : s["end"]], s["text"].encode()[s["end"] :])
with open(os.path.join(beside, "missed.json"), "w", encoding="utf-8") as out:
    rows = [[s["cat"], s["id"], "{}[{}]{}".format(*(part.decode() for part in cut(s))), s["fix"]] for s in missed]
    json.dump(rows, out, ensure_ascii=False, indent=0)
with open(os.path.join(beside, "false.json"), "w", encoding="utf-8") as out:
    rows = [
        [s["text"], [[f["code"], s["text"].encode()[f["from"] : f["to"]].decode(), f["fixes"][:2], f["sure"]] for f in found]]
        for s, found in false
    ]
    json.dump(rows, out, ensure_ascii=False, indent=0)
