import type { Case, Finding, House, Note, Passage, Reading } from "./protocol";

/** What the page asks the worker. */
export type Ask = { id: number } & (
  | {
      kind: "read";
      /** A newer reading on the same desk overtakes an older one. */
      desk: string;
      house: House;
      passages: Passage[];
    }
  | {
      kind: "words";
      house: House;
      passage: Passage;
      offset: number;
      most: number;
    }
  /** A loose line, read by itself and not remembered. */
  | { kind: "line"; house: House; passage: Passage }
  | { kind: "notes" }
);

export type Told = Reading | Case | Finding[] | Note[] | null;

export type Tell =
  | { id: number; kind: "told"; told: Told }
  | { id: number; kind: "failed"; message: string }
  /** How much of a long piece has been read, 0 to 1. */
  | { id: number; kind: "so-far"; part: number }
  /** While the words are still on their way: how much is here, 0 to 1. */
  | { kind: "opening"; part: number };
