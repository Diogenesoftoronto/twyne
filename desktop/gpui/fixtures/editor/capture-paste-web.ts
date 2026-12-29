/**
 * What copying, pasting and cutting do in the web editor, recorded from its
 * real extension set. `src/editor/paste_tests.rs` replays every case natively.
 *
 *   bun desktop/gpui/fixtures/editor/capture-paste-web.ts
 *
 * A case names the document that is pasted into, with its caret (¦) or
 * selection (‹ ›), and where the clipboard comes from: words copied from
 * another manuscript in this editor, a page of another program, or plain text.
 */
import { withEditor } from "../../../../src/components/editor/test-harness";
import { opened, shown } from "./web-outline";

type Source = { copy: string } | { html: string; text?: string } | { text: string };

const li = (...items: string[]) =>
  items.map((item) => `<li>${item.startsWith("<") ? item : `<p>${item}</p>`}</li>`).join("");
const ul = (...items: string[]) => `<ul>${li(...items)}</ul>`;
const ol = (...items: string[]) => `<ol>${li(...items)}</ol>`;
const tasks = (...items: string[]) =>
  `<ul data-type="taskList">${items
    .map((item) => `<li data-type="taskItem" data-checked="${item.startsWith("[x]")}"><p>${item.replace("[x]", "")}</p></li>`)
    .join("")}</ul>`;
const quote = (...blocks: string[]) =>
  `<blockquote>${blocks.map((block) => (block.startsWith("<") ? block : `<p>${block}</p>`)).join("")}</blockquote>`;
const table = (...rows: string[][]) =>
  `<table><tbody>${rows
    .map((row) => `<tr>${row.map((cell) => `<td>${cell.startsWith("<") ? cell : `<p>${cell}</p>`}</td>`).join("")}</tr>`)
    .join("")}</tbody></table>`;
const code = (text: string) => `<pre><code>${text}</code></pre>`;
const end = "<p>end</p>";

/** What can be on the clipboard. */
const sources: Array<[string, Source]> = [
  ["words of a paragraph", { copy: "<p>one t‹wo t›hree</p>" }],
  ["bold words", { copy: "<p>one <strong>t‹wo t›hree</strong></p>" }],
  ["a whole paragraph", { copy: "<p>‹two›</p><p>x</p>" }],
  ["parts of two paragraphs", { copy: "<p>on‹e</p><p>tw›o</p>" }],
  ["parts of three paragraphs", { copy: "<p>on‹e</p><p>mid</p><p>tw›o</p>" }],
  ["part of a heading", { copy: "<h2>on‹e tw›o</h2><p>x</p>" }],
  ["a heading and part of a paragraph", { copy: "<h2>‹one</h2><p>tw›o</p>" }],
  ["words of an item", { copy: ul("on‹e tw›o", "x") }],
  ["parts of two items", { copy: ul("on‹e", "tw›o") }],
  ["two whole items", { copy: ul("‹one", "two›") }],
  ["a parent and its nested item", { copy: ul(`<p>on‹e</p>${ul("tw›o")}`) }],
  ["parts of two numbered items", { copy: ol("on‹e", "tw›o") }],
  ["parts of two tasks", { copy: tasks("[x]on‹e", "tw›o") }],
  ["words of a quote", { copy: quote("on‹e tw›o") }],
  ["parts of two quoted paragraphs", { copy: quote("on‹e", "tw›o") }],
  ["a paragraph and part of a quote", { copy: `<p>on‹e</p>${quote("tw›o")}` }],
  ["part of a quote and a paragraph", { copy: `${quote("on‹e")}<p>tw›o</p>` }],
  ["words of code", { copy: code("on‹e\ntw›o") }],
  ["words around a rule", { copy: "<p>on‹e</p><hr><p>tw›o</p>" }],
  ["words around a table", { copy: `<p>on‹e</p>${table(["a", "b"])}<p>tw›o</p>` }],
  ["words of a cell", { copy: table(["on‹e tw›o", "x"]) }],
  ["a page's paragraph", { html: "<p>Alpha</p>", text: "Alpha" }],
  ["a page's two paragraphs", { html: "<p>Alpha</p><p>Beta</p>", text: "Alpha\n\nBeta" }],
  ["a page's heading and paragraph", { html: "<h2>Alpha</h2><p>Beta</p>", text: "Alpha\nBeta" }],
  ["a page's list", { html: "<ul><li>Alpha</li><li>Beta</li></ul>", text: "Alpha\nBeta" }],
  ["a page's paragraph and list", { html: "<p>Alpha</p><ul><li>Beta</li><li>Gamma</li></ul>", text: "Alpha\nBeta\nGamma" }],
  ["a page's quote", { html: "<blockquote>Alpha</blockquote>", text: "Alpha" }],
  ["a page's inline words", { html: "Alpha <b>Beta</b>", text: "Alpha Beta" }],
  ["a page's table", { html: "<table><tr><td>Alpha</td><td>Beta</td></tr></table>", text: "Alpha\tBeta" }],
  ["a page's rule", { html: "<hr>", text: "" }],
  ["a line of text", { text: "Alpha beta" }],
  ["lines of text", { text: "Alpha\nBeta\n\nGamma" }],
];

