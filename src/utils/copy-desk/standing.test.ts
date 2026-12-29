import { describe, expect, test } from "bun:test";
import {
  charterRule,
  fromOldDictionary,
  placeKey,
  readKeptWords,
  readStanding,
  silencedBy,
} from "./standing";

describe("a place that stands", () => {
  const key = (text: string, words: string, code = "echo") => {
    const from = text.indexOf(words);
    return placeKey(code, text, from, from + words.length);
  };

  test("is known by its words and their neighbours", () => {
    const first = "She sat by the harbour and watched the harbour lights.";
    const later = "In the end he stood by the harbour and watched.";
    expect(key(first, "harbour")).toBe(key(later, "harbour"));
    expect(key(first, "harbour")).not.toBe(key(first, "harbour lights"));
    expect(key(first, "harbour")).not.toBe(key(first, "harbour", "vague"));
  });

  test("changes when its neighbours do", () => {
    expect(key("by the harbour and", "harbour")).not.toBe(
      key("to a harbour and", "harbour"),
    );
  });
});

describe("what storage gives back", () => {
  test("is not trusted", () => {
    expect(
      readStanding({ version: 1, places: ["a", 4, "a"], groups: null }),
    ).toEqual({ version: 1, places: ["a"], groups: [] });
    expect(readStanding("junk").places).toEqual([]);
    expect(readKeptWords({ words: ["a"] })).toBeNull();
  });

  test("the old dictionary comes along", () => {
    const old = JSON.stringify([
      { problem: "Ailsa", kind: "Spelling", message: "Did you mean…" },
      { problem: "very unique", kind: "Redundancy", message: "…" },
      { problem: 4 },
    ]);
    expect(fromOldDictionary(old)).toEqual({
      version: 1,
      words: ["Ailsa"],
      phrases: ["very unique"],
    });
    expect(fromOldDictionary("{broken").words).toEqual([]);
    expect(fromOldDictionary(null).words).toEqual([]);
  });
});

describe("a kind of note left standing", () => {
  test("is a rule in the piece's Charter, and only there", () => {
    const rule = {
      ...charterRule("f1", "passive", "Passive"),
      order: 0,
      updatedAt: 1,
    };
    expect(rule.text).toContain("passive voice");
    expect([...silencedBy({ charter: [rule] }, "f1")]).toEqual(["passive"]);
    expect([...silencedBy({ charter: [rule] }, "f10")]).toEqual([]);
    expect([...silencedBy({ charter: [rule] }, "f")]).toEqual([]);
  });
});
