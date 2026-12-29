# The composing room: change summary

Twyne can now typeset. A piece has a **design**: typefaces, page, openings,
headings, running heads, tables, diagrams, colours and cover, kept together under
one name. The composing room is where a writer chooses it by looking, on their own
pages, and every export then carries it. Until now the look of a page was a few
page settings and styles fixed in the code, and a published page had no
typography of its own at all.

## What a writer can do now

- **Choose by looking.** The room shows the real, typeset pages of the open piece.
  Beside them lie small settings of the writer's own words: their chapter title in
  a row of openings, their table with four kinds of rules. Point at one and the
  page tries it on; press and it is set; undo takes it back.
- **Start from a good page.** Eight templates: novel, story for submission
  (standard manuscript format), magazine article, report, academic paper, letter or
  memo, stage play, poetry. "Twyne standard" is the page as it was before.
- **Go one step deeper.** Every part has exact numbers under its settings. A design
  can be named and kept, copied, saved as a file and opened again.
- **Give a House its look.** Name, address, mark, letterhead and its own licensed
  typefaces. The House sets a design, a collection refines it, a piece may depart
  from it, and the room says where each choice comes from. A House can lock parts.
- **Have figures that belong.** Diagrams, tables, code and captions take their type
  and colours from the design. The last look before printing warns when chart
  colours look the same to colour-blind readers, and offers a set that does not.
- **Make a cover.** Five typographic covers with front, spine and back, from the
  title, author, series and blurb, plus the writer's own picture. The spine follows
  the page count and the paper. Bleed, crop marks and a barcode with a checked
  ISBN; saved as a print PDF or as a picture for shops.
- **Look once more before printing.** "On the stone" reads the finished PDF and
  finds what a typesetter would: long or short lines, widows and orphans, stranded
  headings, lines that run over, missing letters, coarse pictures, weak contrast,
  empty running heads, blank pages. Each finding leads to its page, and offers a fix
  where there is one.

## Beside the page

1. **In the line.** Shift F9, `/typeset`, or "How this is typeset" on a selection
   opens a slip beside the heading, table, picture, note or scene break in hand.
   The manuscript does not move until a choice is pressed. A choice is for all of
   that kind in the piece; a table, for one, can also keep a style of its own.
2. **Beside the line.** The compositor's page layout and the Proof name the design
   and let it be changed there.
3. **The room.** From the desk bar, or by typing "/composing room".

## The same design everywhere

| Output                       | What it carries                                                         |
| ---------------------------- | ----------------------------------------------------------------------- |
| PDF, Proof, KDP package      | Everything                                                              |
| Write view                   | Type, headings, tables, figures; paper and ink stay the room's          |
| HTML, e-book, published page | Type, colours, openings, tables, figures; no pages, so no running heads |
| Word                         | Styles, page and notes; no drop capitals or painted frames              |
| Markdown, text, other sites  | Words only, and the menu says so                                        |

## How it is built

| Part                                               | Where                                                   |
| -------------------------------------------------- | ------------------------------------------------------- |
| The design as data, its templates and choices      | `src/utils/design/{model,fields,templates,options}.ts`  |
| House, collection, piece; what older pieces say    | `src/utils/design/{livery,layout,store,payload}.ts`     |
| Typst template, read by the design as a dictionary | `src/utils/typst/template/{twyne,cover}.typ`            |
| Typesetting in a worker                            | `src/utils/typst/{program,cover,engine,press}.ts`       |
| Screen, HTML, e-book, published page, Word         | `src/utils/design/{css,page,ebook,published,word}.ts`   |
| The last look before printing                      | `src/utils/design/{measure,preflight,proof}.ts`         |
| The room, its drawers and the slip                 | `src/components/composing/`, `rooms/composing-room.tsx` |

A design is stored in the piece's layout settings and needs nothing else to be read.
Older page settings are not rewritten and still work. A piece that never asked for a
design keeps its Write view and its HTML as they were. After editing a `.typ` file
run `bun scripts/build-typst-template.ts`.

Nine open-licence type families were added (4.0 MB in 27 files, unmodified). A
file is loaded only when a design uses it. Licences are in
`public/licenses/typst-fonts.txt`.

Mended on the way: every save and reload of a table with a caption added a row
holding the caption (rows already added stay); lists had no bullets in Word;
diagrams on the sheet ignored the page's type.

## How it was checked

- **Unit tests.** 478 tests in the folders touched pass. Real Typst sets every
  template; every choice the room offers, on three of them; and every cover with
  long, short and missing titles. After the last change, to the cover template, only
  the cover tests were run again.
- **In the real editor**, with made-up manuscripts: the room, the drawers, the slip
  at 1440 and 390 pixels wide in a light and a dark theme, closing and reloading,
  and the PDF. All eight templates went through the HTML export at two widths.
- **Files.** The barcode was read back by a decoder, a KDP package was made from a
  book of 135 pages, the Word files of an essay and a report were checked against
  the format's schema, and e-books for being well formed.
- **Published pages** ran against a stand-in for the backend, never a real account.
- **Types, lint and the production build** were checked with the rest of the work:
  see [where things stand](writers-tools.md). In the built app the typesetter and its
  typefaces are downloaded only when the room opens, and nothing comes from outside.

## What is missing or wrong

- **Nobody else has reviewed this yet.** It was sent to the project's review agents in
  three parts on 29 December, and none had been read when this was written.
- No Word file was opened in Word or LibreOffice, and no e-book in a reader.
- The House's look, its mark, its typefaces and cover pictures stay on the device
  they were made on. They do not follow the account.
- A House's own typefaces and address are left off published pages; the menu says so.
- A mark prints in its own colours, so on a coloured spine it can be hard to see.
- Word files only name EB Garamond, Source Serif, IBM Plex and Libertinus: a reader
  without them sees another face. The menu says so.
- Pieces published earlier get the new look only when they are published again.
- The File menu has two PDF items, one through the browser and one typeset.
- Shortcuts other than Shift F9 can be lost in the first moment after the editor
  loads. That fault is older than this work.
- The Write view shows small gaps at the start of a few lines.
- On a sheet as wide as the window there is no margin for the slip, and it can lie
  over the words and over a table's own toolbar.
- The desktop app has neither the new typefaces nor the template.

## Next

1. The review round (`entire-review composing-design`, `composing-room` and
   `composing-typst`), and what it finds.
2. Publish with a real account; open Word files and e-books in real programs.
3. Find the slip a better place on a wide sheet.
4. The room's motions in the motion ledger.
5. Keep the House's look and cover pictures with the account.
6. Give the template and the typefaces to the desktop app.
7. Make one PDF item out of two.
