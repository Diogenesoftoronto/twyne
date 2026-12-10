import { describe, expect, test } from "bun:test";
import {
  diffParagraphs,
  diffToHtml,
  diffWords,
  htmlParagraphs,
  summarizeDiff,
  type DiffPart,
} from "./text-diff";

const side = (parts: DiffPart[], op: "delete" | "insert") =>
  parts
    .filter((part) => part.op === "equal" || part.op === op)
    .map((part) => part.text)
    .join("");

/** Every diff must rebuild both manuscripts exactly. */
function expectFaithful(before: string[], after: string[]) {
  const parts = diffParagraphs(before, after);
  expect(side(parts, "delete")).toBe(before.join("\n"));
  expect(side(parts, "insert")).toBe(after.join("\n"));
  return parts;
}

describe("manuscript diff", () => {
  test("an edited sentence diffs word by word", () => {
    const parts = diffWords(
      "The keeper counted the ships that winter.",
      "The keeper counted the ships twice that winter.",
    );
    expect(parts).toEqual([
      { op: "equal", text: "The keeper counted the ships " },
      { op: "insert", text: "twice " },
      { op: "equal", text: "that winter." },
    ]);
  });

  test("a rewritten phrase reads as one change, not confetti", () => {
    const parts = diffWords(
      "She walked slowly, alone, to the pier.",
      "He ran quickly to the harbour.",
    );
    const changes = parts.filter((part) => part.op !== "equal");
    expect(changes.length).toBeLessThanOrEqual(4);
  });

  test("rebuilds both sides for added, removed and edited paragraphs", () => {
    const cases: Array<[string[], string[]]> = [
      [["a", "b", "c"], ["a", "b", "c"]],
      [["a", "b", "c"], ["a", "c"]],
      [["a", "c"], ["a", "b", "c"]],
      [["a", "b"], ["x", "a", "b"]],
      [["x", "a", "b"], ["a", "b"]],
      [["a", "b"], ["a", "b", "z"]],
      [["a", "b", "z"], ["a", "b"]],
      [["one two", "three"], ["one too", "three", "four"]],
      [["gone"], ["new"]],
      [[], ["only new"]],
      [["only old"], []],
      [["p1", "p2", "p3"], ["q1", "p2 edited", "q3", "q4"]],
    ];
    for (const [before, after] of cases) expectFaithful(before, after);
  });

  test("a whole new paragraph is one insertion with its break", () => {
    const parts = expectFaithful(["Start.", "End."], ["Start.", "Middle.", "End."]);
    expect(parts.filter((part) => part.op === "insert")).toEqual([
      { op: "insert", text: "\nMiddle." },
    ]);
    expect(summarizeDiff(parts)).toEqual({
      changes: 1,
      wordsAdded: 1,
      wordsRemoved: 0,
    });
  });

  test("a book-length rewrite stays fast and faithful", () => {
    const before = Array.from({ length: 3000 }, (_, i) => `Paragraph ${i} of the old book.`);
    const after = Array.from({ length: 3000 }, (_, i) => `Entirely new line ${i * 7}.`);
    const started = performance.now();
    expectFaithful(before, after);
    expect(performance.now() - started).toBeLessThan(3000);
  });

  test("reads paragraphs out of manuscript HTML", () => {
    expect(
      htmlParagraphs(
        "<h2>Title &amp; more</h2><p>One <em>two</em></p><p></p><p>Three&nbsp;four</p>",
      ),
    ).toEqual(["Title & more", "One two", "Three four"]);
  });

  test("renders escaped HTML with numbered changes", () => {
    const html = diffToHtml(diffParagraphs(["a <b> c"], ["a <b> d", "new"]));
    expect(html).toBe(
      '<p>a &lt;b&gt; <del data-change="0">c</del><ins data-change="0">d</ins></p><p><ins data-change="0">new</ins></p>',
    );
  });
});
