/**
 * Story time: from the writer's words to something that can be put in order.
 *
 * "About ten, that night", "before supper", "years ago" are all good answers
 * to when. Each is read as a stretch of minutes counted from midnight at the
 * start of day 1, as wide as the words are vague, and the words themselves are
 * kept. What cannot be read is left open rather than guessed at.
 */
import type { StoryWhen } from "./types";

export const DAY = 1440;
export const dayOf = (minutes: number) => Math.floor(minutes / DAY) + 1;
export const startOfDay = (day: number) => (day - 1) * DAY;
export const minuteOfDay = (minutes: number) => ((minutes % DAY) + DAY) % DAY;

/* ── Calendar ──────────────────────────────────────────────────────────────
 * Day 1 may be a real date. A story that only ever says "Tuesday" gets a day 1
 * in a year of its own, so the weekday is right and no date is invented. One
 * that says "4 November" gets a year nobody named: the first few of them while
 * its weekday is unknown, and once it is, whichever of the rest has it right. */
const WEEKDAY_ONLY = 4;
const NO_YEAR = 8;
const LAST_NO_YEAR = NO_YEAR + 28;
export const WEEKDAYS =
  "sunday monday tuesday wednesday thursday friday saturday".split(" ");
export const MONTHS =
  "january february march april may june july august september october november december".split(
    " ",
  );
const cap = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

