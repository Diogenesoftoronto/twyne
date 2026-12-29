# The corrector

Twyne's corrector of the press: spelling, grammar, punctuation, style and tone,
read on the writer's own device. Nothing a writer types leaves the browser, and
nothing is asked of a language model.

It replaced Harper (`harper.js`), and it is written twice:

- **`blood/`** is the version the app runs, in the Blood language,
  built to WebAssembly.
- **`rust/`** is the same engine in Rust. The native app can link it as a crate,
  the tools here are built on it, and it is what the Blood version is held to.

Both read one file, `dist/english.pack`: the words, their vectors, the weights
and the rules. `conformance/` compares the two byte for byte, so a change is not
finished until it is in both.

## How a paragraph is read

1. **Tokens** (`tokens`): bytes become words, points and sentences.
2. **Tags** (`tagger`): which part of speech each word is, here.
3. **Slips** (`slips`, `spell`, `confuse`): spelling, doubled words, capitals,
   and words written for one another.
4. **Rules** (`rules`, from `data/rules/`): patterns over words, tags and meaning.
5. **Grammar** (`grammar`): agreement, verb forms, articles, pronouns.
6. **Points** (`points`, `dates`): punctuation, spacing, quotation marks, and days
   that never were.
7. **Style** (`style`, `scales`): wordiness, passive voice, repetition, jargon.

Each paragraph also leaves a small digest. The whole piece is judged from the
digests (`whole`), so an edit means reading one paragraph again, not the book.
The type case (`case`) offers words that could stand where one word stands.

Every note there is lives in `data/notes.txt`, with what it says and why.

## What the vectors do

The pack carries published static embeddings: `potion-base-8M`, reduced to 96
whole numbers for each piece of a word. There is no neural network to run; a
word's meaning is a sum of a few rows. Nearly every pass leans on them:

| Part        | What meaning decides                                                                  |
| ----------- | ------------------------------------------------------------------------------------- |
| Tagger      | What a word is doing, from what its neighbours mean.                                  |
| Spelling    | Which of the near words was meant, from what the sentence is about.                   |
| Wrong words | _affect_ or _effect_, _form_ or _from_: which one suits the place.                    |
| Rules       | A step may ask for a word _like_ another (`~word`) instead of listing them all.       |
| Said before | Two sentences that say the same thing in other words.                                 |
| Voice       | Three scales: plain to formal, cool to warm, thought to seen.                         |
| Type case   | Which other words are near, how each suits the sentence, and where it sits on scales. |

The weights fitted on top are small and linear. `fit/` holds the scripts.

## Layout

| Folder         | What it holds                                                                        |
| -------------- | ------------------------------------------------------------------------------------ |
| `blood/`       | The engine in Blood.                                                                 |
| `rust/`        | The engine in Rust, with its tests.                                                  |
| `data/`        | What people write and edit: rules, notes, sets of confusable words, scale anchors.   |
| `fitted/`      | What `fit/` made: the word list, forms, vectors and weights. Do not edit by hand.    |
| `fit/`         | Python scripts that make `fitted/` from the open sources below.                      |
| `tools/`       | A Rust command that builds the pack and measures the engine.                         |
| `conformance/` | Sentences both versions must mark, or leave alone, and the byte for byte comparison. |
| `src/`         | What the app imports: a client, a worker, and the reader that keeps results fresh.   |
| `dist/`        | The built pack and engine. Checked in, because the web build has neither toolchain.  |

## Building

You need Rust with the `wasm32-unknown-unknown` target, Blood 0.0.23, and Bun.

```bash
./build.sh           # everything: pack, rust, blood, compare, ship
./build.sh pack      # after a change in data/ or fitted/
./build.sh rust blood
./build.sh compare   # both versions over every case
./build.sh ship      # put the Blood version in dist/, if the two agree
```

```bash
cargo test --release --manifest-path rust/Cargo.toml   # reads dist/english.pack
cd blood && blood check . && blood test .              # tests compile only what they reach
bun test packages/corrector                            # from the root of the repository
```

## Changing what it says

- **A rule**: add a line to the right file in `data/rules/`. The top of
  `data/rules/0-sets.txt` lists the word sets; the files show the notation.
- **A note's wording**: `data/notes.txt`.
- **A pair of confusable words**: `data/confusables.txt`, then `fit/confuse.py`.
- Then add the sentence it should catch, and one like it that it must leave
  alone, to `conformance/cases.txt`, and run `./build.sh`.

