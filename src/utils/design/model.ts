/**
 * A design: everything about how a piece looks, as plain data.
 *
 * Nothing here is code for one kind of document. A novel, a report and a
 * letter are three sets of values for the same fields, which is what lets a
 * House set some of them, a series change a few, and one piece depart from
 * both. The Typst template reads this object directly, and the native app will
 * read the same JSON.
 *
 * Sizes are shares of the text size and vertical space is counted in lines of
 * text, so changing the text size or the leading carries the whole page along.
 */
import type { PageBorderStyle } from "../../types";
import { figurePalette } from "./colour";

/** The jobs a typeface can have on the page. */
export const ROLES = ["text", "display", "label", "mono", "furniture"] as const;
export type Role = (typeof ROLES)[number];

export type LetterCase = "none" | "upper" | "small";
export type InkRole = "ink" | "secondary" | "accent";
/** `side` hangs the words in the margin beside the text. */
export type Alignment = "left" | "center" | "right" | "justify" | "side";

export interface TypeStyle {
  face: Role;
  /** Share of the text size. */
  size: number;
  weight: number;
  italic: boolean;
  case: LetterCase;
  /** Letterspacing in em. */
  tracking: number;
  ink: InkRole;
  align: Alignment;
  /** Baseline to baseline, as a share of this style's own size. */
  leading: number;
  /**
   * Room above and below in lines of text, from baseline to baseline: 0 is
   * the next line, 1 leaves a line empty, less than 0 closes up.
   */
  above: number;
  below: number;
}

/** Everything in a piece that is set in its own way. */
export const ELEMENTS = [
  "title",
  "number",
  "subtitle",
  "byline",
  "kicker",
  "standfirst",
  "epigraph",
  "abstract",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "quote",
  "caption",
  "note",
  "table",
  "code",
  "cue",
  "direction",
  "furniture",
] as const;
export type ElementId = (typeof ELEMENTS)[number];

export const ORNAMENTS = [
  "none",
  "star",
  "stars",
  "asterism",
  "asterisks",
  "dots",
  "fleuron",
  "rule",
  "swell",
  "hash",
  "square",
] as const;
export type OrnamentId = (typeof ORNAMENTS)[number];

/** Page sizes in points, named the way a printer asks for them. */
export const TRIMS = {
  letter: { label: "US Letter", width: 612, height: 792 },
  legal: { label: "US Legal", width: 612, height: 1008 },
  a4: { label: "A4", width: 595.28, height: 841.89 },
  a5: { label: "A5", width: 419.53, height: 595.28 },
  pocket: { label: "Pocket, 5 × 8 in", width: 360, height: 576 },
  b: { label: "B format, 129 × 198 mm", width: 365.67, height: 561.26 },
  digest: { label: "Digest, 5½ × 8½ in", width: 396, height: 612 },
  royal: { label: "6 × 9 in", width: 432, height: 648 },
  crown: { label: "7 × 10 in", width: 504, height: 720 },
  custom: { label: "Your own size", width: 432, height: 648 },
} as const;
export type TrimId = keyof typeof TRIMS;

/** Three places in a running head: outer or left, middle, inner or right. */
export type Slots = [string, string, string];

