import { describe, expect, test } from "bun:test";
import {
  DEFAULT_GARDEN_SETTINGS,
  normalizeGardenSettings,
  readGardenSettings,
  saveGardenSettings,
} from "./garden-print-settings";

describe("garden print settings", () => {
  test("falls back to independent defaults for incomplete or invalid presets", () => {
    for (const value of [
      undefined,
      [],
      "wrong",
      { depth: Infinity, loop: 1 },
    ]) {
      const result = normalizeGardenSettings(value);
      expect(result).toEqual(DEFAULT_GARDEN_SETTINGS);
      expect(result.order).not.toBe(DEFAULT_GARDEN_SETTINGS.order);
    }
  });

  test("clamps each control while preserving zeros, fractional values and switches", () => {
    const result = normalizeGardenSettings({
      cycleSeconds: 100,
      transition: 0,
      registration: 0.25,
      scatter: -1,
      halftone: 1.2,
      hover: false,
      loop: false,
      radius: 0,
      randomness: -0.2,
      velocity: 3,
      ripple: -2,
      strength: 1.5,
      depth: 2.5,
      flecks: -1,
      settleMs: 10,
      unrelated: 7,
    });
    expect(result).toEqual({
      ...DEFAULT_GARDEN_SETTINGS,
      cycleSeconds: 60,
      transition: 0,
      registration: 0.25,
      scatter: 0,
      halftone: 1,
      hover: false,
      loop: false,
      radius: 0.4,
      randomness: 0,
      velocity: 2,
      ripple: 0,
      strength: 1.5,
      depth: 2,
      flecks: 0,
      settleMs: 50,
    });
  });

  test("keeps the requested order and appends missing effects once", () => {
    const settings = normalizeGardenSettings({
      order: ["halftone", null, "halftone", "unknown", "scatter"],
    });
    expect(settings.order).toEqual(["halftone", "scatter", "registration"]);
  });

  test("round trips a preset and recovers from damaged or unavailable storage", () => {
    const previousWindow = Object.getOwnPropertyDescriptor(
      globalThis,
      "window",
    );
    const stored = new Map<string, string>();
    const localStorage = {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => stored.set(key, value),
    };
    const setWindow = (value: unknown) =>
      Object.defineProperty(globalThis, "window", {
        configurable: true,
        value,
      });
    try {
      setWindow({ localStorage });
      expect(readGardenSettings()).toEqual(DEFAULT_GARDEN_SETTINGS);
      const settings = normalizeGardenSettings({
        transition: 0.75,
        order: ["scatter", "halftone", "registration"],
        hover: false,
      });
      expect(saveGardenSettings(settings)).toBe(true);
      expect(readGardenSettings()).toEqual(settings);
      stored.set("twyne.garden-print.v1", "{");
      expect(readGardenSettings()).toEqual(DEFAULT_GARDEN_SETTINGS);
      setWindow({
        get localStorage() {
          throw new Error("Storage blocked");
        },
      });
      expect(saveGardenSettings(settings)).toBe(false);
      expect(readGardenSettings()).toEqual(DEFAULT_GARDEN_SETTINGS);
      setWindow(undefined);
      expect(saveGardenSettings(settings)).toBe(false);
      expect(readGardenSettings()).toEqual(DEFAULT_GARDEN_SETTINGS);
    } finally {
      if (previousWindow)
        Object.defineProperty(globalThis, "window", previousWindow);
      else Reflect.deleteProperty(globalThis, "window");
    }
  });
});
