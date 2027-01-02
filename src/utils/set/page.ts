/**
 * The manuscript as the set reads it: scenes, and the sentences in them.
 *
 * Nothing is written into the document. Words are remembered with a little of
 * what stands around them, and looked for again each time.
 */
import type { Node as PmNode } from "@tiptap/pm/model";
import {
  posAtOffset,
  segmentDocument,
  type Block,
} from "../living-desk/segment";
import type { PageWords, SetScene } from "./model";

export interface PageLine {
  /** Its place in the scene, from 0. */
  n: number;
  text: string;
  /** The same length, with everything said aloud blanked out. */
  narration: string;
  /** ProseMirror positions. */
  from: number;
  to: number;
  block: Block;
  /** Where it starts in its block's text. */
  offset: number;
}

export interface PageScene {
  order: number;
  heading?: string;
  from: number;
  to: number;
  lines: PageLine[];
}

const flat = (text: string) => text.replace(/\s+/gu, " ").trim();
const wordsOf = (text: string) =>
  new Set(text.toLocaleLowerCase().match(/[\p{L}\p{N}]{3,}/gu));
const homes = new WeakMap<readonly PageScene[], Map<string, number>>();

/**
 * The scene some saved words belong to: the one that has them, or, when the
 * writer has changed them since, the one that has most of them left.
 */
export function homeOf(pages: readonly PageScene[], passage: string): number {
  const known = homes.get(pages) ?? new Map<string, number>();
  homes.set(pages, known);
  const found = known.get(passage);
  if (found !== undefined) return found;
  const texts = pages.map((page) =>
    flat(page.lines.map((line) => line.text).join(" ")),
  );
  const start = flat(passage).slice(0, 60);
  let home = texts.findIndex((text) => text.includes(start));
  if (home < 0) {
    const ours = [...wordsOf(passage)];
    const left = texts.map((text) => {
      const theirs = wordsOf(text);
      return ours.filter((word) => theirs.has(word)).length;
    });
    home = Math.max(0, left.indexOf(Math.max(0, ...left)));
  }
  known.set(passage, home);
  return home;
}

