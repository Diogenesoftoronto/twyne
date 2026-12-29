import { describe, expect, test } from "bun:test";
import { lowCauseway } from "./fixtures/low-causeway";
import { buildStory, type Bounds } from "./model";
import { bookScale, clockScale, snapMinute } from "./scale";
import { chapterFromHtml } from "./text";
import { DAY } from "./time";

const example = lowCauseway();
const story = buildStory({
  file: example.file,
  names: example.names,
  chapters: example.chapters.map((c) =>
    chapterFromHtml(c.folio, c.title, c.html),
  ),
});
const times = story.order.map((id) => story.times.get(id)!);
const at = (day: number, hour: number, minute = 0): Bounds => {
  const m = (day - 1) * DAY + hour * 60 + minute;
  return { lo: m, hi: m };
};

describe("the clock", () => {
  const scale = clockScale(times, { width: 1000, day1: "1924-11-04" });

  test("empty hours fold away and quiet ones are set closer", () => {
    expect(scale.bands.map((b) => [b.kind, b.short, b.goesOn])).toEqual([
      ["dates", "about 1914 to Mon 3 Nov", false],
      ["hours", "Tue 4 Nov", false],
      ["hours", "Wed 5 Nov", false],
    ]);
    const evening = scale.bands[1];
    const hour = (from: number) => scale.x(from * 60 + 60) - scale.x(from * 60);
    // Nothing begins or ends between two and four in the morning.
    expect(hour(21)).toBeGreaterThan(hour(26) * 1.8);
    expect(evening.ticks.every((t, i, all) => !i || t.x > all[i - 1].x)).toBe(
      true,
    );
    expect(scale.width).toBeLessThanOrEqual(1000.01);
  });

  test("no two labels are set over each other, and the ends are said first", () => {
    for (const width of [380, 700, 1000, 1600]) {
      const said = clockScale(times, { width, day1: "1924-11-04" })
        .bands.flatMap((b) => b.ticks)
        .filter((t) => t.label);
      expect(said.length).toBeGreaterThan(2);
      said.slice(1).forEach((t, i) => {
        const room = ((t.label!.length + said[i].label!.length) / 2) * 5.4;
        expect(t.x - said[i].x).toBeGreaterThan(room);
      });
    }
    expect(scale.bands[0].ticks.map((t) => t.label)).toContain("about 1914");
  });

  test("story order is left to right, and a point leads back to its minute", () => {
    const xs = story.order.map((id) => scale.mark(story.times.get(id)!)!.x);
    expect(xs).toEqual([...xs].sort((a, b) => a - b));
    for (const minute of [1290, 1320, 1365, 1440 + 420])
      expect(scale.at(scale.x(minute))).toBeCloseTo(minute, 5);
  });

  test("vague words are drawn as wide as they are", () => {
    const supper = scale.mark(story.times.get("threat")!)!;
    expect(supper.vague).toBe(true);
    expect(supper.x1 - supper.x0).toBeGreaterThan(20);
    expect(scale.mark(story.times.get("murder")!)!.vague).toBe(false);
    expect(scale.mark({ lo: -Infinity, hi: Infinity })).toBeNull();
  });

  test("a year of days still fits, and one can be opened", () => {
    const days = Array.from({ length: 200 }, (_, i) =>
      at(i * 2 + 1, 9 + (i % 10)),
    );
    const shut = clockScale(days, { width: 900 });
    expect(shut.width).toBeLessThanOrEqual(900.01);
    expect(shut.bands.length).toBeLessThan(40);
    const ten = days.slice(0, 20);
    const narrow = clockScale(ten, { width: 700 });
    const id = narrow.bands[7].id;
    const open = clockScale(ten, { width: 700, open: id });
    const wide = (s: typeof open) => {
      const band = s.bands.find((b) => b.id === id)!;
      return band.x1 - band.x0;
    };
    expect(wide(open)).toBeGreaterThan(wide(narrow) * 2);
    expect(open.width).toBeLessThanOrEqual(700.01);
  });

  test("a life told in years keeps its order without a clock", () => {
    const years = [1899, 1916, 1923, 1945].map((y) => {
      const lo = (y - 1924) * 365 * DAY;
      return { lo, hi: lo + 365 * DAY - 1 };
    });
    const life = clockScale(years, { width: 600, day1: "1924-01-01" });
    expect(life.bands).toHaveLength(1);
    expect(life.bands[0].ticks).toHaveLength(4);
    const xs = years.map((y) => life.mark(y)!.x);
    expect(xs).toEqual([...xs].sort((a, b) => a - b));
  });

  test("an empty wall has an empty clock", () => {
    expect(clockScale([], { width: 500 })).toMatchObject({
      width: 0,
      bands: [],
    });
  });

  test("a drag lands on a step", () => {
    const evening = scale.bands[1];
    expect(snapMinute(1322.4, evening) % 5).toBe(0);
    expect(Math.abs(snapMinute(-3.2 * DAY, scale.bands[0]) % DAY)).toBe(0);
  });
});

describe("the book", () => {
  test("scenes are as wide as they are long, and lead back to their words", () => {
    const book = bookScale(story, { width: 900 });
    expect(book.parts.map((p) => p.title)).toEqual(
      example.chapters.map((c) => c.title),
    );
    expect(book.width).toBeCloseTo(900, 5);
    for (const words of [0, 300, 900, 1700])
      expect(Math.abs(book.at(book.x(words)) - words)).toBeLessThanOrEqual(1);
    expect(book.sceneAt(book.x(story.scenes[4].start + 5))).toBe(4);
    expect(Number.isNaN(book.x(Number.NaN))).toBe(true);
  });

  test("a chapter opens up and the rest make room", () => {
    const shut = bookScale(story, { width: 900 });
    const open = bookScale(story, { width: 900, open: 2 });
    const wide = (b: typeof open) => b.parts[2].x1 - b.parts[2].x0;
    expect(wide(open)).toBeGreaterThan(wide(shut) * 2);
    expect(open.width).toBeCloseTo(900, 5);
  });
});
