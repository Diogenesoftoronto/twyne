# Unfinished work on the corrector

**This branch is for keeping, not for merging.** The app and the tests do not use
anything in this folder. It holds two experiments that were stopped half-way on
29 December 2026, and the scripts that measured everything, so that they can be
picked up on any machine.

| Folder             | What it is                                                                                                   | What it would bring                                                                                    | Read first                           |
| ------------------ | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ | ------------------------------------ |
| `measuring/`       | The comparison with Harper on LanguageTool's sentences                                                       | A number for every change                                                                              | [README.md](measuring/README.md)     |
| `wider-grammar/`   | A wider grammar pass, in Rust only: `grammar.rs` and `grammar.txt` in full, and the sentences used to try it | Finds 30.2 % instead of 28.0 % of the mistakes, for 0.3 points more right sentences marked             | [NEXT.md](wider-grammar/NEXT.md)     |
| `slips-and-names/` | Tools for confused words, names and compounds, and a hand-written list of names                              | Our weakest kinds after punctuation: names 8 % found against Harper's 45 %, compounds 7 % against 24 % | [NOTES.md](slips-and-names/NOTES.md) |

## Picking it up

1. The files here are whole copies, not patches. Compare them with the ones they
   came from: `wider-grammar/grammar.rs` with `rust/src/grammar.rs`,
   `wider-grammar/grammar.txt` with `data/rules/grammar.txt`, and
   `slips-and-names/tools/` with `tools/src/`.
2. The notes name folders in `.cache/`, which is not in git:
   - `.cache/eval` holds the sentences and the results: see `measuring/`.
   - `.cache/sources` holds the open word lists and the vectors.
     `packages/corrector/README.md` links each of them.
   - `.cache/text/c4.txt`, `wiki.txt` and `gut.txt` are 1.5 GB of ordinary prose
     (samples of C4, Wikipedia and Project Gutenberg), one paragraph to a line. They
     are needed to fit the weights again, not to build or to measure. Any samples of
     that kind will do; then
     `corrector-tools count .cache/text/counts.tsv c4=... wiki=... gut=...`.
   - `.cache/port` was the workbench of 29 December and is gone. What it held that is
     worth keeping is here.
3. A change is finished when it is in Rust **and** in Blood, and
   `conformance/compare.ts` finds the same bytes in both.
4. The evaluation sentences are LanguageTool's, under the LGPL. They are for
   measuring. Never copy a rule or a sentence of theirs into the corrector.
