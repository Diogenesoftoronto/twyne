"""Puts the parts that harper.mjs wrote into one file, in the order of the sentences.

python3 -I join.py <harper.jsonl>
"""
import glob, sys

rows = {}
for part in glob.glob(glob.escape(sys.argv[1]) + ".*"):
    for line in open(part, encoding="utf-8"):
        number, found = line.rstrip("\n").split("\t", 1)
        rows[int(number)] = found
assert sorted(rows) == list(range(len(rows))), "a part is missing"
with open(sys.argv[1], "w", encoding="utf-8") as out:
    out.write("".join(rows[i] + "\n" for i in range(len(rows))))
print(len(rows), "lines")
