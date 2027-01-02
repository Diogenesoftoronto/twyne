/**
 * Where a slip lies beside a line of the manuscript: in the page's margin with
 * a dotted leader to its words, or under them where the margin has no room.
 */
import type { Editor } from "@tiptap/core";
import { MARGIN_CARD_GAP } from "./popover-positioning";

export interface SlipPlace {
  left: number;
  width: number;
  top: number | null;
  bottom: number | null;
  maxH: number;
  /** Path of the leader, in window coordinates; empty when there is none. */
  leader: string;
  /** Along the foot of a small screen instead. */
  sheet: boolean;
}

/** Document positions as a DOM range, or null where there is no text to hold. */
export function rangeOnPage(
  editor: Editor,
  from: number,
  to: number,
): Range | null {
  const { view } = editor;
  try {
    const start = view.domAtPos(from, 1);
    const end = view.domAtPos(to, -1);
    const range = document.createRange();
    range.setStart(start.node, start.offset);
    range.setEnd(end.node, end.offset);
    return range.collapsed ? null : range;
  } catch {
    // An atom, or a place the view has not drawn yet.
    return null;
  }
}

/** The element the manuscript scrolls in. */
export function scrollerOf(editor: Editor): HTMLElement | null {
  for (let el = editor.view.dom.parentElement; el; el = el.parentElement)
    if (/auto|scroll/.test(getComputedStyle(el).overflowY)) return el;
  return null;
}

/** The sheet the text is printed on. */
function pageRect(editor: Editor): DOMRect {
  const { dom } = editor.view;
  return (dom.closest(".page-canvas") ?? dom).getBoundingClientRect();
}

/** The column the words are set in, inside the page's blank edge. */
function columnEdges(editor: Editor): { left: number; right: number } {
  const { dom } = editor.view;
  const box = dom.getBoundingClientRect();
  const scale = box.width / (dom.offsetWidth || box.width);
  const { paddingLeft, paddingRight } = getComputedStyle(dom);
  return {
    left: box.left + parseFloat(paddingLeft) * scale,
    right: box.right - parseFloat(paddingRight) * scale,
  };
}

/** Where the writing area ends, which is where the board begins. */
function deskEdge(editor: Editor): number {
  const el = scrollerOf(editor);
  return el
    ? Math.min(
        window.innerWidth,
        el.getBoundingClientRect().left + el.clientWidth,
      )
    : window.innerWidth;
}

/** Lay a slip beside the words standing at `rect`. */
export function placeBeside(
  editor: Editor,
  rect: Pick<DOMRect, "left" | "right" | "top" | "bottom">,
  { wide, narrow }: { wide: number; narrow: number },
): SlipPlace {
  const gap = MARGIN_CARD_GAP;
  const vw = deskEdge(editor);
  const vh = window.innerHeight;
  const page = pageRect(editor);
  const words = columnEdges(editor);
  const sheet = window.innerWidth < 640;
  const right = vw - words.right - gap * 2 >= narrow;
  const room = right ? vw - words.right - gap * 2 : words.left - gap * 2;
  if (sheet || room < narrow) {
    const below = vh - rect.bottom > 260 || rect.top < 260;
    return {
      width: wide,
      left: Math.max(gap, Math.min(rect.left - 16, vw - wide - gap)),
      top: below ? rect.bottom + 10 : null,
      bottom: below ? null : vh - rect.top + 10,
      maxH: (below ? vh - rect.bottom : rect.top) - 24,
      leader: "",
      sheet,
    };
  }
  const width = Math.min(wide, room);
  // Clear of the page where there is room, else tucked over its blank edge.
  const left = right
    ? Math.min(page.right + gap, vw - gap - width)
    : Math.max(page.left - gap - width, gap);
  const low = rect.top > vh - 320;
  const top = low ? null : Math.max(gap, rect.top - 14);
  const bottom = low ? Math.max(gap, vh - rect.bottom - 14) : null;
  const y = low ? vh - bottom! - 18 : top! + 18;
  const y1 = Math.min(rect.bottom, rect.top + 26) + 1;
  const x1 = right ? rect.right + 2 : rect.left - 2;
  const x2 = right ? left - 1 : left + width + 1;
  const bend = right ? x2 - gap * 1.6 : x2 + gap * 1.6;
  return {
    left,
    width,
    top,
    bottom,
    maxH: (low ? vh - bottom! : vh - top!) - gap * 2,
    leader: `M${x1} ${y1} L${bend} ${y1} L${x2} ${y}`,
    sheet,
  };
}
