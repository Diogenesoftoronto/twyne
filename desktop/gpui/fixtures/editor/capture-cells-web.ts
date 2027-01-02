/**
 * What the web editor does to tables: the toolbar's actions, table and cell
 * formats, and the keys, with the caret in a cell or cells chosen. Recorded
 * from its real extension set. `src/editor/cells_tests.rs` replays every case.
 *
 *   bun desktop/gpui/fixtures/editor/capture-cells-web.ts
 *
 * A case marks its caret with ¦, or its selection with ‹ (anchor) and ›
 * (head); ends in two cells choose the rectangle between them.
 */
import type { Editor } from "@tiptap/core";
import { CellSelection } from "@tiptap/pm/tables";
import { withEditor } from "../../../../src/components/editor/test-harness";
import {
  getTableActionAvailability,
  runTableToolbarIntent,
  TABLE_ACTIONS,
  type TableToolbarIntent,
} from "../../../../src/components/editor/extensions/table-format";
import {
  getSelectedCellFormat,
  runTableCellFormatIntent,
  type TableCellFormatIntent,
} from "../../../../src/components/editor/extensions/table-cell-format";
import { inDetail, opened, press, shown } from "./web-outline";

type Cell = string | [string, string];
const table = (rows: Cell[][], attributes = "") =>
  `<table${attributes}><tbody>${rows
    .map(
      (row) =>
        `<tr>${row
          .map((cell) => {
            const [words, more] = typeof cell === "string" ? [cell, ""] : cell;
            const tag = more.startsWith("th") ? "th" : "td";
            const own = more.replace(/^t[hd]\s*/, "");
            const inner = words.startsWith("<") ? words : `<p>${words}</p>`;
            return `<${tag}${own ? ` ${own}` : ""}>${inner}</${tag}>`;
          })
          .join("")}</tr>`,
    )
    .join("")}</tbody></table>`;
const start = "<p>start</p>";
const end = "<p>end</p>";
const between = (rows: Cell[][], attributes = "") => `${start}${table(rows, attributes)}${end}`;

/** The same table with the caret, or the ends of a choice, in other cells. */
const plain = [
  ["a", "b", "c"],
  ["d", "e", "f"],
  ["g", "h", "i"],
];
const headed: Cell[][] = [
  [["a", "th"], ["b", "th"], ["c", "th"]],
  ["d", "e", "f"],
  ["g", "h", "i"],
];
const sided: Cell[][] = [
  [["a", "th"], ["b", "th"], ["c", "th"]],
  [["d", "th"], "e", "f"],
  [["g", "th"], "h", "i"],
];
/** a spans two columns, d two rows, and i both. */
const merged: Cell[][] = [
  [["a", 'td colspan="2"'], "c", "x"],
  [["d", 'td rowspan="2"'], "e", ["i", 'td colspan="2" rowspan="2"']],
  ["h"],
  ["j", "k", "l", "m"],
];
const sized: Cell[][] = [
  [["a", 'td colwidth="100"'], ["b", 'td colwidth="140"'], ["c", 'td colwidth="80"']],
  [["d", 'td colspan="2" colwidth="100,140"'], ["f", 'td colwidth="80"']],
];
const formatted: Cell[][] = [
  [
    ["a", 'td data-cell-background="#fbeaa8" style="background-color: #fbeaa8"'],
    ["b", 'td data-cell-horizontal-alignment="center" style="text-align: center"'],
  ],
  [["c", 'td data-cell-style-preset="grid" data-cell-border-color="#d6d0c6" data-cell-border-style="solid" data-cell-border-width="1"'], "d"],
];

function marked(rows: Cell[][], ends: Record<string, string>): Cell[][] {
  return rows.map((row) =>
    row.map((cell) => {
      const words = typeof cell === "string" ? cell : cell[0];
      const next = ends[words] ?? words;
      return typeof cell === "string" ? next : [next, cell[1]];
    }),
  );
}

