/**
 * The choices each drawer lays out. A choice is a few values set together, the
 * way a typesetter would set them, and is always shown on the writer's own
 * words. Single values can be changed one step deeper, from `fields.ts`.
 */
import { figurePalette, isDark, legible, mix } from "./colour";
import { facesFor, findFace, type Face } from "./faces";
import { ORNAMENT_LABELS, type PartId } from "./fields";
import { charactersPerLine, printersNumber } from "./measure";
import {
  ORNAMENTS,
  TRIMS,
  readValue,
  sameValue,
  withChanges,
  type Changes,
  type Design,
  type Slots,
  type TypeStyle,
} from "./model";
import type { SlipSample } from "./samples";

export interface Option {
  id: string;
  label: string;
  /** What someone choosing would want to know, in a few words. */
  note?: string;
  changes: Changes;
  /** Width of the slip as a share of its place, to compare sizes at one scale. */
  share?: number;
}

/** How large the slips are: whole rows, or two, three or five to a row. */
export type SlipSize = "row" | "half" | "third" | "sort";

export interface Group {
  id: string;
  label: string;
  size: SlipSize;
  /** Null: the choice is said in words, because a small sheet cannot show it. */
  sample: SlipSample | null;
  /** The slip in points; a width of its own makes the setting smaller. */
  width?: number;
  height: number;
  options: Option[];
}

const style = (element: string, values: Partial<TypeStyle>): Changes =>
  Object.fromEntries(
    Object.entries(values).map(([key, value]) => [
      `styles.${element}.${key}`,
      value,
    ]),
  );

/* ── Type ──────────────────────────────────────────────────────────────── */

const near = (value: number, step = 0.25) => Math.round(value / step) * step;

function type(design: Design, own: readonly Face[]): Group[] {
  const { size, leading } = design.type;
  const ratio = leading / size;
  const sizes = [-1, -0.5, 0, 0.5, 1].map((by) => Math.max(6, size + by));
  const lines = [-0.16, -0.08, 0, 0.08, 0.18].map((by) =>
    near(size * Math.max(1, ratio + by)),
  );
  return [
    {
      id: "text",
      label: "Text",
      size: "row",
      sample: "paragraph",
      height: 68,
      options: facesFor("text", own).map((face) => ({
        id: face.id,
        label: face.label,
        note: `${face.note} ${charactersPerLine(withChanges(design, { "type.text": face.id }), own)} characters to the line.`,
        changes: { "type.text": face.id },
      })),
    },
    {
      id: "size",
      label: "Size on line",
      size: "sort",
      sample: "word",
      height: 34,
      options: sizes.map((value) => ({
        id: String(value),
        label: `${printersNumber(value)} on ${printersNumber(near(value * ratio))}`,
        changes: { "type.size": value, "type.leading": near(value * ratio) },
      })),
    },
    {
      id: "leading",
      label: "Room between lines",
      size: "sort",
      sample: "paragraph",
      height: 62,
      options: [...new Set(lines)].map((value) => ({
        id: String(value),
        label: `${printersNumber(value)} pt`,
        changes: { "type.leading": value },
      })),
    },
    {
      id: "display",
      label: "Titles",
      size: "row",
      sample: "title",
      height: 56,
      options: facesFor("display", own).map((face) => ({
        id: face.id,
        label: face.label,
        note: face.note,
        changes: { "type.display": face.id, "styles.title.face": "display" },
      })),
    },
    {
      id: "numerals",
      label: "Numerals",
      size: "half",
      sample: "numerals",
      height: 40,
      options: [
        {
          id: "old",
          label: "Old style",
          note: "They sit in a sentence like small letters.",
          changes: { "type.figures": "old" },
        },
        {
          id: "lining",
          label: "Lining",
          note: "They stand as tall as capitals.",
          changes: { "type.figures": "lining" },
        },
      ],
    },
    {
      id: "label",
      label: "Labels, captions and tables",
      size: "half",
      sample: "table",
      height: 82,
      options: facesFor("label", own).map((face) => ({
        id: face.id,
        label: face.label,
        note: face.note,
        changes: { "type.label": face.id },
      })),
    },
  ];
}

/* ── Paragraphs ────────────────────────────────────────────────────────── */

function paragraph(): Group[] {
  const way = (
    id: string,
    label: string,
    note: string,
    values: { style: string; align: string },
  ): Option => ({
    id,
    label,
    note,
    changes: {
      "paragraph.style": values.style,
      "paragraph.align": values.align,
    },
  });
  return [
    {
      id: "paragraphs",
      label: "Paragraphs",
      size: "half",
      sample: "pair",
      height: 106,
      options: [
        way("indent", "Indented, even", "How books are set.", {
          style: "indent",
          align: "justify",
        }),
        way("indent-left", "Indented, ragged", "Even word spaces, no rivers.", {
          style: "indent",
          align: "left",
        }),
        way("space", "Spaced, even", "Each paragraph stands alone.", {
          style: "space",
          align: "justify",
        }),
        way("space-left", "Spaced, ragged", "Easiest to scan.", {
          style: "space",
          align: "left",
        }),
      ],
    },
  ];
}

