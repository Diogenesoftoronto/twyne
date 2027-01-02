/**
 * The manuscript as the corrector reads it: one passage for each block of
 * text, with every character at the document position it has in the editor.
 */
import type { Node as PmNode } from "@tiptap/pm/model";
import type { Passage, Sort } from "../../../packages/corrector/src";

export interface PagePassage extends Passage {
  /** Document position of the first character; the rest follow one by one. */
  pos: number;
  block: PmNode;
}

/** An equation, a picture or a piece of code: something, but no word. */
const THING = "\uFFFC";
/** A note's number: the word before it and the stop after it still meet. */
const NOTHING = "\u00AD";

const HEADINGS = new Set(["heading", "subtitle", "kicker", "characterCue"]);
const ITEMS = new Set([
  "listItem",
  "taskItem",
  "tableCell",
  "tableHeader",
  "stageDirection",
]);
const QUOTATIONS = new Set(["blockquote", "epigraph"]);

/** The parts of a block that never change with it, kept while it lives. */
const read = new WeakMap<PmNode, string>();

/** A character for every document position inside the block. */
export function textOf(block: PmNode): string {
  const known = read.get(block);
  if (known !== undefined) return known;
  let text = "";
  block.forEach((node) => {
    if (node.isText && !node.marks.some((mark) => mark.type.name === "code"))
      text += node.text;
    else if (node.type.name === "hardBreak") text += "\n";
    else if (node.type.name === "endnote") text += NOTHING;
    else text += THING.repeat(node.nodeSize);
  });
  read.set(block, text);
  return text;
}

/** Lines broken by hand, and short ones: that is how verse is typed. */
function isVerse(text: string): boolean {
  const lines = text.split("\n").filter((line) => line.trim());
  return lines.length > 2 && text.length / lines.length < 64;
}

export function passagesOf(doc: PmNode): PagePassage[] {
  const passages: PagePassage[] = [];
  const visit = (node: PmNode, pos: number, around: Sort | null) => {
    const name = node.type.name;
    const within: Sort | null = QUOTATIONS.has(name)
      ? "quotation"
      : ITEMS.has(name)
        ? "item"
        : around;
    if (!node.isTextblock) {
      node.forEach((child, offset) => visit(child, pos + 1 + offset, within));
      return;
    }
    if (node.type.spec.code) return;
    const text = textOf(node);
    if (!text.trim()) return;
    const sort =
      within ??
      (HEADINGS.has(name) ? "heading" : isVerse(text) ? "verse" : "paragraph");
    passages.push({ sort, text, pos: pos + 1, block: node });
  };
  doc.forEach((node, offset) => visit(node, offset, null));
  return passages;
}

/** Whether a stretch of text is all words that can be written over. */
export const isPlain = (text: string): boolean =>
  !text.includes(THING) && !text.includes(NOTHING);
