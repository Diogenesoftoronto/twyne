/**
 * What typing turns into in the web editor: smart punctuation, Markdown-style
 * marks and blocks, links. Recorded from its real extension set.
 * `src/editor/input_rules_tests.rs` replays every case natively.
 *
 *   bun desktop/gpui/fixtures/editor/capture-typing-web.ts
 *
 * Typed text goes in one character at a time. ⏎ is Enter, ⌫ Backspace, ↶ undo,
 * and « … » a piece an input method commits at once.
 */
import { withEditor } from "../../../../src/components/editor/test-harness";
import { find, tokenize } from "linkifyjs";
import type { Editor } from "@tiptap/core";
import { opened, press, shown } from "./web-outline";

const end = "<p>end</p>";
const p = (text: string) => `<p>${text}</p>${end}`;

const cases: Array<[string, string, string]> = [
  // Smart punctuation
  ["double quotes around a word", p("¦"), `"hello" said`],
  ["double quotes after a space", p("she said ¦"), `"no"`],
  ["double quotes after a bracket", p("(¦"), `"no")`],
  ["double quotes after an em dash", p("wait—¦"), `"no"`],
  ["single quotes and an apostrophe", p("¦"), `'it's' a`],
  ["nested quotes", p("¦"), `"'tis"`],
  ["a quote before existing text", p("¦word"), `"`],
  ["a dash from two hyphens", p("a¦b"), "--"],
  ["a dash and typing on", p("wait¦"), "--what"],
  ["an ellipsis", p("and then¦"), "... "],
  ["arrows", p("a ¦"), "-> <-"],
  ["copyright", p("¦"), "(c) (tm) (sm) (r)"],
  ["fractions", p("add ¦"), "1/2 cup 1/4 of 3/4 x"],
  ["a fraction at the start", p("¦"), "1/2 "],
  ["a date is no fraction", p("¦"), "11/2 "],
  ["plus or minus and not equal", p("a ¦"), "+/- b != c"],
  ["angle quotes", p("a ¦"), "<<b>>"],
  ["multiplication", p("¦"), "2x3 2 * 3"],
  ["powers", p("m¦"), "^2 m^3"],
  ["three hyphens in a line", p("word ¦"), "---"],
  ["backspace gives the literal hyphens back", p("a¦"), "--⌫"],
  ["backspace gives the straight quote back", p("¦"), `"⌫`],
  ["a second backspace deletes", p("a¦"), "--⌫⌫"],
  ["typing on after a restored quote", p("¦"), `"⌫hi`],
  ["undo gives the literal hyphens back", p("a¦"), "--↶"],
  ["bold words give their mark to the dash", p("<strong>a¦</strong>"), "--"],

  // Marks
  ["bold", p("a ¦"), "**word** on"],
  ["bold with underscores", p("a ¦"), "__word__ on"],
  ["italic", p("a ¦"), "*word* on"],
  ["italic with underscores", p("a ¦"), "_two words_ on"],
  ["strike", p("a ¦"), "~~word~~ on"],
  ["highlight", p("a ¦"), "==word== on"],
  ["inline code", p("a ¦"), "`let x` on"],
  ["bold at the start of a paragraph", p("¦"), "**word**"],
  ["no bold inside a word", p("a¦"), "**word**"],
  ["no italic over spaces", p("a ¦"), "* word *"],
  ["bold keeps an italic word", p("a **<em>word</em>¦"), "**"],
  ["bold before text", p("¦ after"), "**word**"],
  ["backspace gives the stars back", p("a ¦"), "**word**⌫"],
  ["undo gives the stars back", p("a ¦"), "**word**↶"],
  ["code is left alone", p("<code>a¦</code>"), `--"`],
  ["a code block is left alone", `<pre><code>a¦</code></pre>${end}`, `--"1/2 `],
  ["code in a sentence with stars", p("a `*x*¦"), "`"],

  // Blocks
  ["a heading", p("¦"), "# Title"],
  ["a second level heading", p("¦"), "## Title"],
  ["a third level heading", p("¦"), "### Title"],
  ["four signs are no heading", p("¦"), "#### Title"],
  ["a heading before text", p("¦Title"), "## "],
  ["a heading changes level", `<h2>¦Title</h2>${end}`, "# "],
  ["no heading in the middle", p("a ¦"), "# b"],
  ["a quote", p("¦"), "> words"],
  ["a quote goes on with the one above", `<blockquote><p>one</p></blockquote>${p("¦")}`, "> two"],
  ["a bullet", p("¦"), "- one"],
  ["a bullet with a star", p("¦"), "* one"],
  ["a bullet with a plus", p("¦"), "+ one"],
  ["a bullet before text", p("¦one"), "- "],
  ["a bullet goes on with the list above", `<ul><li><p>one</p></li></ul>${p("¦")}`, "- two"],
  ["a bullet above a list", `${p("¦").replace(end, "")}<ul><li><p>two</p></li></ul>${end}`, "- one"],
  ["a bullet after a numbered list", `<ol><li><p>one</p></li></ol>${p("¦")}`, "- two"],
  ["a number", p("¦"), "1. one"],
  ["a number that starts later", p("¦"), "4. four"],
  ["a number goes on with the list above", `<ol><li><p>one</p></li></ol>${p("¦")}`, "2. two"],
  ["a number that does not follow", `<ol><li><p>one</p></li></ol>${p("¦")}`, "5. five"],
  ["a number goes on with a list that starts later", `<ol start="3"><li><p>three</p></li></ol>${p("¦")}`, "4. four"],
  ["a task", p("¦"), "[ ] one"],
  ["a task without a space", p("¦"), "[] one"],
  ["a done task", p("¦"), "[x] one"],
  ["a task after a task list", `<ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p>one</p></li></ul>${p("¦")}`, "[ ] two"],
  ["no list inside an item's first line", `<ul><li><p>¦</p></li></ul>${end}`, "- one"],
  ["no heading inside an item's first line", `<ul><li><p>¦</p></li></ul>${end}`, "# one"],
  ["a list in an item's second line", `<ul><li><p>one</p><p>¦</p></li></ul>${end}`, "- two"],
  ["no list from a heading", `<h2>¦Title</h2>${end}`, "- "],
  ["a quote from a heading", `<h2>¦Title</h2>${end}`, "> "],
  ["a list inside a quote", `<blockquote><p>¦</p></blockquote>${end}`, "- one"],
  ["a list inside a cell", `<table><tbody><tr><td><p>¦</p></td><td><p>b</p></td></tr></tbody></table>${end}`, "- one"],
  ["a rule from hyphens", p("¦"), "---after"],
  ["a rule from underscores", p("¦"), "___ after"],
  ["a rule from stars", p("¦"), "*** after"],
  ["a rule before text", p("¦after"), "---"],
  ["a code block", p("¦"), "``` a"],
  ["a code block with its language", p("¦"), "```rust a"],
  ["a code block from tildes", p("¦"), "~~~ a"],
  ["backspace gives the bullet's hyphen back", p("¦"), "- ⌫"],
  ["backspace gives the heading's sign back", p("¦"), "# ⌫"],
  ["backspace gives the hyphens of a rule back", p("¦"), "---⌫"],
  ["undo gives the bullet's hyphen back", p("¦"), "- ↶"],

  // Enter
  ["enter after code signs opens a code block", p("¦"), "```⏎a"],
  ["enter after code signs with a language", p("¦"), "```rust⏎a"],
  ["enter after a hyphen starts a list", p("¦"), "-⏎one"],
  ["enter after a number starts a list", p("¦"), "1.⏎one"],
  ["enter after a quote sign starts a quote", p("¦"), ">⏎one"],
  ["enter after words does nothing more", p("¦"), "one - ⏎two"],

  // Links
  ["an address becomes a link after a space", p("see ¦"), "https://example.com/a?b=c now"],
  ["an address without a scheme", p("see ¦"), "example.com now"],
  ["an address before a comma", p("see ¦"), "example.com, now"],
  ["an address in brackets", p("see ¦"), "(example.com) now"],
  ["a mail address", p("write to ¦"), "ada@example.com now"],
  ["an address after enter", p("see ¦"), "example.com⏎now"],
  ["no link without a known ending", p("see ¦"), "example.words now"],
  ["no link for a number", p("see ¦"), "1.5 and 10.0.0.1 now"],
  ["no link for localhost", p("see ¦"), "localhost now"],
  ["no link in code", p("<code>example.com¦</code>"), " now"],
  ["typing on inside a link's end", p(`<a href="https://example.com">here¦</a>`), "after"],
  ["a space ends a link", p(`<a href="https://example.com">here¦</a>`), " after"],
  ["a space inside a link stays linked", p(`<a href="https://example.com">he¦re</a>`), " "],
  ["undo takes the space and the link", p("see example.com¦"), " ↶"],

  // Input methods
  ["a committed word", p("a ¦"), "«word»"],
  ["a committed dash", p("a¦"), "«--»"],
  ["a committed sign ends a mark", p("a **word*¦"), "«*»"],
];

