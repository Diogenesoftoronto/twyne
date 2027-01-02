import { afterAll, beforeAll, describe, expect, test } from "bun:test";
// @ts-expect-error jsdom is intentionally untyped in this project.
import { JSDOM } from "jsdom";
import {
  htmlToTypst,
  typstToHtml,
  reconcileTypstSource,
  TYPST_DOCUMENT_PREAMBLE,
  TYPST_HELPERS,
  migrateTypstSource,
} from "./document";

const previousParser = Object.getOwnPropertyDescriptor(globalThis, "DOMParser");
afterAll(() => {
  if (previousParser)
    Object.defineProperty(globalThis, "DOMParser", previousParser);
  else Reflect.deleteProperty(globalThis, "DOMParser");
});
beforeAll(() => {
  const dom = new JSDOM();
  Object.defineProperty(globalThis, "DOMParser", {
    configurable: true,
    writable: true,
    value: dom.window.DOMParser,
  });
});
const canonical = (html: string) =>
  new DOMParser().parseFromString(html, "text/html").body.innerHTML;

describe("Typst document source", () => {
  test("reconstructs rich structure and attributes from source", () => {
    const html =
      '<h2 style="text-align: center">Title</h2><p data-indent="2">A <strong>bold <em>word</em></strong> with <a href="https://example.com">a link</a>.<sup data-type="footnote" data-endnote-text="A note"></sup></p><table data-table-caption="Data"><tbody><tr><th colspan="2"><p>Head</p></th></tr><tr><td><p>One</p></td><td data-cell-background="#ff0000"><p>Two</p></td></tr></tbody></table><figure><img src="https://example.com/a.png" alt="A picture"><figcaption>A caption</figcaption></figure>';
    expect(canonical(typstToHtml(htmlToTypst(html)))).toBe(canonical(html));
  });
  test("editing Typst around an Apparatus footnote preserves its source link", () => {
    const note =
      '<sup data-type="footnote" data-endnote-text="(Bell)" data-source-id="trade"></sup>';
    const source = htmlToTypst(`<p>Salt${note}</p>`);
    expect(canonical(typstToHtml(source.replace("Salt", "Salt roads")))).toBe(
      canonical(`<p>Salt roads${note}</p>`),
    );
  });
  test("a paragraph may open with a comment, colour, highlight or equation", () => {
    for (const opening of [
      '<span data-comment-id="a" class="twyne-comment-mark">First words</span>',
      '<mark data-color="#ffe89a">First words</mark>',
      '<span style="color: #8a1c1c">First words</span>',
      '<span data-type="inline-math" data-latex="x^2">x^2</span>',
    ]) {
      for (const html of [
        `<p>${opening} then more.</p>`,
        `<blockquote><p>${opening} then more.</p></blockquote>`,
      ]) {
        const source = htmlToTypst(html);
        expect(canonical(typstToHtml(source))).toBe(canonical(html));
        expect(
          canonical(typstToHtml(reconcileTypstSource("Old words.", html))),
        ).toBe(canonical(html));
      }
    }
  });
  test("actual edited body is authoritative", () => {
    const source = htmlToTypst("<p>Hello <strong>world</strong></p>");
    expect(typstToHtml(source.replace("*world*", "*universe*"))).toBe(
      "<p>Hello <strong>universe</strong></p>",
    );
  });
  test("source helper arguments update math and diagram attributes", () => {
    const source = htmlToTypst(
      '<div data-type="block-math" data-latex="x^2">x^2</div><div data-type="mermaid-diagram" data-mermaid-source="graph TD; A-->B">graph TD; A--&gt;B</div>',
    );
    const updated = source
      .replace('#twyne-math("x^2",', '#twyne-math("x^3",')
      .replace(
        '#twyne-mermaid("graph TD; A-->B")',
        '#twyne-mermaid("graph TD; A-->C")',
      );
    const dom = new DOMParser().parseFromString(
      typstToHtml(updated),
      "text/html",
    );
    expect(dom.querySelector("[data-latex]")?.getAttribute("data-latex")).toBe(
      "x^3",
    );
    expect(
      dom
        .querySelector("[data-mermaid-source]")
        ?.getAttribute("data-mermaid-source"),
    ).toBe("graph TD; A-->C");
  });
  test("imports native prose, headings, lists and marks", () => {
    expect(
      typstToHtml("= Title\n\nHello *bold* and _italic_.\n\n- First\n- Second"),
    ).toBe(
      "<h1>Title</h1><p>Hello <strong>bold</strong> and <em>italic</em>.</p><ul><li><p>First</p></li><li><p>Second</p></li></ul>",
    );
  });
  test("unknown inline and block syntax survives rich edits verbatim", () => {
    const source =
      "// comment\n#let custom = [hello]\n\nA #custom beside $x^2$.\n\nLast";
    const html = typstToHtml(source);
    expect(reconcileTypstSource(source, html)).toBe(source);
    const updated = reconcileTypstSource(
      source,
      html.replace("<p>Last</p>", "<p>Edited</p>"),
    );
    expect(updated).toContain("// comment\n#let custom = [hello]");
    expect(updated).toContain("A #custom beside $x^2$.");
    expect(typstToHtml(updated)).toContain("Edited");
  });
  test("malformed wrappers survive without interpreting HTML or Javascript", () => {
    const source = '#twyne-node("p", "{}")[';
    const html = typstToHtml(source);
    expect(
      new DOMParser()
        .parseFromString(html, "text/html")
        .querySelector("[data-typst-source]")
        ?.getAttribute("data-typst-source"),
    ).toBe(source);
    expect(typstToHtml('#text("<script>alert(1)</script>")')).not.toContain(
      "<script>",
    );
  });
  test("changed preamble is preserved as authored source", () => {
    const source = htmlToTypst("<p>Text</p>").replace(
      "width: 100%",
      "width: 90%",
    );
    expect(reconcileTypstSource(source, typstToHtml(source))).toBe(source);
  });
  test("repeated rich edits retain authored whitespace without accumulating separators", () => {
    let source = "= Authored heading\n\n  An untouched paragraph.\n\nTail 0";
    const originalSize = source.length;
    for (let i = 1; i <= 20; i++) {
      source = reconcileTypstSource(
        source,
        typstToHtml(source).replace(`<p>Tail ${i - 1}</p>`, `<p>Tail ${i}</p>`),
      );
    }
    expect(source).toContain("= Authored heading\n\n  An untouched paragraph.");
    expect(source.length).toBeLessThan(
      TYPST_DOCUMENT_PREAMBLE.length + originalSize + 100,
    );
    expect(typstToHtml(source)).toContain("<p>Tail 20</p>");
  });
  test("preserves escaped strings, unicode and nested delimiters", () => {
    const html =
      '<p>"Back\\slash" [bracket] {brace} #hash 💚 &lt;angle&gt;</p>';
    expect(canonical(typstToHtml(htmlToTypst(html)))).toBe(canonical(html));
    expect(htmlToTypst(html)).not.toContain("twyne-node");
  });
  test("writes prose as idiomatic Typst markup", () => {
    const html =
      '<h1>Chapter</h1><p>It was <strong>dark</strong>, <em>stormy</em> and <a href="https://x.org">linked</a>.</p><ul><li><p>One</p><ul><li><p>Nested</p></li></ul></li></ul><blockquote><p>Quoted</p></blockquote><pre><code class="language-js">let x = 1;</code></pre><div data-type="page-break"></div>';
    const source = htmlToTypst(html);
    expect(source).toBe(
      '= Chapter\n\nIt was *dark*, _stormy_ and #link("https://x.org")[linked].\n\n- One\n  - Nested\n\n#quote(block: true)[\nQuoted\n]\n\n```js\nlet x = 1;\n```\n\n#pagebreak()',
    );
    expect(canonical(typstToHtml(source))).toBe(canonical(html));
  });
  test("escapes only what Typst would read as markup", () => {
    const html =
      "<p>1. not a list</p><p>- nor this</p><p>wo<strong>rd</strong>s with 5*3, a_b, https://x.org, // and #hash</p><p>Line<br>break, <code>code</code> -- and ...</p>";
    const source = htmlToTypst(html);
    expect(source).toContain("1\\. not a list");
    expect(source).toContain("wo#strong[rd]s");
    expect(canonical(typstToHtml(source))).toBe(canonical(html));
  });
  test("adjacent lists of one kind stay separate lists", () => {
    const html =
      "<ol><li><p>A</p></li></ol><ol><li><p>B</p></li></ol><ul><li><p>C</p></li></ul>";
    expect(canonical(typstToHtml(htmlToTypst(html)))).toBe(canonical(html));
  });
  test("migrates drafts saved with the inline helper preamble", () => {
    const legacy =
      TYPST_DOCUMENT_PREAMBLE +
      '#twyne-node("h1", "{}")[#text("Old")]\n\n// mine\n#set text(red)\n\n#twyne-node("p", "{}")[#text("Hello ")#twyne-node("strong", "{}")[#text("world")]]';
    const migrated = migrateTypstSource(legacy);
    expect(migrated).toBe("= Old\n\n// mine\n#set text(red)\n\nHello *world*");
    expect(typstToHtml(migrated)).toBe(typstToHtml(legacy));
    expect(reconcileTypstSource(legacy, typstToHtml(legacy))).toBe(migrated);
  });
  test("bounds input and depth", () => {
    expect(() => typstToHtml("x".repeat(5_000_001))).toThrow("5 MB");
    expect(() =>
      htmlToTypst("<div>".repeat(150) + "x" + "</div>".repeat(150)),
    ).toThrow("nesting");
  });
});

