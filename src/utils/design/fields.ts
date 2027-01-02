/**
 * Every value in a design: what it is called, what it may be, and which part
 * of the page it belongs to. The exact controls are built from this list, and
 * so is the check on designs that arrive from a file or another device.
 */
import {
  COVER_SYSTEMS,
  ELEMENTS,
  ORNAMENTS,
  STANDARD,
  TRIMS,
  flatten,
  type Changes,
  type DesignValue,
  type ElementId,
} from "./model";

/** The drawers of the case. A House can fix any of them. */
export const PARTS = [
  { id: "type", label: "Type" },
  { id: "paragraph", label: "Paragraphs" },
  { id: "page", label: "Page" },
  { id: "opening", label: "Openings" },
  { id: "headings", label: "Headings" },
  { id: "furniture", label: "Running heads" },
  { id: "breaks", label: "Breaks, quotations and notes" },
  { id: "figures", label: "Figures, tables and code" },
  { id: "colour", label: "Colour" },
  { id: "cover", label: "Cover" },
] as const;
export type PartId = (typeof PARTS)[number]["id"];

const STYLE_PART: Record<ElementId, PartId> = {
  title: "opening",
  number: "opening",
  subtitle: "opening",
  byline: "opening",
  kicker: "opening",
  standfirst: "opening",
  epigraph: "opening",
  abstract: "opening",
  h2: "headings",
  h3: "headings",
  h4: "headings",
  h5: "headings",
  h6: "headings",
  quote: "breaks",
  note: "breaks",
  cue: "breaks",
  direction: "breaks",
  caption: "figures",
  table: "figures",
  code: "figures",
  furniture: "furniture",
};

export const ELEMENT_LABELS: Record<ElementId, string> = {
  title: "Title",
  number: "Chapter number",
  subtitle: "Subtitle",
  byline: "Author's name",
  kicker: "Kicker",
  standfirst: "Standfirst",
  epigraph: "Epigraph",
  abstract: "Abstract",
  h2: "First heading",
  h3: "Second heading",
  h4: "Third heading",
  h5: "Fourth heading",
  h6: "Fifth heading",
  quote: "Quotation",
  caption: "Caption",
  note: "Note",
  table: "Table text",
  code: "Code",
  cue: "Speaker",
  direction: "Stage direction",
  furniture: "Running head",
};

export type Field = { label: string } & (
  | { kind: "number"; min: number; max: number; step: number; unit: string }
  /** Points, shown in the writer's own unit. */
  | { kind: "length"; min: number; max: number }
  | {
      kind: "choice";
      options: readonly { value: string | number; label: string }[];
    }
  | { kind: "yes" }
  | { kind: "face" }
  | { kind: "colour" }
  | { kind: "colours" }
  | { kind: "words"; hint?: string }
  | { kind: "slots" }
);

const number = (
  label: string,
  min: number,
  max: number,
  step: number,
  unit = "",
): Field => ({ label, kind: "number", min, max, step, unit });
const length = (label: string, min: number, max: number): Field => ({
  label,
  kind: "length",
  min,
  max,
});
const choice = (label: string, options: Record<string, string>): Field => ({
  label,
  kind: "choice",
  options: Object.entries(options).map(([value, name]) => ({
    value,
    label: name,
  })),
});
const yes = (label: string): Field => ({ label, kind: "yes" });
const face = (label: string): Field => ({ label, kind: "face" });
const colour = (label: string): Field => ({ label, kind: "colour" });

export const ORNAMENT_LABELS: Record<(typeof ORNAMENTS)[number], string> = {
  none: "None",
  star: "Star",
  stars: "Three stars",
  asterism: "Asterism",
  asterisks: "Asterisks",
  dots: "Dots",
  fleuron: "Leaf",
  rule: "Rule",
  swell: "Swelled rule",
  hash: "Hash",
  square: "Square",
};
export const COVER_LABELS: Record<(typeof COVER_SYSTEMS)[number], string> = {
  stack: "Stack",
  classic: "Classic",
  band: "Band",
  corner: "Corner",
  column: "Column",
};
const INKS = { ink: "Text ink", secondary: "Second ink", accent: "Accent" };
const CASES = {
  none: "As written",
  upper: "Capitals",
  small: "Small capitals",
};
const slots = (label: string): Field => ({ label, kind: "slots" });

