/**
 * What a writer files on the story wall.
 *
 * A story is kept as two orders. Happenings (who, where, when, because of
 * what) make up what happened; tellings tie each filed thing to the passages
 * of the manuscript that show, hint, claim or hide it. Every question the wall
 * answers is worked out from the distance between the two.
 *
 * Everything here is optional except a kind and a label, because a writer
 * files things one at a time and in no particular order. The checks say what
 * they cannot know rather than treating a gap as an answer.
 *
 * People, places and things are the shared names in `names.ts`; records here
 * refer to them by `id`.
 */
export type StoryKind = "happening" | "clue" | "claim" | "fact" | "law";
export const STORY_KINDS: readonly StoryKind[] = [
  "happening",
  "clue",
  "claim",
  "fact",
  "law",
];

/** A stretch of one chapter, kept as words so it can be found again. */
export interface StoryAnchor {
  folio: string;
  quote: string;
  before: string;
  after: string;
  /** Where it stood in the chapter's plain text; only a hint. */
  at: number;
}

export type TellingHow =
  /** The reader sees it plainly. */
  | "shows"
  /** It is there for a careful reader. */
  | "hints"
  /** Somebody says it. */
  | "says"
  /** The text looks away from it on purpose. */
  | "hides"
  /** What it meant comes out: a clue is paid, a lie is found out. */
  | "pays"
  /** Somebody acts on it, or the text relies on the law. */
  | "uses"
  /** The text goes against it. */
  | "breaks";
export const TELLING_HOWS: readonly TellingHow[] = [
  "shows",
  "hints",
  "says",
  "hides",
  "pays",
  "uses",
  "breaks",
];

/** How somebody in the story comes to know a thing. */
export type LearnsBy = "sees" | "told" | "works out";

export interface Telling {
  id: string;
  anchor: StoryAnchor;
  how: TellingHow;
  /** Who learns it here, or for `uses`, who acts on it. */
  who?: string[];
  by?: LearnsBy;
  /** Set when a kept what-if left this passage saying something else. */
  mend?: string;
}

/**
 * A time as the writer put it, and how it was read. `from` and `to` are
 * minutes since midnight at the start of day 1; a missing one is open.
 */
export interface StoryWhen {
  text?: string;
  from?: number;
  to?: number;
  /** The whole stretch, rather than some moment inside it. */
  span?: boolean;
  /** Other filed happenings this comes after, or before. */
  after?: string[];
  before?: string[];
}

export interface Bearing {
  question: string;
  answer: string;
  way: "for" | "against";
}

/** The parts of a law that can be checked exactly. */
export interface LawLimits {
  /** Only these people, or members of these groups. */
  who?: string[];
  /** Only in these places. */
  where?: string[];
  /** Only between these minutes of the day; may run past midnight. */
  hours?: [number, number];
  /** At most this many times. */
  times?: number;
  /** Only with at least this many people looking on. */
  witnesses?: number;
}

export interface StoryItem {
  id: string;
  kind: StoryKind;
  label: string;
  note?: string;
  tellings: Telling[];

  /** Happening: who took part. Claim: whom it places (its speaker if unsaid). */
  who?: string[];
  /** Happening: who saw it. Claim: who is said to have been there too. */
  saw?: string[];
  where?: string;
  when?: StoryWhen;
  /** Because of these. */
  causes?: string[];
  /** It just happens: weather, luck. Asks for no cause. */
  chance?: boolean;
  /** Laws it happens under, and those it is a deliberate exception to. */
  under?: string[];
  excused?: string[];

  /** Clue: the happening that left it. */
  from?: string;
  /** Clue: points the wrong way on purpose. */
  misleads?: boolean;

  /** Claim: who says so, whether it is so, and what it covers up. */
  speaker?: string;
  truth?: "true" | "false";
  against?: string;

  /** Fact: whom or what it is about, which feature, and what is said of it. */
  about?: string;
  aspect?: string;
  value?: string;

  /** Law, in words, and the limits code can hold it to. */
  allows?: string;
  cost?: string;
  limits?: string;
  except?: string;
  only?: LawLimits;

  /** What it says to a reader weighing the answers to a question. */
  bears?: Bearing[];
  createdAt: number;
  updatedAt: number;
}

