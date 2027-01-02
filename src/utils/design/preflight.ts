/**
 * What a careful typesetter looks for before a piece goes to print, on the
 * pages as they were really made. Every finding says where it is, and offers
 * a way to put it right when the design can.
 */
import { contrastRatio } from "../palette";
import type { PressMark } from "../typst/press";
import { figurePalette, legible, paletteFaults } from "./colour";
import { findFace, type Face } from "./faces";
import type { PartId } from "./fields";
import { charactersPerLine, measureVerdict } from "./measure";
import type { Changes, Design, TypeStyle } from "./model";
import { readIsbn } from "./cover";
import type { Strangers } from "./coverage";
import type { CoverWords } from "./livery";
import type { ProofLine, ProofPage } from "./proof";
import type { PieceFacts } from "./setting";

/** Somewhere on a page, in points. */
export interface Place {
  /** Counted from 0. */
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Finding {
  id: string;
  /** A fault shows in print; a remark is worth a look. */
  weight: "fault" | "remark";
  text: string;
  places: Place[];
  fix?: { label: string; changes: Changes };
  /** Where it is decided, when there is no single fix. */
  part?: PartId;
}

export interface Inspection {
  /** Faults first. */
  findings: Finding[];
  /** What was looked at and found good. */
  good: string[];
}

export interface PixelSize {
  width: number;
  height: number;
}

export interface Proof {
  design: Design;
  own?: readonly Face[];
  facts: PieceFacts;
  pages: readonly ProofPage[];
  marks: readonly PressMark[];
  /** Pixels of a picture by its path; null for a drawing without pixels. */
  pixels: (source: string) => PixelSize | null;
  strangers: Strangers;
}

/* ── The text block ────────────────────────────────────────────────────── */

/** Where the text stands on one page. */
function block({ page }: Design, index: number, width: number, height: number) {
  const verso = page.facing && index % 2 === 1;
  const left = verso ? page.outside : page.inside;
  const right = width - (verso ? page.inside : page.outside);
  const measure =
    (right - left - (page.columns - 1) * page.gutter) / page.columns;
  return {
    left,
    right,
    measure,
    top: page.top,
    bottom: height - page.bottom,
    /** The column a point stands in, counted from 0. */
    column: (x: number) =>
      Math.max(
        0,
        Math.min(
          page.columns - 1,
          Math.floor((x - left + page.gutter / 2) / (measure + page.gutter)),
        ),
      ),
    /** The right edge of a column. */
    edge: (column: number) => left + column * (measure + page.gutter) + measure,
  };
}

const placeOf = (page: number, line: ProofLine): Place => ({
  page,
  x: line.x,
  y: line.y - 0.8 * line.size,
  width: line.width,
  height: 1.05 * line.size,
});

const HYPHEN = /[-\u00ad\u2010]$/;
const near = (a: number, b: number, by: number) => Math.abs(a - b) <= by;
const count = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

const MOST_NAMED = 6;
export interface NamedPages {
  /** What stands before the first number. */
  word: string;
  /** Pages counted from 0, each with the first place on it. */
  shown: Place[];
  more: number;
}
/** The pages of a finding, each once. */
export function pagesNamed(places: readonly Place[]): NamedPages {
  const first = new Map<number, Place>();
  for (const place of places)
    if (!first.has(place.page)) first.set(place.page, place);
  const all = [...first.values()];
  return {
    word: all.length === 1 ? "page" : "pages",
    shown: all.slice(0, MOST_NAMED),
    more: Math.max(0, all.length - MOST_NAMED),
  };
}

/** Where a finding's text names its pages. */
export const PAGES = "{pages}";
/** A finding as one plain sentence. */
export function sentence({ text, places }: Finding): string {
  const { word, shown, more } = pagesNamed(places);
  const names = shown.map(({ page }) => String(page + 1));
  if (more) names.push(`${more} more`);
  return text.replace(
    PAGES,
    `${word} ${names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0]}`,
  );
}

/* ── The checks ────────────────────────────────────────────────────────── */

type Check = (proof: Proof, seen: Seen) => Finding[];

/** Pages with what every check needs to know about them. */
interface Seen {
  pages: {
    index: number;
    area: ReturnType<typeof block>;
    /** Lines inside the text block, and not inside a picture. */
    body: ProofLine[];
    marks: PressMark[];
    /** The page opens a chapter or carries the title. */
    opens: boolean;
  }[];
}

function look({ design, pages, marks }: Proof): Seen {
  return {
    pages: pages.map(({ width, height, lines }, index) => {
      const area = block(design, index, width, height);
      const here = marks.filter((mark) => mark.page === index + 1);
      const pictures = here.filter((mark) => mark.kind === "picture");
      const free = lines.filter(
        ({ x, y }) =>
          !pictures.some(
            (picture) =>
              x > picture.x - 2 &&
              x < picture.x + Number(picture.width) + 2 &&
              y > picture.y - 2 &&
              y < picture.y + Number(picture.height) + 2,
          ),
      );
      return {
        index,
        area,
        body: free.filter(({ y }) => y >= area.top - 2 && y <= area.bottom + 4),
        marks: here,
        opens: here.some((mark) => mark.kind === "title"),
      };
    }),
  };
}

const measure: Check = ({ design, own }, { pages }) => {
  const { type, page } = design;
  const full = pages.flatMap(({ area, body }) =>
    body
      .filter(
        (line) =>
          near(line.size, type.size, 0.3) &&
          line.x + line.width >
            area.edge(area.column(line.x)) - 0.06 * area.measure,
      )
      .map((line) => line.text.length),
  );
  const middle = full.sort((a, b) => a - b)[Math.floor(full.length / 2)];
  const characters = full.length >= 5 ? middle : charactersPerLine(design, own);
  const verdict = measureVerdict(characters, page.columns);
  if (verdict === "good") return [];
  const now = page.width - page.inside - page.outside;
  const wanted = page.columns > 1 ? 45 : 66;
  // Half of what is too much goes to either side.
  const by =
    ((now - (page.columns - 1) * page.gutter) * (1 - wanted / characters)) / 2;
  const inside = Math.round(page.inside + by);
  const outside = Math.round(page.outside + by);
  const fits =
    Math.min(inside, outside) >= 36 && now - 2 * by > 0.45 * page.width;
  const fix: Finding["fix"] =
    verdict === "short" && page.columns > 1
      ? {
          label: "One column fewer",
          changes: { "page.columns": page.columns - 1 },
        }
      : fits
        ? {
            label: `Move the margins, for ${wanted} characters`,
            changes: { "page.inside": inside, "page.outside": outside },
          }
        : undefined;
  return [
    {
      id: "measure",
      weight: "fault",
      text:
        verdict === "long"
          ? `Lines are long: about ${characters} characters. The eye may lose its place on the way back.`
          : `Lines are short: about ${characters} characters. The eye turns back too often.`,
      places: [],
      part: "page",
      fix,
    },
  ];
};

/** Paragraphs from the marks at their two ends; notes may lie inside one. */
function paragraphs(marks: readonly PressMark[]) {
  const open: PressMark[] = [];
  const found: { from: PressMark; to: PressMark }[] = [];
  for (const mark of marks)
    if (mark.kind === "paragraph") open.push(mark);
    else if (mark.kind === "end" && open.length)
      found.push({ from: open.pop()!, to: mark });
  return found;
}

const widows: Check = ({ design, marks }, { pages }) => {
  const widow: Place[] = [];
  const orphan: Place[] = [];
  for (const { from, to } of paragraphs(marks)) {
    const first = pages[from.page - 1];
    const last = pages[to.page - 1];
    if (!first || !last) continue;
    const start = first.area.column(from.x);
    const end = last.area.column(to.x);
    if (from.page === to.page && start === end) continue;
    const text = (page: typeof first, column: number) =>
      page.body.filter(
        (line) =>
          page.area.column(line.x) === column &&
          line.size > 0.92 * design.type.size,
      );
    const top = text(last, end)[0];
    const foot = text(first, start).at(-1);
    if (top && near(top.y, to.y, 2)) widow.push(placeOf(to.page - 1, top));
    if (foot && near(foot.y, from.y, 2))
      orphan.push(placeOf(from.page - 1, foot));
  }
  const guard = design.paragraph.guard
    ? {}
    : {
        fix: {
          label: "Keep two lines together",
          changes: { "paragraph.guard": true },
        },
      };
  return [
    ...(widow.length
      ? [
          {
            id: "widow",
            weight: "fault" as const,
            text: `The last line of a paragraph stands alone at the head of {pages}.`,
            places: widow,
            part: "paragraph" as const,
            ...guard,
          },
        ]
      : []),
    ...(orphan.length
      ? [
          {
            id: "orphan",
            weight: "fault" as const,
            text: `The first line of a paragraph is left behind at the foot of {pages}.`,
            places: orphan,
            part: "paragraph" as const,
            ...guard,
          },
        ]
      : []),
  ];
};

const headings: Check = ({ marks }, { pages }) => {
  const stranded = marks.flatMap((mark, at) => {
    if (mark.kind !== "heading" && mark.kind !== "title") return [];
    const next = marks
      .slice(at + 1)
      .find(({ kind }) => ["paragraph", "verse", "code"].includes(kind));
    const page = pages[mark.page - 1];
    if (!next || !page) return [];
    const same =
      next.page === mark.page &&
      page.area.column(next.x) === page.area.column(mark.x);
    const line = page.body.find((item) => near(item.y, mark.y, item.size));
    return same || !line ? [] : [placeOf(mark.page - 1, line)];
  });
  return stranded.length
    ? [
        {
          id: "heading",
          weight: "fault",
          text: `A heading stands at the foot of {pages}, away from its text.`,
          places: stranded,
          part: "headings",
        },
      ]
    : [];
};

const overfull: Check = ({ design }, { pages }) => {
  let most = 0;
  let share = 1;
  let inCode = true;
  const places = pages.flatMap(({ index, area, body, marks }) =>
    body.flatMap((line) => {
      const column = area.column(line.x);
      const end = line.x + line.width;
      // Points and commas may hang in the margin.
      const allowed = Math.max(3, 0.6 * line.size);
      const crossed =
        column < design.page.columns - 1 &&
        body.some(
          (other) =>
            area.column(other.x) > column &&
            other.x < end - 1 &&
            Math.abs(other.y - line.y) < 0.6 * line.size,
        );
      const over = crossed ? end - area.edge(column) : end - area.right;
      if (over <= allowed) return [];
      most = Math.max(most, over);
      const limit = crossed ? area.edge(column) : area.right;
      share = Math.min(share, (limit - line.x) / line.width);
      const above = marks.filter(
        (mark) => mark.y <= line.y + 2 && area.column(mark.x) === column,
      );
      if (above.at(-1)?.kind !== "code") inCode = false;
      return [
        {
          ...placeOf(index, line),
          x: limit,
          width: over,
        },
      ];
    }),
  );
  if (!places.length) return [];
  const size = Math.floor(design.styles.code.size * share * 50) / 50;
  return [
    {
      id: "overfull",
      weight: "fault",
      text: `${places.length === 1 ? "A line runs" : `${places.length} lines run`} out of the text, by up to ${Math.ceil(most)} points, on {pages}.`,
      places,
      part: inCode ? "figures" : "type",
      ...(inCode && size * design.type.size >= 6
        ? {
            fix: {
              label: "Set the code smaller",
              changes: { "styles.code.size": size },
            },
          }
        : {}),
    },
  ];
};

const hyphens: Check = ({ design }, { pages }) => {
  const ladders = pages.flatMap(({ index, area, body }) => {
    const found: Place[] = [];
    let run: ProofLine[] = [];
    const close = () => {
      if (run.length >= 3) {
        const [first] = run;
        const last = run.at(-1)!;
        found.push({
          page: index,
          x:
            Math.min(...run.map((line) => line.x + line.width)) -
            2 * first.size,
          y: first.y - 0.8 * first.size,
          width: 2.6 * first.size,
          height: last.y - first.y + first.size,
        });
      }
      run = [];
    };
    for (const line of body) {
      const before = run.at(-1);
      if (
        before &&
        (area.column(line.x) !== area.column(before.x) ||
          line.y - before.y > 1.3 * design.type.leading)
      )
        close();
      if (HYPHEN.test(line.text) && line.size > 0.92 * design.type.size)
        run.push(line);
      else close();
    }
    close();
    return found;
  });
  return ladders.length
    ? [
        {
          id: "hyphens",
          weight: "remark",
          text: `Three or more lines in a row end in a hyphen on {pages}.`,
          places: ladders,
          part: "paragraph",
          ...(design.paragraph.hyphenate
            ? {
                fix: {
                  label: "Do not divide words",
                  changes: { "paragraph.hyphenate": false },
                },
              }
            : {}),
        },
      ]
    : [];
};

const blanks: Check = ({ design }, { pages }) => {
  const whole = ({ index, area }: Seen["pages"][number]): Place => ({
    page: index,
    x: area.left,
    y: area.top,
    width: area.right - area.left,
    height: area.bottom - area.top,
  });
  const bare = pages.filter(
    ({ body, marks }) =>
      !body.length && !marks.some((mark) => mark.kind === "picture"),
  );
  const meant = bare.filter(
    ({ index }) => design.opening.start === "recto" && pages[index + 1]?.opens,
  );
  const rest = bare.filter((page) => !meant.includes(page));
  const thin = pages.flatMap(({ index, body, marks, opens, area }) => {
    const ends = index === pages.length - 1 || pages[index + 1].opens;
    const few =
      ends &&
      index > 0 &&
      !opens &&
      body.length > 0 &&
      body.length <= 3 &&
      !marks.some((mark) => ["picture", "table", "code"].includes(mark.kind));
    return few
      ? [
          {
            ...placeOf(index, body[0]),
            x: area.left,
            width: area.right - area.left,
            height: body.at(-1)!.y - body[0].y + 1.2 * body[0].size,
          },
        ]
      : [];
  });
  const out: Finding[] = [];
  if (rest.length)
    out.push({
      id: "blank",
      weight: "fault",
      text: `There is nothing on {pages}.`,
      places: rest.map(whole),
    });
  if (meant.length)
    out.push({
      id: "recto",
      weight: "remark",
      text: `Nothing is printed on {pages}, so that a chapter opens on a right-hand page.`,
      places: meant.map(whole),
      part: "opening",
      fix: {
        label: "Open chapters on the next page",
        changes: { "opening.start": "page" },
      },
    });
  if (thin.length)
    out.push({
      id: "thin",
      weight: "remark",
      text: `Only a line or two are left over for {pages}.`,
      places: thin,
      part: "type",
    });
  return out;
};

/** What a word in braces asks for, and what the piece says to it. */
const ASKED: Record<string, string> = {
  author: "the author, and nobody is named",
  surname: "the author, and nobody is named",
  series: "the series, and the piece has none",
  house: "the House, and it has no name",
  title: "the title, and the piece has none",
  TITLE: "the title, and the piece has none",
  chapter: "the chapter, and the text has none yet",
  section: "the section, and the text has none yet",
  date: "the date, and there is none",
};

const furniture: Check = ({ design, facts, marks }, { pages }) => {
  const bare = marks.filter((mark) => mark.kind === "bare");
  if (!bare.length) return [];
  const slots = [...new Set(bare.map((mark) => String(mark.slot)))];
  const name = /\{(\w+)\}/.exec(slots[0])?.[1] ?? "";
  const { furniture: set } = design;
  const changes = Object.fromEntries(
    (["headLeft", "headRight", "footLeft", "footRight"] as const)
      .filter((side) => set[side].some((slot) => slots.includes(slot)))
      .map((side) => {
        // The title once, however many words are missing beside it.
        let given = set[side].includes("{title}");
        return [
          `furniture.${side}`,
          set[side].map((slot) => {
            if (!slots.includes(slot)) return slot;
            const word = given ? "" : "{title}";
            given = true;
            return word;
          }),
        ];
      }),
  );
  return [
    {
      id: "heads",
      weight: "fault",
      text: `A running head asks for ${ASKED[name] ?? "words the piece does not have"}: it is empty on {pages}.`,
      places: bare.map((mark) => {
        const { area } = pages[mark.page - 1];
        return {
          page: mark.page - 1,
          x: area.left,
          y: mark.y < area.top ? mark.y - 12 : mark.y - 2,
          width: area.right - area.left,
          height: 14,
        };
      }),
      part: name === "author" || name === "series" ? "opening" : "furniture",
      ...(facts.title && !slots.some((slot) => /\{title\}/i.test(slot))
        ? { fix: { label: "Print the title there", changes } }
        : {}),
    },
  ];
};

const gaps: Check = ({ marks }) => {
  const seen = marks.filter(({ kind }) => kind === "gap");
  if (!seen.length) return [];
  const why = [...new Set(seen.map((mark) => String(mark.why)))].join(" ");
  return [
    {
      id: "pictures-gone",
      weight: "fault",
      text: `${seen.length === 1 ? "A picture is" : `${seen.length} pictures are`} missing on {pages}. ${why}`,
      places: seen.map((mark) => ({
        page: mark.page - 1,
        x: mark.x,
        y: mark.y,
        width: Number(mark.width),
        height: Number(mark.height),
      })),
    },
  ];
};

/** Printers ask for 300 pixels to the inch; under these it shows. */
const COARSE = 150;
const SOFT = 220;

const coarse: Check = ({ marks, pixels }) => {
  const seen = marks.flatMap((mark) => {
    if (mark.kind !== "picture") return [];
    const size = pixels(String(mark.source));
    if (!size) return [];
    const [width, height] = [Number(mark.width), Number(mark.height)];
    const density = Math.min(
      size.width / (width / 72),
      size.height / (height / 72),
    );
    return density < SOFT
      ? [
          {
            density,
            wanted: Math.ceil((width / 72) * 300),
            place: { page: mark.page - 1, x: mark.x, y: mark.y, width, height },
          },
        ]
      : [];
  });
  if (!seen.length) return [];
  const [worst] = [...seen].sort((a, b) => a.density - b.density);
  const places = seen.map(({ place }) => place);
  return [
    {
      id: "pictures",
      weight: worst.density < COARSE ? "fault" : "remark",
      text:
        seen.length === 1
          ? `The picture on {pages} prints at ${Math.round(worst.density)} pixels to the inch and will look ${worst.density < COARSE ? "coarse" : "a little soft"}. At this size it needs ${worst.wanted} pixels across.`
          : `${seen.length} pictures print below ${SOFT} pixels to the inch, on {pages}. The coarsest has ${Math.round(worst.density)}.`,
      places,
    },
  ];
};

const pictures: Check = (...proof) => [...gaps(...proof), ...coarse(...proof)];

const INK_NAMES = {
  ink: "Text",
  secondary: "Text in the second ink",
  accent: "Text in the accent colour",
  link: "Links",
} as const;

const contrast: Check = ({ design }) => {
  const { colour, styles, breaks, quote } = design;
  const used = new Set<string>(["ink", "link"]);
  for (const style of Object.values(styles) as TypeStyle[]) used.add(style.ink);
  if (breaks.ornament !== "none") used.add(breaks.ink);
  if (quote.mark === "rule") used.add("accent");
  const faint = (Object.keys(INK_NAMES) as (keyof typeof INK_NAMES)[]).filter(
    (name) => used.has(name) && contrastRatio(colour[name], colour.paper) < 4.5,
  );
  const found: Finding[] = faint.map((name) => ({
    id: `contrast-${name}`,
    weight: "fault",
    text: `${INK_NAMES[name]} is too faint on this paper: ${contrastRatio(colour[name], colour.paper).toFixed(1)} to 1, and reading needs 4.5.`,
    places: [],
    part: "colour",
    fix: {
      label: "Make it darker",
      changes: { [`colour.${name}`]: legible(colour[name], colour.paper) },
    },
  }));
  const faults = colour.figures.length
    ? paletteFaults(colour.figures, colour.paper)
    : [];
  if (faults.length)
    found.push({
      id: "palette",
      weight: "remark",
      text: faults.some(({ kind }) => kind === "colour-blind")
        ? "Some colours in charts look the same to colour-blind readers."
        : "Some colours in charts are faint or hard to tell apart.",
      places: [],
      part: "figures",
      fix: {
        label: "Make a set that can be told apart",
        changes: {
          "colour.figures": figurePalette(
            colour.accent,
            colour.paper,
            colour.figures.length,
          ),
        },
      },
    });
  return found;
};

const glyphs: Check = ({ strangers, design, own }, { pages }) => {
  const { missing, borrowed } = strangers;
  const { label } = findFace(design.type.text, own);
  const where = (signs: readonly string[]) =>
    pages.flatMap(({ index, body }) =>
      body
        .filter(({ text }) => signs.some((sign) => text.includes(sign)))
        .map((line) => placeOf(index, line)),
    );
  const named = (signs: readonly string[]) =>
    `${signs.slice(0, 12).join(" ")}${signs.length > 12 ? ` and ${signs.length - 12} more` : ""}`;
  return [
    ...(missing.length
      ? [
          {
            id: "missing",
            weight: "fault" as const,
            text: `No typeface here has a drawing for ${named(missing)}. An empty box is printed instead.`,
            // A box has no text to find on the page.
            places: [],
            part: "type" as const,
          },
        ]
      : []),
    ...(borrowed.length
      ? [
          {
            id: "borrowed",
            weight: "remark" as const,
            text: `${label} does not have ${named(borrowed)}. Another typeface lends ${borrowed.length === 1 ? "it" : "them"}.`,
            places: where(borrowed),
            part: "type" as const,
          },
        ]
      : []),
  ];
};

const small: Check = ({ design }) => {
  const { type, styles } = design;
  const out: Finding[] = [];
  if (type.size < 8)
    out.push({
      id: "small",
      weight: "fault",
      text: `The text is ${type.size} points: too small to read for long.`,
      places: [],
      part: "type",
      fix: {
        label: "Set it in 9 points",
        changes: {
          "type.size": 9,
          "type.leading": Number(((9 * type.leading) / type.size).toFixed(2)),
        },
      },
    });
  else if (styles.note.size * type.size < 6.5)
    out.push({
      id: "small-notes",
      weight: "remark",
      text: `Notes are ${(styles.note.size * type.size).toFixed(1)} points, which is hard on many eyes.`,
      places: [],
      part: "type",
      fix: {
        label: "Set them in 7 points",
        changes: { "styles.note.size": Number((7 / type.size).toFixed(3)) },
      },
    });
  if (type.leading < 1.12 * type.size)
    out.push({
      id: "leading",
      weight: "remark",
      text: "The lines stand very close together.",
      places: [],
      part: "type",
      fix: {
        label: "Open them up",
        changes: { "type.leading": Number((1.28 * type.size).toFixed(2)) },
      },
    });
  return out;
};

/** Inches a glued book swallows at the fold, by its number of pages. */
const FOLD: [number, number][] = [
  [150, 0.375],
  [300, 0.5],
  [500, 0.625],
  [700, 0.75],
  [Infinity, 0.875],
];

const fold: Check = ({ design }, { pages }) => {
  const { page } = design;
  if (!page.facing || pages.length < 24) return [];
  const needed = FOLD.find(([most]) => pages.length <= most)![1] * 72;
  return page.inside >= needed
    ? []
    : [
        {
          id: "fold",
          weight: "fault",
          text: `A book of ${count(pages.length, "page")} needs ${(needed / 72).toFixed(3).replace(/0+$/, "")} inches of margin at the fold. This one has ${(page.inside / 72).toFixed(2)}.`,
          places: [],
          part: "page",
          fix: {
            label: "Widen the inner margin",
            changes: { "page.inside": needed },
          },
        },
      ];
};

const CHECKS: [string, Check][] = [
  ["length of line", measure],
  ["widows and orphans", widows],
  ["headings and their text", headings],
  ["line ends", overfull],
  ["divided words", hyphens],
  ["blank pages", blanks],
  ["running heads", furniture],
  ["characters", glyphs],
  ["pictures", pictures],
  ["contrast", contrast],
  ["size of type", small],
  ["margin at the fold", fold],
];

export function inspect(proof: Proof): Inspection {
  const seen = look(proof);
  const findings: Finding[] = [];
  const good: string[] = [];
  for (const [name, check] of CHECKS) {
    const found = check(proof, seen);
    findings.push(...found);
    if (!found.length) good.push(name);
  }
  return { findings: byWeight(findings), good };
}

export const byWeight = (findings: readonly Finding[]): Finding[] => [
  ...findings.filter(({ weight }) => weight === "fault"),
  ...findings.filter(({ weight }) => weight === "remark"),
];

/* ── Pictures ──────────────────────────────────────────────────────────── */

/** The size of a picture in pixels, from its first bytes. Null for a drawing. */
export function pixelSize(bytes: Uint8Array): PixelSize | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const has = (at: number, letters: string) =>
    [...letters].every((letter, by) => bytes[at + by] === letter.charCodeAt(0));
  if (bytes.length < 30) return null;
  if (bytes[0] === 0x89 && has(1, "PNG"))
    return { width: view.getUint32(16), height: view.getUint32(20) };
  if (has(0, "GIF8"))
    return { width: view.getUint16(6, true), height: view.getUint16(8, true) };
  if (has(0, "RIFF") && has(8, "WEBP")) {
    if (has(12, "VP8X"))
      return {
        width: 1 + (view.getUint32(24, true) & 0xffffff),
        height: 1 + (view.getUint32(27, true) & 0xffffff),
      };
    if (has(12, "VP8L")) {
      const bits = view.getUint32(21, true);
      return {
        width: 1 + (bits & 0x3fff),
        height: 1 + ((bits >> 14) & 0x3fff),
      };
    }
    return {
      width: view.getUint16(26, true) & 0x3fff,
      height: view.getUint16(28, true) & 0x3fff,
    };
  }
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  for (let at = 2; at + 9 < bytes.length; ) {
    if (bytes[at] !== 0xff) return null;
    const kind = bytes[at + 1];
    // A frame header, but not the tables that share its row of codes.
    if (kind >= 0xc0 && kind <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(kind))
      return { width: view.getUint16(at + 7), height: view.getUint16(at + 5) };
    at += 2 + view.getUint16(at + 2);
  }
  return null;
}

