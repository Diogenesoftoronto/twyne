/**
 * What each lens lays between the two rulers. Pure rows, in the order the wall
 * sets them; the drawing only has to turn a minute or a word count into a
 * place on the line.
 */
import { restsOn } from "./causes";
import { learningsOf, type KnownBy, type Learning } from "./knowledge";
import { usesOf, type LawUse } from "./laws";
import {
  isTimed,
  moment,
  peopleOf,
  toldIn,
  type PlacedTelling,
  type Story,
} from "./model";
import { findMentions, type StoryName } from "./names";
import type { StoryLens, StoryQuery } from "./queries";
import type { ClockScale } from "./scale";
import { standingAt, type AnswerTrack } from "./suspicion";
import type { StoryItem } from "./types";
import {
  canBoth,
  conflictsOf,
  placementsOf,
  type Conflict,
  type Meeting,
  type Placement,
} from "./whereabouts";

/** Queries by the things they are about, for one lens or for all. */
export function queriesByItem(
  queries: readonly StoryQuery[],
  lens?: StoryLens,
): Map<string, StoryQuery[]> {
  const out = new Map<string, StoryQuery[]>();
  for (const query of queries) {
    if (query.meant || (lens && query.lens !== lens)) continue;
    for (const id of query.items) out.set(id, [...(out.get(id) ?? []), query]);
  }
  return out;
}

/* ── Threads ───────────────────────────────────────────────────────────── */

export interface ThreadRow {
  item: StoryItem;
  marks: PlacedTelling[];
  /** Words read at its first passage and where it comes out. */
  from: number;
  to: number;
  /** The end that is missing. */
  loose?: "start" | "end";
  queries: StoryQuery[];
}

/** Whatever is laid down in one place to matter in another. */
export function threadRows(
  story: Story,
  queries: readonly StoryQuery[],
): { rows: ThreadRow[]; untold: StoryItem[] } {
  const asked = queriesByItem(queries, "threads");
  const rows: ThreadRow[] = [];
  const untold: StoryItem[] = [];
  for (const item of story.items.values()) {
    if (item.kind === "law" || item.kind === "fact") continue;
    const marks = toldIn(story, item.id);
    if (!marks.length) {
      untold.push(item);
      continue;
    }
    const paid = [...marks].reverse().find((t) => t.telling.how === "pays");
    const threaded =
      item.kind !== "happening" ||
      marks.some((t) =>
        ["hints", "hides", "pays", "uses"].includes(t.telling.how),
      );
    if (!threaded) continue;
    const from = marks[0].at;
    const owed =
      item.kind === "clue" ||
      (item.kind === "claim" && item.truth === "false") ||
      marks.every(
        (t) => t.telling.how === "hides" || t.telling.how === "hints",
      );
    rows.push({
      item,
      marks,
      from,
      to: paid ? paid.at : owed ? story.words : marks[marks.length - 1].at,
      loose:
        paid && marks[0].telling.how === "pays"
          ? "start"
          : !paid && owed
            ? "end"
            : undefined,
      queries: asked.get(item.id) ?? [],
    });
  }
  const weight = (row: ThreadRow) =>
    row.queries.reduce((n, q) => Math.max(n, q.weight), 0);
  return {
    rows: rows.sort((a, b) => weight(b) - weight(a) || a.from - b.from),
    untold,
  };
}

/* ── Who knows ─────────────────────────────────────────────────────────── */

export interface KnowMark {
  /** Null is the reader. */
  person: string | null;
  at: number;
  by: KnownBy | "acts" | "reader";
  telling?: PlacedTelling;
  /** Acts on it with nothing filed that lets them. */
  early?: boolean;
}
export interface KnowRow {
  item: StoryItem;
  marks: KnowMark[];
  queries: StoryQuery[];
}

/** Where in the telling somebody has come to know a thing. */
function heldFrom(story: Story, learning: Learning): number {
  if (learning.at) return learning.at.at;
  if (!isTimed(learning.time)) return 0;
  const at = moment(learning.time)!;
  // Before the first scene that has a time: they bring it with them.
  const after = story.scenes.find(
    (s) => isTimed(s.time) && moment(s.time)! >= at,
  );
  return after?.start ?? story.words;
}

