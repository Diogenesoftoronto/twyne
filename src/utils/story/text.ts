/**
 * The manuscript as the wall reads it: chapters of plain text, cut into scenes.
 *
 * The open chapter comes from the live document and every other one from its
 * stored HTML. Both give the same text, so a passage filed in one is found in
 * the other. Chapter text is the text blocks joined by newlines; empty blocks
 * are skipped and remembered only as a gap.
 */
import type { Node as PmNode } from "@tiptap/pm/model";
import type { SceneNote } from "./types";
import { placeAnchor } from "./anchors";

export interface StoryBlock {
  kind: "heading" | "paragraph" | "quote" | "code" | "other" | "break";
  level?: number;
  text: string;
  /** Where the block begins in the chapter's text. */
  at: number;
  /** The writer left an empty line before it. */
  gap?: boolean;
  /** Document positions of the text; only when read from a live document. */
  runs?: { offset: number; length: number; pos: number }[];
}

export interface ChapterText {
  folio: string;
  title: string;
  text: string;
  blocks: StoryBlock[];
}

function assemble(
  folio: string,
  title: string,
  found: Omit<StoryBlock, "at">[],
): ChapterText {
  const blocks: StoryBlock[] = [];
  let text = "";
  let gap = false;
  for (const block of found) {
    if (block.kind === "break") {
      blocks.push({ ...block, at: text.length });
      gap = false;
      continue;
    }
    if (!block.text.trim()) {
      gap = blocks.length > 0;
      continue;
    }
    if (text) text += "\n";
    blocks.push({ ...block, at: text.length, ...(gap ? { gap } : {}) });
    text += block.text;
    gap = false;
  }
  return { folio, title, text, blocks };
}

const BREAKS = new Set(["horizontalRule", "sceneBreak"]);

export function chapterFromDoc(
  folio: string,
  title: string,
  doc: PmNode,
): ChapterText {
  const found: Omit<StoryBlock, "at">[] = [];
  const walk = (parent: PmNode, base: number, quoted: boolean) => {
    parent.forEach((node, offset) => {
      const pos = base + offset;
      if (BREAKS.has(node.type.name)) {
        found.push({ kind: "break", text: "" });
        return;
      }
      if (!node.isTextblock) {
        if (!node.isAtom && node.childCount)
          walk(node, pos + 1, quoted || node.type.name === "blockquote");
        return;
      }
      let text = "";
      const runs: NonNullable<StoryBlock["runs"]> = [];
      node.descendants((child, at) => {
        const words = child.isText
          ? child.text!
          : child.type.name === "hardBreak"
            ? "\n"
            : "";
        if (!words) return;
        runs.push({
          offset: text.length,
          length: words.length,
          pos: pos + 1 + at,
        });
        text += words;
      });
      const name = node.type.name;
      found.push({
        kind: quoted
          ? "quote"
          : name === "heading"
            ? "heading"
            : name === "codeBlock"
              ? "code"
              : name === "paragraph"
                ? "paragraph"
                : "other",
        ...(name === "heading" ? { level: Number(node.attrs.level) || 1 } : {}),
        text,
        runs,
      });
    });
  };
  walk(doc, 0, false);
  return assemble(folio, title, found);
}

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  mdash: "—",
  ndash: "–",
  hellip: "…",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
};
const decode = (text: string) =>
  text.replace(/&(#x?[\da-f]+|\w+);/gi, (whole, name: string) => {
    if (name[0] !== "#") return ENTITIES[name] ?? whole;
    const code = /^#x/i.test(name)
      ? Number.parseInt(name.slice(2), 16)
      : Number.parseInt(name.slice(1), 10);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });

const BLOCK_TAG =
  /^(?:p|h[1-6]|pre|li|ul|ol|blockquote|div|section|article|table|thead|tbody|tr|td|th|figure|figcaption|dl|dt|dd|hr|img|details|summary)$/;
const SKIPPED = /^(?:script|style|template|svg)$/;
/** Formulas and typesetting source are objects in the document, not words. */
const OBJECT =
  /\btwyne-math\b|data-type="(?:raw-typst(?:-inline)?|mermaid-diagram)"/;

