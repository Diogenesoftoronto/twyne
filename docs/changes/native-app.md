# Native app (Rust and GPUI): change summary

The native app in `desktop/gpui` is Twyne without a browser: the same page, the same desk, drawn by GPUI, with documents kept in a local folder. The web app is the reference. This pass set out to finish the port. It got through most of **writing itself** and stopped there, so the app is a usable offline writing desk, not a replacement for the web app: **it is not at parity**. The parity table is in [`desktop/gpui/PORT_PLAN.md`](../../desktop/gpui/PORT_PLAN.md); no row of it is complete.

## What a writer can do now that they could not before

### The page

- **Find and replace** (Ctrl/Cmd+F and H): match case, whole word, regular expression, a count, stepping, replace one or all. "Replace all" is one undo step. Searching changes neither the text nor its saved state.
- **Typing as on the web**: Enter, Backspace, Delete and Tab in lists, tasks, quotes, headings and code; the shortcuts that turn typed marks into structure or typographic signs; addresses that become links; links that open.
- **Pasting** formatted text keeps the structure the web editor keeps and drops what it drops (519 recorded pastes, among them Google Docs' markup). Picture files can be dropped on the page, and copied pictures are taken from the clipboard.
- **Tables**: choose cells with the mouse or keyboard, add and delete rows and columns, merge and split, header rows and columns, cell colours, borders and alignment, drag column widths, "distribute columns". The tools stand beside the table.
- **Pictures**: click to choose, drag a corner to resize, and an inspector for the description, caption, place and width.
- **The page looks like the web's**: margins between blocks, lists, quotes, tables, code, rules, equations and notes were measured in the web editor and set to the same numbers. Marker, link and code inks are painted as there. Pictures painted small are averaged and no longer look ragged.
- **A slip beside chosen words** offers what works here: comment on them, or compare a revision. Alt+F10 moves the keyboard into it.
- **Outline** (Ctrl/Cmd+Shift+O) and a searchable **list of keys** (Ctrl/Cmd+/). A test fails if a key in the list reaches nothing.
- **Autosave while writing**: after a pause of 0.7 s, or 2.5 s after the first unsaved word, so a long burst is no longer unprotected until the writer stops.
- **Fresh ink**: new words are drawn slightly wetter until they are stored.

### The desk

- The header follows the web's: a letterhead, and below it the binder with **Brief, House and Desk**. The formatting ribbon has the web's sizes, order and icons, and the full icon set (107 names) is in the app.
- New slips and panels arrive at the web's speed, and stand still when the system asks for less motion.

### Underneath

- The app's helper programs were rebuilt from today's web sources, and reference recordings that had gone stale were made again (apparatus, step map, steering, page positions).

## How it is built

- `src/editor/` holds the document, its commands and the view. New here: structure, typing rules, links, paste, tables, pictures, find and ink, each in its own file.
- `src/app/` holds the room: one coordinator per feature, so `app.rs` does not grow. `src/*.rs` holds the panels.
- `fixtures/editor/*-web-reference.json` holds the **web editor's own answers**: about 2,500 recorded cases (structure, typing, links, paste, tables, insertion) and the measured page. The `capture-*-web.ts` scripts beside them make them again. Rust tests replay every case; the deliberate differences are listed in the tests with their reasons.
- Four toolkit crates are vendored with small patches. This pass added grid columns of different widths, averaged pictures, and pictures in the Wayland clipboard; `desktop/gpui/vendor/README.md` describes them.

## How to build and run it

From the repository root, with Bun, Rust 1.100 and the Linux libraries GPUI needs:

```bash
bun install --frozen-lockfile
bun desktop/gpui/tools/build-helper.ts
cargo run --locked --manifest-path desktop/gpui/Cargo.toml -- --data-dir /tmp/twyne-try
```

`--data-dir` keeps a trial apart from a writer's own library. The media files in `media.manifest.json` have to be present; a clone without them does not build. `bun desktop/gpui/tools/sync-assets.ts --check` says whether icons, fonts and colours still match the web sources.

## How it was checked

All on 29 December 2026, on Linux, on a machine that was busy with other work:

- **Library tests** (`cargo test --lib --features ui-tests,native-audio`): 789 tests: 775 passed, 5 failed (listed below), 8 are marked as ignored, and 1 has no result (see "Unsettled" below). They were run in parts, because the computer was restarted during the work.
- **App tests** (`cargo test --bin twyne-desktop`, the whole room with real key and mouse events): 134 passed, 1 failed (listed below).
- **Clippy** with warnings as errors: none in the library or the app. `rustfmt` finds nothing in the files of this pass.
- **Against the web**: the recorded cases above are replayed by the library tests. Both apps were photographed at 1280 × 860 with the same page and compared by eye, in the default theme; the last fixes were photographed in the native app only.
- **By hand**: the debug build was driven with real keys and clicks through the ribbon, the slip, find, outline, table tools and picture inspector.
- **Not run again at the end**: the helper programs' own tests (last run: 46 passed, 2 stopped by time limits under load) and the new test for averaged pictures inside the vendored toolkit. Pasting from real programs was not tried: not from Word, not from a spreadsheet, and copied pictures are tested only in the decision which part of the clipboard to take.

Everything ran on a private virtual display (X11, software rendering). Nothing was tried with a real account, a paid provider, a sound device, a printer, macOS or Windows.

## What is missing or wrong

### In what is there

- **Equations** are drawn about 8 % smaller than on the web, and block equations stand 18 px too close to the text around them. The equation editor has no preview. On opening, an equation first shows its source; when it is drawn a moment later, the page below it shifts.
- **Tables**: lines between cells are 2 px instead of 1; head cells are not bold; the tick in a task box is too small. The mouse wheel does nothing while the pointer is over the table tools.
- **Status bar**: still the old one. The web shows the save line with its age and place, the current section, and another word count (224 against 218 for the same page; cause not looked into).
- **Header icons** are a little darker than on the web. The binder is missing on the House page and the Dossier; each has its own way back.
- **Page gauge** at the left edge, the hint on an empty page, and the web's wording in the note and diagram dialogs are missing.
- **Compact header and motion levels** work and the header choice is stored, but the settings have no control for either; motion follows the system.
- **A new draft whose Dossier is cancelled** opens in a plain Markdown field, not in the rich editor.
- **Dragging**: sections can be dragged by their headings, other blocks cannot as on the web. Text dropped from other programs is ignored (files are not). There is no "paste without formatting" yet.
- In long manuscripts the page is about 4 px off the web after 800 px, because line heights are rounded to whole pixels.
- Failing tests, all for work not begun: `rhythm_number_fields_match_the_original_browser_controls` (app), and in the library three checks that recorded writing-tool sources are current (`classification_oracle…`, `integration_oracle…`, `struggle_oracle…`) and two that compare cast texts (`actual_ts_defaults_voice_prompts_and_analysis_export_match`, `retained_analysis_copy_download_grouping_and_known_anchor_gates`). The web changed; the native side has not followed yet.
- Unsettled: the Dossier layout test `capped_folio_uses_source_border_box_gutters_after_real_bounds_notifications` passed in the full run around 13:00 on 29 December. After the last changes (averaged pictures, code blocks, section handles, line weights) it did not finish within five minutes, run alone on a busy machine, while using one processor core the whole time. It redraws the Dossier at nine window sizes in a debug build, so it may only be slow: a smaller sibling passed in the same build and also needs more than two minutes. A slowdown caused by those changes is not ruled out. Run it first next time.
- At 1280 px the outline and the picture inspector cover an edge of the page; whether the web does the same was not checked.
- Dark theme, narrow window, table tools, picture inspector and note pop-ups were not compared with the web by photograph.

### Not built

1. **Writing**: Alternatives (Shift+F7), comment threads beside the line, Find sources and Ask an editor from the slip. The slip does not offer what does not work.
2. **Organising**: the File menu opens the House, saves, imports, exports (Typst, HTML or a Twyne backup, by the ending given in the save dialog), duplicates and archives. Against the web it lacks Word, Markdown and plain text for current drafts, sharing, the publication desk and managing folios. Parts of the House and the Library are missing too.
3. **Settings**: only Appearance exists.
4. **Dossier conversation**: exists in the code, not in the interface; the form works. "Compare a revision" is still the older Sentence Lab.
5. **Editors and AI**: provider code exists with tests; nothing in the interface uses it, so no request is ever sent. The web's newer cast prompts and hallmarks are not carried over.
6. **Accounts, sync, sharing, publishing**: preparatory code only. There is no sign-in.
7. **Narration and voice**: the audio code is not connected; "Talk" is greyed out and says so.
8. **Packaging**: no current release build, installer, signing or updates.
9. Not ported on purpose: the grammar engine (its connection point is kept), the composing room, the story wall and the set.

## Web faults seen on the way (not touched)

Found while recording or reading the web editor. The first was confirmed by running it; look at the others again before fixing them.

- A manuscript with a table caption gets the caption as a new first table row each time it is reopened from its HTML.
- "Align cell" has no visible effect, because paragraphs on the page are always justified. A dragged row height is never saved.
- A list, quote or indent applied to several chosen cells reaches only the last one.
- Words copied from a list item and pasted at the start of a paragraph turn that paragraph into a list.
- A quotation mark typed right after a dash closes instead of opening.
- In equations, scripts and limits are drawn at full size.
- After a save, words typed during the save lose their "fresh" ink too.

## What comes next, in order

1. The faults listed above under "In what is there", starting with equations, tables, the status bar and new drafts.
2. Alternatives, threads, dragging blocks, and the empty-page hint, to finish writing itself.
3. The File menu with the web's exports, then House and Library.
4. Settings, section by section, beginning with the header and motion controls.
5. The Dossier conversation, then the provider layer (against a local mock), then accounts and sync (against a local fake).
6. Narration, packaging, and a full round of photographs in every theme and size.
