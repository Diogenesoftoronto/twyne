import { describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { BASE_FILES, FACES, findFace } from "./faces";
import { readFontFile } from "./font-file";

const load = (name: string) =>
  readFile(new URL(`../../assets/typst/${name}`, import.meta.url));

describe("the type case", () => {
  test("every face is bundled, may be embedded, and is measured from its own file", async () => {
    for (const face of FACES) {
      const plain = face.files.find((file) => !file.italic)!;
      for (const file of face.files) {
        const facts = readFontFile(await load(file.file));
        expect(facts.family, file.file).toBe(face.family);
        expect(facts.typstFamily, file.file).toBe(
          face.typst?.family ?? face.family,
        );
        expect(facts.stretch, file.file).toBe(face.typst?.stretch ?? 100);
        expect(facts.weight, file.file).toBe(file.weight);
        expect(facts.italic, file.file).toBe(file.italic);
        expect(facts.embedding, file.file).toBe("allowed");
      }
      const facts = readFontFile(await load(plain.file));
      expect(facts.capHeight, face.id).toBeCloseTo(face.cap, 2);
      expect(facts.averageWidth, face.id).toBeCloseTo(face.width, 2);
      expect(facts.smallCaps, face.id).toBe(face.smallCaps);
    }
  });

  test("a face nobody has falls back to one that covers most of Europe", async () => {
    expect(findFace("own:gone").id).toBe("libertinus");
    const base = await Promise.all(
      BASE_FILES.map(async (name) => readFontFile(await load(name))),
    );
    for (const letter of "éßŁőΩжђ—“”…†‡§¶✦❦⁂→∑")
      expect(
        base.some((font) => font.covers(letter.codePointAt(0)!)),
        letter,
      ).toBe(true);
  });

  test("web fonts and other files are refused with a reason", () => {
    const woff = new Uint8Array(64);
    woff.set(new TextEncoder().encode("wOF2"));
    expect(() => readFontFile(woff)).toThrow("web font");
    expect(() => readFontFile(new Uint8Array(64))).toThrow("not a .ttf");
  });
});
