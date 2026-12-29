import { describe, expect, test } from "bun:test";
import {
  barAt,
  barOf,
  barsOf,
  sayEase,
  sayMinutes,
  sayPlace,
  sentenceOf,
} from "./strip";

/** Sentences of so many words, five to a passage, each ten characters long. */
const piece = (lengths: number[], manner = 0) =>
  Int32Array.from(
    lengths.flatMap((words, n) => {
      const block = Math.floor(n / 5);
      const from = (n % 5) * 11;
      return [block, from, from + 10, words, 4, manner, 0, 0, 1, n % 2];
    }),
  );

describe("galley strip", () => {
  test("a short piece has a bar for every sentence", () => {
    const bars = barsOf(piece([3, 12, 7, 30, 5, 9]), 400, "length");
    expect(bars.map((bar) => bar.value)).toEqual([3, 12, 7, 30, 5, 9]);
    expect(bars.map((bar) => bar.speech)).toEqual([
      false,
      true,
      false,
      true,
      false,
      true,
    ]);
    // More room before the new paragraph than between two sentences.
    const steps = bars.slice(1).map((bar, n) => bar.x - bars[n].x);
    expect(steps[4]).toBeGreaterThan(steps[3]);
  });

  test("bars never run past the strip", () => {
    for (const count of [1, 40, 90, 130, 140, 900, 5000]) {
      const bars = barsOf(piece(Array(count).fill(10)), 400, "length");
      const last = bars[bars.length - 1];
      expect(last.x + last.w).toBeLessThanOrEqual(400.001);
      expect(bars[0].first).toBe(0);
      expect(last.last).toBe(count - 1);
    }
  });

  test("a long piece shares bars, and every sentence is in one", () => {
    const all = piece(Array.from({ length: 1000 }, (_, n) => (n % 7) + 4));
    const bars = barsOf(all, 300, "length");
    expect(bars).toHaveLength(100);
    for (const n of [0, 9, 10, 555, 999]) {
      const bar = barOf(bars, n)!;
      expect(bar.first).toBeLessThanOrEqual(n);
      expect(bar.last).toBeGreaterThanOrEqual(n);
    }
    expect(bars[0].peak).toBe(10);
  });

  test("places on the strip and in the text lead to each other", () => {
    const all = piece(Array(12).fill(10));
    const bars = barsOf(all, 400, "length");
    expect(barAt(bars, bars[3].x + 1)?.first).toBe(3);
    expect(barAt(bars, 399)).toBeNull();
    expect(sentenceOf(all, 1, 24)).toBe(7);
    expect(sentenceOf(all, 1, 21)).toBe(7);
    expect(sentenceOf(all, 9, 0)).toBeNull();
  });

  test("a sound is steadied by its neighbours", () => {
    const all = piece(Array(9).fill(10), 110);
    all[4 * 10 + 5] = -400;
    const bars = barsOf(all, 400, "manner");
    expect(bars[0].value).toBeCloseTo(0.5, 1);
    expect(bars[4].value).toBeGreaterThan(-1);
    expect(sayPlace("manner", 0.5)).toBe("formal");
    expect(sayPlace("warmth", -0.2)).toBe("a little cool");
    expect(sayPlace("sight", 0.02)).toBe("between thought and seen");
  });

  test("figures are said in words", () => {
    expect(sayMinutes(120)).toBe("under a minute");
    expect(sayMinutes(2380)).toBe("10 min");
    expect(sayMinutes(48833)).toBe("3½ h");
    expect(sayEase({ words: 40, sentences: 3, beats: 60 })).toBeNull();
    expect(sayEase({ words: 48833, sentences: 2257, beats: 68270 })?.say).toBe(
      "easy to read",
    );
  });
});
