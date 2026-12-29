/**
 * The changes a writer makes to the wall, as plain functions from one wall to
 * the next. The slip, the board and the room all file through here.
 */
import { makeAnchor } from "./anchors";
import type { SceneView, Story } from "./model";
import type { StoryName } from "./names";
import type { PencilBreak, PencilClaim, PencilName } from "./pencil";
import type { Shelf } from "./shelf";
import {
  calendarFor,
  filedWhen,
  MONTHS,
  readWhenText,
  recount,
  WEEKDAYS,
} from "./time";
import {
  said,
  storyId,
  type SceneNote,
  type StoryAnswer,
  type StoryAnchor,
  type StoryFile,
  type StoryItem,
  type StoryKind,
  type StoryQuestion,
  type StoryWhen,
} from "./types";

type SceneSet = Partial<
  Pick<SceneNote, "title" | "when" | "where" | "present">
>;

/** A scene is tied to the words it opens on, so cutting around it is safe. */
function openingAnchor(story: Story, scene: SceneView) {
  const chapter = story.chapters[scene.chapter];
  const line = chapter.text.slice(scene.from, scene.to);
  const body = line.slice(0, 160);
  const stop = body.length < 80 ? body.length : body.lastIndexOf(" ", 80);
  // Not across a paragraph: a heading over it may change by itself.
  const first = body.indexOf("\n");
  const end = first > 24 ? Math.min(first, stop) : stop;
  return makeAnchor(
    chapter.folio,
    chapter.text,
    scene.from,
    scene.from + Math.max(1, end),
  );
}

export function noteScene(
  file: StoryFile,
  story: Story,
  index: number,
  set: SceneSet,
  day1?: string,
): StoryFile {
  const scene = story.scenes[index];
  if (!scene) return file;
  const known = scene.note && file.scenes.find((s) => s.id === scene.note!.id);
  const next: SceneNote = said({
    ...(known ?? { id: storyId(), anchor: openingAnchor(story, scene) }),
    ...set,
  });
  return said({
    ...file,
    day1: calendarFor(file.day1, day1),
    scenes: known
      ? file.scenes.map((s) => (s === known ? next : s))
      : [...file.scenes, next],
  });
}

/** Read a scene's time against the one told before it. */
export function readSceneWhen(
  story: Story,
  index: number,
  text: string,
): { when?: StoryWhen; day1?: string } {
  if (!text.trim()) return {};
  const before = story.scenes
    .slice(0, index)
    .reverse()
    .find((s) => Number.isFinite(s.time.lo));
  const own = story.scenes[index]?.time;
  const near = before?.time.lo;
  const day =
    own && Number.isFinite(own.lo)
      ? Math.floor((own.lo - 300) / 1440) + 1
      : near === undefined
        ? undefined
        : Math.floor((near - 300) / 1440) + 1;
  return filedWhen(readWhenText(text, { day1: story.file.day1, day, near }));
}

/* ── Pencil, inked ─────────────────────────────────────────────────────── */

export function inkName(
  names: StoryName[],
  found: Pick<PencilName, "kind" | "name" | "aliases">,
): StoryName[] {
  return [
    ...names,
    {
      id: storyId(),
      kind: found.kind,
      name: found.name,
      aliases: found.aliases,
      updatedAt: Date.now(),
    },
  ];
}

/** Two passages that answer each other: the first plants it, the second pays it. */
export function pairClue(
  label: string,
  plants: StoryAnchor,
  pays: StoryAnchor,
): StoryItem {
  const now = Date.now();
  return {
    id: storyId(),
    kind: "clue",
    label,
    tellings: [
      { id: storyId(), anchor: plants, how: "shows" },
      { id: storyId(), anchor: pays, how: "pays" },
    ],
    createdAt: now,
    updatedAt: now,
  };
}

export function inkClaim(
  file: StoryFile,
  claim: PencilClaim,
  label: string,
): StoryFile {
  const now = Date.now();
  const { day1, when } = filedWhen(claim.when ?? {});
  const item: StoryItem = said({
    id: storyId(),
    kind: "claim",
    label,
    speaker: claim.speaker,
    who: claim.speaker ? [claim.speaker] : undefined,
    where: claim.where,
    when: claim.when ? when : undefined,
    tellings: [{ id: storyId(), anchor: claim.anchor, how: "says" }],
    createdAt: now,
    updatedAt: now,
  });
  return said({
    ...file,
    day1: calendarFor(file.day1, day1),
    items: [...file.items, item],
  });
}

export const inkBreak = (file: StoryFile, found: PencilBreak): StoryFile => ({
  ...file,
  scenes: [
    ...file.scenes,
    { id: storyId(), anchor: found.anchor, starts: true },
  ],
});

export const rubOut = (file: StoryFile, key: string): StoryFile => ({
  ...file,
  rubbed: [...new Set([...file.rubbed, key])],
});

/* ── Things ────────────────────────────────────────────────────────────── */

