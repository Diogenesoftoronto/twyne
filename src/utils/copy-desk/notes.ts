/**
 * The notes on the desk: the corrector's findings set on the page, followed
 * through every edit, and left out where they would only be in the way.
 */
import type { Mappable } from "@tiptap/pm/transform";
import type { Finding, Pass } from "../../../packages/corrector/src";
import type { PagePassage } from "./passages";
import { isPlain } from "./passages";
import {
  isMany,
  isWhole,
  pencilOf,
  waitsForTheEnd,
  type Pencil,
} from "./signs";
import { placeKey, type Standing } from "./standing";

export interface DeskNote extends Omit<Finding, "block" | "from" | "to"> {
  /** The same from one reading to the next. */
  id: number;
  pencil: Pencil;
  /** Where the words stand in the document. */
  from: number;
  to: number;
  /** The text of their block, and where in it they stand. */
  text: string;
  at: number;
  end: number;
}

export const wordsOf = (note: Pick<DeskNote, "text" | "at" | "end">): string =>
  note.text.slice(note.at, note.end);

const inOrder = (
  a: { from: number; to: number },
  b: { from: number; to: number },
) => a.from - b.from || a.to - b.to;

/** The passage a position is in. `passages` are in order. */
export function passageAt(
  passages: readonly PagePassage[],
  pos: number,
): PagePassage | null {
  let low = 0;
  let high = passages.length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const { pos: start, text } = passages[middle];
    if (pos < start) high = middle - 1;
    else if (pos > start + text.length) low = middle + 1;
    else return passages[middle];
  }
  return null;
}

/** Findings of a reading, set where the passages they were made in stand. */
export function setOnPage(
  findings: readonly Finding[],
  passages: readonly PagePassage[],
): Omit<DeskNote, "id">[] {
  return findings.flatMap(({ block, from, to, ...finding }) => {
    const passage = passages[block];
    // Never write over an equation, a picture or a note.
    if (!passage || !isPlain(passage.text.slice(from, to))) return [];
    return [
      {
        ...finding,
        pencil: pencilOf(finding.pass),
        from: passage.pos + from,
        to: passage.pos + to,
        text: passage.text,
        at: from,
        end: to,
      },
    ];
  });
}

/**
 * Notes after an edit: moved with the text they are about. A note goes when
 * its words were changed, for the next reading to make again if it still holds.
 */
export function follow<T extends Omit<DeskNote, "id">>(
  notes: readonly T[],
  mapping: Mappable,
  passages: readonly PagePassage[],
): T[] {
  return notes.flatMap((note) => {
    const from = mapping.map(note.from, 1);
    const to = note.to > note.from ? mapping.map(note.to, -1) : from;
    if (to < from || (to === from && note.to > note.from)) return [];
    const passage = passageAt(passages, from);
    if (!passage) return [];
    const { text, pos } = passage;
    const [at, end] = [from - pos, to - pos];
    if (text !== note.text) {
      if (text.slice(at, end) !== wordsOf(note)) return [];
      // What belongs between two characters needs both of them still there.
      if (
        note.at === note.end &&
        (text[at - 1] !== note.text[note.at - 1] ||
          text[at] !== note.text[note.at])
      )
        return [];
    }
    return [{ ...note, from, to, text, at, end }];
  });
}

let last = 0;
/** Give new notes a name, and those that were here before the one they had. */
export function named(
  notes: readonly Omit<DeskNote, "id">[],
  known: readonly DeskNote[],
): DeskNote[] {
  const place = (note: Omit<DeskNote, "id">) =>
    `${note.code}|${note.from}|${note.to}`;
  const ids = new Map(known.map((note) => [place(note), note.id]));
  return notes
    .map((note) => ({ ...note, id: ids.get(place(note)) ?? ++last }))
    .sort(inOrder);
}

