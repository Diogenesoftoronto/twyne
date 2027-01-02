/**
 * Queries: what a careful reader of proofs would write in the margin.
 *
 * Each one is worked out from what is filed and where it stands in the text,
 * says how it was worked out, and brings the passages with it. A gap in the
 * filing never makes a query of its own; it only makes fewer of them.
 */
import { circles, withoutCause } from "./causes";
import { actsTooEarly } from "./knowledge";
import { brokenIn, lawToldAndUsed, usesOf } from "./laws";
import {
  called,
  labelOf,
  nameOf,
  revealOf,
  sayList,
  sayScene,
  toldIn,
  type PlacedTelling,
  type Story,
} from "./model";
import { suspicionOf, verdictOn } from "./suspicion";
import { sayClock, sayWhen } from "./time";
import type { LawLimits, StoryItem } from "./types";
import { conflictsOf, type Placement } from "./whereabouts";

export type StoryLens =
  | "threads"
  | "whereabouts"
  | "knows"
  | "suspicion"
  | "causes"
  | "laws"
  | "people";

export type QueryKind =
  | "lost"
  | "mend"
  | "unpaid"
  | "unplanted"
  | "once"
  | "close"
  | "withheld"
  | "early"
  | "claims"
  | "apart"
  | "untrue"
  | "ruled out"
  | "unpointed"
  | "too easy"
  | "not settled"
  | "no cause"
  | "backwards"
  | "circle"
  | "times"
  | "law"
  | "law late"
  | "two ways";

export interface StoryQuery {
  /** Stable for the same trouble with the same things, so it can be answered. */
  id: string;
  kind: QueryKind;
  lens: StoryLens;
  /** 3 the story does not hold; 2 the reader is short-changed; 1 worth a look. */
  weight: 1 | 2 | 3;
  say: string;
  why: string;
  items: string[];
  /** The question it is about, if any. */
  question?: string;
  passages: PlacedTelling[];
  /** The writer has said it is meant. */
  meant: boolean;
}

const LONG_AGO = 40_000;
const A_PAGE = 300;
/** "Long ago" and "a page" shrink with a short piece. */
export const longAgo = (words: number) => Math.min(LONG_AGO, words * 0.4);
export const aPage = (words: number) => Math.min(A_PAGE, words * 0.15);

export const sayWords = (words: number): string => {
  const n =
    words >= 2000
      ? Math.round(words / 500) * 500
      : words >= 200
        ? Math.round(words / 50) * 50
        : Math.max(1, Math.round(words / 10) * 10);
  return `${n.toLocaleString("en-GB")} words`;
};

const isPlant = (t: PlacedTelling) =>
  t.telling.how === "shows" ||
  t.telling.how === "hints" ||
  t.telling.how === "says" ||
  t.telling.how === "uses";

const sayLimit = (
  story: Story,
  limit: keyof LawLimits,
  only: LawLimits,
  item: StoryItem,
) => {
  switch (limit) {
    case "hours":
      return `it holds from ${sayClock(only.hours![0])} to ${sayClock(only.hours![1])}, and this is ${sayWhen(item.when, story.file.day1) || "at another hour"}`;
    case "who":
      return `only ${sayList(only.who!.map((id) => nameOf(story, id)))} may, and this is ${sayList((item.who ?? []).map((id) => nameOf(story, id)))}`;
    case "where":
      return `it holds only at ${sayList(only.where!.map((id) => nameOf(story, id)))}, and this is ${nameOf(story, item.where)}`;
    case "times":
      return `it may happen ${only.times === 1 ? "once" : `${only.times} times`}, and this is one more`;
    case "witnesses":
      return `it wants ${only.witnesses} people looking on, and ${item.saw?.length ?? 0} ${item.saw?.length === 1 ? "is" : "are"} filed`;
  }
};

const sayPlacement = (story: Story, p: Placement) =>
  `${nameOf(story, p.place)} (${
    p.source === "scene"
      ? sayWhen(
          story.scenes.find((s) => s.key === p.id)?.note?.when,
          story.file.day1,
        )
      : sayWhen(story.items.get(p.id)?.when, story.file.day1)
  })`;

