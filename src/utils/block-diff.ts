/**
 * Block-level manuscript diff for the editor's gutter markers.
 *
 * Pure and DOM-free, so it runs in a Web Worker (see block-diff.worker.ts)
 * and in tests. Blocks are the document's top-level nodes, compared by a key
 * (node type plus text). Runs of changed blocks become hunks, the unit the
 * gutter marks and the peek keeps or restores, like a code editor's
 * version-control gutter.
 */
import { MAX_EDIT_DISTANCE, diffWords, myers } from "./text-diff";

export type HunkKind = "added" | "modified" | "removed";

export interface BlockDiffHunk {
  kind: HunkKind;
  /** Top-level block indices in the current (after) document, [start, end). */
  afterStart: number;
  afterEnd: number;
  /** Top-level block indices in the previous (before) document, [start, end). */
  beforeStart: number;
  beforeEnd: number;
  /**
   * For modified hunks: character ranges, relative to the after blocks'
   * texts joined with "\n", of words that are new. Lets the editor highlight
   * changed words inside the passage itself.
   */
  inserted: Array<[number, number]>;
  /**
   * For modified hunks: words that were removed, each with the offset (in the
   * same joined after text) where it stood. Shown struck through in place.
   */
  deleted: Array<{ at: number; text: string }>;
}

export interface BlockDiffInput {
  /** Comparison key per block: type plus text, so a retyped block differs. */
  before: string[];
  after: string[];
  /** Plain text per block, for the word-level pass on modified hunks. */
  beforeText: string[];
  afterText: string[];
}

/** Above this many changed blocks, skip the word pass (marks stay per block). */
const WORD_PASS_LIMIT = 200;

export function diffBlocks(input: BlockDiffInput): BlockDiffHunk[] {
  const { before, after } = input;
  // Common prefix and suffix are free; only the middle needs aligning.
  let start = 0;
  while (
    start < before.length &&
    start < after.length &&
    before[start] === after[start]
  )
    start++;
  let endB = before.length;
  let endA = after.length;
  while (endB > start && endA > start && before[endB - 1] === after[endA - 1]) {
    endB--;
    endA--;
  }
  if (start === endB && start === endA) return [];
  const aligned = myers(
    before.slice(start, endB),
    after.slice(start, endA),
    MAX_EDIT_DISTANCE,
  ) ??
    // Too different to align cheaply: one replacement for the whole middle.
    [
      ...before
        .slice(start, endB)
        .map(() => ({ op: "delete" as const, text: "" })),
      ...after
        .slice(start, endA)
        .map(() => ({ op: "insert" as const, text: "" })),
    ];
  const hunks: BlockDiffHunk[] = [];
  let b = start;
  let a = start;
  let wordBudget = WORD_PASS_LIMIT;
  for (let i = 0; i < aligned.length; ) {
    if (aligned[i].op === "equal") {
      a++;
      b++;
      i++;
      continue;
    }
    const beforeStart = b;
    const afterStart = a;
    while (i < aligned.length && aligned[i].op !== "equal") {
      if (aligned[i].op === "delete") b++;
      else a++;
      i++;
    }
    const kind: HunkKind =
      b === beforeStart ? "added" : a === afterStart ? "removed" : "modified";
    const hunk: BlockDiffHunk = {
      kind,
      afterStart,
      afterEnd: a,
      beforeStart,
      beforeEnd: b,
      inserted: [],
      deleted: [],
    };
    if (kind === "modified" && wordBudget > 0) {
      wordBudget -= a - afterStart;
      const words = wordChanges(
        input.beforeText.slice(beforeStart, b).join("\n"),
        input.afterText.slice(afterStart, a).join("\n"),
      );
      hunk.inserted = words.inserted;
      hunk.deleted = words.deleted;
    }
    hunks.push(hunk);
  }
  return hunks;
}

/**
 * Word-level changes between two passages: ranges of `after` (character
 * offsets) that are new, and removed words with the offset in `after` where
 * they stood.
 */
export function wordChanges(
  before: string,
  after: string,
): Pick<BlockDiffHunk, "inserted" | "deleted"> {
  const inserted: Array<[number, number]> = [];
  const deleted: Array<{ at: number; text: string }> = [];
  let offset = 0;
  for (const part of diffWords(before, after)) {
    if (part.op === "delete") {
      if (part.text.trim()) deleted.push({ at: offset, text: part.text });
      continue;
    }
    const end = offset + part.text.length;
    if (part.op === "insert" && part.text.trim()) {
      // Highlight the words, not the spaces around them.
      const lead = part.text.length - part.text.trimStart().length;
      const trail = part.text.length - part.text.trimEnd().length;
      inserted.push([offset + lead, end - trail]);
    }
    offset = end;
  }
  return { inserted, deleted };
}

/** Ranges of `after` (character offsets) that are new relative to `before`. */
export function insertedRanges(
  before: string,
  after: string,
): Array<[number, number]> {
  return wordChanges(before, after).inserted;
}