export function knowRows(
  story: Story,
  queries: readonly StoryQuery[],
  person?: string,
): KnowRow[] {
  const asked = queriesByItem(queries, "knows");
  const people = peopleOf(story);
  const rows: KnowRow[] = [];
  for (const item of story.items.values()) {
    if (item.kind === "law") continue;
    const marks: KnowMark[] = [];
    for (const who of people) {
      const ways = learningsOf(story, who.id, item.id);
      if (!ways.length) continue;
      const [first] = ways
        .map((learning) => ({ learning, at: heldFrom(story, learning) }))
        .sort((a, b) => a.at - b.at);
      marks.push({
        person: who.id,
        at: first.at,
        by: first.learning.by,
        telling: first.learning.at,
      });
    }
    const told = toldIn(story, item.id);
    const early = asked.get(item.id) ?? [];
    for (const t of told)
      if (t.telling.how === "uses")
        for (const id of t.telling.who ?? [])
          marks.push({
            person: id,
            at: t.at,
            by: "acts",
            telling: t,
            early: early.some((q) => q.passages[0] === t),
          });
    const reader = told.find((t) => t.telling.how !== "hides");
    if (reader)
      marks.push({
        person: null,
        at: reader.at,
        by: "reader",
        telling: reader,
      });
    const others = marks.filter((m) => m.person !== null);
    if (!others.length) continue;
    if (person && !others.some((m) => m.person === person)) continue;
    rows.push({
      item,
      marks: marks.sort((a, b) => a.at - b.at),
      queries: early,
    });
  }
  return rows.sort(
    (a, b) =>
      Number(b.queries.length > 0) - Number(a.queries.length > 0) ||
      a.marks[0].at - b.marks[0].at,
  );
}

/* ── What the reader suspects ──────────────────────────────────────────── */

export interface SuspicionStep {
  from: number;
  to: number;
  stands: boolean;
  points: number;
}

/** How one answer stands, stretch by stretch, up to where it is settled. */
export function stepsOf(track: AnswerTrack, end: number): SuspicionStep[] {
  const turns = [
    ...new Set([
      0,
      ...track.weights
        .flatMap((w) => [w.from, w.until])
        .filter((at) => at > 0 && at < end),
    ]),
  ].sort((a, b) => a - b);
  const out: SuspicionStep[] = [];
  turns.forEach((from, i) => {
    const now = standingAt(track, from);
    const last = out[out.length - 1];
    const to = turns[i + 1] ?? end;
    if (last && last.stands === now.stands && last.points === now.points)
      last.to = to;
    else out.push({ from, to, ...now });
  });
  return out;
}

/* ── Because, therefore ────────────────────────────────────────────────── */

export interface CauseRow {
  id: string;
  depth: number;
  /** The cause it is set under, and the others it also has. */
  via?: string;
  also: string[];
}

/** Every happening once, under the latest thing that brought it about. */
export function cascade(story: Story): CauseRow[] {
  const ids = [...story.order, ...story.undated];
  const rank = new Map(ids.map((id, i) => [id, i]));
  const under = new Map<string, string[]>();
  const roots: string[] = [];
  const causes = (id: string) =>
    restsOn(story, id)
      .filter((c) => rank.has(c))
      .sort((a, b) => rank.get(b)! - rank.get(a)!);
  for (const id of ids) {
    const via = causes(id).find((c) => rank.get(c)! < rank.get(id)!);
    if (via) under.set(via, [...(under.get(via) ?? []), id]);
    else roots.push(id);
  }
  const out: CauseRow[] = [];
  const walk = (id: string, depth: number, via?: string) => {
    out.push({ id, depth, via, also: causes(id).filter((c) => c !== via) });
    for (const next of under.get(id) ?? []) walk(next, depth + 1, id);
  };
  roots.forEach((id) => walk(id, 0));
  return out;
}

/* ── Laws ──────────────────────────────────────────────────────────────── */

export interface LawRow {
  law: StoryItem;
  told: PlacedTelling[];
  uses: LawUse[];
  queries: StoryQuery[];
}
export function lawRows(
  story: Story,
  queries: readonly StoryQuery[],
): LawRow[] {
  const asked = queriesByItem(queries, "laws");
  return [...story.items.values()]
    .filter((item) => item.kind === "law")
    .map((law) => ({
      law,
      told: toldIn(story, law.id),
      uses: usesOf(story, law),
      queries: asked.get(law.id) ?? [],
    }));
}

/* ── People, places and things ─────────────────────────────────────────── */

const counted = new WeakMap<object, Map<string, Map<string, number>>>();

