/**
 * Where rules, page breaks, pictures, equations, diagrams, tables and notes go
 * when the web editor puts them at the caret or over a selection, and what is
 * chosen afterwards. `src/editor/insert_tests.rs` replays every case natively.
 *
 *   bun desktop/gpui/fixtures/editor/capture-insert-web.ts
 *
 * A page marks its caret with ¦ or its selection with ‹ (anchor) and › (head).
 * One that begins with * has its first rule or picture chosen instead.
 */
import type { Editor } from "@tiptap/core";
import { NodeSelection } from "@tiptap/pm/state";
import { withEditor } from "../../../../src/components/editor/test-harness";
import { opened, outline, shown } from "./web-outline";

const end = "<p>end</p>";
const image = `<figure data-type="image"><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" alt="old"></figure>`;
const pages: Array<[string, string]> = [
  ["in the middle of a paragraph", `<p>ab¦cd</p>${end}`],
  ["at the start of a paragraph", `<p>¦abcd</p>${end}`],
  ["at the end of a paragraph", `<p>abcd¦</p>${end}`],
  ["in an empty paragraph", `<p>one</p><p>¦</p>${end}`],
  ["in the empty first paragraph", `<p>¦</p>${end}`],
  ["in the empty last paragraph", "<p>one</p><p>¦</p>"],
  ["in an empty manuscript", "<p>¦</p>"],
  ["at the very end", "<p>one¦</p>"],
  ["in the middle of the last paragraph", "<p>on¦e</p>"],
  ["in the middle of a heading", `<h2>ab¦cd</h2>${end}`],
  ["at the end of a heading", `<h2>abcd¦</h2>${end}`],
  ["at the start of a heading", `<h2>¦abcd</h2>${end}`],
  ["in a centred paragraph", `<p style="text-align: center">ab¦cd</p>${end}`],
  ["in formatted words", `<p>a<strong>b¦c</strong>d</p>${end}`],
  ["in an item", `<ul><li><p>on¦e</p></li><li><p>two</p></li></ul>${end}`],
  ["at the end of an item", `<ul><li><p>one¦</p></li><li><p>two</p></li></ul>${end}`],
  ["at the start of an item", `<ul><li><p>one</p></li><li><p>¦two</p></li></ul>${end}`],
  ["in an empty item", `<ul><li><p>one</p></li><li><p>¦</p></li></ul>${end}`],
  ["in an item's second paragraph", `<ul><li><p>one</p><p>tw¦o</p></li></ul>${end}`],
  ["in a task", `<ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p>on¦e</p></li></ul>${end}`],
  ["in a quote", `<blockquote><p>on¦e</p></blockquote>${end}`],
  ["in a quote's empty paragraph", `<blockquote><p>one</p><p>¦</p></blockquote>${end}`],
  ["in a cell", `<table><tbody><tr><td><p>on¦e</p></td><td><p>two</p></td></tr></tbody></table>${end}`],
  ["in an empty cell", `<table><tbody><tr><td><p>¦</p></td><td><p>two</p></td></tr></tbody></table>${end}`],
  ["in code", `<pre><code>on¦e</code></pre>${end}`],
  ["at the end of code", `<pre><code>one¦</code></pre>${end}`],
  ["in empty code", `<pre><code>¦</code></pre>${end}`],
  ["over words", `<p>a‹bc›d</p>${end}`],
  ["over a whole paragraph", `<p>one</p><p>‹two›</p>${end}`],
  ["over words in two paragraphs", `<p>o‹ne</p><p>tw›o</p>${end}`],
  ["over a heading and a paragraph", `<h2>o‹ne</h2><p>tw›o</p>${end}`],
  ["over words in two items", `<ul><li><p>o‹ne</p></li><li><p>tw›o</p></li><li><p>three</p></li></ul>${end}`],
  ["over a paragraph and an item", `<p>o‹ne</p><ul><li><p>tw›o</p></li></ul>${end}`],
  ["before a rule", `<p>one¦</p><hr>${end}`],
  ["over a chosen rule", `*<p>one¦</p><hr>${end}`],
  ["over a chosen picture", `*<p>one¦</p>${image}${end}`],
  ["over a chosen last picture", `*<p>one¦</p>${image}`],
];

const picture = (alt: string) => ({
  type: "image",
  attrs: { src: "data:image/gif;base64,R0lGODlhAQABAAAAACw=", alt },
});
const objects: Record<string, (editor: Editor) => unknown> = {
  rule: (editor) => editor.chain().focus().setHorizontalRule().run(),
  "page-break": (editor) => (editor.chain().focus() as any).setPageBreak().run(),
  picture: (editor) => editor.commands.insertContent(picture("new")),
  pictures: (editor) => {
    editor.commands.insertContent(picture("first"));
    let at = -1;
    editor.state.doc.descendants((node, position) => {
      if (node.type.name === "image" && node.attrs.alt === "first") at = position;
    });
    editor.commands.insertContentAt(at + 1, picture("second"));
  },
  equation: (editor) => (editor.chain().focus() as any).setBlockMath({ source: "x^2" }).run(),
  diagram: (editor) => (editor.chain().focus() as any).setMermaidDiagram({ source: "graph TD" }).run(),
  table: (editor) => editor.chain().focus().insertTable({ rows: 2, cols: 2, withHeaderRow: true }).run(),
  formula: (editor) => (editor.chain().focus() as any).setInlineMath({ source: "x" }).run(),
  footnote: (editor) => {
    (editor.chain().focus() as any).setFootnote({ text: "note" }).run();
    editor.chain().insertContent(" ").run();
  },
};

/** What is chosen, as its place among the objects of its kind. */
function answer(editor: Editor): string {
  const { selection, doc } = editor.state;
  if (!(selection instanceof NodeSelection)) return shown(editor);
  let index = 0;
  doc.nodesBetween(0, selection.from, (node, position) => {
    if (position < selection.from && node.type === selection.node.type) index += 1;
  });
  return `${outline(doc)} selected:${selection.node.type.name}#${index}`;
}

const recorded: Array<{ name: string; before: string; object: string; after: string }> = [];
await withEditor({}, ({ host }) => {
  for (const [object, insert] of Object.entries(objects)) {
    for (const [place, page] of pages) {
      const editor = opened(host, page.replace(/^\*/, ""));
      if (page.startsWith("*")) {
        let at = -1;
        editor.state.doc.descendants((node, position) => {
          if (at < 0 && ["horizontalRule", "image"].includes(node.type.name)) at = position;
        });
        editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, at)));
      }
      insert(editor);
      recorded.push({ name: `${object} ${place}`, before: page, object, after: answer(editor) });
      editor.destroy();
    }
  }
});

const output = new URL("./insert-web-reference.json", import.meta.url).pathname;
await Bun.write(output, `${JSON.stringify(recorded, null, 1)}\n`);
console.log(`${recorded.length} cases -> ${output}`);
process.exit(0);