/** Stored manuscript HTML, read without a DOM so it also runs off the page. */
export function chapterFromHtml(
  folio: string,
  title: string,
  html: string,
): ChapterText {
  const found: Omit<StoryBlock, "at">[] = [];
  let text = "";
  let open = "";
  let quoted = 0;
  let skipping = "";
  const flush = (closed: boolean) => {
    // Loose space between block tags is not a paragraph; an empty <p> is one.
    if (text.trim() || (closed && open)) {
      const heading = /^h([1-6])$/.exec(open);
      const plain = open === "pre" ? text : text.replace(/^\s+|\s+$/g, "");
      found.push({
        kind: quoted
          ? "quote"
          : heading
            ? "heading"
            : open === "pre"
              ? "code"
              : "paragraph",
        ...(heading ? { level: Number(heading[1]) } : {}),
        text: plain,
      });
    }
    text = "";
  };
  for (const m of html.matchAll(
    /<!--[\s\S]*?-->|<(\/?)([a-z][\w-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>|([^<]+|<)/gi,
  )) {
    const tag = m[2]?.toLowerCase();
    if (skipping) {
      if (tag === skipping && m[1]) skipping = "";
      continue;
    }
    if (m[4] !== undefined) {
      const words = decode(m[4]);
      text += open === "pre" ? words : words.replace(/[ \t\r\n]+/g, " ");
      continue;
    }
    if (!tag) continue;
    if (SKIPPED.test(tag) || (!m[1] && OBJECT.test(m[3]))) {
      if (!m[1] && !m[3].endsWith("/")) skipping = tag;
      continue;
    }
    if (tag === "br") {
      text += "\n";
      continue;
    }
    if (!BLOCK_TAG.test(tag)) continue;
    const closing = !!m[1];
    flush(closing && tag === open);
    open = closing ? "" : /^(?:p|h[1-6]|pre)$/.test(tag) ? tag : "";
    if (tag === "blockquote") quoted = Math.max(0, quoted + (closing ? -1 : 1));
    if (!closing && (tag === "hr" || /data-role="scene-break"/.test(m[3])))
      found.push({ kind: "break", text: "" });
  }
  flush(false);
  return assemble(folio, title, found);
}

/* ── Words ─────────────────────────────────────────────────────────────── */

const starts = new WeakMap<ChapterText, Uint32Array>();
function wordStarts(chapter: ChapterText): Uint32Array {
  let known = starts.get(chapter);
  if (!known) {
    const found: number[] = [];
    let inWord = false;
    for (let i = 0; i < chapter.text.length; i++) {
      const code = chapter.text.charCodeAt(i);
      const space = code <= 32 || code === 160;
      if (!space && !inWord) found.push(i);
      inWord = !space;
    }
    known = Uint32Array.from(found);
    starts.set(chapter, known);
  }
  return known;
}

/** How many words of the chapter begin before this offset. */
export function wordsBefore(chapter: ChapterText, offset: number): number {
  const all = wordStarts(chapter);
  let low = 0;
  let high = all.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (all[mid] < offset) low = mid + 1;
    else high = mid;
  }
  return low;
}

/* ── Scenes ────────────────────────────────────────────────────────────── */

export interface StoryScene {
  /** The filed note's id, or a name made from its place. */
  key: string;
  /** Index into the chapters. */
  chapter: number;
  /** Index into the parts, which are what a reader would call chapters. */
  part: number;
  from: number;
  to: number;
  title: string;
  opening: string;
  words: number;
  note?: SceneNote;
}
export interface StoryPart {
  title: string;
  folio: string;
}

const SEPARATOR = /^[\s*⁂•·~#_=✻❦❧◆—–-]{1,12}$/;

/** The first words of a passage, cut at a word. */
export function openingWords(text: string, length = 64): string {
  const line = text.replace(/\s+/g, " ").trim();
  if (line.length <= length) return line;
  const cut = line.slice(0, length);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), length * 0.6)).replace(/[\s,;:.]+$/, "")}…`;
}

/**
 * Cut the chapters into scenes at rules, starred lines, headings, and
 * wherever the writer inked a break of their own.
 */
export function scenesOf(
  chapters: readonly ChapterText[],
  notes: readonly SceneNote[] = [],
): { scenes: StoryScene[]; parts: StoryPart[] } {
  const scenes: StoryScene[] = [];
  const parts: StoryPart[] = [];
  chapters.forEach((chapter, index) => {
    const placed = notes
      .filter((note) => note.anchor.folio === chapter.folio)
      .flatMap((note) => {
        const place = placeAnchor(chapter.text, note.anchor);
        return place ? [{ note, at: place.from }] : [];
      });
    const inked = placed.filter(({ note }) => note.starts);
    const levels = chapter.blocks.flatMap((b) =>
      b.kind === "heading" ? [b.level ?? 1] : [],
    );
    const top = [1, 2, 3].find(
      (level) => levels.filter((l) => l === level).length > 1,
    );

    let part = -1;
    const openPart = (title: string) => {
      parts.push({ title, folio: chapter.folio });
      part = parts.length - 1;
    };
    let current: {
      from: number;
      to: number;
      heads: string[];
      body: string;
    } | null = null;
    let begin = true;
    const close = () => {
      if (!current) return;
      const { from, to, heads, body } = current;
      const note = placed.find(({ at }) => at >= from && at < to)?.note;
      scenes.push({
        key: note?.id ?? `${chapter.folio}#${scenes.length}`,
        chapter: index,
        part,
        from,
        to,
        title: note?.title ?? heads.join(" · "),
        opening: openingWords(body),
        words: wordsBefore(chapter, to) - wordsBefore(chapter, from),
        ...(note ? { note } : {}),
      });
      current = null;
    };
    for (const block of chapter.blocks) {
      if (
        block.kind === "break" ||
        (block.kind !== "heading" && SEPARATOR.test(block.text))
      ) {
        begin = true;
        continue;
      }
      const end = block.at + block.text.length;
      if (block.kind === "heading") {
        // A title and the line under it open one scene between them.
        if (!current || current.body) begin = true;
      } else if (inked.some(({ at }) => at >= block.at && at < end))
        begin = begin || !!current?.body;
      if (begin) {
        close();
        if (
          part < 0 ||
          parts[part].folio !== chapter.folio ||
          (block.kind === "heading" && block.level === top)
        ) {
          const own = block.kind === "heading" && block.level === top;
          openPart(own ? block.text.trim() : chapter.title);
        }
        current = { from: block.at, to: end, heads: [], body: "" };
        begin = false;
      }
      current!.to = end;
      if (block.kind === "heading") current!.heads.push(block.text.trim());
      else if (current!.body.length < 90)
        current!.body += `${current!.body ? " " : ""}${block.text}`;
    }
    close();
  });
  return { scenes, parts };
}

