/**
 * What Enter, Backspace, Delete, Tab and the block commands do to lists,
 * quotes, tables and code in the web editor, recorded from its real extension
 * set. `src/editor/structure_tests.rs` replays every case natively.
 *
 *   bun desktop/gpui/fixtures/editor/capture-structure-web.ts
 *
 * A case marks its caret with ¦, or its selection with ‹ (anchor) and ›
 * (head). Documents are compared as outlines, so incidental HTML differences
 * (a task item's label, class names) do not count and structure does.
 */
import { withEditor } from "../../../../src/components/editor/test-harness";
import { opened, press, shown } from "./web-outline";

const li = (...items: string[]) =>
  items.map((item) => `<li>${item.startsWith("<") ? item : `<p>${item}</p>`}</li>`).join("");
const ul = (...items: string[]) => `<ul>${li(...items)}</ul>`;
const ol = (...items: string[]) => `<ol>${li(...items)}</ol>`;
const tasks = (...items: string[]) =>
  `<ul data-type="taskList">${items
    .map((item) => {
      const checked = item.startsWith("[x]");
      const text = checked ? item.slice(3) : item;
      return `<li data-type="taskItem" data-checked="${checked}">${text.startsWith("<") ? text : `<p>${text}</p>`}</li>`;
    })
    .join("")}</ul>`;
const quote = (...blocks: string[]) =>
  `<blockquote>${blocks.map((block) => (block.startsWith("<") ? block : `<p>${block}</p>`)).join("")}</blockquote>`;
const table = (...rows: string[][]) =>
  `<table><tbody>${rows
    .map((row) => `<tr>${row.map((cell) => `<td>${cell.startsWith("<") ? cell : `<p>${cell}</p>`}</td>`).join("")}</tr>`)
    .join("")}</tbody></table>`;
const end = "<p>end</p>";