/** How often each name is said in each scene; kept per chapter and list. */
export function saidIn(story: Story): Map<string, number>[] {
  const names = [...story.names.values()];
  const stamp = names.map((n) => `${n.id}${n.updatedAt}${n.name}`).join("|");
  return story.scenes.map((scene) => {
    const chapter = story.chapters[scene.chapter];
    let known = counted.get(chapter);
    if (!known) counted.set(chapter, (known = new Map()));
    const key = `${scene.from}-${scene.to}-${stamp}`;
    let count = known.get(key);
    if (!count) {
      if (known.size > 400) known.clear();
      count = new Map();
      for (const m of findMentions(
        chapter.text.slice(scene.from, scene.to),
        names,
      ))
        count.set(m.id, (count.get(m.id) ?? 0) + 1);
      known.set(key, count);
    }
    return count;
  });
}

export interface NameRow {
  name: StoryName;
  /** Per scene: 2 is there, 1 only spoken of, 0 neither. */
  scenes: (0 | 1 | 2)[];
  times: number;
  facts: StoryItem[];
  queries: StoryQuery[];
}

export function nameRows(
  story: Story,
  queries: readonly StoryQuery[],
): NameRow[] {
  const said = saidIn(story);
  const facts = new Map<string, StoryItem[]>();
  for (const item of story.items.values())
    if (item.kind === "fact" && item.about)
      facts.set(item.about, [...(facts.get(item.about) ?? []), item]);
  const asked = queriesByItem(queries, "people");
  const rank = { person: 0, place: 1, thing: 2 };
  return [...story.names.values()]
    .map((name): NameRow => {
      const own = facts.get(name.id) ?? [];
      return {
        name,
        scenes: story.scenes.map((s, i) =>
          s.present.includes(name.id) || s.place === name.id
            ? 2
            : said[i].has(name.id)
              ? 1
              : 0,
        ),
        times: said.reduce((n, c) => n + (c.get(name.id) ?? 0), 0),
        facts: own,
        queries: [...new Set(own.flatMap((f) => asked.get(f.id) ?? []))],
      };
    })
    .sort(
      (a, b) =>
        rank[a.name.kind] - rank[b.name.kind] ||
        b.queries.length - a.queries.length ||
        b.times - a.times,
    );
}

/* ── Whereabouts ───────────────────────────────────────────────────────── */

export interface Knot {
  key: string;
  placement: Placement;
  /** Only their word for it. */
  claimed: boolean;
  x: number;
  x0: number;
  x1: number;
  y: number;
}
export interface Link {
  key: string;
  person: string;
  from: Knot;
  to: Knot;
  claimed: boolean;
  /** The place that makes the arrival impossible, which may lie further back. */
  since: Placement;
  meeting: Meeting;
}
export interface PlaceBand {
  place: string;
  within: boolean;
  y0: number;
  y1: number;
}
export interface StrandLayout {
  bands: PlaceBand[];
  knots: Knot[];
  links: Link[];
  height: number;
}

const LANE = 24;
const PAD = 9;

