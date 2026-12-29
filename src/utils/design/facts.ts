/** What a design needs to know about the text it dresses. */
import type { PieceFacts } from "./setting";

export type TextFacts = Pick<
  PieceFacts,
  "words" | "chapters" | "titled" | "matter" | "subtitle"
> & {
  /** The words of the only chapter title, when there is just one. */
  heading: string;
  /** The first paragraph of the piece, then of each later chapter. */
  openings: Element[];
};

/** A paragraph that holds only Typst markup, which says nothing by itself. */
const rawOnly = (block: Element) =>
  !(block.textContent ?? "").trim() &&
  block.querySelector("[data-typst-source]") !== null;
const RAW_TITLE = /^\s*#title\b/;

const role = (element: Element) => element.getAttribute("data-role") ?? "";
const count = (text: string | null) =>
  (text ?? "").split(/\s+/).filter(Boolean).length;

/** The manuscript's top-level blocks. */
export function readBlocks(html: string): Element[] {
  return Array.from(
    new DOMParser().parseFromString(html, "text/html").body.children,
  );
}

/** `blocks` is the manuscript: the editor's own, or read back from its Typst. */
export function readFacts(blocks: readonly Element[]): TextFacts {
  const titledByHand = blocks.some((block) =>
    [block, ...block.querySelectorAll("[data-typst-source]")].some((node) =>
      RAW_TITLE.test(node.getAttribute("data-typst-source") ?? ""),
    ),
  );
  const first = blocks.findIndex((block) => block.tagName === "H1");
  // Only words that belong to a title may come before one.
  const titled =
    titledByHand ||
    (first >= 0 && blocks.slice(0, first).every((block) => role(block) !== ""));
  let matter: PieceFacts["matter"] = "";
  for (const block of blocks.slice(titled ? first + 1 : 0)) {
    if (rawOnly(block)) continue;
    const name = role(block);
    if (name === "subtitle" || name === "standfirst") matter = name;
    else if (name !== "kicker") break;
  }
  let words = 0;
  let chapters = 0;
  let fresh = true;
  const openings: Element[] = [];
  for (const block of blocks) {
    // Counted block by block: neighbours run together in `textContent`.
    words += count(block.textContent);
    if (block.tagName === "H1") {
      chapters += 1;
      fresh = true;
    } else if (block.tagName === "P" && fresh && !rawOnly(block)) {
      openings.push(block);
      fresh = false;
    }
  }
  return {
    words,
    chapters,
    titled,
    matter,
    subtitle:
      blocks.find((block) => role(block) === "subtitle")?.textContent?.trim() ??
      "",
    heading: chapters === 1 ? (blocks[first].textContent ?? "").trim() : "",
    openings,
  };
}
