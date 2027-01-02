/**
 * A piece as a page of its own for a browser: to read, to print and to send.
 *
 * The stylesheet says how a design looks. This puts in what no stylesheet can:
 * the author's name, a letterhead, columns of figures, the opening words. All
 * of it is marked, so that bringing the page back into Twyne leaves it out.
 */
import { DEFAULT_LAYOUT } from "../../types";
import {
  decoratePrintedOpening,
  PRINT_ORNAMENT_LOAD_SCRIPT,
  printedFrameStyles,
  printedInitialStyles,
  printedPageFrame,
} from "../print-ornaments";
import {
  cssRule,
  designCss,
  openings,
  paperCss,
  signWords,
  type SheetInks,
} from "./css";
import { cssStack, findFace, type Face } from "./faces";
import { readFacts } from "./facts";
import { screenLayout } from "./layout";
import { ROLES, type Design } from "./model";
import { pieceFacts, type DesignSource, type PrintDesign } from "./payload";
import type { PieceFacts } from "./setting";

const escape = (words: string) =>
  words.replace(
    /[&<>"]/g,
    (sign) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[sign]!,
  );

/* ── The text ──────────────────────────────────────────────────────────── */

/** As the template has it: a figure, a sum of money, a share, a measure. */
const FIGURES = /^[-+−–±~<>≈$€£¥\s]*[0-9][0-9.,\s]*(%|‰|[a-zA-Z°µ]{1,3})?$/;

/** Mark the columns that hold only figures. The first one names the rows. */
function lineUp(table: Element): void {
  const rows = Array.from(table.querySelectorAll("tr"), (row) =>
    Array.from(row.children),
  );
  if (
    rows.some((row) =>
      row.some(
        (cell) =>
          cell.matches("[colspan], [rowspan]") &&
          (cell.getAttribute("colspan") !== "1" ||
            cell.getAttribute("rowspan") !== "1"),
      ),
    )
  )
    return;
  const heads = rows[0]?.every((cell) => cell.tagName === "TH") ? 1 : 0;
  const body = rows.slice(heads);
  for (let column = 1; column < (rows[0]?.length ?? 0); column++) {
    const cells = body.map((row) => row[column]);
    if (
      cells.length &&
      cells.every((cell) => FIGURES.test(cell?.textContent?.trim() ?? ""))
    )
      for (const row of rows) row[column]?.setAttribute("data-figures", "");
  }
}

/** Put the first words of a paragraph into spans, whatever marks they carry. */
function leadWords(paragraph: Element, count: number): void {
  let left = count;
  const walk = (node: Node): void => {
    if (left <= 0) return;
    if (node.nodeType !== 3) {
      Array.from(node.childNodes).forEach(walk);
      return;
    }
    const words = node.textContent ?? "";
    const found = [...words.matchAll(/\S+/g)].slice(0, left).at(-1);
    if (!found) return;
    left -= [...words.matchAll(/\S+/g)].slice(0, left).length;
    const end = found.index + found[0].length;
    const span = paragraph.ownerDocument.createElement("span");
    span.className = "twyne-lead";
    span.textContent = words.slice(0, end);
    node.textContent = words.slice(end);
    node.parentNode!.insertBefore(span, node);
  };
  walk(paragraph);
}

/** Give every line of verse a place of its own, so a long one can hang. */
function hangLines(paragraph: Element): void {
  const nodes = Array.from(paragraph.childNodes);
  if (!nodes.some((node) => node.nodeName === "BR")) return;
  let line: Element | null = null;
  for (const node of nodes) {
    if (!line) {
      line = paragraph.ownerDocument.createElement("span");
      line.className = "twyne-verse";
      paragraph.insertBefore(line, node);
    }
    line.append(node);
    if (node.nodeName === "BR") line = null;
  }
}

/** Lines of words in a block of their own, marked as added. */
function block(
  root: Element,
  name: string,
  lines: readonly string[],
  tag = "div",
): HTMLElement {
  const element = root.ownerDocument.createElement(tag);
  if (name) element.className = name;
  element.setAttribute("data-twyne-added", "");
  lines
    .filter(Boolean)
    .forEach((line, at) =>
      element.append(
        ...(at ? [root.ownerDocument.createElement("br")] : []),
        line,
      ),
    );
  return element;
}

/** The numbers a design gives to headings: "2.1" and the like. */
export function headingNumbers(
  root: Element,
  { headings: { numbered } }: Design,
): Map<Element, string> {
  const numbers = new Map<Element, string>();
  if (numbered === "none") return numbers;
  const counted = [0, 0, 0, 0, 0, 0];
  for (const heading of root.querySelectorAll("h1, h2, h3, h4, h5, h6")) {
    const level = Number(heading.tagName[1]) - 1;
    counted[level]++;
    counted.fill(0, level + 1);
    const number = counted
      .slice(numbered === "all" ? 0 : 1, level + 1)
      .join(".");
    if (number) numbers.set(heading, number);
  }
  return numbers;
}

export interface Extras {
  logo?: string | null;
}

/** Give the text what its design asks for beyond style. Changes `root`. */
export function dressPiece(
  root: Element,
  design: Design,
  facts: PieceFacts,
  { logo }: Extras = {},
): void {
  const text = readFacts(Array.from(root.children));
  const { opening, table, breaks, letterhead, front } = design;
  const headings = Array.from(root.querySelectorAll("h1, h2, h3"));
  const title = root.querySelector("h1");
  if (table.lineUp) root.querySelectorAll("table").forEach(lineUp);
  if (design.paragraph.verse)
    for (const element of Array.from(root.children))
      if (element.tagName === "P") hangLines(element);
  // What stands around the title goes with it, across the columns too.
  for (const element of root.children) {
    if (element === text.openings[0]) break;
    if (element.matches("[data-role]")) element.classList.add("twyne-head");
  }
  for (const paragraph of opening.each
    ? text.openings
    : text.openings.slice(0, 1)) {
    paragraph.classList.add("twyne-opening");
    if (opening.lead === "words") leadWords(paragraph, 4);
  }
  if (breaks.end)
    root.append(block(root, "twyne-end", [signWords(breaks.end)]));

  /* Before the text, from the last to the first. */
  const byline = opening.byline && facts.author;
  const signed = () =>
    block(root, "twyne-byline twyne-head", [
      opening.byline.replace("{author}", facts.author),
    ]);
  const matter = text.matter
    ? root.querySelector(`[data-role="${text.matter}"]`)
    : null;
  if (byline && title) (matter ?? title).after(signed());
  if (opening.named && !text.titled && facts.title) {
    if (byline && !title) root.prepend(signed());
    root.prepend(block(root, "", [facts.title], "h1"));
  }
  if (opening.contact) {
    const about =
      facts.words >= 1000
        ? Math.round(facts.words / 100) * 100
        : Math.round(facts.words / 10) * 10;
    const contact = block(root, "twyne-contact", []);
    contact.append(
      block(root, "", [facts.author, ...facts.lines]),
      block(root, "", about ? [`about ${about} words`] : []),
    );
    root.prepend(contact);
  }
  if (letterhead.place !== "none") {
    const head = block(root, "twyne-letterhead", [], "header");
    const mark = root.ownerDocument.createElement("img");
    if (logo) {
      mark.src = logo;
      mark.alt = facts.house;
    }
    const name = block(root, "twyne-letterhead-name", [facts.house]);
    const lines = block(root, "twyne-letterhead-lines", facts.lines);
    if (letterhead.place === "split" && logo) {
      const words = block(root, "", []);
      words.append(name, lines);
      head.append(mark, words);
    } else head.append(...(logo ? [mark] : []), name, lines);
    if (head.textContent || logo) root.prepend(head);
  }
  if (front.contents && headings.length > 1) {
    const whole = text.chapters > 1;
    const contents = block(root, "twyne-contents", [], "nav");
    const list = root.ownerDocument.createElement("ol");
    const numbers = headingNumbers(root, design);
    headings.forEach((heading, at) => {
      const level = Number(heading.tagName[1]) - 1;
      if (whole ? level === 2 : level === 0) return;
      heading.id ||= `section-${at + 1}`;
      const item = root.ownerDocument.createElement("li");
      const link = root.ownerDocument.createElement("a");
      const number = numbers.get(heading);
      if (whole ? level === 1 : level === 2) item.className = "is-lower";
      link.href = `#${heading.id}`;
      link.textContent = `${number ? `${number}\u2002` : ""}${heading.textContent}`;
      item.append(link);
      list.append(item);
    });
    contents.append(block(root, "twyne-contents-head", ["Contents"]), list);
    // One title: its contents follow it. A book lists its chapters first.
    const opening = whole
      ? null
      : (root.querySelector(".twyne-byline") ?? matter ?? title);
    if (opening) opening.after(contents);
    else root.prepend(contents);
  }
  if (front.title) {
    if (text.chapters <= 1)
      for (const told of [
        title,
        ...root.querySelectorAll('.twyne-byline, [data-role="subtitle"]'),
      ])
        told?.classList.add("twyne-told");
    const page = block(root, "twyne-title-page", [], "header");
    page.append(
      ...(
        [
          ["twyne-title-series", facts.series],
          ["twyne-title-name", facts.title],
          ["twyne-title-subtitle", facts.subtitle],
          ["twyne-title-author", facts.author],
          [
            "twyne-title-house",
            [facts.house, facts.date].filter(Boolean).join(", "),
          ],
        ] as const
      ).flatMap(([name, words]) => (words ? [block(root, name, [words])] : [])),
    );
    root.prepend(page);
  }
}

/** A reader goes to a note, and back, by pressing its number. */
export function linkNotes(article: Element): void {
  for (const kind of ["footnote", "endnote"]) {
    const notes = article.querySelectorAll(`.${kind}s li > sup:first-child`);
    article.querySelectorAll(`sup.${kind}-ref`).forEach((mark, at) => {
      const number = notes[at];
      if (!number || mark.querySelector("a")) return;
      const link = (from: Element, to: Element, title: string) => {
        const anchor = from.ownerDocument.createElement("a");
        anchor.className = "twyne-note-link";
        anchor.setAttribute("href", `#${to.id}`);
        anchor.title = title;
        anchor.append(...from.childNodes);
        from.append(anchor);
      };
      const note = number.parentElement!;
      const words = (note.textContent ?? "").replace(/^\S+\s*/, "");
      mark.id = `${kind}-mark-${at + 1}`;
      link(mark, note, words);
      link(number, mark, "Back to the text");
    });
  }
}

/* ── The page ──────────────────────────────────────────────────────────── */

/** Points on paper to pixels at arm's length, as a share of 16 pixels. */
export const reading = (points: number) =>
  Math.min(21, Math.max(16.5, points * 1.62)) / 16;

/** Lines as long as the design has them, where a screen can hold that. */
export function measure({ page, type }: Design): number {
  if (page.columns > 1) return 34;
  const width = (page.width - page.inside - page.outside) / type.size;
  return Math.round(Math.min(38, Math.max(26, width)) * 10) / 10;
}

const family = cssStack;

export const usedFaces = (design: Design, own: readonly Face[] = []) =>
  [...new Set(ROLES.map((role) => design.type[role]))].map((id) =>
    findFace(id, own),
  );

/** Where a reader's browser finds the faces when they do not travel along. */
export const webFonts = (faces: readonly Face[]) => {
  const queries = faces.flatMap(({ web }) => web ?? []);
  return queries.length
    ? `https://fonts.googleapis.com/css2?${queries.map((query) => `family=${query}`).join("&")}&display=swap`
    : "";
};

/** What a manuscript holds and no design speaks of. */
const MATTER: readonly [selectors: readonly string[], declarations: string][] =
  [
    [["> :first-child"], "margin-top: 0;"],
    [["ul", "ol"], "margin: 0 0 1em; padding-left: 1.6em;"],
    [["ul"], "list-style: disc;"],
    [["ol"], "list-style: decimal;"],
    [["li + li"], "margin-top: 0.3em;"],
    [["li > p", "li > div > p"], "margin: 0; text-align: left;"],
    [['ul[data-type="taskList"]'], "padding-left: 0; list-style: none;"],
    [['ul[data-type="taskList"] > li'], "display: flex; gap: 0.5em;"],
    [["mark"], "color: #221d16; background-color: #f6e2a8;"],
    [["sup", "sub"], "position: relative; vertical-align: baseline;"],
    [["sup"], "top: -0.45em;"],
    [["sub"], "bottom: -0.22em;"],
    // These numbers are small raised figures already.
    [
      [
        "sup.footnote-ref",
        "sup.endnote-ref",
        ".endnotes li sup",
        ".footnotes li sup",
      ],
      "top: 0; font-size: 1em;",
    ],
    [["img"], "max-width: 100%;"],
    [
      ['figure[data-type="image"] img'],
      "display: block; width: 100%; height: auto;",
    ],
    [[".tableWrapper"], "max-width: 100%; overflow-x: auto;"],
    [['[data-type="mermaid-diagram"]'], "margin: 1.4em 0; text-align: center;"],
    [
      [
        '[data-type="mermaid-diagram"] svg',
        '[data-type="mermaid-diagram"] img',
      ],
      "display: inline; max-width: 100%; height: auto;",
    ],
    [
      ['[data-math-display="block"]'],
      "margin: 1em 0; overflow-x: auto; text-align: center;",
    ],
    [['[data-math-display="inline"]'], "white-space: nowrap;"],
    [["[data-math-display] svg"], "overflow: visible;"],
    [["[data-math-display] img"], "display: inline; max-width: none;"],
    [
      ["[data-page-break]", ".twyne-page-break"],
      "height: 0; margin: 0; border: 0; break-after: page;",
    ],
    [
      [".endnotes ol", ".footnotes ol"],
      "margin: 0; padding: 0; list-style: none;",
    ],
    [[".endnotes li", ".footnotes li"], "margin: 0 0 0.5em;"],
    [[".endnotes li sup", ".footnotes li sup"], "margin-right: 0.35em;"],
  ];

/** The rest of a stylesheet for reading on glass, inside `scope`. */
export function matterCss(
  design: Design,
  scope: string,
  own: readonly Face[] = [],
  inks: SheetInks = design.colour,
  named = family,
): string {
  const { opening, type } = design;
  const rules = MATTER.map(
    ([selectors, declarations]) =>
      `${selectors.map((selector) => `${scope} ${selector}`).join(", ")} { ${declarations} }`,
  );
  rules.push(
    `${scope} a:focus-visible { outline: 2px solid ${inks.link}; outline-offset: 0.18em; }`,
  );
  // A browser that cannot set a letter to so many lines floats a large one.
  if (opening.initial === "plain") {
    const lines = opening.initialLines;
    rules.unshift(
      `${openings(opening.each)
        .map((selector) => `${scope} ${selector}::first-letter`)
        .join(
          ", ",
        )} { font-family: ${named(findFace(type[opening.initialFace], own))}; font-weight: 400; color: ${inks[opening.initialInk]}; ${
        opening.initialSize
          ? `float: left; font-size: ${opening.initialSize / type.size}em; font-weight: 700; line-height: 0.85; margin: 0.04em 0.12em 0 0;`
          : `-webkit-initial-letter: ${lines}; initial-letter: ${lines}; margin-right: 0.3em;`
      } }`,
    );
  }
  return rules.join("\n");
}

/** The painted letter a piece opens with. */
export function paintedCss(
  design: Design,
  own: readonly Face[] = [],
  inks: SheetInks = design.colour,
  named = family,
): string {
  const { opening, type } = design;
  return opening.initial === "illuminated"
    ? `${printedInitialStyles(screenLayout(DEFAULT_LAYOUT, design))}
.export-initial { color: ${inks[opening.initialInk]}; font-family: ${named(findFace(type[opening.initialFace], own))}; }`
    : "";
}

function screenCss(design: Design, own: readonly Face[]): string {
  const { colour, type } = design;
  return [
    ":root { color-scheme: light; }",
    "*, *::before, *::after { box-sizing: border-box; }",
    "html { font-size: 16px; }",
    `body { margin: 0; color: ${colour.ink}; background: ${colour.paper}; -webkit-text-size-adjust: 100%; }`,
    `.export-document { position: relative; max-width: ${measure(design)}em; margin: 0 auto; padding: clamp(2rem, 7vw, 5rem) 1.25rem 5rem; box-sizing: content-box; font-size: ${reading(type.size)}rem; }`,
    `@media (max-width: 40rem) { .export-document { font-size: ${reading(type.size) * 0.95}rem; } }`,
    ".twyne-title-page, .twyne-chrome { display: none; }",
    matterCss(design, "article", own),
    ".editor-comments ol { margin: 0; padding: 0; list-style: none; }",
    `.editor-comments { margin-top: 3em; padding-top: 1em; border-top: 1px solid ${colour.rule}; font-size: 0.9em; overflow-wrap: anywhere; }`,
    ".editor-comments li + li { margin-top: 1em; }",
    ".editor-comments .editor-comment-text { white-space: pre-wrap; }",
    `.editor-comments .editor-comment-quote { margin: 0.25em 0; padding: 0; border: 0; color: ${colour.secondary}; }`,
    ".editor-comments li:target { background: #f6e2a8; }",
    cssRule(".twyne-told + .twyne-opening", { "margin-top": 0 }),
  ].join("\n");
}

function printCss(
  design: Design,
  framed: boolean,
  own: readonly Face[],
): string {
  const { colour, page, type, styles } = design;
  const letters = (
    name: "title" | "subtitle" | "byline" | "kicker" | "furniture",
    scale = 1,
  ) => {
    const style = styles[name];
    return `font: ${style.italic ? "italic " : ""}${style.weight} ${style.size * scale}em/${style.leading} ${family(findFace(type[style.face], own))}; color: ${colour[style.ink]};${style.case === "upper" ? " text-transform: uppercase;" : ""} letter-spacing: ${style.tracking}em;`;
  };
  const side = styles.title.align === "center" ? "center" : "left";
  return `@media print {
html, body { background: ${colour.printPaper ? colour.paper : "none"}; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.export-document { max-width: none; font-size: ${type.size}pt; padding: ${framed ? `${page.top}pt ${page.outside}pt ${page.bottom}pt ${page.inside}pt` : 0}; -webkit-box-decoration-break: clone; box-decoration-break: clone; }
.editor-comments-jump { display: none; }
${framed ? `.twyne-chrome { display: block; position: fixed; top: ${Math.max(24, page.top - 24)}pt; right: ${page.outside}pt; left: ${page.inside}pt; text-align: center; ${letters("furniture")} }` : ""}
.twyne-told { display: none; }
.twyne-title-page { display: block; padding-top: ${Math.round(page.height * 0.2)}pt; text-align: ${side}; break-after: page; }
.twyne-title-series { ${letters("kicker")} margin-bottom: 0.8em; }
.twyne-title-name { ${letters("title", 1.35)} text-wrap: balance; }
.twyne-title-subtitle { ${letters("subtitle")} margin-top: 0.7em; text-wrap: balance; }
.twyne-title-author { ${letters("byline")} margin-top: 2em; }
.twyne-title-house { ${letters("furniture")} margin-top: 6em; }
.twyne-contents:first-child, .twyne-title-page + .twyne-contents { break-after: page; }
}`;
}

export interface PageParts {
  title: string;
  /** The piece, its notes already turned into links. */
  html: string;
  /** Notes, sources and comments that follow it. */
  apparatus: string;
  comments: boolean;
}

export function designedPage(
  source: DesignSource,
  print: PrintDesign,
  { title, html, apparatus, comments }: PageParts,
): string {
  const { design, own = [] } = print;
  const layout = screenLayout(source.layout ?? DEFAULT_LAYOUT, design);
  const painted = design.opening.initial === "illuminated";
  const root = new DOMParser().parseFromString(
    painted ? decoratePrintedOpening(html, layout) : html,
    "text/html",
  ).body;
  const facts = pieceFacts(source, print, readFacts(Array.from(root.children)));
  dressPiece(root, design, facts, { logo: print.logo });
  root.insertAdjacentHTML("beforeend", `\n${apparatus}`);
  linkNotes(root);
  const faces = usedFaces(design, own);
  const link = webFonts(faces);
  const framed = design.page.border !== "none";
  const options = { scope: "article", family, own };
  const css = [
    screenCss(design, own),
    designCss(design, { ...options, size: "1em", chapters: facts.chapters }),
    paintedCss(design, own),
    framed ? printedFrameStyles() : "",
    paperCss(
      design,
      {
        title: facts.title,
        author: facts.author,
        house: facts.house,
        header: facts.header,
        footer: facts.footer,
      },
      { ...options, framed },
    ),
    printCss(design, framed, own),
  ]
    .filter(Boolean)
    .join("\n");
  const head = facts.header || (design.furniture.heads ? facts.title : "");
  return `<!DOCTYPE html>
<html lang="${escape(design.paragraph.language || "en")}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="generator" content="Twyne" />
<title>${escape(title)}</title>
${link ? `<link rel="stylesheet" data-twyne-faces href="${escape(link)}" />` : ""}
<style>
${css}
</style>
</head>
<body>
<main class="export-document">
${framed ? printedPageFrame(layout) + (head ? `<div class="twyne-chrome">${escape(head)}</div>` : "") : ""}
${comments ? '<a class="editor-comments-jump" href="#editor-comments-title">View editor comments</a>' : ""}
<article>
${root.innerHTML}
</article>
</main>
${painted || framed ? `<script>${PRINT_ORNAMENT_LOAD_SCRIPT}</script>` : ""}
</body>
</html>`;
}
