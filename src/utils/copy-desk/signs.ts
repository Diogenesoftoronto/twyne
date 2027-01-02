/**
 * What each note looks like at a glance: the pencil it is made with, and the
 * sign a copy editor would write in the margin beside it.
 */
import type { Finding, Pass } from "../../../packages/corrector/src";

/** Red puts right what is wrong. Blue only asks. */
export type Pencil = "red" | "blue";

export const PENCIL_PASSES: Record<Pencil, readonly Pass[]> = {
  red: ["slips", "grammar", "points"],
  blue: ["tighten", "words", "voice", "house"],
};
export const PENCILS = ["red", "blue"] as const satisfies readonly Pencil[];

export const pencilOf = (pass: Pass): Pencil =>
  PENCIL_PASSES.red.includes(pass) ? "red" : "blue";

/** What each pass is called and what it looks for. */
export const PASS_WORDS: Record<Pass, { name: string; hint: string }> = {
  slips: {
    name: "Slips",
    hint: "Spelling, capitals, and words written for one another",
  },
  grammar: { name: "Grammar", hint: "Agreement, verb forms, missing words" },
  points: { name: "Points", hint: "Commas, stops, hyphens and speech marks" },
  tighten: { name: "Tighten", hint: "Words that could go, and long sentences" },
  words: {
    name: "Words",
    hint: "Echoes, worn phrases, vague and office words",
  },
  voice: { name: "Voice", hint: "Tone, tense and rhythm, against the rest" },
  house: {
    name: "House",
    hint: "One spelling, one hyphen, one kind of quotation mark",
  },
};

/** The sign in the margin. Editors have written these for a long time. */
const SIGNS: Record<string, string> = {
  spelling: "sp",
  unknown: "sp?",
  twice: "rep",
  capital: "cap",
  "capital-i": "cap",
  "sentence-capital": "cap",
  "one-word": "close",
  "two-words": "sep",
  apostrophe: "’",
  confused: "ww",
  slip: "ww",
  eggcorn: "ww",
  belonging: "’s",
  calendar: "date",

  article: "art",
  agreement: "agr",
  number: "agr",
  "after-modal": "vb",
  participle: "vb",
  "could-of": "vb",
  "used-to": "vb",
  pronoun: "pron",
  compare: "comp",
  fewer: "ww",
  negative: "neg",
  preposition: "prep",
  adverb: "adv",
  "missing-word": "miss",
  "word-form": "form",
  collocation: "idiom",

  splice: "cs",
  "opening-comma": ",",
  "joining-comma": ",",
  "said-comma": ",”",
  "said-missing": ",”",
  "said-capital": "lc",
  "space-before": "sp#",
  "space-after": "sp#",
  spaces: "sp#",
  unclosed: "”",
  unopened: "“",
  question: "?",
  "full-stop": ".",
  "doubled-point": "pt",
  hyphen: "hyph",
  "hyphen-number": "hyph",
  "no-hyphen": "hyph",
  "plural-apostrophe": "’",

  wordy: "wdy",
  redundant: "twice",
  filler: "cut?",
  passive: "pass",
  "hidden-verb": "verb",
  "there-is": "late",
  long: "long",
  filter: "filt",

  echo: "echo",
  cliche: "worn",
  vague: "vag",
  jargon: "plain",
  overused: "much",
  "same-start": "start",
  "same-meaning": "same",
  stronger: "weak",

  register: "tone",
  rhythm: "beat",
  tense: "tense",
  hedges: "hedge",
  exclaims: "!",

  "other-spelling": "sp",
  "mixed-spelling": "var",
  "mixed-hyphen": "var",
  "mixed-capital": "var",
  "near-name": "name?",
  "mixed-quotes": "“ ”",
  "mixed-dash": "—",
  digits: "num",
  inclusive: "kind",
};
export const signOf = (code: string): string => SIGNS[code] ?? "qy";

/** Notes on a whole sentence. The text shows where it starts, not all of it. */
const WHOLE = new Set([
  "long",
  "same-meaning",
  "register",
  "rhythm",
  "same-start",
  "hedges",
  "exclaims",
]);
export const isWhole = (code: string): boolean => WHOLE.has(code);

/** Notes there may be dozens of. The text shows them when they are asked for. */
export const isMany = (code: string): boolean => code === "overused";

/** Notes about one word, where the type case has something to offer. */
const WORDS = new Set([
  "echo",
  "vague",
  "overused",
  "stronger",
  "jargon",
  "same-start",
  "cliche",
]);
export const asksForWords = (code: string): boolean => WORDS.has(code);

/** Notes a word or a name can be kept from. */
const KEEPS = new Set(["spelling", "unknown", "capital", "near-name"]);
export const isKeepable = (finding: Pick<Finding, "code">): boolean =>
  KEEPS.has(finding.code);

/** Notes that only hold once the paragraph is finished. */
const UNFINISHED = new Set([
  "full-stop",
  "unclosed",
  "question",
  "missing-word",
  "sentence-capital",
  "said-missing",
]);
export const waitsForTheEnd = (code: string): boolean => UNFINISHED.has(code);
