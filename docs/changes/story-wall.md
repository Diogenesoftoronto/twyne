# The story wall: change summary

A mystery is two stories: **what happened**, and **how it is told**. The hard
problems of the form lie between the two, and a page of prose shows only the
second. The story wall lets a writer file words from the manuscript as they
write, sets the two orders against each other, and answers in code what a careful
reader would ask. Plot holes are usually found by readers, when it is too late;
here they show while the book is still being written. It asks no model and needs
no account.

## What a writer can do now

- **File from the line.** Select words and press **Ctrl/Cmd+Alt+K**, or the small
  diagram beside the selection. They are filed at once as a clue, a happening,
  somebody's word, a fact or a law, with a first guess at who, where and when. A
  slip beside the line lets the writer change any of it, or simply type on.
- **See what a scene owes.** The board's Story tab follows the caret: where and
  when the scene is, who is there and what they know coming in, what the page
  plants or pays, and what is overdue.
- **Open the wall.** One sheet with two rulers, the clock and the chapters, and
  hairlines between them. Seven views read the same sheet:
  - _Threads_: clues never planted, never paid, planted too close to the answer,
    or said once long before it.
  - _Whereabouts_: everybody against the clock, where they were and where they say
    they were, with the time it takes to get from one place to the next.
  - _Who knows_: what each person and the reader has learnt by any page, and who
    acts on something they cannot know yet.
  - _Suspicion_: which answers still stand at each chapter.
  - _Because_: what led to what, what has no cause, and what falls without it.
  - _Laws_: what a rule of the world allows, costs and stops at. Who, where, which
    hours, how often and with how many looking on are checked exactly.
  - _People_: wants, secrets, ties and voice, which scenes they are in, and where
    the text says a thing about them two ways, with both passages quoted.
- **Ask what if.** Drag a happening to another hour, a scene to another place in
  the telling, or choose another culprit. What breaks is listed, with the passages
  that still tell it the old way. Keep it, set it aside, or put it back.
- **Leave times vague.** "Ten years ago", "at supper" and "just before nine that
  night" all find their place in the order. The writer's words stay as written.
- **Ink what the wall noticed.** People, places, hours and scene breaks found in
  the text wait in pencil. Pencil never counts until the writer inks it.

An empty wall offers a finished six-chapter example to walk around in, which is
lent and never saved. What has not been filed is listed as "not known" and never
held against the story. It is not only for mysteries: a family saga can use the
clock and the people, a fantasy the laws.

## How it stays out of the way of writing

- The words are filed before the slip can be read, and typing puts it away.
- Marks in the text are off until asked for. They are painted over the page, so
  the manuscript itself is never changed: not by filing, by trying another truth,
  or by keeping it. A new order of scenes stays on the wall.
- The Story tab appears only once something has been filed.
- Leaving the wall by a passage puts the writer on those words.

## How it is built

| Part                                                | Where                                                                                  |
| --------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Records, times, and the tie to a passage            | `src/utils/story/types.ts`, `time.ts`, `anchors.ts`, `model.ts`                        |
| The questions, one file each, and the margin's list | `whereabouts.ts`, `knowledge.ts`, `suspicion.ts`, `causes.ts`, `laws.ts`, `queries.ts` |
| What if, pencil, first guesses                      | `what-if.ts`, `pencil.ts`, `guess.ts`, `filing.ts`                                     |
| Keeping, joining and removing a wall                | `store.ts`, `shelf.ts`                                                                 |
| The open story, the slip and the board's tab        | `src/components/story/story-desk.ts`, `story-slip.tsx`, `story-beside.tsx`             |
| The room                                            | `src/components/rooms/story-room.tsx`, `src/components/story/wall-*.tsx`               |
| The example, and a made-up novel to measure with    | `src/utils/story/fixtures/`                                                            |

A wall belongs to the collection its chapters are in, or to the single piece. It
is kept on the device and shares its list of people, places and things with the
set and the copy desk (`names.ts`). It travels in a Twyne backup and in "Export
everything", and in no other export or published copy, because it gives the
ending away. Deleting a piece takes its wall, or its passages on a shared one, along.

## What came from Story Studio, and what stayed there

Taken as ideas: happenings leave marks that say what is there and not what it
means; a clock you can drag; knowing kept apart from being told or lied to; laws
checked in code; branches, turned into "what if" over the same wall.

Left there: its interface, its game vocabulary, and branching for a player. Two
ideas worth having are not built: people with daily routines, and things that can
never be found out.

## How it was checked

Against a short mystery written for it, with a true solution, true and false
alibis, and twelve deliberate holes, at least one for each view. All twelve are
found, and nothing else is flagged.

- **Unit tests:** 169 in `src/utils/story`, all passing on the final code. Its
  files are also clean in the type check, the linter and the formatter.
- **In the real editor, by scripts that drive a browser:** filing from the line,
  the slip and its undo, the board's tab, the wall, the way back to the words, a
  reload, editing around and inside filed words, cutting and pasting them, trying
  and keeping changes by mouse, touch and keyboard, backup and restore.
- **Looks:** Foolscap, Broadsheet and Nightpress at 1440 and 390 px. No text below
  AA contrast, nothing running off the sheet, and reduced motion holds.
- **Speed:** in a made-up novel of 100 scenes, 40 people and 300 filed things,
  trying another hour took 18 to 109 ms and changing the view 82 to 265 ms.
- **Review:** review agents read the engine, the line tools and the room. Each
  finding was checked against the code and the right ones were fixed.

**Not checked:** the last fixes were sent to the review agents on 29 December, and no
answer had come when this was written. Only some of the browser scripts ran again
after them. The very last keeps labels on the clock apart; it was seen to work in the
example, not in the long novel. Only Chromium was tried, and no screen reader.
Correcting the first day where only scenes have times was not tried in the browser.

## What is missing or wrong

- **It stays on one device.** Walls are not synced. Only a backup moves them.
- **No writer has used it yet.** All testing was our own, most of it on one mystery.
- **Restoring an older backup brings deleted things back.**
- **A failed save of the shared name list is silent** (`saveStoryNames`).
- A pair of passages is titled by its first words, which is often clumsy.
- Words cut and pasted elsewhere in the moment before they are filed are not filed.
- Stories set in the years 5 to 36 are shown without their year.

## Next

1. Read the review of the last fixes (`entire-review story-engine`, `story-line` and
   `story-room`), and run all the browser scripts once more.
2. Sync walls between devices. This needs an addition to the backend.
3. Let writers try it on their own books, and cut what they do not use.
4. Remember deletions, and report a failed save of the name list.
5. A cold reader, only when asked: a model that reads up to a page and says whom it
   suspects, quoting the words.
6. Daily routines for people, and things that can never be found out.
