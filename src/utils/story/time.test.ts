import { describe, expect, test } from "bun:test";
import {
  calendarFor,
  calendarOf,
  DAY,
  findWhen,
  layCalendars,
  moved,
  readFirstDay,
  readWhenText,
  recount,
  sayDay,
  sayFirstDay,
  sayReading,
  startOfDay,
  type WhenContext,
} from "./time";

const at = (day: number, hour: number, minute = 0) =>
  (day - 1) * DAY + hour * 60 + minute;
const read = (text: string, context: WhenContext = {}) => {
  const { from, to, span } = readWhenText(text, context);
  return span ? [from, to, "all"] : [from, to];
};

describe("reading a time", () => {
  test("clock faces in words and figures", () => {
    expect(read("at ten that night")).toEqual([at(1, 22), at(1, 22)]);
    expect(read("half past nine in the morning")).toEqual([
      at(1, 9, 30),
      at(1, 9, 30),
    ]);
    expect(read("quarter to eleven, evening")).toEqual([
      at(1, 22, 45),
      at(1, 22, 45),
    ]);
    expect(read("twenty past four in the afternoon")).toEqual([
      at(1, 16, 20),
      at(1, 16, 20),
    ]);
    expect(read("ten that night")).toEqual([at(1, 22), at(1, 22)]);
    expect(read("four in the afternoon")).toEqual([at(1, 16), at(1, 16)]);
    expect(read("one evening")).toEqual([at(1, 17, 30), at(1, 22)]);
    expect(read("9.40 pm")).toEqual([at(1, 21, 40), at(1, 21, 40)]);
    expect(read("22:15")).toEqual([at(1, 22, 15), at(1, 22, 15)]);
    expect(read("midnight")).toEqual([at(2, 0), at(2, 0)]);
  });

  test("vague words give a stretch as wide as the words", () => {
    expect(read("about ten that night")).toEqual([
      at(1, 21, 45),
      at(1, 22, 15),
    ]);
    expect(read("before supper")).toEqual([at(1, 0), at(1, 18)]);
    expect(read("just before supper")).toEqual([at(1, 17, 15), at(1, 18)]);
    expect(read("the next morning")).toEqual([at(2, 6), at(2, 12)]);
    expect(read("years ago")).toEqual([undefined, at(-364, 23, 59)]);
    const [from, to] = read("ten years ago") as [number, number];
    expect(from).toBeLessThan(-10 * 365 * DAY);
    expect(to).toBeGreaterThan(-10 * 365 * DAY);
  });

  test("a stay is told from a moment", () => {
    expect(read("from nine to eleven that night")).toEqual([
      at(1, 21),
      at(1, 23),
      "all",
    ]);
    expect(read("between nine and eleven pm")).toEqual([at(1, 21), at(1, 23)]);
    expect(read("all evening")).toEqual([at(1, 17, 30), at(1, 22), "all"]);
    expect(read("till ten, evening")).toEqual([
      at(1, 21, 30),
      at(1, 22),
      "all",
    ]);
    expect(read("from ten at night to one")).toEqual([
      at(1, 22),
      at(2, 1),
      "all",
    ]);
  });

  test("one in the morning is one at night", () => {
    const hours = (text: string, near?: number) => {
      const read = readWhenText(text, { day: 2, near });
      return [read.from! / 60 - 24, read.to! / 60 - 24];
    };
    expect(hours("one in the morning")).toEqual([1, 1]);
    expect(hours("half past twelve in the morning")).toEqual([0.5, 0.5]);
    expect(hours("four that night")).toEqual([28, 28]);
    expect(hours("eight in the evening")).toEqual([20, 20]);
    // Said late on a night, it is the morning that follows.
    expect(hours("one in the morning", (24 + 23) * 60)).toEqual([25, 25]);
    expect(hours("at 2 am", (24 + 23) * 60)).toEqual([26, 26]);
    expect(hours("eleven in the morning", (24 + 14) * 60)).toEqual([11, 11]);
  });

  test("each end of a span has its own part of the day", () => {
    const hours = (text: string) => {
      const read = readWhenText(text, { day: 2 });
      return [read.from! / 60 - 24, read.to! / 60 - 24, !!read.span];
    };
    expect(hours("from one in the morning until nine at night")).toEqual([
      1,
      21,
      true,
    ]);
    expect(hours("between nine at night and one in the morning")).toEqual([
      21,
      25,
      false,
    ]);
    expect(hours("from dusk until dawn")).toEqual([18, 29, true]);
    expect(hours("from nine until dawn")).toEqual([21, 29, true]);
    expect(hours("from supper until eleven")).toEqual([18, 23, true]);
    expect(hours("from ten in the morning till noon")).toEqual([10, 12, true]);
    expect(hours("from nine in the morning until five")).toEqual([9, 17, true]);
    expect(hours("01:00 to 21:00")).toEqual([1, 21, true]);
    expect(hours("9:00 to 21:00")).toEqual([9, 21, true]);
    expect(hours("until dawn")).toEqual([4.5, 5, true]);
    expect(hours("after dark")).toEqual([17, 29, false]);
  });

  test("each end of a span may name its own day", () => {
    const said = (text: string) => {
      const read = readWhenText(text, { day: 2 });
      return sayReading(read, read.day1);
    };
    expect(said("from Monday to Friday")).toBe("Monday to Friday");
    expect(said("from Friday to Monday")).toBe("Friday to Monday");
    expect(said("from 11 pm on Tuesday until 2 am")).toBe(
      "Tuesday, 11 pm to 2 am",
    );
    expect(readWhenText("between him and the door").from).toBeUndefined();
  });

  test("an unsaid morning or evening is assumed out loud", () => {
    expect(readWhenText("at nine")).toMatchObject({
      from: at(1, 21),
      assumed: true,
    });
    // After eight in the evening, nine is an hour on.
    expect(readWhenText("at nine", { near: at(1, 8) }).from).toBe(at(1, 9));
    expect(readWhenText("nine pm").assumed).toBeUndefined();
  });

  test("days lean on the scene they are written in", () => {
    expect(read("the night before", { day: 3 })).toEqual([at(2, 21), at(3, 5)]);
    expect(read("two days later", { day: 3 })).toEqual([
      at(5, 0),
      at(5, 23, 59),
    ]);
    expect(read("the third evening")).toEqual([at(3, 17, 30), at(3, 22)]);
    expect(read("an hour later", { near: at(2, 20) })).toEqual([
      at(2, 20, 45),
      at(2, 21, 15),
    ]);
  });

  test("a weekday gives the story a week without inventing a date", () => {
    const first = readWhenText("Tuesday evening");
    expect(first.from).toBe(at(1, 17, 30));
    expect(calendarOf(first.day1)).toBe("weekday");
    const context = { day1: first.day1, day: 1 };
    expect(readWhenText("Thursday", context).from).toBe(at(3, 0));
    expect(readWhenText("last Sunday", context).from).toBe(at(-1, 0));
    expect(sayDay(3, first.day1)).toBe("Thursday");
  });

  test("dates share one calendar", () => {
    const first = readWhenText("4 June 1924, ten pm");
    expect(first.day1).toBe("1924-06-04");
    expect(first.from).toBe(at(1, 22));
    const later = readWhenText("6 June", { day1: first.day1 });
    expect(later.from).toBe(at(3, 0));
    expect(sayDay(3, first.day1)).toBe("Fri 6 June");
    const war = readWhenText("the winter of 1916", { day1: first.day1 });
    expect(sayDay(Math.floor(war.from! / DAY) + 1, first.day1)).toBe(
      "1 December 1916",
    );
    const long = readWhenText("1914", { day1: first.day1 });
    expect(long.to! - long.from!).toBe(365 * DAY - 1);
  });

  test("a date in figures is a date, and not a span", () => {
    const day = readWhenText("1924-11-04");
    expect([day.day1, day.from]).toEqual(["1924-11-04", 0]);
    expect(read("3-4 pm")).toEqual([at(1, 15), at(1, 16), "all"]);
  });

  test("a calendar grows from a weekday to a date to a year, and keeps its days", () => {
    const tuesday = readWhenText("Tuesday").day1;
    // The sixth of November 1924 was a Thursday, so it is day 3.
    const thursday = readWhenText("6 November 1924", { day1: tuesday });
    expect([thursday.day1, thursday.from]).toEqual([
      "1924-11-04",
      startOfDay(3),
    ]);
    expect(calendarFor(tuesday, thursday.day1)).toBe("1924-11-04");
    // Without a year the date still falls on the day it was called.
    const dated = readWhenText("4 November", { day1: tuesday });
    expect(calendarOf(dated.day1)).toBe("month");
    expect(sayDay(1, dated.day1)).toBe("Tue 4 November");
    expect(read("on Friday", { day1: dated.day1 })[0]).toBe(startOfDay(4));
    // And a year said later fixes day 1, not the day it is said on.
    const year = readWhenText("6 November 1924", { day1: dated.day1 });
    expect([year.day1, year.from]).toEqual(["1924-11-04", startOfDay(3)]);
    // A calendar never says less than it did.
    expect(calendarFor("1924-11-04", tuesday)).toBe("1924-11-04");
    expect(calendarFor(dated.day1, tuesday)).toBe(dated.day1);
  });

  test("a calendar with no year says none, on either side of New Year", () => {
    const named = (words: string, day: number) => {
      const { day1 } = readWhenText(words, { day });
      return [calendarOf(day1), sayDay(1, day1), sayDay(day, day1)];
    };
    expect(named("1 January", 2)).toEqual([
      "month",
      "31 December",
      "1 January",
    ]);
    expect(named("Monday 1 January", 2)).toEqual([
      "month",
      "Sun 31 December",
      "Mon 1 January",
    ]);
    expect(named("1 January", 320)[2]).toBe("1 January");
    expect(named("Monday", 30)).toEqual([
      "weekday",
      "Sunday",
      "Monday, day 30",
    ]);
    for (const day of ["Sunday", "Monday", "Wednesday", "Saturday"])
      expect(sayDay(1, readWhenText(day).day1)).toBe(day);
    const [eve, first] = ["31 December", "1 January"].map(
      (d) => readWhenText(d).day1,
    );
    expect(layCalendars(eve, first)).toEqual({ shift: 1, day1: eve });
    expect(layCalendars(first, eve)).toEqual({ shift: -1, day1: first });
    expect(sayDay(1, layCalendars(undefined, eve).day1)).toBe("31 December");
  });

  test("moved, or told its weekday, a calendar keeps every day's date", () => {
    expect(sayDay(1827, readWhenText("1 January", { day: 1827 }).day1)).toBe(
      "1 January",
    );
    // Two months after New Year's Eve, before and after somebody says it was a Monday.
    const eve = readWhenText("1 January", { day: 2 }).day1!;
    const monday = readWhenText("Monday", { day: 2, day1: eve }).day1!;
    expect(sayDay(2, monday)).toBe("Mon 1 January");
    for (const day of [2, 60, 61, 62, 365, 366, 367, 1461, 1462])
      expect([day, sayDay(day, monday).replace(/^\w+ /, "")]).toEqual([
        day,
        sayDay(day, eve),
      ]);
    // Near days are said with their weekday, far ones with their year: the date is what must stay.
    const said = (day: number, day1: string) =>
      /\d+ [A-Z][a-z]+/.exec(sayDay(day, day1))?.[0] ??
      sayDay(day, day1).slice(0, 3);
    for (const first of [
      eve,
      monday,
      readWhenText("Monday").day1!,
      "1924-11-04",
    ])
      for (const by of [
        1, 59, 60, 366, 1461, 1826, 4000, -1, -61, -400, -1827, -5000,
      ])
        for (const day of [1, 61, 700, 5001].filter((day) => day > by))
          expect([first, by, said(day - by, moved(first, by))]).toEqual([
            first,
            by,
            said(day, first),
          ]);
  });

  test("the first day is said with all that is known of it, and read from one day only", () => {
    for (const day of [
      "Tuesday 4 November 1924",
      "Tuesday 4 November",
      "4 November",
      "Tuesday",
    ])
      expect(sayFirstDay(readFirstDay(day)!)).toBe(day);
    expect(sayFirstDay(readFirstDay("4 November 1924")!)).toBe(
      "Tuesday 4 November 1924",
    );
    for (const words of [
      "November 1924",
      "1924",
      "from Monday to Friday",
      "ten that night",
      "soon",
      "",
    ])
      expect([words, readFirstDay(words)]).toEqual([words, undefined]);
  });

  test("a time said by its date is found again from another first day", () => {
    const told = (text: string, context: WhenContext) => {
      const { from, to } = readWhenText(text, context);
      return { text, from, to };
    };
    const [old, now] = ["1924-11-03", "1924-11-10"];
    const met = told("10 November, at six in the evening", { day1: old });
    expect(met.from).toBe(at(8, 18));
    expect(recount(met, now).from).toBe(at(1, 18));
    expect(recount(recount(met, now), old)).toEqual(met);
    // Read as nine in the morning once, it stays that; and midnight is an hour like any other.
    const early = { text: "10 November at nine", from: at(8, 9), to: at(8, 9) };
    expect(recount(early, now)).toEqual({
      ...early,
      from: at(1, 9),
      to: at(1, 9),
    });
    const whole = { text: "3 November", from: at(1, 0), to: at(1, 23, 59) };
    expect(recount(whole, "1924-11-01")).toEqual({
      ...whole,
      from: at(3, 0),
      to: at(3, 23, 59),
    });
    expect(recount({ text: "before 10 November", to: at(8, 0) }, now)).toEqual({
      text: "before 10 November",
      to: at(1, 0),
    });
    // "Monday" stays as many days into the story as it was, a week later or not.
    const monday = { text: "Monday", from: at(8, 0), to: at(8, 23, 59) };
    expect(recount(monday, now)).toBe(monday);
    // The nearest Monday, and the small hours of the night it was.
    expect(
      recount(told("Monday at one in the morning", { day1: old }), "1924-11-04")
        .from,
    ).toBe(at(0, 1));
    for (const text of ["ten that night", "day 2, at noon", "before supper"]) {
      const when = told(text, { day1: old });
      expect(recount(when, now)).toBe(when);
    }
    expect(recount(met, undefined)).toBe(met);
  });

  test("the second of January follows New Year's Eve", () => {
    expect(read("2 January", { day1: "1924-12-30" })[0]).toBe(startOfDay(4));
    expect(read("1 May", { day1: "1924-11-04" })[0]).toBeLessThan(0);
  });

  test("two calendars are laid together by whatever both can say", () => {
    const tuesday = readWhenText("Tuesday").day1;
    const november = readWhenText("6 November").day1;
    expect(layCalendars("1924-11-04", "1924-11-06")).toEqual({
      shift: 2,
      day1: "1924-11-04",
    });
    expect(layCalendars("1924-11-04", november)).toEqual({
      shift: 2,
      day1: "1924-11-04",
    });
    expect(layCalendars(tuesday, "1924-11-06")).toEqual({
      shift: 2,
      day1: "1924-11-04",
    });
    expect(layCalendars(undefined, "1924-11-06")).toEqual({
      shift: 0,
      day1: "1924-11-06",
    });
    // The year that is known decides, whichever of the two knows it: 1900 had no 29 February.
    const february = readWhenText("28 February").day1;
    expect(layCalendars(february, "1900-03-01")).toEqual({
      shift: 1,
      day1: "1900-02-28",
    });
    expect(layCalendars("1900-03-01", february)).toEqual({
      shift: -1,
      day1: "1900-03-01",
    });
    expect(layCalendars(february, february)).toEqual({
      shift: 0,
      day1: february,
    });
    expect(
      layCalendars("1924-01-02", readWhenText("30 December").day1).shift,
    ).toBe(-3);
    // A weekday added to a date moves no day, not even the 29th of February.
    const sunday = readWhenText("Sunday").day1;
    for (const { day1 } of [
      layCalendars(february, sunday),
      layCalendars(sunday, february),
    ]) {
      expect(sayDay(1, day1)).toBe("Sun 28 February");
      expect(sayDay(2, day1)).toBe("Mon 29 February");
    }
    // One has the weekday and the other the date: together they have both.
    for (const { shift, day1 } of [
      layCalendars(tuesday, november),
      layCalendars(november, tuesday),
    ]) {
      expect(shift).toBe(0);
      expect(sayDay(1, day1)).toBe("Tue 6 November");
      expect(read("on Friday", { day1 })[0]).toBe(startOfDay(4));
    }
  });

  test("somebody's word is of the past", () => {
    // Said on Wednesday at nine in the morning.
    const said = { near: at(2, 9), day: 2, past: true };
    expect(read("nine till past eleven", said)).toEqual([
      at(1, 21),
      at(1, 23),
      "all",
    ]);
    expect(read("at ten that night", said)).toEqual([at(1, 22), at(1, 22)]);
    expect(read("at seven this morning", said)).toEqual([at(2, 7), at(2, 7)]);
    // Said at noon, "nine to eleven" could be this morning; asked about ten last night, it is not.
    const noon = { ...said, near: at(2, 12) };
    expect(read("from nine to eleven", noon)).toEqual([
      at(2, 9),
      at(2, 11),
      "all",
    ]);
    expect(read("from nine to eleven", { ...noon, deed: at(1, 22) })).toEqual([
      at(1, 21),
      at(1, 23),
      "all",
    ]);
    // "This morning" is the morning it is said on, whatever is asked about.
    const later = { near: at(3, 18), day: 3, past: true, deed: at(1, 22) };
    expect(read("at seven this morning", later)).toEqual([at(3, 7), at(3, 7)]);
    expect(read("from nine to eleven this evening", later)).toEqual([
      at(3, 21),
      at(3, 23),
      "all",
    ]);
    expect(read("at seven that morning", later)).toEqual([at(2, 7), at(2, 7)]);
    // A day that is named is that day.
    expect(
      read("on Thursday at nine at night", { ...said, day1: "1924-11-04" }),
    ).toEqual([at(3, 21), at(3, 21)]);
  });

  test("what cannot be read is kept as words", () => {
    expect(readWhenText("when the geese left")).toEqual({
      text: "when the geese left",
    });
    expect(readWhenText("two people of fifty")).toEqual({
      text: "two people of fifty",
    });
  });
});