/* ── Page ──────────────────────────────────────────────────────────────── */

/** Margins kept in proportion when the sheet changes. */
export function onSheet(design: Design, sheet: Changes): Changes {
  const { page } = design;
  const next = withChanges(design, sheet).page;
  const trim = TRIMS[next.trim];
  const [width, height] =
    next.trim === "custom"
      ? [next.width, next.height]
      : next.turned
        ? [trim.height, trim.width]
        : [trim.width, trim.height];
  const across = width / page.width;
  const down = height / page.height;
  return {
    ...sheet,
    "page.inside": near(page.inside * across, 0.5),
    "page.outside": near(page.outside * across, 0.5),
    "page.top": near(page.top * down, 0.5),
    "page.bottom": near(page.bottom * down, 0.5),
  };
}

function page(design: Design): Group[] {
  const { width, height, facing } = design.page;
  const margins = (
    id: string,
    label: string,
    note: string,
    inside: number,
    top: number,
    outside: number,
    bottom: number,
  ): Option => ({
    id,
    label,
    note,
    changes: {
      "page.inside": near(inside * width, 0.5),
      "page.top": near(top * height, 0.5),
      "page.outside": near(outside * width, 0.5),
      "page.bottom": near(bottom * height, 0.5),
    },
  });
  return [
    {
      id: "margins",
      label: "Margins",
      size: "third",
      sample: "page",
      height: 0,
      options: [
        margins(
          "slim",
          "Slim",
          "Most words to the page.",
          0.1,
          0.08,
          0.09,
          0.09,
        ),
        margins(
          "even",
          "Even",
          "An inch or so all round.",
          0.14,
          0.11,
          0.14,
          0.12,
        ),
        margins(
          "trade",
          "Trade",
          "A little more at the spine and the foot.",
          0.145,
          0.105,
          0.115,
          0.12,
        ),
        margins(
          "classic",
          "Classical",
          "Ninths of the page: small inside, large at the foot.",
          facing ? 1 / 9 : 1 / 6,
          1 / 9,
          facing ? 2 / 9 : 1 / 6,
          2 / 9,
        ),
        margins("wide", "Wide", "Room for a pencil.", 0.2, 0.13, 0.2, 0.16),
      ],
    },
    {
      id: "sheet",
      label: "Sheet",
      size: "third",
      sample: "page",
      height: 0,
      options: (
        [
          "pocket",
          "b",
          "digest",
          "royal",
          "crown",
          "a5",
          "letter",
          "a4",
        ] as const
      ).map((trim) => ({
        id: trim,
        label: TRIMS[trim].label,
        share: TRIMS[trim].width / TRIMS.letter.width,
        changes: onSheet(design, { "page.trim": trim, "page.turned": false }),
      })),
    },
    {
      id: "columns",
      label: "Columns",
      size: "third",
      sample: "page",
      height: 0,
      options: ([1, 2, 3] as const).map((count) => ({
        id: String(count),
        label: ["One", "Two", "Three"][count - 1],
        changes: { "page.columns": count },
      })),
    },
    {
      id: "facing",
      label: "Pages",
      size: "half",
      sample: null,
      height: 0,
      options: [
        {
          id: "facing",
          label: "Facing",
          note: "Bound: left and right pages mirror each other.",
          changes: { "page.facing": true },
        },
        {
          id: "single",
          label: "Single",
          note: "Loose sheets or a screen: every page is the same.",
          changes: { "page.facing": false },
        },
      ],
    },
    {
      id: "border",
      label: "Border",
      size: "third",
      sample: "page",
      height: 0,
      options: [
        ["none", "None"],
        ["plain", "Plain rule"],
        ["botanical", "Botanical"],
        ["engraved", "Engraved"],
        ["illuminated", "Illuminated"],
      ].map(([id, label]) => ({
        id,
        label,
        changes: { "page.border": id },
      })),
    },
  ];
}

/* ── Openings ──────────────────────────────────────────────────────────── */

