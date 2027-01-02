/**
 * Tying a filed thing to its passage.
 *
 * An anchor keeps the words themselves, the words either side, and where they
 * stood. While the chapter is open the editor carries anchors through every
 * edit (`story-line.ts`); this finds them again whenever the text arrives some
 * other way: a reload, another chapter, a pasted-back section, a restored
 * version. When the words are gone it says so rather than settle on a
 * neighbour, and the old quotation stays for the writer to tie again.
 */
import type { StoryAnchor } from "./types";

const CONTEXT = 48;

/** Typography folded away, one character for one, so offsets still hold. */
const folds = new Map<string, string>();
export function fold(text: string): string {
  const known = folds.get(text);
  if (known !== undefined) return known;
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    switch (c) {
      case "“":
      case "”":
      case "„":
        out += '"';
        break;
      case "‘":
      case "’":
        out += "'";
        break;
      case "–":
      case "—":
        out += "-";
        break;
      case " ":
      case "\n":
      case "\t":
        out += " ";
        break;
      default: {
        const lower = c.toLowerCase();
        out += lower.length === 1 ? lower : c;
      }
    }
  }
  if (text.length > 400) {
    // Whole chapters are folded once per version, not once per anchor.
    if (folds.size > 160) folds.delete(folds.keys().next().value!);
    folds.set(text, out);
  }
  return out;
}

export interface PlacedAnchor {
  from: number;
  to: number;
  /** The words between are no longer exactly the ones that were filed. */
  edited: boolean;
}

export function makeAnchor(
  folio: string,
  text: string,
  from: number,
  to: number,
): StoryAnchor {
  while (from < to && /\s/.test(text[from])) from++;
  while (to > from && /\s/.test(text[to - 1])) to--;
  return {
    folio,
    quote: text.slice(from, to),
    before: text.slice(Math.max(0, from - CONTEXT), from),
    after: text.slice(to, to + CONTEXT),
    at: from,
  };
}

function agreement(
  text: string,
  from: number,
  to: number,
  before: string,
  after: string,
) {
  let score = 0;
  for (
    let i = 1;
    i <= before.length &&
    from - i >= 0 &&
    text[from - i] === before[before.length - i];
    i++
  )
    score++;
  for (let i = 0; i < after.length && text[to + i] === after[i]; i++) score++;
  return score;
}

/** The words changed but their neighbours did not. */
function betweenNeighbours(
  text: string,
  length: number,
  before: string,
  after: string,
  at: number,
): PlacedAnchor | null {
  const head = before.slice(-24);
  const tail = after.slice(0, 24);
  if (head.trim().length < 8 || tail.trim().length < 8) return null;
  let best: PlacedAnchor | null = null;
  let nearest = Infinity;
  for (let i = text.indexOf(head); i >= 0; i = text.indexOf(head, i + 1)) {
    const from = i + head.length;
    const to = text.indexOf(tail, from);
    if (to < 0) break;
    if (to <= from || to - from > length * 2 + 120) continue;
    const distance = Math.abs(from - at);
    if (distance < nearest) {
      nearest = distance;
      best = { from, to, edited: true };
    }
  }
  return best;
}

const WORD = /[\p{L}\p{N}']+/gu;

/** Most of the words are still there, in one place. */
function mostOf(text: string, quote: string): PlacedAnchor | null {
  const wanted = new Map<string, number>();
  let size = 0;
  for (const [word] of quote.matchAll(WORD)) {
    size++;
    if (word.length > 3) wanted.set(word, (wanted.get(word) ?? 0) + 1);
  }
  const need = [...wanted.values()].reduce((a, b) => a + b, 0);
  if (need < 4) return null;
  const tokens = [...text.matchAll(WORD)].map((m) => ({
    word: m[0],
    from: m.index,
    to: m.index + m[0].length,
  }));
  const have = new Map<string, number>();
  const window = Math.ceil(size * 1.3);
  let score = 0;
  let best = 0;
  let end = -1;
  for (let i = 0; i < tokens.length; i++) {
    const enter = tokens[i].word;
    const limit = wanted.get(enter);
    if (limit) {
      const n = (have.get(enter) ?? 0) + 1;
      have.set(enter, n);
      if (n <= limit) score++;
    }
    const leave = tokens[i - window]?.word;
    const left = leave && wanted.get(leave);
    if (leave && left) {
      const n = have.get(leave)! - 1;
      have.set(leave, n);
      if (n < left) score--;
    }
    if (score > best) {
      best = score;
      end = i;
    }
  }
  if (best / need < 0.6) return null;
  const inside = tokens.slice(Math.max(0, end - window + 1), end + 1);
  const first = inside.find((t) => wanted.has(t.word))!;
  return { from: first.from, to: inside[inside.length - 1].to, edited: true };
}

const placed = new WeakMap<
  StoryAnchor,
  { text: string; place: PlacedAnchor | null }
>();

/** Find an anchor's words in this version of its chapter. */
export function placeAnchor(
  text: string,
  anchor: StoryAnchor,
): PlacedAnchor | null {
  // The wall is worked out again on every change; most anchors have not moved.
  const known = placed.get(anchor);
  if (known && known.text === text) return known.place;
  const place = find(text, anchor);
  placed.set(anchor, { text, place });
  return place;
}

function find(text: string, anchor: StoryAnchor): PlacedAnchor | null {
  const page = fold(text);
  const quote = fold(anchor.quote);
  if (!quote.trim()) return null;
  const before = fold(anchor.before);
  const after = fold(anchor.after);

  let best = -1;
  let bestScore = -1;
  let hits = 0;
  for (
    let i = page.indexOf(quote);
    i >= 0 && hits < 500;
    i = page.indexOf(quote, i + 1)
  ) {
    hits++;
    const score = agreement(page, i, i + quote.length, before, after);
    if (
      score > bestScore ||
      (score === bestScore &&
        Math.abs(i - anchor.at) < Math.abs(best - anchor.at))
    ) {
      best = i;
      bestScore = score;
    }
  }
  if (best >= 0) {
    const sure =
      bestScore >= 6 ||
      quote.length >= 16 ||
      (hits === 1 && quote.length >= 6) ||
      best === anchor.at;
    if (sure) return { from: best, to: best + quote.length, edited: false };
  }
  return (
    betweenNeighbours(page, quote.length, before, after, anchor.at) ??
    mostOf(page, quote)
  );
}

/** Whether keeping an anchor as it is would lose anything. */
export const sameAnchor = (a: StoryAnchor, b: StoryAnchor): boolean =>
  a.folio === b.folio &&
  a.quote === b.quote &&
  a.before === b.before &&
  a.after === b.after &&
  Math.abs(a.at - b.at) < 400;
