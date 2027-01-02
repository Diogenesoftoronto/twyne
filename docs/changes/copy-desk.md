# The copy desk: change summary

The Grammar tab is now the **Copy desk**: a copy editor's reading of the whole
piece, made on the writer's own device. Harper (`harper.js`, 20 MB of
WebAssembly) is gone. In its place is Twyne's own engine, written in Blood and
again in Rust, with word embeddings at the centre of it
([how the engine works](../../packages/corrector/README.md)).

## What a writer can do now

- **See the whole piece at a glance.** The galley strip draws every sentence as a
  stroke. It can show length, or how plain, how warm and how concrete the prose
  is, beside the tone the dossier asks for.
- **Correct with two pencils.** _Put right_ holds what is wrong: slips, grammar,
  points. _Weigh_ holds what might be better: length, words, voice, house style.
  They never mix, so an opinion never looks like an error.
- **Read real proof marks.** Each line shows the writer's own words with the
  correction set in, and the sign a proofreader would use. The reason is a click
  away and says why, not only what.
- **Decide once.** Take the correction, let it stand, or keep a word for the
  story. The same slip in several places is one line, and _N sure_ puts right
  everything that leaves no doubt. One undo takes any of it back.
- **Stay on the page.** Marks sit under the words they are about. Click one, or
  press **F7** for the next, and a slip opens beside the line. Nothing is added to
  the manuscript until a correction is taken.
- **Find another word.** With the caret in a word, the type case lays out what
  could stand there instead, from plain to formal, cool to warm or thought to
  seen, already bent to the form the sentence needs.
- **Keep house rules.** Standing orders set the English (US, British, Canadian,
  Australian) and what the desk should never raise. They can go into the House
  charter, so the editors know them too.

It knows the names in the story, reads dialogue more gently than narration, and
says so plainly when a page is not in English instead of marking all of it.

## Why it is better than what it replaced

Both read the 19,562 example sentences LanguageTool keeps for its own rules. They
are hard ones, so read this as a comparison, not as a share of everyday mistakes:

|                                | Copy desk | Harper |
| ------------------------------ | --------- | ------ |
| Mistakes found                 | 28.0%     | 22.7%  |
| With the right correction      | 24.0%     | 15.4%  |
| Right sentences marked wrongly | 10.4%     | 31.3%  |

- **It cries wolf a third as often.** That matters most to a writer: a desk that is
  often wrong is soon ignored. Harper still finds more in punctuation, typography,
  names and compound words, and those come next.
- **Always up to date.** A piece of 48,000 words is read in under two seconds while
  the page stays free. After an edit the reading is current in about 20 ms.
- **Private.** No text leaves the device and no model is called, so it works
  offline and costs nothing to run.
- **Smaller.** 4.8 MB over the network, once, where Harper took 8.3 MB.
- **It understands likeness, not only patterns.** Vectors decide which misspelled
  word was meant, whether _affect_ or _effect_ suits the place, whether two
  sentences say the same thing, and which synonyms belong in the sentence.

## How it is built

| Part                             | Where                                                                           |
| -------------------------------- | ------------------------------------------------------------------------------- |
| The engine, twice, and its data  | `packages/corrector/`                                                           |
| The desk of an open manuscript   | `src/components/copy/copy-desk.ts`                                              |
| The board: strip, pencils, proof | `copy-panel.tsx`, `galley-strip.tsx`, `decide.tsx`, `kept.tsx`, `type-case.tsx` |
| The slip beside a line           | `copy-slip.tsx`, placed by `src/components/editor/beside-line.ts`               |
| The proof marks                  | `marks.tsx`, also used on the landing page                                      |
| Decisions, edits, what stands    | `src/utils/copy-desk/`                                                          |

The engine runs in a worker. Marks are painted with the CSS Custom Highlight
API, so reading never touches the document. After an edit only the paragraph that
changed is read again. The old personal dictionary is carried over into kept
words.

`server.js` now compresses and caches the word pack and the engine like any other
build asset. The pack's sources and licences are in
`public/licenses/corrector.txt`.

Also changed on the way: `struggle-tracker.ts` asks the desk whether a sentence is
spelled; the landing page and the manual show the copy desk; and the space at the
end of a justified line now hangs instead of pushing the next line in.

## How it was checked

- **The engine:** 23 Rust tests and 34 Blood tests pass, among them 370 sentences
  that must be marked, or left alone. Both versions gave the same bytes at every
  step on those and on 1,800 lines of novels, Wikipedia and web pages.
- **The desk:** 60 unit tests for decisions, edits, passages, spellings and the
  reader. They run in the project's own test command.
- **In the real editor,** by scripts that drive a browser: both pencils, the slip,
  F7, keeping and letting stand, undo, the type case, an empty piece, a piece in
  French, a long piece, and the message when the engine cannot load; at 1440, 600
  and 400 pixels wide, in a light and a dark theme.
- **Typing:** in a piece of 800 paragraphs, on a processor slowed to a quarter, a key
  took 38 ms with the desk reading and 33 ms without it (median).

## What is missing or wrong

- **Only half reviewed.** The review agents read the desk and found three faults, now
  mended. The desk was sent again with the repairs. What they say about those and
  about the engine in Rust was still to come.
- **Punctuation is the weak side.** Speech in particular: a comma or full stop in the
  wrong place around _he said_ is mostly missed.
- **English only.** Pieces in other languages are left alone.
- **It stays on one device.** Kept words, decisions and the chosen English are not
  synced between devices.
- Suggestions are drawn from likeness, and some are odd: _desert_ for _dessert_ is
  missed, and a rare word may be offered a strange neighbour.
- Not tried: a read-only piece (there is a Storybook story for it, not yet looked
  at), a screen reader, and any browser but Chromium. The time it takes on the page's own thread in a very
  long piece was not measured once the first reading is done.
- What the engine itself gets wrong is listed in
  [its readme](../../packages/corrector/README.md#known-faults).

## Next

1. The rest of the review (`entire-review corrector-rust`, and `copy-desk` for the
   repairs), and what it finds.
2. Punctuation in speech, commas before _but_ and _and_, hyphens, and names: where
   Harper is still ahead.
3. Bring the wider grammar pass (branch `wip/corrector-wider-grammar`) to Blood. It
   finds two more mistakes in every hundred and marks about as many right
   sentences (10.7%).
4. Link the Rust version into the native app, which has no grammar engine yet.
5. Keep words and decisions with the account.