const OPENING: Changes = {
  "opening.sink": 4,
  "opening.number": "",
  "opening.ornament": "none",
  "opening.lead": "none",
  "opening.initial": "none",
  "opening.initialLines": 3,
  "opening.initialSize": 0,
  "opening.initialInk": "ink",
  "opening.balance": true,
  ...style("title", {
    face: "display",
    size: 1.8,
    weight: 400,
    italic: false,
    case: "none",
    tracking: 0,
    ink: "ink",
    align: "center",
    leading: 1.15,
    below: 2,
  }),
  ...style("number", {
    face: "text",
    size: 0.85,
    weight: 400,
    italic: false,
    case: "small",
    tracking: 0.1,
    ink: "ink",
    align: "center",
    below: 0.6,
  }),
};
const opens = (
  id: string,
  label: string,
  note: string,
  values: Changes,
): Option => ({ id, label, note, changes: { ...OPENING, ...values } });

const OPENINGS: Option[] = [
  opens("quiet", "Quiet", "A centred title and nothing else.", {
    "opening.number": "{1}",
  }),
  opens("small", "Small capitals", "The first line follows the title down.", {
    "opening.lead": "line",
    "opening.number": "{One}",
    ...style("title", {
      face: "text",
      size: 1.3,
      case: "small",
      tracking: 0.08,
    }),
  }),
  opens("numeral", "Great numeral", "The number speaks first.", {
    "opening.number": "{1}",
    "opening.lead": "words",
    ...style("number", {
      face: "display",
      size: 3.4,
      case: "none",
      tracking: 0,
      ink: "accent",
      below: 0.5,
    }),
    ...style("title", { face: "text", size: 1.25, italic: true }),
  }),
  opens("letter", "Large letter", "Three lines deep, in the second ink.", {
    "opening.initial": "plain",
    "opening.initialInk": "accent",
    "opening.lead": "words",
    ...style("title", { size: 2.1, align: "left" }),
    ...style("number", { align: "left" }),
  }),
  opens("leaf", "Italic and leaf", "An ornament holds title and text apart.", {
    "opening.ornament": "fleuron",
    "opening.number": "{I}",
    ...style("title", { face: "text", size: 1.9, italic: true, below: 1.2 }),
  }),
  opens("painted", "Painted letter", "Twyne's own illuminated capitals.", {
    "opening.initial": "illuminated",
    "opening.initialLines": 4,
    ...style("title", { size: 2, weight: 700 }),
  }),
  opens("headline", "Headline", "Tall and flush left, for a magazine.", {
    "opening.sink": 0,
    ...style("title", {
      size: 3,
      weight: 700,
      align: "left",
      leading: 1.02,
      tracking: -0.015,
      below: 1,
    }),
    ...style("number", { align: "left", ink: "accent" }),
  }),
  opens("plain", "Plain", "The title at text size, a third of the way down.", {
    "opening.sink": 11,
    ...style("title", { face: "text", size: 1, below: 1 }),
  }),
];

const headed = (
  id: string,
  label: string,
  place: string,
  rule = false,
): Option => ({
  id,
  label,
  changes: { "letterhead.place": place, "letterhead.rule": rule },
});
const LETTERHEADS: Option[] = [
  headed("none", "None", "none"),
  headed("left", "At the left", "left"),
  headed("center", "In the middle", "center"),
  headed("split", "Mark left, address right", "split"),
  headed("ruled", "Ruled off", "split", true),
  headed("right", "At the right", "right"),
];

function opening(chapters: number): Group[] {
  const one = chapters < 2;
  const groups: Group[] = [
    {
      id: "openings",
      label: "Openings",
      size: "half",
      sample: "opening",
      width: 250,
      height: 260,
      // A great numeral over a piece of one chapter would have no number.
      options: OPENINGS.filter(({ id }) => !one || id !== "numeral"),
    },
    {
      id: "letter",
      label: "Opening letter",
      size: "half",
      sample: "first",
      height: 92,
      options: [
        { id: "none", label: "None", changes: { "opening.initial": "none" } },
        {
          id: "large",
          label: "Large",
          changes: {
            "opening.initial": "plain",
            "opening.initialLines": 3,
            "opening.initialSize": 0,
          },
        },
        {
          id: "botanical",
          label: "Painted, botanical",
          changes: {
            "opening.initial": "illuminated",
            "opening.initialSet": "botanical",
            "opening.initialLines": 4,
            "opening.initialSize": 0,
          },
        },
        {
          id: "alternate",
          label: "Painted, second set",
          changes: {
            "opening.initial": "illuminated",
            "opening.initialSet": "alternate",
            "opening.initialLines": 4,
            "opening.initialSize": 0,
          },
        },
      ],
    },
    {
      id: "ornament",
      label: "Under the title",
      size: "sort",
      sample: "ornament",
      height: 34,
      options: ORNAMENTS.map((id) => ({
        id,
        label: ORNAMENT_LABELS[id],
        changes: { "opening.ornament": id },
      })),
    },
    {
      id: "letterhead",
      label: "Letterhead",
      size: "half",
      sample: "letterhead",
      width: 330,
      height: 170,
      options: LETTERHEADS,
    },
    {
      id: "start",
      label: "Chapters begin",
      size: "third",
      sample: null,
      height: 0,
      options: [
        {
          id: "run",
          label: "On the same page",
          changes: { "opening.start": "run" },
        },
        {
          id: "page",
          label: "On a new page",
          changes: { "opening.start": "page" },
        },
        {
          id: "recto",
          label: "On a right-hand page",
          changes: { "opening.start": "recto" },
        },
      ],
    },
    {
      id: "front",
      label: "Before the text",
      size: "third",
      sample: null,
      height: 0,
      options: [
        {
          id: "none",
          label: "Nothing",
          changes: { "front.title": false, "front.contents": false },
        },
        {
          id: "title",
          label: "Title page",
          changes: { "front.title": true, "front.contents": false },
        },
        {
          id: "both",
          label: "Title page and contents",
          changes: { "front.title": true, "front.contents": true },
        },
      ],
    },
  ];
  return one ? groups.filter(({ id }) => id !== "start") : groups;
}

