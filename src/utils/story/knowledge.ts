/**
 * Who knows what, and since when.
 *
 * People in a story learn in story time; the reader learns in the order of the
 * telling. A flashback read last can still be something a character has known
 * for years, so the two are never compared with each other, only each with its
 * own order. When a scene has no time the telling's order stands in, and the
 * answer says so.
 */
import {
  isTimed,
  toldIn,
  type Bounds,
  type PlacedTelling,
  type Story,
} from "./model";

export type KnownBy =
  | "did"
  | "saw"
  | "sees"
  | "told"
  | "works out"
  /** Told, and it was not so. */
  | "lied to"
  /** Their own word. */
  | "said";

export interface Learning {
  person: string;
  item: string;
  by: KnownBy;
  time: Bounds;
  /** The passage, when it happens in one. */
  at?: PlacedTelling;
}

const cache = new WeakMap<Story, Map<string, Learning[]>>();
const key = (person: string, item: string) => `${person}\n${item}`;

function learnings(story: Story): Map<string, Learning[]> {
  const known = cache.get(story);
  if (known) return known;
  const out = new Map<string, Learning[]>();
  const add = (learning: Learning) => {
    const k = key(learning.person, learning.item);
    out.set(k, [...(out.get(k) ?? []), learning]);
  };
  for (const item of story.items.values()) {
    const time = story.times.get(item.id)!;
    if (item.kind === "happening") {
      for (const person of item.who ?? [])
        add({ person, item: item.id, by: "did", time });
      for (const person of item.saw ?? [])
        add({ person, item: item.id, by: "saw", time });
    }
    for (const at of toldIn(story, item.id)) {
      const { how, who, by } = at.telling;
      const scene = story.scenes[at.scene];
      if (item.kind === "claim" && how === "says" && item.speaker)
        add({
          person: item.speaker,
          item: item.id,
          by: "said",
          time: scene.time,
          at,
        });
      if (how === "uses" || !who) continue;
      for (const person of who)
        add({
          person,
          item: item.id,
          by:
            item.kind === "claim" && item.truth === "false" && how === "says"
              ? "lied to"
              : (by ?? (how === "says" ? "told" : "sees")),
          time: scene.time,
          at,
        });
    }
  }
  cache.set(story, out);
  return out;
}

export const learningsOf = (
  story: Story,
  person: string,
  item: string,
): Learning[] => learnings(story).get(key(person, item)) ?? [];

export interface Known {
  answer: "yes" | "no" | "not known";
  /** Settled by the story's clock, or only by the order of telling. */
  by?: "clock" | "telling";
}

/** Whether a learning comes before a passage. */
export function learntBefore(
  story: Story,
  learning: Learning,
  scene: number,
  at: number,
): Known {
  const now = story.scenes[scene]?.time ?? { lo: -Infinity, hi: Infinity };
  const then = learning.time;
  const same = learning.at?.scene === scene;
  const timed = !same && isTimed(now) && isTimed(then);
  if (timed) {
    if (then.hi <= now.lo) return { answer: "yes", by: "clock" };
    if (then.lo > now.hi) return { answer: "no", by: "clock" };
  }
  if (!learning.at) return { answer: "not known" };
  if (learning.at.at <= at) return { answer: "yes", by: "telling" };
  // Told later, within the same hours: it may be a step back in time.
  return timed ? { answer: "not known" } : { answer: "no", by: "telling" };
}

export interface ComingIn {
  /** Did, saw, found or worked out. */
  knows: Learning[];
  /** Has it from somebody, and it is so or nobody says otherwise. */
  told: Learning[];
  /** Believes something that is not so, and has not learnt better. */
  fooled: Learning[];
}

/** What one person brings into a scene. */
export function comingInto(
  story: Story,
  person: string,
  scene: number,
): ComingIn {
  const out: ComingIn = { knows: [], told: [], fooled: [] };
  const start = story.scenes[scene]?.start ?? 0;
  const has = (item: string) =>
    learningsOf(story, person, item).filter(
      (learning) =>
        learning.by !== "said" &&
        learning.at?.scene !== scene &&
        learntBefore(story, learning, scene, start).answer === "yes",
    );
  for (const item of story.items.values()) {
    const [first] = has(item.id);
    if (!first) continue;
    if (first.by === "lied to") {
      const better =
        (item.against && has(item.against).length > 0) ||
        toldIn(story, item.id).some(
          (t) =>
            t.telling.how === "pays" &&
            t.telling.who?.includes(person) &&
            t.at <= start,
        );
      if (!better) out.fooled.push(first);
    } else if (first.by === "told") out.told.push(first);
    else out.knows.push(first);
  }
  return out;
}

export type ReaderKnows = "nothing" | "hinted" | "told" | "knows";

/** What the reader has of an item after this many words. */
export function readerAt(story: Story, item: string, at: number): ReaderKnows {
  let best: ReaderKnows = "nothing";
  for (const t of toldIn(story, item)) {
    if (t.at > at) break;
    const { how } = t.telling;
    if (how === "shows" || how === "pays") return "knows";
    if (how === "says") best = "told";
    if ((how === "hints" || how === "uses") && best === "nothing")
      best = "hinted";
  }
  return best;
}

export interface TooEarly {
  person: string;
  item: string;
  /** Where they act on it. */
  at: PlacedTelling;
  /** Where they first learn it, if anywhere. */
  learns?: Learning;
  by?: Known["by"];
}

/** Somebody acting on a thing before anything filed lets them know it. */
export function actsTooEarly(story: Story): TooEarly[] {
  const out: TooEarly[] = [];
  for (const item of story.items.values()) {
    if (item.kind === "law") continue;
    for (const at of toldIn(story, item.id)) {
      if (at.telling.how !== "uses") continue;
      for (const person of at.telling.who ?? []) {
        const ways = learningsOf(story, person, item.id).filter(
          (learning) => learning.at?.telling.id !== at.telling.id,
        );
        const answers = ways.map((learning) => ({
          learning,
          known: learntBefore(story, learning, at.scene, at.at),
        }));
        if (answers.some(({ known }) => known.answer !== "no")) continue;
        const first = answers[0];
        out.push({
          person,
          item: item.id,
          at,
          ...(first ? { learns: first.learning, by: first.known.by } : {}),
        });
      }
    }
  }
  return out;
}

/** Each person's first hold on an item, and the reader's, in telling order. */
export function whoLearns(
  story: Story,
  item: string,
): { person: string; learning: Learning }[] {
  const out: { person: string; learning: Learning }[] = [];
  for (const name of story.names.values()) {
    if (name.kind !== "person") continue;
    const [first] = [...learningsOf(story, name.id, item)].sort(
      (a, b) => (a.at?.at ?? -1) - (b.at?.at ?? -1),
    );
    if (first) out.push({ person: name.id, learning: first });
  }
  return out;
}
