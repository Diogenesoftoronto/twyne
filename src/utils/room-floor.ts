/**
 * The floor — who, if anyone, speaks after the writer commits a line.
 *
 * The brief used to have two surfaces: a form that never spoke, and a
 * conversation that always did. The floor replaces the choice between them
 * with a judgement made per line. A strong answer is filed in silence and
 * the next question comes up, which is the form. A thin one draws an editor
 * who presses on what is missing, and a question put to the room is answered,
 * which is the conversation.
 *
 * System One makes the call, in the same request that grades the answer. It
 * classifies; it never writes. The editor's words come from a language model
 * afterwards, and only when the floor is given.
 *
 * Without a judgement nothing interrupts the writer: the line is filed, as
 * the form always did. Only an explicit ask (a question mark, an @mention)
 * reaches the room unaided, because that needs no reading to recognise.
 */

import type { ProjectInterviewAnswers } from "../types";
import {
  LOAD_BEARING,
  STRENGTH_LABELS,
  STRONG_ENOUGH,
  type BriefField,
} from "./brief-facets";
import {
  buildBriefStrengthQuestions,
  buildBriefStrengthState,
  readBriefStrengths,
  type JudgedStrength,
} from "./brief-strength";
import {
  choice,
  isChoice,
  isNoul,
  noul,
  type SystemOneAnswer,
  type SystemOneQuestion,
} from "./system-one";

/** As much of an editor as the floor needs to place them. */
export interface FloorEditor {
  id: string;
  name: string;
  role: string;
  focus: string;
}

export interface FloorInput {
  field: BriefField;
  /** The question at hand, as the writer read it. */
  question: string;
  /** What the writer wrote on the line. */
  text: string;
  /** The brief with `text` standing as the answer to `field`. */
  answers: ProjectInterviewAnswers;
  cast: readonly FloorEditor[];
  lastSpeakerId?: string | null;
  /** How many times an editor has already pressed on this question. */
  presses: number;
  /** An editor the writer named out loud, where no `@` could be typed. */
  addressedId?: string | null;
}

export type FloorDecision =
  | { kind: "file"; reason: string; strength?: JudgedStrength }
  | {
      kind: "press" | "answer";
      speaker: FloorEditor;
      /** Why the floor went this way, for the hover on the speaker. */
      reason: string;
      /** The one thing the answer is missing; press turns only. */
      gap?: string;
      strength?: JudgedStrength;
    };

/** A Noul at or above this reads the line as addressed to the room. */
export const ASKING_AT = 0.6;
/**
 * How weak an answer must be before an editor interrupts. The three answers
 * everything downstream is graded against are held to "specific"; a title, a
 * form or a tone only draws a press when it could describe any piece at all.
 */
export function pressBelow(field: BriefField): number {
  return (LOAD_BEARING as readonly BriefField[]).includes(field)
    ? STRONG_ENOUGH
    : 2;
}
/** After this many presses on one question the answer is simply filed. */
export const MAX_PRESSES = 2;
/**
 * A runner-up within this factor of the best fit takes the floor instead of
 * an editor who has just spoken, so one voice does not carry every question.
 */
const TURN_TAKING = 2;

export const FLOOR_KEYS = { asking: "floor_asking", speaker: "floor_speaker" };

const ASKING_ASK =
  "`floor_asked` is a question an editor put to a writer about their piece, and `floor_line` is what the writer wrote in reply. Is `floor_line` itself a question or a request for help addressed to the editors, rather than an attempt to answer?";

const SPEAKER_ASK =
  "Several editors with different remits are in the room. Given the question in `floor_asked` and what the writer wrote in `floor_line`, which editor's remit is the best fit to respond?";

/** How an editor is offered to the Choice question; unique per editor. */
function remit(editor: FloorEditor): string {
  return `${editor.name}, ${editor.role}: ${editor.focus}`;
}

/** Lower-cased and without accents, so a name matches however it is typed or heard. */
export const fold = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/œ/gi, "oe")
    .replace(/æ/gi, "ae")
    .toLowerCase();

/**
 * The editor an `@name` in the line addresses, by any word of their name or
 * role ("@sceptique", "@reader", "@Le Lecteur"). Accents are optional.
 */