async function createDocumentCompiler() {
  const { createTypstCompiler } = await import(
    "@myriaddreamin/typst.ts/compiler"
  );
  const { loadFonts } = await import("@myriaddreamin/typst.ts/options.init");
  const { readFile } = await import("node:fs/promises");
  const compiler = createTypstCompiler();
  const font = await readFile(
    new URL("../../assets/typst/LibertinusSerif-Regular.otf", import.meta.url),
  );
  await compiler.init({
    getModule: () =>
      readFile(
        new URL(
          "../../../node_modules/@myriaddreamin/typst-ts-web-compiler/pkg/typst_ts_web_compiler_bg.wasm",
          import.meta.url,
        ),
      ),
    beforeBuild: [loadFonts([font], { assets: false })],
  });
  return compiler;
}

test("canonical source compiles rich content with the real Typst compiler", async () => {
  const compiler = await createDocumentCompiler();
  compiler.addSource(
    "/main.typ",
    TYPST_HELPERS +
      "\n" +
      htmlToTypst(
        '<h1>Title</h1><p>A <strong>bold</strong> thought with a <sup data-type="footnote" data-endnote-text="Citation"></sup>.</p><ul><li><p>One</p></li><li><p>Two</p></li></ul><ol><li><p>First</p></li><li><p>Second</p></li></ol><table><tbody><tr><th colspan="2"><p>Title</p></th></tr><tr><td><p>A</p></td><td><p>B</p></td></tr></tbody></table>',
      ),
  );
  await compiler.runWithWorld(
    { mainFilePath: "/main.typ", inputs: {} },
    async (world) => {
      const result = await world.pdf({ diagnostics: "full" });
      expect(
        result.diagnostics?.filter((d) => d.severity === "error") ?? [],
      ).toEqual([]);
      expect(result.result).toBeDefined();
    },
  );
}, 30000);