A mark that is wrong costs a writer more than one that is missing. Try a new rule
on real prose before keeping it.

## Using it

```ts
import { corrector } from "../packages/corrector/src";

const house = { dialect: "gb", kept: [] };
const findings = await corrector().line(house, { sort: "paragraph", text });
```

`read()` takes a whole piece and reads again only the paragraphs that changed. The
app's side of this is in `src/components/copy/` and `src/utils/copy-desk/`; see
[the copy desk](../../docs/changes/copy-desk.md).

## Measured

On 29 December 2026, with the files in `dist/`:

| 8,430 sentences with one known mistake, 11,132 without | Corrector | Harper 2.13 |
| ------------------------------------------------------ | --------- | ----------- |
| Mistakes found                                         | 28.0%     | 22.7%       |
| Found, with the right correction offered               | 24.0%     | 15.4%       |
| Other marks per wrong sentence                         | 0.05      | 0.13        |
| Right sentences marked as wrong                        | 10.4%     | 31.3%       |

The sentences are the examples LanguageTool keeps for its own rules: hard, often
one of a kind, and the right ones are near misses made to catch a careless rule.
Everyday writing is easier. Read the table as a comparison, not as "it finds 28%
of mistakes". The scripts that made it, and how to run them again, are on the branch
`wip/corrector-wider-grammar` in `packages/corrector/wip/measuring/`. **Harper is still ahead** on punctuation (17% found, against 8%),
typography (39, 12), names (45, 8) and compound words (24, 7).

- **On published prose** (60,000 words each of Wikipedia, novels and web pages)
  it calls 3 to 5 words in 1,000 misspelled: names, foreign and technical words,
  old spellings, and real slips. It marks 1 to 4 other things in 1,000 words as
  wrong, and has 13 to 15 opinions about style.
- **Spelling:** the first guess is right for 90.6% of misspelled words, and the
  right word is among the first five for 97.7%.
- **Tagger:** agrees with spaCy on 96.4% of words.
- **Speed:** a piece of 48,000 words is read in 1.8 seconds, off the page's
  thread. After an edit it is up to date in about 20 ms.
- **Size:** 8.0 MB (4.8 MB over the network, once). Harper's one file was 20 MB,
  8.3 MB compressed.
- **The two versions** gave the same bytes at every step, for all 421 test lines and
  1,800 lines of novels, Wikipedia and web pages, in four dialects. They take the
  same time.

## Known faults

- One unbroken word of 100,000 letters stops the Blood version and hangs the Rust
  one. The web reader notices the stop and skips that passage.
- `fit/forms.py` has some verbs wrong (_hoped_ to _hop_, _stared_ to _star_, _rented_
  to _rend_), which spoils the odd correction and synonym.
- _dessert_ and _desert_ are missed both ways, and French phrases and old first
  names are marked as misspelled.
- The passive note asks who does it even when the sentence says so.
- `“Where are you going,” he asked.` is not caught, nor a full stop before a speech
  tag; _remarked_ and _responded_ are not known as verbs of speech.
- "Said before" is right only a third to half of the time, so it stays an opinion.
- Without the word pack both versions stop on most questions. The app never asks
  before the pack has arrived.

A wider grammar pass, in Rust only, finds 30.2% on the table above and offers the
right correction for 26.3%. It is parked on the branch
`wip/corrector-wider-grammar`, because the Blood version does not have it yet.

## Where the words come from

The texts themselves are not in the repository; only what was worked out from
them is. The licences travel with the app in `public/licenses/corrector.txt`.

| Source                                                                        | Used for                        | Licence           |
| ----------------------------------------------------------------------------- | ------------------------------- | ----------------- |
| [SCOWL](http://wordlist.aspell.net/) 2020.12.07 and VarCon                    | Which words there are, dialects | permissive, SCOWL |
| [CMUdict](https://github.com/cmusphinx/cmudict)                               | How words sound                 | BSD               |
| [WordNet 3.0](https://wordnet.princeton.edu/)                                 | Synonyms for the type case      | WordNet           |
| [potion-base-8M](https://huggingface.co/minishlab/potion-base-8M) (Model2Vec) | What words mean                 | MIT               |
| C4, Wikipedia, Project Gutenberg                                              | Counts and fitted weights       | statistics only   |

LanguageTool's example sentences and the English Web Treebank were used to
measure the engine, never to build it. None of their text or rules is here.
