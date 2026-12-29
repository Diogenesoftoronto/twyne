/**
 * The filed story laid against the manuscript: every passage found, every
 * time bounded, both orders worked out. The checks read this and nothing else.
 */
import { placeAnchor } from "./anchors";
import type { StoryName } from "./names";
import {
  scenesOf,
  wordsBefore,
  type ChapterText,
  type StoryPart,
  type StoryScene,
} from "./text";
import type {
  StoryFile,
  StoryItem,
  StoryProfile,
  StoryQuestion,
  StoryWhen,
  Telling,
} from "./types";

/** Earliest and latest a thing can be, in minutes; infinite when unsaid. */
export interface Bounds {
  lo: number;
  hi: number;
}
export const isTimed = ({ lo, hi }: Bounds) =>
  Number.isFinite(lo) || Number.isFinite(hi);

export interface PlacedTelling {
  telling: Telling;
  /** The item, or the question for a reveal. */
  owner: string;
  /** Index into the scenes, or -1 when the passage is lost. */
  scene: number;
  /** Words read before it; NaN when lost. */
  at: number;
  from: number;
  to: number;
  /** The passage as it reads now, or as it was filed when lost. */
  quote: string;
  edited: boolean;
  lost?: "words" | "chapter";
}

export interface SceneView extends StoryScene {
  index: number;
  /** Words read before it begins. */
  start: number;
  time: Bounds;
  place?: string;
  present: string[];
}

export interface Story {
  file: StoryFile;
  names: Map<string, StoryName>;
  profiles: Map<string, StoryProfile>;
  chapters: readonly ChapterText[];
  parts: StoryPart[];
  /** In the order they are told. */
  scenes: SceneView[];
  words: number;
  items: Map<string, StoryItem>;
  tellings: Map<string, PlacedTelling[]>;
  reveals: Map<string, PlacedTelling>;
  times: Map<string, Bounds>;
  /** Items whose times cannot all hold together. */
  clashes: Set<string>;
  /** Causes filed as later than what they caused. */
  backwards: { cause: string; effect: string }[];
  /** Happenings in story order; the rest have no time to go by. */
  order: string[];
  undated: string[];
}

export interface StoryInput {
  file: StoryFile;
  names: readonly StoryName[];
  chapters: readonly ChapterText[];
  /** Scene keys in a tried order of telling. */
  order?: readonly string[];
}

const own = (when: StoryWhen | undefined): Bounds => ({
  lo: when?.from ?? -Infinity,
  hi: when?.to ?? Infinity,
});

/** A single point to sort and draw by; null when there is nothing to go by. */
export function moment({ lo, hi }: Bounds): number | null {
  if (Number.isFinite(lo) && Number.isFinite(hi)) return (lo + hi) / 2;
  if (Number.isFinite(lo)) return lo + 1;
  if (Number.isFinite(hi)) return hi - 1;
  return null;
}

type Edge = [earlier: string, later: string];

function boundTimes(file: StoryFile) {
  const times = new Map<string, Bounds>();
  const known = new Set(file.items.map((item) => item.id));
  for (const item of file.items) times.set(item.id, own(item.when));
  const said: Edge[] = [];
  for (const item of file.items) {
    for (const id of item.when?.after ?? [])
      if (known.has(id) && id !== item.id) said.push([id, item.id]);
    for (const id of item.when?.before ?? [])
      if (known.has(id) && id !== item.id) said.push([item.id, id]);
  }
  const clashes = new Set<string>();
  const tighten = (edges: Edge[]) => {
    for (let pass = 0; pass <= known.size; pass++) {
      let moved = false;
      for (const [a, b] of edges) {
        const first = times.get(a)!;
        const second = times.get(b)!;
        const lo = Math.max(second.lo, first.lo);
        const hi = Math.min(first.hi, second.hi);
        if (lo > second.hi || hi < first.lo) {
          clashes.add(a);
          clashes.add(b);
          continue;
        }
        if (lo !== second.lo) {
          times.set(b, { lo, hi: second.hi });
          moved = true;
        }
        const now = times.get(a)!;
        if (hi !== now.hi) {
          times.set(a, { lo: now.lo, hi });
          moved = true;
        }
      }
      if (!moved) return;
    }
  };
  tighten(said);

  // A cause comes no later than what it caused, unless their times say so.
  const backwards: Story["backwards"] = [];
  const causal: Edge[] = [];
  for (const item of file.items)
    for (const cause of item.causes ?? []) {
      if (!known.has(cause) || cause === item.id) continue;
      if (times.get(cause)!.lo > times.get(item.id)!.hi)
        backwards.push({ cause, effect: item.id });
      else causal.push([cause, item.id]);
    }
  // Causes only settle what has no time of its own.
  tighten(
    causal.filter(
      ([a, b]) => !isTimed(times.get(a)!) || !isTimed(times.get(b)!),
    ),
  );
  return { times, clashes, backwards, edges: [...said, ...causal] };
}