describe("saying it back", () => {
  test("a reading names the day and the hours", () => {
    const day1 = "1924-06-04";
    expect(sayReading({ from: at(1, 21, 45), to: at(1, 22, 15) }, day1)).toBe(
      "Wed 4 June, 9:45 pm to 10:15 pm",
    );
    expect(sayReading({ from: at(1, 21), to: at(2, 5) })).toBe(
      "Day 1, 9 pm to 5 am",
    );
    expect(sayReading({ from: at(2, 0), to: at(2, 0) })).toBe(
      "Day 1, midnight",
    );
    expect(sayReading({ to: at(-363, 23, 59) })).toBe(
      "a year before, or longer",
    );
    expect(sayReading({ to: at(1, 0) - 1 })).toBe("before Day 1");
    expect(sayReading({})).toBe("");
  });
});

test("times are found in prose", () => {
  const prose =
    "The next morning Ruth came down at half past eight. She had not slept since ten o’clock. Three weeks later, on Tuesday evening, the letter came.";
  expect(findWhen(prose).map((f) => f.text)).toEqual([
    "The next morning",
    "at half past eight",
    "since ten o’clock",
    "Three weeks later, on Tuesday evening",
  ]);
  for (const found of findWhen(prose))
    expect(prose.slice(found.from, found.to)).toBe(found.text);
  const said = (text: string) => findWhen(text).map((f) => f.text);
  expect(
    said("I was in the kitchen from nine to eleven, with the silver"),
  ).toEqual(["from nine to eleven"]);
  expect(said("By eleven Edmund had not come in for his drops.")).toEqual([
    "By eleven",
  ]);
  expect(said("Tom found him at seven on Wednesday morning.")).toEqual([
    "at seven on Wednesday morning",
  ]);
  expect(said("He made it on Tuesday, at four, with nobody there.")).toEqual([
    "on Tuesday, at four",
  ]);
  expect(said("“Nine till past eleven, at the dominoes.”")).toEqual([
    "Nine till past eleven",
  ]);
  expect(
    said("They went in one by one, at two shillings each, after ten minutes."),
  ).toEqual([]);
});
