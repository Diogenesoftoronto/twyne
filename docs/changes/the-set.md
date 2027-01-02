# The set: change summary

The Scene bench is gone. In its place a scene has a **set**: a plan of the place, drawn from the writer's own words, with the people on their marks. A picture of a scene is pleasant; what a prose writer needs is to know what is true there. Can she see the clock from the door? Who has the low sun in their eyes? Would he have heard that? The set works these out from the plan and lays them beside the sentence that says otherwise. The writer decides which of the two is wrong, and "Leave it" is always an answer.

## What a writer can now do

- **Put a place up.** Four walls, then the things the scene mentions, each waiting in a tray with the words that brought it. Doors, windows, furniture, a store room for what the words forgot, north, a date and a town. A place is kept for other scenes and can have states ("as it stands", "after the fire").
- **Stage it.** People stand, sit, kneel or lie, come in and go out at a sentence. Choosing a sentence shows everybody where they are in it.
- **Read the page against the plan.** Sight (mirrors included), reach, steps, doors, sun, the hour, and an estimate of who hears whom. A disagreement shows the words, the plan and the line of sight together. When it is not clear who "he" is, the set asks.
- **Look from somebody's eyes.** A pen drawing made from the plan, free and without a network, large enough to walk about in.
- **Keep what the Scene bench was good at.** What the passage gives each sense, ideas of the writer's own kept apart from the page, a picture made from the words alone and read back against them, narration, live worlds. Ideas and pictures saved with the bench still open.
- **Have it painted**, if they want to, by World Labs' Atlas (below).

Everything except Atlas, pictures from the words, model narration and live worlds needs no account and no model.

## Beside the page

1. **At the line.** Shift F8, or "The set at this line" on a selection, opens a slip in the margin: the plan in small, who is where, the light, and what this sentence and the plan disagree about. The manuscript does not move, and typing on puts the slip away.
2. **On the board.** The slip can be kept there. It follows the cursor and rests while the writer types.
3. **The room.** From the desk bar, `/set`, or "Open the set". It has undo, everything can be placed and moved with the keyboard, and the way back leads to the same sentence.

## How Atlas is connected

- **Whose key, whose money.** The writer's own World Labs key and account. Twyne sells no credits for it and has no key of its own. The writer has to be signed in to Twyne, because the key is kept there: sealed (AES-GCM, bound to its owner), never sent back, shown only by its last four characters, and removed when the writer forgets it or deletes the account.
- **What is sent.** Before anything goes, a docket shows it: a depth picture of the plan with nobody in it, the words (which can be edited), or the writer's own photograph. It says where they go and what is known about the price. World Labs publishes a price only for the walkable worlds ($0.50 a draft, $5 a fine one), so for paintings the docket points to the writer's rate card. "Send it" is the only key that spends.
- **One press, one job.** Each job has its own number. If the answer is lost, the same number is sent again, so it is charged once. A job is picked up again after a reload, and can be stopped as far as World Labs allows.
- **What is kept.** Paintings, worlds and unfinished jobs stay on this device, and are not part of a backup. Twyne's server stores the sealed key and nothing else; pictures only pass through it.
- **What can be made.** One view, the whole room from eight sides, a world to walk about in, and the same from a photograph of a real place.

## How it is built

- **`src/utils/set/`**: the set without any interface. `model`, `geometry`, `sight`, `hear`, `walk`, `sun`, `light` (what is true), `page`, `claims`, `staging`, `stage` (what the words say, and the two compared), `edit`, `tray`, `spots`, `drawing`, `view` (the plan and the drawn view), `desk`, `store`, `settle`, `backup` (saving). `read.ts` is a small read API for other tools, such as the story wall: who sees or hears whom at a sentence, and how long it takes from one place to another.
- **`src/utils/set/atlas/`**: the contract, the docket's terms, the jobs (`press.ts`), the pictures kept here (`prints.ts`) and the splat viewer (`world-view.ts`).
- **`src/components/set/`** and `src/components/rooms/scene-room.tsx`: the slip, the board's tab and the room.
- **Convex**: `convex/atlas.ts`, `convex/lib/atlasRequest.ts`, `convex/lib/sealed.ts`, a new table `atlasKeys`, three rate limits, and the key's place in account deletion and export. All of it is additive.
- **On the device**: plans, stagings and pictures live in IndexedDB. Plans and stagings go into Twyne backups and the account export (`sets.json`). A collection's chapters share their places; a chapter that leaves takes along those its scenes use.
- **Weight**: the splat viewer needs `three` and `@sparkjsdev/spark`, about 1.2 MB compressed. They are imported when a world is opened.
- **Removed**: `scene-bench.tsx`, its styles, stories and benchmark, and with them the bench's "pressure" reading by a model, its brief for other tools, and asking the room from the bench.