/** Where it can be pasted. */
const targets: Array<[string, string]> = [
  ["into a paragraph", `<p>ab¦cd</p>${end}`],
  ["at the start of a paragraph", `<p>¦ab</p>${end}`],
  ["at the end of a paragraph", `<p>ab¦</p>${end}`],
  ["into an empty paragraph", `<p>x</p><p>¦</p>${end}`],
  ["over a whole paragraph", `<p>x</p><p>‹ab›</p>${end}`],
  ["over parts of two paragraphs", `<p>a‹b</p><p>c›d</p>${end}`],
  ["into a heading", `<h2>ab¦cd</h2>${end}`],
  ["into an item", ul("x", "ab¦cd", "y") + end],
  ["into an empty item", ul("x", "¦") + end],
  ["into a nested item", ul(`<p>x</p>${ul("ab¦cd")}`) + end],
  ["into a quote", quote("ab¦cd") + end],
  ["into an empty quote", quote("¦") + end],
  ["into code", code("ab¦cd") + end],
  ["into a cell", table(["ab¦cd", "x"]) + end],
  ["into an empty cell", table(["¦", "x"]) + end],
];

/** Pastes that depend on what the words say. */
const special: Array<[string, string, Source]> = [
  ["an address over words", `<p>see ‹here› now</p>${end}`, { text: "https://example.com/a" }],
  ["an address at the caret", `<p>see ¦ now</p>${end}`, { text: "https://example.com/a" }],
  ["words with an address in them", `<p>¦</p>${end}`, { text: "go to https://example.com/a and back" }],
  ["a bare domain over words", `<p>see ‹here› now</p>${end}`, { text: "example.com" }],
  ["a bare domain at the caret", `<p>see ¦ now</p>${end}`, { text: "example.com" }],
  ["words over words", `<p>see ‹here› now</p>${end}`, { text: "there" }],
  ["signs of bold", `<p>¦</p>${end}`, { text: "some **bold** and __more__ words" }],
  ["signs of italics", `<p>¦</p>${end}`, { text: "some *slanted* and _more_ words" }],
  ["signs of code", `<p>¦</p>${end}`, { text: "some `code` words" }],
  ["signs of a strike", `<p>¦</p>${end}`, { text: "some ~~struck~~ words" }],
  ["signs of a marker", `<p>¦</p>${end}`, { text: "some ==marked== words" }],
  ["signs of a heading", `<p>¦</p>${end}`, { text: "# Title\n- one\n- two" }],
  ["signs in a copied paragraph", `<p>¦</p>${end}`, { copy: "<p>‹some **bold** words›</p><p>x</p>" }],
  ["signs on a page", `<p>¦</p>${end}`, { html: "<p>some **bold** words</p>", text: "some **bold** words" }],
  ["words after bold ones", `<p>a<strong>b¦</strong></p>${end}`, { text: "plain" }],
  ["lines after bold words", `<p>a<strong>b¦</strong></p>${end}`, { text: "one\ntwo" }],
  ["windows line ends", `<p>¦</p>${end}`, { text: "one\r\ntwo\r\n" }],
  ["spaces kept in text", `<p>a¦b</p>${end}`, { text: "  two  spaces  " }],
  ["quotes stay straight", `<p>¦</p>${end}`, { text: "\"one\" -- it's (c)" }],
  ["a copied line end", `<p>ab¦cd</p>${end}`, { copy: "<p>one‹</p><h2>›two</h2>" }],
  ["cells copied to a paragraph", `<p>ab¦cd</p>${end}`, { html: '<table><tbody><tr data-pm-slice="1 1 -2 []"><td><p>a</p></td><td><p>b</p></td></tr></tbody></table>', text: "a\n\nb" }],
  ["cells copied to a cell", table(["ab¦cd", "x"], ["y", "z"]) + end, { html: '<table><tbody><tr data-pm-slice="1 1 -2 []"><td><p>a</p></td><td><p>b</p></td></tr></tbody></table>', text: "a\n\nb" }],
  ["one cell alone", `<p>ab¦cd</p>${end}`, { html: "<td>Alpha</td>", text: "Alpha" }],
  ["items without a list", `<p>ab¦cd</p>${end}`, { html: "<li>Alpha</li><li>Beta</li>", text: "Alpha\nBeta" }],
  ["a nested list beside its item", `<p>¦</p>${end}`, { html: "<ul><li>one</li><ul><li>inner</li></ul><li>two</li></ul>", text: "one\ninner\ntwo" }],
  ["words between blocks", `<p>¦</p>${end}`, { html: "before<p>inside</p>after<br>more", text: "before\ninside\nafter\nmore" }],
  ["a page with a heading of level four", `<p>¦</p>${end}`, { html: "<h4>Alpha</h4><p>Beta</p>", text: "Alpha\nBeta" }],
  ["words with white space around them", `<p>a¦b</p>${end}`, { html: "<div>\n  <p>\n   Alpha\n   beta  <i> gamma </i>\n  </p>\n</div>", text: "Alpha beta gamma" }],
  ["code of a page", `<p>¦</p>${end}`, { html: '<pre><code class="language-rust">fn main() {\n    one();\n}\n</code></pre>', text: "fn main() {}" }],
  ["styled words", `<p>¦</p>${end}`, { html: '<p><span style="color: #ff0000; font-size: 20px">Red</span> <span style="font-weight: bold; text-decoration: underline">loud</span> <a href="https://example.com/x">link</a> <a href="javascript:alert(1)">bad</a> x<sup>2</sup></p>', text: "Red loud link bad x2" }],
  ["a centred paragraph", `<p>¦</p>${end}`, { html: '<p style="text-align: center; margin: 4px">Alpha</p>', text: "Alpha" }],
  ["a definition list", `<p>¦</p>${end}`, { html: "<dl><dt>Term</dt><dd>Meaning</dd></dl>", text: "Term\nMeaning" }],
  ["everything over everything", "<p>‹ab</p><p>cd›</p>", { copy: "<h2>‹one</h2><p>two›</p>" }],
  ["a copied rule", `<p>ab¦cd</p>${end}`, { html: '<hr data-pm-slice="0 0 []">', text: "" }],
  ["a copied rule in an empty paragraph", `<p>x</p><p>¦</p>${end}`, { html: '<hr data-pm-slice="0 0 []">', text: "" }],
  ["a copied rule in an item", ul("ab¦cd") + end, { html: '<hr data-pm-slice="0 0 []">', text: "" }],
  ["a mail with breaks", `<p>¦</p>${end}`, { html: "<div>one<br><br>two</div><div><br></div><div>three</div>", text: "one\n\ntwo\n\nthree" }],
  ["a document with clutter", `<p>¦</p>${end}`, {
    html: '<html><head><style>p { color: red }</style></head><body><!--StartFragment--><p class="MsoNormal" style="margin:0"><span lang="EN-US">One <i>two</i></span></p><p class="MsoNormal"><b>Three</b><o:p></o:p></p><!--EndFragment--></body></html>',
    text: "One two\nThree",
  }],
  ["a written page", `<p>¦</p>${end}`, {
    html: '<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1"><h1 dir="ltr"><span style="font-weight:400">Title</span></h1><p dir="ltr"><span style="font-weight:700">Bold</span><span style="font-weight:400"> and </span><span style="font-style:italic">slanted</span></p><br><ul><li dir="ltr"><p dir="ltr"><span>one</span></p></li><li dir="ltr"><p dir="ltr"><span>two</span></p></li></ul></b>',
    text: "Title\nBold and slanted\n\none\ntwo",
  }],
];