/* ── The cover ─────────────────────────────────────────────────────────── */

export interface CoverState {
  words: CoverWords;
  /** Pixels to the inch of the picture; null when none is printed. */
  density: number | null;
  /** The picture is kept on another device. */
  elsewhere: boolean;
  /** Points the blurb shrank to, when that is too small. */
  crowded: number | null;
}

export function inspectCover(
  { cover }: Design,
  { words, density, elsewhere, crowded }: CoverState,
): Finding[] {
  const say = (
    id: string,
    weight: Finding["weight"],
    text: string,
    fix?: Finding["fix"],
  ): Finding => ({
    id: `cover-${id}`,
    weight,
    text,
    places: [],
    part: "cover",
    fix,
  });
  const isbn = readIsbn(words.isbn ?? "");
  const reads = contrastRatio(cover.ink, cover.ground);
  return [
    ...(isbn && "fault" in isbn
      ? [say("isbn", "fault", `The cover has no barcode. ${isbn.fault}`)]
      : []),
    ...(elsewhere
      ? [
          say(
            "picture",
            "fault",
            "The cover's picture is on the device where it was added, so the cover is printed without it.",
          ),
        ]
      : []),
    ...(density !== null && density < SOFT
      ? [
          say(
            "pixels",
            density < COARSE ? "fault" : "remark",
            `The cover's picture prints at ${Math.round(density)} pixels to the inch and will look ${density < COARSE ? "coarse" : "a little soft"}.`,
          ),
        ]
      : []),
    ...(crowded
      ? [
          say(
            "blurb",
            "remark",
            `The words on the back cover are set at ${crowded} points to fit. A shorter text reads better.`,
          ),
        ]
      : []),
    ...(reads < 4.5
      ? [
          say(
            "ink",
            "fault",
            `The words on the cover are too faint on their ground: ${reads.toFixed(1)} to 1.`,
            {
              label: "Make them stronger",
              changes: { "cover.ink": legible(cover.ink, cover.ground) },
            },
          ),
        ]
      : []),
  ];
}