export function mentionedEditor(
  text: string,
  cast: readonly FloorEditor[],
): FloorEditor | null {
  const mentions = [...fold(text).matchAll(/@([a-z][a-z'’.-]*)/g)].map((m) =>
    m[1].replace(/[.'’-]+$/, ""),
  );
  for (const mention of mentions) {
    if (mention.length < 3) continue;
    const hit = cast.find((editor) =>
      fold(`${editor.id} ${editor.name} ${editor.role}`)
        .split(/[^a-z]+/)
        .some((word) => word.length >= 3 && word.startsWith(mention)),
    );
    if (hit) return hit;
  }
  return null;
}

/** The line without its `@mentions`, which are addressing, not content. */
export function withoutMentions(text: string): string {
  return text
    .replace(/(^|\s)@[\p{L}][\p{L}'’.-]*/gu, "$1")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/** A line that can be recognised as a question without reading it. */
export function plainlyAsks(text: string): boolean {
  return /[?？]\s*$/.test(text.trim());
}

export function buildFloorState(input: FloorInput): Record<string, string> {
  return {
    ...buildBriefStrengthState(input.answers),
    floor_asked: input.question.slice(0, 400),
    floor_line: input.text.trim().slice(0, 4_000),
  };
}

/**
 * Everything asked in one round trip: is the line a question, who fits, and
 * the field's own strength checklist so the grade and the floor never
 * disagree about the same text.
 */
export function buildFloorQuestions(
  input: FloorInput,
): Record<string, SystemOneQuestion> {
  const questions: Record<string, SystemOneQuestion> = {
    [FLOOR_KEYS.asking]: noul(ASKING_ASK),
    ...buildBriefStrengthQuestions(input.answers, [input.field], {
      whole: false,
    }),
  };
  if (input.cast.length > 1)
    questions[FLOOR_KEYS.speaker] = choice(SPEAKER_ASK, input.cast.map(remit));
  return questions;
}

/** Who a question naturally belongs to among the resident cast. */
const HOME_FIELD: Partial<Record<BriefField, string>> = {
  workingTitle: "editor",
  format: "editor",
  audience: "reader",
  goal: "devil",
  tone: "editor",
  constraints: "scholar",
  successSignal: "reader",
};

function fallbackSpeaker(input: FloorInput): FloorEditor | null {
  const { cast, lastSpeakerId } = input;
  if (cast.length === 0) return null;
  const home = cast.find((editor) => editor.id === HOME_FIELD[input.field]);
  if (home && home.id !== lastSpeakerId) return home;
  return cast.find((editor) => editor.id !== lastSpeakerId) ?? cast[0];
}

function chosenSpeaker(
  input: { cast: readonly FloorEditor[]; lastSpeakerId?: string | null },
  answer: SystemOneAnswer | undefined,
  fallback: () => FloorEditor | null,
): { editor: FloorEditor; share: number | null } | null {
  if (!isChoice(answer)) {
    const editor = fallback();
    return editor ? { editor, share: null } : null;
  }
  const ranked = input.cast
    .map((editor) => ({
      editor,
      share: answer.probabilities[remit(editor)] ?? 0,
    }))
    .sort((a, b) => b.share - a.share);
  const [best, next] = ranked;
  if (!best) return null;
  if (
    next &&
    best.editor.id === input.lastSpeakerId &&
    best.share < next.share * TURN_TAKING
  )
    return next;
  return best;
}

const percent = (share: number) => `${Math.round(share * 100)}%`;

/**
 * Decide the floor. `answers` is System One's reply to
 * {@link buildFloorQuestions}, or null when no judgement could be had.
 */
export function decideFloor(
  input: FloorInput,
  answers: Record<string, SystemOneAnswer> | null,
): FloorDecision {
  const text = input.text.trim();
  if (!text) return { kind: "file", reason: "Nothing written." };

  const addressed =
    input.cast.find((editor) => editor.id === input.addressedId) ??
    mentionedEditor(text, input.cast);
  if (addressed) {
    return {
      kind: "answer",
      speaker: addressed,
      reason: `You asked ${addressed.name}.`,
    };
  }

  if (!answers) {
    const speaker = plainlyAsks(text) ? fallbackSpeaker(input) : null;
    return speaker
      ? { kind: "answer", speaker, reason: "You asked the room." }
      : { kind: "file", reason: "Filed as written." };
  }

  const strength = readBriefStrengths(input.answers, [input.field], answers, {
    whole: false,
  }).fields[input.field];
  const asking = answers[FLOOR_KEYS.asking];
  const isAsking = isNoul(asking)
    ? asking.noul >= ASKING_AT
    : plainlyAsks(text);
  const picked = chosenSpeaker(input, answers[FLOOR_KEYS.speaker], () =>
    fallbackSpeaker(input),
  );
  const fit =
    picked && picked.share !== null
      ? ` Best fit of the room, ${percent(picked.share)}.`
      : "";

  if (isAsking && picked) {
    return {
      kind: "answer",
      speaker: picked.editor,
      reason: `You asked the room.${fit}`,
      strength,
    };
  }

  if (
    picked &&
    strength &&
    strength.level < pressBelow(input.field) &&
    input.presses < MAX_PRESSES
  ) {
    return {
      kind: "press",
      speaker: picked.editor,
      reason: `This answer reads as ${STRENGTH_LABELS[strength.level].toLowerCase()}.${fit}`,
      gap: strength.hint ?? strength.diagnosis,
      strength,
    };
  }

  return {
    kind: "file",
    reason: strength
      ? `Reads as ${STRENGTH_LABELS[strength.level].toLowerCase()}.`
      : "Filed as written.",
    strength,
  };
}

/* ── The floor at the desk ─────────────────────────────────────── */

/**
 * At the desk the writer is not answering a question; whatever they put to
 * the room is an ask, so somebody always answers. The only decision is who.
 */
export interface DeskFloorInput {
  text: string;
  cast: readonly FloorEditor[];
  lastSpeakerId?: string | null;
}

export interface DeskFloorDecision {
  speaker: FloorEditor;
  /** Why the floor went this way, for the hover on the speaker. */
  reason: string;
}

const DESK_SPEAKER_ASK =
  "A writer with a draft open put `floor_line` to a room of editors with different remits. Which editor's remit is the best fit to respond?";

export function buildDeskFloorState(
  input: DeskFloorInput,
): Record<string, string> {
  return { floor_line: input.text.trim().slice(0, 4_000) };
}

/** Empty when there is nobody to choose between. */
export function buildDeskFloorQuestions(
  input: DeskFloorInput,
): Record<string, SystemOneQuestion> {
  return input.cast.length > 1
    ? {
        [FLOOR_KEYS.speaker]: choice(DESK_SPEAKER_ASK, input.cast.map(remit)),
      }
    : {};
}

/** Whoever follows the last speaker round the room. */
function nextInRoom(input: DeskFloorInput): FloorEditor | null {
  const { cast, lastSpeakerId } = input;
  if (cast.length === 0) return null;
  const last = cast.findIndex((editor) => editor.id === lastSpeakerId);
  return cast[(last + 1) % cast.length];
}

/**
 * Decide who answers at the desk. `answers` is System One's reply to
 * {@link buildDeskFloorQuestions}, or null when no judgement could be had,
 * in which case the room simply takes turns.
 */
export function decideDeskFloor(
  input: DeskFloorInput,
  answers: Record<string, SystemOneAnswer> | null,
): DeskFloorDecision | null {
  if (!input.text.trim() || input.cast.length === 0) return null;
  const addressed = mentionedEditor(input.text, input.cast);
  if (addressed)
    return { speaker: addressed, reason: `You asked ${addressed.name}.` };
  const picked = chosenSpeaker(input, answers?.[FLOOR_KEYS.speaker], () =>
    nextInRoom(input),
  );
  if (!picked) return null;
  return {
    speaker: picked.editor,
    reason:
      picked.share === null
        ? "Next in the room."
        : `Best fit of the room, ${percent(picked.share)}.`,
  };
}

/* ── Handing the floor on ──────────────────────────────────────── */

/** Words that may sit beside a name without being it. */
const BESIDE_A_NAME = new Set([
  "m",
  "mr",
  "mme",
  "mlle",
  "ms",
  "mrs",
  "dr",
  "le",
  "la",
  "les",
  "the",
  "and",
  "et",
  "over",
  "to",
  "you",
]);

/**
 * The colleague a reply hands the floor to, when it closes on their name and
 * a question mark ("…that is the thesis. Professeur?"). An ordinary closing
 * question is not a hand-off: every word of the last sentence has to belong
 * to one colleague's name.
 */
export function yieldsTo<T extends FloorEditor>(
  text: string,
  cast: readonly T[],
  speakerId: string,
): T | null {
  const closing = text
    .trim()
    .match(/(?:^|[.!?…:;—–]\s+|\n)([^.!?…:;—–\n]{2,48})[?？]\s*$/u);
  if (!closing) return null;
  const words = fold(closing[1])
    .split(/[^a-z]+/)
    .filter(Boolean);
  if (words.length === 0 || words.length > 4) return null;
  const named = words.filter(
    (word) => word.length >= 3 && !BESIDE_A_NAME.has(word),
  );
  if (named.length === 0) return null;
  for (const editor of cast) {
    if (editor.id === speakerId) continue;
    const name = fold(editor.name)
      .split(/[^a-z]+/)
      .filter(Boolean);
    if (
      named.every((word) => name.includes(word)) &&
      words.every((word) => name.includes(word) || BESIDE_A_NAME.has(word))
    )
      return editor;
  }
  return null;
}