/* ── Headings ──────────────────────────────────────────────────────────── */

const heads = (
  id: string,
  label: string,
  note: string,
  [second, third, fourth]: [
    Partial<TypeStyle>,
    Partial<TypeStyle>,
    Partial<TypeStyle>,
  ],
): Option => {
  const base: Partial<TypeStyle> = {
    face: "text",
    weight: 400,
    italic: false,
    case: "none",
    tracking: 0,
    ink: "ink",
    align: "left",
    leading: 1.2,
  };
  return {
    id,
    label,
    note,
    changes: {
      ...style("h2", { ...base, size: 1.15, above: 1, below: 0.3, ...second }),
      ...style("h3", { ...base, size: 1, above: 0.8, below: 0, ...third }),
      ...style("h4", { ...base, size: 1, above: 0.5, below: 0, ...fourth }),
    },
  };
};

const HEADINGS: Option[] = [
  heads("bold", "Bold", "Three weights of the title face.", [
    { face: "display", size: 1.35, weight: 700 },
    { face: "display", size: 1.1, weight: 700 },
    { weight: 700 },
  ]),
  heads("small", "Small capitals", "Centred and quiet, for a book.", [
    { case: "small", tracking: 0.08, align: "center", above: 1.5, below: 0.5 },
    { italic: true, align: "center" },
    { italic: true },
  ]),
  heads("italic", "Italic", "The text face leaning.", [
    { size: 1.3, italic: true },
    { case: "small", tracking: 0.05 },
    { italic: true },
  ]),
  heads("label", "Label", "Small spaced capitals in the second ink.", [
    {
      face: "label",
      size: 0.8,
      weight: 700,
      case: "upper",
      tracking: 0.12,
      ink: "accent",
    },
    { face: "label", size: 0.85, weight: 700 },
    { face: "label", size: 0.85, ink: "secondary" },
  ]),
  heads("large", "Large and light", "Size alone does the work.", [
    { face: "display", size: 1.7, leading: 1.1, above: 1.5 },
    { face: "display", size: 1.25 },
    { italic: true },
  ]),
  heads("ink", "Coloured", "The title face in the second ink.", [
    { face: "display", size: 1.25, weight: 700, ink: "accent" },
    { weight: 700, ink: "accent" },
    { italic: true, ink: "accent" },
  ]),
];

function headings(): Group[] {
  return [
    {
      id: "headings",
      label: "Headings",
      size: "half",
      sample: "heading",
      height: 92,
      options: HEADINGS,
    },
    {
      id: "numbered",
      label: "Numbers",
      size: "third",
      sample: "heading",
      height: 62,
      options: [
        {
          id: "none",
          label: "None",
          changes: { "headings.numbered": "none" },
        },
        {
          id: "sections",
          label: "Sections",
          changes: { "headings.numbered": "sections" },
        },
        {
          id: "all",
          label: "Every heading",
          changes: { "headings.numbered": "all" },
        },
      ],
    },
  ];
}

/* ── Running heads ─────────────────────────────────────────────────────── */

