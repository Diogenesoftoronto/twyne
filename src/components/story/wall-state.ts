/**
 * What the wall is showing. The rulers, the rows between them and the slip
 * share one of these; the story itself stays on the table and is read afresh
 * whenever `rev` rises.
 */
import { createContextId, noSerialize, type NoSerialize } from "@qwik.dev/core";
import {
  isTimed,
  moment,
  nameOf,
  peopleOf,
  sayList,
  type Bounds,
  type Story,
} from "../../utils/story/model";
import { setItem } from "../../utils/story/filing";
import {
  queriesOf,
  type QueryKind,
  type StoryLens,
  type StoryQuery,
} from "../../utils/story/queries";
import type { StoryNameKind } from "../../utils/story/names";
import {
  bookScale,
  clockScale,
  type BookScale,
  type ClockScale,
} from "../../utils/story/scale";
import { calendarFor, sayWhen } from "../../utils/story/time";
import {
  said,
  storyId,
  type StoryChange,
  type StoryItem,
  type StoryKind,
  type StoryWhen,
  type WhatIf,
} from "../../utils/story/types";
import { staysFor } from "../../utils/story/whereabouts";
import {
  isDated,
  keepWhatIf,
  orderOnly,
  OTHER_ORDER,
  partsOf,
  tryWhatIf,
  whatIfAnswer,
  whatIfWas,
  withChange,
  type Tried,
} from "../../utils/story/what-if";
import {
  cascade,
  knowRows,
  lawRows,
  nameRows,
  threadRows,
} from "../../utils/story/wall";
import { storyTable, type StoryTable } from "./story-desk";

export interface WallState {
  /** Rises whenever the story, or what is being tried, has moved. */
  rev: number;
  lens: StoryLens;
  /** What the slip is about: `item:…`, `scene:…`, `name:…`, `question:…`, `query:…`. */
  pick: string | null;
  /** The passage pressed on the wall, to be shown in the slip. */
  tell: string | null;
  /** Under the pointer, or where the keyboard stands. */
  lit: string | null;
  /** A day of the clock, or a chapter, opened up. */
  band: string | undefined;
  part: number | undefined;
  /** How wide the line is that everything is set on. */
  width: number;
  narrow: boolean;
  /** What of the rows is on screen. */
  scroll: number;
  view: number;
  /** How far the reader has got, in words; null is all that is written. */
  reader: number | null;
  /** The minute under the clock's hand. */
  minute: number | null;
  /** Whom the clock is drawn for; null leaves it to the wall. */
  people: string[] | null;
  /** Whose knowledge is being followed. */
  person: string | null;
  /** The whole cast is listed, not only those who matter most. */
  everybody: boolean;
  /** A scene is being carried, and would go in before this one. */
  gap: number | null;
  /** What letting go here would say, beside the pointer. */
  readout: string;
  readX: number;
  readY: number;
  trial: NoSerialize<WhatIf> | undefined;
  /** The name the wall gave it, until the writer gives it another. */
  named: string;
  /** The last one put back, in case that was a slip of the key. */
  dropped: NoSerialize<WhatIf> | undefined;
  /** The slip is out, where there is no room for it beside the wall. */
  slip: boolean;
  /** The line at the foot. */
  line: string;
  lineKind: LineKind;
  /** An hour pressed on the clock, for whatever is set next. */
  lineMinute: number | null;
  /** Rises when something asks for the line. */
  lineAsks: number;
}
/** What the line at the foot can set. */
export type LineKind = StoryKind | "question" | StoryNameKind;
export const WallContext = createContextId<WallState>("twyne.story-wall");

export const LENSES: { id: StoryLens; name: string; hint: string }[] = [
  {
    id: "threads",
    name: "Threads",
    hint: "What is laid down in one place to matter in another, and whether it does",
  },
  {
    id: "whereabouts",
    name: "Whereabouts",
    hint: "Everybody against the clock: where they were, and where they say they were",
  },
  {
    id: "knows",
    name: "Who knows",
    hint: "Where each person, and the reader, comes to know a thing",
  },
  {
    id: "suspicion",
    name: "Suspicion",
    hint: "Which answers still stand for a reader who has got this far",
  },
  {
    id: "causes",
    name: "Because",
    hint: "What brings what about, and what falls without it",
  },
  {
    id: "laws",
    name: "Laws",
    hint: "The rules of this world, and where the text keeps to them",
  },
  {
    id: "people",
    name: "People",
    hint: "People, places and things: where they are, and what has been said of them",
  },
];
/** These run by the clock; the rest run by the book. */
export const byClock = (lens: StoryLens) =>
  lens === "whereabouts" || lens === "causes";