const cases: Array<[string, string, string]> = [
  // Enter
  ["enter splits a paragraph", `<p>ab¦cd</p>${end}`, "enter"],
  ["enter after a heading starts a paragraph", `<h2>Title¦</h2>${end}`, "enter"],
  ["enter inside a heading keeps both halves headings", `<h2>Ti¦tle</h2>${end}`, "enter"],
  ["enter before a heading opens a paragraph above it", `<h2>¦Title</h2>${end}`, "enter"],
  ["enter splits an item", ul("on¦e", "two") + end, "enter"],
  ["enter at the end of an item", ul("one¦", "two") + end, "enter"],
  ["enter at the start of an item", ul("¦one", "two") + end, "enter"],
  ["enter splits an item with a nested list", ul(`<p>on¦e</p>${ul("in")}`, "two") + end, "enter"],
  ["enter after a parent item's text", ul(`<p>one¦</p>${ul("in")}`, "two") + end, "enter"],
  ["enter in an empty last item leaves the list", ul("one", "¦") + end, "enter"],
  ["enter in an empty middle item splits the list", ul("one", "¦", "three") + end, "enter"],
  ["enter in the only empty item", ul("¦") + end, "enter"],
  ["enter in an empty first item", ul("¦", "two") + end, "enter"],
  ["enter in an empty last nested item", ul(`<p>one</p>${ul("in", "¦")}`, "two") + end, "enter"],
  ["enter in the only empty nested item", ul(`<p>one</p>${ul("¦")}`, "two") + end, "enter"],
  ["enter in an empty middle nested item", ul(`<p>one</p>${ul("in", "¦", "more")}`) + end, "enter"],
  ["enter in an item's empty second paragraph", ul("<p>one</p><p>¦</p>", "two") + end, "enter"],
  ["enter splits an item at its second paragraph", ul("<p>one</p><p>tw¦o</p>", "three") + end, "enter"],
  ["enter splits a numbered item", ol("on¦e", "two") + end, "enter"],
  ["enter splits a done task", tasks("[x]on¦e", "two") + end, "enter"],
  ["enter in an empty task leaves the list", tasks("one", "¦") + end, "enter"],
  ["enter splits a quoted paragraph", quote("on¦e") + end, "enter"],
  ["enter in a quote's empty last paragraph leaves it", quote("one", "¦") + end, "enter"],
  ["enter in a quote's empty middle paragraph divides it", quote("one", "¦", "two") + end, "enter"],
  ["enter in a quote's empty first paragraph", quote("¦", "two") + end, "enter"],
  ["enter in the only empty quoted paragraph", quote("¦") + end, "enter"],
  ["enter in a quoted list's empty last item", quote(ul("one", "¦")) + end, "enter"],
  ["enter in code adds a line", `<pre><code>one¦</code></pre>${end}`, "enter"],
  ["a third enter at the end of code leaves it", `<pre><code>one\n\n¦</code></pre>${end}`, "enter"],
  ["enter on empty lines inside code stays", `<pre><code>one\n\n¦two</code></pre>${end}`, "enter"],
  ["enter in a cell splits its paragraph", table(["on¦e", "two"]) + end, "enter"],
  ["enter in an empty cell", table(["¦", "two"]) + end, "enter"],
  ["enter over a selection across items", ul("o‹ne", "tw›o") + end, "enter"],
  ["enter over a selection across paragraphs", `<p>o‹ne</p><p>tw›o</p>${end}`, "enter"],

  // Backspace
  ["backspace joins paragraphs", `<p>one</p><p>¦two</p>${end}`, "backspace"],
  ["backspace joins a paragraph into a heading", `<h2>one</h2><p>¦two</p>${end}`, "backspace"],
  ["backspace under an empty paragraph keeps the heading", `<p></p><h2>¦two</h2>${end}`, "backspace"],
  ["backspace in an empty paragraph", `<p>one</p><p>¦</p>${end}`, "backspace"],
  ["backspace turns an empty first heading into text", `<h2>¦</h2>${end}`, "backspace"],
  ["backspace leaves a first heading with text alone", `<h2>¦one</h2>${end}`, "backspace"],
  ["backspace at the start of the manuscript", `<p>¦one</p>${end}`, "backspace"],
  ["backspace lifts the first item", ul("¦one", "two") + end, "backspace"],
  ["backspace lifts a middle item", ul("one", "¦two", "three") + end, "backspace"],
  ["backspace lifts a last item", ul("one", "¦two") + end, "backspace"],
  ["backspace lifts an only item", ul("¦one") + end, "backspace"],
  ["backspace lifts an item with a nested list", ul("one", `<p>¦two</p>${ul("in")}`, "three") + end, "backspace"],
  ["backspace lifts a nested item", ul(`<p>one</p>${ul("a", "¦b", "c")}`, "two") + end, "backspace"],
  ["backspace lifts a first nested item", ul(`<p>one</p>${ul("¦a", "b")}`) + end, "backspace"],
  ["backspace lifts a task", tasks("one", "¦two") + end, "backspace"],
  ["backspace joins an item's second paragraph", ul("<p>one</p><p>¦two</p>") + end, "backspace"],
  ["backspace after a list joins its last item", `${ul("one", "two")}<p>¦three</p>${end}`, "backspace"],
  ["backspace after a list with an empty last item", `${ul("one", "")}<p>¦three</p>${end}`, "backspace"],
  ["backspace after a nested list joins its deepest last item", `${ul(`<p>one</p>${ul("in")}`)}<p>¦three</p>${end}`, "backspace"],
  ["backspace in an empty paragraph after a list", `${ul("one", "two")}<p>¦</p>${end}`, "backspace"],
  ["backspace lifts a quote's first paragraph", `<p>one</p>${quote("¦two", "three")}${end}`, "backspace"],
  ["backspace lifts an only quoted paragraph", quote("¦two") + end, "backspace"],
  ["backspace joins inside a quote", quote("one", "¦two") + end, "backspace"],
  ["backspace after a quote enters it", `${quote("one")}<p>¦two</p>${end}`, "backspace"],
  ["backspace between two quotes joins them", `${quote("one")}<p>¦two</p>${quote("three")}${end}`, "backspace"],
  ["backspace under an empty quote", `${quote("")}<p>¦two</p>${end}`, "backspace"],
  ["backspace after a rule removes it", `<p>one</p><hr><p>¦two</p>${end}`, "backspace"],
  ["backspace in an empty paragraph after a rule", `<p>one</p><hr><p>¦</p>${end}`, "backspace"],
  ["backspace after a table with text", `${table(["one", "two"])}<p>¦three</p>${end}`, "backspace"],
  ["backspace in an empty paragraph after a table", `${table(["one", "two"])}<p>¦</p>${end}`, "backspace"],
  ["backspace at the start of a cell", table(["one", "¦two"]) + end, "backspace"],
  ["backspace joins inside a cell", table(["one", "<p>two</p><p>¦three</p>"]) + end, "backspace"],
  ["backspace at the start of first code", `<pre><code>¦one</code></pre>${end}`, "backspace"],
  ["backspace in empty code", `<p>one</p><pre><code>¦</code></pre>${end}`, "backspace"],
  ["backspace at the start of later code", `<p>one</p><pre><code>¦two</code></pre>${end}`, "backspace"],
  ["backspace after code joins it", `<pre><code>one</code></pre><p>¦two</p>${end}`, "backspace"],
  ["backspace joins formatted words into code", `<pre><code>one</code></pre><p>¦t<strong>w</strong>o<br>three</p>${end}`, "backspace"],
  ["backspace joins lines of code into a paragraph", `<p>one</p><pre><code>¦two\n\nthree</code></pre>${end}`, "backspace"],

  // Delete
  ["delete joins paragraphs", `<p>one¦</p><p>two</p>${end}`, "delete"],
  ["delete joins a heading into a paragraph", `<p>one¦</p><h2>two</h2>${end}`, "delete"],
  ["delete in an empty paragraph keeps the next block", `<p>¦</p><h2>two</h2>${end}`, "delete"],
  ["delete joins the next item", ul("one¦", "two", "three") + end, "delete"],
  ["delete before a rule removes it", `<p>one¦</p><hr><p>two</p>${end}`, "delete"],
  ["delete in an empty paragraph before a rule", `<p>¦</p><hr><p>two</p>${end}`, "delete"],
  ["delete at the end of a cell", table(["one¦", "two"]) + end, "delete"],
  ["delete before a table", `<p>one¦</p>${table(["a", "b"])}${end}`, "delete"],
  ["delete inside a quote", quote("one¦", "two") + end, "delete"],
  ["delete from words into code", `<p>o‹ne</p><pre><code>two\nth›ree\nfour</code></pre>${end}`, "delete"],
  ["delete from code into words", `<pre><code>one\nt‹wo</code></pre><p>th›r<em>ee</em></p>${end}`, "delete"],

  // Tab
  ["tab sinks an item", ul("one", "¦two", "three") + end, "tab"],
  ["tab on a first item does nothing", ul("¦one", "two") + end, "tab"],
  ["tab joins the previous item's nested list", ul(`<p>one</p>${ul("in")}`, "¦two") + end, "tab"],
  ["tab carries an item's own nested list", ul("one", `<p>¦two</p>${ul("in")}`) + end, "tab"],
  ["tab sinks several items", ul("one", "t‹wo", "thr›ee", "four") + end, "tab"],
  ["tab sinks a numbered item", ol("one", "¦two") + end, "tab"],
  ["tab sinks a task", tasks("one", "¦two") + end, "tab"],
  ["shift-tab lifts a nested item", ul(`<p>one</p>${ul("a", "¦b", "c")}`, "two") + end, "shift-tab"],
  ["shift-tab lifts a last nested item", ul(`<p>one</p>${ul("a", "¦b")}`, "two") + end, "shift-tab"],
  ["shift-tab lifts an item with its nested list", ul(`<p>one</p>${ul(`<p>¦a</p>${ul("deep")}`, "b")}`) + end, "shift-tab"],
  ["shift-tab lifts a top item out", ul("one", "¦two", "three") + end, "shift-tab"],
  ["shift-tab lifts several items", ul(`<p>one</p>${ul("a", "‹b", "c›", "d")}`) + end, "shift-tab"],
  ["shift-tab lifts a task", tasks(`<p>one</p>${tasks("¦a")}`) + end, "shift-tab"],
  ["tab indents a paragraph", `<p>¦one</p>${end}`, "tab"],

  // Replacing a selection across containers
  ["typing over a paragraph and items", `<p>o‹ne</p>${ul("two", "th›ree", "four")}${end}`, "type"],
  ["typing over items and a paragraph", `${ul("one", "t‹wo")}<p>th›ree</p>${end}`, "type"],
  ["typing over two lists", `${ul("one", "t‹wo")}<p>mid</p>${ul("th›ree", "four")}${end}`, "type"],
  ["typing over a list and a numbered list", `${ul("one", "t‹wo")}<p>mid</p>${ol("th›ree", "four")}${end}`, "type"],
  ["typing over a list and tasks", `${ul("one", "t‹wo")}<p>mid</p>${tasks("th›ree", "four")}${end}`, "type"],
  ["typing into a nested item from above", `<p>o‹ne</p>${ul(`<p>two</p>${ul("th›ree", "four")}`, "five")}${end}`, "type"],
  ["typing into a parent item from above", `<p>o‹ne</p>${ul(`<p>tw›o</p>${ul("three")}`, "four")}${end}`, "type"],
  ["typing over items at different depths", ul(`<p>o‹ne</p>${ul("in")}`, "tw›o", "three") + end, "type"],
  ["typing out of a nested item", ul(`<p>one</p>${ul("i‹n", "deep")}`, "tw›o", "three") + end, "type"],
  ["typing over a quote and a paragraph", `${quote("o‹ne", "two")}<p>th›ree</p>${end}`, "type"],
  ["typing over a paragraph and a quote", `<p>o‹ne</p>${quote("tw›o", "three")}${end}`, "type"],
  ["typing over a rule between paragraphs", `<p>o‹ne</p><hr><p>tw›o</p>${end}`, "type"],
  ["typing over a table between paragraphs", `<p>o‹ne</p>${table(["a", "b"])}<p>tw›o</p>${end}`, "type"],
  ["typing over whole items", ul("‹one", "two›", "three") + end, "type"],
  ["deleting from the start keeps the last block's kind", `<h2>‹one</h2><p>tw›o</p>${end}`, "backspace"],
  ["deleting whole blocks leaves the first kind empty", `<h2>‹one</h2><p>two›</p>${end}`, "backspace"],
  ["deleting to a block's start removes the first", `<h2>‹one</h2><p>›two</p>${end}`, "backspace"],
  ["deleting into a list from a block's start", `<p>‹one</p>${ul("two", "th›ree", "four")}${end}`, "backspace"],
  ["deleting from an item's start into the next", ul("one", "‹two", "th›ree", "four") + end, "backspace"],
  ["deleting part of two items", ul("o‹ne", "tw›o", "three") + end, "backspace"],
  ["deleting whole items", ul("one", "‹two", "three›", "four") + end, "backspace"],
  ["deleting a whole list", ul("‹one", "two›") + end, "backspace"],
  ["deleting a paragraph and part of a quote", `<p>o‹ne</p>${quote("tw›o", "three")}${end}`, "backspace"],
  ["deleting everything", `<h2>‹one</h2>${ul("two")}<p>end›</p>`, "backspace"],

  // List and quote commands
  ["bullets on a paragraph", `<p>¦one</p>${end}`, "bullets"],
  ["bullets on several paragraphs", `<p>o‹ne</p><p>tw›o</p>${end}`, "bullets"],
  ["bullets on a heading", `<h2>¦one</h2>${end}`, "bullets"],
  ["bullets on a paragraph and a heading", `<h2>o‹ne</h2><p>tw›o</p>${end}`, "bullets"],
  ["bullets off for one item", ul("one", "¦two", "three") + end, "bullets"],
  ["bullets off for several items", ul("one", "t‹wo", "thr›ee", "four") + end, "bullets"],
  ["bullets off for a nested item", ul(`<p>one</p>${ul("¦in")}`, "two") + end, "bullets"],
  ["bullets to numbers changes the whole list", ul("one", "¦two") + end, "numbers"],
  ["numbers to bullets changes the whole list", ol("one", "¦two") + end, "bullets"],
  ["bullets to tasks changes the selected item", ul("one", "¦two", "three") + end, "tasks"],
  ["tasks to bullets changes the selected item", tasks("one", "¦two", "three") + end, "bullets"],
  ["bullets between two lists join them", `${ul("one")}<p>¦two</p>${ul("three")}${end}`, "bullets"],
  ["numbers below bullets do not join", `${ul("one")}<p>¦two</p>${end}`, "numbers"],
  ["bullets inside a quote", quote("¦one", "two") + end, "bullets"],
  ["bullets inside a cell", table(["¦one", "two"]) + end, "bullets"],
  ["tasks on a paragraph", `<p>¦one</p>${end}`, "tasks"],
  ["quote on a paragraph", `<p>¦one</p>${end}`, "quote"],
  ["quote on several blocks", `<h2>o‹ne</h2><p>tw›o</p>${end}`, "quote"],
  ["quote on a paragraph and a list", `<p>o‹ne</p>${ul("tw›o", "three")}${end}`, "quote"],
  ["quote off for one paragraph", quote("one", "¦two", "three") + end, "quote"],
  ["quote off for a whole quote", quote("‹one", "two›") + end, "quote"],
  ["heading on an item leaves the list", ul("one", "¦two", "three") + end, "heading"],
  ["heading on a quoted paragraph stays quoted", quote("¦one") + end, "heading"],
  ["code on an item leaves the list", ul("one", "¦two") + end, "code"],
  ["code on formatted text keeps only the text", `<p>a<strong>b</strong>¦c</p>${end}`, "code"],
  ["code on a line break makes a new line", `<p>a¦b<br>c</p>${end}`, "code"],
  ["code off turns new lines into line breaks", `<pre><code class="language-rust">a¦b\nc</code></pre>${end}`, "code"],
  ["typing in empty code", `<pre><code>¦</code></pre>${end}`, "type"],
  ["typing over words in code", `<pre><code>a‹b›c</code></pre>${end}`, "type"],
  ["bold does nothing in code", `<pre><code>a‹b›c</code></pre>${end}`, "bold"],
  ["bold skips the code in a selection", `<p>a‹b</p><pre><code>c›d</code></pre>${end}`, "bold"],
  ["inline code does nothing in code", `<pre><code>a‹b›c</code></pre>${end}`, "inline-code"],
  ["clearing an item leaves the list", ul("one", "¦two", "three") + end, "clear"],
  ["clearing a nested item leaves both lists", ul(`<p>one</p>${ul("a", "¦b", "c")}`, "two") + end, "clear"],
  ["clearing several items", ul("o‹ne", "tw›o", "three") + end, "clear"],
  ["clearing a quote", quote("‹one", "two›") + end, "clear"],
  ["clearing a heading", `<h2 style="text-align: center">‹one›</h2>${end}`, "clear"],
  ["clearing inside a cell stays in the cell", table([ul("¦one"), "two"]) + end, "clear"],

  // The paragraph that keeps a manuscript open at its end
  ["a list at the very end is followed by a paragraph", ul("on¦e"), "type"],
  ["a rule at the very end is followed by a paragraph", "<p>on¦e</p><hr>", "type"],
  ["text at the very end needs no paragraph", "<p>on¦e</p>", "type"],
];