test("ordered list starts produce real Typst numbering and preserve HTML attributes", async () => {
  const cases = [
    { attribute: "", start: 1 },
    { attribute: ' start="1"', start: 1 },
    { attribute: ' start="7"', start: 7 },
    { attribute: ' start="7.6"', start: 8 },
    { attribute: ' start="0"', start: 1 },
    { attribute: ' start="-12"', start: 1 },
    { attribute: ' start="1000001"', start: 1000000 },
    { attribute: ' start=""', start: 1 },
    { attribute: ' start="invalid"', start: 1 },
    { attribute: ' start="NaN"', start: 1 },
    { attribute: ' start="Infinity"', start: 1 },
    { attribute: ' start="7oops"', start: 1 },
    { attribute: ' start="1e3"', start: 1 },
  ];
  const html = cases
    .map(
      ({ attribute }) =>
        `<ol${attribute}><li><p>First</p></li><li><p>Second</p></li></ol>`,
    )
    .join("");
  const source = htmlToTypst(html);
  expect(canonical(typstToHtml(source))).toBe(canonical(html));
  const compiler = await createDocumentCompiler();
  // Metadata comes from Typst's label callback, after layout has numbered each item.
  compiler.addSource(
    "/numbering.typ",
    TYPST_HELPERS +
      '\n#set enum(numbering: n => { metadata(n); numbering("1.", n) })\n' +
      source,
  );
  await compiler.runWithWorld(
    { mainFilePath: "/numbering.typ", inputs: {} },
    async (world) => {
      const result = await world.pdf({ diagnostics: "full" });
      expect(
        result.diagnostics?.filter((d) => d.severity === "error") ?? [],
      ).toEqual([]);
      expect(result.result).toBeDefined();
      expect(
        await world.query<(number | "auto")[]>({
          selector: "enum",
          field: "start",
        }),
        // The plain list is native `+` markup, which numbers from its default.
      ).toEqual(cases.map(({ start }, i) => (i === 0 ? "auto" : start)));
      expect(
        await world.query<number[]>({ selector: "metadata", field: "value" }),
      ).toEqual(cases.flatMap(({ start }) => [start, start + 1]));
    },
  );
}, 30000);