/** What is wrong, short enough to stand on the line itself. */
export const TAGS: Record<QueryKind, string> = {
  lost: "words gone",
  mend: "tells the old story",
  unpaid: "not paid",
  unplanted: "never planted",
  once: "said once, long before",
  close: "planted too close",
  withheld: "told too late",
  early: "acts too early",
  claims: "cannot both be so",
  apart: "in two places",
  untrue: "not so",
  "ruled out": "nobody could guess",
  unpointed: "nothing points there",
  "too easy": "too soon",
  "not settled": "not settled",
  "no cause": "no cause",
  backwards: "cause comes later",
  circle: "its own reason",
  times: "times cannot hold",
  law: "against the law",
  "law late": "leaned on before told",
  "two ways": "said two ways",
};

/* ── The story as filed, or as tried ───────────────────────────────────── */

export interface Shown {
  table: StoryTable;
  /** As it is filed. */
  base: Story;
  /** As it is filed, or as it is being tried. */
  story: Story;
  queries: StoryQuery[];
  tried: Tried | null;
}
const laid = new WeakMap<WhatIf, { base: Story; out: Tried }>();
function laidOver(table: StoryTable, base: Story, trial: WhatIf): Shown {
  let known = laid.get(trial);
  if (known?.base !== base) {
    known = { base, out: tryWhatIf(table.input(), base, trial) };
    laid.set(trial, known);
  }
  const { out } = known;
  return {
    table,
    base,
    story: out.story,
    queries: queriesOf(out.story),
    tried: out,
  };
}

export function shown(wall: WallState): Shown | null {
  void wall.rev;
  const table = storyTable();
  if (!table) return null;
  const base = table.story();
  const { trial } = wall;
  return trial
    ? laidOver(table, base, trial)
    : { table, base, story: base, queries: table.queries(), tried: null };
}

/* ── Trying ────────────────────────────────────────────────────────────── */

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

/** Lay more changes over the wall. Nothing is written until it is kept. */
export function tryChange(
  wall: WallState,
  changes: StoryChange[],
  day1?: string,
): void {
  const now = shown(wall);
  if (!now) return;
  if (!wall.trial) wall.named = "";
  const trial: WhatIf = wall.trial ?? {
    id: storyId(),
    name: "",
    changes: [],
    day1: now.base.file.day1,
    createdAt: Date.now(),
  };
  layTrial(
    wall,
    now,
    changes.reduce<WhatIf>(withChange, {
      ...trial,
      day1: calendarFor(trial.day1, day1),
    }),
  );
}

/** Try another answer, on top of whatever is being tried already. */
export function tryAnswer(
  wall: WallState,
  question: string,
  answer: string,
): void {
  const now = shown(wall);
  const next = now && whatIfAnswer(now.story.file, question, answer);
  if (next) tryChange(wall, next.changes);
}

/** Back where it was is no change at all. */
function asFiled(base: Story, c: StoryChange): boolean {
  if (c.do === "change") {
    const filed = base.items.get(c.item);
    return Object.entries(c.set).every(([key, value]) =>
      same(filed?.[key as keyof StoryItem], value),
    );
  }
  if (c.do === "order")
    return same(
      c.scenes,
      base.scenes.map((s) => s.key),
    );
  if (c.do === "answer")
    return (
      base.file.questions.find((q) => q.id === c.question)?.truth === c.answer
    );
  return false;
}

function layTrial(
  wall: WallState,
  { table, base }: Shown,
  trial: WhatIf,
): void {
  const changes = trial.changes.filter((c) => !asFiled(base, c));
  if (!changes.length) return setTrial(wall, null);
  // Its calendar goes with the last time that was said in it.
  const day1 = changes.some(isDated) ? trial.day1 : base.file.day1;
  const next = said({ ...trial, changes, day1 });
  // Until the writer names it, it is called by what is on trial.
  if (next.name === wall.named) {
    const tries = triesOf(laidOver(table, base, next), next);
    const lead = tries.find((t) => t.does === "answer") ?? tries[0];
    if (lead) next.name = wall.named = lead.name;
  }
  setTrial(wall, next);
}

