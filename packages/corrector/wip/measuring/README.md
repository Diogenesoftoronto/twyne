# Measuring the corrector

These scripts made the table in `packages/corrector/README.md`, and give the same
numbers when they are run again on the same files. Use them before and after a
change: a pass that finds more is only better if it does not mark more right
sentences too.

From `packages/corrector`:

```bash
export CARGO_TARGET_DIR=$PWD/.cache/target
mkdir -p .cache/eval .cache/sources/languagetool

# 1. The sentences. They are the examples in LanguageTool's English rules.
curl -Lo .cache/sources/languagetool/grammar.xml https://raw.githubusercontent.com/languagetool-org/languagetool/master/languagetool-language-modules/en/src/main/resources/org/languagetool/rules/en/grammar.xml
python3 -I wip/measuring/sentences.py .cache/sources/languagetool/grammar.xml .cache/eval/lt.jsonl

# 2. Ours: nine seconds.
cargo run --release --manifest-path tools/Cargo.toml -- mark .cache/eval/lt.jsonl .cache/eval/ours.jsonl

# 3. Harper, to compare with. Only when the sentences or its version change; it is slow.
( mkdir -p /tmp/harper && cd /tmp/harper && npm install harper.js@2.13 )
for part in 0 1 2 3; do node wip/measuring/harper.mjs /tmp/harper .cache/eval/lt.jsonl .cache/eval/harper.jsonl $part 4 & done; wait
python3 -I wip/measuring/join.py .cache/eval/harper.jsonl

# 4. The table, and missed.json and false.json to read through.
python3 -I wip/measuring/score.py .cache/eval/lt.jsonl .cache/eval/ours.jsonl .cache/eval/harper.jsonl
```

On 29 December 2026:

```text
ours  : found 28.0%, with the right correction 24.0%, other marks per wrong sentence 0.048, right sentences marked 10.4%
harper: found 22.7%, with the right correction 15.4%, other marks per wrong sentence 0.128, right sentences marked 31.3%
```

- **LanguageTool changes daily.** The file used here has the SHA-256
  `b36a72ac961d90ad3ef60a81b28cf909e44bb3d9a5ad48ad685bb7082413eb36`. With another
  one the sentences differ, so measure both states of the corrector on the same file.
- **The sentences are LGPL.** Measure with them. Never copy a rule or a sentence of
  theirs into the corrector or into this repository.
- **They are hard and one of a kind.** A gain here may not be one for a writer. Read
  what a change marks in real prose as well: `corrector-tools census`.