/** People as strands through the places, against the clock. */
export function strandLayout(
  story: Story,
  scale: ClockScale,
  people: readonly string[],
): StrandLayout {
  const chosen = new Set(people);
  const filed = placementsOf(story).filter((p) => chosen.has(p.person));
  // A scene says no more than a happening of the same hour in the same place.
  const all = filed.filter(
    (p) =>
      p.source !== "scene" ||
      !filed.some(
        (o) =>
          o.source === "happening" &&
          o.person === p.person &&
          o.place === p.place &&
          o.lo <= p.hi &&
          o.hi >= p.lo,
      ),
  );
  const order: string[] = [];
  const top = (place: string): string => {
    const seen = new Set<string>();
    let at = place;
    while (!seen.has(at)) {
      seen.add(at);
      const up = story.profiles.get(at)?.within;
      if (!up) break;
      at = up;
    }
    return at;
  };
  const used = [...new Set(all.map((p) => p.place))];
  for (const house of [...new Set(used.map(top))])
    order.push(
      ...used
        .filter((p) => top(p) === house)
        .sort((a, b) => Number(b === house) - Number(a === house)),
    );

  const made = all.flatMap((placement): Knot[] => {
    const mark = scale.mark({ lo: placement.lo, hi: placement.hi });
    if (!mark) return [];
    const claimed = placement.source === "claim";
    const wide = placement.span || mark.x1 - mark.x0 > 8;
    return [
      {
        key: `${placement.person}:${placement.id}:${placement.place}`,
        placement,
        claimed,
        x: mark.x,
        x0: wide ? mark.x0 : mark.x,
        x1: wide ? mark.x1 : mark.x,
        y: 0,
      },
    ];
  });

  const bands: PlaceBand[] = [];
  let y = 0;
  for (const place of order) {
    const lanes: { person: string; claimed: boolean; end: number }[] = [];
    const here = made
      .filter((k) => k.placement.place === place)
      .sort((a, b) => a.x0 - b.x0);
    const laneOf = new Map<Knot, number>();
    for (const knot of here) {
      const { person } = knot.placement;
      const start = knot.x0 - 30;
      let lane = lanes.findIndex(
        (l) =>
          l.person === person &&
          l.claimed === knot.claimed &&
          l.end <= knot.x0 + 2,
      );
      if (lane < 0) lane = lanes.findIndex((l) => l.end <= start);
      if (lane < 0) lane = lanes.push({ person, claimed: false, end: 0 }) - 1;
      lanes[lane] = { person, claimed: knot.claimed, end: knot.x1 };
      laneOf.set(knot, lane);
    }
    const height = Math.max(1, lanes.length) * LANE + PAD * 2;
    for (const knot of here)
      knot.y = y + PAD + LANE / 2 + laneOf.get(knot)! * LANE;
    bands.push({
      place,
      within: top(place) !== place && order.includes(top(place)),
      y0: y,
      y1: y + height,
    });
    y += height;
  }

  // The arrivals that cannot be, each with the place that makes it so.
  const into = new Map<string, Conflict>();
  for (const wrong of conflictsOf(story)) {
    const claims = [wrong.a, wrong.b].filter(
      (p) => p.source === "claim",
    ).length;
    if (claims !== 1)
      into.set(`${wrong.person}:${claims === 2}:${wrong.b.id}`, wrong);
  }
  const links: Link[] = [];
  for (const person of people)
    for (const claimed of [false, true]) {
      const own = made
        .filter((k) => k.placement.person === person && k.claimed === claimed)
        .sort(
          (a, b) =>
            a.placement.lo + a.placement.hi - b.placement.lo - b.placement.hi,
        );
      own.slice(1).forEach((to, i) => {
        const from = own[i];
        const wrong = into.get(`${person}:${claimed}:${to.placement.id}`);
        links.push({
          key: `${from.key}>${to.key}`,
          person,
          from,
          to,
          claimed,
          since: wrong?.a ?? from.placement,
          meeting:
            wrong?.meeting ?? canBoth(story, from.placement, to.placement),
        });
      });
    }
  return { bands, knots: made, links, height: y };
}

/** Where a word fits on a line of marks without covering one or leaving it. */
export function tagSpot(
  marks: readonly number[],
  wide: number,
  width: number,
): { x: number; side: "after" | "before" } | null {
  const xs = [...marks].sort((a, b) => a - b);
  const need = wide + 24;
  if (!xs.length) return null;
  if (xs[xs.length - 1] + need <= width)
    return { x: xs[xs.length - 1], side: "after" };
  if (xs[0] >= need) return { x: xs[0], side: "before" };
  const gaps = xs.slice(1).map((x, i) => x - xs[i]);
  const widest = gaps.indexOf(Math.max(...gaps));
  return gaps[widest] >= need ? { x: xs[widest], side: "after" } : null;
}

/** How far each mark on a line can be reached, when they crowd each other. */
export interface Reach {
  /** Levels above the line, for marks at the same spot. */
  lift: number;
  left: number;
  right: number;
}
export function reachOf(
  xs: readonly number[],
  most: number,
  same = 3,
): Reach[] {
  const order = xs.map((_, i) => i).sort((a, b) => xs[a] - xs[b] || a - b);
  const piles: number[][] = [];
  for (const i of order) {
    const pile = piles[piles.length - 1];
    if (pile && xs[i] - xs[pile[0]] < same) pile.push(i);
    else piles.push([i]);
  }
  const out: Reach[] = [];
  piles.forEach((pile, p) => {
    const half = (a: number[] | undefined, b: number[] | undefined) =>
      a && b ? Math.min(most, (xs[b[0]] - xs[a[0]]) / 2) : most;
    const left = half(piles[p - 1], pile);
    const right = half(pile, piles[p + 1]);
    pile.forEach((i, lift) => (out[i] = { lift, left, right }));
  });
  return out;
}

