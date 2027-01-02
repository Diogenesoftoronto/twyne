/**
 * The type case: words that could stand in place of one, laid out by how they
 * sound beside it. Up is more formal and to the right is warmer, or upwards is
 * what can be seen, whichever the writer asks for.
 */
import type { Case, Choice, Kin } from "../../../packages/corrector/src";

export type Upwards = "manner" | "sight";

/** Closer than this to the word itself, a choice sounds much like it. */
const LIKE = 105;
const PER_CELL = 5;

/** -1, 0 or 1: which way a choice leans from the word. */
const lean = (by: number): number => (by > LIKE ? 1 : by < -LIKE ? -1 : 0);

export interface Cell {
  up: number;
  right: number;
  choices: Choice[];
}

/** Nine compartments, from the top left. The word itself is in the middle. */
export function layCase(
  {
    manner,
    sight,
    warmth,
    choices,
  }: Pick<Case, "manner" | "sight" | "warmth" | "choices">,
  upwards: Upwards,
): Cell[] {
  const cells: Cell[] = [1, 0, -1].flatMap((up) =>
    [-1, 0, 1].map((right) => ({ up, right, choices: [] })),
  );
  const from = upwards === "manner" ? manner : sight;
  for (const choice of choices) {
    const up = lean(choice[upwards] - from);
    const right = lean(choice.warmth - warmth);
    const cell = cells[(1 - up) * 3 + right + 1];
    if (cell.choices.length < PER_CELL) cell.choices.push(choice);
  }
  return cells;
}

const UP: Record<Upwards, [string, string]> = {
  manner: ["plainer", "more formal"],
  sight: ["more thought than seen", "easier to see"],
};

/** How a compartment sounds beside the word: “plainer and warmer”. */
export function sayCell({ up, right }: Cell, upwards: Upwards): string {
  const parts = [
    up && UP[upwards][up > 0 ? 1 : 0],
    right && (right > 0 ? "warmer" : "cooler"),
  ].filter(Boolean);
  return parts.length ? parts.join(" and ") : "sounds much the same";
}

const KIN: Record<Kin, (word: string) => string> = {
  same: () => "means the same",
  near: () => "means something near it",
  kind: (word) => `more particular than “${word}”`,
  wider: (word) => `wider than “${word}”`,
};
export const sayKin = (kin: Kin, word: string): string => KIN[kin](word);

/** The few worth showing without opening the case: near first, then apt. */
export function atHand(choices: readonly Choice[], most: number): Choice[] {
  const rank: Record<Kin, number> = { same: 0, near: 1, kind: 1, wider: 2 };
  return [...choices]
    .sort((a, b) => rank[a.kin] - rank[b.kin] || b.suits - a.suits)
    .slice(0, most);
}
