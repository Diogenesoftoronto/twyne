/**
 * The wall's two rulers.
 *
 * The clock runs through whatever happened. The empty days between are folded
 * away with a break, and hours in which nothing begins or ends are set closer,
 * so one crowded night and a morning ten years before can share a line. The book runs
 * through the telling, each scene as wide as it is long.
 */
import { moment, type Bounds, type Story } from "./model";
import {
  DAY,
  dayOf,
  minuteOfDay,
  sayAround,
  sayClock,
  sayDay,
  startOfDay,
} from "./time";

/* ── The clock ─────────────────────────────────────────────────────────── */

export interface ClockTick {
  x: number;
  at: number;
  label?: string;
}
export interface ClockBand {
  id: string;
  /** Hours to scale, or days and years merely in order. */
  kind: "hours" | "dates";
  from: number;
  to: number;
  x0: number;
  x1: number;
  label: string;
  short: string;
  /** Same day as the band before: the label is not said again. */
  goesOn: boolean;
  /** Too narrow to read; press to open it. */
  folded: boolean;
  ticks: ClockTick[];
}
export interface ClockMark {
  /** Where to set the mark. */
  x: number;
  /** How far the words leave it open. */
  x0: number;
  x1: number;
  vague: boolean;
}
export interface ClockScale {
  width: number;
  bands: ClockBand[];
  x(minute: number): number;
  mark(bounds: Bounds): ClockMark | null;
  /** The minute under a point, for dragging. */
  at(x: number): number;
  bandAt(x: number): ClockBand | undefined;
}

export interface ClockOptions {
  width: number;
  day1?: string;
  /** A band to give room to; the others close up. */
  open?: string;
}

/** The small hours still belong to the evening before. */
const DAWN = 300;
export const nightOf = (minute: number) => dayOf(minute - DAWN);

const HOUR_WIDE = 46;
const HOUR_WIDEST = 132;
const SLOT_WIDE = 74;
const SLOT_WIDEST = 128;
const LEAST = 22;
const BREAK = 16;

interface Knot {
  at: number;
  label?: string;
  /** Share of the band's width, 0 to 1. */
  u: number;
}
interface Draft {
  kind: "hours" | "dates";
  from: number;
  to: number;
  day?: number;
  knots: Knot[];
  slots: number;
  /** Minutes it is drawn as long as, once the quiet ones are set closer. */
  paced: number;
}

/** Said within this, a time is worth drawing to scale. */
const EXACT = 120;
function pacing(from: number, to: number, edges: readonly number[]) {
  const stops = [...new Set([from, ...edges, to])]
    .filter((at) => at >= from && at <= to)
    .sort((a, b) => a - b);
  let paced = 0;
  const marks = stops.map((at, i) => {
    const gap = i ? at - stops[i - 1] : 0;
    // Five minutes can be told apart, and ten hours are not ten times one.
    if (i) paced += 10 + 6.5 * Math.sqrt(gap);
    return { at, paced };
  });
  const knots: Knot[] = marks.map((m) => ({
    at: m.at,
    u: m.paced / (paced || 1),
  }));
  return { knots, paced };
}

/** Said to the hour, and if so between which minutes it needs to be drawn. */
function hoursOf({ lo, hi }: Bounds): [number, number] | null {
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return null;
  if (hi - lo >= DAY - 1) return null;
  // "Before supper" starts with the day and "after ten" runs out with the
  // night; only the end that was said has to be on the line.
  if (minuteOfDay(lo) === 0 && hi - lo > 180) return [hi - 60, hi];
  if (hi - lo > 180 && minuteOfDay(hi) === DAWN) return [lo, lo + 60];
  return [lo, hi];
}