/* ── Between the text and a live document ──────────────────────────────── */

/** The document position of an offset in a chapter read from a document. */
export function posOf(
  chapter: ChapterText,
  offset: number,
  end = false,
): number | null {
  const blocks = chapter.blocks.filter((b) => b.runs?.length);
  const block =
    blocks.find(
      (b) =>
        (end ? offset > b.at : offset >= b.at) &&
        (end ? offset <= b.at + b.text.length : offset < b.at + b.text.length),
    ) ?? blocks.find((b) => b.at >= offset);
  if (!block?.runs) return null;
  const inside = Math.max(0, offset - block.at);
  const run =
    block.runs.find((r) =>
      end
        ? inside > r.offset && inside <= r.offset + r.length
        : inside >= r.offset && inside < r.offset + r.length,
    ) ?? block.runs[end ? 0 : block.runs.length - 1];
  return run.pos + Math.max(0, Math.min(inside - run.offset, run.length));
}

/** The offset in the chapter's text of a document position. */
export function offsetOf(chapter: ChapterText, pos: number): number {
  let best = 0;
  for (const block of chapter.blocks) {
    for (const run of block.runs ?? []) {
      if (run.pos > pos) return best;
      best = block.at + run.offset + Math.min(pos - run.pos, run.length);
    }
  }
  return best;
}
