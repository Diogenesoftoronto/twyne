/**
 * A design as a stylesheet: for the sheet the writer types on, the exported
 * page, the e-book and the published piece.
 *
 * A design counts the room between things in lines of text, from baseline to
 * baseline. A browser counts from box to box, so `rise` and `fall` turn one
 * into the other. Everything is a share of the text size, which the caller
 * gives, because a page read on glass is not set at the size of print.
 */
import { codeInks } from "./colour";
import { findFace, type Face, type OwnFace } from "./faces";
import {
  settled,
  type Design,
  type ElementId,
  type OrnamentId,
  type Role,
  type TypeStyle,
} from "./model";

/** Colours by what they do, as CSS values. */
export interface SheetInks {
  ink: string;
  secondary: string;
  accent: string;
  link: string;
  rule: string;
  tint: string;
}

export interface SheetOptions {
  /** The selector of the element that holds the manuscript. */
  scope: string;
  /** The size of the text. */
  size: string;
  /** The value of `font-family` for a face. */
  family: (face: Face) => string;
  own?: readonly OwnFace[];
  /** Colours of the ground the words lie on, when it is not the design's own. */
  inks?: SheetInks;
  /** How many chapters there are. Absent: the stylesheet finds out. */
  chapters?: number;
  /** The text already says its numbers, for a reader that cannot count. */
  numbersInText?: boolean;
}

type Values = Record<string, string | number | false | undefined>;

const round = (value: number) => Number(value.toFixed(3));
const em = (value: number) => (round(value) ? `${round(value)}em` : "0");
/** Words in a stylesheet, which must end neither the string nor the sheet. */
const quoted = (value: string) =>
  `"${value
    .replace(/[\\"]/g, "\\$&")
    .replace(/[\n\r\f]/g, " ")
    .replace(/</g, "\\3c ")}"`;

export const cssRule = (selector: string, values: Values) =>
  `${selector} { ${Object.entries(values)
    .filter(([, value]) => value !== undefined && value !== false)
    .map(([name, value]) => `${name}: ${value};`)
    .join(" ")} }`;

/** How far a letter stands above the middle of its line, for most faces. */
const LIFT = 0.33;