export interface StoryAnswer {
  id: string;
  text: string;
  /** The person the answer names, so their whereabouts can speak for them. */
  who?: string;
}

/** Something the reader is meant to wonder about. */
export interface StoryQuestion {
  id: string;
  text: string;
  /** The happening it asks about. */
  about?: string;
  answers: StoryAnswer[];
  /** The true one. */
  truth?: string;
  /** The passage where the answer comes out. */
  reveal?: Telling;
  updatedAt?: number;
}

/** What the wall knows about a name beyond the shared list. */
export interface StoryProfile {
  id: string;
  wants?: string;
  secret?: string;
  speaks?: string;
  ties?: { to: string; what: string }[];
  /** A place inside another: the library, in the house. */
  within?: string;
  /** People who belong to a group. */
  members?: string[];
  updatedAt?: number;
}

export interface StoryTravel {
  a: string;
  b: string;
  minutes: number;
  updatedAt?: number;
}

/** When and where a scene is, tied to the words it opens on. */
export interface SceneNote {
  id: string;
  anchor: StoryAnchor;
  title?: string;
  /** A scene begins here even though the text has no break. */
  starts?: boolean;
  when?: StoryWhen;
  where?: string;
  present?: string[];
  updatedAt?: number;
}

export type StoryChange =
  | { do: "answer"; question: string; answer?: string }
  | { do: "change"; item: string; set: Partial<StoryItem> }
  | { do: "cut"; item: string }
  | { do: "add"; item: StoryItem }
  | { do: "order"; scenes: string[] };

/** Another truth, or another order of telling, tried beside the filed one. */
export interface WhatIf {
  id: string;
  name: string;
  changes: StoryChange[];
  /** The calendar its times are said in: the wall's, or the one they brought along. */
  day1?: string;
  createdAt: number;
  updatedAt?: number;
}

export interface StoryFile {
  version: 1;
  items: StoryItem[];
  questions: StoryQuestion[];
  profiles: StoryProfile[];
  travel: StoryTravel[];
  scenes: SceneNote[];
  whatIfs: WhatIf[];
  /** Chapters in the order they are read, once the writer has set one. */
  chapters?: string[];
  /** Folios kept with the book that are not part of the story. */
  leftOut?: string[];
  /** The calendar date of day 1, when the story has one. */
  day1?: string;
  /** Pencil the writer has rubbed out. */
  rubbed: string[];
  /** Queries the writer has answered: it is meant. */
  meant: string[];
  updatedAt: number;
}

export const emptyStory = (): StoryFile => ({
  version: 1,
  items: [],
  questions: [],
  profiles: [],
  travel: [],
  scenes: [],
  whatIfs: [],
  rubbed: [],
  meant: [],
  updatedAt: 0,
});

export const storyId = (): string => crypto.randomUUID().slice(0, 8);

/** Nothing filed: names alone do not make a wall. */
export const isEmptyStory = (file: StoryFile): boolean =>
  !file.items.length &&
  !file.questions.length &&
  !file.scenes.length &&
  !file.whatIfs.length &&
  !file.profiles.length &&
  !file.travel.length;

/** Not even a setting: nothing here to carry along when a wall changes hands. */
export const isBlankStory = (file: StoryFile): boolean =>
  isEmptyStory(file) &&
  !file.day1 &&
  !file.chapters?.length &&
  !file.leftOut?.length &&
  !file.rubbed.length &&
  !file.meant.length;

/* ── Reading what is stored ────────────────────────────────────────────── */

type Raw = Record<string, unknown>;
const isRaw = (value: unknown): value is Raw =>
  !!value && typeof value === "object" && !Array.isArray(value);
const list = (value: unknown): Raw[] =>
  Array.isArray(value) ? value.filter(isRaw) : [];
const str = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() ? value.trim() : undefined;
const num = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;
const ids = (value: unknown): string[] | undefined => {
  if (!Array.isArray(value)) return undefined;
  const kept = [
    ...new Set(value.filter((v): v is string => typeof v === "string" && !!v)),
  ];
  return kept.length ? kept : undefined;
};
const oneOf = <T extends string>(
  value: unknown,
  allowed: readonly T[],
): T | undefined => (allowed.includes(value as T) ? (value as T) : undefined);

