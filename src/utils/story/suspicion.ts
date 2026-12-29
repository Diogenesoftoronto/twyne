/**
 * What a reader can suspect, given only what they have been told so far.
 *
 * Each answer to a question gathers what points to it and what rules it out,
 * from the passage that tells it onwards. A lie rules somebody out exactly as
 * well as the truth does until it is found out, and a false trail points
 * until it is explained, so both are lifted where the text pays them.
 *
 * Nothing here guesses at how a reader feels. It counts what is on the page.
 */
import {
  questionAnswer,
  revealOf,
  toldIn,
  type PlacedTelling,
  type Story,
} from "./model";
import type { StoryAnswer, StoryQuestion } from "./types";
import { canBoth, placementsOf, toldAt, type Placement } from "./whereabouts";

export interface Weight {
  answer: string;
  way: "for" | "against";
  /** The item or scene it comes from. */
  source: string;
  /** Told here, in words from the start. */
  from: number;
  /** Found out or explained here. */
  until: number;
  telling?: PlacedTelling;
  lifted?: PlacedTelling;
  /** Worked out from where people were, rather than filed by the writer. */
  placed?: Placement;
}

export interface AnswerTrack {
  answer: StoryAnswer;
  true: boolean;
  weights: Weight[];
}

export interface Suspicion {
  question: StoryQuestion;
  tracks: AnswerTrack[];
  /** Words read when the answer comes out; null when that is not filed. */
  reveal: number | null;
  end: number;
}

export function suspicionOf(story: Story, question: StoryQuestion): Suspicion {
  const reveal = revealOf(story, question);
  const end = reveal ? reveal.at : story.words;
  const weights: Weight[] = [];

  for (const item of story.items.values()) {
    const bears = item.bears?.filter((b) => b.question === question.id);
    if (!bears?.length) continue;
    const told = toldIn(story, item.id).filter(
      (t) => t.telling.how !== "hides",
    );
    if (!told.length) continue;
    const turns =
      item.misleads || (item.kind === "claim" && item.truth === "false");
    const lifted = turns
      ? told.find((t) => t.telling.how === "pays" && t !== told[0])
      : undefined;
    for (const { answer, way } of bears)
      weights.push({
        answer,
        way,
        source: item.id,
        from: told[0].at,
        until: lifted?.at ?? Infinity,
        telling: told[0],
        lifted,
      });
  }

  // Somebody shown, or said, to be elsewhere is ruled out without filing it.
  const about = question.about && story.items.get(question.about);
  const time = question.about && story.times.get(question.about);
  if (
    about &&
    about.where &&
    time &&
    Number.isFinite(time.lo) &&
    Number.isFinite(time.hi)
  ) {
    const all = placementsOf(story);
    for (const answer of question.answers) {
      if (!answer.who) continue;
      const there: Placement = {
        person: answer.who,
        place: about.where,
        ...time,
        span: !!about.when?.span,
        source: "happening",
        id: about.id,
      };
      for (const p of all) {
        if (p.person !== answer.who || p.id === about.id) continue;
        if (canBoth(story, p, there).holds !== "no") continue;
        const told = toldAt(story, p);
        if (told === null) continue;
        const at = typeof told === "number" ? told : told.at;
        const claim = p.source === "claim" ? story.items.get(p.id) : undefined;
        const lifted =
          claim?.truth === "false"
            ? toldIn(story, p.id).find((t) => t.telling.how === "pays")
            : undefined;
        if (
          weights.some(
            (w) =>
              w.answer === answer.id &&
              w.source === p.id &&
              w.way === "against",
          )
        )
          continue;
        weights.push({
          answer: answer.id,
          way: "against",
          source: p.id,
          from: at,
          until: lifted?.at ?? Infinity,
          ...(typeof told === "number" ? {} : { telling: told }),
          lifted,
          placed: p,
        });
      }
    }
  }

  return {
    question,
    reveal: reveal?.at ?? null,
    end,
    tracks: question.answers.map((answer) => ({
      answer,
      true: answer.id === question.truth,
      weights: weights
        .filter((w) => w.answer === answer.id)
        .sort((a, b) => a.from - b.from),
    })),
  };
}

export interface Standing {
  /** Nothing told so far rules it out. */
  stands: boolean;
  points: number;
}

/** How an answer stands once this many words are read. */
export function standingAt(track: AnswerTrack, at: number): Standing {
  const active = track.weights.filter((w) => w.from <= at && at < w.until);
  return {
    stands: !active.some((w) => w.way === "against"),
    points: active.filter((w) => w.way === "for").length,
  };
}

export type Verdict =
  | { kind: "no truth" }
  | { kind: "nothing told" }
  /** Something told still rules out the true answer. */
  | { kind: "ruled out"; by: Weight[] }
  /** Nothing told points to it. */
  | { kind: "unpointed" }
  /** It is the only one left standing, long before it comes out. */
  | { kind: "too easy"; since: number; by: Weight | null; early: number }
  /** Others stand beside it when it comes out. */
  | { kind: "not settled"; others: StoryAnswer[] }
  | { kind: "fair"; since: number };

/** Standing alone for more of the book than this is standing there too soon. */
export const TOO_EASY = 0.25;

export function verdictOn(story: Story, suspicion: Suspicion): Verdict {
  const { tracks, end, question } = suspicion;
  const right = tracks.find((track) => track.true);
  if (!right || !questionAnswer(question)) return { kind: "no truth" };
  if (!tracks.some((track) => track.weights.some((w) => w.from < end)))
    return { kind: "nothing told" };

  const last = end - 1;
  const by = right.weights.filter(
    (w) => w.way === "against" && w.from <= last && last < w.until,
  );
  if (by.length) return { kind: "ruled out", by };
  if (!standingAt(right, last).points) return { kind: "unpointed" };

  // Walk back over every point where something changed.
  const turns = [
    ...new Set(
      tracks.flatMap((t) => t.weights.flatMap((w) => [w.from, w.until])),
    ),
  ]
    .filter((at) => at < end)
    .sort((a, b) => b - a);
  const alone = (at: number) =>
    standingAt(right, at).stands &&
    tracks.every((t) => t === right || !standingAt(t, at).stands);
  const others = tracks.filter((t) => !t.true && standingAt(t, last).stands);
  if (others.length)
    return { kind: "not settled", others: others.map((t) => t.answer) };
  let since = end;
  for (const at of turns) {
    if (!alone(at)) break;
    since = at;
  }
  const early = end - since;
  if (tracks.length > 1 && early > story.words * TOO_EASY)
    return {
      kind: "too easy",
      since,
      early,
      by:
        tracks
          .flatMap((t) => t.weights)
          .find((w) => w.from === since || w.until === since) ?? null,
    };
  return { kind: "fair", since };
}