const SIGNS: Partial<Record<OrnamentId, { words: string; size: number }>> = {
  star: { words: "✦", size: 0.9 },
  stars: { words: "✦ ✦ ✦", size: 0.9 },
  asterism: { words: "⁂", size: 1.1 },
  asterisks: { words: "* * *", size: 1.1 },
  dots: { words: "·  ·  ·", size: 1.1 },
  fleuron: { words: "❦", size: 1.25 },
  hash: { words: "#", size: 1 },
  square: { words: "■", size: 0.5 },
};
/** The face an exported page brings along for its signs. */
export const SIGN_FAMILY = "Twyne Signs";
const SIGN_FACE = `"${SIGN_FAMILY}", "DejaVu Sans Mono", "Segoe UI Symbol", "Apple Symbols", "Noto Sans Symbols 2", serif`;
/** Signs a design sets that no typeface for text is sure to have. */
export const signsOf = ({ opening, breaks }: Design): string =>
  [opening.ornament, breaks.ornament, breaks.end as OrnamentId]
    .map((name) => SIGNS[name]?.words ?? "")
    .join("")
    .replace(/[\s*#·]/g, "");
/** Fine at the ends, full in the middle: the rule on old title pages. */
const SWELL =
  "polygon(0 50%, 30% 35%, 50% 0, 70% 35%, 100% 50%, 70% 65%, 50% 100%, 30% 65%)";

function ornament(name: OrnamentId, colour: string, rule: string): Values {
  const sign = SIGNS[name];
  if (sign)
    return {
      content: quoted(sign.words),
      display: "block",
      margin: "0.3em 0 0",
      "font-family": SIGN_FACE,
      "font-size": em(sign.size),
      "font-style": "normal",
      "font-weight": 400,
      "letter-spacing": 0,
      "line-height": 1.4,
      "text-transform": "none",
      color: colour,
    };
  if (name === "rule" || name === "swell")
    return {
      content: '""',
      display: "block",
      width: name === "rule" ? "25%" : "5em",
      height: name === "rule" ? "1px" : "0.16em",
      margin: "0.7em auto 0",
      background: name === "rule" ? rule : colour,
      "clip-path": name === "swell" && SWELL,
    };
  return { content: "none" };
}

const NUMBER_WORDS =
  "One Two Three Four Five Six Seven Eight Nine Ten Eleven Twelve Thirteen Fourteen Fifteen Sixteen Seventeen Eighteen Nineteen Twenty Twenty-One Twenty-Two Twenty-Three Twenty-Four Twenty-Five Twenty-Six Twenty-Seven Twenty-Eight Twenty-Nine Thirty Thirty-One Thirty-Two Thirty-Three Thirty-Four Thirty-Five Thirty-Six Thirty-Seven Thirty-Eight Thirty-Nine Forty".split(
    " ",
  );
const words = (name: string, list: string[]) =>
  `@counter-style ${name} { system: fixed; symbols: ${list.map(quoted).join(" ")}; suffix: ""; }`;

/** `Chapter {One}` as generated text. */
function numbered(pattern: string): string {
  const style = {
    "1": "decimal",
    I: "upper-roman",
    One: "twyne-number",
    one: "twyne-number-small",
  };
  return pattern
    .split(/(\{(?:1|I|One|one)\})/)
    .filter(Boolean)
    .map((part) =>
      /^\{.*\}$/.test(part)
        ? `counter(twyne-chapter, ${style[part.slice(1, -1) as keyof typeof style]})`
        : quoted(part),
    )
    .join(" ");
}

/** The same number for one chapter, as words. */
export const chapterNumber = (pattern: string, nth: number): string =>
  pattern.replace(/\{(1|I|One|one)\}/g, (_, style: string) => {
    const word = NUMBER_WORDS[nth - 1];
    if (style === "I" && nth < 50)
      return (
        ["", "X", "XX", "XXX", "XL"][Math.floor(nth / 10)] +
        ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX"][nth % 10]
      );
    if (style === "1" || style === "I" || !word) return String(nth);
    return style === "One" ? word : word.toLowerCase();
  });

/** What the manuscript's own markup calls each element of a design. */
export const ELEMENT_SELECTORS: Partial<Record<ElementId, string>> = {
  title: "h1",
  h2: "h2",
  h3: "h3",
  h4: "h4",
  h5: "h5",
  h6: "h6",
  subtitle: '[data-role="subtitle"]',
  kicker: '[data-role="kicker"]',
  standfirst: '[data-role="standfirst"]',
  epigraph: '[data-role="epigraph"]',
  abstract: '[data-role="abstract"]',
  byline: ".twyne-byline",
  quote: "blockquote",
  cue: '[data-role="character-cue"]',
  direction: '[data-role="stage-direction"]',
};
/** What may stand between a title and the paragraph it opens. */
const MATTER = ["subtitle", "standfirst", "epigraph", "abstract", "kicker"].map(
  (role) => `[data-role="${role}"]`,
);

/** The paragraphs that open the piece, or each of its chapters. */
export const openings = (each: boolean) => [
  // The mark a dressed page puts on them; the rest finds them unmarked.
  "> .twyne-opening",
  "> p:first-child",
  ...(each ? ["h1"] : ["h1:first-of-type"]).flatMap((heading) => [
    `> ${heading} + p`,
    ...MATTER.map((matter) => `> ${heading} + ${matter} + p`),
  ]),
];

type Look = Design["table"]["rules"];

export function designCss(design: Design, options: SheetOptions): string {
  const { scope, size, own = [], chapters, numbersInText } = options;
  const { type, paragraph, opening, styles, colour, breaks, quote } =
    settled(design);
  const inks = options.inks ?? colour;
  const line = type.leading / type.size;
  const out: string[] = [];
  const add = (selectors: string | readonly string[], values: Values) => {
    out.push(
      cssRule(
        (typeof selectors === "string" ? [selectors] : selectors)
          .map((selector) => (selector ? `${scope} ${selector}` : scope))
          .join(", "),
        values,
      ),
    );
  };
  const family = (role: Role) => options.family(findFace(type[role], own));
  const letters = (style: TypeStyle): Values => ({
    "font-family": family(style.face),
    "font-size": em(style.size),
    "font-weight": style.weight,
    "font-style": style.italic ? "italic" : "normal",
    "font-variant-caps": style.case === "small" ? "small-caps" : "normal",
    "letter-spacing": em(style.tracking),
    "line-height": round(style.leading),
    "text-transform": style.case === "upper" ? "uppercase" : "none",
    color: inks[style.ink],
  });
  const placed = (style: TypeStyle): Values => ({
    // Words hung in the margin of a page come back in line on a screen.
    "text-align": style.align === "side" ? "left" : style.align,
    hyphens:
      style.align === "justify" && paragraph.hyphenate ? "auto" : "manual",
  });
  const share = (value: number, style: TypeStyle) =>
    em(Math.max(0, value) / style.size);
  const rise = (style: TypeStyle) =>
    share(
      line * (0.5 + style.above) -
        (style.size * style.leading) / 2 -
        LIFT * (style.size - 1),
      style,
    );
  const fall = (style: TypeStyle) =>
    share(
      line * (0.5 + style.below) -
        (style.size * style.leading) / 2 +
        LIFT * (style.size - 1),
      style,
    );

  /* ── Running text ──────────────────────────────────────────────────── */

  const hyphens = paragraph.hyphenate ? "auto" : "manual";
  add("", {
    "font-family": family("text"),
    "font-size": size,
    "line-height": round(line),
    color: inks.ink,
    "font-feature-settings": "normal",
    "font-kerning": "normal",
    "font-synthesis": "small-caps",
    "font-variant-numeric":
      type.figures === "old" ? "oldstyle-nums" : "lining-nums",
    "counter-reset": "twyne-chapter twyne-table twyne-figure",
  });
  const aligned = {
    "text-align": paragraph.align === "justify" ? "justify" : "left",
    hyphens,
    "-webkit-hyphens": hyphens,
  };
  add("p", aligned);
  const space = paragraph.style === "space" ? line * paragraph.space : 0;
  add("> p", {
    margin: `0 0 ${em(space)}`,
    ...(paragraph.guard ? { orphans: 2, widows: 2 } : {}),
  });
  if (paragraph.style === "indent")
    // A page that breaks between two paragraphs puts its own mark there.
    add(["> p + p", "> p + .twyne-page-spacer + p"], {
      "text-indent": em(paragraph.indent),
    });

  /* ── Titles and what stands around them ────────────────────────────── */

  for (const [element, selector] of Object.entries(ELEMENT_SELECTORS)) {
    const style = styles[element as ElementId];
    add(selector!, {
      ...letters(style),
      ...placed(style),
      "margin-top": rise(style),
      "margin-bottom": fall(style),
      "text-indent": 0,
    });
  }
  const { title, number } = styles;
  // A title set for a page is too large for a telephone.
  if (title.size > 2.2)
    add("h1", {
      "font-size": `min(${em(title.size)}, 13vw)`,
      "overflow-wrap": "break-word",
    });
  // Without pages to turn, a later chapter stands well clear of the last one.
  // A kicker belongs to the title it stands over.
  add("> :not([data-role]) ~ h1", {
    "margin-top": rise({
      ...title,
      above: Math.max(title.above, opening.start === "run" ? 2 : 4),
    }),
  });
  if (opening.balance)
    add(["h1", ELEMENT_SELECTORS.subtitle!], { "text-wrap": "balance" });
  add("h1::after", {
    ...ornament(opening.ornament, inks.accent, inks.rule),
    ...(SIGNS[opening.ornament]
      ? { "font-size": em(SIGNS[opening.ornament]!.size / title.size) }
      : {}),
  });
  const chapterMark = {
    display: "block",
    ...letters(number),
    ...placed(number),
    "font-size": em(number.size / title.size),
    "margin-bottom": em((line * Math.max(0, number.below)) / number.size),
  };
  if (numbersInText) add(".twyne-number", chapterMark);
  else if (opening.number && (chapters === undefined || chapters > 1)) {
    out.push(
      words("twyne-number", NUMBER_WORDS),
      words(
        "twyne-number-small",
        NUMBER_WORDS.map((word) => word.toLowerCase()),
      ),
    );
    add("h1", { "counter-increment": "twyne-chapter" });
    out.push(
      cssRule(
        // One chapter is a piece, and a piece has no number.
        chapters === undefined
          ? `${scope}:has(h1 ~ h1) h1::before`
          : `${scope} h1::before`,
        { content: numbered(opening.number), ...chapterMark },
      ),
    );
  }
  if (opening.lead === "line")
    add(
      openings(opening.each).map((selector) => `${selector}::first-line`),
      { "font-variant-caps": "small-caps", "letter-spacing": "0.05em" },
    );
  if (design.headings.numbered !== "none" && !numbersInText) {
    // Sections of one piece count from 1; chapters are the first figure.
    const all = design.headings.numbered === "all";
    const levels = ["h1", "h2", "h3", "h4", "h5", "h6"].slice(all ? 0 : 1);
    const counter = (level: string) => `twyne-${level}`;
    levels.forEach((level, at) => {
      const below = levels[at + 1];
      add(level, {
        "counter-increment": `${counter(level)}${level === "h1" && opening.number ? " twyne-chapter" : ""}`,
        "counter-reset": below && counter(below),
      });
      add(`${level}::before`, {
        content: `${levels
          .slice(0, at + 1)
          .map((name) => `counter(${counter(name)})`)
          .join(' "." ')} "\\2002"`,
      });
    });
  }
  add(".twyne-lead", {
    "font-variant-caps": "small-caps",
    "letter-spacing": "0.05em",
  });

  add(ELEMENT_SELECTORS.epigraph!, { padding: "0 1em 0 3em" });
  add(`${ELEMENT_SELECTORS.epigraph}[data-attribution]::after`, {
    content: "attr(data-attribution)",
    display: "block",
    "margin-top": "0.4em",
    "font-size": "0.85em",
    "font-style": "normal",
    "text-align": "right",
  });
  add(ELEMENT_SELECTORS.abstract!, { padding: "0 2.5em" });
  add(`${ELEMENT_SELECTORS.abstract}::before`, {
    content: '"Abstract"',
    display: "block",
    "margin-bottom": "0.4em",
    "font-family": family("label"),
    "font-size": "0.8em",
    "font-weight": 700,
    "letter-spacing": "0.2em",
    "text-align": "center",
    "text-transform": "uppercase",
  });
  add(ELEMENT_SELECTORS.direction!, { "padding-left": "3em" });

  /* ── Quotations, breaks and notes ──────────────────────────────────── */

  const inset = em(quote.inset / styles.quote.size);
  add("blockquote", {
    "margin-left": 0,
    "margin-right": 0,
    padding: quote.mark === "rule" ? `0.4em ${inset}` : `0 ${inset}`,
    border: 0,
    "border-left": quote.mark === "rule" ? `0.17em solid ${inks.accent}` : 0,
  });
  add("blockquote p", {
    margin: "0 0 0.5em",
    "text-align": styles.quote.align === "side" ? "left" : styles.quote.align,
    "text-indent": 0,
  });
  add("blockquote p:last-child", { margin: 0 });

  const pause = em(line * (paragraph.style === "indent" ? 1 : 1.1));
  const drawn = ornament(breaks.ornament, inks[breaks.ink], inks.rule);
  add('[data-role="scene-break"]', {
    height: "auto",
    margin: `${pause} 0`,
    "letter-spacing": 0,
    "line-height": 1,
    "text-align": "center",
    "text-indent": 0,
    color: inks[breaks.ink],
  });
  add('[data-role="scene-break"][data-style="ornament"]::before', {
    ...drawn,
    margin: breaks.ornament === "none" ? 0 : "0 auto",
  });
  add('[data-role="scene-break"][data-style="rule"]::before', {
    ...ornament("rule", inks.accent, inks.rule),
    margin: "0 auto",
  });
  add('[data-role="scene-break"][data-style="space"]', { height: em(line) });
  add("hr", {
    margin: `${pause} 0`,
    border: 0,
    "border-top": `1px solid ${inks.rule}`,
  });

  const { note, caption, table, code } = styles;
  add([".endnotes", ".footnotes"], {
    ...letters(note),
    "margin-top": em(3 / note.size),
    "padding-top": "1em",
    "border-top": design.notes.rule === "none" ? 0 : `1px solid ${inks.rule}`,
  });
  // Its heading is no section of the piece.
  add([".endnotes h2", ".footnotes h2"], {
    margin: "0 0 0.6em",
    "font-size": "1.2em",
    "counter-increment": "none",
  });
  add([".endnotes h2::before", ".footnotes h2::before"], { content: "none" });
  add(["sup", "sub"], {
    "font-size": "0.72em",
    "font-variant-numeric": "lining-nums",
    "line-height": 0,
  });

  /* ── Tables, figures and code ──────────────────────────────────────── */

  const wide = design.table.full ? "100%" : "auto";
  add("table", {
    ...letters(table),
    width: wide,
    margin: `${em((line * 0.9) / table.size)} 0`,
    "border-collapse": "collapse",
    "font-variant-numeric": "lining-nums tabular-nums",
  });
  add(["table p", "table li"], {
    margin: 0,
    hyphens: "manual",
    "text-align": "inherit",
    "text-indent": 0,
  });
  // A heading is set like the column under it, whatever the app gives tables.
  add("table th", {
    "text-align": "left",
    "font-family": "inherit",
    "font-size": "inherit",
    "letter-spacing": "inherit",
    "text-transform": "inherit",
  });
  add("table [data-figures]", { "text-align": "right" });
  const looks: Record<Look, [cell: string, edge: string]> = {
    grid: [`1px solid ${inks.rule}`, "0"],
    lines: ["0", `1.5px solid ${inks.ink}`],
    bands: ["0", `1px solid ${inks.ink}`],
    plain: ["0", "0"],
  };
  const draw = (selector: string, look: Look) => {
    const [cell, edge] = looks[look];
    add(selector, { "border-top": edge, "border-bottom": edge });
    add([`${selector} td`, `${selector} th`], {
      padding: look === "grid" ? "0.4em 0.55em" : "0.42em 0.6em",
      border: cell,
      background: "none",
      "vertical-align": "top",
    });
    add(`${selector} th`, {
      "font-weight": 700,
      background: design.table.head === "tint" && inks.tint,
      "border-bottom": look === "lines" && `1px solid ${inks.ink}`,
    });
    if (look === "bands")
      add(`${selector} tr:nth-child(even) > td`, {
        background: `color-mix(in srgb, ${inks.tint} 55%, transparent)`,
      });
  };
  draw("table", design.table.rules);
  // A table the writer dressed by hand keeps its own look.
  draw('table[data-table-style="grid"]', "grid");
  draw('table[data-table-style="minimal"]', "lines");
  draw('table[data-table-style="banded-rows"]', "bands");
  draw('table[data-table-style="plain"]', "plain");

  add(["caption", "figcaption"], {
    ...letters(caption),
    ...placed(caption),
    padding: "0.6em 0",
    "text-indent": 0,
  });
  add("caption", {
    "caption-side": design.table.caption === "above" ? "top" : "bottom",
    "font-size": em(caption.size / table.size),
  });
  add("figure", { margin: `${em(line)} 0` });
  add(["figure img", "figure svg"], {
    "max-width": "100%",
    height: "auto",
    "border-radius": design.figure.corners
      ? `${round(design.figure.corners)}pt`
      : 0,
  });
  if (design.figure.numbered && !numbersInText) {
    const counted = (kind: string, name: string) => ({
      content: `"${name} " counter(twyne-${kind}) "\\2002"`,
      "counter-increment": `twyne-${kind}`,
      "font-weight": 700,
    });
    add("caption::before", counted("table", "Table"));
    add("figcaption::before", counted("figure", "Figure"));
  }

  const { ground, ink } = codeInks(colour, design.code.ground);
  // A pale panel belongs to the room it is read in; a dark one is dark anywhere.
  const roomy = options.inks && design.code.ground !== "dark";
  add(["code", "pre"], {
    "font-family": family("mono"),
    "font-variant-ligatures": "none",
    "font-variant-numeric": "lining-nums",
  });
  add("code", { "font-size": "0.86em" });
  add("pre", {
    margin: `${em(line * 0.8)} 0`,
    padding: design.code.ground === "none" ? 0 : "0.9em 1.1em",
    "font-size": em(code.size),
    "line-height": round(code.leading),
    "text-align": "left",
    "white-space": "pre-wrap",
    border: 0,
    color: roomy ? inks.ink : ink,
    background:
      design.code.ground === "none" ? "none" : roomy ? inks.tint : ground,
  });
  add("pre code", { "font-size": "1em", color: "inherit", background: "none" });

  add("li::marker", {
    color: "inherit",
    "font-family": "inherit",
    "font-size": "inherit",
  });
  add("a", {
    color: inks.link,
    background: "none",
    "text-decoration": design.links.underline ? "underline" : "none",
    "text-decoration-thickness": "0.06em",
    "text-underline-offset": "0.16em",
  });

  // A note's number is a way to it, and still a number.
  add("a.twyne-note-link", { color: "inherit", "text-decoration": "none" });

  /* ── What a dressed page adds around the text ──────────────────────── */

  if (paragraph.verse)
    add(".twyne-verse", {
      display: "block",
      "padding-left": "2em",
      "text-indent": "-2em",
    });

  const { letterhead } = design;
  if (letterhead.place !== "none") {
    const split = letterhead.place === "split";
    add(".twyne-letterhead", {
      display: split ? "flex" : "block",
      "justify-content": "space-between",
      "align-items": "center",
      gap: "1em 2em",
      "margin-bottom": em(line * 1.5),
      "padding-bottom": letterhead.rule && em(line / 2),
      "border-bottom": letterhead.rule && `1px solid ${inks.accent}`,
      "line-height": 1.35,
      "text-align": split ? "left" : letterhead.place,
    });
    add(".twyne-letterhead img", {
      display: "inline-block",
      height: em(letterhead.logo / type.size),
      width: "auto",
      "max-width": "100%",
    });
    add(".twyne-letterhead-name", {
      "font-family": family("display"),
      "font-size": "1.35em",
      "font-weight": title.weight,
    });
    add(".twyne-letterhead-lines", {
      "font-family": family("furniture"),
      "font-size": "0.85em",
      "text-align": split && "right",
    });
  }
  if (opening.contact) {
    add(".twyne-contact", {
      display: "flex",
      "flex-wrap": "wrap",
      "justify-content": "space-between",
      gap: "0 2em",
      "margin-bottom": em(line * 3),
    });
    add(".twyne-contact > :last-child", { "white-space": "nowrap" });
  }
  if (breaks.end)
    add(".twyne-end", {
      ...(SIGNS[breaks.end as OrnamentId]
        ? {
            "font-family": SIGN_FACE,
            "font-size": em(SIGNS[breaks.end as OrnamentId]!.size),
            color: inks[breaks.ink],
          }
        : {}),
      "margin-top": em(line),
      "text-align": "center",
    });
  if (design.front.contents) {
    add(".twyne-contents", { margin: `${em(line)} 0 ${em(line * 2)}` });
    add(".twyne-contents ol", {
      margin: 0,
      padding: 0,
      "list-style": "none",
    });
    add(".twyne-contents li", { margin: "0.35em 0", "text-align": "left" });
    add(".twyne-contents .is-lower", { "padding-left": "1.6em" });
    add(".twyne-contents a", { color: inks.ink, "text-decoration": "none" });
    add(".twyne-contents-head", {
      ...letters(styles.h2),
      "margin-bottom": "0.4em",
    });
  }
  return out.join("\n");
}

/** An ornament as words, for documents that draw nothing. Rules have none. */
export const ornamentWords = (name: OrnamentId) => SIGNS[name]?.words ?? "";

/** The words of an end mark: a sign by its name, or what the writer typed. */
export const signWords = (end: string) =>
  SIGNS[end as OrnamentId]?.words ?? end;

/* ── Paper ─────────────────────────────────────────────────────────────── */

export interface PaperWords {
  title: string;
  author?: string;
  house?: string;
  header?: string;
  footer?: string;
}

/**
 * The same design when a browser prints the page. It has no first and last
 * line of a chapter to work with, so running heads name the piece throughout.
 */
export function paperCss(
  design: Design,
  words: PaperWords,
  options: Pick<SheetOptions, "scope" | "family" | "own"> & {
    /** The page draws its own frame, and keeps the margins inside it. */
    framed?: boolean;
  },
): string {
  const { page, furniture, opening, styles, type, paragraph } = settled(design);
  const { scope, own = [] } = options;
  const style = styles.furniture;
  const letters = `font: ${style.italic ? "italic " : ""}${style.weight} ${round(style.size * type.size)}pt/1.2 ${options.family(findFace(type[style.face], own))}; color: ${design.colour[style.ink]}; letter-spacing: ${em(style.tracking)};${style.case === "upper" ? " text-transform: uppercase;" : ""}`;
  const said = (slot: string): string => {
    if (!slot) return "";
    if (slot.includes("{page}")) {
      if (!furniture.folios) return "";
    } else if (!furniture.heads) return "";
    const values: Record<string, string> = {
      title: words.title,
      TITLE: words.title.toUpperCase(),
      chapter: words.title,
      section: "",
      author: words.author ?? "",
      surname: (words.author ?? "").split(" ").at(-1) ?? "",
      house: words.house ?? "",
    };
    return slot
      .split(/(\{\w+\})/)
      .filter(Boolean)
      .map((part) => {
        const name = /^\{(\w+)\}$/.exec(part)?.[1];
        if (!name) return quoted(part);
        if (name === "page") return "counter(page)";
        if (name === "pages") return "counter(pages)";
        return quoted(values[name] ?? "");
      })
      .join(" ");
  };
  const boxes = (side: "Left" | "Right") =>
    (["head", "foot"] as const)
      .flatMap((place) =>
        furniture[`${place}${side}`].map((slot, at) => {
          const edge = place === "head" ? "top" : "bottom";
          const own = place === "head" ? words.header : words.footer;
          const content = at === 0 && own ? quoted(own) : said(slot);
          return content
            ? `@${edge}-${["left", "center", "right"][at]} { content: ${content}; ${letters} }`
            : "";
        }),
      )
      .filter(Boolean)
      .join(" ");
  // A title page stands bare, and a first page keeps what an opening keeps.
  const first = (["head", "foot"] as const).flatMap((place) =>
    furniture[`${place}Right`].flatMap((slot, at) =>
      !design.front.title &&
      (furniture.opening === "all" ||
        (furniture.opening === "folio" && slot.includes("{page}")))
        ? []
        : `@${place === "head" ? "top" : "bottom"}-${["left", "center", "right"][at]} { content: none; }`,
    ),
  );
  const margins = (left: number, right: number) =>
    `margin: ${page.top}pt ${right}pt ${page.bottom}pt ${left}pt;`;
  const sheet = `size: ${page.width}pt ${page.height}pt;`;
  const line = type.leading / type.size;
  return [
    options.framed
      ? `@page { ${sheet} margin: 0; }`
      : page.facing
        ? `@page { ${sheet} } @page :right { ${margins(page.inside, page.outside)} ${boxes("Right")} } @page :left { ${margins(page.outside, page.inside)} ${boxes("Left")} }`
        : `@page { ${sheet} ${margins(page.inside, page.outside)} ${boxes("Right")} }`,
    options.framed || !first.length
      ? ""
      : `@page :first { ${first.join(" ")} }`,
    "@media print {",
    cssRule(scope, {
      "font-size": `${type.size}pt`,
      columns: page.columns > 1 && page.columns,
      "column-gap": page.columns > 1 && `${page.gutter}pt`,
    }),
    page.columns > 1 && opening.span
      ? cssRule(`${scope} > h1:first-of-type, ${scope} > .twyne-head`, {
          "column-span": "all",
        })
      : "",
    cssRule(`${scope} h1`, {
      "break-after": "avoid",
      ...(opening.sink > 0
        ? { "padding-top": em((opening.sink * line) / styles.title.size) }
        : {}),
    }),
    opening.start === "run"
      ? ""
      : cssRule(`${scope} > * ~ h1`, { "margin-top": 0 }) +
        cssRule(`${scope} h1 ~ h1`, {
          "break-before": opening.start === "recto" ? "right" : "page",
        }),
    cssRule(
      ["h2", "h3", "h4", "h5", "h6", "caption", '[data-keep-with-next="true"]']
        .map((selector) => `${scope} ${selector}`)
        .join(", "),
      { "break-after": "avoid" },
    ),
    cssRule(
      ["pre", "figure", "blockquote", "tr", "img"]
        .map((selector) => `${scope} ${selector}`)
        .join(", "),
      { "break-inside": "avoid" },
    ),
    cssRule(`${scope} p`, {
      orphans: paragraph.guard ? 2 : 1,
      widows: paragraph.guard ? 2 : 1,
    }),
    "}",
  ]
    .filter(Boolean)
    .join("\n");
}
