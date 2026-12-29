# The wider grammar pass: where it stands (29 December 2026)

The main tree has the six repairs, in Rust and Blood. This lab has those and the wider pass, in Rust only.
Nothing of the wider pass is in the main tree or in Blood.

| | found | right fix | other marks | right sentences marked |
|---|---|---|---|---|
| main tree | 27.9% | 24.1% | 0.048 | 10.5% |
| this lab | 30.2% | 26.3% | 0.049 | 10.7% |

New marks in 990,000 words of edited text: 31, nearly all real mistakes; 14 old ones gone.

## Files here
- `rust/src/grammar.rs`, `data/rules/grammar.txt`: the wider pass. Copies: `.cache/try/grammar.10.*`. `.orig/` is the main tree as it was at 12:48.
- `tools/src/say.rs` and `main.rs` have three lab-only commands (`hidden`, `prior`, `people`). Never bring them over.
- `./all.sh [files]` builds, scores, marks edited text and tries my own sentences, in about 40 seconds.
- `.cache/try/{repairs,forms,agree,agree2}.txt`: my own sentences, `+` to be marked and `-` not. They are the source for `conformance/cases.txt`.
- `.cache/eval/words.py s,is,are,... 0 200` lists what is still missed. Those sentences are LGPL: read them, never copy them.
- The Blood copy to build is `.cache/port/grammar_repairs`: Blood will not load `.cache/port/grammar`, as this lab has symbolic links in it.

## Next, in this order
1. Agreement: the 57 sentences of `agree2.txt` that do not come out right. An adverb before the verb, *need*, words between commas, *there really is*, *who want*, a second verb after *and*, questions with *this* and *you*, *like this one*, *they all wants*, a clause after *think* or *as*, *the number of*.
2. After a helper: *don't needs* (the guard for *needs* should only follow *must*), *does ... forgets* with *to* later on, *help him sleeps*.
3. Number: a noun for one after *a lot of*, *kinds of*, *all*, *a few*, a figure, *there are*, *two of my*.
4. *it* for *its* before a noun; *other* for *others*; *do* for *done* and *due*; *a lots of*, *each times*, *in this regards*.
5. Words left out: *to* between verbs, *is* and *are*, *be* after a modal, *the* before places.
6. A verb written for its noun, *X and I* after a preposition, *-ing* or *to*, prepositions.
7. Read the marks in the `test` set, which nobody has read yet.
8. Port to Blood, compare, time the first reading (at most a tenth slower), then bring it over.
