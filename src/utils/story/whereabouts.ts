/**
 * People against the clock: where the story puts them, where they say they
 * were, and which of those cannot both be so.
 *
 * Answers are three-valued. Two places at once is settled only when the times
 * and the road between leave no room for both; a vague time or an unfiled
 * road makes it "may be", and says which.
 */
import {
  isSamePlace,
  peopleOf,
  toldIn,
  type Bounds,
  type PlacedTelling,
  type Story,
} from "./model";
import type { StoryItem } from "./types";

export interface Placement {
  person: string;
  place: string;
  lo: number;
  hi: number;
  /** There for the whole of it, not at some moment inside it. */
  span: boolean;
  source: "happening" | "scene" | "claim";
  /** Item id, or scene key. */
  id: string;
  /** Who says so, for a claim. */
  by?: string;
}

const bounded = ({ lo, hi }: Bounds) =>
  Number.isFinite(lo) && Number.isFinite(hi);

/**
 * "I was in the kitchen between nine and eleven" means all of it. "About ten"
 * is as vague in a claim as anywhere: one moment, nobody knows which.
 */
export const staysFor = ({ kind, when }: StoryItem): boolean =>
  !!when?.span || (kind === "claim" && /\bbetween\b/i.test(when?.text ?? ""));

export function placementsOf(story: Story): Placement[] {
  const out: Placement[] = [];
  for (const item of story.items.values()) {
    if (!item.where) continue;
    const time = story.times.get(item.id)!;
    if (!bounded(time)) continue;
    if (item.kind === "happening")
      for (const person of item.who ?? [])
        out.push({
          person,
          place: item.where,
          ...time,
          span: !!item.when?.span,
          source: "happening",
          id: item.id,
        });
    if (item.kind === "claim") {
      const people = item.who ?? (item.speaker ? [item.speaker] : []);
      for (const person of new Set([...people, ...(item.saw ?? [])]))
        out.push({
          person,
          place: item.where,
          ...time,
          span: staysFor(item),
          source: "claim",
          id: item.id,
          by: item.speaker,
        });
    }
  }
  for (const scene of story.scenes) {
    if (!scene.place || !bounded(scene.time)) continue;
    for (const person of scene.present)
      out.push({
        person,
        place: scene.place,
        ...scene.time,
        span: false,
        source: "scene",
        id: scene.key,
      });
  }
  return out;
}

/* ── The road between ──────────────────────────────────────────────────── */

const roads = new WeakMap<Story, Map<string, Map<string, number>>>();

/** Shortest filed way between two places in minutes; undefined when unfiled. */
export function travelBetween(
  story: Story,
  a: string,
  b: string,
): number | undefined {
  if (a === b) return 0;
  let known = roads.get(story);
  if (!known) roads.set(story, (known = new Map()));
  let from = known.get(a);
  if (!from) {
    const ways = new Map<string, [string, number][]>();
    const way = (x: string, y: string, minutes: number) => {
      ways.set(x, [...(ways.get(x) ?? []), [y, minutes]]);
      ways.set(y, [...(ways.get(y) ?? []), [x, minutes]]);
    };
    for (const road of story.file.travel) way(road.a, road.b, road.minutes);
    // A room is as far from anywhere as its house is.
    for (const profile of story.file.profiles)
      if (profile.within) way(profile.id, profile.within, 0);
    from = new Map([[a, 0]]);
    const open = [a];
    while (open.length) {
      open.sort((x, y) => from!.get(x)! - from!.get(y)!);
      const at = open.shift()!;
      for (const [next, minutes] of ways.get(at) ?? []) {
        const total = from.get(at)! + minutes;
        if (total < (from.get(next) ?? Infinity)) {
          from.set(next, total);
          open.push(next);
        }
      }
    }
    known.set(a, from);
  }
  return from.get(b);
}

export type Holds = "yes" | "no" | "perhaps";

export interface Meeting {
  holds: Holds;
  /** Minutes between the two places, when filed. */
  road?: number;
  /** How far short the time between them falls. */
  short: number;
}

/** Whether one person can have been in both places. */
export function canBoth(story: Story, a: Placement, b: Placement): Meeting {
  if (isSamePlace(story, a.place, b.place)) return { holds: "yes", short: 0 };
  const road = travelBetween(story, a.place, b.place);
  // Two places are never no distance apart, even when nobody filed the road.
  const need = Math.max(1, road ?? 1);
  let most: number;
  let least: number;
  if (a.span && b.span) {
    most = Math.max(b.lo - a.hi, a.lo - b.hi);
    least = most;
  } else if (a.span || b.span) {
    const [stay, visit] = a.span ? [a, b] : [b, a];
    most = Math.max(stay.lo - visit.lo, visit.hi - stay.hi);
    least = Math.max(stay.lo - visit.hi, visit.lo - stay.hi);
  } else {
    most = Math.max(b.hi - a.lo, a.hi - b.lo);
    least = Math.max(b.lo - a.hi, a.lo - b.hi);
  }
  const shape = road === undefined ? {} : { road };
  if (most < need) return { ...shape, holds: "no", short: need - most };
  if (least < need || (road === undefined && least < 180))
    return { ...shape, holds: "perhaps", short: Math.max(0, need - least) };
  return { ...shape, holds: "yes", short: 0 };
}