const utc = (year: number, month: number, date: number) => {
  const d = new Date(Date.UTC(2000, month, date));
  d.setUTCFullYear(year, month, date);
  return d.getTime();
};
const parseIso = (iso: string) => {
  const m = /^(-?\d+)-(\d\d)-(\d\d)$/.exec(iso);
  return m ? utc(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
};
const toIso = (time: number) => {
  const d = new Date(time);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${String(d.getUTCFullYear()).padStart(4, "0")}-${two(d.getUTCMonth() + 1)}-${two(d.getUTCDate())}`;
};
const DAY_MS = 86_400_000;

/** Days from one calendar date to another. */
const daysBetween = (from: string, to: string): number =>
  Math.round((parseIso(to)! - parseIso(from)!) / DAY_MS);

export type Calendar = "none" | "weekday" | "month" | "full";
const yearOf = (day1: string) => Number(day1.slice(0, day1.indexOf("-", 1)));
export function calendarOf(day1: string | undefined): Calendar {
  if (!day1) return "none";
  const year = yearOf(day1);
  return year === WEEKDAY_ONLY
    ? "weekday"
    : year > WEEKDAY_ONLY && year <= LAST_NO_YEAR
      ? "month"
      : "full";
}
const hasWeekday = (day1: string) =>
  yearOf(day1) === WEEKDAY_ONLY || yearOf(day1) > NO_YEAR;

/** How much a calendar says: a weekday, a date, a date and its weekday, a year. */
const says = (day1: string | undefined) =>
  ["none", "weekday", "month", "full"].indexOf(calendarOf(day1)) * 2 +
  (day1 && hasWeekday(day1) ? 1 : 0);

/** The calendar to go by from here on: the one there is, unless this says more. */
export const calendarFor = (was?: string, read?: string): string | undefined =>
  says(read) > says(was) ? read : was;

/* A year nobody named still has its place among the leap years: whatever takes
 * its stead stands as far from the next one, or filed days would change date. */
const yearLike = (year: number, first: number, years: number) =>
  first + ((((year - first) % years) + years) % years);

/** Such a year in which this date falls on this day of the week. */
function yearWith(
  month: number,
  date: number,
  weekday: number,
  like = NO_YEAR,
): number {
  for (
    let year = yearLike(like, NO_YEAR + 1, 4);
    year <= LAST_NO_YEAR;
    year += 4
  )
    if (new Date(utc(year, month, date)).getUTCDay() === weekday) return year;
  return like;
}

/** Day 1 so many days later, saying no more of itself than it did. */
export function moved(day1: string, days: number): string {
  const to = new Date(parseIso(day1)! + days * DAY_MS);
  const kind = calendarOf(day1);
  if (kind === "full") return toIso(to.getTime());
  if (kind === "weekday")
    return toIso(utc(WEEKDAY_ONLY, 0, 4 + to.getUTCDay()));
  // The weekdays come round every twenty-eight years, the leap years every four.
  const year = hasWeekday(day1)
    ? yearLike(to.getUTCFullYear(), NO_YEAR + 1, 28)
    : yearLike(to.getUTCFullYear(), WEEKDAY_ONLY + 1, 4);
  return toIso(utc(year, to.getUTCMonth(), to.getUTCDate()));
}

const dateOfDay = (day: number, day1: string) =>
  new Date(parseIso(day1)! + (day - 1) * DAY_MS);

/**
 * Two stories counted from two first days become one: how many days on the
 * second one starts, as near as their calendars can tell, and the calendar the
 * first goes by from here on.
 */
export function layCalendars(
  a?: string,
  b?: string,
): { shift: number; day1?: string } {
  if (!a || !b) return { shift: 0, day1: a ?? b };
  const [first, second] = [new Date(parseIso(a)!), new Date(parseIso(b)!)];
  let shift = 0;
  if (calendarOf(a) === "full" && calendarOf(b) === "full")
    shift = daysBetween(a, b);
  else if (calendarOf(a) !== "weekday" && calendarOf(b) !== "weekday") {
    // By the year that is known; without one, by the first one's.
    const [sure, loose] =
      calendarOf(b) === "full" ? [second, first] : [first, second];
    const apart = [-1, 0, 1]
      .map((over) =>
        Math.round(
          (utc(
            sure.getUTCFullYear() + over,
            loose.getUTCMonth(),
            loose.getUTCDate(),
          ) -
            sure.getTime()) /
            DAY_MS,
        ),
      )
      .reduce((x, y) => (Math.abs(y) < Math.abs(x) ? y : x));
    shift = sure === first ? apart : 0 - apart;
  } else if (hasWeekday(a) && hasWeekday(b))
    shift = (second.getUTCDay() - first.getUTCDay() + 7) % 7;
  else {
    // One knows the date of its first day, the other what day of the week it was.
    const [date, week] = hasWeekday(a) ? [second, first] : [first, second];
    const [month, on] = [date.getUTCMonth(), date.getUTCDate()];
    const year = yearWith(month, on, week.getUTCDay(), date.getUTCFullYear());
    return { shift, day1: toIso(utc(year, month, on)) };
  }
  return { shift, day1: calendarFor(a, moved(b, -shift)) };
}

/* ── Reading ───────────────────────────────────────────────────────────── */

export interface WhenContext {
  day1?: string;
  /** The day being written about, 1 when nothing says otherwise. */
  day?: number;
  /** The last time read, for "an hour later" and for am or pm. */
  near?: number;
  /** Somebody is speaking of the past, so it was not later than `near`. */
  past?: boolean;
  /** And if there is a deed they are being asked about, this is when it was. */
  deed?: number;
}
export interface WhenReading extends StoryWhen {
  /** The calendar this reading needed, when the story had none. */
  day1?: string;
  /** Morning or evening was assumed. */
  assumed?: boolean;
}

const NUMBERS: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
};
const ORDINALS =
  "first second third fourth fifth sixth seventh eighth ninth tenth".split(" ");
const N = `\\d{1,4}|${Object.keys(NUMBERS).join("|")}`;
const count = (word: string) => NUMBERS[word] ?? Number(word);

/** The number said in these words: "twice", "at most three times", "2". */
export function readCount(words: string): number | undefined {
  const text = words.toLowerCase();
  const often = ["once", "twice", "thrice"].findIndex((w) =>
    new RegExp(`\\b${w}\\b`).test(text),
  );
  if (often >= 0) return often + 1;
  const said = new RegExp(`\\b(${N})\\b`).exec(text);
  return said ? count(said[1]) : undefined;
}

/** Parts of the day, longest phrase first. Past 1440 is after midnight. */
const PARTS: [RegExp, number, number][] = [
  [/\bsmall hours\b|\bmiddle of the night\b|\bdead of night\b/, 1500, 1740],
  [/\blate (?:at |that |in the )?night\b/, 1350, 1560],
  [/\bearly (?:that |in the |next )?morning\b/, 300, 480],
  [/\bmid-?morning\b/, 570, 660],
  [/\blate (?:that |in the )?morning\b/, 630, 720],
  [/\bearly (?:that |in the )?afternoon\b/, 720, 870],
  [/\blate (?:that |in the )?afternoon\b/, 930, 1080],
  [/\bearly (?:that |in the )?evening\b/, 1050, 1170],
  [/\blate (?:that |in the )?evening\b/, 1230, 1380],
  [/\bdawn\b|\bdaybreak\b|\bfirst light\b|\bsunrise\b/, 300, 420],
  [/\bbreakfast\b/, 420, 540],
  [/\bmorning\b/, 360, 720],
  [/\blunch(?:time)?\b/, 720, 840],
  [/\bteatime\b|\btea\b/, 930, 1020],
  [/\bafternoon\b/, 720, 1080],
  [/\bdusk\b|\btwilight\b|\bsunset\b|\bnightfall\b/, 1080, 1230],
  [/\bsupper(?:time)?\b|\bdinner(?:time)?\b/, 1080, 1200],
  [/\bevening\b/, 1050, 1320],
  [/\bnight\b|\btonight\b/, 1260, 1740],
  [/\b(?:after|before|until|till) dark\b/, 1020, 1740],
];
type Part = (typeof PARTS)[number];
const partIn = (text: string) => PARTS.find(([pattern]) => pattern.test(text));

/** An hour on a twelve-hour face, in the part of the day that goes with it. */
function hourIn(
  [pattern, start, end]: Part,
  minute: number,
): number | undefined {
  const early = minute % 720;
  // "One in the morning" is before the morning, and never one in the afternoon.
  if (pattern.test("morning") || pattern.test("late morning")) return early;
  return [early, early + 720, early + DAY].find(
    (m) => m >= start - 90 && m <= end + 90,
  );
}

const CLOCK = new RegExp(
  [
    `half past (${N})\\b`,
    `(?:a )?quarter (past|to) (${N})\\b`,
    `(?<!from |between )\\b(twenty[ -]five|five|ten|twenty|5|10|20|25)(?: minutes)? (past|to) (${N})\\b(?! (?:years|months|weeks|days))`,
    `(\\d{1,2})[:.](\\d\\d)(?!\\d)`,
    `(${N})(?= ?(?:am|pm|o'clock)\\b)`,
    `\\b(noon|midday|midnight)\\b`,
  ].join("|"),
  "g",
);
/** A bare hour counts at the start, or after a word that asks for one. */
const BARE_HOUR = new RegExp(
  `(?:^|, |\\b(?:at|about|around|before|after|by|until|till|since|from|to|between|and|nearly|towards|past|just)\\s+)(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\\d{1,2})\\b(?! ?(?:years?|months?|weeks?|days?|hours?|minutes?|mornings?|afternoons?|evenings?|nights?|or|people|men|women|of|${MONTHS.map((m) => `${m.slice(0, 3)}[a-z]*`).join("|")})\\b)`,
  "g",
);

interface ClockRead {
  /** Minute of the day on a twelve-hour face, or exact when `sure`. */
  minute: number;
  sure: boolean;
  index: number;
  end: number;
}

function clocks(text: string): ClockRead[] {
  const out: ClockRead[] = [];
  /** Hours written "9:30", and whether one of them is on a 24-hour face. */
  const digits: ClockRead[] = [];
  let whole = false;
  const add = (hour: number, minute: number, index: number, end: number) => {
    if (hour > 24 || minute > 59) return;
    const tail = text.slice(end, end + 6);
    const half = /^ ?(am|pm)\b/.exec(tail)?.[1];
    let h = hour;
    if (half === "pm" && h < 12) h += 12;
    if (half === "am" && h === 12) h = 0;
    out.push({
      minute: h * 60 + minute,
      sure: !!half || hour > 12 || hour === 0,
      index,
      end,
    });
  };
  for (const m of text.matchAll(CLOCK)) {
    const end = m.index + m[0].length;
    const before = (hour: string) => count(hour) - 1 || 12;
    if (m[1]) add(count(m[1]), 30, m.index, end);
    else if (m[2] === "past") add(count(m[3]), 15, m.index, end);
    else if (m[2]) add(before(m[3]), 45, m.index, end);
    else if (m[4]) {
      const minutes = /five$/.test(m[4]) && m[4].length > 5 ? 25 : count(m[4]);
      if (m[5] === "past") add(count(m[6]), minutes, m.index, end);
      else add(before(m[6]), 60 - minutes, m.index, end);
    } else if (m[7]) {
      add(Number(m[7]), Number(m[8]), m.index, end);
      const last = out[out.length - 1];
      if (last?.index === m.index) digits.push(last);
      whole ||= /^0/.test(m[7]) || Number(m[7]) > 12;
    } else if (m[9]) add(count(m[9]), 0, m.index, end);
    else if (m[10])
      out.push({
        minute: m[10] === "midnight" ? DAY : 720,
        sure: true,
        index: m.index,
        end,
      });
  }
  for (const m of text.matchAll(BARE_HOUR)) {
    const hour = count(m[1]);
    const index = m.index + m[0].length - m[1].length;
    if (hour < 1 || hour > 12) continue;
    if (out.some((c) => index >= c.index && index < c.end)) continue;
    add(hour, 0, index, index + m[1].length);
  }
  if (whole) for (const clock of digits) clock.sure = true;
  return out.sort((a, b) => a.index - b.index);
}

/** How far back or forward "three weeks ago" reaches, in days. */
function reach(n: number, unit: string): [number, number] {
  const size = unit.startsWith("year")
    ? 365
    : unit.startsWith("month")
      ? 30
      : unit.startsWith("week")
        ? 7
        : 1;
  const middle = n * size;
  const slack =
    size === 1 ? 0 : Math.max(size === 365 ? 183 : size / 2, middle * 0.1);
  return [Math.round(middle - slack), Math.round(middle + slack)];
}

/** Whole days this text names, counted from day 1. */
function daysIn(
  text: string,
  context: WhenContext,
): { from?: number; to?: number; day1?: string; whole?: boolean } | null {
  const here = context.day ?? 1;
  const day1 = context.day1;
  const kind = calendarOf(day1);

  // A date.
  const month = MONTHS.map((m) => m.slice(0, 3)).join("|");
  const date =
    new RegExp(
      `\\b(\\d{1,2})(?:st|nd|rd|th)?(?: of)? (${month})[a-z]*\\b(?:,? (\\d{4}))?`,
    ).exec(text) ??
    new RegExp(
      `\\b(${month})[a-z]* (\\d{1,2})(?:st|nd|rd|th)?\\b(?:,? (\\d{4}))?`,
    ).exec(text);
  const iso = /\b(\d{4})-(\d\d)-(\d\d)\b/.exec(text);
  if (date || iso) {
    const dayFirst = date && /^\d/.test(date[1]);
    const d = Number(iso ? iso[3] : dayFirst ? date![1] : date![2]);
    const m = iso
      ? Number(iso[2]) - 1
      : MONTHS.findIndex((x) => x.startsWith(dayFirst ? date![2] : date![1]));
    const written = iso ? iso[1] : date![3];
    if (d < 1 || d > 31 || m < 0) return null;
    if (!day1) {
      const week = WEEKDAYS.findIndex((w) => new RegExp(`\\b${w}`).test(text));
      const year = written
        ? Number(written)
        : week < 0
          ? NO_YEAR
          : yearWith(m, d, week);
      return {
        from: here,
        to: here,
        day1: moved(toIso(utc(year, m, d)), 1 - here),
      };
    }
    const today = dateOfDay(here, day1);
    if (kind === "weekday") {
      const time = utc(
        written ? Number(written) : yearWith(m, d, today.getUTCDay()),
        m,
        d,
      );
      // The weekday this date falls on, as near to here as that can be.
      const ahead = (new Date(time).getUTCDay() - today.getUTCDay() + 7) % 7;
      const day = here + (ahead > 3 ? ahead - 7 : ahead);
      return { from: day, to: day, day1: moved(toIso(time), 1 - day) };
    }
    if (written && kind === "month") {
      // Day 1 has its date already; now it has a year as well.
      const time = utc(Number(written), m, d);
      const first = dateOfDay(1, day1);
      const [day, calendar] = [-1, 0, 1]
        .map((over): [number, number] => {
          const start = utc(
            Number(written) + over,
            first.getUTCMonth(),
            first.getUTCDate(),
          );
          return [Math.round((time - start) / DAY_MS) + 1, start];
        })
        .reduce((a, b) =>
          Math.abs(b[0] - here) < Math.abs(a[0] - here) ? b : a,
        );
      return { from: day, to: day, day1: toIso(calendar) };
    }
    const dayIn = (year: number) =>
      Math.round((utc(year, m, d) - parseIso(day1)!) / DAY_MS) + 1;
    const year = written ? Number(written) : today.getUTCFullYear();
    let day = dayIn(year);
    // "2 January", said at New Year's Eve, is not last January.
    if (!written && Math.abs(day - here) > 270)
      day = dayIn(year + (day < here ? 1 : -1));
    return { from: day, to: day, day1 };
  }

  // A month or a season of a year, or a year on its own.
  const year = /\b(1\d{3}|20\d\d)\b/.exec(text);
  if (year) {
    const y = Number(year[1]);
    const named = MONTHS.findIndex((x) => new RegExp(`\\b${x}\\b`).test(text));
    const season = ["spring", "summer", "autumn|fall", "winter"].findIndex(
      (s) => new RegExp(`\\b(?:${s})\\b`).test(text),
    );
    const start =
      named >= 0
        ? utc(y, named, 1)
        : season >= 0
          ? utc(y, season * 3 + 2, 1)
          : utc(y, 0, 1);
    const end =
      named >= 0
        ? utc(y, named + 1, 0)
        : season >= 0
          ? utc(y, season * 3 + 5, 0)
          : utc(y, 11, 31);
    const calendar =
      !day1 || kind !== "full" ? toIso(start - (here - 1) * DAY_MS) : day1;
    const base = parseIso(calendar)!;
    return {
      from: Math.round((start - base) / DAY_MS) + 1,
      to: Math.round((end - base) / DAY_MS) + 1,
      day1: calendar,
      whole: true,
    };
  }

  // So long ago, so long after.
  const far = new RegExp(
    `\\b(${N}|some|a few|several|many)?\\s*(years?|months?|weeks?|days?) (ago|before|earlier|previously|later|after|on)\\b`,
  ).exec(text);
  if (far) {
    const back = !/later|after|on/.test(far[3]);
    const word = far[1];
    if (word && !/some|few|several|many/.test(word)) {
      const [near, wide] = reach(count(word), far[2]);
      return back
        ? { from: here - wide, to: here - near }
        : { from: here + near, to: here + wide };
    }
    const [near, wide] = far[2].startsWith("year")
      ? [365, undefined]
      : far[2].startsWith("month")
        ? [30, 365]
        : far[2].startsWith("week")
          ? [10, 60]
          : [2, 10];
    return back
      ? { from: wide === undefined ? undefined : here - wide, to: here - near }
      : { from: here + near, to: wide === undefined ? undefined : here + wide };
  }
  if (
    /\blong (?:ago|before)\b|\bchildhood\b|\bas a (?:child|boy|girl)\b|\bin (?:his|her|their) youth\b/.test(
      text,
    )
  )
    return { to: here - 365 };
  const last =
    /\blast (week|month|year|spring|summer|autumn|fall|winter)\b/.exec(text);
  if (last) {
    const [near, wide] =
      last[1] === "week"
        ? [4, 10]
        : last[1] === "month"
          ? [15, 45]
          : last[1] === "year"
            ? [182, 548]
            : [30, 365];
    return { from: here - wide, to: here - near };
  }

  // A day by number or by its neighbour.
  const numbered =
    new RegExp(`\\bday (${N})\\b`).exec(text) ??
    new RegExp(
      `\\b(${ORDINALS.join("|")}) (?:day|morning|afternoon|evening|night)\\b`,
    ).exec(text);
  if (numbered) {
    const ordinal = ORDINALS.indexOf(numbered[1]);
    const day = ordinal >= 0 ? ordinal + 1 : count(numbered[1]);
    return { from: day, to: day };
  }
  if (
    /\b(?:next|following) (?:day|morning|afternoon|evening|night)\b|\btomorrow\b|\bthe (?:day|morning|night) after\b/.test(
      text,
    )
  )
    return { from: here + 1, to: here + 1 };
  if (
    /\b(?:previous|last) (?:day|evening|night)\b|\byesterday\b|\bthe (?:day|night|evening) before\b/.test(
      text,
    )
  )
    return { from: here - 1, to: here - 1 };

  const weekday = WEEKDAYS.findIndex((w) => new RegExp(`\\b${w}`).test(text));
  if (weekday >= 0) {
    // No calendar yet: day `here` is taken to be that weekday.
    if (!day1) {
      const day = toIso(utc(WEEKDAY_ONLY, 0, 4 + weekday));
      return { from: here, to: here, day1: moved(day, 1 - here) };
    }
    // A date, but nobody has said what day of the week it was until now.
    if (!hasWeekday(day1)) {
      const first = dateOfDay(1, day1);
      const [month, date] = [first.getUTCMonth(), first.getUTCDate()];
      const week = (((weekday - here + 1) % 7) + 7) % 7;
      const year = yearWith(month, date, week, first.getUTCFullYear());
      return { from: here, to: here, day1: toIso(utc(year, month, date)) };
    }
    const today = dateOfDay(here, day1).getUTCDay();
    let ahead = (weekday - today + 7) % 7;
    if (/\blast\b/.test(text)) ahead = ahead === 0 ? -7 : ahead - 7;
    else if (!/\bnext\b/.test(text) && ahead > 3) ahead -= 7;
    return { from: here + ahead, to: here + ahead };
  }
  if (/\b(?:that|same|this)\b|\btonight\b|\btoday\b/.test(text))
    return { from: here, to: here };
  return null;
}

const tidy = (text: string) =>
  text
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[–—]/g, "-")
    .replace(/\b([ap])\.\s?m\.?/g, "$1m")
    .replace(/(\d)\s*(am|pm)\b/g, "$1 $2")
    .replace(
      /\b(\d{4}-\d\d-\d\d)\b|(\d)\s*-\s*(\d)/g,
      (_, date, a, b) => date ?? `${a} to ${b}`,
    )
    .replace(/\s+/g, " ")
    .trim();

/**
 * "From dusk until dawn", "between nine at night and one in the morning",
 * "from Monday to Friday": two ends that each say where they are.
 */
function twoEnds(text: string, context: WhenContext): WhenReading | null {
  const found = /^(.*?)\b(from|between) (.+?) (?:to|until|till|and) (.+)$/.exec(
    text,
  );
  if (!found) return null;
  const [, lead, word, first, last] = found;
  const sides = [`${lead}${first}`, last];
  const parts = sides.map(partIn);
  const reads = sides.map(
    (side) => clocks(` ${side}`.replace(/^ +/, "at "))[0],
  );
  const from = daysIn(sides[0], context);
  const here = from?.from ?? context.day ?? 1;
  const to = daysIn(sides[1], {
    ...context,
    day1: from?.day1 ?? context.day1,
    day: here,
  });
  // "From Monday to Friday": the Friday that follows.
  if (from && to?.from !== undefined && to.to !== undefined && to.to < here)
    if (WEEKDAYS.some((day) => sides[1].includes(day))) {
      to.from += 7;
      to.to += 7;
    }
  const alone = (at: 0 | 1) => !!parts[at] && !reads[at];
  if (!((parts[0] && parts[1]) || alone(0) || alone(1) || (from && to)))
    return null;

  /** Where an end is on its own day; nothing when only the other end can say. */
  const place = (at: 0 | 1, on: number): number | undefined => {
    const [part, read] = [parts[at], reads[at]];
    if (!read) return part ? on + part[1] : undefined;
    if (read.sure) return on + read.minute;
    const hour = part && hourIn(part, read.minute);
    return hour === undefined ? undefined : on + hour;
  };
  const days = {
    from: from?.from ?? to?.from ?? here,
    to: to?.to ?? from?.to ?? here,
  };
  let start = place(0, startOfDay(days.from));
  let end = place(1, startOfDay(days.to));
  if (from && to && !reads[0] && !parts[0]) start = startOfDay(days.from);
  if (from && to && !reads[1] && !parts[1]) end = startOfDay(days.to) + DAY - 1;
  // A bare hour is the nearest one that fits the end that is known.
  const hours = (at: 0 | 1, on: number) =>
    reads[at]
      ? [-1, 0, 1, 2, 3].map(
          (half) => on + (reads[at].minute % 720) + half * 720,
        )
      : [];
  if (start === undefined && end !== undefined)
    start = hours(0, startOfDay(dayOf(end)))
      .filter((m) => m < end!)
      .pop();
  if (end === undefined && start !== undefined)
    end = hours(1, startOfDay(dayOf(start))).find((m) => m > start!);
  if (start === undefined || end === undefined) return null;
  if (end <= start) {
    if (to && !from) start -= DAY;
    else end += DAY;
  }
  if (end <= start) return null;
  if (!from && !to && start < startOfDay(here)) {
    start += DAY;
    end += DAY;
  }
  const calendar = to?.day1 ?? from?.day1;
  return {
    from: start,
    to: end,
    ...(word === "from" || /\ball\b/.test(text) ? { span: true } : {}),
    ...(calendar && calendar !== context.day1 ? { day1: calendar } : {}),
  };
}

/** A reading taken apart: the time itself, and the calendar it may have set. */
export function filedWhen(reading: WhenReading): {
  when: StoryWhen;
  day1?: string;
} {
  const { day1, ...when } = reading;
  delete when.assumed;
  return { when, day1 };
}

/** Whether the words say for themselves which day they mean: a date, or a day of the week. */
export const namesItsDay = (when?: StoryWhen): boolean =>
  !!when?.text && !!readWhenText(when.text).day1;

/**
 * The same time where the days are counted from another first day. A date is
 * found again, and "Monday" is the Monday nearest to the day it was; a day that
 * is only numbered, or not said, stays. The hour is as it was read before.
 */
export function recount(when: StoryWhen, day1?: string): StoryWhen {
  if (!day1 || !namesItsDay(when)) return when;
  const { from, to } = when;
  const was = from ?? to;
  // The small hours belong to the night before.
  const day = was === undefined ? undefined : dayOf(was - 300);
  const read = readWhenText(when.text!, { day1, day });
  if (was === undefined) return { ...when, from: read.from, to: read.to };
  const now = from === undefined ? read.to : read.from;
  const by = now === undefined ? 0 : (dayOf(now) - dayOf(was)) * DAY;
  if (!by) return when;
  return {
    ...when,
    ...(from !== undefined && { from: from + by }),
    ...(to !== undefined && { to: to + by }),
  };
}

/**
 * Read a time. The words are always kept; `from` and `to` are absent when
 * nothing in them could be placed.
 */
export function readWhenText(
  words: string,
  context: WhenContext = {},
): WhenReading {
  const text = tidy(words);
  const base: WhenReading = { text: words.trim() };
  if (!text) return {};

  // "An hour later" leans on the last time read.
  const later = new RegExp(
    `\\b(${N}|half an|a few|some)(?: or two)? (hours?|minutes?) (later|after|before|earlier)\\b`,
  ).exec(text);
  if (later && context.near !== undefined) {
    const vague = /few|some/.test(later[1]);
    const n = later[1] === "half an" ? 0.5 : vague ? 3 : count(later[1]);
    const size = later[2].startsWith("hour") ? 60 : 1;
    const slack = Math.max(size === 60 ? 15 : 2, vague ? n * size * 0.7 : 0);
    const middle =
      context.near + (/later|after/.test(later[3]) ? 1 : -1) * n * size;
    return { ...base, from: middle - slack, to: middle + slack };
  }

  const days = daysIn(text, context);
  // "From nine to eleven", said the morning after, is the night before.
  const named = days && !/\b(?:that|same|this|tonight|today)\b/.test(text);
  const today =
    /\b(?:this (?:morning|afternoon|evening|night)|tonight|today)\b/.test(text);
  const back = (reading: WhenReading): WhenReading => {
    const { near, past, deed } = context;
    const { from, to } = reading;
    if (!past || named || from === undefined || to === undefined)
      return reading;
    const step = reading.assumed ? DAY / 2 : DAY;
    let by =
      near === undefined ? 0 : Math.max(0, Math.ceil((to - near) / step));
    if (deed !== undefined && !today) {
      const more = Math.round(((from + to) / 2 - by * step - deed) / step);
      if (near === undefined || more > 0) by += more;
    }
    if (today && dayOf(from - by * step) !== dayOf(from)) by = 0;
    return by
      ? { ...reading, from: from - by * step, to: to - by * step }
      : reading;
  };

  const ends = twoEnds(text, context);
  if (ends) return back({ ...base, ...ends });

  const part = partIn(text);
  const read = clocks(text);
  const day =
    days?.from !== undefined && days.from === days.to ? days.from : undefined;
  const calendar =
    days?.day1 && days.day1 !== context.day1 ? days.day1 : undefined;
  const done = (reading: Partial<WhenReading>): WhenReading =>
    back({ ...base, ...reading, ...(calendar ? { day1: calendar } : {}) });

  // Days, months or years with no time of day.
  if (!read.length && !part) {
    if (!days) return base;
    const whole = /\ball (?:day|week)\b/.test(text);
    const reading: Partial<WhenReading> = {};
    if (days.from !== undefined) reading.from = startOfDay(days.from);
    if (days.to !== undefined) reading.to = startOfDay(days.to) + DAY - 1;
    if (whole) reading.span = true;
    return done(reading);
  }
  // A year or a stretch of weeks cannot be narrowed by "evening".
  if (days && day === undefined)
    return done({
      ...(days.from !== undefined ? { from: startOfDay(days.from) } : {}),
      ...(days.to !== undefined ? { to: startOfDay(days.to) + DAY - 1 } : {}),
    });

  const on = startOfDay(day ?? context.day ?? 1);
  // "The night before" and "two days after" name a day, not a side of one.
  const sides = text.replace(
    /\b(?:day|night|morning|afternoon|evening|years?|months?|weeks?|days?) (?:before|after)\b|\bafter dark\b/g,
    "",
  );
  const before = /\b(?:before|by|prior to)\b/.test(sides);
  const after =
    /\b(?:after|once)\b/.test(sides) ||
    /^(?:just |some time )?past\b/.test(sides);
  const just = /\b(?:just|shortly|a little|soon|right|moments?)\b/.test(text);

  if (!read.length) {
    const [, start, end] = part!;
    const all = /\b(?:all|the whole|throughout|through the)\b/.test(text);
    if (/\b(?:until|till|up to)\b/.test(text))
      return done({ from: on + start - 30, to: on + start, span: true });
    if (/\b(?:since|from)\b/.test(text))
      return done({ from: on + start, to: on + start + 30, span: true });
    if (before)
      return done({ from: just ? on + start - 45 : on, to: on + start });
    if (after)
      return done({ from: on + end, to: just ? on + end + 45 : on + 1740 });
    return done({
      from: on + start,
      to: on + end,
      ...(all ? { span: true } : {}),
    });
  }

  let assumed = false;
  // "One in the morning", said late on a night, is the morning that follows.
  const nearest = (at: number) =>
    day === undefined &&
    context.near !== undefined &&
    at + DAY - context.near < context.near - at
      ? at + DAY
      : at;
  const place = (clock: ClockRead, after?: number): number => {
    if (clock.sure) return nearest(on + clock.minute);
    const early = clock.minute % 720;
    const choices = [early, early + 720, early + 1440].map((m) => on + m);
    if (after !== undefined)
      return choices.find((c) => c > after) ?? choices[1];
    const inside = part && hourIn(part, clock.minute);
    if (inside !== undefined) return nearest(on + inside);
    assumed = true;
    if (context.near !== undefined && dayOf(context.near) === dayOf(on)) {
      const next = choices.find((c) => c >= context.near!);
      if (next !== undefined && next - context.near < 720) return next;
    }
    return choices[1];
  };

  const [first, second] = read;
  if (second) {
    // "from nine to eleven": when only the second says am or pm, it says it
    // for both.
    let to = place(second);
    let from = first.sure ? place(first) : undefined;
    if (from === undefined) {
      const early = first.minute % 720;
      const back = [early, early + 720, early + 1440]
        .map((m) => on + m)
        .filter((c) => c < to);
      from =
        second.sure || part
          ? (back[back.length - 1] ?? place(first))
          : place(first);
    }
    if (to <= from && !second.sure) to = place(second, from);
    if (to <= from) to += DAY;
    const span = !/\bbetween\b/.test(text) || /\ball\b/.test(text);
    return done({
      from,
      to,
      ...(span ? { span: true } : {}),
      ...(assumed ? { assumed } : {}),
    });
  }

  const at = place(first);
  const note = assumed ? { assumed } : {};
  if (/\b(?:until|till|up to)\b/.test(text))
    return done({ from: at - 30, to: at, span: true, ...note });
  if (/\bsince\b|\bfrom\b/.test(text))
    return done({ from: at, to: at + 30, span: true, ...note });
  if (/\b(?:about|around|roughly|or so|ish)\b/.test(text))
    return done({ from: at - 15, to: at + 15, ...note });
  if (/\b(?:nearly|almost|towards)\b/.test(text))
    return done({ from: at - 20, to: at, ...note });
  if (before)
    return done({
      from: just ? at - 15 : on + (part && part[1] <= at - on ? part[1] : 0),
      to: at,
      ...note,
    });
  if (after)
    return done({
      from: at,
      to: just ? at + 15 : on + Math.max(1740, at - on + 60),
      ...note,
    });
  return done({ from: at, to: at, ...note });
}

/* ── Saying it back ────────────────────────────────────────────────────── */

export function sayClock(minutes: number): string {
  const m = minuteOfDay(Math.round(minutes));
  if (m === 0) return "midnight";
  if (m === 720) return "noon";
  const hour = Math.floor(m / 60);
  const minute = m % 60;
  return `${hour % 12 || 12}${minute ? `:${String(minute).padStart(2, "0")}` : ""} ${hour < 12 ? "am" : "pm"}`;
}

const several = (n: number, unit: string) =>
  n === 1 ? `a ${unit}` : `${n} ${unit}s`;

/** How long before day 1 a day is, once counting days says nothing. */
const longBefore = (day: number, day1?: string) => {
  const back = 1 - day;
  return calendarOf(day1) === "full" || back <= 46
    ? ""
    : back > 300
      ? several(Math.round(back / 365) || 1, "year")
      : several(Math.round(back / 30), "month");
};

/** A day by the best name the story has for it. */
export function sayDay(day: number, day1?: string, short = false): string {
  const kind = calendarOf(day1);
  const long = longBefore(day, day1);
  if (long) return `${long} before`;
  if (kind === "none")
    return day >= 1
      ? `Day ${day}`
      : day === 0
        ? "The day before"
        : `${1 - day} days before`;
  const date = dateOfDay(day, day1!);
  const weekday = cap(WEEKDAYS[date.getUTCDay()]);
  if (kind === "weekday") {
    const week = Math.floor((day - 1) / 7);
    const name = short ? weekday.slice(0, 3) : weekday;
    return week === 0 ? name : `${name}, day ${day}`;
  }
  const month = cap(MONTHS[date.getUTCMonth()]);
  const dated = `${date.getUTCDate()} ${short ? month.slice(0, 3) : month}`;
  if (kind === "month")
    return hasWeekday(day1!) ? `${weekday.slice(0, 3)} ${dated}` : dated;
  const year = date.getUTCFullYear();
  if (year !== dateOfDay(1, day1!).getUTCFullYear()) return `${dated} ${year}`;
  return `${weekday.slice(0, 3)} ${dated}`;
}

/** Everything that is known of the first day: "Tuesday 4 November 1924", "4 November", "Tuesday". */
export function sayFirstDay(day1: string): string {
  const kind = calendarOf(day1);
  const date = dateOfDay(1, day1);
  return [
    hasWeekday(day1) ? cap(WEEKDAYS[date.getUTCDay()]) : "",
    kind === "weekday"
      ? ""
      : `${date.getUTCDate()} ${cap(MONTHS[date.getUTCMonth()])}`,
    kind === "full" ? date.getUTCFullYear() : "",
  ]
    .filter(Boolean)
    .join(" ");
}

/** The calendar these words give the first day, if they name one day. */
export function readFirstDay(words: string): string | undefined {
  const { from, to, day1 } = readWhenText(words);
  const within = (at?: number) => at !== undefined && dayOf(at) === 1;
  return within(from) && within(to) ? day1 : undefined;
}

/** A short name for a time no nearer than its words leave it. */
export function sayAround(lo: number, hi: number, day1?: string): string {
  const open = !Number.isFinite(lo) || !Number.isFinite(hi);
  const day = dayOf(
    !Number.isFinite(lo) ? hi : !Number.isFinite(hi) ? lo : (lo + hi) / 2,
  );
  const days = (hi - lo) / DAY;
  const full = calendarOf(day1) === "full";
  const long = longBefore(day, day1);
  const name =
    full && (open || days > 200)
      ? String(dateOfDay(day, day1!).getUTCFullYear())
      : full && days > 20
        ? `${cap(MONTHS[dateOfDay(day, day1!).getUTCMonth()]).slice(0, 3)} ${dateOfDay(day, day1!).getUTCFullYear()}`
        : long
          ? `${long} before`
          : sayDay(day, day1, true);
  if (!Number.isFinite(lo)) return `${name} or earlier`;
  if (!Number.isFinite(hi)) return `${name} or later`;
  return days > 1.5 && !long ? `about ${name}` : name;
}

/** How a time was read, for the writer to check against their own words. */
export function sayReading(when: StoryWhen, day1?: string): string {
  const { from, to } = when;
  if (from === undefined && to === undefined) return "";
  if (from === undefined) {
    const long = longBefore(dayOf(to!), day1);
    return long
      ? `${long} before, or longer`
      : `before ${sayDay(dayOf(to!) + 1, day1)}`;
  }
  if (to === undefined) return `after ${sayDay(dayOf(from), day1)}`;
  const wholeDays = minuteOfDay(from) === 0 && minuteOfDay(to) === DAY - 1;
  // A night belongs to the evening it began on.
  const night = (t: number) => dayOf(t - 300);
  if (wholeDays) {
    const a = dayOf(from);
    const b = dayOf(to);
    if (a === b) return sayDay(a, day1);
    if (b - a > 200 && calendarOf(day1) !== "full")
      return `about ${sayDay(Math.round((a + b) / 2), day1)}`;
    return `${sayDay(a, day1)} to ${sayDay(b, day1)}`;
  }
  const day = sayDay(
    from === to && minuteOfDay(from) === 0 ? dayOf(from) - 1 : dayOf(from),
    day1,
  );
  if (from === to) return `${day}, ${sayClock(from)}`;
  if (dayOf(from) === dayOf(to) || night(from) === night(to) || to - from < DAY)
    return `${day}, ${sayClock(from)} to ${sayClock(to)}`;
  return `${day}, ${sayClock(from)}, to ${sayDay(dayOf(to), day1)}, ${sayClock(to)}`;
}

/** The writer's own words, or failing those, the reading. */
export const sayWhen = (when: StoryWhen | undefined, day1?: string): string =>
  when?.text || (when ? sayReading(when, day1) : "");

/* ── Finding times in prose ────────────────────────────────────────────── */

const HOURS =
  "one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\\d{1,2}(?:[:.]\\d\\d)?";
const FACE = `(?:half past|(?:a )?quarter (?:past|to)|(?:five|ten|twenty|twenty-five) (?:past|to)) (?:${HOURS})\\b`;
/** "At nine" is an hour; "at nine shillings" and "one by one" are not. */
const PLAIN = `(?:two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\\b(?!(?: or \\w+)? (?:years?|months?|weeks?|days?|hours?|minutes?|seconds?|mornings?|nights?|times?|of|or|and|more|others?|hundred|thousand|men|women|people|children|percent|per cent|pounds?|shillings?|pence|dollars?|cents|miles?|feet|foot|yards?|inches|paces|points?|votes?|stones?)\\b)`;
const LEAD =
  "(?:(?:just|shortly) )?(?:at |about |around |before |after |by |until |till |since |towards |nearly |from |past )?";
const DAYPART =
  "(?:morning|afternoon|evening|night|midday|dawn|dusk|supper|dinner|breakfast|lunch)";
const WEEKDAY = "(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day";
const TAIL = `(?: (?:that|in the|on|at) ?(?:\\w+ )?${DAYPART}| on ${WEEKDAY})?`;
const TIME_IN_PROSE = new RegExp(
  [
    `\\b(?:from |between )?(?:${FACE}|${PLAIN}|midnight|noon) (?:to|until|till|and) (?:past |about )?(?:${FACE}|${PLAIN}|midnight|noon)${TAIL}`,
    `\\b${LEAD}${FACE}${TAIL}`,
    `\\b${LEAD}(?:${HOURS})(?: o['’]clock| ?[ap]\\.?m\\b\\.?)${TAIL}`,
    `\\b(?:(?:just|shortly) )?(?:at|about|around|before|after|by|until|till|since|from) ${PLAIN}${TAIL}`,
    `\\b(?:the )?(?:next|following|previous|same) (?:day|week|${DAYPART})\\b`,
    `\\b(?:that|this) (?:morning|afternoon|evening|night)\\b`,
    `\\b(?:the )?(?:day|night|morning|evening) (?:before|after)\\b(?! he| she| they| the | I )`,
    `\\b(?:on |last |next )?${WEEKDAY}(?: ${DAYPART})?\\b`,
    `\\b\\d{1,2}(?:st|nd|rd|th)? (?:of )?(?:${MONTHS.map(cap).join("|")})(?:,? \\d{4})?\\b`,
    `\\b(?:${MONTHS.map(cap).join("|")}) \\d{1,2}(?:st|nd|rd|th)?(?:,? \\d{4})?\\b`,
    `\\b(?:in )?(?:the )?(?:spring|summer|autumn|winter) of \\d{4}\\b`,
    `\\b(?:${N}|some|a few|several) (?:years?|months?|weeks?|days?|hours?|minutes?) (?:ago|later|earlier|before)\\b`,
    `\\b(?:at |just (?:before|after) |before |after |towards |about )?(?:midnight|noon|midday|dawn|dusk|daybreak|supper|breakfast)\\b`,
  ].join("|"),
  "gi",
);

export interface FoundWhen {
  text: string;
  from: number;
  to: number;
}

/** Times the prose names, in the order it names them. */
export function findWhen(text: string): FoundWhen[] {
  const out: FoundWhen[] = [];
  for (const m of text.matchAll(TIME_IN_PROSE)) {
    const from = m.index + (m[0].length - m[0].trimStart().length);
    const to = m.index + m[0].trimEnd().length;
    const last = out[out.length - 1];
    // "On Tuesday, at four" is one time.
    if (last && /^,? $/.test(text.slice(last.to, from))) {
      last.to = to;
      last.text = text.slice(last.from, to);
    } else out.push({ text: text.slice(from, to), from, to });
  }
  return out;
}
