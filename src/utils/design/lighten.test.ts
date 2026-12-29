import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { readCharacterMap, readFontFile } from "./font-file";
import { lightenFont, packFont } from "./lighten";

const load = async (name: string) =>
  new Uint8Array(
    await readFile(new URL(`../../assets/typst/${name}`, import.meta.url)),
  );
const letters = (words: string) =>
  new Set([...words].map((letter) => letter.codePointAt(0)!));

const table = (font: Uint8Array, name: string) => {
  const view = new DataView(font.buffer, font.byteOffset, font.byteLength);
  for (let at = 12; at < 12 + view.getUint16(4) * 16; at += 16)
    if (String.fromCharCode(...font.subarray(at, at + 4)) === name) {
      const start = view.getUint32(at + 8);
      return font.subarray(start, start + view.getUint32(at + 12));
    }
  throw new Error(`No ${name}`);
};
/** The outline of a letter in a TrueType font, as the font has it. */
function outline(font: Uint8Array, letter: string): Uint8Array {
  const view = (bytes: Uint8Array) =>
    new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const glyph = readCharacterMap(
    view(table(font, "cmap")),
    0,
  )(letter.codePointAt(0)!);
  const long = view(table(font, "head")).getInt16(50) === 1;
  const loca = view(table(font, "loca"));
  const at = (index: number) =>
    long ? loca.getUint32(index * 4) : loca.getUint16(index * 2) * 2;
  return table(font, "glyf").subarray(at(glyph), at(glyph + 1));
}
const wholeSum = (font: Uint8Array) => {
  const view = new DataView(font.buffer, font.byteOffset, font.byteLength);
  let sum = 0;
  for (let at = 0; at + 4 <= font.length; at += 4)
    sum = (sum + view.getUint32(at)) >>> 0;
  return sum;
};

for (const [name, share] of [
  ["courierprime-CourierPrime-Regular.ttf", 0.45],
  // Half of this one is kerning, which is what makes it worth taking along.
  ["ebgaramond-EBGaramond-Regular.otf", 0.7],
] as const)
  test(`${name}: light enough to travel, and the same typeface`, async () => {
    const whole = await load(name);
    const light = lightenFont(whole, letters("The slow bell."));
    // Every letter keeps its number and its room, so only outlines go.
    expect(JSON.stringify(readFontFile(light))).toBe(
      JSON.stringify(readFontFile(whole)),
    );
    expect(packFont(light).length).toBeLessThan(packFont(whole).length * share);
    // A reader checks this before anything else.
    expect(wholeSum(light)).toBe(0xb1b0afba);
  });

test("the letters of the document keep their outlines, the others lose them", async () => {
  const whole = await load("courierprime-CourierPrime-Regular.ttf");
  const light = lightenFont(whole, letters("bell"));
  expect(outline(light, "b")).toEqual(outline(whole, "b"));
  expect(outline(whole, "q").length).toBeGreaterThan(0);
  expect(outline(light, "q").length).toBe(0);
});

test("small capitals and ligatures stay with the letters they stand for", async () => {
  const whole = await load("ebgaramond-EBGaramond-Regular.otf");
  const size = (words: string) =>
    packFont(lightenFont(whole, letters(words))).length;
  // One more letter brings all its forms along, not one outline.
  expect(size("f")).toBeGreaterThan(size("") + 200);
  expect(size("fi")).toBeGreaterThan(size("f"));
});
