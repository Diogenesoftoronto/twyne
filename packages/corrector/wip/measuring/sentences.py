"""LanguageTool's example sentences as lines of JSON: the wrong ones with the place and the correction, then right ones.

python3 -I sentences.py <grammar.xml> <lt.jsonl>

The same grammar.xml always gives the same file. The sentences are LanguageTool's, under the LGPL: measure with
them, and copy nothing of them into the corrector or into this repository.
"""
import collections, json, random, sys
import xml.etree.ElementTree as ET

source, target = sys.argv[1:3]
wrong, right = [], []
for cat in ET.parse(source).getroot().iter("category"):
    if cat.get("default") == "off":
        continue
    name = cat.get("id") or cat.get("name")
    for group in cat:
        if group.tag not in ("rule", "rulegroup") or group.get("default") in ("off", "temp_off"):
            continue
        for rule in [group] if group.tag == "rule" else group.findall("rule"):
            if rule.get("default") in ("off", "temp_off"):
                continue
            for example in rule.findall("example"):
                is_right = example.get("correction") is None and example.get("type") != "incorrect"
                marker = example.find("marker")
                before = example.text or ""
                if marker is None:
                    if is_right:
                        right.append((name, before))
                    continue
                middle = "".join(marker.itertext())
                text = before + middle + (marker.tail or "")
                if is_right:
                    right.append((name, text))
                    continue
                start = len(before.encode())
                fixes = (example.get("correction") or "").split("|")
                wrong.append((name, group.get("id") or rule.get("id"), text, start, start + len(middle.encode()), fixes))
random.seed(7)
random.shuffle(wrong)
random.shuffle(right)
fits = lambda text: 3 <= len(text.split()) <= 60 and "\n" not in text
wrong = [w for w in wrong if fits(w[2])]
right = [r for r in right if fits(r[1])]
print(len(wrong), "wrong,", len(right), "right;", collections.Counter(w[0] for w in wrong).most_common(6))
with open(target, "w", encoding="utf-8") as out:
    for cat, rule, text, start, end, fix in wrong:
        out.write(json.dumps(dict(cat=cat, id=rule, text=text, start=start, end=end, fix=fix), ensure_ascii=False) + "\n")
    for cat, text in right:
        out.write(json.dumps(dict(cat=cat, text=text), ensure_ascii=False) + "\n")