/** The fewest things that were taken out and set down elsewhere to get from one order to the other. */
export function carriedIn(
  before: readonly string[],
  after: readonly string[],
): Set<string> {
  const place = new Map(before.map((key, i) => [key, i]));
  const run = after.map((key) => place.get(key) ?? -1);
  const best = run.map(() => 1);
  const from = run.map(() => -1);
  let end = -1;
  for (let i = 0; i < run.length; i++) {
    if (run[i] < 0) continue;
    for (let j = 0; j < i; j++)
      if (run[j] >= 0 && run[j] < run[i] && best[j] >= best[i]) {
        best[i] = best[j] + 1;
        from[i] = j;
      }
    if (end < 0 || best[i] > best[end]) end = i;
  }
  const kept = new Set<string>();
  for (let i = end; i >= 0; i = from[i]) kept.add(after[i]);
  return new Set(after.filter((key) => !kept.has(key)));
}

export interface Box {
  x: number;
  y: number;
  wide: number;
  high: number;
}

/** Where a few words can stand beside a point without covering anything set down. */
export function besidePoint(
  point: { x: number; y: number },
  size: { wide: number; high: number },
  taken: readonly Box[],
  width: number,
): Box {
  const { wide, high } = size;
  const right = point.x + 9;
  const left = point.x - 9 - wide;
  const spots = [0, 1, -1, 2, -2, 3, -3].flatMap((step) =>
    [right, left].map((x) => ({
      x,
      y: point.y - high / 2 + step * high,
      wide,
      high,
    })),
  );
  const over = (a: Box) =>
    taken.reduce((n, b) => {
      const x = Math.min(a.x + a.wide, b.x + b.wide) - Math.max(a.x, b.x);
      const y = Math.min(a.y + a.high, b.y + b.high) - Math.max(a.y, b.y);
      return n + (x > 0 && y > 0 ? x * y : 0);
    }, 0);
  let best: Box | undefined;
  let least = Infinity;
  for (const spot of spots) {
    if (spot.x < 0 || spot.x + wide > width || spot.y < 0) continue;
    const covers = over(spot);
    if (covers < least) [best, least] = [spot, covers];
    if (!covers) break;
  }
  return best ?? spots[0];
}

/** Who a clock is worth drawing for: whoever is claimed about, or caught out. */
export function clockPeople(
  story: Story,
  queries: readonly StoryQuery[],
  most = 6,
): string[] {
  const score = new Map<string, number>();
  const add = (id: string, n: number) =>
    score.set(id, (score.get(id) ?? 0) + n);
  for (const p of placementsOf(story))
    add(p.person, p.source === "claim" ? 3 : 1);
  for (const query of queries)
    if (query.lens === "whereabouts" && !query.meant)
      for (const id of query.items)
        for (const who of story.items.get(id)?.who ?? []) add(who, 6);
  for (const question of story.file.questions)
    for (const answer of question.answers) if (answer.who) add(answer.who, 4);
  return [...score]
    .sort((a, b) => b[1] - a[1])
    .slice(0, most)
    .map(([id]) => id);
}

/* ── Labels standing over a line ───────────────────────────────────────── */

export interface Flag {
  lane: number;
  /** It hangs to the left of its stem. */
  left: boolean;
}

const BETWEEN = 10;

/**
 * Set as many labels over a line as fit, each on a stem, without a label
 * lying on another or a stem running through one. The rest go without: their
 * mark is still on the line.
 */
export function setFlags(
  marks: readonly { x: number; wide: number; rank: number }[],
  lanes: number,
  width: number,
): (Flag | null)[] {
  const laid: { x0: number; x1: number }[][] = Array.from(
    { length: lanes },
    () => [],
  );
  const stems: { x: number; lane: number }[] = [];
  const out: (Flag | null)[] = marks.map(() => null);
  const order = marks
    .map((_, i) => i)
    .sort((a, b) => marks[b].rank - marks[a].rank || marks[a].x - marks[b].x);
  const fits = (x: number, x0: number, x1: number, lane: number) =>
    x0 >= 0 &&
    x1 <= width &&
    !laid[lane].some((o) => x0 < o.x1 + BETWEEN && o.x0 < x1 + BETWEEN) &&
    !laid
      .slice(0, lane)
      .some((row) => row.some((o) => x > o.x0 - 3 && x < o.x1 + 3)) &&
    !stems.some((s) => s.lane > lane && s.x > x0 - 3 && s.x < x1 + 3);
  for (const i of order) {
    const { x, wide } = marks[i];
    search: for (let lane = 0; lane < lanes; lane++)
      for (const left of [false, true]) {
        const x0 = left ? x - wide : x;
        if (!fits(x, x0, x0 + wide, lane)) continue;
        laid[lane].push({ x0, x1: x0 + wide });
        stems.push({ x, lane });
        out[i] = { lane, left };
        break search;
      }
  }
  return out;
}
