import { expect, test } from "bun:test";
import { normalizeGardenSettings } from "./garden-print-settings";
import {
  advanceGardenPlayhead,
  gardenInkWeights,
} from "./garden-print-timeline";

test("a full crossfade preserves the live print's original mix and its loop seam", () => {
  const settings = normalizeGardenSettings({});
  for (const progress of [0, 0.17, 0.5, 1]) {
    const weights = gardenInkWeights(progress, settings);
    for (const [i, weight] of weights.entries()) {
      const wave = 1 + Math.cos((progress - i / 3) * 2 * Math.PI);
      expect(weight).toBeCloseTo(0.05 + (0.85 * wave ** 2) / 4.5);
    }
    expect(weights.reduce((sum, value) => sum + value, 0)).toBeCloseTo(1);
  }
});

test("hard cuts follow the chosen order and a single pass lands on its last effect", () => {
  const settings = normalizeGardenSettings({
    loop: false,
    transition: 0,
    order: ["scatter", "halftone", "registration"],
    scatter: 0.7,
    halftone: 0,
    registration: 0.3,
  });
  expect(gardenInkWeights(0, settings)).toEqual([0.7, 0, 0]);
  expect(gardenInkWeights(0.5, settings)).toEqual([0, 0, 0]);
  expect(gardenInkWeights(1, settings)).toEqual([0, 0, 0.3]);
});

test("rate changes preserve position and replay resets even a paused or completed pass", () => {
  const settings = normalizeGardenSettings({ cycleSeconds: 4 });
  const head = { replay: 0, progress: 0 };
  const controls = { settings, paused: false, replay: 0 };
  expect(advanceGardenPlayhead(head, controls, 5000)).toBe(0.25);
  settings.cycleSeconds = 10;
  expect(advanceGardenPlayhead(head, controls, 2500)).toBe(0.5);
  expect(advanceGardenPlayhead(head, { ...controls, paused: true }, 8000)).toBe(
    0.5,
  );
  settings.loop = false;
  expect(advanceGardenPlayhead(head, controls, 8000)).toBe(1);
  expect(advanceGardenPlayhead(head, controls, 4000)).toBe(1);
  expect(
    advanceGardenPlayhead(head, { ...controls, replay: 1, paused: true }, 40),
  ).toBe(0);
});