/** Drop the keys that hold nothing, so an unsaid thing is simply absent. */
export function said<T extends object>(value: T): T {
  for (const key of Object.keys(value) as (keyof T)[])
    if (value[key] === undefined) delete value[key];
  return value;
}

const readDay1 = (value: unknown): string | undefined =>
  typeof value === "string" && /^-?\d{4,6}-\d\d-\d\d$/.test(value)
    ? value
    : undefined;

function readAnchor(value: unknown): StoryAnchor | null {
  if (!isRaw(value)) return null;
  const folio = str(value.folio);
  const quote = typeof value.quote === "string" ? value.quote : "";
  if (!folio || !quote.trim()) return null;
  return {
    folio,
    quote,
    before: typeof value.before === "string" ? value.before : "",
    after: typeof value.after === "string" ? value.after : "",
    at: Math.max(0, num(value.at) ?? 0),
  };
}

function readTelling(value: unknown): Telling | null {
  if (!isRaw(value)) return null;
  const anchor = readAnchor(value.anchor);
  const id = str(value.id);
  if (!anchor || !id) return null;
  return said({
    id,
    anchor,
    how: oneOf(value.how, TELLING_HOWS) ?? "shows",
    who: ids(value.who),
    by: oneOf<LearnsBy>(value.by, ["sees", "told", "works out"]),
    mend: str(value.mend),
  });
}

function readWhen(value: unknown): StoryWhen | undefined {
  if (!isRaw(value)) return undefined;
  const when = said<StoryWhen>({
    text: str(value.text),
    from: num(value.from),
    to: num(value.to),
    span: value.span === true ? true : undefined,
    after: ids(value.after),
    before: ids(value.before),
  });
  return Object.keys(when).length ? when : undefined;
}

function readLimits(value: unknown): LawLimits | undefined {
  if (!isRaw(value)) return undefined;
  const hours = Array.isArray(value.hours) ? value.hours.map(num) : [];
  const limits = said<LawLimits>({
    who: ids(value.who),
    where: ids(value.where),
    hours:
      hours.length === 2 && hours[0] !== undefined && hours[1] !== undefined
        ? [hours[0], hours[1]]
        : undefined,
    times: num(value.times),
    witnesses: num(value.witnesses),
  });
  return Object.keys(limits).length ? limits : undefined;
}

export function readItem(value: unknown): StoryItem | null {
  if (!isRaw(value)) return null;
  const id = str(value.id);
  const kind = oneOf(value.kind, STORY_KINDS);
  const label = str(value.label);
  if (!id || !kind || !label) return null;
  const bears = list(value.bears).flatMap((b): Bearing[] => {
    const question = str(b.question);
    const answer = str(b.answer);
    const way = oneOf<Bearing["way"]>(b.way, ["for", "against"]);
    return question && answer && way ? [{ question, answer, way }] : [];
  });
  return said<StoryItem>({
    id,
    kind,
    label,
    note: str(value.note),
    tellings: list(value.tellings).flatMap((t) => readTelling(t) ?? []),
    who: ids(value.who),
    saw: ids(value.saw),
    where: str(value.where),
    when: readWhen(value.when),
    causes: ids(value.causes),
    chance: value.chance === true ? true : undefined,
    under: ids(value.under),
    excused: ids(value.excused),
    from: str(value.from),
    misleads: value.misleads === true ? true : undefined,
    speaker: str(value.speaker),
    truth: oneOf<"true" | "false">(value.truth, ["true", "false"]),
    against: str(value.against),
    about: str(value.about),
    aspect: str(value.aspect),
    value: str(value.value),
    allows: str(value.allows),
    cost: str(value.cost),
    limits: str(value.limits),
    except: str(value.except),
    only: readLimits(value.only),
    bears: bears.length ? bears : undefined,
    createdAt: num(value.createdAt) ?? 0,
    updatedAt: num(value.updatedAt) ?? 0,
  });
}