export interface Design {
  type: {
    text: string;
    display: string;
    label: string;
    mono: string;
    furniture: string;
    /** Points. */
    size: number;
    /** Points from baseline to baseline. */
    leading: number;
    figures: "old" | "lining";
  };
  paragraph: {
    style: "indent" | "space";
    /** Em. */
    indent: number;
    /** Lines left empty between spaced paragraphs. */
    space: number;
    align: "justify" | "left";
    hyphenate: boolean;
    language: string;
    /** Keep the line breaks of verse and hang the turned-over lines. */
    verse: boolean;
    /** Keep the first two and last two lines of a paragraph together. */
    guard: boolean;
    /** Em a letter gap may give or take to even out a justified line. */
    flex: number;
    /** Number every nth line in the margin; 0 for none. */
    lineNumbers: number;
  };
  page: {
    trim: TrimId;
    /** The sheet lies on its side. */
    turned: boolean;
    /** Points; they follow the trim unless it is the writer's own size. */
    width: number;
    height: number;
    /** Points. Inside and outside are left and right when pages do not face. */
    inside: number;
    outside: number;
    top: number;
    bottom: number;
    facing: boolean;
    columns: 1 | 2 | 3;
    gutter: number;
    border: PageBorderStyle;
  };
  furniture: {
    heads: boolean;
    folios: boolean;
    headLeft: Slots;
    headRight: Slots;
    footLeft: Slots;
    footRight: Slots;
    rule: "none" | "head" | "foot" | "both";
    /** Lines between the text and the words above or below it. */
    gap: number;
    /** What a page that opens a chapter keeps. */
    opening: "none" | "folio" | "all";
  };
  opening: {
    start: "run" | "page" | "recto";
    /** Lines of empty page above the title. */
    sink: number;
    /** "", "{1}", "{I}", "{One}" or words around one: "Chapter {One}". */
    number: string;
    ornament: OrnamentId;
    /** "", "{author}" or "by {author}". */
    byline: string;
    /** Name, address and word count above the title, as submissions want. */
    contact: boolean;
    /** Print the piece's name when the text has no title of its own. */
    named: boolean;
    /** Let the title and its matter cross the columns. */
    span: boolean;
    /** Break titles into lines of even length. */
    balance: boolean;
    lead: "none" | "words" | "line";
    initial: "none" | "plain" | "illuminated";
    /** Height in lines, or an exact size in points when `initialSize` is set. */
    initialLines: number;
    initialSize: number;
    initialFace: "text" | "display";
    initialInk: InkRole;
    initialSet: "botanical" | "alternate";
    /** Treat the first paragraph of every chapter, not only of the piece. */
    each: boolean;
  };
  headings: { numbered: "none" | "sections" | "all" };
  quote: { mark: "none" | "rule"; inset: number };
  notes: { place: "written" | "foot" | "end"; rule: "short" | "full" | "none" };
  breaks: { ornament: OrnamentId; ink: InkRole; end: string };
  table: {
    rules: "grid" | "lines" | "bands" | "plain";
    head: "tint" | "plain";
    caption: "above" | "below";
    /** Stretch to the measure instead of closing up on the words. */
    full: boolean;
    /** Set columns of numbers right, with figures of one width. */
    lineUp: boolean;
  };
  code: { ground: "dark" | "tint" | "none"; numbered: boolean };
  figure: {
    numbered: boolean;
    /** Points. */
    line: number;
    corners: number;
  };
  colour: {
    paper: string;
    /** Print the paper colour instead of leaving the sheet bare. */
    printPaper: boolean;
    ink: string;
    secondary: string;
    accent: string;
    link: string;
    rule: string;
    tint: string;
    /** Told apart in diagrams and charts. Empty: made from the accent. */
    figures: string[];
  };
  links: { underline: boolean };
  letterhead: {
    place: "none" | "left" | "center" | "right" | "split";
    /** Points. */
    logo: number;
    rule: boolean;
  };
  front: { title: boolean; contents: boolean };
  cover: {
    system: CoverSystem;
    ground: string;
    ink: string;
    accent: string;
    /** Share of the largest size that fits. */
    scale: number;
    titleCase: LetterCase;
    face: "text" | "display" | "label";
    picture: "none" | "full" | "plate";
  };
  styles: Record<ElementId, TypeStyle>;
}

export const COVER_SYSTEMS = [
  "stack",
  "classic",
  "band",
  "corner",
  "column",
] as const;
export type CoverSystem = (typeof COVER_SYSTEMS)[number];

const style = (values: Partial<TypeStyle>): TypeStyle => ({
  face: "text",
  size: 1,
  weight: 400,
  italic: false,
  case: "none",
  tracking: 0,
  ink: "ink",
  align: "left",
  leading: 1.5,
  above: 0,
  below: 0,
  ...values,
});

/**
 * Twyne's own page, value for value as it has always printed, so a folio that
 * never visits the composing room keeps its look.
 */