function type(editor: Editor, text: string) {
  const { from, to } = editor.state.selection;
  const handled = editor.view.someProp("handleTextInput", (handle) =>
    handle(editor.view, from, to, text, () => editor.state.tr.insertText(text, from, to)),
  );
  if (!handled) editor.view.dispatch(editor.state.tr.insertText(text, from, to));
}

function play(editor: Editor, typed: string) {
  let piece: string | null = null;
  for (const character of typed) {
    if (character === "«") piece = "";
    else if (character === "»") {
      type(editor, piece!);
      piece = null;
    } else if (piece !== null) piece += character;
    else if (character === "⏎") press(editor, "Enter");
    else if (character === "⌫") {
      if (!press(editor, "Backspace")) {
        const { from } = editor.state.selection;
        editor.view.dispatch(editor.state.tr.delete(from - 1, from));
      }
    } else if (character === "↶") editor.commands.undo();
    else type(editor, character);
  }
}

const recorded: Array<{ name: string; before: string; typed: string; after: string }> = [];
await withEditor({}, ({ host }) => {
  for (const [name, before, typed] of cases) {
    const editor = opened(host, before);
    play(editor, typed);
    recorded.push({ name, before, typed, after: shown(editor) });
    editor.destroy();
  }
});

// Which words of running text the web takes for addresses, and what they open.
const words = [
  "example.com", "Example.COM", "www.example.com", "example.co.uk", "sub.example.org/path", "example.com/",
  "example.com/a/b.html", "example.com?q=1", "example.com?", "example.com#top", "example.com:8080", "example.com:8080/x",
  "example.com:", "example.com.", "example.com,", "example.com;", "example.com!", "example.com)", "(example.com)",
  "[example.com]", "{example.com}", "<example.com>", "\"example.com\"", "“example.com”", "‘example.com’", "example.com’s",
  "http://example.com", "https://example.com", "HTTPS://Example.com/A", "http://localhost:3000", "localhost",
  "localhost:3000", "http://a", "http://", "http:/a", "https://example.com/a(b)c", "https://example.com/a(b", "https://example.com/a)",
  "https://en.wikipedia.org/wiki/Rust_(programming_language)", "https://example.com/a,b", "https://example.com/a,",
  "https://example.com/a.b.", "https://example.com/?a=b&c=d#e", "https://example.com/ü", "https://münchen.de", "münchen.de",
  "ftp://example.com", "file:a", "file://a", "mailto:ada@example.com", "mailto:", "mailto", "http", "tel:123", "news:a",
  "ada@example.com", "ada.lovelace@example.com", "ada+notes@example.co.uk", "ada@example", "ada@localhost", "@example.com",
  "ada@example.com.", "ada@example.com,", "~ada@example.com", "ada@@example.com", "a.b", "a.io", "end.Next", "end.The",
  "etc.and", "i.e.", "e.g.", "U.S.A.", "node.js", "main.rs", "readme.md", "script.py", "file.txt", "1.5", "10.0.0.1",
  "10.0.0.1/a", "http://10.0.0.1", "3.com", "a-b.com", "a--b.com", "-a.com", "a-.com", "a_b.com", "example.com-x", "example.comx",
  "example.com1", "example.c", "example..com", ".com", "com", "com.com", "example.museum", "example.photography", "пример.рф",
  "例え.みんな", "example.みんな", "a.b.c.d", "example.com/a…", "example.com…", "example.com—and", "well.done", "hello.world",
  "This.is", "www.", "www.a", "x.y.z.com/1", "example.com@home", "example.com/@home", "a/b.com", "a#b.com", "a&b.com", "a.com&b.com",
  "a.com|b.com", "https://a.com|https://b.com", "example.com%20", "https://example.com/%20a", "https://example.com/a%", "👍.com", "a👍b.com",
  "https://example.com/「a」", "example.com、", "http://user:pass@example.com/", "user:pass@example.com", "example.com:a", "ada@example.com/a",
];
const addresses = words.map((word) => {
  const tokens = tokenize(word).map((token) => token.toObject("http"));
  return { word, parts: tokens.map((token) => [token.value, token.isLink ? token.href : ""]) };
});
const texts = [
  "See https://example.com/a and example.org, or write to ada@example.com.",
  "No address here. Only words, 1.5 metres, and etc.",
  "https://example.com\nexample.com/b",
];
const passages = texts.map((text) => ({
  text,
  links: find(text, { defaultProtocol: "http" })
    .filter((link) => link.isLink)
    .map((link) => [link.value, link.href]),
}));