export interface Leaves {
  standing: Standing;
  /** Kinds of note the piece's Charter does without. */
  silenced: ReadonlySet<string>;
  /** Words kept on this device, and phrases kept by the tab before this one. */
  kept: ReadonlySet<string>;
  phrases: ReadonlySet<string>;
}

/** What the writer has let stand is not brought up again. */
export function standsAlready(note: DeskNote, leaves: Leaves): boolean {
  if (leaves.silenced.has(note.code)) return true;
  const words = wordsOf(note);
  if (leaves.phrases.has(words)) return true;
  if (
    leaves.kept.size &&
    (note.code === "spelling" || note.code === "unknown") &&
    leaves.kept.has(words.toLowerCase())
  )
    return true;
  const { groups, places } = leaves.standing;
  return (
    groups.includes(`${note.code}|${note.group}`) ||
    (places.length > 0 &&
      places.includes(placeKey(note.code, note.text, note.at, note.end)))
  );
}

/** The block being written in, and where in it the caret is. */
export interface Hand {
  /** Document position where the block's text begins. */
  start: number;
  caret: number;
  /** Letters were put down a moment ago. */
  moving: boolean;
}

/** A word is not wrong while it is being written, nor a sentence unfinished. */
export function waitsForHand(note: DeskNote, hand: Hand | null): boolean {
  if (!hand || note.from - note.at !== hand.start) return false;
  if (waitsForTheEnd(note.code)) return hand.caret >= note.from;
  return hand.moving && hand.caret >= note.from && hand.caret <= note.to + 1;
}

/** The words the mark goes under. A whole sentence is marked where it starts. */
export function markOf(note: DeskNote): { from: number; to: number } {
  const { from, to, text, at, end } = note;
  if (isWhole(note.code)) {
    const first = /^[“‘"'(]*[\p{L}\p{N}'’-]+/u.exec(text.slice(at, end))?.[0];
    return { from, to: first ? from + first.length : to };
  }
  if (to > from) return { from, to };
  // Something is missing here: mark the character it belongs after.
  const after = at > 0 && !/\s/.test(text[at - 1]);
  return after ? { from: from - 1, to } : { from, to: to + 1 };
}

/* ── The list ──────────────────────────────────────────────────────────── */

/** What the desk is turned to: one pencil, all its passes or one of them. */
export interface Turn {
  pencil: Pencil;
  pass: Pass | null;
}

export const isTurnedTo = (turn: Turn, note: DeskNote): boolean =>
  note.pencil === turn.pencil && (!turn.pass || note.pass === turn.pass);

/** One line of the proof: a thing, and every place it is found. */
export interface ProofLine {
  /** Names the line from one reading to the next. */
  key: string;
  notes: DeskNote[];
}

/** Notes about a matter wherever it turns up, more than about any one place. */
const MATTERS = new Set([
  "overused",
  "near-name",
  "mixed-spelling",
  "mixed-hyphen",
  "mixed-capital",
  "mixed-quotes",
  "mixed-dash",
]);

export function proofLines(notes: readonly DeskNote[]): ProofLine[] {
  const lines = new Map<string, ProofLine>();
  for (const note of notes) {
    const { code, group, fixes, id } = note;
    const key = MATTERS.has(code)
      ? `${code}|${group}`
      : fixes.length
        ? `${code}|${wordsOf(note).toLowerCase()}|${fixes[0]}`
        : `#${id}`;
    const line = lines.get(key);
    if (line) line.notes.push(note);
    else lines.set(key, { key, notes: [note] });
  }
  return [...lines.values()];
}

/** Notes that can be put right without reading them one by one. */
export const isSure = (note: DeskNote): boolean =>
  note.pencil === "red" && note.sure === 3 && note.fixes.length > 0;

/** Marked in the text without being asked: what is wrong, not what may be. */
export const isMarked = (note: DeskNote, turn: Turn | null): boolean =>
  turn && isTurnedTo(turn, note)
    ? !isMany(note.code) || turn.pass === note.pass
    : note.pencil === "red" && note.sure > 1;