export function clockScale(
  marks: readonly Bounds[],
  options: ClockOptions,
): ClockScale {
  const { width, day1 } = options;
  const runs = new Map<number, [number, number][]>();
  const dates = new Map<number, Bounds>();
  for (const bounds of marks) {
    const hours = hoursOf(bounds);
    if (hours) {
      const day = nightOf((hours[0] + hours[1]) / 2);
      runs.set(day, [...(runs.get(day) ?? []), hours]);
    } else {
      const at = moment(bounds);
      if (at !== null && !dates.has(at)) dates.set(at, bounds);
    }
  }

  const drafts: Draft[] = [];
  for (const [day, list] of runs) {
    const joined: [number, number][] = [];
    for (const [lo, hi] of list
      .map(([a, b]): [number, number] => [
        Math.floor((a - 20) / 30) * 30,
        Math.ceil((b + 20) / 30) * 30,
      ])
      .sort((a, b) => a[0] - b[0])) {
      const last = joined[joined.length - 1];
      if (last && lo - last[1] <= 90) last[1] = Math.max(last[1], hi);
      else joined.push([lo, hi]);
    }
    const edges = list.flatMap(([lo, hi]) =>
      hi - lo <= EXACT ? [lo, hi] : [],
    );
    for (const [from, to] of joined)
      drafts.push({
        kind: "hours",
        from,
        to,
        day,
        slots: 0,
        ...pacing(from, to, edges),
      });
  }
  drafts.sort((a, b) => a.from - b.from);

  // A whole day that already has hours on the line needs no slot of its own.
  const loose = [...dates.keys()]
    .filter((at) => !runs.has(dayOf(at)))
    .sort((a, b) => a - b);
  let group: number[] = [];
  const close = (before: number) => {
    if (!group.length) return;
    const list = group;
    group = [];
    drafts.push({
      kind: "dates",
      from: list[0],
      to: Math.min(list[list.length - 1] + 1, before),
      slots: list.length,
      paced: 0,
      knots: list.map((at, i) => {
        const { lo, hi } = dates.get(at)!;
        return {
          at,
          u: (i + 0.5) / list.length,
          label: sayAround(lo, hi, day1),
        };
      }),
    });
  };
  const edges = drafts.map((d) => d.from);
  for (const at of loose) {
    const last = group[group.length - 1];
    if (last !== undefined && edges.some((e) => e > last && e <= at))
      close(Infinity);
    group.push(at);
  }
  close(Infinity);
  drafts.sort((a, b) => a.knots[0].at - b.knots[0].at);

  /* Room for each, and what gives way when there is not enough. */
  const idOf = (d: Draft) =>
    `${d.kind === "hours" ? "h" : "d"}${Math.round(d.from)}`;
  const openId = options.open;
  const naturalOf = (d: Draft) =>
    d.kind === "hours"
      ? Math.max(56, (d.paced / 60) * HOUR_WIDE)
      : d.slots * SLOT_WIDE;
  const gapBefore = (list: Draft[], i: number) => (i ? BREAK : 0);
  let list = drafts;
  const room = () =>
    width - list.reduce((n, _, i) => n + gapBefore(list, i), 0);
  // More stretches than can be told apart: neighbours are folded together.
  while (
    list.length > 2 &&
    list.length * (LEAST + BREAK) > width * (openId ? 0.62 : 0.94)
  ) {
    const merged: Draft[] = [];
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      const b = list[i + 1];
      if (!b || idOf(a) === openId || idOf(b) === openId) {
        merged.push(a);
        continue;
      }
      merged.push({
        kind: "dates",
        from: a.from,
        to: b.to,
        slots: 1,
        paced: 0,
        knots: [
          { at: a.from, u: 0.04 },
          { at: b.to, u: 0.96 },
        ],
      });
      i++;
    }
    if (merged.length === list.length) break;
    list = merged;
  }

  const natural = list.map(naturalOf);
  const least = list.map((d, i) => Math.min(LEAST, natural[i]));
  const space = Math.max(1, room());
  const opened = list.findIndex((d) => idOf(d) === openId);
  if (opened >= 0 && list.length > 1)
    natural[opened] = Math.max(
      Math.min(natural[opened] * 2.4, space * 0.72),
      Math.min(natural[opened], space * 0.72),
    );
  const total = natural.reduce((n, w) => n + w, 0);
  let widths: number[];
  if (total > space) {
    // The open one keeps its room; the others share what is left.
    const kept = opened >= 0 ? Math.min(natural[opened], space * 0.72) : 0;
    const others = list.map((_, i) => i).filter((i) => i !== opened);
    const low = others.reduce((n, i) => n + least[i], 0);
    const high = others.reduce((n, i) => n + natural[i], 0);
    const left = space - kept;
    const t =
      high > low ? Math.max(0, Math.min(1, (left - low) / (high - low))) : 0;
    widths = list.map((_, i) =>
      i === opened ? kept : least[i] + (natural[i] - least[i]) * t,
    );
    const over = widths.reduce((n, w) => n + w, 0);
    if (over > space) widths = widths.map((w) => (w * space) / over);
  } else {
    const most = list.map((d) =>
      d.kind === "hours"
        ? Math.max(120, (d.paced / 60) * HOUR_WIDEST)
        : d.slots * SLOT_WIDEST,
    );
    const extra = space - total;
    const wish = most.reduce((n, w, i) => n + Math.max(0, w - natural[i]), 0);
    const t = wish > 0 ? Math.min(1, extra / wish) : 0;
    widths = list.map(
      (_, i) => natural[i] + Math.max(0, most[i] - natural[i]) * t,
    );
  }

  let x = 0;
  let lastDay: number | undefined;
  const said: { x: number; wide: number }[] = [];
  /** Set a label under its tick, unless one is there already. */
  const say = (tick: ClockTick, label: string) => {
    const wide = label.length * 5.4 + 8;
    if (said.some((s) => Math.abs(s.x - tick.x) < (s.wide + wide) / 2)) return;
    said.push({ x: tick.x, wide });
    tick.label = label;
  };
  const placed = list.map((d, i) => {
    x += gapBefore(list, i);
    const x0 = x;
    x += widths[i];
    const goesOn = d.day !== undefined && d.day === lastDay;
    lastDay = d.day;
    const folded = widths[i] < Math.min(natural[i] * 0.55, 52);
    const first = d.day ?? dayOf(d.knots[0].at);
    const last = dayOf(d.to - 1);
    const sayBand = (short: boolean) =>
      d.kind === "dates"
        ? d.knots.length === 1
          ? d.knots[0].label!
          : `${d.knots[0].label ?? sayDay(first, day1, true)} to ${d.knots[d.knots.length - 1].label ?? sayDay(last, day1, true)}`
        : sayDay(first, day1, short);
    const band: ClockBand = {
      id: idOf(d),
      kind: d.kind,
      from: d.from,
      to: d.to,
      x0,
      x1: x,
      label: sayBand(false),
      short: sayBand(true),
      goesOn,
      folded,
      ticks: [],
    };
    const inside = (at: number) => {
      const { knots } = d;
      if (at <= knots[0].at) return knots[0].u;
      for (let k = 1; k < knots.length; k++)
        if (at <= knots[k].at) {
          const a = knots[k - 1];
          const b = knots[k];
          return a.u + ((at - a.at) / (b.at - a.at || 1)) * (b.u - a.u);
        }
      return knots[knots.length - 1].u;
    };
    const xOf = (at: number) => x0 + inside(at) * (band.x1 - x0);
    if (d.kind === "hours") {
      for (let at = Math.ceil(d.from / 60) * 60; at <= d.to; at += 60)
        band.ticks.push({ at, x: xOf(at) });
      // Round hours are said first, and the others where they leave room.
      if (!folded)
        for (const round of [720, 360, 180, 60])
          for (const tick of band.ticks)
            if (!tick.label && minuteOfDay(tick.at) % round === 0)
              say(tick, sayClock(tick.at));
    } else if (d.slots > 1 || d.knots.length === 1) {
      for (const { at } of d.knots) band.ticks.push({ at, x: xOf(at) });
      const ends = [0, d.knots.length - 1];
      if (!folded)
        for (const i of new Set([...ends, ...d.knots.keys()]))
          if (d.knots[i].label) say(band.ticks[i], d.knots[i].label!);
    }
    return { band, draft: d, xOf };
  });

  const near = (minute: number) => {
    let best = placed[0];
    let distance = Infinity;
    for (const entry of placed) {
      const { from, to } = entry.band;
      const away =
        minute < from ? from - minute : minute > to ? minute - to : 0;
      if (away < distance) {
        best = entry;
        distance = away;
      }
      if (!away) break;
    }
    return best;
  };
  const xAt = (minute: number) =>
    placed.length ? near(minute).xOf(minute) : 0;
  const bands = placed.map((p) => p.band);
  const bandAt = (px: number) =>
    bands.find((b) => px >= b.x0 - BREAK / 2 && px < b.x1 + BREAK / 2) ??
    (px < 0 ? bands[0] : bands[bands.length - 1]);
  return {
    width: placed.length ? x : 0,
    bands,
    x: xAt,
    bandAt,
    mark(bounds) {
      const middle = moment(bounds);
      if (middle === null || !placed.length) return null;
      const hours = hoursOf(bounds);
      const vague = !hours || bounds.hi - bounds.lo > 45;
      const at = hours ? xAt((hours[0] + hours[1]) / 2) : xAt(middle);
      if (!vague)
        return { x: at, x0: xAt(bounds.lo), x1: xAt(bounds.hi), vague };
      const home = hours
        ? near((hours[0] + hours[1]) / 2)
        : (placed.find((p) => p.draft.day === dayOf(middle)) ?? near(middle));
      const clip = (px: number) =>
        Math.min(home.band.x1, Math.max(home.band.x0, px));
      // A whole day that has hours: anywhere along them.
      const x0 = clip(
        Number.isFinite(bounds.lo) ? xAt(bounds.lo) : home.band.x0,
      );
      const x1 = clip(
        Number.isFinite(bounds.hi) ? xAt(bounds.hi) : home.band.x1,
      );
      return { x: clip(at), x0: Math.min(x0, at), x1: Math.max(x1, at), vague };
    },
    at(px) {
      const band = bandAt(px);
      if (!band) return 0;
      const { draft } = placed[bands.indexOf(band)];
      const u = Math.min(
        1,
        Math.max(0, (px - band.x0) / (band.x1 - band.x0 || 1)),
      );
      const { knots } = draft;
      if (u <= knots[0].u) return knots[0].at;
      for (let k = 1; k < knots.length; k++)
        if (u <= knots[k].u) {
          const a = knots[k - 1];
          const b = knots[k];
          return a.at + ((u - a.u) / (b.u - a.u || 1)) * (b.at - a.at);
        }
      return knots[knots.length - 1].at;
    },
  };
}