const cases: Array<[string, string, string]> = [];
const add = (name: string, content: string, ...actions: string[]) => {
  for (const action of actions) cases.push([`${action}: ${name}`, content, action]);
};
const structure = TABLE_ACTIONS.map((action) => action.id);

for (const [name, rows] of [
  ["plain", plain],
  ["with a header row", headed],
  ["with a header row and column", sided],
] as const) {
  for (const cell of ["a", "c", "e", "g", "i"]) {
    add(`caret in ${cell}, ${name}`, between(marked(rows, { [cell]: `${cell}¦` })), ...structure);
  }
  for (const [first, last] of [
    ["a", "b"],
    ["b", "a"],
    ["a", "d"],
    ["e", "i"],
    ["d", "f"],
    ["b", "h"],
    ["a", "i"],
    ["i", "a"],
    ["c", "g"],
  ] as const) {
    add(
      `${first} to ${last}, ${name}`,
      between(marked(rows, { [first]: `‹${first}`, [last]: `${last}›` })),
      ...structure,
    );
  }
}
for (const cell of ["a", "c", "x", "d", "e", "i", "h", "j", "m"]) {
  add(`caret in ${cell}, merged cells`, between(marked(merged, { [cell]: `${cell}¦` })), ...structure);
}
for (const [first, last] of [
  ["a", "c"],
  ["a", "d"],
  ["d", "e"],
  ["e", "h"],
  ["h", "j"],
  ["x", "i"],
  ["c", "x"],
  ["j", "m"],
  ["a", "m"],
] as const) {
  add(
    `${first} to ${last}, merged cells`,
    between(marked(merged, { [first]: `‹${first}`, [last]: `${last}›` })),
    ...structure,
  );
}
for (const cell of ["a", "b", "c", "d", "f"]) {
  add(`caret in ${cell}, sized columns`, between(marked(sized, { [cell]: `${cell}¦` })), ...structure);
}
add("a to b, sized columns", between(marked(sized, { a: "‹a", b: "b›" })), ...structure);
add("b to c, sized columns", between(marked(sized, { b: "‹b", c: "c›" })), ...structure);
for (const cell of ["a", "b", "c", "d"]) {
  add(`caret in ${cell}, formatted cells`, between(marked(formatted, { [cell]: `${cell}¦` })), ...structure);
}
add("a to c, formatted cells", between(marked(formatted, { a: "‹a", c: "c›" })), ...structure);
add("a to d, formatted cells", between(marked(formatted, { a: "‹a", d: "d›" })), ...structure);
add("the only cell", between([["¦a"]]), ...structure);
add("the only row", between([["¦a", "b"]]), ...structure);
add("the only column", between([["¦a"], ["b"]]), ...structure);
add("a table alone on the page", table(marked(plain, { e: "e¦" })), "deleteTable", "deleteRow", "deleteColumn");
add(
  "an empty cell among them",
  between([["‹a", "", "c›"], ["", "e", ""]]),
  "mergeCells",
);
add("an empty first cell", between([["‹", "b", "c›"]]), "mergeCells");
add(
  "cells with lists",
  between([["‹a", "<ul><li><p>b</p></li></ul>"], ["<p>c</p><p>d</p>", "e›"]]),
  "mergeCells",
);
add(
  "a merged cell with words of two",
  between([[["<p>a¦</p><p>b</p>", 'td colspan="2"'], "c"], ["d", "e", "f"]]),
  "splitCell",
);

const widths = ["width auto", "width 50%", "width 480px", "width default"];
const formats = [
  ...widths,
  "alignment left",
  "alignment center",
  "alignment right",
  "style grid",
  "style banded-rows",
  "style minimal",
  "style plain",
  "style default",
  "caption The  numbers",
  "caption ",
];
add("a plain table", between(marked(plain, { e: "e¦" })), ...formats);
add(
  "a formatted table",
  between(
    marked(plain, { e: "e¦" }),
    ' data-table-width="50%" data-table-alignment="center" data-table-style="grid" data-table-caption="Old words" style="width: 50%; margin-left: auto; margin-right: auto"',
  ),
  ...formats,
  "addRowAfter",
  "addColumnAfter",
);
add("a table with sized columns", between(marked(sized, { a: "a¦" })), ...formats);