const FIELDS: Record<string, Field> = {
  "type.text": face("Text"),
  "type.display": face("Titles"),
  "type.label": face("Labels and tables"),
  "type.mono": face("Code"),
  "type.furniture": face("Running heads"),
  "type.size": number("Text size", 6, 24, 0.25, "pt"),
  "type.leading": number("Line to line", 7, 48, 0.25, "pt"),
  "type.figures": choice("Numerals", { old: "Old style", lining: "Lining" }),

  "paragraph.style": choice("New paragraph", {
    indent: "Indented",
    space: "Spaced",
  }),
  "paragraph.indent": number("Indent", 0, 6, 0.1, "em"),
  "paragraph.space": number("Space between", 0, 3, 0.05, "lines"),
  "paragraph.align": choice("Right edge", {
    justify: "Even",
    left: "Ragged",
  }),
  "paragraph.hyphenate": yes("Divide words"),
  "paragraph.language": choice("Language", {
    en: "English",
    "en-GB": "English, British",
    "en-US": "English, American",
    fr: "French",
    de: "German",
    es: "Spanish",
    it: "Italian",
    pt: "Portuguese",
    nl: "Dutch",
    sv: "Swedish",
    da: "Danish",
    nb: "Norwegian",
    fi: "Finnish",
    pl: "Polish",
    cs: "Czech",
    la: "Latin",
  }),
  "paragraph.verse": yes("Set as verse"),
  "paragraph.guard": yes("Keep two lines together at a page break"),
  "paragraph.flex": number("Give in the letterfit", 0, 0.04, 0.002, "em"),
  "paragraph.lineNumbers": number("Number every", 0, 20, 1, "lines"),

  "page.trim": choice(
    "Sheet",
    Object.fromEntries(
      Object.entries(TRIMS).map(([id, trim]) => [id, trim.label]),
    ),
  ),
  "page.turned": yes("Turned on its side"),
  "page.width": length("Width", 180, 1224),
  "page.height": length("Height", 240, 1584),
  "page.inside": length("Inside margin", 0, 288),
  "page.outside": length("Outside margin", 0, 288),
  "page.top": length("Head margin", 0, 288),
  "page.bottom": length("Foot margin", 0, 288),
  "page.facing": yes("Facing pages"),
  "page.columns": {
    label: "Columns",
    kind: "choice",
    options: [
      { value: 1, label: "One" },
      { value: 2, label: "Two" },
      { value: 3, label: "Three" },
    ],
  },
  "page.gutter": length("Between columns", 6, 72),
  "page.border": choice("Border", {
    none: "None",
    plain: "Plain rule",
    botanical: "Botanical",
    engraved: "Engraved",
    illuminated: "Illuminated",
  }),

  "furniture.heads": yes("Print running heads"),
  "furniture.folios": yes("Print page numbers"),
  "furniture.headLeft": slots("Head, left page"),
  "furniture.headRight": slots("Head, right page"),
  "furniture.footLeft": slots("Foot, left page"),
  "furniture.footRight": slots("Foot, right page"),
  "furniture.rule": choice("Rule", {
    none: "None",
    head: "At the head",
    foot: "At the foot",
    both: "Both",
  }),
  "furniture.gap": number("Clear of the text by", 0, 5, 0.1, "lines"),
  "furniture.opening": choice("On an opening page", {
    none: "Nothing",
    folio: "The page number",
    all: "Everything",
  }),

  "opening.start": choice("Chapters begin", {
    run: "Where the last one ends",
    page: "On a new page",
    recto: "On a right-hand page",
  }),
  "opening.sink": number("Sink", 0, 30, 0.5, "lines"),
  "opening.number": {
    label: "Chapter number",
    kind: "words",
    hint: "{1}, {I} or {One}, with words around it",
  },
  "opening.ornament": choice("Ornament under the title", ORNAMENT_LABELS),
  "opening.byline": {
    label: "Author's name",
    kind: "words",
    hint: "{author}, with words around it",
  },
  "opening.contact": yes("Name and address above the title"),
  "opening.named": yes("Print the folio's name when the text has no title"),
  "opening.span": yes("Titles cross the columns"),
  "opening.balance": yes("Even out the lines of a title"),
  "opening.lead": choice("First words", {
    none: "Plain",
    words: "Four words in small capitals",
    line: "First line in small capitals",
  }),
  "opening.initial": choice("Opening letter", {
    none: "None",
    plain: "Large letter",
    illuminated: "Painted letter",
  }),
  "opening.initialLines": number("Letter height", 2, 9, 1, "lines"),
  "opening.initialSize": number("Letter height, exact", 0, 200, 0.5, "pt"),
  "opening.initialFace": choice("Letter from", {
    text: "The text face",
    display: "The title face",
  }),
  "opening.initialInk": choice("Letter in", INKS),
  "opening.initialSet": choice("Painted set", {
    botanical: "Botanical",
    alternate: "Second set",
  }),
  "opening.each": yes("Dress every chapter's first paragraph"),

  "headings.numbered": choice("Numbered", {
    none: "No",
    sections: "Sections only",
    all: "Every heading",
  }),

  "quote.mark": choice("Quotation mark-out", { none: "None", rule: "A rule" }),
  "quote.inset": number("Quotation inset", 0, 6, 0.1, "em"),
  "notes.place": choice("Notes go", {
    written: "Where each was written for",
    foot: "At the foot of the page",
    end: "At the end",
  }),
  "notes.rule": choice("Rule above notes", {
    short: "Short",
    full: "Full measure",
    none: "None",
  }),
  "breaks.ornament": choice("Scene break", ORNAMENT_LABELS),
  "breaks.ink": choice("Scene break in", INKS),
  "breaks.end": {
    label: "At the very end",
    kind: "words",
    hint: "A word, or an ornament's name",
  },

  "table.rules": choice("Table rules", {
    grid: "Every cell",
    lines: "Head, top and foot",
    bands: "Bands",
    plain: "None",
  }),
  "table.head": choice("Table head", { tint: "Tinted", plain: "Plain" }),
  "table.caption": choice("Table caption", {
    above: "Above",
    below: "Below",
  }),
  "table.full": yes("Stretch tables to the measure"),
  "table.lineUp": yes("Line figures up on the right"),
  "code.ground": choice("Code on", {
    dark: "A dark panel",
    tint: "A tint",
    none: "Bare paper",
  }),
  "code.numbered": yes("Number the lines of code"),
  "figure.numbered": yes("Number figures and tables"),
  "figure.line": number("Line weight in diagrams", 0.25, 3, 0.05, "pt"),
  "figure.corners": number("Rounded corners", 0, 24, 1, "pt"),

  "colour.paper": colour("Paper"),
  "colour.printPaper": yes("Print the paper colour"),
  "colour.ink": colour("Text"),
  "colour.secondary": colour("Second ink"),
  "colour.accent": colour("Accent"),
  "colour.link": colour("Links"),
  "colour.rule": colour("Rules"),
  "colour.tint": colour("Tints"),
  "colour.figures": { label: "Figure colours", kind: "colours" },
  "links.underline": yes("Underline links"),

  "letterhead.place": choice("Letterhead", {
    none: "None",
    left: "Left",
    center: "Middle",
    right: "Right",
    split: "Mark left, address right",
  }),
  "letterhead.logo": number("Mark height", 12, 144, 1, "pt"),
  "letterhead.rule": yes("Rule under the letterhead"),
  "front.title": yes("Title page"),
  "front.contents": yes("Contents page"),

  "cover.system": choice("Cover", COVER_LABELS),
  "cover.ground": colour("Cover ground"),
  "cover.ink": colour("Cover ink"),
  "cover.accent": colour("Cover accent"),
  "cover.scale": number("Title size", 0.4, 1, 0.02, "of what fits"),
  "cover.titleCase": choice("Title in", CASES),
  "cover.face": choice("Title from", {
    text: "The text face",
    display: "The title face",
    label: "The label face",
  }),
  "cover.picture": choice("Picture", {
    none: "None",
    full: "Whole cover",
    plate: "A plate",
  }),
};

