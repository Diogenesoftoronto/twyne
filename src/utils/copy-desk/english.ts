/** Whether a piece is English, and which English it is. */
import type { Dialect } from "../../../packages/corrector/src";
import { SPELLING_PAIRS } from "../living-desk/style-sheet";

export const DIALECT_WORDS: Record<Dialect, { name: string; short: string }> = {
  us: { name: "American", short: "US" },
  gb: { name: "British", short: "GB" },
  ca: { name: "Canadian", short: "CA" },
  au: { name: "Australian", short: "AU" },
};

/** Small words that make up a third of any English text, and of no other. */
const SMALL = new Set(
  "the of and to in is that it was for on with he she as his her at by had not but from they you we this have which or be are were an my your their so if when what there out up said him them would who all been has more".split(
    " ",
  ),
);

/** A few words prove nothing, so they pass. */
export function isEnglish(text: string): boolean {
  const words =
    text
      .slice(0, 20_000)
      .toLowerCase()
      .match(/\p{L}+/gu) ?? [];
  if (words.length < 12) return true;
  return words.filter((word) => SMALL.has(word)).length / words.length > 0.16;
}

/** en-GB, en_AU: the dialect a language tag names, if it names one. */
export function dialectOf(language: string | null | undefined): Dialect | null {
  const region = /^en[-_]([a-z]{2})\b/i.exec(language ?? "")?.[1].toLowerCase();
  if (!region) return null;
  if (region === "us" || region === "ca" || region === "au") return region;
  // Everywhere else that writes English writes it much as London does.
  return region === "nz" ? "au" : "gb";
}

/** Both forms are at home on both sides of the water. */
const SHARED = new Set<string>([
  "gray",
  "grey",
  "toward",
  "towards",
  "dialogue",
]);
const SIDES = new Map<string, number>(
  SPELLING_PAIRS.flatMap((pair) =>
    pair
      .map((word, side) => [word, side === 0 ? -1 : 1] as const)
      .filter(([word]) => !SHARED.has(word)),
  ),
);

/**
 * The English a piece is written in: what its own spellings say, then what the
 * writer's browser says.
 */
export function guessDialect(
  text: string,
  languages: readonly string[],
): Dialect {
  const home = languages.map(dialectOf).find((dialect) => dialect !== null);
  let sum = 0;
  for (const word of text.toLowerCase().match(/[a-z]+/g) ?? [])
    sum += SIDES.get(word) ?? 0;
  if (sum < 0) return "us";
  if (sum > 0) return home && home !== "us" ? home : "gb";
  return home ?? "us";
}