function readChange(value: Raw): StoryChange | null {
  const item = str(value.item);
  if (value.do === "answer") {
    const question = str(value.question);
    return question
      ? said({ do: "answer" as const, question, answer: str(value.answer) })
      : null;
  }
  if (value.do === "cut") return item ? { do: "cut", item } : null;
  if (value.do === "change") {
    if (!item || !isRaw(value.set)) return null;
    const read = readItem({
      id: item,
      kind: "clue",
      label: item,
      ...value.set,
    });
    // Only what the change speaks of; an absent field there means "unsaid".
    return read
      ? {
          do: "change",
          item,
          set: Object.fromEntries(
            Object.keys(value.set)
              .filter((key) => key !== "id" && key !== "createdAt")
              .map((key) => [key, read[key as keyof StoryItem]]),
          ),
        }
      : null;
  }
  if (value.do === "add") {
    const added = readItem(value.item);
    return added ? { do: "add", item: added } : null;
  }
  if (value.do === "order") {
    const scenes = ids(value.scenes);
    return scenes ? { do: "order", scenes } : null;
  }
  return null;
}

const byId = <T extends { id: string }>(values: (T | null)[]): T[] => {
  const seen = new Set<string>();
  return values.filter((value): value is T => {
    if (!value || seen.has(value.id)) return false;
    seen.add(value.id);
    return true;
  });
};

/** Keep only well-formed records; storage, backups and synced copies are untrusted. */
export function readStory(value: unknown): StoryFile {
  if (!isRaw(value)) return emptyStory();
  return said<StoryFile>({
    version: 1,
    items: byId(list(value.items).map(readItem)),
    questions: byId(
      list(value.questions).map((q): StoryQuestion | null => {
        const id = str(q.id);
        const text = str(q.text);
        if (!id || !text) return null;
        const answers = byId(
          list(q.answers).map((a): StoryAnswer | null => {
            const answerId = str(a.id);
            const answer = str(a.text);
            return answerId && answer
              ? said({ id: answerId, text: answer, who: str(a.who) })
              : null;
          }),
        );
        const truth = str(q.truth);
        return said({
          id,
          text,
          about: str(q.about),
          answers,
          truth: answers.some((a) => a.id === truth) ? truth : undefined,
          reveal: readTelling(q.reveal) ?? undefined,
          updatedAt: num(q.updatedAt),
        });
      }),
    ),
    profiles: byId(
      list(value.profiles).map((p): StoryProfile | null => {
        const id = str(p.id);
        if (!id) return null;
        const ties = list(p.ties).flatMap((t) => {
          const to = str(t.to);
          const what = str(t.what);
          return to && what ? [{ to, what }] : [];
        });
        return said({
          id,
          wants: str(p.wants),
          secret: str(p.secret),
          speaks: str(p.speaks),
          ties: ties.length ? ties : undefined,
          within: str(p.within) === id ? undefined : str(p.within),
          members: ids(p.members),
          updatedAt: num(p.updatedAt),
        });
      }),
    ),
    travel: list(value.travel).flatMap((t) => {
      const a = str(t.a);
      const b = str(t.b);
      const minutes = num(t.minutes);
      return a && b && a !== b && minutes !== undefined && minutes >= 0
        ? [
            said({
              a,
              b,
              minutes: Math.round(minutes),
              updatedAt: num(t.updatedAt),
            }),
          ]
        : [];
    }),
    scenes: byId(
      list(value.scenes).map((s): SceneNote | null => {
        const id = str(s.id);
        const anchor = readAnchor(s.anchor);
        if (!id || !anchor) return null;
        return said({
          id,
          anchor,
          title: str(s.title),
          starts: s.starts === true ? true : undefined,
          when: readWhen(s.when),
          where: str(s.where),
          present: ids(s.present),
          updatedAt: num(s.updatedAt),
        });
      }),
    ),
    whatIfs: byId(
      list(value.whatIfs).map((w): WhatIf | null => {
        const id = str(w.id);
        const name = str(w.name);
        if (!id || !name) return null;
        return said({
          id,
          name,
          changes: list(w.changes).flatMap((c) => readChange(c) ?? []),
          day1: readDay1(w.day1),
          createdAt: num(w.createdAt) ?? 0,
          updatedAt: num(w.updatedAt),
        });
      }),
    ),
    chapters: ids(value.chapters),
    leftOut: ids(value.leftOut),
    day1: readDay1(value.day1),
    rubbed: ids(value.rubbed) ?? [],
    meant: ids(value.meant) ?? [],
    updatedAt: num(value.updatedAt) ?? 0,
  });
}