const known = new WeakMap<Story, StoryQuery[]>();

/** Worked out once for each built story; a change makes another one. */
export function queriesOf(story: Story): StoryQuery[] {
  const queries = known.get(story) ?? askOf(story);
  known.set(story, queries);
  return queries;
}

function askOf(story: Story): StoryQuery[] {
  const out: StoryQuery[] = [];
  const meant = new Set(story.file.meant);
  const ask = (
    kind: QueryKind,
    lens: StoryLens,
    weight: 1 | 2 | 3,
    about: string[],
    say: string,
    why: string,
    passages: PlacedTelling[] = [],
    question?: string,
  ) => {
    const id = [kind, ...(question ? [question] : []), ...about].join(":");
    out.push({
      id,
      kind,
      lens,
      weight,
      say,
      why,
      items: about.filter((x) => story.items.has(x)),
      ...(question ? { question } : {}),
      passages,
      meant: meant.has(id),
    });
  };

  const far = longAgo(story.words);
  const page = aPage(story.words);

  /* ── The passages themselves ─────────────────────────────────────────── */
  for (const [id, all] of story.tellings)
    for (const t of all) {
      if (t.lost === "words")
        ask(
          "lost",
          "threads",
          1,
          [id, t.telling.id],
          `The words this was filed on are gone: ${labelOf(story, id)}`,
          "They were cut or rewritten past recognising. Tie it to another passage, or let it go.",
          [t],
        );
      if (t.telling.mend)
        ask(
          "mend",
          "threads",
          2,
          [id, t.telling.id],
          `This passage still tells the old story: ${labelOf(story, id)}`,
          t.telling.mend,
          [t],
        );
    }

  /* ── Fair play ───────────────────────────────────────────────────────── */
  for (const item of story.items.values()) {
    if (item.kind !== "clue") continue;
    const told = toldIn(story, item.id);
    if (!told.length) continue;
    const plants = told.filter(isPlant);
    const paid = told.find((t) => t.telling.how === "pays");
    if (!paid) {
      const last = plants[plants.length - 1];
      if (last)
        ask(
          "unpaid",
          "threads",
          2,
          [item.id],
          `${item.label}: planted, and not paid so far`,
          `Last seen in ${sayScene(story, last.scene)}, ${sayWords(story.words - last.at)} before the end of what is written.`,
          plants,
        );
      continue;
    }
    const before = plants.filter((t) => t.at < paid.at);
    if (!before.length) {
      ask(
        "unplanted",
        "threads",
        3,
        [item.id],
        `${item.label}: paid, but never planted`,
        `The reader first meets it in ${sayScene(story, paid.scene)}, where it already explains something.`,
        [paid],
      );
      continue;
    }
    const gap = paid.at - before[before.length - 1].at;
    if (before.length === 1 && gap >= far)
      ask(
        "once",
        "threads",
        2,
        [item.id],
        `${item.label}: mentioned once, ${sayWords(gap)} before it matters`,
        `One mention, in ${sayScene(story, before[0].scene)}. Then nothing for ${gap >= LONG_AGO ? sayWords(gap) : `${Math.round((gap / story.words) * 100)}% of the piece`}.`,
        [before[0], paid],
      );
    const lead = paid.at - before[0].at;
    if (lead < page)
      ask(
        "close",
        "threads",
        2,
        [item.id],
        `${item.label}: planted ${sayWords(lead)} before it pays`,
        "There is no time to notice it, or to forget it.",
        [before[0], paid],
      );
  }

  /* ── What the reader suspects ────────────────────────────────────────── */
  for (const question of story.file.questions) {
    const suspicion = suspicionOf(story, question);
    const verdict = verdictOn(story, suspicion);
    const right = suspicion.tracks.find((t) => t.true);
    const reveal = revealOf(story, question);
    const at = reveal ? [reveal] : [];
    const by = reveal
      ? "when the answer comes"
      : "by the end of what is written";
    if (verdict.kind === "ruled out")
      ask(
        "ruled out",
        "suspicion",
        3,
        [],
        `${question.text} Nobody could guess ${right!.answer.text}`,
        `${sayList(verdict.by.map((w) => called(labelOf(story, w.source))))} still ${verdict.by.length > 1 ? "rule" : "rules"} them out ${by}, and nothing before it says otherwise.`,
        [...verdict.by.flatMap((w) => w.telling ?? []), ...at],
        question.id,
      );
    if (verdict.kind === "unpointed")
      ask(
        "unpointed",
        "suspicion",
        3,
        [],
        `${question.text} Nothing points to ${right!.answer.text}`,
        `Nothing told ${reveal ? "before the answer" : "so far"} is filed as pointing that way.`,
        at,
        question.id,
      );
    if (verdict.kind === "too easy")
      ask(
        "too easy",
        "suspicion",
        2,
        [],
        `${question.text} Only ${right!.answer.text} is left, ${sayWords(verdict.early)} before the answer`,
        `${verdict.by ? `${called(labelOf(story, verdict.by.source))} rules out the last of the others` : "Nobody else stands"}, and the answer is ${Math.round((verdict.early / story.words) * 100)}% of the piece away.`,
        [...(verdict.by?.telling ? [verdict.by.telling] : []), ...at],
        question.id,
      );
    if (verdict.kind === "not settled" && reveal)
      ask(
        "not settled",
        "suspicion",
        2,
        [],
        `${question.text} ${sayList(verdict.others.map((a) => a.text))} could also have`,
        "Nothing told before the answer rules them out, so a fair reader has more than one solution.",
        at,
        question.id,
      );
    // Told, but only after the answer it was needed for.
    if (reveal)
      for (const item of story.items.values()) {
        if (item.misleads || (item.kind === "claim" && item.truth === "false"))
          continue;
        const needed = item.bears?.some(
          (b) =>
            b.question === question.id &&
            (b.way === "for") === (b.answer === question.truth),
        );
        const told = toldIn(story, item.id).filter(isPlant);
        if (needed && told.length && told[0].at > reveal.at)
          ask(
            "withheld",
            "suspicion",
            3,
            [item.id],
            `${item.label}: told only after ${question.text.replace(/\?$/, "")} is answered`,
            "The answer leans on it, and the reader has not been given it yet.",
            [reveal, told[0]],
            question.id,
          );
      }
  }

  /* ── Who knows what ──────────────────────────────────────────────────── */
  for (const early of actsTooEarly(story)) {
    const who = nameOf(story, early.person);
    const thing = labelOf(story, early.item);
    ask(
      "early",
      "knows",
      3,
      [early.item, early.at.telling.id],
      early.learns
        ? `${who} acts on something not learnt yet: ${thing}`
        : `${who} acts on something nobody told them: ${thing}`,
      early.learns
        ? `${who} already goes by it in ${sayScene(story, early.at.scene)}${
            early.learns.at
              ? `, and learns it in ${sayScene(story, early.learns.at.scene)}`
              : ", before it happened"
          }${early.by === "telling" ? ", going by the order of telling" : ""}.`
        : `Nothing filed says how ${who} came to know it.`,
      [early.at, ...(early.learns?.at ? [early.learns.at] : [])],
    );
  }

  /* ── Whereabouts ─────────────────────────────────────────────────────── */
  for (const { person, a, b, meeting } of conflictsOf(story)) {
    const claims = [a, b].filter((p) => p.source === "claim");
    const items = claims.map((p) => story.items.get(p.id)!);
    if (items.some((item) => item.truth === "false")) continue;
    const who = nameOf(story, person);
    const passages = [a, b].flatMap((p) => toldIn(story, p.id)[0] ?? []);
    const spare = Math.round(b.lo - a.hi);
    const ways =
      meeting.road && spare > 0
        ? `It takes ${meeting.road} minutes, and there are ${spare}.`
        : "It is the same time, in two places.";
    const places = `${who} is put at ${sayPlacement(story, a)} and at ${sayPlacement(story, b)}. ${ways}`;
    const ids = [a.id, b.id].sort();
    if (claims.length === 2)
      ask(
        "claims",
        "whereabouts",
        2,
        ids,
        `These two cannot both be so: ${labelOf(story, a.id)}; ${labelOf(story, b.id)}`,
        `${places} Neither is filed as a lie.`,
        passages,
      );
    else if (claims.length === 1)
      ask(
        "untrue",
        "whereabouts",
        3,
        ids,
        items[0].truth === "true"
          ? `Filed as true, but what is filed says otherwise: ${items[0].label}`
          : `What is filed says this is not so: ${items[0].label}`,
        places,
        passages,
      );
    else
      ask(
        "apart",
        "whereabouts",
        3,
        ids,
        `${who} cannot be in both places`,
        places,
        passages,
      );
  }

  /* ── Because, therefore ──────────────────────────────────────────────── */
  for (const id of withoutCause(story))
    ask(
      "no cause",
      "causes",
      1,
      [id],
      `Nothing brings this about: ${labelOf(story, id)}`,
      "No cause is filed. Give it one, or say it simply happens.",
      toldIn(story, id).slice(0, 1),
    );
  for (const { cause, effect } of story.backwards)
    ask(
      "backwards",
      "causes",
      3,
      [cause, effect],
      `The cause comes later than what it caused: ${labelOf(story, cause)}`,
      `${called(labelOf(story, effect))} is filed ${sayWhen(story.items.get(effect)?.when, story.file.day1)}, and its cause ${sayWhen(story.items.get(cause)?.when, story.file.day1)}.`,
      [cause, effect].flatMap((id) => toldIn(story, id)[0] ?? []),
    );
  for (const ring of circles(story))
    ask(
      "circle",
      "causes",
      3,
      [...ring].sort(),
      `Followed back, this is its own reason: ${labelOf(story, ring[0])}`,
      ring.map((id) => labelOf(story, id)).join(", because "),
    );
  if (story.clashes.size)
    ask(
      "times",
      "causes",
      3,
      [...story.clashes].sort(),
      "These times cannot all hold",
      sayList([...story.clashes].map((id) => labelOf(story, id))),
    );

  /* ── Laws ────────────────────────────────────────────────────────────── */
  for (const law of story.items.values()) {
    if (law.kind !== "law") continue;
    for (const use of usesOf(story, law)) {
      const item = story.items.get(use.id)!;
      for (const { limit } of brokenIn(use))
        ask(
          "law",
          "laws",
          3,
          [law.id, use.id, limit],
          `${called(item.label)} goes against ${called(law.label)}`,
          `${sayLimit(story, limit, law.only!, item)}.`.replace(/^./, (c) =>
            c.toUpperCase(),
          ),
          [
            ...(use.telling ? [use.telling] : []),
            ...toldIn(story, law.id).slice(0, 1),
          ],
        );
    }
    for (const t of toldIn(story, law.id))
      if (t.telling.how === "breaks")
        ask(
          "law",
          "laws",
          3,
          [law.id, t.telling.id],
          `The text goes against ${called(law.label)}`,
          `You filed this passage, in ${sayScene(story, t.scene)}, as going against it.`,
          [t],
        );
    const { told, used } = lawToldAndUsed(story, law);
    if (used && told && used.scene < told.scene)
      ask(
        "law late",
        "laws",
        2,
        [law.id],
        `${law.label}: leaned on before the reader has heard of it`,
        `It matters in ${sayScene(story, used.scene)} and is told in ${sayScene(story, told.scene)}.`,
        [used, told],
      );
  }

  /* ── What the text says of people ────────────────────────────────────── */
  const same = new Map<string, StoryItem[]>();
  const plain = (value: string) => value.trim().toLowerCase();
  for (const item of story.items.values())
    if (item.kind === "fact" && item.about && item.aspect && item.value) {
      const key = `${item.about}\n${plain(item.aspect)}`;
      same.set(key, [...(same.get(key) ?? []), item]);
    }
  for (const facts of same.values()) {
    const [first, ...rest] = facts;
    for (const other of rest) {
      if (plain(other.value!) === plain(first.value!)) continue;
      ask(
        "two ways",
        "people",
        3,
        [first.id, other.id],
        `${nameOf(story, first.about)}’s ${first.aspect}: ${first.value}, and ${other.value}`,
        "The text says it two ways.",
        [first, other].flatMap((f) => toldIn(story, f.id)[0] ?? []),
      );
    }
  }

  return out.sort((a, b) => b.weight - a.weight);
}
