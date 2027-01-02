import { describe, expect, test } from "bun:test";
import type { InHand } from "../../utils/design/line";
import { EditorialRoles } from "../editor/extensions/editorial-roles";
import { EndnoteNode } from "../editor/extensions/endnote-node";
import { ImageNode } from "../editor/extensions/image-node";
import { MathExtensions } from "../editor/extensions/math";
import { MermaidDiagram } from "../editor/extensions/mermaid-node";
import { createTableCoreExtensions } from "../editor/extensions/table-format";
import { withEditor } from "../editor/test-harness";
import { inHand } from "./in-hand";

const extensions = [
  ...EditorialRoles,
  ...createTableCoreExtensions(),
  ...MathExtensions,
  EndnoteNode,
  ImageNode,
  MermaidDiagram,
];

/** What is in hand once the cursor stands in the words, or on the node, named. */
async function at(
  content: string,
  target: { words: string } | { node: string; nth?: number },
): Promise<InHand | null> {
  let found: InHand | null = null;
  await withEditor({ content, extensions }, ({ editor }) => {
    let [pos, seen] = [-1, 0];
    editor.state.doc.descendants((node, here) => {
      if (pos >= 0) return false;
      if ("words" in target) {
        const from = node.isText ? node.text!.indexOf(target.words) : -1;
        if (from >= 0) pos = here + from + 1;
      } else if (node.type.name === target.node && seen++ === (target.nth ?? 0))
        pos = here;
    });
    expect(pos).toBeGreaterThanOrEqual(0);
    if ("words" in target) editor.commands.setTextSelection(pos);
    else editor.commands.setNodeSelection(pos);
    found = inHand(editor.state);
  });
  return found;
}

const words = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
const long = "one two three four five six seven eight nine ten eleven twelve";

describe("what is in hand", () => {
  test("a heading comes with its count, its number and the words after it", async () => {
    const hand = await at(
      `<h1>First</h1><h2>Early</h2><h1>Second</h1><h2>Before</h2><h2>The chosen one</h2><p>${long}</p>`,
      { words: "chosen" },
    );
    expect(hand).toMatchObject({ kind: "heading", count: 3, chapters: 2 });
    expect(words(hand!.brief)).toBe("The chosen one");
    expect(words(hand!.whole)).toBe(
      "The chosen one one two three four five six seven eight nine…",
    );
    // One section stands before it in the second chapter, not two in all.
    expect(hand!.counters).toContain("twyne-chapter 2");
    expect(hand!.counters).toContain("twyne-h2 1");
  });

  test("a title brings the kicker over it and the text under it", async () => {
    const piece =
      '<div data-role="kicker">Transport</div><h1>The night bus</h1><div data-role="subtitle">A report</div><p>It leaves at two.</p>';
    const title = await at(piece, { words: "night" });
    expect(title!.kind).toBe("title");
    expect(words(title!.whole)).toBe(
      "Transport The night bus It leaves at two.",
    );
    expect(words(title!.brief)).toBe("The night bus");
    const under = await at(piece, { words: "report" });
    expect(words(under!.whole)).toBe(
      "Transport The night bus A report It leaves at two.",
    );
  });

  test("words in a table or a quotation are set as part of it", async () => {
    const table =
      "<table><tr><th><p>Year</p></th></tr><tr><td><p>Buses</p></td></tr></table>";
    expect((await at(table, { words: "Buses" }))!.kind).toBe("table");
    expect(
      (await at("<blockquote><p>Said so</p></blockquote>", { words: "Said" }))!
        .kind,
    ).toBe("quote");
  });

  test("a table shows a corner of itself, and its caption on its own", async () => {
    const cell = (tag: string, text: string) =>
      `<${tag}><p>${text}</p></${tag}>`;
    const row = (tag: string, name: string) =>
      `<tr>${["a", "b", "c", "d"].map((at) => cell(tag, name + at)).join("")}</tr>`;
    const table = `<table data-table-caption="Buses by year" data-table-style="grid">${row("th", "head")}${["one", "two", "three", "four"].map((name) => row("td", name)).join("")}</table>`;
    const hand = await at(table, { words: "onea" });
    expect(hand).toMatchObject({ byHand: true, captioned: true });
    expect(words(hand!.whole)).toBe(
      "heada headb headc onea oneb onec twoa twob twoc threea threeb threec",
    );
    expect(hand!.whole).not.toContain("data-table-style");
    expect(words(hand!.brief)).toBe("Buses by year heada headb headc");
    const plain = await at(table.replace(/ data-table-\w+="[^"]*"/g, ""), {
      words: "onea",
    });
    expect(plain).toMatchObject({ byHand: false, captioned: false, brief: "" });
  });

  test("diagrams and charts are told apart and counted together", async () => {
    const drawn = (source: string) =>
      `<div data-type="mermaid-diagram" data-mermaid-source="${source}"></div>`;
    const piece = `<p>x</p>${drawn("flowchart LR; a--&gt;b")}${drawn("pie\n a : 1")}`;
    expect(await at(piece, { node: "mermaidDiagram" })).toMatchObject({
      kind: "diagram",
      count: 2,
      source: "flowchart LR; a-->b",
    });
    expect(await at(piece, { node: "mermaidDiagram", nth: 1 })).toMatchObject({
      kind: "chart",
      count: 2,
    });
  });

  test("a picture without a caption shows where one would stand", async () => {
    const picture = (caption: string) =>
      `<figure data-type="image"><img src="data:image/png;base64,iVBORw0KGgo=" alt="The depot at night">${caption}</figure>`;
    const bare = await at(picture(""), { node: "image" });
    expect(bare).toMatchObject({ kind: "picture", captioned: false });
    expect(words(bare!.brief)).toBe("The depot at night");
    expect(bare!.brief).not.toContain("<img");
    const named = await at(picture("<figcaption>At two</figcaption>"), {
      node: "image",
    });
    expect(named!.captioned).toBe(true);
    expect(words(named!.brief)).toBe("At two");
  });

  test("a sample keeps its marks, loses its notes and shows it was cut", async () => {
    const hand = await at(
      `<p>One <em>two three</em>, four<sup data-type="endnote" data-endnote-text="n"></sup> ${long}</p>`,
      { words: "four" },
    );
    expect(hand!.brief).toContain("<em>two three</em>");
    expect(hand!.brief).not.toContain("<sup");
    expect(words(hand!.brief)).toEndWith("four…");
  });

  test("an equation is nobody's choice", async () => {
    const math =
      '<p>x</p><div data-math-display="block" data-latex="a^2"></div>';
    expect(await at(math, { node: "blockMath" })).toBeNull();
  });
});