const BREAKS = new Set(["sceneBreak", "horizontalRule"]);
const ORNAMENT = /^\s*(?:[*#•·~_—–-]\s*){1,9}$/u;
const SHORT_FORM =
  /(?:^|[\s(“"‘'])(?:Mr|Mrs|Ms|Mx|Dr|St|Prof|Capt|Col|Gen|Lt|Sgt|Rev|Hon|Jr|Sr|vs|No|\p{Lu})\.\s*$/u;

const cuts = new Map<string, [number, number][]>();

/** Where each sentence starts and ends. A tag after speech stays with it. */
export function sentencesIn(text: string): [number, number][] {
  const known = cuts.get(text);
  if (known) return known;
  const parts =
    typeof Intl.Segmenter === "function"
      ? [
          ...new Intl.Segmenter("en", { granularity: "sentence" }).segment(
            text,
          ),
        ].map(
          ({ index, segment }) =>
            [index, index + segment.length] as [number, number],
        )
      : [...text.matchAll(/[^.!?]+(?:[.!?]+[”’"')]*\s*)?|\S+/gu)].map(
          (found) =>
            [found.index, found.index + found[0].length] as [number, number],
        );
  const joined: [number, number][] = [];
  for (const [from, to] of parts) {
    const last = joined[joined.length - 1];
    if (
      last &&
      (/^\s*\p{Ll}/u.test(text.slice(from, to)) ||
        SHORT_FORM.test(text.slice(last[0], last[1])))
    )
      last[1] = to;
    else joined.push([from, to]);
  }
  const lines = joined.flatMap(([from, to]): [number, number][] => {
    const said = text.slice(from, to);
    const start = from + (said.length - said.trimStart().length);
    const end = from + said.trimEnd().length;
    return end > start ? [[start, end]] : [];
  });
  if (cuts.size > 6000) cuts.clear();
  cuts.set(text, lines);
  return lines;
}

const SPEECH = new RegExp(
  [
    "“[^”]*(?:”|$)",
    '"[^"]*(?:"|$)',
    "(?<=^|[\\s(—–])‘(?:[^’]|’(?=\\p{L}))*(?:’|$)",
    "(?<=^|[\\s(—–])'(?:[^']|'(?=\\p{L}))*'(?!\\p{L})",
  ].join("|"),
  "gu",
);

/** What is said aloud is not what is so, so it is blanked before reading. */
export const withoutSpeech = (text: string): string =>
  text.replace(SPEECH, (said) => " ".repeat(said.length));

const read = new WeakMap<PmNode, PageScene[]>();

export function pageScenes(doc: PmNode): PageScene[] {
  const known = read.get(doc);
  if (known) return known;
  const breaks: number[] = [];
  doc.descendants((node, pos) => {
    if (BREAKS.has(node.type.name)) breaks.push(pos);
    return !node.isTextblock;
  });
  const scenes: PageScene[] = [];
  let heading: string | undefined;
  let open: PageScene | null = null;
  let nextBreak = 0;
  for (const block of segmentDocument(doc).blocks) {
    while (nextBreak < breaks.length && breaks[nextBreak] < block.pos) {
      nextBreak++;
      open = null;
    }
    if (block.kind === "heading") {
      heading = block.text.trim() || undefined;
      open = null;
      continue;
    }
    if (ORNAMENT.test(block.text)) {
      open = null;
      continue;
    }
    const sentences = sentencesIn(block.text);
    if (!sentences.length) continue;
    if (!open) {
      open = {
        order: scenes.length,
        ...(heading ? { heading } : {}),
        from: posAtOffset(block, 0),
        to: 0,
        lines: [],
      };
      scenes.push(open);
    }
    const quiet = withoutSpeech(block.text);
    for (const [from, to] of sentences)
      open.lines.push({
        n: open.lines.length,
        text: block.text.slice(from, to),
        narration: quiet.slice(from, to),
        from: posAtOffset(block, from),
        to: posAtOffset(block, to, true),
        block,
        offset: from,
      });
    open.to = posAtOffset(block, block.text.length, true);
  }
  read.set(doc, scenes);
  return scenes;
}

/** The scene and sentence a caret is in, or the last one before it. */
export function placeOnPage(
  scenes: readonly PageScene[],
  pos: number,
): { scene: PageScene; line: PageLine } | null {
  let scene = scenes[0];
  for (const candidate of scenes) if (candidate.from <= pos) scene = candidate;
  if (!scene) return null;
  let line = scene.lines[0];
  for (const candidate of scene.lines)
    if (candidate.from <= pos) line = candidate;
  return line ? { scene, line } : null;
}

const AROUND = 48;

export function wordsFor(
  folioId: string,
  line: PageLine,
  from = 0,
  to = line.text.length,
): PageWords {
  const { text } = line.block;
  const start = line.offset + from;
  const end = line.offset + to;
  const before = text.slice(Math.max(0, start - AROUND), start);
  const after = text.slice(end, end + AROUND);
  return {
    folioId,
    quote: text.slice(start, end),
    ...(before.trim() ? { before } : {}),
    ...(after.trim() ? { after } : {}),
  };
}

const tokens = (text: string): Set<string> =>
  new Set(
    text.toLocaleLowerCase().match(/[\p{L}\p{N}]+(?:['’]\p{L}+)?/gu) ?? [],
  );

function shared(a: string, b: string, fromEnd: boolean): number {
  const most = Math.min(a.length, b.length);
  let same = 0;
  while (
    same < most &&
    (fromEnd
      ? a[a.length - 1 - same] === b[b.length - 1 - same]
      : a[same] === b[same])
  )
    same++;
  return same / AROUND;
}

export interface FoundWords {
  line: number;
  /** Within the sentence. */
  from: number;
  to: number;
  /** The words themselves are still there, not only something like them. */
  exact: boolean;
}

/** Look for remembered words, and failing that for the sentence they became. */
export function findWords(
  lines: readonly PageLine[],
  words: PageWords,
): FoundWords | null {
  let best: (FoundWords & { score: number }) | null = null;
  lines.forEach((line, n) => {
    for (
      let at = line.text.indexOf(words.quote);
      at >= 0;
      at = line.text.indexOf(words.quote, at + 1)
    ) {
      const { text } = line.block;
      const start = line.offset + at;
      const end = start + words.quote.length;
      const score =
        shared(text.slice(0, start), words.before ?? "", true) +
        shared(text.slice(end), words.after ?? "", false);
      if (!best || score > best.score)
        best = {
          line: n,
          from: at,
          to: at + words.quote.length,
          exact: true,
          score,
        };
    }
  });
  if (best) return best;
  const whole = tokens(words.quote).size >= 4;
  const wanted = tokens(
    whole
      ? words.quote
      : `${words.before ?? ""} ${words.quote} ${words.after ?? ""}`,
  );
  if (wanted.size < 3) return null;
  lines.forEach((line, n) => {
    const here = tokens(line.text);
    let same = 0;
    for (const word of wanted) if (here.has(word)) same++;
    const score =
      same / (whole ? Math.max(wanted.size, here.size) : wanted.size);
    if (score >= 0.6 && (!best || score > best.score))
      best = { line: n, from: 0, to: line.text.length, exact: false, score };
  });
  return best;
}

/**
 * Which staging belongs to which stretch of the page. Scenes are written,
 * split and moved about, so they are known by their words and not by number.
 */
export function matchScenes(
  pages: readonly PageScene[],
  kept: readonly SetScene[],
): { byOrder: Map<number, SetScene>; loose: SetScene[] } {
  const pairs = kept.flatMap((scene) =>
    pages.flatMap((page) => {
      const opening = findWords(page.lines, scene.opening);
      const held = scene.moments.filter(
        (moment) => findWords(page.lines, moment.words)?.exact,
      ).length;
      const score =
        (opening
          ? (opening.line === 0 ? 3 : 2) * (opening.exact ? 1 : 0.7)
          : 0) +
        held +
        (page.order === scene.order ? 0.5 : 0);
      return score >= 1 ? [{ scene, page, score }] : [];
    }),
  );
  pairs.sort((p, q) => q.score - p.score);
  const byOrder = new Map<number, SetScene>();
  const used = new Set<string>();
  for (const { scene, page } of pairs) {
    if (used.has(scene.id) || byOrder.has(page.order)) continue;
    byOrder.set(page.order, scene);
    used.add(scene.id);
  }
  return { byOrder, loose: kept.filter((scene) => !used.has(scene.id)) };
}
