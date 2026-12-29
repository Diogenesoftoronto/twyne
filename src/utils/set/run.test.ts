import { describe, expect, test } from "bun:test";
import { manuscript } from "./fixture";
import { pageScenes } from "./page";
import { lineAt, paragraphs, stays } from "./run";

const [scene] = pageScenes(
  manuscript("Mara waited. She did not sit.", "“You might have written.”"),
);

describe("running a scene", () => {
  test("a line stays as long as it takes to read, and never flashes by", () => {
    expect(stays("No.")).toBe(1100);
    // 85 letters at 17 a second, and a breath.
    expect(stays("x".repeat(85))).toBeCloseTo(5350);
  });

  test("a voice is handed whole paragraphs, and knows their lines", () => {
    const all = paragraphs(scene.lines);
    expect(all.map(({ text }) => text)).toEqual([
      "Mara waited. She did not sit.",
      "“You might have written.”",
    ]);
    expect(all[0].lines).toEqual([
      { n: 0, from: 0 },
      { n: 1, from: 13 },
    ]);
  });

  test("the page is where the voice is", () => {
    const [first, second] = paragraphs(scene.lines);
    expect(lineAt(first, 0)).toBe(0);
    expect(lineAt(first, 0.4)).toBe(0);
    expect(lineAt(first, 0.5)).toBe(1);
    expect(lineAt(first, 1)).toBe(1);
    expect(lineAt(second, 0.5)).toBe(2);
  });

  test("a paragraph too long for the voice is cut between two sentences", () => {
    const long = pageScenes(
      manuscript(
        Array.from({ length: 80 }, () => `A ${"wave ".repeat(12)}broke.`).join(
          " ",
        ),
      ),
    )[0];
    const all = paragraphs(long.lines);
    expect(all.length).toBeGreaterThan(1);
    for (const { text } of all) {
      expect(text.length).toBeLessThanOrEqual(2900);
      expect(text).toEndWith("broke.");
    }
  });
});