const cellFormats = [
  "cell background #FBEAA8",
  "cell background",
  "cell horizontal center",
  "cell horizontal right",
  "cell vertical middle",
  "cell vertical",
  "cell border style dashed",
  "cell border style",
  "cell border width 3",
  "cell border width",
  "cell border color #a93226",
  "cell border color",
  "cell preset plain",
  "cell preset grid",
  "cell preset banded-rows",
  "cell preset minimal",
  "cell preset header",
  "cell preset accent",
  "cell clear",
];
add("caret in e", between(marked(plain, { e: "e¦" })), ...cellFormats);
add("b to f", between(marked(plain, { b: "‹b", f: "f›" })), ...cellFormats);
add("a, formatted", between(marked(formatted, { a: "a¦" })), ...cellFormats);
add("c, formatted", between(marked(formatted, { c: "c¦" })), ...cellFormats);
add("all formatted", between(marked(formatted, { a: "‹a", d: "d›" })), ...cellFormats);

const keys = [
  "tab",
  "shift-tab",
  "backspace",
  "delete",
  "enter",
  "type",
  "bold",
  "heading",
  "bullets",
  "quote",
  "align center",
  "indent",
];
for (const cell of ["a", "c", "e", "g", "i"]) {
  add(`caret in ${cell}`, between(marked(plain, { [cell]: `${cell}¦` })), ...keys);
}
add("caret before a", between(marked(plain, { a: "¦a" })), ...keys);
add("caret before e", between(marked(plain, { e: "¦e" })), ...keys);
for (const [first, last] of [
  ["a", "b"],
  ["b", "a"],
  ["a", "d"],
  ["e", "i"],
  ["i", "e"],
  ["a", "i"],
] as const) {
  add(`${first} to ${last}`, between(marked(plain, { [first]: `‹${first}`, [last]: `${last}›` })), ...keys, "left", "right", "up", "down");
}
for (const cell of ["d", "i", "h"]) {
  add(`caret in ${cell}, merged cells`, between(marked(merged, { [cell]: `${cell}¦` })), "tab", "shift-tab");
}

add(
  "caret in a list in a cell",
  between([["a", "<ul><li><p>b</p></li><li><p>c¦</p></li></ul>"], ["d", "e"]]),
  "tab",
  "shift-tab",
  "enter",
  "backspace",
);
add(
  "caret in the first item of a list in a cell",
  between([["a", "<ul><li><p>b¦</p></li></ul>"], ["d", "e"]]),
  "tab",
  "shift-tab",
);
add(
  "caret in code in a cell",
  between([["a", "<pre><code>b¦</code></pre>"], ["d", "e"]]),
  "tab",
  "shift-tab",
);
add("caret in an indented paragraph in a cell", between([["a", '<p data-indent="1" style="margin-left: 2rem">b¦</p>'], ["d", "e"]]), "tab", "shift-tab");
add("a table in a list item", `<ul><li><p>one</p></li><li><p>two</p>${table([["a", "b¦"], ["c", "d"]])}</li></ul>${end}`, "tab", "shift-tab", "deleteTable");
add("a table in a quote", `<blockquote>${table([["a¦", "b"]])}</blockquote>${end}`, "deleteTable", "addRowAfter", "backspace");

/** The saved page is kept only where its exact form is in question. */
const saved = (name: string, action: string) =>
  /^(caption|alignment|style|width|cell) /.test(action) || /sized columns|formatted/.test(name);

/** Cases by their page: what can be done there, and what each action does. */
interface Page {
  page: string;
  available: string[];
  format: unknown;
  actions: Record<string, { after: string; html?: string }>;
}
const pages = new Map<string, Page>();
inDetail();

