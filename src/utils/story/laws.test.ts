import { describe, expect, test } from "bun:test";
import {
  insideHours,
  readHours,
  sayHours,
  sayMeasure,
  sayOnlookers,
  sayTimes,
} from "./laws";
import { DAY, readCount } from "./time";

describe("the hours of a law", () => {
  test("are read from words, past midnight too", () => {
    expect(readHours("from one in the morning until nine at night")).toEqual([
      60, 1260,
    ]);
    expect(readHours("between nine at night and one in the morning")).toEqual([
      1260, 1500,
    ]);
    expect(readHours("from dusk until dawn")).toEqual([1080, 1740]);
    expect(readHours("9 pm to 1 am")).toEqual([1260, 1500]);
    expect(readHours("after dark")).toEqual([1020, 1740]);
  });

  test("run to the end of the day when only one end is named", () => {
    expect(readHours("until noon")).toEqual([0, 720]);
    expect(readHours("from nine at night")).toEqual([1260, DAY]);
    expect(readHours("until midnight")).toEqual([0, DAY]);
  });

  test("are not made up", () => {
    expect(readHours("")).toBeUndefined();
    expect(readHours("when the bell rings")).toBeUndefined();
    // A moment is not a stretch.
    expect(readHours("at nine at night")).toBeUndefined();
    expect(readHours("from Monday to Friday")).toBeUndefined();
  });

  test("say the same after a round trip", () => {
    for (const words of [
      "from 1 am to 9 pm",
      "from 9 pm to 1 am",
      "from noon to midnight",
      "from midnight to 9 pm",
    ])
      expect(sayHours(readHours(words))).toBe(words);
  });

  test("hold a time that crosses midnight", () => {
    const night: [number, number] = [1260, 1500];
    expect(insideHours(1300, 1320, night)).toBe("yes");
    expect(insideHours(DAY + 30, DAY + 40, night)).toBe("yes");
    expect(insideHours(600, 700, night)).toBe("no");
    expect(insideHours(1200, 1300, night)).toBe("not known");
  });
});

test("counts are read from words and said back", () => {
  expect(
    ["once", "twice", "at most three times", "4", "any number"].map(readCount),
  ).toEqual([1, 2, 3, 4, undefined]);
  expect([1, 2, 5].map(sayTimes)).toEqual([
    "at most once",
    "at most twice",
    "at most 5 times",
  ]);
  expect([1, 2].map(sayOnlookers)).toEqual([
    "with at least one person looking on",
    "with at least 2 people looking on",
  ]);
  for (const n of [1, 2, 5]) {
    expect(readCount(sayTimes(n))).toBe(n);
    expect(readCount(sayOnlookers(n))).toBe(n);
  }
  expect(sayMeasure("times", "none")).toBe("");
});