const STYLE_FIELDS: Record<string, Field> = {
  face: choice("Face", {
    text: "Text",
    display: "Titles",
    label: "Labels",
    mono: "Code",
    furniture: "Running heads",
  }),
  size: number("Size", 0.4, 10, 0.01, "× text"),
  weight: number("Weight", 100, 900, 100),
  italic: yes("Italic"),
  case: choice("Letters", CASES),
  tracking: number("Letterspacing", -0.08, 0.5, 0.005, "em"),
  ink: choice("Ink", INKS),
  align: choice("Stands", {
    left: "Left",
    center: "Middle",
    right: "Right",
    justify: "Even edges",
    side: "In the margin",
  }),
  leading: number("Line to line", 0.8, 3, 0.01, "× size"),
  above: number("Room above", -0.9, 8, 0.05, "lines"),
  below: number("Room below", -0.9, 8, 0.05, "lines"),
};

export function fieldAt(path: string): Field | null {
  if (Object.hasOwn(FIELDS, path)) return FIELDS[path];
  const [root, element, key] = path.split(".");
  return root === "styles" &&
    (ELEMENTS as readonly string[]).includes(element) &&
    Object.hasOwn(STYLE_FIELDS, key)
    ? STYLE_FIELDS[key]
    : null;
}

export function partOf(path: string): PartId {
  const [root, element] = path.split(".");
  switch (root) {
    case "styles":
      return STYLE_PART[element as ElementId] ?? "type";
    case "letterhead":
    case "front":
      return "opening";
    case "quote":
    case "notes":
      return "breaks";
    case "table":
    case "code":
    case "figure":
      return "figures";
    case "links":
      return "colour";
    default:
      return path === "colour.figures" ? "figures" : (root as PartId);
  }
}