**To deploy**: the Convex changes have to be deployed before Atlas works; everything else works without. No new environment variable is required. `KEY_SEALING_SECRET` (16 characters or more) is recommended, set before the first writer leaves a key: without it keys are sealed under `BETTER_AUTH_SECRET`, and changing the one in use means every writer has to leave their key again. `WORLDLABS_API_URL` is for tests.

## How it was checked

- **Unit tests**: 300 pass. They cover the set, backups and the account export, the scene helpers that were kept, and the Manual's guides. Sight lines, distances and the height of the sun are compared with values worked out by hand.
- **Convex**: 14 tests pass against the stand-in for World Labs, and the folder type-checks.
- **In a real browser**, on a development server: 12 end-to-end tests, seven for the set and five for the instrument dock. Ten passed in one run. The other two failed through faults in the tests themselves and passed once those were corrected, so all 12 have not yet run together. They put a place up, stage two people, find the sentence the plan disagrees with, leave it, undo, and come back to it after a reload; open the slip at the line; work the plan with the keys alone; hold the room to 390 px; and take Atlas from the key to the painting with a reload in the middle, and through a refusal for want of credit.
- **By eye**: every picture in the Manual's new guide, the room in the dark theme, and a chapter joining a collection. Its plan moves with it, and the key that throws a place away then says that another chapter uses it.
- **Reviewed**: the logic and the Atlas side. What held against the code was fixed or is meant that way. The fixes, and the screens for the first time, were sent to the review agents on 29 December. No answer had come when this was written.
- These files type-check, and lint reports no errors and one warning.

## Not tried against the real service

Nothing has ever been sent to World Labs. Atlas was built from its public documentation and run against a stand-in that follows it. Only a real key can show:

- whether the paintings follow the plan well enough to be worth the money, and whether the eight sides agree with each other;
- whether a world built from them has the plan's scale, so that the people stand on its floor;
- whether browsers may read the result files directly (if not, they come through Twyne in parts, which has been tested only with the stand-in);
- `refine` and `draftSplat`, which World Labs' guide describes and its API reference does not;
- real prices, waiting times, and what stopping a job saves.

No real image model, voice or live world was tried from the set either.

## Missing or wrong

- The page is read by rules written for English. What they do not understand they leave alone, so the set misses a claim rather than inventing one. Other languages have not been tried.
- Hearing is an estimate from the loudness of a voice, the distance, what stands between and the noise of the place. It knows nothing of echo.
- Plans stay on the device they were drawn on. They travel in a backup, not by sync.
- In the drawn view a name can be printed across something nearer ("ticket counter" over the lamp that stands on it), and names crowd where small things lie together.
- The slip at the line has not been looked at on a phone's width or in the dark theme. The room has.
- In a production build the splat viewer stays out of the first load and out of the opening of the set. What it weighs when a world is walked through was measured from its packages only.
- The Manual's picture baselines (`e2e/manual-instruments.e2e.ts`) still show the old guide, and one spoken sentence of its narration still says "Scene bench".

## What comes next

1. Deploy Convex, then one supervised trial with a real World Labs key: one view, one room, one draft.
2. Approve the privacy policy and the privacy ledger. Their new text names World Labs and needs a date.
3. Read what the review agents say: `entire-review set-room` and `set-beside` (the screens and their styles), then `set-atlas`, `set-truth` and `set-desk` (the last fixes). Nobody but their author has read the browser tests.
4. Keep names clear of each other in the drawn view, and look at the slip on a phone and in the dark theme.
5. Let the story wall use `read.ts`.
6. New picture baselines for the Manual, and that one sentence of narration.