export const STANDARD: Design = {
  type: {
    text: "lora",
    display: "libre-baskerville",
    label: "dm-sans",
    mono: "dejavu-mono",
    furniture: "special-elite",
    size: 13.5,
    leading: 20.25,
    figures: "old",
  },
  paragraph: {
    style: "space",
    indent: 1.2,
    space: 0.2667,
    align: "justify",
    hyphenate: true,
    language: "en",
    verse: false,
    guard: true,
    flex: 0,
    lineNumbers: 0,
  },
  page: {
    trim: "letter",
    turned: false,
    width: 612,
    height: 792,
    inside: 36,
    outside: 36,
    top: 54,
    bottom: 54,
    facing: false,
    columns: 1,
    gutter: 18,
    border: "plain",
  },
  furniture: {
    heads: false,
    folios: true,
    headLeft: ["{title}", "", ""],
    headRight: ["{title}", "", ""],
    footLeft: ["", "", "{page}"],
    footRight: ["", "", "{page}"],
    rule: "none",
    gap: 0.5333,
    opening: "all",
  },
  opening: {
    start: "run",
    sink: 0,
    number: "",
    ornament: "star",
    byline: "",
    contact: false,
    named: false,
    span: false,
    balance: false,
    lead: "none",
    initial: "illuminated",
    initialLines: 3,
    initialSize: 56.7,
    initialFace: "text",
    initialInk: "accent",
    initialSet: "botanical",
    each: false,
  },
  headings: { numbered: "none" },
  quote: { mark: "rule", inset: 1.25 },
  notes: { place: "written", rule: "short" },
  breaks: { ornament: "stars", ink: "accent", end: "" },
  table: {
    rules: "grid",
    head: "tint",
    caption: "below",
    full: false,
    lineUp: false,
  },
  code: { ground: "dark", numbered: false },
  figure: { numbered: false, line: 1, corners: 0 },
  colour: {
    paper: "#fbf6e7",
    printPaper: true,
    ink: "#1f1b16",
    secondary: "#4a3f33",
    accent: "#c1272d",
    link: "#2c4a7c",
    rule: "#ddd0b1",
    tint: "#ebe1c9",
    figures: [],
  },
  links: { underline: true },
  letterhead: { place: "none", logo: 36, rule: false },
  front: { title: false, contents: false },
  cover: {
    system: "classic",
    ground: "#f4ecd8",
    ink: "#1f1b16",
    accent: "#c1272d",
    scale: 1,
    titleCase: "none",
    face: "display",
    picture: "none",
  },
  styles: {
    title: style({
      face: "display",
      size: 2.2222,
      weight: 700,
      tracking: -0.01,
      align: "center",
      leading: 1.17,
      above: 2.5111,
      below: 0.6519,
    }),
    number: style({
      face: "label",
      size: 0.7407,
      weight: 700,
      case: "upper",
      tracking: 0.2,
      ink: "accent",
      align: "center",
      below: 0.3,
    }),
    subtitle: style({
      size: 1.2593,
      italic: true,
      ink: "secondary",
      align: "center",
      leading: 1.2,
      below: 0.6519,
    }),
    byline: style({
      size: 1,
      ink: "secondary",
      align: "center",
      below: 0.6519,
    }),
    kicker: style({
      face: "label",
      size: 0.7407,
      weight: 700,
      tracking: 0.2,
      ink: "accent",
      below: -0.0395,
    }),
    standfirst: style({ size: 1.2222, leading: 1.4, below: 0.5531 }),
    epigraph: style({
      size: 0.92,
      italic: true,
      ink: "secondary",
      leading: 1.3,
      above: 0.2293,
      below: 0.5333,
    }),
    abstract: style({
      size: 0.9,
      align: "justify",
      leading: 1.35,
      below: 0.6519,
    }),
    h2: style({
      face: "display",
      size: 1.3333,
      weight: 700,
      leading: 1.17,
      above: 1.4622,
      below: 0.2568,
    }),
    h3: style({
      face: "label",
      size: 0.6667,
      weight: 700,
      case: "upper",
      tracking: 0.32,
      ink: "accent",
      leading: 1.1,
      above: 0.6938,
      below: 0.0593,
    }),
    h4: style({
      face: "display",
      weight: 700,
      leading: 1.17,
      above: 0.6985,
      below: -0.0395,
    }),
    h5: style({
      face: "display",
      weight: 700,
      leading: 1.17,
      above: 0.501,
      below: -0.0889,
    }),
    h6: style({
      face: "display",
      weight: 700,
      leading: 1.17,
      above: 0.4022,
      below: -0.1383,
    }),
    quote: style({
      face: "display",
      size: 1.25,
      italic: true,
      ink: "secondary",
      leading: 1.32,
      above: 0.4416,
      below: 0.2667,
    }),
    caption: style({
      face: "label",
      size: 0.6933,
      ink: "secondary",
      leading: 1.35,
      above: 0.4,
      below: 0.8,
    }),
    note: style({ size: 0.7225, ink: "secondary", leading: 1.5 }),
    table: style({ face: "label", size: 0.8444, leading: 1.35 }),
    code: style({ face: "mono", size: 0.7778, leading: 1.41 }),
    cue: style({ case: "upper", align: "center", above: 0.4 }),
    direction: style({ italic: true, above: -0.2667, below: -0.2667 }),
    furniture: style({
      face: "furniture",
      size: 0.5926,
      ink: "secondary",
      leading: 1.2,
    }),
  },
};