/** What is otherwise about a thing on trial. */
function otherwise(
  { base, story }: Shown,
  id: string,
  set: Partial<StoryItem>,
): string {
  const was = base.items.get(id);
  const { who, where, when } = set;
  return (
    [
      who?.length && !same(who, was?.who)
        ? `with ${sayList(who.map((p) => nameOf(story, p)))}`
        : "",
      where && where !== was?.where ? `at ${nameOf(story, where)}` : "",
      when && when.from !== was?.when?.from ? (when.text ?? "") : "",
    ]
      .filter(Boolean)
      .join(", ") || "told otherwise"
  );
}

/** One thing on trial that can be put back by itself. */
export interface Try {
  /** Where it stands among the parts of the trial. */
  at: number;
  does: StoryChange["do"];
  /** What a trial of nothing else would be called. */
  name: string;
  kind?: StoryKind;
  label: string;
  note?: string;
  pick?: string;
}
export function triesOf(now: Shown, trial: WhatIf): Try[] {
  const { base, story } = now;
  return partsOf(base.file, trial.changes).flatMap(([change], at): Try[] => {
    const does = change.do;
    if (does === "order")
      return [{ at, does, name: OTHER_ORDER, label: OTHER_ORDER }];
    if (does === "answer") {
      const q = base.file.questions.find((q) => q.id === change.question);
      const text = q?.answers.find((a) => a.id === change.answer)?.text;
      if (!q || !text) return [];
      const pick = `question:${q.id}`;
      return [
        { at, does, name: whatIfWas(text), label: q.text, note: text, pick },
      ];
    }
    const id = does === "add" ? change.item.id : change.item;
    const item = story.items.get(id) ?? base.items.get(id);
    if (!item) return [];
    const { kind, label } = item;
    if (does === "cut")
      return [
        { at, does, name: `Without: ${label}`, kind, label, note: "taken out" },
      ];
    const pick = `item:${id}`;
    if (does === "add") return [{ at, does, name: label, kind, label, pick }];
    const note = otherwise(now, id, change.set);
    return [{ at, does, name: `${label}, ${note}`, kind, label, note, pick }];
  });
}

/** Put one part back as it is filed, and go on trying the rest. */
export function putBack(wall: WallState, at: number): void {
  const now = shown(wall);
  const { trial } = wall;
  if (!now || !trial) return;
  const rest = partsOf(now.base.file, trial.changes).filter((_, i) => i !== at);
  layTrial(
    wall,
    now,
    rest.flat().reduce<WhatIf>(withChange, { ...trial, changes: [] }),
  );
}

/**
 * Say something else of a thing. While something is being tried it is one more
 * change on trial, so that putting it back puts all of it back.
 */
export function changeThing(
  wall: WallState,
  id: string,
  say: string,
  set: Partial<StoryItem> | ((item: StoryItem) => Partial<StoryItem>),
  day1?: string,
): Promise<unknown> | void {
  const now = shown(wall);
  const item = now?.story.items.get(id);
  if (!now || !item) return;
  const of = (thing: StoryItem) =>
    typeof set === "function" ? set(thing) : set;
  if (now.tried)
    return tryChange(wall, [{ do: "change", item: id, set: of(item) }], day1);
  return now.table.change(say, ({ file }) => {
    const filed = file.items.find((i) => i.id === id);
    return filed ? { file: setItem(file, id, of(filed), day1) } : null;
  });
}

export function setTrial(wall: WallState, trial: WhatIf | null): void {
  if (!trial && wall.trial) wall.dropped = wall.trial;
  if (trial) wall.dropped = undefined;
  wall.trial = trial ? noSerialize(trial) : undefined;
  wall.rev++;
}

/** Only the order of telling was tried: there is nothing to file, the text decides. */
export const onlyOrder = (trial: WhatIf) =>
  trial.changes.every((c) => c.do === "order");

/** File what was tried. Passages that still tell it the old way are marked. */
export async function keepTrial(wall: WallState): Promise<void> {
  const now = shown(wall);
  const { trial } = wall;
  if (!now?.tried || !trial) return;
  const { tried, table } = now;
  const kept = await table.change(`Kept: ${trial.name}`, ({ file }) => ({
    file: keepWhatIf(file, trial, tried),
  }));
  // Carried on with while it was being saved, the trial goes on as it is.
  if (!kept || wall.trial !== trial) return;
  const order = orderOnly(trial);
  if (order) wall.named = order.name;
  wall.trial = order ? noSerialize(order) : undefined;
  wall.rev++;
}

