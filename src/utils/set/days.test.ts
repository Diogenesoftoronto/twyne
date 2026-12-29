import { describe, expect, test } from "bun:test";
import { dayIn, dayOnPage } from "./days";

const day = (text: string, latitude?: number) => {
  const found = dayIn(text, latitude);
  return found && `${found.day}/${found.month}`;
};

describe("the day a page gives", () => {
  test("a month, and how far into it", () => {
    expect(day("It was ten past four, late in October.")).toBe("25/10");
    expect(day("They came in early March.")).toBe("5/3");
    expect(day("the last week of June")).toBe("25/6");
    expect(day("That February nobody slept.")).toBe("15/2");
    expect(day("November had come.")).toBe("15/11");
  });
  test("a date", () => {
    expect(day("on the third of October")).toBe("3/10");
    expect(day("October 3rd, the letter said")).toBe("3/10");
    expect(day("the twenty-first of June")).toBe("21/6");
    expect(day("17 May, still raining")).toBe("17/5");
  });
  test("seasons and feasts", () => {
    expect(day("It was a winter without snow.")).toBe("15/1");
    expect(day("late in the summer")).toBe("25/8");
    expect(day("On Christmas Eve he came back.")).toBe("24/12");
    expect(day("in winter", -34)).toBe("15/7");
  });
  test("words that only look like one", () => {
    expect(day("May I sit down?")).toBeNull();
    expect(day("March on, he said.")).toBeNull();
    expect(day("The spring in the chair had gone.")).toBeNull();
    expect(day("The fall would have killed him.")).toBeNull();
    expect(day("She may come at four.")).toBeNull();
  });
  test("the first sentence that gives one", () => {
    expect(dayOnPage(["Rain.", "It was June.", "Then July."])).toEqual({
      month: 6,
      day: 15,
    });
  });
});
