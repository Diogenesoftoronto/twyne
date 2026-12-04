import { describe, expect, test } from "bun:test";
import english from "../../i18n/landing/messages/en.json";
import {
  LANDING_PERSONAS,
  LANDING_SAMPLE_IDS,
  critiqueLine,
  overallScore,
  proofSegments,
} from "./landing-critique";

const NOTES = english.try.note as Record<string, string>;
const SAMPLES = english.try as unknown as Record<string, string>;

describe("critiqueLine", () => {
  test("waits for a few words before anyone marks anything", () => {
    const result = critiqueLine("Bees");
    expect(result.notes.map((n) => n.key)).toEqual([
      "devilWaiting",
      "angelWaiting",
      "scholarWaiting",
      "editorWaiting",
      "readerWaiting",
    ]);
    expect(result.notes.every((n) => n.mark === null)).toBe(true);
  });

  test("every editor speaks once, in arrival order", () => {
    const result = critiqueLine(
      "Everyone says the office is dead, but I just think we stopped commuting.",
    );
    expect(result.notes.map((n) => n.persona.id)).toEqual(
      LANDING_PERSONAS.map((p) => p.id),
    );
    expect(result.notes.map((n) => n.order)).toEqual([0, 1, 2, 3, 4]);
  });

  test("catches the absolute, the filler and the figure", () => {
    const text =
      "Everyone thinks remote work killed the office, but in 2019 I just spent 312 hours on a train.";
    const [devil, angel, scholar, editor] = critiqueLine(text).notes;
    expect(devil.key).toBe("devilAbsolute");
    expect(devil.params.quote).toBe("Everyone");
    expect(angel.params.quote).toBe("2019");
    // The Scholar takes a different figure from the one the Patron kept.
    expect(scholar.params.quote).toBe("312");
    expect(editor.key).toBe("editorStrike");
    expect(editor.mark?.kind).toBe("strike");
  });

  test("a figure does not take the punctuation after it", () => {
    const [, angel] = critiqueLine("In 2019, the library opened late.").notes;
    expect(angel.params.quote).toBe("2019");
  });

  test("names the long breath for the Reader", () => {
    const long = Array.from({ length: 32 }, (_, i) => `word${i}`).join(" ");
    const reader = critiqueLine(long).notes[4];
    expect(reader.key).toBe("readerLong");
    expect(reader.params.count).toBe(32);
  });

  test("scores stay on the rubric's scale", () => {
    for (const text of ["", "a b c", "x ".repeat(400), "Very very very."]) {
      const { scores } = critiqueLine(text);
      for (const value of Object.values(scores)) {
        expect(value).toBeGreaterThanOrEqual(1);
        expect(value).toBeLessThanOrEqual(10);
      }
      expect(overallScore(scores)).toBeLessThanOrEqual(100);
    }
  });

  test("every note it can give has copy, and every sample marks the page", () => {
    const keys = new Set<string>();
    const lines = [
      "Bees",
      "A guide to rooftop bees.",
      "The hive was moved by the council.",
      "Everyone really knows research shows 40% of hives fail.",
      Array.from({ length: 32 }, () => "word").join(" "),
      ...LANDING_SAMPLE_IDS.map((id) => SAMPLES[id]),
    ];
    for (const line of lines)
      for (const note of critiqueLine(line).notes) keys.add(note.key);
    for (const key of keys) expect(NOTES[key]).toBeString();
    for (const id of LANDING_SAMPLE_IDS) {
      const { notes } = critiqueLine(SAMPLES[id]);
      expect(notes.filter((n) => n.mark).length).toBeGreaterThanOrEqual(3);
    }
  });
});

describe("proofSegments", () => {
  test("rebuilds the text exactly", () => {
    const text =
      "Everyone says remote work killed the office, but we really just stopped needing the commute in 2019.";
    const segments = proofSegments(text, critiqueLine(text).notes);
    expect(segments.map((s) => s.text).join("")).toBe(text);
  });

  test("a broad sentence mark gives way to word marks inside it", () => {
    // No absolute, so the Sceptic falls back on the whole first sentence;
    // the Patron's figure and the Copy Chief's strike still show through.
    const text = "We really moved 40 hives to the roof last spring.";
    const { notes } = critiqueLine(text);
    expect(notes[0].mark?.broad).toBe(true);
    const segments = proofSegments(text, notes);
    const owners = new Set(segments.map((s) => s.order));
    expect(owners.has(0)).toBe(true);
    expect(owners.has(1)).toBe(true);
    expect(owners.has(3)).toBe(true);
    const strike = segments.find((s) => s.order === 3);
    expect(strike?.text).toBe("really");
    expect(strike?.kind).toBe("strike");
  });

  test("plain text is one unmarked run", () => {
    expect(proofSegments("hello", [])).toEqual([
      { text: "hello", order: -1, kind: null },
    ]);
    expect(proofSegments("", [])).toEqual([]);
  });
});