/** Put it aside under its own name, to come back to. */
export async function setAside(wall: WallState): Promise<void> {
  const { trial } = wall;
  const table = storyTable();
  if (!trial || !table) return;
  const kept = await table.change(`Set aside: ${trial.name}`, ({ file }) => ({
    file: {
      ...file,
      whatIfs: [...file.whatIfs.filter((w) => w.id !== trial.id), { ...trial }],
    },
  }));
  if (!kept || wall.trial !== trial) return;
  wall.trial = undefined;
  wall.rev++;
}

/** A thing at another minute, as wide or as vague as it was. */
export function movedWhen(
  story: Story,
  item: StoryItem,
  minute: number,
): StoryWhen {
  const { lo, hi } = story.times.get(item.id) ?? {
    lo: -Infinity,
    hi: Infinity,
  };
  const was = moment({ lo, hi });
  const exact = was === null || !Number.isFinite(lo) || !Number.isFinite(hi);
  const by = exact ? 0 : minute - was;
  const { after, before } = item.when ?? {};
  const span = staysFor(item) || undefined;
  const from = Math.round(exact ? minute : lo + by);
  const to = Math.round(exact ? minute : hi + by);
  return said({
    text: sayWhen({ from, to, span }, story.file.day1),
    from,
    to,
    span,
    after,
    before,
  });
}

/* ── The two rulers ────────────────────────────────────────────────────── */

const drawn = new WeakMap<Story, Map<string, ClockScale | BookScale>>();
function once<T extends ClockScale | BookScale>(
  story: Story,
  key: string,
  make: () => T,
): T {
  let known = drawn.get(story);
  if (!known) drawn.set(story, (known = new Map()));
  let scale = known.get(key) as T | undefined;
  if (!scale) {
    if (known.size > 24) known.clear();
    known.set(key, (scale = make()));
  }
  return scale;
}

/** Drawn for the story as filed, so that nothing slides while it is dragged. */
export function clockOf(wall: WallState, base: Story): ClockScale {
  const { width, band } = wall;
  // The hours keep their places while something is tried; the days may be named anew.
  const { day1 } = (wall.trial && shown(wall)?.story.file) || base.file;
  return once(base, `clock ${width} ${band ?? ""} ${day1 ?? ""}`, () => {
    const marks: Bounds[] = [];
    for (const item of base.items.values()) {
      if (item.kind !== "happening" && item.kind !== "claim") continue;
      const time = base.times.get(item.id);
      if (time && isTimed(time)) marks.push(time);
    }
    for (const scene of base.scenes)
      if (isTimed(scene.time)) marks.push(scene.time);
    return clockScale(marks, { width, day1, open: band });
  });
}
export function bookOf(wall: WallState, story: Story): BookScale {
  const { width, part } = wall;
  return once(story, `book ${width} ${part ?? ""}`, () =>
    bookScale(story, { width, open: part }),
  );
}

export const readerPlace = (wall: WallState, story: Story): number =>
  Math.min(wall.reader ?? story.words, story.words);

/** Left alone, the clock's hand stands at the first thing anybody asks about. */
export function clockPlace(
  wall: WallState,
  story: Story,
  clock: ClockScale,
): number {
  if (wall.minute !== null) return wall.minute;
  for (const question of story.file.questions) {
    const at = question.about && story.times.get(question.about);
    const middle = at && Number.isFinite(at.lo) ? moment(at) : null;
    if (middle !== null) return middle;
  }
  const open = clock.bands.find((b) => b.kind === "hours" && !b.folded);
  return open ? (open.from + open.to) / 2 : 0;
}

/** Heights of the sheet's head, and how many lines of labels the clock carries. */
export interface Shape {
  lanes: number;
  clock: number;
  /** Where in the clock its line is drawn. */
  line: number;
  loom: number;
  book: number;
  /** Where in the book its cells begin. */
  cells: number;
  row: number;
}
export const LANE = 17;
export const shapeOf = (narrow: boolean): Shape =>
  narrow
    ? { lanes: 1, clock: 78, line: 48, loom: 30, book: 40, cells: 19, row: 50 }
    : { lanes: 3, clock: 98, line: 64, loom: 56, book: 44, cells: 21, row: 30 };

