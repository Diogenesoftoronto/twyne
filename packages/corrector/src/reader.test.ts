import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Engine, keptKeys, unitsOf } from "./engine";
import { packSize } from "./pack";
import { Reader } from "./reader";
import {
  sentenceAt,
  SENTENCE_SIZE,
  type House,
  type Passage,
} from "./protocol";

const dist = join(import.meta.dir, "../dist");
const pack = new Uint8Array(readFileSync(join(dist, "english.pack")));
const wasm = readFileSync(join(dist, "corrector.wasm"));
const module = WebAssembly.compile(wasm);

let opened = 0;
const open = async () => {
  opened++;
  return Engine.open(await module, pack);
};
const british: House = { dialect: "gb", kept: [] };
const paragraph = (text: string): Passage => ({ sort: "paragraph", text });

describe("the word pack", () => {
  test("says in its head how long it is", () => {
    expect(packSize(pack.subarray(0, 4096))).toBe(pack.length);
    expect(packSize(pack.subarray(0, 20))).toBe(0);
    expect(() => packSize(new Uint8Array(64))).toThrow();
  });
});

describe("offsets", () => {
  test("go from bytes to UTF-16 units", () => {
    const text = "a é — 😀 b";
    const bytes = new TextEncoder().encode(text);
    const units = unitsOf(text, bytes)!;
    for (const letter of ["a", "é", "—", "😀", "b"]) {
      const at = Buffer.from(bytes).indexOf(letter);
      expect(units[at]).toBe(text.indexOf(letter));
    }
    expect(units[bytes.length]).toBe(text.length);
    expect(unitsOf("plain", new TextEncoder().encode("plain"))).toBeNull();
  });

  test("of a finding fall on its words, whatever stands before them", async () => {
    const reader = new Reader(open);
    const text = "“Déjà vu — 😀,” she said. It was definately there.";
    const reading = await reader.read("desk", british, [paragraph(text)]);
    const [finding] = reading!.findings;
    expect(text.slice(finding.from, finding.to)).toBe("definately");
    expect(finding.fixes[0]).toBe("definitely");
    const last = reading!.sentences.length / SENTENCE_SIZE - 1;
    const sentence = sentenceAt(reading!.sentences, last);
    expect(text.slice(sentence.from, sentence.to)).toBe(
      "It was definately there.",
    );
  });
});

describe("kept words", () => {
  test("become the keys the engine looks up", () => {
    expect(
      keptKeys(["Ailsa Grey-Mott", "O’Brien,", " ", "Zoë", "ailsa"]),
    ).toEqual(["ailsa", "grey", "mott", "o'brien", "zoë"]);
  });

  test("are not marked", async () => {
    const reader = new Reader(open);
    const text = "The vellichor of the old shop was strong.";
    const codes = async (kept: string[]) =>
      (await reader.read("desk", { dialect: "gb", kept: keptKeys(kept) }, [
        paragraph(text),
      ]))!.findings.map((f) => text.slice(f.from, f.to));
    expect(await codes([])).toContain("vellichor");
    expect(await codes(["Vellichor"])).not.toContain("vellichor");
  });
});

describe("a reading", () => {
  const piece = [
    paragraph("The harbour was quiet, and the boats had recieved their paint."),
    paragraph("She waited. The harbor lights came on."),
    paragraph("Nobody spoke."),
  ];

  test("joins what each paragraph says with what the whole piece does", async () => {
    const reader = new Reader(open);
    const reading = (await reader.read("desk", british, piece))!;
    expect(reading.findings.map((f) => [f.block, f.code, f.fixes[0]])).toEqual([
      [0, "spelling", "received"],
      [1, "other-spelling", "harbour"],
    ]);
    expect(reading.figures.sentences).toBe(4);
    expect(reading.sentences.length / SENTENCE_SIZE).toBe(4);
    expect(sentenceAt(reading.sentences, 3).block).toBe(2);
    expect(reading.skipped).toBe(0);
  });

  test("reads only the paragraph that changed", async () => {
    let read = 0;
    const reader = new Reader(async () => {
      const engine = await open();
      const original = engine.read.bind(engine);
      engine.read = (house, passage) => (read++, original(house, passage));
      return engine;
    });
    await reader.read("desk", british, piece);
    expect(read).toBe(3);
    const edited = piece.with(2, paragraph("Nobody spoke at all."));
    await reader.read("desk", british, edited);
    expect(read).toBe(4);
    // Undo, and another desk in between, find the old paragraphs still there.
    await reader.read("bench", british, [paragraph("One line.")]);
    await reader.read("desk", british, piece);
    expect(read).toBe(5);
    await reader.read("desk", { dialect: "us", kept: [] }, piece);
    expect(read).toBe(8);
  });

  test("stops when nobody waits for it", async () => {
    const reader = new Reader(open);
    const long = Array.from({ length: 400 }, (_, n) =>
      paragraph(`This is paragraph ${n} of a piece that nobody waits for.`),
    );
    expect(await reader.read("desk", british, long, () => false)).toBeNull();
  });

  test("skips a paragraph that stops the engine, and opens a new one", async () => {
    const before = opened;
    const reader = new Reader(async () => {
      const engine = await open();
      const original = engine.read.bind(engine);
      engine.read = (house, passage) => {
        if (passage.text.includes("trap"))
          throw new WebAssembly.RuntimeError("unreachable");
        return original(house, passage);
      };
      return engine;
    });
    const reading = (await reader.read("desk", british, [
      paragraph("A trap."),
      paragraph("It was definately there."),
    ]))!;
    expect(reading.skipped).toBe(1);
    expect(reading.findings.map((f) => f.block)).toEqual([1]);
    expect(opened - before).toBe(2);
  });
});

describe("the type case", () => {
  test("opens at a word and says where the sorts would go", async () => {
    const reader = new Reader(open);
    const text = "She had an angry voice.";
    const found = (await reader.words(
      british,
      paragraph(text),
      text.indexOf("angry") + 2,
      16,
    ))!;
    expect(found.word).toBe("angry");
    expect(found.choices.length).toBeGreaterThan(4);
    const furious = found.choices.find((c) => c.word === "furious")!;
    expect(
      text.slice(0, furious.from) + furious.fix + text.slice(found.to),
    ).toBe("She had a furious voice.");
    expect(
      await reader.words(british, paragraph(text), text.length, 16),
    ).toBeNull();
  });
});
