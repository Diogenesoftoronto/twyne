/** What the corrector is asked, and what it answers. */

/** In the engine's own order: a dialect is its place in this list. */
export const DIALECTS = ["us", "gb", "ca", "au"] as const;
export type Dialect = (typeof DIALECTS)[number];

/** In the engine's own order. A quotation is read for slips of the pen only. */
export const SORTS = [
  "paragraph",
  "heading",
  "item",
  "verse",
  "quotation",
] as const;
export type Sort = (typeof SORTS)[number];

/** The passes a copy editor makes, in the order they are made. */
export const PASSES = [
  "slips",
  "grammar",
  "points",
  "tighten",
  "words",
  "voice",
  "house",
] as const;
export type Pass = (typeof PASSES)[number];

export interface Passage {
  sort: Sort;
  text: string;
}

export interface Finding {
  /** Which passage of the reading. */
  block: number;
  /** UTF-16 offsets into that passage. */
  from: number;
  to: number;
  code: string;
  pass: Pass;
  title: string;
  /** One line about these words. `*…*` marks words that are quoted. */
  say: string;
  /** The reason, which holds anywhere. */
  why: string;
  /** 1 perhaps, 2 likely, 3 sure. */
  sure: 1 | 2 | 3;
  /** Findings about the same thing carry the same group. */
  group: string;
  /** Best first. An empty one takes the words out. */
  fixes: string[];
}

export interface Figures {
  words: number;
  /** Words that somebody speaks. */
  speech: number;
  /** Syllables. */
  beats: number;
  sentences: number;
  /** Words in a sentence, in hundredths, and how far that strays. */
  mean: number;
  spread: number;
  /** Plain to formal, cool to warm, thought to seen: thousandths, about 0. */
  manner: number;
  warmth: number;
  sight: number;
  /** 1 past, 2 present, 0 neither for sure. */
  tense: number;
  /** How far the manner of one word usually strays in this piece. */
  strays: number;
}

/** One sentence, as the galley strip draws it. */
export interface Sentence {
  block: number;
  from: number;
  to: number;
  words: number;
  /** Words that carry meaning; without any, the scales say nothing. */
  weighed: number;
  manner: number;
  warmth: number;
  sight: number;
  tense: number;
  speech: boolean;
}

/** Numbers for each sentence in `Reading.sentences`, in the order above. */
export const SENTENCE_SIZE = 10;

export function sentenceAt(all: Int32Array, n: number): Sentence {
  const at = n * SENTENCE_SIZE;
  return {
    block: all[at],
    from: all[at + 1],
    to: all[at + 2],
    words: all[at + 3],
    weighed: all[at + 4],
    manner: all[at + 5],
    warmth: all[at + 6],
    sight: all[at + 7],
    tense: all[at + 8],
    speech: all[at + 9] === 1,
  };
}

export interface Reading {
  /** In the order of the text. */
  findings: Finding[];
  /** Flat, so that a novel's worth crosses from the worker for nothing. */
  sentences: Int32Array;
  figures: Figures;
  /** Names the reading came across that no dictionary has. */
  names: string[];
  /** Passages the engine could not read. */
  skipped: number;
}

/** How a choice is related to the word it could replace. */
export type Kin = "same" | "near" | "kind" | "wider";

export interface Choice {
  word: string;
  kin: Kin;
  /** Replace from here (*an* may have to become *a*) with `fix`. */
  from: number;
  fix: string;
  manner: number;
  warmth: number;
  sight: number;
  /** How well it suits the sentence, in thousandths. */
  suits: number;
}

/** The type case, opened at one word. */
export interface Case {
  word: string;
  from: number;
  to: number;
  manner: number;
  warmth: number;
  sight: number;
  choices: Choice[];
}

export interface Note {
  code: string;
  pass: Pass;
  title: string;
  say: string;
  why: string;
}

/** What a reading depends on besides the text. */
export interface House {
  dialect: Dialect;
  /** Words and names that are never wrong. */
  kept: readonly string[];
}