/** Story order: earliest first, never against what is said to come before. */
function sortByTime(ids: string[], times: Map<string, Bounds>, edges: Edge[]) {
  const waiting = new Set(ids);
  const into = new Map<string, string[]>();
  for (const [a, b] of edges)
    if (waiting.has(a) && waiting.has(b))
      into.set(b, [...(into.get(b) ?? []), a]);
  const key = new Map(ids.map((id) => [id, moment(times.get(id)!) ?? 0]));
  const queue = [...ids].sort((a, b) => key.get(a)! - key.get(b)!);
  const out: string[] = [];
  while (queue.length) {
    // A circle of befores has no first; take the earliest and go on.
    const next = Math.max(
      0,
      queue.findIndex((id) => !into.get(id)?.some((a) => waiting.has(a))),
    );
    const [id] = queue.splice(next, 1);
    waiting.delete(id);
    out.push(id);
  }
  return out;
}

/** Scenes put in a tried order; ones it does not mention keep their place. */
function reorder<T extends { key: string }>(
  scenes: T[],
  order: readonly string[] | undefined,
): T[] {
  if (!order?.length) return scenes;
  const byKey = new Map(scenes.map((scene) => [scene.key, scene]));
  const out = order.flatMap((key) => byKey.get(key) ?? []);
  const placed = new Set(out.map((scene) => scene.key));
  scenes.forEach((scene, i) => {
    if (placed.has(scene.key)) return;
    const after = i ? out.indexOf(scenes[i - 1]) : -1;
    out.splice(after + 1, 0, scene);
    placed.add(scene.key);
  });
  return out;
}

export function buildStory(input: StoryInput): Story {
  const { file } = input;
  const left = new Set(file.leftOut ?? []);
  const rank = new Map((file.chapters ?? []).map((id, i) => [id, i]));
  const chapters = input.chapters
    .filter((chapter) => !left.has(chapter.folio))
    .map((chapter, i) => ({ chapter, i }))
    .sort(
      (a, b) =>
        (rank.get(a.chapter.folio) ?? 1e6 + a.i) -
        (rank.get(b.chapter.folio) ?? 1e6 + b.i),
    )
    .map(({ chapter }) => chapter);
  const { scenes: cut, parts } = scenesOf(chapters, file.scenes);

  let words = 0;
  const scenes = reorder(cut, input.order).map((scene, index): SceneView => {
    const start = words;
    words += scene.words;
    return {
      ...scene,
      index,
      start,
      time: own(scene.note?.when),
      place: scene.note?.where,
      present: scene.note?.present ?? [],
    };
  });

  const byChapter = new Map<number, SceneView[]>();
  for (const scene of scenes)
    byChapter.set(scene.chapter, [
      ...(byChapter.get(scene.chapter) ?? []),
      scene,
    ]);
  const chapterOf = new Map(chapters.map((c, i) => [c.folio, i]));

  const place = (telling: Telling, owner: string): PlacedTelling => {
    const { anchor } = telling;
    const gone = (lost: "words" | "chapter"): PlacedTelling => ({
      telling,
      owner,
      scene: -1,
      at: Number.NaN,
      from: anchor.at,
      to: anchor.at + anchor.quote.length,
      quote: anchor.quote,
      edited: false,
      lost,
    });
    const index = chapterOf.get(anchor.folio);
    if (index === undefined) return gone("chapter");
    const chapter = chapters[index];
    const found = placeAnchor(chapter.text, anchor);
    if (!found) return gone("words");
    const inside = byChapter.get(index) ?? [];
    const scene =
      inside.find((s) => found.from >= s.from && found.from < s.to) ??
      inside[inside.length - 1];
    if (!scene) return gone("words");
    return {
      telling,
      owner,
      scene: scene.index,
      at:
        scene.start +
        Math.max(
          0,
          wordsBefore(chapter, found.from) - wordsBefore(chapter, scene.from),
        ),
      from: found.from,
      to: found.to,
      quote: chapter.text.slice(found.from, found.to),
      edited: found.edited,
    };
  };

  const byTelling = (a: PlacedTelling, b: PlacedTelling) =>
    (Number.isNaN(a.at) ? Infinity : a.at) -
      (Number.isNaN(b.at) ? Infinity : b.at) || a.from - b.from;
  const items = new Map(file.items.map((item) => [item.id, item]));
  const tellings = new Map(
    file.items.map((item) => [
      item.id,
      item.tellings.map((t) => place(t, item.id)).sort(byTelling),
    ]),
  );
  const reveals = new Map(
    file.questions.flatMap((q) =>
      q.reveal ? [[q.id, place(q.reveal, q.id)] as const] : [],
    ),
  );

  const { times, clashes, backwards, edges } = boundTimes(file);
  const happenings = file.items.filter((item) => item.kind === "happening");
  const dated = happenings.filter((item) => isTimed(times.get(item.id)!));
  return {
    file,
    names: new Map(input.names.map((name) => [name.id, name])),
    profiles: new Map(file.profiles.map((p) => [p.id, p])),
    chapters,
    parts,
    scenes,
    words,
    items,
    tellings,
    reveals,
    times,
    clashes,
    backwards,
    order: sortByTime(
      dated.map((item) => item.id),
      times,
      edges,
    ),
    undated: happenings
      .filter((item) => !isTimed(times.get(item.id)!))
      .map((item) => item.id),
  };
}