const recorded: Array<Record<string, string>> = [];

await withEditor({}, ({ host }) => {
  const clip = (source: Source): { html: string; text: string } => {
    if (!("copy" in source)) return { html: "", text: "", ...source };
    const from = opened(host, source.copy);
    const { dom, text } = from.view.serializeForClipboard(from.state.selection.content());
    from.destroy();
    return { html: dom.innerHTML, text };
  };
  const from = (source: Source) => ("copy" in source ? { from: source.copy } : {});
  const paste = (into: string, { html, text }: { html: string; text: string }) => {
    const editor = opened(host, into);
    const event = new window.Event("paste", { bubbles: true, cancelable: true });
    const data = { files: [], types: [], getData: (type: string) => (({ "text/html": html, "text/plain": text }) as Record<string, string>)[type] ?? "" };
    Object.defineProperty(event, "clipboardData", { value: data });
    editor.view.dom.dispatchEvent(event);
    const after = shown(editor);
    editor.destroy();
    return after;
  };
  for (const [what, source] of sources) {
    const { html, text } = clip(source);
    for (const [where, into] of targets) {
      recorded.push({ name: `${what} ${where}`, ...from(source), into, html, text, after: paste(into, { html, text }) });
    }
  }
  for (const [name, into, source] of special) {
    const { html, text } = clip(source);
    recorded.push({ name, ...from(source), into, html, text, after: paste(into, { html, text }) });
  }
});

const output = new URL("./paste-web-reference.json", import.meta.url).pathname;
await Bun.write(output, `${JSON.stringify(recorded, null, 1)}\n`);
console.log(`${recorded.length} cases -> ${output}`);
process.exit(0);