/** Lay a change over an item; what is set to undefined is unsaid. */
export const setItem = (
  file: StoryFile,
  id: string,
  set: Partial<StoryItem>,
  day1?: string,
): StoryFile =>
  said({
    ...file,
    day1: calendarFor(file.day1, day1),
    items: file.items.map((item) =>
      item.id === id ? said({ ...item, ...set, updatedAt: Date.now() }) : item,
    ),
  });

/** Call the first day by another date. A time said by its date keeps to that date. */
export function nameFirstDay(file: StoryFile, day1?: string): StoryFile {
  const counted = <T extends { when?: StoryWhen }>(entry: T): T => {
    const when = entry.when && recount(entry.when, day1);
    return when === entry.when ? entry : { ...entry, when };
  };
  return said({
    ...file,
    day1,
    items: file.items.map(counted),
    scenes: file.scenes.map(counted),
  });
}

/** Take an item off the wall, and out of whatever spoke of it. */
export function cutItem(file: StoryFile, id: string): StoryFile {
  const less = (ids?: string[]) => {
    const kept = ids?.filter((x) => x !== id);
    return kept?.length ? kept : undefined;
  };
  return {
    ...file,
    items: file.items
      .filter((item) => item.id !== id)
      .map((item) =>
        said({
          ...item,
          causes: less(item.causes),
          under: less(item.under),
          excused: less(item.excused),
          from: item.from === id ? undefined : item.from,
          against: item.against === id ? undefined : item.against,
          when:
            item.when && (item.when.after || item.when.before)
              ? said({
                  ...item.when,
                  after: less(item.when.after),
                  before: less(item.when.before),
                })
              : item.when,
        }),
      ),
    questions: file.questions.map((q) =>
      q.about === id ? said({ ...q, about: undefined }) : q,
    ),
  };
}

/** Drop one passage; a thing keeps its place on the wall without any. */
export const untell = (file: StoryFile, telling: string): StoryFile => ({
  ...file,
  items: file.items.map((item) =>
    item.tellings.some((t) => t.id === telling)
      ? { ...item, tellings: item.tellings.filter((t) => t.id !== telling) }
      : item,
  ),
  questions: file.questions.map((q) =>
    q.reveal?.id === telling ? said({ ...q, reveal: undefined }) : q,
  ),
});

export type Bears = "for" | "against" | undefined;
export const bearsOn = (item: StoryItem, answer: string): Bears =>
  item.bears?.find((b) => b.answer === answer)?.way;

/** Press through: points to it, rules it out, says nothing. */
export function turnBearing(
  item: StoryItem,
  question: string,
  answer: string,
): Partial<StoryItem> {
  const now = bearsOn(item, answer);
  const next: Bears =
    now === undefined ? "for" : now === "for" ? "against" : undefined;
  const others = (item.bears ?? []).filter((b) => b.answer !== answer);
  const bears = next ? [...others, { question, answer, way: next }] : others;
  return { bears: bears.length ? bears : undefined };
}

/* ── Questions ─────────────────────────────────────────────────────────── */

/** "Who killed Edmund?" about a filed happening, with the likely answers. */
export function askAbout(
  story: Story,
  text: string,
  about?: string,
): StoryQuestion {
  const deed = about ? story.items.get(about) : undefined;
  const doer = story.names.get(deed?.who?.[0] ?? "");
  const answers: StoryAnswer[] =
    doer?.kind === "person"
      ? [{ id: storyId(), text: doer.name, who: doer.id }]
      : [];
  return said({
    id: storyId(),
    text: text.trim(),
    about,
    answers,
    truth: answers[0]?.id,
  });
}

export const setQuestion = (
  file: StoryFile,
  id: string,
  set: (question: StoryQuestion) => StoryQuestion,
): StoryFile => ({
  ...file,
  questions: file.questions.map((q) => (q.id === id ? said(set(q)) : q)),
});

export const dropQuestion = (file: StoryFile, id: string): StoryFile => ({
  ...file,
  questions: file.questions.filter((q) => q.id !== id),
  items: file.items.map((item) => {
    if (!item.bears?.some((b) => b.question === id)) return item;
    const bears = item.bears.filter((b) => b.question !== id);
    return said({ ...item, bears: bears.length ? bears : undefined });
  }),
});

/* ── One line typed on the wall ────────────────────────────────────────── */

/** Names said in a line, whoever they are. */
const saidIn = (
  line: string,
  names: readonly StoryName[],
  kind: StoryName["kind"],
) => {
  const found: string[] = [];
  let rest = line;
  for (const name of [...names].sort((a, b) => b.name.length - a.name.length)) {
    if (name.kind !== kind) continue;
    for (const form of [name.name, ...name.aliases, name.name.split(" ")[0]]) {
      if (
        form.length < 3 ||
        /^(?:the|mrs?|ms|dr|miss|sir|lady|lord)$/i.test(form)
      )
        continue;
      const at = rest.search(
        new RegExp(
          `(?<![\\p{L}])${form.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}])`,
          "iu",
        ),
      );
      if (at < 0) continue;
      found.push(name.id);
      rest =
        rest.slice(0, at) +
        " ".repeat(form.length) +
        rest.slice(at + form.length);
      break;
    }
  }
  return found.sort((a, b) => {
    const at = (id: string) => {
      const name = names.find((n) => n.id === id)!;
      const all = [name.name, ...name.aliases, name.name.split(" ")[0]]
        .map((f) => line.toLocaleLowerCase().indexOf(f.toLocaleLowerCase()))
        .filter((i) => i >= 0);
      return Math.min(...all);
    };
    return at(a) - at(b);
  });
};

