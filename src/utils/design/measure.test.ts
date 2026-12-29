import { expect, test } from "bun:test";
import {
  charactersPerLine,
  colophon,
  measureVerdict,
  printersNumber,
  sheetName,
} from "./measure";
import { settled, withChanges, type Changes } from "./model";
import { TEMPLATES, findTemplate } from "./templates";

const design = (template: string, changes: Changes = {}) =>
  settled(withChanges(findTemplate(template)!.design, changes));
const said = (template: string, changes: Changes = {}) =>
  colophon(design(template, changes))
    .map(({ text }) => text)
    .join("");

test("sizes are written the way a printer writes them", () => {
  expect([11.25, 0.5, 12, 10.8, 13.333].map(printersNumber)).toEqual([
    "11¼",
    "½",
    "12",
    "10.8",
    "13.33",
  ]);
});

test("every drawn template has lines that are comfortable to read", () => {
  for (const { id, design: own } of TEMPLATES) {
    // These print a folio as Twyne did before there were designs.
    if (id.startsWith("standard")) continue;
    const whole = settled(own);
    const verdict = measureVerdict(
      charactersPerLine(whole),
      whole.page.columns,
    );
    expect([id, verdict]).toEqual([id, "good"]);
  }
});

test("columns take shorter lines than a page", () => {
  expect(measureVerdict(40, 1)).toBe("short");
  expect(measureVerdict(40, 2)).toBe("good");
  expect(measureVerdict(85, 1)).toBe("long");
});

test("a sheet is called what a printer calls it", () => {
  expect(sheetName(design("novel"))).toMatch(/ × .* in$|mm$/);
  expect(sheetName(design("report", { "page.trim": "a4" }))).toBe("A4");
  expect(
    sheetName(design("report", { "page.trim": "a4", "page.turned": true })),
  ).toBe("A4 turned");
});

test("the colophon reads as sentences, and every decision leads somewhere", () => {
  for (const { id } of TEMPLATES) {
    const words = said(id);
    expect(words).toMatch(/^Set in .+\. The page is .+ to the line\. .+\.$/);
    expect(words).not.toMatch(/undefined|NaN| {2}|\ba [aeiou]/i);
  }
  const phrases = colophon(design("novel"));
  expect(phrases.filter(({ part }) => part).map(({ part }) => part)).toEqual(
    expect.arrayContaining([
      "type",
      "page",
      "paragraph",
      "opening",
      "furniture",
      "colour",
    ]),
  );
});