const NOTHING: Slots = ["", "", ""];
const furnished = (
  id: string,
  label: string,
  values: {
    head?: [Slots, Slots];
    foot?: [Slots, Slots];
    rule?: string;
    folios?: boolean;
    style?: Partial<TypeStyle>;
  },
): Option => ({
  id,
  label,
  changes: {
    // Words at the foot are running words too, wherever they stand.
    "furniture.heads": [values.head, values.foot].some((pages) =>
      pages?.flat().some((slot) => slot !== "" && slot !== "{page}"),
    ),
    "furniture.folios": values.folios ?? true,
    "furniture.headLeft": [...(values.head?.[0] ?? NOTHING)],
    "furniture.headRight": [...(values.head?.[1] ?? NOTHING)],
    "furniture.footLeft": [...(values.foot?.[0] ?? NOTHING)],
    "furniture.footRight": [...(values.foot?.[1] ?? NOTHING)],
    "furniture.rule": values.rule ?? "none",
    ...style("furniture", {
      face: "text",
      size: 0.84,
      italic: false,
      case: "none",
      tracking: 0,
      ink: "ink",
      ...values.style,
    }),
  },
});

const FURNITURE: Option[] = [
  furnished("book", "Author and title", {
    head: [
      ["{page}", "{author}", ""],
      ["{page}", "{title}", ""],
    ],
    style: { case: "small", tracking: 0.06 },
  }),
  furnished("chapter", "Title and chapter", {
    head: [
      ["{page}", "", "{title}"],
      ["{page}", "", "{chapter}"],
    ],
    style: { italic: true, size: 0.9 },
  }),
  furnished("foot", "Number at the foot", {
    foot: [
      ["", "{page}", ""],
      ["", "{page}", ""],
    ],
  }),
  furnished("magazine", "Magazine", {
    foot: [
      ["{page}", "", "{house}"],
      ["{page}", "", "{title}"],
    ],
    rule: "foot",
    style: { face: "label", size: 0.74, ink: "secondary" },
  }),
  furnished("report", "Report", {
    head: [
      ["{title}", "", "{house}"],
      ["{house}", "", "{title}"],
    ],
    foot: [
      ["{page}", "", ""],
      ["{page}", "", ""],
    ],
    rule: "head",
    style: { face: "label", size: 0.76, ink: "secondary" },
  }),
  furnished("none", "Nothing at all", { folios: false }),
];

function furniture(): Group[] {
  return [
    {
      id: "furniture",
      label: "Running heads and page numbers",
      size: "row",
      sample: "heads",
      height: 0,
      options: FURNITURE,
    },
    {
      id: "opening",
      label: "On a page that opens a chapter",
      size: "third",
      sample: null,
      height: 0,
      options: [
        {
          id: "none",
          label: "Nothing",
          changes: { "furniture.opening": "none" },
        },
        {
          id: "folio",
          label: "Its number",
          changes: { "furniture.opening": "folio" },
        },
        {
          id: "all",
          label: "Everything",
          changes: { "furniture.opening": "all" },
        },
      ],
    },
  ];
}

/* ── Breaks, quotations and notes ──────────────────────────────────────── */

const quoted = (
  id: string,
  label: string,
  mark: string,
  inset: number,
  values: Partial<TypeStyle>,
): Option => ({
  id,
  label,
  changes: {
    "quote.mark": mark,
    "quote.inset": inset,
    ...style("quote", {
      face: "text",
      size: 1,
      weight: 400,
      italic: false,
      ink: "ink",
      align: "left",
      leading: 1.4,
      above: 0.5,
      below: 0.5,
      ...values,
    }),
  },
});

function breaks(): Group[] {
  return [
    {
      id: "break",
      label: "Scene breaks",
      size: "sort",
      sample: "break",
      height: 34,
      options: ORNAMENTS.map((id) => ({
        id,
        label: id === "none" ? "An empty line" : ORNAMENT_LABELS[id],
        changes: { "breaks.ornament": id },
      })),
    },
    {
      id: "quotes",
      label: "Quotations",
      size: "half",
      sample: "quote",
      height: 92,
      options: [
        quoted("inset", "Set in", "none", 1.6, { size: 0.94 }),
        quoted("rule", "Beside a rule", "rule", 1.2, { ink: "secondary" }),
        quoted("italic", "Italic", "none", 1.6, { italic: true }),
        quoted("pull", "Pulled out", "none", 0, {
          face: "display",
          size: 1.5,
          align: "center",
          ink: "accent",
          leading: 1.22,
          above: 1,
          below: 1,
        }),
      ],
    },
    {
      id: "notes",
      label: "Notes",
      size: "third",
      sample: null,
      height: 0,
      options: [
        {
          id: "foot",
          label: "At the foot of the page",
          changes: { "notes.place": "foot" },
        },
        { id: "end", label: "At the end", changes: { "notes.place": "end" } },
        {
          id: "written",
          label: "Where each was written for",
          changes: { "notes.place": "written" },
        },
      ],
    },
    {
      id: "end",
      label: "At the very end",
      size: "third",
      sample: null,
      height: 0,
      options: [
        { id: "none", label: "Nothing", changes: { "breaks.end": "" } },
        { id: "leaf", label: "A leaf", changes: { "breaks.end": "fleuron" } },
        {
          id: "square",
          label: "A square",
          changes: { "breaks.end": "square" },
        },
        { id: "end", label: "“The End”", changes: { "breaks.end": "The End" } },
        { id: "hash", label: "###", changes: { "breaks.end": "###" } },
      ],
    },
  ];
}