/* ── Small questions the checks and the wall share ─────────────────────── */

export const nameOf = (story: Story, id: string | undefined): string =>
  (id && story.names.get(id)?.name) || "someone";
export const labelOf = (story: Story, id: string | undefined): string =>
  (id && story.items.get(id)?.label) || "something";
/** A title in the middle of a sentence. */
export const called = (label: string): string => `“${label}”`;

export const peopleOf = (story: Story): StoryName[] =>
  [...story.names.values()].filter((name) => name.kind === "person");

/** "Ruth", "Ruth and Tom", "Ruth, Tom and Ines". */
export function sayList(words: readonly string[]): string {
  if (words.length < 2) return words[0] ?? "";
  return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

/** Groups opened out into the people in them. */
export function membersOf(story: Story, ids: readonly string[]): Set<string> {
  const out = new Set<string>();
  const add = (id: string) => {
    if (out.has(id)) return;
    out.add(id);
    story.profiles.get(id)?.members?.forEach(add);
  };
  ids.forEach(add);
  return out;
}

/** Whether place `inner` is `outer` or somewhere inside it. */
export function isWithin(story: Story, inner: string, outer: string): boolean {
  const seen = new Set<string>();
  for (
    let at: string | undefined = inner;
    at && !seen.has(at);
    at = story.profiles.get(at)?.within
  ) {
    if (at === outer) return true;
    seen.add(at);
  }
  return false;
}
/** The same place, or one inside the other: being in both is no trouble. */
export const isSamePlace = (story: Story, a: string, b: string) =>
  isWithin(story, a, b) || isWithin(story, b, a);

/** What a reader would call where a scene is: its chapter, and scene if many. */
export function sayScene(story: Story, index: number): string {
  const scene = story.scenes[index];
  if (!scene) return "nowhere in the text";
  const part = story.parts[scene.part];
  const siblings = story.scenes.filter((s) => s.part === scene.part);
  const title = part.title || `Part ${scene.part + 1}`;
  if (siblings.length < 2) return title;
  const natural = [...siblings].sort((a, b) => a.from - b.from);
  return `${title}, scene ${natural.indexOf(scene) + 1}`;
}

/** The passages of an item that are still in the text. */
export const toldIn = (story: Story, id: string): PlacedTelling[] =>
  (story.tellings.get(id) ?? []).filter((t) => !t.lost);

export const questionAnswer = (question: StoryQuestion) =>
  question.answers.find((answer) => answer.id === question.truth);

/** Where the answer to a question comes out. */
export function revealOf(
  story: Story,
  question: StoryQuestion,
): PlacedTelling | null {
  const filed = story.reveals.get(question.id);
  if (filed && !filed.lost) return filed;
  if (!question.about) return null;
  return (
    toldIn(story, question.about).find((t) => t.telling.how === "pays") ?? null
  );
}
