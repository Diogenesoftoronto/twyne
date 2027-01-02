# Tools for professional writers: where things stand

29 December 2026. Twyne has been a room to write in. This work makes it the place
where a professional writer also gets the rest done: correcting, typesetting,
plotting, staging a scene. There are five pieces, each with a note of its own.

| Piece                                   | What it is worth to a writer                                                                                                                                       | State                                                         |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------- |
| [The copy desk](copy-desk.md)           | A copy editor's reading of the whole piece, private and instant. Finds more than the old Grammar tab and wrongly marks a third as many right sentences.            | Works. Punctuation is its weak side.                          |
| [The composing room](composing-room.md) | Pages that look designed, chosen by looking: eight templates, house style, figures that belong, covers. The same design goes to PDF, print, HTML, e-book and Word. | Works. Not yet tried with real publishing.                    |
| [The story wall](story-wall.md)         | Finds plot holes while the book is being written: clues never paid, alibis that cannot hold, people who know too soon.                                             | Works. No writer has used it yet.                             |
| [The set](the-set.md)                   | Knows what is true in a scene: who can see whom, where the light falls, who heard it. Marks the sentence that says otherwise.                                      | Works. World Labs' Atlas is built in, never tried with a key. |
| [The native app](native-app.md)         | Writing without a browser, offline, in Rust.                                                                                                                       | A usable writing desk. **Not** a replacement for the web app. |

## One idea behind the four on the web

A tool that takes a writer out of the sentence costs more than it gives. So each
comes in three sizes, and the smallest is always enough to begin with:

1. **In the line**: a slip beside the words in hand. Typing on puts it away.
2. **Beside the line**: a tab on the board that follows the caret.
3. **A room of its own**, for the hour when the book, and not the sentence, is the
   work. The way back leads to the same caret. The copy desk needs no room.

None of them changes the manuscript until the writer says so. None needs an
account or asks a model, except where a writer has a scene painted, spoken or
walked through, and then the set says beforehand what will be sent and to whom.

## What has to happen before it is live

This was merged into `main` on 1 January 2027 at the owner's word. Every push to
`main` deploys the web app and Convex. Still to settle:

- **Convex:** one new table (`atlasKeys`) and one new file of actions, both
  additions. Only Atlas needs them.
- **`KEY_SEALING_SECRET`** (16 characters or more) should be set before the first
  writer leaves a World Labs key. See [deployment](../DEPLOYMENT.md).
- **The privacy policy** now names World Labs. Its text needs approval and a date.

## How the whole was checked

The five pieces were laid on the last commit in a clean copy, without the older
unfinished work that was still in the checkout, and checked there as one. The four on
the web each have a chapter in the app's Manual.

- **Build:** `bun run build` passes: client, server, types, and lint without errors.
- **Unit tests,** as CI runs them: 3,754 pass, 214 are skipped, 4 fail. The same 4
  fail on the last commit without this work. Three look for lines of source that were
  rewritten earlier (`ai-settings-routing-wiring`, `byok-feature-coverage`,
  `personas-markdown-wiring`); `background-research` passes by itself and trips over
  something another test file leaves behind. When the machine is very busy, three more
  can run out of time (`draft-sheet`, and the setting-up of `typst/serialize`).
- **With today's `main`** (`35b030c0`): merges without a conflict, the types of the two
  together are right, and of the tests 3,821 pass and the same 4 fail.
- **The built app in a browser:** a paragraph typed and corrected, a correction taken
  back, and each room opened. The landing page and an empty manuscript load none of
  the heavy parts. The corrector comes with the first words, compressed; the
  typesetter, its typefaces and the 3-D painter only when their room asks.
- **What leaves the device:** apart from the web fonts the app has always loaded,
  nothing. This check found the composing room fetching some twenty typefaces from a
  public server for no reason; that is mended, and a test holds it.
- **Review:** the project's review agents read the copy desk, the story wall and the
  logic of the set, and what held against the code was mended. In the copy desk a late
  reading could replace a newer one, "Take it back" could undo newer writing, and an
  old browser lost its own spelling marks. On 29 December fifteen parts were sent just
  as they are committed here, the set's screens for the first time. The agents had
  stopped answering that afternoon, so nobody had read them when this was written.
  Never sent: the corrector in Blood (its answers are compared with the Rust engine's,
  byte by byte), the lines that join the tools to the web editor, and part of the
  native app.

**Not checked:** any browser but Chromium, a phone, a screen reader, real accounts and
sync, and the app with Convex behind it. The editors' portraits were missing on this
machine. Each note says what was checked in its own part, and what was not.

## Where to begin next time

1. **Review.** Read what the review agents say: `entire-review` and a name.
   - Never read before: `corrector-rust`, `composing-design`, `composing-room`,
     `composing-typst`, `native-model`, `native-view`, `set-room`, `set-beside`.
   - Sent again with their last fixes: `copy-desk`, `story-engine`, `story-line`,
     `story-room`, `set-atlas`, `set-truth`, `set-desk`.

   "No findings" can also mean that nobody has read it, and old findings stay on the
   list as open; `entire trail timeline` shows what came when. Then send the joins
   with the editor and the rest of the native app.

2. **Let writers use it.** All testing so far was our own. One novelist and one
   person who sends out reports would teach more than another month of building.
3. **Atlas with a real key:** one view, one room, one draft, with somebody watching.
4. **Punctuation in the corrector,** where Harper is still ahead, then the wider
   grammar pass (branch `wip/corrector-wider-grammar`).
5. **Sync.** Walls, sets, the House's look, kept words and decisions all stay on the
   device they were made on.
6. **The native app,** in the order its note gives. The corrector's Rust version is
   ready to be linked in.
7. **CI and the four old failures.** The last run on `main` (9 December) never reached
   the tests, because its Dagger engine did not start. Until that is mended, nothing
   checks a merge but us.
