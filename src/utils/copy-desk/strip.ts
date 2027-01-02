/**
 * The galley strip: the whole piece in one line, a bar for every sentence. It
 * shows the rhythm of the sentences, or how they sound, and where the notes are.
 */
import {
  SENTENCE_SIZE,
  sentenceAt,
  type Sentence,
} from "../../../packages/corrector/src";

export const LENSES = ["length", "manner", "warmth", "sight"] as const;
export type Lens = (typeof LENSES)[number];

export interface Bar {
  x: number;
  w: number;
  /** The sentences it stands for, first and last. */
  first: number;
  last: number;
  /** Words, or a place on a scale from -1 to 1. */
  value: number;
  /** The most extreme of its sentences, when it stands for several. */
  peak: number;
  speech: boolean;
}

/** Sentence values beyond this are as far out as the strip can show. */
const FAR = 220;
const WIDEST = 11;
const NARROWEST = 3;

export const onScale = (value: number): number =>
  Math.max(-1, Math.min(1, value / FAR));

/** A sentence's sound, steadied by its neighbours: one alone says little. */
function sounds(all: Int32Array, count: number, lens: Exclude<Lens, "length">) {
  const at = { manner: 5, warmth: 6, sight: 7 }[lens];
  const values = new Float64Array(count);
  const near = [1, 2, 3, 2, 1];
  for (let n = 0; n < count; n++) {
    let [sum, weight] = [0, 0];
    for (let k = -2; k <= 2; k++) {
      const m = n + k;
      if (m < 0 || m >= count) continue;
      const w = near[k + 2] * Math.min(8, all[m * SENTENCE_SIZE + 4]);
      sum += w * all[m * SENTENCE_SIZE + at];
      weight += w;
    }
    values[n] = weight ? onScale(sum / weight) : 0;
  }
  return values;
}

/** Bars for all the sentences of a reading, `width` pixels wide at most. */
export function barsOf(all: Int32Array, width: number, lens: Lens): Bar[] {
  const count = all.length / SENTENCE_SIZE;
  if (!count || width < NARROWEST) return [];
  const block = (n: number) => all[n * SENTENCE_SIZE];
  const words = (n: number) => all[n * SENTENCE_SIZE + 3];
  const said = (n: number) => all[n * SENTENCE_SIZE + 9] === 1;
  const sound = lens === "length" ? null : sounds(all, count, lens);
  const value = (n: number) => (sound ? sound[n] : words(n));

  const most = Math.floor(width / NARROWEST);
  if (count <= most) {
    // Room for every sentence, and for the space between two paragraphs.
    let breaks = 0;
    for (let n = 1; n < count; n++) if (block(n) !== block(n - 1)) breaks++;
    let step = Math.min(WIDEST, width / (count + breaks * 0.6));
    const spaced = step >= 5;
    if (!spaced) step = Math.min(WIDEST, width / count);
    const gap = step >= 7 ? 2 : 1;
    const bars: Bar[] = [];
    let x = 0;
    for (let n = 0; n < count; n++) {
      if (spaced && n && block(n) !== block(n - 1)) x += step * 0.6;
      const v = value(n);
      bars.push({
        x,
        w: step - gap,
        first: n,
        last: n,
        value: v,
        peak: v,
        speech: said(n),
      });
      x += step;
    }
    return bars;
  }
  return Array.from({ length: most }, (_, i) => {
    const first = Math.floor((i * count) / most);
    const last = Math.floor(((i + 1) * count) / most) - 1;
    let [sum, peak, spoken] = [0, 0, 0];
    for (let n = first; n <= last; n++) {
      const v = value(n);
      sum += v;
      if (Math.abs(v) > Math.abs(peak)) peak = v;
      if (said(n)) spoken++;
    }
    const many = last - first + 1;
    return {
      x: i * NARROWEST,
      w: NARROWEST - 1,
      first,
      last,
      value: sum / many,
      peak,
      speech: spoken * 2 > many,
    };
  });
}

/** The bar that stands over a place on the strip. */
export function barAt(bars: readonly Bar[], x: number): Bar | null {
  let best: Bar | null = null;
  for (const bar of bars) {
    if (bar.x > x + 1) break;
    best = bar;
  }
  return best && x <= best.x + best.w + 6 ? best : null;
}

/** The sentence a place in a passage belongs to. */
export function sentenceOf(
  all: Int32Array,
  block: number,
  offset: number,
): number | null {
  let low = 0;
  let high = all.length / SENTENCE_SIZE - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const s: Sentence = sentenceAt(all, middle);
    if (s.block < block || (s.block === block && s.to <= offset))
      low = middle + 1;
    else if (s.block > block || s.from > offset) high = middle - 1;
    else return middle;
  }
  // Between two sentences: the one that comes next in the same passage.
  const next = low * SENTENCE_SIZE;
  return next < all.length && all[next] === block ? low : null;
}

/** The bar a sentence is in. */
export function barOf(bars: readonly Bar[], sentence: number): Bar | null {
  let low = 0;
  let high = bars.length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (bars[middle].last < sentence) low = middle + 1;
    else if (bars[middle].first > sentence) high = middle - 1;
    else return bars[middle];
  }
  return null;
}

/* ── In words ──────────────────────────────────────────────────────────── */

/** The two ends of each scale, and what lies nowhere in particular. */
export const ENDS: Record<Exclude<Lens, "length">, [string, string]> = {
  manner: ["plain", "formal"],
  warmth: ["cool", "warm"],
  sight: ["thought", "seen"],
};

/** A place on a scale, said as one would say it. */
export function sayPlace(lens: Exclude<Lens, "length">, value: number): string {
  const [low, high] = ENDS[lens];
  const far = Math.abs(value);
  const end = value < 0 ? low : high;
  if (far < 0.12) return `between ${low} and ${high}`;
  return far < 0.35 ? `a little ${end}` : far < 0.7 ? end : `very ${end}`;
}

const count = (n: number, one: string) =>
  `${n.toLocaleString("en")} ${one}${n === 1 ? "" : "s"}`;

/** How long a piece takes to read, at the pace most people read prose. */
export function sayMinutes(words: number): string {
  const minutes = words / 238;
  if (minutes < 1) return "under a minute";
  if (minutes < 59.5) return `${Math.round(minutes)} min`;
  const hours = Math.floor((minutes + 15) / 60);
  const half = (minutes + 15) % 60 >= 30;
  return `${hours}${half ? "½" : ""} h`;
}
export const sayWords = (words: number): string => count(words, "word");

/**
 * How easily it reads, from the length of its words and its sentences. The
 * sum is Flesch's; the words for it are ours.
 */
export function sayEase(figures: {
  words: number;
  sentences: number;
  beats: number;
}): { say: string; score: number } | null {
  const { words, sentences, beats } = figures;
  if (words < 100 || !sentences) return null;
  const score = 206.835 - (1.015 * words) / sentences - (84.6 * beats) / words;
  return {
    score: Math.round(Math.max(0, Math.min(100, score))),
    say:
      score >= 80
        ? "very easy to read"
        : score >= 65
          ? "easy to read"
          : score >= 50
            ? "takes some attention"
            : score >= 30
              ? "hard going"
              : "very hard going",
  };
}