/* ── Small things ──────────────────────────────────────────────────────── */

/** What the rows of a lens are about, in order, for the arrow keys. */
export function rowPicks(wall: WallState): string[] {
  const now = shown(wall);
  if (!now) return [];
  const { story, queries } = now;
  const items = (rows: { item: StoryItem }[]) =>
    rows.map((r) => `item:${r.item.id}`);
  switch (wall.lens) {
    case "threads":
      return items(threadRows(story, queries).rows);
    case "knows":
      return items(knowRows(story, queries, wall.person ?? undefined));
    case "causes":
      return cascade(story).map((r) => `item:${r.id}`);
    case "laws":
      return lawRows(story, queries).map((r) => `item:${r.law.id}`);
    case "people":
      return nameRows(story, queries).map((r) => `name:${r.name.id}`);
    case "suspicion":
      return story.file.questions.map((q) => `question:${q.id}`);
    case "whereabouts":
      return [];
  }
}

export const pickOf = (
  pick: string | null,
): { kind: string; id: string } | null => {
  if (!pick) return null;
  const at = pick.indexOf(":");
  return { kind: pick.slice(0, at), id: pick.slice(at + 1) };
};

/** A scene by where it stands in its chapter, whatever is filed on it. */
export const sceneId = (scene: { chapter: number; from: number }) =>
  `${scene.chapter}@${scene.from}`;

/** Every filed thing the pointer or the slip is about. */
export function litItems(
  wall: WallState,
  queries: readonly StoryQuery[],
  only?: "lit" | "pick",
): Set<string> {
  const out = new Set<string>();
  for (const value of only ? [wall[only]] : [wall.lit, wall.pick]) {
    const pick = pickOf(value);
    if (pick?.kind === "item") out.add(pick.id);
    if (pick?.kind === "query")
      queries.find((q) => q.id === pick.id)?.items.forEach((id) => out.add(id));
  }
  return out;
}

const PLAIN = /^(?:mrs?|ms|miss|dr|sir|lady|lord|the|of|van|de)$/i;
const initialsOfAll = new WeakMap<Story, Map<string, string>>();
/** Two letters for each person, no two the same. */
export function initialsOf(story: Story): Map<string, string> {
  const known = initialsOfAll.get(story);
  if (known) return known;
  const out = new Map<string, string>();
  const taken = new Set<string>();
  for (const { id } of peopleOf(story)) {
    const words = nameOf(story, id)
      .split(/[\s-]+/)
      .filter((w) => /\p{L}/u.test(w));
    const own = words.filter((w) => !PLAIN.test(w));
    const [first = "?", last] = own.length ? own : words;
    const tries = [
      last ? first[0] + own[own.length - 1][0] : first.slice(0, 2),
      first.slice(0, 2),
      ...[...first.slice(1)].map((letter) => first[0] + letter),
      ...Array.from({ length: 90 }, (_, i) => `${first[0]}${i + 2}`),
    ];
    const letters = tries.find((t) => !taken.has(t.toUpperCase())) ?? "?";
    taken.add(letters.toUpperCase());
    out.set(id, letters.charAt(0).toUpperCase() + letters.slice(1));
  }
  initialsOfAll.set(story, out);
  return out;
}

/** Only the rows on screen are set, once there are more than a few screens of them. */
export function windowOf(heights: readonly number[], wall: WallState) {
  const tops: number[] = [];
  let total = 0;
  for (const height of heights) {
    tops.push(total);
    total += height;
  }
  let first = 0;
  let last = heights.length;
  if (heights.length > 90) {
    const from = wall.scroll - 400;
    const to = wall.scroll + wall.view + 400;
    first = Math.max(
      0,
      tops.findIndex((top, i) => top + heights[i] > from),
    );
    const after = tops.findIndex((top) => top > to);
    last = after < 0 ? heights.length : after;
  }
  return { tops, total, first, last };
}

/** Open the line at the foot, with something already set in it. */
export function askLine(
  wall: WallState,
  kind: LineKind,
  minute: number | null = null,
): void {
  wall.lineKind = kind;
  wall.lineMinute = minute;
  wall.lineAsks++;
}