export interface Conflict {
  person: string;
  a: Placement;
  b: Placement;
  meeting: Meeting;
}

const conflicts = new WeakMap<Story, Conflict[]>();

/** Pairs that leave no way for both to be so, the worst for each later one. */
export function conflictsOf(story: Story): Conflict[] {
  const known = conflicts.get(story) ?? findConflicts(story);
  conflicts.set(story, known);
  return known;
}

function findConflicts(story: Story): Conflict[] {
  const byPerson = new Map<string, Placement[]>();
  for (const p of placementsOf(story))
    byPerson.set(p.person, [...(byPerson.get(p.person) ?? []), p]);
  const worst = new Map<string, Conflict>();
  for (const [person, all] of byPerson) {
    all.sort((x, y) => x.lo - y.lo || x.hi - y.hi);
    all.forEach((b, i) => {
      for (const a of all.slice(0, i)) {
        if (a.id === b.id) continue;
        const meeting = canBoth(story, a, b);
        if (meeting.holds !== "no") continue;
        // Claims are compared one by one; the truth once per arrival.
        const claims = [a, b].filter((p) => p.source === "claim");
        const key = claims.length
          ? `${person}:${[a.id, b.id].sort().join(":")}`
          : `${person}:${b.id}`;
        const known = worst.get(key);
        if (!known || meeting.short > known.meeting.short)
          worst.set(key, { person, a, b, meeting });
      }
    });
  }
  return [...worst.values()];
}

/** What gives a claim away, from what is filed as true. */
export function brokenBy(story: Story, claim: string): Conflict[] {
  return conflictsOf(story).filter(
    ({ a, b }) =>
      (a.id === claim && b.source !== "claim") ||
      (b.id === claim && a.source !== "claim"),
  );
}

/* ── Who had the opportunity ───────────────────────────────────────────── */

export interface Opportunity {
  person: string;
  /** there: filed as there. could: nothing filed prevents it. */
  stands: "there" | "could" | "could not" | "not known";
  /** What settles it, or comes nearest to. */
  because?: Placement;
  /** Only their own word, or somebody else's, keeps them away. */
  word?: Placement;
}

const NEAR = 6 * 60;

/** For a happening with a place and a time: who could have been there. */
export function opportunityFor(story: Story, id: string): Opportunity[] {
  const item = story.items.get(id);
  const time = story.times.get(id);
  if (!item?.where || !time || !bounded(time)) return [];
  const all = placementsOf(story);
  return peopleOf(story).map(({ id: person }) => {
    const here: Placement = {
      person,
      place: item.where!,
      ...time,
      span: !!item.when?.span,
      source: "happening",
      id,
    };
    if (item.who?.includes(person))
      return { person, stands: "there", because: here };
    const mine = all.filter((p) => p.person === person && p.id !== id);
    const said = mine.find(
      (p) =>
        p.source === "claim" &&
        story.items.get(p.id)?.truth !== "false" &&
        canBoth(story, p, here).holds === "no",
    );
    const word = said ? { word: said } : {};
    const filed = mine
      .filter((p) => p.source !== "claim")
      .map((p) => ({
        p,
        meeting: canBoth(story, p, here),
        gap: Math.max(0, p.lo - here.hi, here.lo - p.hi),
      }))
      .sort((a, b) => a.gap - b.gap);
    const never = filed.find(({ meeting }) => meeting.holds === "no");
    if (never)
      return { person, stands: "could not", because: never.p, ...word };
    const nearest = filed[0];
    if (!nearest || nearest.gap > NEAR)
      return { person, stands: "not known", ...word };
    return {
      person,
      stands:
        nearest.gap === 0 && isSamePlace(story, nearest.p.place, here.place)
          ? "there"
          : nearest.meeting.road === undefined &&
              nearest.meeting.holds !== "yes"
            ? "not known"
            : "could",
      because: nearest.p,
      ...word,
    };
  });
}

/** Everybody's place at one minute: what is filed, and what is said. */
export function placesAt(
  story: Story,
  minute: number,
): Map<string, { filed?: Placement; said?: Placement }> {
  const out = new Map<string, { filed?: Placement; said?: Placement }>();
  const width = (p: Placement) => p.hi - p.lo;
  for (const p of placementsOf(story)) {
    if (minute < p.lo - 1 || minute > p.hi + 1) continue;
    const entry = out.get(p.person) ?? {};
    const slot = p.source === "claim" ? "said" : "filed";
    // The narrowest time is the best known.
    if (!entry[slot] || width(p) < width(entry[slot]!)) entry[slot] = p;
    out.set(p.person, entry);
  }
  return out;
}

/** The first passage a reader could learn a placement from. */
export function toldAt(
  story: Story,
  p: Placement,
): PlacedTelling | number | null {
  if (p.source === "scene")
    return story.scenes.find((s) => s.key === p.id)?.start ?? null;
  return toldIn(story, p.id).find((t) => t.telling.how !== "hides") ?? null;
}
