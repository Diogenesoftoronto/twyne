import { describe, expect, test } from "bun:test";
import { contrastRatio } from "../palette";
import {
  boundPages,
  coverInks,
  coverSheet,
  ean13,
  ownSpine,
  pictureDensity,
  readIsbn,
  sheetSize,
  spineWidth,
  takesSpineWords,
} from "./cover";
import { settled, withChanges } from "./model";
import { groupsFor } from "./options";
import { findTemplate, TEMPLATES } from "./templates";

const digest = settled(
  withChanges(findTemplate("novel")!.design, {
    "page.trim": "digest",
    "page.width": 396,
    "page.height": 612,
  }),
);

describe("the spine", () => {
  test("grows with the bound pages and the paper", () => {
    expect(boundPages(135)).toBe(136);
    expect(spineWidth(135, "white") / 72).toBeCloseTo(136 * 0.002252, 6);
    expect(spineWidth(300, "cream") / 72).toBeCloseTo(0.75, 6);
    expect(spineWidth(300, undefined)).toBe(spineWidth(300, "cream"));
  });

  test("is what the writer's own printer says, whatever the pages", () => {
    expect(ownSpine("mm:12.5")).toBe(12.5);
    expect(spineWidth(10, "mm:25.4")).toBeCloseTo(72, 6);
    expect(ownSpine("mm:0")).toBeNull();
    expect(ownSpine("cream")).toBeNull();
  });

  test("takes words only when a printer lets it", () => {
    expect(takesSpineWords(79, "cream")).toBe(true); // bound as 80
    expect(takesSpineWords(78, "cream")).toBe(false);
    expect(takesSpineWords(10, "mm:14")).toBe(true);
    expect(takesSpineWords(10, "mm:3")).toBe(false);
  });
});

describe("the sheet", () => {
  test("wraps front, spine and back with an eighth of an inch to cut off", () => {
    const sheet = coverSheet(digest, 200, "cream", "wrap");
    expect(sheetSize(sheet)).toEqual({
      width: 2 * 396 + 36 + 18,
      height: 612 + 18,
    });
    const marked = sheetSize(coverSheet(digest, 200, "cream", "wrap", true));
    expect(marked.width).toBeGreaterThan(sheetSize(sheet).width);
  });

  test("shows shops a front of 1 to 1.6, and is never marked there", () => {
    const { width, height } = sheetSize(
      coverSheet(digest, 200, "cream", "shop", true),
    );
    expect(height / width).toBeCloseTo(1.6, 6);
    expect(sheetSize(coverSheet(digest, 200, "cream", "front"))).toEqual({
      width: 396,
      height: 612,
    });
  });
});

describe("ISBN", () => {
  test("is read with or without its dashes", () => {
    expect(readIsbn("978-1-4028-9462-6")).toEqual({
      digits: "9781402894626",
      text: "978-1-4028-9462-6",
    });
    expect(readIsbn("ISBN 9781402894626")).toMatchObject({
      digits: "9781402894626",
    });
    expect(readIsbn("  ")).toBeNull();
  });

  test("of ten digits becomes thirteen", () => {
    expect(readIsbn("0-306-40615-2")).toEqual({
      digits: "9780306406157",
      text: "978-0-306-40615-7",
    });
    expect(readIsbn("080442957X")).toMatchObject({ digits: "9780804429573" });
  });

  test("says what is wrong with it", () => {
    const fault = (typed: string) => {
      const read = readIsbn(typed);
      return read && "fault" in read ? read.fault : null;
    };
    expect(fault("978-1-4028-9462-7")).toContain("last digit");
    expect(fault("0-306-40615-3")).toContain("last digit");
    expect(fault("97814028")).toContain("has 8");
    expect(fault("5901234123457")).toContain("978 or 979");
    expect(fault("978-1-4028-9462-a")).toContain("only digits");
  });
});

/** Runs of space and bar for each digit, as the standard's own table has them. */
const WIDTHS = [
  "3211",
  "2221",
  "2122",
  "1411",
  "1132",
  "1231",
  "1114",
  "1312",
  "1213",
  "3112",
];
const FIRST = [
  "OOOOOO",
  "OOEOEE",
  "OOEEOE",
  "OOEEEO",
  "OEOOEE",
  "OEEOOE",
  "OEEEOO",
  "OEOEOE",
  "OEOEEO",
  "OEEOEO",
];
/** Reads bars the way a scanner does. Shares nothing with what drew them. */
function scan(bars: string): string {
  const runs = [...bars.matchAll(/0+|1+/g)].map(([run]) => run.length);
  expect(runs.length).toBe(59);
  let parity = "";
  let digits = "";
  for (let at = 0; at < 6; at++) {
    const run = runs.slice(3 + at * 4, 7 + at * 4);
    const odd = WIDTHS.indexOf(run.join(""));
    parity += odd >= 0 ? "O" : "E";
    digits += odd >= 0 ? odd : WIDTHS.indexOf(run.reverse().join(""));
  }
  for (let at = 0; at < 6; at++)
    digits += WIDTHS.indexOf(runs.slice(32 + at * 4, 36 + at * 4).join(""));
  return FIRST.indexOf(parity) + digits;
}

test("the bars read back as the number, for every first digit", () => {
  for (const digits of [
    "9781402894626",
    "9780306406157",
    "9791234567896",
    "5901234123457",
    "0123456789012",
    "4006381333931",
  ]) {
    expect(ean13(digits)).toHaveLength(95);
    expect(scan(ean13(digits))).toBe(digits);
  }
});

test("a picture's density follows the side that has fewer pixels", () => {
  expect(pictureDensity({ width: 1500, height: 3000 }, 360, 540)).toBe(300);
  expect(pictureDensity({ width: 1500, height: 1500 }, 360, 540)).toBe(200);
});

test("words can be read on every cover that is offered", () => {
  for (const { design } of TEMPLATES) {
    const base = settled(design);
    const inks = groupsFor("cover", base).find(
      ({ id }) => id === "cover-inks",
    )!;
    for (const { label, changes } of [
      { label: "as it comes", changes: {} },
      ...inks.options,
    ]) {
      const { ground, ink, accent, on } = coverInks(withChanges(base, changes));
      const said = `${design.cover.system}, ${label}`;
      expect([said, contrastRatio(ink, ground) >= 4.5]).toEqual([said, true]);
      expect([said, contrastRatio(on, accent) >= 4.5]).toEqual([said, true]);
      // The band and the great letter have to stand off their ground.
      expect([said, contrastRatio(accent, ground) >= 1.6]).toEqual([
        said,
        true,
      ]);
    }
  }
});