/* ── Figures ───────────────────────────────────────────────────────────── */

const table = (
  id: string,
  label: string,
  note: string,
  rules: string,
  head: string,
): Option => ({
  id,
  label,
  note,
  changes: { "table.rules": rules, "table.head": head },
});
const captioned = (
  id: string,
  label: string,
  values: Partial<TypeStyle>,
): Option => ({
  id,
  label,
  changes: style("caption", {
    face: "label",
    size: 0.9,
    weight: 400,
    italic: false,
    case: "none",
    tracking: 0,
    ink: "ink",
    align: "left",
    leading: 1.3,
    ...values,
  }),
});
const lineWork = (
  id: string,
  label: string,
  line: number,
  corners: number,
): Option => ({
  id,
  label,
  note: `${printersNumber(line)} pt lines`,
  changes: { "figure.line": line, "figure.corners": corners },
});

function figures(design: Design): Group[] {
  const { paper, accent, ink } = design.colour;
  const seeds: [string, string, string][] = [
    ["accent", "From the second ink", accent],
    ["cobalt", "From cobalt", "#2c4a7c"],
    ["green", "From bottle green", "#1f5c46"],
    ["ochre", "From ochre", "#9a6a14"],
  ];
  return [
    {
      id: "tables",
      label: "Tables",
      size: "half",
      sample: "table",
      height: 96,
      options: [
        table(
          "book",
          "Three rules",
          "How books and journals do it.",
          "lines",
          "plain",
        ),
        table("bands", "Bands", "For long rows of numbers.", "bands", "plain"),
        table("grid", "Every cell", "For forms and schedules.", "grid", "tint"),
        table(
          "bare",
          "No rules",
          "Space alone keeps the columns apart.",
          "plain",
          "plain",
        ),
      ],
    },
    {
      id: "captions",
      label: "Captions",
      size: "half",
      sample: "caption",
      height: 62,
      options: [
        captioned("plain", "Small and upright", {}),
        captioned("quiet", "In the quiet ink", { ink: "secondary" }),
        captioned("italic", "Italic, centred", {
          face: "text",
          italic: true,
          align: "center",
        }),
        captioned("strong", "Bold", { weight: 700 }),
      ],
    },
    {
      id: "lines",
      label: "Diagrams",
      size: "half",
      sample: "diagram",
      height: 74,
      options: [
        lineWork("fine", "Fine", 0.5, 0),
        lineWork("plain", "Plain", 1, 0),
        lineWork("round", "Rounded", 0.75, 6),
        lineWork("heavy", "Heavy", 1.75, 0),
      ],
    },
    {
      id: "palette",
      label: "Colours in charts",
      size: "half",
      sample: "chart",
      height: 112,
      options: [
        ...seeds
          .filter(([id, , seed]) => id === "accent" || seed !== accent)
          .map(([id, label, seed]) => ({
            id,
            label,
            note: "Told apart by colour-blind readers too.",
            changes: {
              "colour.figures":
                id === "accent" ? [] : figurePalette(seed, paper),
            } as Changes,
          })),
        {
          id: "greys",
          label: "Text ink only",
          note: "For a page printed in black.",
          changes: { "colour.figures": figurePalette(ink, paper) },
        },
      ],
    },
    {
      id: "code",
      label: "Code",
      size: "half",
      sample: "code",
      height: 76,
      options: [
        { id: "dark", label: "Dark panel", changes: { "code.ground": "dark" } },
        { id: "tint", label: "Tint", changes: { "code.ground": "tint" } },
        { id: "none", label: "Bare paper", changes: { "code.ground": "none" } },
      ],
    },
    {
      id: "mono",
      label: "Typeface for code",
      size: "half",
      sample: "code",
      height: 76,
      options: facesFor("mono").map((face) => ({
        id: face.id,
        label: face.label,
        note: face.note,
        changes: { "type.mono": face.id },
      })),
    },
    {
      id: "numbers",
      label: "Figure numbers",
      size: "third",
      sample: null,
      height: 0,
      options: [
        {
          id: "no",
          label: "Captions only",
          changes: { "figure.numbered": false },
        },
        {
          id: "yes",
          label: "Figure 1, Table 1",
          changes: { "figure.numbered": true },
        },
      ],
    },
  ];
}

/* ── Colour ────────────────────────────────────────────────────────────── */

