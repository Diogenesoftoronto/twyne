import { describe, expect, test } from "bun:test";
import { Schema } from "@tiptap/pm/model";
import { diffParagraphs } from "../../../utils/text-diff";
import { buildChangeDecorations, flattenDoc } from "./change-review";

const schema = new Schema({
  nodes: {
    doc: { content: "block+" },
    paragraph: { group: "block", content: "inline*" },
    heading: { group: "block", content: "inline*" },
    text: { group: "inline" },
    hardBreak: { group: "inline", inline: true },
  },
  marks: { em: {} },
});

const doc = (...blocks: string[]) =>
  schema.node(
    "doc",
    null,
    blocks.map((text) =>
      schema.node("paragraph", null, text ? [schema.text(text)] : []),
    ),
  );

function marked(before: string[], after: string[]) {
  const next = doc(...after);
  const flat = flattenDoc(next);
  const decorations = buildChangeDecorations(
    next,
    flat,
    diffParagraphs(flattenDoc(doc(...before)).blocks, flat.blocks),
  );
  return {
    added: decorations
      .filter((d) => d.from !== d.to)
      .map((d) => next.textBetween(d.from, d.to)),
    removedAt: decorations
      .filter((d) => d.from === d.to)
      .map((d) => next.textBetween(0, d.from, "\n")),
  };
}

describe("change review in the editor", () => {
  test("flattens blocks and maps every character to its position", () => {
    const flat = flattenDoc(doc("ab", "c"));
    expect(flat.blocks).toEqual(["ab", "c"]);
    // "a"=1, "b"=2, break → end of block 1 (3), "c"=5
    expect(flat.positions).toEqual([1, 2, 3, 5]);
    expect(flat.end).toBe(6);
  });

  test("marks the inserted words exactly", () => {
    const result = marked(
      ["The keeper counted the ships that winter."],
      ["The keeper counted the ships twice that winter."],
    );
    expect(result.added).toEqual(["twice"]);
    expect(result.removedAt).toEqual([]);
  });

  test("leaves a removed-text ghost where the words were", () => {
    const result = marked(["one two three", "four"], ["one three", "four"]);
    expect(result.added).toEqual([]);
    expect(result.removedAt).toEqual(["one "]);
  });

  test("a new paragraph is marked as a whole", () => {
    const result = marked(["first", "last"], ["first", "a new middle", "last"]);
    expect(result.added).toEqual(["a new middle"]);
  });

  test("a removed last paragraph leaves its ghost at the end", () => {
    const result = marked(["keep", "drop this"], ["keep"]);
    expect(result.removedAt).toEqual(["keep"]);
  });
});
