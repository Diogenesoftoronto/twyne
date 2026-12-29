/**
 * The world's own rules, held against the story that relies on them.
 *
 * A law is always written in words. Where the writer also gives a limit that
 * can be counted or compared (these hours, these people, this many times), the
 * happenings that go by it are checked exactly. The rest is for reading.
 */
import {
  isWithin,
  membersOf,
  toldIn,
  type PlacedTelling,
  type Story,
} from "./model";
import { DAY, minuteOfDay, readCount, readWhenText, sayClock } from "./time";
import type { LawLimits, StoryItem } from "./types";

/* ── A limit in words, and back ────────────────────────────────────────── */

export type Measure = "hours" | "times" | "people";

/** "From dusk until dawn"; nothing when the words name no stretch of the day. */
export function readHours(words: string): LawLimits["hours"] {
  const { from, to, span } = readWhenText(words);
  if (from === undefined || to === undefined || to === from) return undefined;
  if (to - from >= DAY) return undefined;
  const open = minuteOfDay(from);
  // Only one end was named: the day itself is the other.
  if (span && to - from === 30)
    return /\b(?:until|till|up to)\b/i.test(words)
      ? [0, minuteOfDay(to) || DAY]
      : [open, DAY];
  return [open, open + (to - from)];
}

export const sayHours = (hours: LawLimits["hours"]): string =>
  hours ? `from ${sayClock(hours[0])} to ${sayClock(hours[1])}` : "";

export const sayTimes = (times: number | undefined): string =>
  times === undefined
    ? ""
    : times === 1
      ? "at most once"
      : times === 2
        ? "at most twice"
        : `at most ${times} times`;

export const sayOnlookers = (people: number | undefined): string =>
  people === undefined
    ? ""
    : `with at least ${people === 1 ? "one person" : `${people} people`} looking on`;

/** How words will be read as a limit; empty when they cannot be. */
export function sayMeasure(measure: Measure, words: string): string {
  if (measure === "hours") return sayHours(readHours(words));
  const n = readCount(words);
  if (!n) return "";
  return measure === "times" ? sayTimes(n) : sayOnlookers(n);
}

export type LimitKind = keyof LawLimits;
export interface LimitCheck {
  limit: LimitKind;
  holds: "yes" | "no" | "not known";
}
export interface LawUse {
  /** The happening, or the law itself for a passage that leans on it. */
  id: string;
  excused: boolean;
  checks: LimitCheck[];
  telling?: PlacedTelling;
}

/** Whether a stretch of the clock stays inside the hours a law allows. */
export function insideHours(
  lo: number,
  hi: number,
  [open, shut]: [number, number],
): "yes" | "no" | "not known" {
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return "not known";
  const length = (shut - open + DAY) % DAY || DAY;
  if (hi - lo >= DAY) return length === DAY ? "yes" : "not known";
  const start = (minuteOfDay(lo) - open + DAY) % DAY;
  const end = start + (hi - lo);
  if (end <= length) return "yes";
  // Wholly in the shut hours, without touching the next opening.
  if (start > length && end < DAY) return "no";
  if (start === length && end > length && end < DAY) return "not known";
  return "not known";
}

export function checkLaw(
  story: Story,
  law: StoryItem,
  item: StoryItem,
  nth: number,
): LimitCheck[] {
  const { only } = law;
  if (!only) return [];
  const out: LimitCheck[] = [];
  const say = (limit: LimitKind, holds: LimitCheck["holds"]) =>
    out.push({ limit, holds });
  if (only.who) {
    const may = membersOf(story, only.who);
    say(
      "who",
      !item.who?.length
        ? "not known"
        : item.who.every((id) => may.has(id))
          ? "yes"
          : "no",
    );
  }
  if (only.where)
    say(
      "where",
      !item.where
        ? "not known"
        : only.where.some((place) => isWithin(story, item.where!, place))
          ? "yes"
          : "no",
    );
  if (only.hours) {
    const { lo, hi } = story.times.get(item.id)!;
    say("hours", insideHours(lo, hi, only.hours));
  }
  if (only.times !== undefined) say("times", nth <= only.times ? "yes" : "no");
  if (only.witnesses !== undefined)
    say(
      "witnesses",
      !item.saw
        ? "not known"
        : item.saw.length >= only.witnesses
          ? "yes"
          : "no",
    );
  return out;
}

/** Everything that goes by a law, in story order. */
export function usesOf(story: Story, law: StoryItem): LawUse[] {
  const under = [...story.order, ...story.undated].filter((id) =>
    story.items.get(id)!.under?.includes(law.id),
  );
  let nth = 0;
  return under.map((id) => {
    const item = story.items.get(id)!;
    const excused = !!item.excused?.includes(law.id);
    if (!excused) nth++;
    return {
      id,
      excused,
      checks: checkLaw(story, law, item, nth),
      telling: toldIn(story, id).find((t) =>
        ["shows", "says", "hints", "pays"].includes(t.telling.how),
      ),
    };
  });
}

export const brokenIn = (use: LawUse): LimitCheck[] =>
  use.excused ? [] : use.checks.filter((check) => check.holds === "no");

/** Where the reader first hears of a law, and where the text first leans on it. */
export function lawToldAndUsed(
  story: Story,
  law: StoryItem,
): { told?: PlacedTelling; used?: PlacedTelling } {
  const passages = toldIn(story, law.id);
  const told = passages.find((t) =>
    ["shows", "says", "hints", "pays"].includes(t.telling.how),
  );
  const leaning = [
    ...passages.filter((t) => t.telling.how === "uses"),
    ...usesOf(story, law).flatMap((use) => use.telling ?? []),
  ].sort((a, b) => a.at - b.at);
  return { told, used: leaning[0] };
}