const PATHS = Object.keys(flatten(STANDARD));

/** The values under one part, in the order they are offered. */
export function pathsOf(part: PartId): string[] {
  return PATHS.filter((path) => partOf(path) === part);
}

/**
 * What a fixed part holds. Fixing the type fixes the faces; the size belongs
 * to the page a template was drawn for.
 */
export function isFixedBy(path: string, fixed: readonly PartId[]): boolean {
  if (path === "type.size" || path === "type.leading") return false;
  return fixed.includes(partOf(path));
}

const HEX = /^#[0-9a-f]{6}$/i;

/** `value` made safe for `path`, or null when it says nothing usable. */
export function cleanValue(path: string, value: unknown): DesignValue | null {
  const field = fieldAt(path);
  if (!field) return null;
  switch (field.kind) {
    case "number":
    case "length":
      return typeof value === "number" && Number.isFinite(value)
        ? Math.min(field.max, Math.max(field.min, value))
        : null;
    case "choice":
      return field.options.some((option) => option.value === value)
        ? (value as DesignValue)
        : null;
    case "yes":
      return typeof value === "boolean" ? value : null;
    case "face":
      return typeof value === "string" && /^[\w:-]{1,80}$/.test(value)
        ? value
        : null;
    case "colour":
      return typeof value === "string" && HEX.test(value)
        ? value.toLowerCase()
        : null;
    case "colours":
      return Array.isArray(value) &&
        value.length <= 12 &&
        value.every((item) => typeof item === "string" && HEX.test(item))
        ? value.map((item: string) => item.toLowerCase())
        : null;
    case "words":
      return typeof value === "string" ? value.slice(0, 120) : null;
    case "slots":
      return Array.isArray(value) &&
        value.length === 3 &&
        value.every((item) => typeof item === "string")
        ? value.map((item: string) => item.slice(0, 120))
        : null;
  }
}

/** Only the changes this version understands, each within its limits. */
export function cleanChanges(raw: unknown): Changes {
  const out: Changes = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [path, value] of Object.entries(raw)) {
    const clean = cleanValue(path, value);
    if (clean !== null) out[path] = clean;
  }
  return out;
}

/** The words people use for a value, for captions and provenance. */
export function sayValue(path: string, value: DesignValue): string {
  const field = fieldAt(path);
  if (!field) return String(value);
  if (field.kind === "choice")
    return (
      field.options.find((option) => option.value === value)?.label ??
      String(value)
    );
  if (field.kind === "yes") return value ? "Yes" : "No";
  if (field.kind === "number")
    return `${Number((value as number).toFixed(3))}${field.unit ? ` ${field.unit}` : ""}`;
  if (field.kind === "length")
    return `${Number((value as number).toFixed(1))} pt`;
  return Array.isArray(value) ? value.join(", ") : String(value);
}
