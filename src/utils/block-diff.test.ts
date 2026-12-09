import { describe, expect, test } from "bun:test";
import { diffBlocks, insertedRanges } from "./block-diff";

const input = (before: string[], after: string[]) => ({
  before,
  after,
  beforeText: before,
  afterText: after,
});

describe("diffBlocks", () => {
  test("identical documents have no hunks", () => {
    expect(diffBlocks(input(["a", "b"], ["a", "b"]))).toEqual([]);
  });

  test("classifies added, modified and removed runs", () => {
    const hunks = diffBlocks(
      input(
        ["one", "two", "three", "four", "five"],
        ["one", "two changed", "three", "new", "four"],
      ),
    );
    expect(
      hunks.map((h) => [
        h.kind,
        h.afterStart,
        h.afterEnd,
        h.beforeStart,
        h.beforeEnd,
      ]),
    ).toEqual([
      ["modified", 1, 2, 1, 2],
      ["added", 3, 4, 3, 3],
      ["removed", 5, 5, 4, 5],
    ]);
  });

  test("modified hunks carry the new word ranges", () => {
    const [hunk] = diffBlocks(
      input(["the quiet harbour"], ["the loud harbour"]),
    );
    expect(hunk!.kind).toBe("modified");
    const [[a, b]] = hunk!.inserted as [[number, number]];
    expect("the loud harbour".slice(a, b)).toBe("loud");
  });

  test("a book-length document with one edit stays cheap", () => {
    const before = Array.from({ length: 5000 }, (_, i) => `paragraph ${i}`);
    const after = [...before];
    after[2500] = "paragraph 2500, revised";
    const started = performance.now();
    const hunks = diffBlocks(input(before, after));
    expect(performance.now() - started).toBeLessThan(200);
    expect(hunks).toHaveLength(1);
    expect(hunks[0]!.afterStart).toBe(2500);
  });

  test("a complete rewrite degrades to one replacement instead of stalling", () => {
    const before = Array.from({ length: 3000 }, (_, i) => `old ${i}`);
    const after = Array.from({ length: 3000 }, (_, i) => `new ${i}`);
    const hunks = diffBlocks(input(before, after));
    expect(hunks).toHaveLength(1);
    expect(hunks[0]).toMatchObject({
      kind: "modified",
      afterStart: 0,
      afterEnd: 3000,
    });
  });
});

test("insertedRanges ignores whitespace-only insertions", () => {
  expect(insertedRanges("a b", "a  b")).toEqual([]);
});