/** Second inks, named the way a printer would order them. */
const INKS: [string, string, string][] = [
  ["vermilion", "Vermilion", "#c1272d"],
  ["oxblood", "Oxblood", "#7a1f2b"],
  ["sienna", "Burnt sienna", "#9c4a1a"],
  ["ochre", "Ochre", "#80590c"],
  ["bottle", "Bottle green", "#1f5c46"],
  ["prussian", "Prussian blue", "#17406d"],
  ["aubergine", "Aubergine", "#5b2a5e"],
  ["slate", "Slate", "#44546a"],
];
const PAPERS: [string, string, string][] = [
  ["white", "White", "#ffffff"],
  ["natural", "Natural", "#fdfbf5"],
  ["twyne", "Twyne's cream", "#fbf6e7"],
  ["salmon", "Salmon", "#fdf0e6"],
  ["grey", "Cool grey", "#f3f4f5"],
];

function colour(design: Design): Group[] {
  const { paper, ink } = design.colour;
  const inked = (id: string, label: string, accent: string): Option => ({
    id,
    label,
    changes: {
      "colour.accent": legible(accent, paper),
      "colour.link": legible(accent, paper),
      "colour.secondary":
        accent === ink ? ink : legible(mix(ink, accent, 0.22), paper),
    },
  });
  return [
    {
      id: "inks",
      label: "Second ink",
      size: "half",
      sample: "inks",
      height: 96,
      options: [
        ...INKS.map(([id, label, hex]) => inked(id, label, hex)),
        inked("one", "None: text ink only", ink),
      ],
    },
    {
      id: "paper",
      label: "Paper",
      size: "third",
      sample: "inks",
      height: 80,
      options: PAPERS.map(([id, label, hex]) => ({
        id,
        label,
        note: hex === "#ffffff" ? undefined : "Printed as a tint.",
        changes: {
          "colour.paper": hex,
          "colour.printPaper": hex !== "#ffffff",
          "colour.tint": mix(hex, isDark(ink) ? ink : "#1f1b16", 0.07),
          "colour.rule": mix(hex, isDark(ink) ? ink : "#1f1b16", 0.24),
        },
      })),
    },
    {
      id: "links",
      label: "Links",
      size: "half",
      sample: "inks",
      height: 80,
      options: [
        {
          id: "yes",
          label: "Underlined",
          changes: { "links.underline": true },
        },
        {
          id: "no",
          label: "Colour only",
          changes: { "links.underline": false },
        },
      ],
    },
  ];
}

/* ── Cover ─────────────────────────────────────────────────────────────── */

/** Ground, ink and accent, each set legible in every system. */
const COVER_INKS: [string, string, string, string, string][] = [
  ["cream", "Cream and oxblood", "#f4ecd8", "#1f1b16", "#8c2f2b"],
  ["white", "White and red", "#ffffff", "#121212", "#cc2a1f"],
  ["harbour", "Harbour blue and coral", "#1f3a4d", "#f3ead6", "#e2632f"],
  ["bottle", "Bottle green and straw", "#1d4a3c", "#f4ecd0", "#dfae4c"],
  ["night", "Black and brass", "#171512", "#f1ead9", "#cfa652"],
  ["ochre", "Ochre and black", "#dc9f33", "#1b1612", "#7a2417"],
  ["orange", "Orange and cream", "#e2622b", "#1d120c", "#fbf0dc"],
  ["blush", "Blush and plum", "#ebcdc1", "#33142b", "#8a2b54"],
  ["slate", "Pale slate and rust", "#d5dfe3", "#14273a", "#a83a1f"],
];

const inks = (ground: string, ink: string, accent: string): Changes => ({
  "cover.ground": ground,
  "cover.ink": ink,
  "cover.accent": accent,
});

/** How the writer's picture stands; offered when there is one. */
export const COVER_PICTURE: Group = {
  id: "cover-picture",
  label: "Your picture",
  size: "third",
  sample: "cover",
  height: 0,
  options: [
    { id: "full", label: "Whole cover", changes: { "cover.picture": "full" } },
    { id: "plate", label: "On a plate", changes: { "cover.picture": "plate" } },
    { id: "none", label: "Not used", changes: { "cover.picture": "none" } },
  ],
};