const here = (name: string) => new URL(name, import.meta.url).pathname;
await Bun.write(here("./typing-web-reference.json"), `${JSON.stringify(recorded, null, 1)}\n`);
await Bun.write(here("./links-web-reference.json"), `${JSON.stringify({ addresses, passages }, null, 1)}\n`);

// The endings an address may have, as the web's own link finder lists them.
const source = await Bun.file(Bun.resolveSync("linkifyjs", import.meta.dir).replace(/\.cjs$/, ".mjs")).text();
const decode = (encoded: string) => {
  const found: string[] = [];
  const stack: string[] = [];
  let index = 0;
  while (index < encoded.length) {
    let digits = 0;
    while (/[0-9]/.test(encoded[index + digits] ?? "")) digits++;
    if (digits > 0) {
      found.push(stack.join(""));
      for (let pops = Number(encoded.slice(index, index + digits)); pops > 0; pops--) stack.pop();
      index += digits;
    } else {
      stack.push(encoded[index]!);
      index++;
    }
  }
  return found;
};
const list = (name: string) => decode(source.match(new RegExp(`const ${name} = '([^']+)'`))![1]!);
const endings = [...list("encodedTlds"), ...list("encodedUtlds")];
await Bun.write(here("../../assets/editor/top-level-domains.txt"), `${endings.join("\n")}\n`);
console.log(`${recorded.length} typed cases, ${addresses.length} words, ${endings.length} endings`);
process.exit(0);