/** Where a time may begin in a typed line, and the words it would not begin after. */
const TIME_STARTS = new RegExp(
  [
    ",\\s*",
    "\\s+(?=(?:at|on|in|before|after|by|from|between|about|around|just|the next|the same|that|last|next|day)\\b)",
    "\\s+(?=(?:a few|[\\w-]+) (?:years?|months?|weeks?|days?|hours?|minutes?) (?:ago|earlier|later|before)\\b)",
    `\\s+(?=(?:(?:\\d{1,2}(?:st|nd|rd|th)? (?:of )?)?(?:${MONTHS.join("|")})|${WEEKDAYS.join("|")})\\b)`,
  ].join("|"),
  "gi",
);
const HINGE =
  /\b(?:at|on|in|before|after|by|from|between|about|around|just|the|last|next|that|until|till|since|and|to|of)$/i;

/**
 * "Tom burns the letter in the kitchen, Tuesday at nine": who, where and when
 * are read out of the line, and what is left is what it is called.
 */
export function fileLine(
  shelf: Shelf,
  line: string,
  kind: StoryKind,
  near?: { minute?: number; day?: number },
): { item: StoryItem; day1?: string } {
  let label = line.trim().replace(/\s+/g, " ");
  const now = Date.now();
  const item: StoryItem = {
    id: storyId(),
    kind,
    label,
    tellings: [],
    createdAt: now,
    updatedAt: now,
  };
  let day1: string | undefined;
  if (kind === "happening" || kind === "claim") {
    const [where] = saidIn(label, shelf.names, "place");
    const place = shelf.names.find((n) => n.id === where);
    /** Without a trailing "in the kitchen", which the place says from here on. */
    const unplaced = (words: string) =>
      [place?.name ?? "", ...(place?.aliases ?? [])].reduce((left, form) => {
        const name = form
          .replace(/^the /i, "")
          .replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        return name
          ? left.replace(
              new RegExp(
                `,?\\s+(?:in|at|on|by|near|inside|outside)\\s+(?:the\\s+)?${name}\\s*$`,
                "i",
              ),
              "",
            )
          : left;
      }, words);
    if (where) item.where = where;
    label = unplaced(label);
    // The time is whatever a comma or a "before" sets off, up to the end of the line.
    const cuts = [...label.matchAll(TIME_STARTS)]
      .map((m) => ({ at: m.index, end: m.index + m[0].length }))
      .filter(({ at }) => !HINGE.test(label.slice(0, at)));
    const read = (words: string) =>
      filedWhen(
        readWhenText(words, {
          day1: shelf.file.day1,
          day: near?.day,
          near: near?.minute,
        }),
      );
    const timeOf = (words: string) => {
      const { from, to, span } = read(words).when;
      return from === undefined && to === undefined
        ? ""
        : `${from} ${to} ${span ?? ""}`;
    };
    /** Words that say no time, and that the rest of it can do without. */
    const idle = (part: string, words: string, rest: string) =>
      !timeOf(part) && timeOf(rest) === timeOf(words);
    for (const [i, { at, end }] of cuts.entries()) {
      let words = label.slice(end);
      if (!timeOf(words) || saidIn(words, shelf.names, "place").length)
        continue;
      // "On the stairs, Monday at six": a place, though nobody has named it yet.
      const next = cuts[i + 1];
      if (next && idle(label.slice(end, next.at), words, label.slice(next.end)))
        continue;
      let after = "";
      for (const last of cuts.slice(i + 1).reverse()) {
        const less = label.slice(end, last.at);
        if (!idle(words.slice(last.end - end), words, less)) break;
        after = label.slice(last.at);
        words = less;
      }
      const found = read(words);
      item.when = said(found.when);
      day1 = found.day1;
      label = unplaced(label.slice(0, at) + after);
      break;
    }
    const who = saidIn(label, shelf.names, "person");
    if (kind === "claim") {
      const says =
        /^(.+?) (?:says?|claims?|swears?|insists?|tells? \w+)\b/i.exec(label);
      const [speaker] = says ? saidIn(says[1], shelf.names, "person") : [];
      const placed = who.filter((id) => id !== speaker);
      if (speaker) item.speaker = speaker;
      const people = placed.length ? placed : speaker ? [speaker] : [];
      if (people.length) item.who = people;
    } else if (who.length) item.who = who;
    if (near?.minute !== undefined && !item.when)
      item.when = { from: near.minute, to: near.minute };
  }
  if (kind === "fact") {
    const [about] = saidIn(label, shelf.names, "person");
    if (about) item.about = about;
  }
  label = label.replace(/[,;:\s]+$/, "");
  item.label = label.charAt(0).toUpperCase() + label.slice(1);
  return { item: said(item), day1 };
}