function cover(design: Design, own: readonly Face[]): Group[] {
  const slips = { size: "third", sample: "cover", height: 0 } as const;
  const { paper, ink, accent } = design.colour;
  const faces = (["display", "text", "label"] as const).filter(
    (role, at, all) =>
      all.findIndex((other) => design.type[other] === design.type[role]) === at,
  );
  return [
    {
      ...slips,
      id: "cover-system",
      label: "Cover",
      options: [
        {
          id: "stack",
          label: "Stack",
          note: "The title in lines that each fill the width.",
          changes: { "cover.system": "stack" },
        },
        {
          id: "classic",
          label: "Classic",
          note: "Everything on one axis inside a double frame.",
          changes: { "cover.system": "classic" },
        },
        {
          id: "band",
          label: "Band",
          note: "Patterned paper with a band round the whole book.",
          changes: { "cover.system": "band" },
        },
        {
          id: "corner",
          label: "Corner",
          note: "The first letter, larger than the cover.",
          changes: { "cover.system": "corner" },
        },
        {
          id: "column",
          label: "Column",
          note: "The title runs up a column that the spine shares.",
          changes: { "cover.system": "column" },
        },
      ],
    },
    {
      ...slips,
      id: "cover-inks",
      label: "Colours",
      options: [
        ...COVER_INKS.map(([id, label, ...three]) => ({
          id,
          label,
          changes: inks(...three),
        })),
        {
          id: "inside",
          label: "As inside",
          note: "The paper and inks of the pages.",
          changes: inks(paper, ink, accent),
        },
      ],
    },
    {
      ...slips,
      id: "cover-face",
      label: "Title's typeface",
      options: faces.map((role) => ({
        id: role,
        label: findFace(design.type[role], own).label,
        changes: { "cover.face": role },
      })),
    },
    {
      ...slips,
      id: "cover-case",
      label: "Title's letters",
      options: [
        {
          id: "none",
          label: "As written",
          changes: { "cover.titleCase": "none" },
        },
        {
          id: "small",
          label: "Small capitals",
          changes: { "cover.titleCase": "small" },
        },
        {
          id: "upper",
          label: "Capitals",
          changes: { "cover.titleCase": "upper" },
        },
      ],
    },
    {
      ...slips,
      id: "cover-scale",
      label: "Title's size",
      options: [
        {
          id: "full",
          label: "As large as fits",
          changes: { "cover.scale": 1 },
        },
        { id: "less", label: "Smaller", changes: { "cover.scale": 0.8 } },
        { id: "quiet", label: "Quiet", changes: { "cover.scale": 0.6 } },
      ],
    },
  ];
}

/** Is anything but the figures printed in the second ink? */
export function usesAccent({
  styles,
  opening,
  breaks,
  quote,
  letterhead,
}: Design): boolean {
  return (
    Object.values(styles).some((style) => style.ink === "accent") ||
    (opening.initial === "plain" && opening.initialInk === "accent") ||
    opening.ornament !== "none" ||
    (breaks.ornament !== "none" && breaks.ink === "accent") ||
    quote.mark === "rule" ||
    (letterhead.place !== "none" && letterhead.rule)
  );
}

/** `chapters`: how many the piece has; two when it is not one piece. */
export function groupsFor(
  part: PartId,
  design: Design,
  own: readonly Face[] = [],
  chapters = 2,
): Group[] {
  switch (part) {
    case "type":
      return type(design, own);
    case "paragraph":
      return paragraph();
    case "page":
      return page(design);
    case "opening":
      return opening(chapters);
    case "headings":
      return headings();
    case "furniture":
      return furniture();
    case "breaks":
      return breaks();
    case "figures":
      return figures(design);
    case "colour":
      return colour(design);
    case "cover":
      return cover(design, own);
  }
}

/** True when `design` already has everything this choice would set. */
export function isSet(design: Design, changes: Changes): boolean {
  return Object.entries(changes).every(([path, value]) => {
    const now = readValue(design, path);
    return typeof now === "number" && typeof value === "number"
      ? Math.abs(now - value) < 0.01
      : sameValue(now, value);
  });
}

/** Every value the choices in a group touch. */
export const pathsIn = (group: Group): string[] => [
  ...new Set(group.options.flatMap((option) => Object.keys(option.changes))),
];

/**
 * What a group offers for `design`: first the setting it would have without
 * this level's own changes, then the choices, then whatever the writer has
 * made by hand if none of them match.
 */
export function offered(
  group: Group,
  design: Design,
  inherited: Design,
  inheritedName: string,
): Option[] {
  const paths = pathsIn(group);
  const valuesOf = (from: Design): Changes =>
    Object.fromEntries(paths.map((path) => [path, readValue(from, path)]));
  const known = group.options.some((option) =>
    isSet(inherited, option.changes),
  );
  const out: Option[] = known
    ? [...group.options]
    : [
        {
          id: "inherited",
          label: inheritedName,
          note: "As it comes.",
          changes: valuesOf(inherited),
        },
        ...group.options,
      ];
  if (!out.some((option) => isSet(design, option.changes)))
    out.unshift({
      id: "own",
      label: "Yours",
      note: "Set by hand.",
      changes: valuesOf(design),
    });
  return out;
}