const recorded: Array<{ name: string; before: string; action: string; after: string }> = [];

await withEditor({}, ({ host }) => {
  for (const [name, content, action] of cases) {
    const clean = opened(host, content);
    const before = clean.state.doc;
    const chain = () => clean.chain();
    const actions: Record<string, () => unknown> = {
      enter: () => press(clean, "Enter"),
      backspace: () => press(clean, "Backspace"),
      delete: () => press(clean, "Delete"),
      tab: () => press(clean, "Tab"),
      "shift-tab": () => press(clean, "Tab", true),
      type: () => clean.view.dispatch(clean.state.tr.insertText("X")),
      bullets: () => chain().toggleBulletList().run(),
      numbers: () => chain().toggleOrderedList().run(),
      tasks: () => chain().toggleTaskList().run(),
      quote: () => chain().toggleBlockquote().run(),
      heading: () => chain().toggleHeading({ level: 2 }).run(),
      code: () => chain().toggleCodeBlock().run(),
      bold: () => chain().toggleBold().run(),
      "inline-code": () => chain().toggleCode().run(),
      clear: () => (chain().unsetAllMarks() as any).unsetParagraphFormat().clearNodes().run(),
    };
    actions[action]!();
    recorded.push({
      name,
      before: content,
      action,
      after: shown(clean) + (before.eq(clean.state.doc) ? " unchanged" : ""),
    });
    clean.destroy();
  }
});

const output = new URL("./structure-web-reference.json", import.meta.url).pathname;
await Bun.write(output, `${JSON.stringify(recorded, null, 1)}\n`);
console.log(`${recorded.length} cases -> ${output}`);
process.exit(0);