function choose(editor: Editor, content: string) {
  if (!content.includes("‹")) return;
  // The words of the two ends say which cells they stand in.
  const cells: Array<{ pos: number; words: string }> = [];
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name !== "tableCell" && node.type.name !== "tableHeader") return true;
    cells.push({ pos, words: node.textContent });
    return false;
  });
  const marks = [...content.matchAll(/<t([dh])[^>]*>(.*?)<\/t\1>/g)].map((match) => match[2]!);
  const anchor = marks.findIndex((words) => words.includes("‹"));
  const head = marks.findIndex((words) => words.includes("›"));
  if (anchor === head) return;
  editor.view.dispatch(
    editor.state.tr.setSelection(CellSelection.create(editor.state.doc, cells[anchor]!.pos, cells[head]!.pos)),
  );
}

function act(editor: Editor, action: string) {
  const [first, ...rest] = action.split(" ");
  const words = rest.join(" ");
  const table = (intent: TableToolbarIntent) => runTableToolbarIntent(editor, intent, 600);
  const cell = (intent: TableCellFormatIntent) => runTableCellFormatIntent(editor, intent);
  if (TABLE_ACTIONS.some(({ id }) => id === action)) return table({ kind: "action", action: action as never });
  switch (first) {
    case "width":
      return table({ kind: "width", width: (words === "default" ? null : words) as never });
    case "alignment":
      return table({ kind: "alignment", alignment: words as never });
    case "style":
      return table({ kind: "style", style: (words === "default" ? null : words) as never });
    case "caption":
      return table({ kind: "caption", caption: words || null });
    case "cell": {
      const value = rest.at(-1)!;
      const given = rest.length > (rest[0] === "border" ? 2 : 1) ? value : null;
      switch (rest[0]) {
        case "background":
          return cell({ kind: "background", color: given });
        case "horizontal":
          return cell({ kind: "horizontal-alignment", alignment: given as never });
        case "vertical":
          return cell({ kind: "vertical-alignment", alignment: given as never });
        case "border":
          return cell({
            kind: "border",
            border: { [rest[1]!]: rest[1] === "width" && given !== null ? Number(given) : given },
          });
        case "preset":
          return cell({ kind: "preset", preset: value as never });
        default:
          return cell({ kind: "clear" });
      }
    }
    case "tab":
      return press(editor, "Tab");
    case "shift-tab":
      return press(editor, "Tab", true);
    case "left":
      return press(editor, "ArrowLeft");
    case "right":
      return press(editor, "ArrowRight");
    case "up":
      return press(editor, "ArrowUp");
    case "down":
      return press(editor, "ArrowDown");
    case "enter":
      return press(editor, "Enter");
    case "backspace":
      return press(editor, "Backspace");
    case "delete":
      return press(editor, "Delete");
    case "type":
      return editor.view.dispatch(editor.state.tr.replaceSelectionWith(editor.schema.text("X"), true).scrollIntoView());
    case "bold":
      return editor.chain().toggleBold().run();
    case "heading":
      return editor.chain().toggleHeading({ level: 2 }).run();
    case "bullets":
      return editor.chain().toggleBulletList().run();
    case "quote":
      return editor.chain().toggleBlockquote().run();
    case "align":
      return editor.chain().setTextAlign(words).run();
    case "indent":
      return (editor.chain() as any).indent().run();
    default:
      throw new Error(action);
  }
}

await withEditor({}, ({ host }) => {
  for (const [name, content, action] of cases) {
    const editor = opened(host, content);
    choose(editor, content);
    let page = pages.get(content);
    if (!page) {
      page = {
        page: content,
        available: Object.entries(getTableActionAvailability(editor))
          .filter(([, can]) => can)
          .map(([id]) => id),
        format: getSelectedCellFormat(editor),
        actions: {},
      };
      pages.set(content, page);
    }
    act(editor, action);
    page.actions[action] = {
      after: shown(editor),
      ...(saved(name, action) ? { html: editor.getHTML() } : {}),
    };
    editor.destroy();
  }
});

const output = new URL("./cells-web-reference.json", import.meta.url).pathname;
await Bun.write(output, `${JSON.stringify([...pages.values()], null, 1)}\n`);
console.log(`${cases.length} cases on ${pages.size} pages -> ${output}`);
process.exit(0);