/* ── Paths ─────────────────────────────────────────────────────────────── */

/** One value a layer sets: `{"type.text": "eb-garamond"}`. */
export type DesignValue = string | number | boolean | string[];
export type Changes = Record<string, DesignValue>;

function isBranch(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function flatten(design: Design): Changes {
  const out: Changes = {};
  const walk = (node: Record<string, unknown>, prefix: string) => {
    for (const [key, value] of Object.entries(node)) {
      const path = prefix ? `${prefix}.${key}` : key;
      if (isBranch(value)) walk(value, path);
      else out[path] = value as DesignValue;
    }
  };
  walk(design as unknown as Record<string, unknown>, "");
  return out;
}

export function readValue(design: Design, path: string): DesignValue {
  let node: unknown = design;
  for (const key of path.split("."))
    node = isBranch(node) ? node[key] : undefined;
  return node as DesignValue;
}

/** A copy of `design` with `changes` applied. Unknown paths are ignored. */
export function withChanges(design: Design, changes: Changes): Design {
  const copy = structuredClone(design) as Design;
  for (const [path, value] of Object.entries(changes)) {
    const keys = path.split(".");
    const last = keys.pop()!;
    let node: unknown = copy;
    for (const key of keys) node = isBranch(node) ? node[key] : undefined;
    if (isBranch(node) && last in node)
      node[last] = Array.isArray(value) ? [...value] : value;
  }
  return copy;
}

export function sameValue(a: DesignValue, b: DesignValue): boolean {
  return Array.isArray(a) && Array.isArray(b)
    ? a.length === b.length && a.every((item, index) => item === b[index])
    : a === b;
}

/** What `to` says differently from `from`. */
export function difference(from: Design, to: Design): Changes {
  const before = flatten(from);
  const out: Changes = {};
  for (const [path, value] of Object.entries(flatten(to)))
    if (!sameValue(before[path], value)) out[path] = value;
  return out;
}

/**
 * The design as it will be printed: the sheet follows its trim, margins leave
 * room for text, and figure colours left open are made from the accent.
 */
export function settled(design: Design): Design {
  const copy = structuredClone(design) as Design;
  const { page, colour } = copy;
  if (page.trim !== "custom") {
    const { width, height } = TRIMS[page.trim];
    [page.width, page.height] = page.turned ? [height, width] : [width, height];
  }
  // A drawn frame stands in the margins and needs them clear of text.
  if (page.border !== "none" && page.border !== "plain")
    for (const side of ["inside", "outside", "top", "bottom"] as const)
      page[side] = Math.max(60, page[side]);
  const fit = (a: number, b: number, room: number) =>
    a + b > room ? [(a * room) / (a + b), (b * room) / (a + b)] : [a, b];
  const gutters = (page.columns - 1) * page.gutter;
  [page.inside, page.outside] = fit(
    page.inside,
    page.outside,
    Math.max(0, page.width - gutters - 90 * page.columns),
  );
  [page.top, page.bottom] = fit(page.top, page.bottom, page.height - 120);
  if (!colour.figures.length)
    colour.figures = figurePalette(colour.accent, colour.paper);
  return copy;
}

/** True when `path` is `prefix` or lies under it. */
export function under(path: string, prefix: string): boolean {
  return path === prefix || path.startsWith(`${prefix}.`);
}