/** A dragged minute, set to a step the eye can aim at. */
export function snapMinute(minute: number, band: ClockBand): number {
  if (band.kind === "dates") return startOfDay(dayOf(minute));
  const perMinute = (band.x1 - band.x0) / (band.to - band.from || 1);
  const step = perMinute >= 1 ? 5 : perMinute >= 0.4 ? 15 : 30;
  return Math.round(minute / step) * step;
}

/* ── The book ──────────────────────────────────────────────────────────── */

export interface BookCell {
  scene: number;
  x0: number;
  x1: number;
}
export interface BookPart {
  part: number;
  title: string;
  x0: number;
  x1: number;
  first: number;
  last: number;
}
export interface BookScale {
  width: number;
  cells: BookCell[];
  parts: BookPart[];
  /** Where a passage stands, by the words read before it. */
  x(at: number): number;
  at(x: number): number;
  sceneAt(x: number): number;
}

export function bookScale(
  story: Pick<Story, "scenes" | "parts" | "words">,
  options: { width: number; open?: number },
): BookScale {
  const { scenes } = story;
  const between = scenes.length > 60 ? 2 : 4;
  // Scenes of one chapter that still stand together, in the order told.
  const runs: { part: number; scenes: number[] }[] = [];
  for (const scene of scenes) {
    const last = runs[runs.length - 1];
    if (last?.part === scene.part) last.scenes.push(scene.index);
    else runs.push({ part: scene.part, scenes: [scene.index] });
  }
  const space = Math.max(
    1,
    options.width - between * Math.max(0, runs.length - 1),
  );
  const least = Math.min(6, space / Math.max(1, scenes.length));
  const inOpen = (i: number) =>
    options.open !== undefined && scenes[i].part === options.open;
  const openWords = scenes.reduce(
    (n, s) => n + (inOpen(s.index) ? s.words : 0),
    0,
  );
  const share = openWords
    ? Math.max(openWords / Math.max(1, story.words), 0.55)
    : 0;
  const weight = scenes.map((s) =>
    inOpen(s.index)
      ? (Math.max(1, s.words) / Math.max(1, openWords)) * share
      : (Math.max(1, s.words) / Math.max(1, story.words - openWords)) *
        (1 - share),
  );
  const sum = weight.reduce((n, w) => n + w, 0) || 1;
  const spare = Math.max(0, space - least * scenes.length);
  const cells: BookCell[] = [];
  const parts: BookPart[] = [];
  let x = 0;
  runs.forEach((run, i) => {
    if (i) x += between;
    const x0 = x;
    for (const index of run.scenes) {
      const wide = least + (weight[index] / sum) * spare;
      cells.push({ scene: index, x0: x, x1: x + wide });
      x += wide;
    }
    parts.push({
      part: run.part,
      title: story.parts[run.part]?.title || `Part ${run.part + 1}`,
      x0,
      x1: x,
      first: run.scenes[0],
      last: run.scenes[run.scenes.length - 1],
    });
  });
  const cellAt = (px: number) => {
    let lo = 0;
    let hi = cells.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (px > cells[mid].x1) lo = mid + 1;
      else hi = mid;
    }
    return cells[lo];
  };
  return {
    width: x,
    cells,
    parts,
    x(at) {
      if (!cells.length || Number.isNaN(at)) return Number.NaN;
      let index = scenes.findIndex((s) => at < s.start + s.words);
      if (index < 0) index = scenes.length - 1;
      const { start, words } = scenes[index];
      const { x0, x1 } = cells[index];
      const u = Math.min(1, Math.max(0, (at - start) / Math.max(1, words)));
      return x0 + u * (x1 - x0);
    },
    at(px) {
      const cell = cellAt(px);
      if (!cell) return 0;
      const { start, words } = scenes[cell.scene];
      const u = Math.min(
        1,
        Math.max(0, (px - cell.x0) / (cell.x1 - cell.x0 || 1)),
      );
      return Math.round(start + u * words);
    },
    sceneAt: (px) => cellAt(px)?.scene ?? 0,
  };
}
