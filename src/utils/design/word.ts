/**
 * A piece as a Word document. The design becomes Word's own styles, so the
 * people who work on it there can: real headings, notes, lists and tables, and
 * running heads that keep themselves up to date. A piece nobody has designed
 * gets the same structure in Word's plain dress.
 *
 * What Word cannot hold without cutting the text apart, such as a letter three
 * lines high, is left out.
 */
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import {
  AlignmentType,
  BorderStyle,
  Document,
  EndnoteReferenceRun,
  ExternalHyperlink,
  Footer,
  FootnoteReferenceRun,
  Header,
  HeadingLevel,
  ImageRun,
  LevelFormat,
  LevelSuffix,
  LineNumberRestartFormat,
  LineRuleType,
  Packer,
  PageNumber,
  PageOrientation,
  Paragraph,
  SectionType,
  ShadingType,
  SimpleField,
  Tab,
  TabStopType,
  Table,
  TableCell,
  TableOfContents,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
  type FileChild,
  type IParagraphOptions,
  type IParagraphStylePropertiesOptions,
  type IRunOptions,
  type IRunStylePropertiesOptions,
  type ISectionOptions,
  type ParagraphChild,
} from "docx";
import { loadAssets, redrawPicture } from "../typst/assets";
import { codeInks } from "./colour";
import { chapterNumber, ornamentWords } from "./css";
import { drawingWords, findDrawings, pictureOf } from "./drawings";
import { findFace, opensInWord, type Face, type FaceKind } from "./faces";
import { readFacts } from "./facts";
import { readFontFile } from "./font-file";
import {
  settled,
  STANDARD,
  type Design,
  type ElementId,
  type TypeStyle,
} from "./model";
import { dressPiece, usedFaces } from "./page";
import { drawFigures } from "./page-files";
import { pieceFacts, printDesign, type DesignSource } from "./payload";
import { pixelSize } from "./preflight";

const twips = (points: number) => Math.round(points * 20);
const pixels = (points: number) => Math.round((points * 96) / 72);
const hex = (colour: string) => colour.replace("#", "").toUpperCase();

/** What Word calls each element. Names Word knows are its own styles. */
export const WORD_STYLES = {
  number: "Chapter Number",
  subtitle: "Subtitle",
  byline: "Byline",
  kicker: "Kicker",
  standfirst: "Standfirst",
  epigraph: "Epigraph",
  abstract: "Abstract",
  quote: "Quote",
  caption: "caption",
  table: "Table Text",
  code: "Code",
  cue: "Character Cue",
  direction: "Stage Direction",
  furniture: "header",
  break: "Scene Break",
  ornament: "Ornament",
  contact: "Contact",
  letterhead: "Letterhead",
  first: "First Paragraph",
  body: "Body Text",
  end: "End Mark",
  front: "Title Page",
  contents: "TOC Heading",
} as const;
type StyleKey = keyof typeof WORD_STYLES;
const styleId = (key: StyleKey) =>
  WORD_STYLES[key].replace(/(?:^| )(\w)/g, (_, letter) => letter.toUpperCase());

/** Marks a file whose title page, numbers and names the design put there. */
const DRESSED = "TwyneDesign";

const ROLE_STYLES: Record<string, StyleKey> = {
  kicker: "kicker",
  subtitle: "subtitle",
  standfirst: "standfirst",
  epigraph: "epigraph",
  abstract: "abstract",
  "character-cue": "cue",
  "stage-direction": "direction",
};

const HEADINGS = [
  HeadingLevel.HEADING_1,
  HeadingLevel.HEADING_2,
  HeadingLevel.HEADING_3,
  HeadingLevel.HEADING_4,
  HeadingLevel.HEADING_5,
  HeadingLevel.HEADING_6,
];
const ALIGN = {
  left: AlignmentType.LEFT,
  side: AlignmentType.LEFT,
  center: AlignmentType.CENTER,
  right: AlignmentType.RIGHT,
  justify: AlignmentType.JUSTIFIED,
};

/* ── Styles ────────────────────────────────────────────────────────────── */

/** Word sets a line of exact height with four fifths of it above the baseline. */
const ASCENT = 0.8;

function dress(design: Design, own: readonly Face[]) {
  const { type, paragraph, styles, colour, quote } = design;
  const letters = (style: TypeStyle): IRunStylePropertiesOptions => ({
    font: findFace(type[style.face], own).family,
    size: Math.round(style.size * type.size * 2),
    bold: style.weight >= 600,
    italics: style.italic,
    allCaps: style.case === "upper",
    smallCaps: style.case === "small",
    color: hex(colour[style.ink]),
    characterSpacing: twips(style.tracking * style.size * type.size),
  });
  const block = (style: TypeStyle): IParagraphStylePropertiesOptions => {
    const line = style.leading * style.size * type.size;
    const room = (share: number, lines: number) =>
      twips(Math.max(0, type.leading * (share + lines) - share * line));
    return {
      alignment: ALIGN[style.align],
      spacing: {
        before: room(ASCENT, style.above),
        after: room(1 - ASCENT, style.below),
        line: twips(line),
        lineRule: LineRuleType.EXACT,
      },
    };
  };
  const both = (
    id: ElementId,
    more: IParagraphStylePropertiesOptions = {},
  ) => ({
    run: letters(styles[id]),
    paragraph: { ...block(styles[id]), ...more },
  });
  const heading = (id: ElementId, level: number) =>
    both(id, { keepNext: true, keepLines: true, outlineLevel: level });
  const { ground, ink } = codeInks(colour, design.code.ground);
  const inset = twips(quote.inset * type.size);
  const spaced =
    paragraph.style === "space" ? paragraph.space * type.leading : 0;
  const plain = { ...styles.byline, above: 0, below: 0 };
  const keyed: Record<
    StyleKey,
    {
      run?: IRunStylePropertiesOptions;
      paragraph?: IParagraphStylePropertiesOptions;
    }
  > = {
    number: both("number", { keepNext: true }),
    subtitle: both("subtitle", { keepNext: true }),
    byline: both("byline"),
    kicker: both("kicker", { keepNext: true }),
    standfirst: both("standfirst"),
    epigraph: both("epigraph"),
    abstract: both("abstract"),
    quote: both("quote", {
      indent: { left: inset, right: inset },
      ...(quote.mark === "rule"
        ? {
            border: {
              left: {
                style: BorderStyle.SINGLE,
                size: 18,
                color: hex(colour.accent),
                space: 10,
              },
            },
          }
        : {}),
    }),
    caption: both("caption"),
    table: {
      run: letters(styles.table),
      paragraph: {
        alignment: AlignmentType.LEFT,
        spacing: {
          before: 40,
          after: 40,
          line: twips(styles.table.leading * styles.table.size * type.size),
          lineRule: LineRuleType.EXACT,
        },
      },
    },
    code: {
      run: { ...letters(styles.code), color: hex(ink), noProof: true },
      paragraph: {
        ...block(styles.code),
        keepLines: true,
        ...(design.code.ground === "none"
          ? {}
          : {
              shading: {
                type: ShadingType.CLEAR,
                color: "auto",
                fill: hex(ground),
              },
            }),
      },
    },
    cue: both("cue", { keepNext: true }),
    direction: both("direction"),
    furniture: {
      run: letters(styles.furniture),
      paragraph: { alignment: AlignmentType.LEFT },
    },
    break: {
      run: { color: hex(colour[design.breaks.ink]) },
      paragraph: {
        alignment: AlignmentType.CENTER,
        keepNext: true,
        spacing: { before: twips(type.leading), after: twips(type.leading) },
      },
    },
    ornament: {
      run: { color: hex(colour.accent) },
      paragraph: {
        alignment: ALIGN[styles.title.align],
        keepNext: true,
        spacing: { after: twips(type.leading) },
      },
    },
    contact: {
      run: letters(plain),
      paragraph: {
        spacing: { line: twips(type.size * 1.3), lineRule: LineRuleType.EXACT },
      },
    },
    front: both("byline", { alignment: ALIGN[styles.title.align] }),
    contents: both("h3", { keepNext: true }),
    letterhead: { run: { color: hex(colour.secondary) } },
    first: { paragraph: { spacing: { after: twips(spaced) } } },
    body: {
      paragraph: {
        spacing: { after: twips(spaced) },
        ...(paragraph.style === "indent"
          ? { indent: { firstLine: twips(paragraph.indent * type.size) } }
          : {}),
      },
    },
    end: {
      run: { color: hex(colour[design.breaks.ink]) },
      paragraph: {
        alignment: AlignmentType.CENTER,
        spacing: { before: twips(type.leading) },
      },
    },
  };
  return {
    keyed,
    document: {
      run: {
        ...letters({
          ...styles.quote,
          face: "text",
          size: 1,
          weight: 400,
          italic: false,
          case: "none",
          tracking: 0,
          ink: "ink",
        }),
        language: { value: paragraph.language || "en" },
      },
    },
    text: {
      alignment: ALIGN[paragraph.align],
      spacing: {
        before: 0,
        after: 0,
        line: twips(type.leading),
        lineRule: LineRuleType.EXACT,
      },
    } satisfies IParagraphStylePropertiesOptions,
    headings: {
      heading1: heading("title", 0),
      heading2: heading("h2", 1),
      heading3: heading("h3", 2),
      heading4: heading("h4", 3),
      heading5: heading("h5", 4),
      heading6: heading("h6", 5),
    },
    note: both("note"),
    link: {
      run: {
        color: hex(colour.link),
        ...(design.links.underline ? { underline: {} } : {}),
      },
    },
  };
}

/** A document nobody has designed: Word's own styles, with room to read. */
function plainDress(): ReturnType<typeof dress> {
  const spacing = { after: 160 };
  const italic = { run: { italics: true }, paragraph: { spacing } };
  const middle = {
    paragraph: {
      alignment: AlignmentType.CENTER,
      spacing: { before: 160, after: 160 },
    },
  };
  const heading = (level: number) => ({
    paragraph: {
      keepNext: true,
      outlineLevel: level,
      spacing: { before: 240, after: 120 },
    },
  });
  return {
    keyed: {
      number: middle,
      subtitle: italic,
      byline: { paragraph: { spacing } },
      kicker: {
        run: { allCaps: true },
        paragraph: { keepNext: true, spacing },
      },
      standfirst: italic,
      epigraph: { ...italic, paragraph: { spacing, indent: { left: 720 } } },
      abstract: { paragraph: { spacing, indent: { left: 720, right: 720 } } },
      quote: { paragraph: { spacing, indent: { left: 720, right: 720 } } },
      caption: { run: { italics: true }, paragraph: { spacing } },
      table: {},
      code: {
        run: { font: "Courier New", size: 20, noProof: true },
        paragraph: { spacing },
      },
      cue: { run: { allCaps: true }, paragraph: { keepNext: true } },
      direction: italic,
      furniture: {},
      break: middle,
      ornament: middle,
      contact: {},
      letterhead: {},
      front: {},
      contents: {},
      first: { paragraph: { spacing } },
      body: { paragraph: { spacing } },
      end: middle,
    },
    document: { run: { size: 24, language: { value: "en" } } } as never,
    text: {} as never,
    headings: {
      heading1: heading(0),
      heading2: heading(1),
      heading3: heading(2),
      heading4: heading(3),
      heading5: heading(4),
      heading6: heading(5),
    } as never,
    note: { run: { size: 20 }, paragraph: {} } as never,
    link: { run: { color: "0563C1", underline: {} } },
  };
}

/* ── The document ──────────────────────────────────────────────────────── */

export interface WordOptions {
  /** Sources and editors' remarks, as HTML that follows the text. */
  apparatus?: string;
  /** Reads a bundled font file. Without it no typeface travels along. */
  readFont?: (file: string) => Promise<Uint8Array>;
}

type Marks = Pick<
  IRunOptions,
  | "bold"
  | "italics"
  | "strike"
  | "underline"
  | "superScript"
  | "subScript"
  | "smallCaps"
  | "font"
  | "color"
  | "shading"
  | "noProof"
>;

interface Picture {
  type: "png" | "jpg" | "gif";
  data: Uint8Array;
  width: number;
  height: number;
}

/** One run of pages that share their heads, columns and numbers. */
interface Sheet {
  blocks: FileChild[];
  type: (typeof SectionType)[keyof typeof SectionType];
  columns: number;
  /** Part of the text, with its heads and page numbers. */
  text: boolean;
  opens: boolean;
}

export async function buildWord(
  payload: DesignSource,
  { apparatus = "", readFont }: WordOptions = {},
): Promise<Blob> {
  const print = printDesign(payload);
  const { asked = false, own = [] } = print;
  const design = settled(print.design);
  const look = asked ? dress(design, own) : plainDress();
  const { page, type, opening, furniture, notes, figure } = design;
  const root = new DOMParser().parseFromString(payload.html, "text/html").body;
  const facts = pieceFacts(
    payload,
    print,
    readFacts(Array.from(root.children)),
  );
  if (asked) dressPiece(root, design, facts, { logo: print.logo });
  // The title page then holds the piece's own title, not one the design added.
  const told = Array.from(root.querySelectorAll(".twyne-told"));
  told.forEach((element) => element.remove());
  const titles: Element[] = Array.from(root.querySelectorAll("h1"));
  const later = root.ownerDocument.createElement("div");
  later.innerHTML = apparatus;
  await drawFigures(root, asked ? design : undefined, own);

  /* Points of text on a line and on a page. */
  const measure = asked
    ? (page.width -
        page.inside -
        page.outside -
        (page.columns - 1) * page.gutter) /
      page.columns
    : 451;
  const tallest = asked ? page.height - page.top - page.bottom : 698;

  /* ── Pictures ────────────────────────────────────────────────────────── */

  const photos = new Map<Element, Picture>();
  const images = [
    ...root.querySelectorAll("img"),
    ...later.querySelectorAll("img"),
  ];
  for (const asset of await loadAssets(
    {
      assets: images.map((image, at) => ({
        path: String(at),
        url: image.getAttribute("src") ?? "",
      })),
    },
    AbortSignal.timeout(60_000),
  )) {
    const known =
      asset.bytes[0] === 0x89
        ? "png"
        : asset.bytes[0] === 0xff
          ? "jpg"
          : asset.bytes[0] === 0x47
            ? "gif"
            : null;
    // Word reads these three. The browser draws the others again.
    const data = known ? asset.bytes : await redrawPicture(asset.bytes);
    const size = data && pixelSize(data);
    if (!data || !size)
      throw new Error(
        "An image could not be prepared for Word. Replace it, then try again.",
      );
    photos.set(images[Number(asset.path)], {
      type: known ?? "png",
      data,
      ...size,
    });
  }

  /** A picture of the given width, no taller than its page. */
  const photo = (image: Element, share = 1, ratio = 0, width = measure) => {
    const found = photos.get(image);
    if (!found) return [];
    const natural = found.width / found.height;
    const shape = ratio || natural;
    const wide = Math.min(width * share, tallest * 0.88 * shape);
    const cut = (whole: number, shown: number) =>
      ((1 - shown / whole) / 2) * 100;
    const alt = image.getAttribute("alt") ?? "";
    return [
      new ImageRun({
        type: found.type,
        data: found.data,
        transformation: { width: pixels(wide), height: pixels(wide / shape) },
        altText: { name: alt || "Picture", title: "", description: alt },
        ...(natural > shape * 1.005
          ? { crop: { left: cut(natural, shape), right: cut(natural, shape) } }
          : natural < shape * 0.995
            ? {
                crop: {
                  top: cut(1 / natural, 1 / shape),
                  bottom: cut(1 / natural, 1 / shape),
                },
              }
            : {}),
      }),
    ];
  };

  /** Diagrams and equations are drawings; Word gets them as sharp pictures. */
  const drawings = new Map<Element, ImageRun>();
  for (const drawing of findDrawings(root, design)) {
    const { holder, latex } = drawing;
    const wide = drawing.width * type.size;
    const high = drawing.height * type.size;
    const scale = Math.min(1, measure / wide, (tallest * 0.88) / high);
    const [width, height] = [wide * scale, high * scale];
    try {
      const sharp = Math.min(8, 4000 / Math.max(width, height));
      const png = await pictureOf(
        "image/png",
        drawing,
        { width: Math.ceil(width * sharp), height: Math.ceil(height * sharp) },
        {
          design: asked ? design : STANDARD,
          own,
          ink: asked ? design.colour.ink : "#000000",
        },
      );
      drawings.set(
        holder,
        new ImageRun({
          type: "png",
          data: new Uint8Array(await png.arrayBuffer()),
          transformation: { width: pixels(width), height: pixels(height) },
          altText: {
            name: latex === null ? "Diagram" : "Equation",
            title: "",
            description: drawingWords(drawing),
          },
        }),
      );
    } catch {
      // Without a drawing the source stands in its place.
    }
  }

  /* ── Words ───────────────────────────────────────────────────────────── */

  const footnotes: Record<string, { children: Paragraph[] }> = {};
  const endnotes: Record<string, { children: Paragraph[] }> = {};
  const note = (element: Element): ParagraphChild => {
    const written = element.getAttribute("data-type") === "endnote";
    const atEnd =
      notes.place === "end" || (notes.place === "written" && written);
    const kept = atEnd ? endnotes : footnotes;
    const id = Object.keys(kept).length + 1;
    kept[id] = {
      children: [
        new Paragraph({
          style: atEnd ? "EndnoteText" : "FootnoteText",
          children: [
            new TextRun(element.getAttribute("data-endnote-text") ?? ""),
          ],
        }),
      ],
    };
    return atEnd ? new EndnoteReferenceRun(id) : new FootnoteReferenceRun(id);
  };

  const mono = asked ? findFace(type.mono, own).family : "Courier New";
  const MARKS: Record<string, Marks> = {
    STRONG: { bold: true },
    B: { bold: true },
    EM: { italics: true },
    I: { italics: true },
    U: { underline: {} },
    S: { strike: true },
    DEL: { strike: true },
    SUP: { superScript: true },
    SUB: { subScript: true },
    CODE: { font: mono, noProof: true },
  };
  /** Some paragraphs hold a picture, and a line of exact height would cut it. */
  let pictured = false;
  const runs = (node: Node, marks: Marks = {}): ParagraphChild[] => {
    if (node.nodeType === 3) {
      const text = (node.textContent ?? "").replace(/\s*\n\s*/g, " ");
      return text ? [new TextRun({ text, ...marks })] : [];
    }
    if (node.nodeType !== 1) return [];
    const element = node as HTMLElement;
    const { tagName } = element;
    if (tagName === "BR") return [new TextRun({ break: 1 })];
    if (element.hasAttribute("data-endnote-text")) return [note(element)];
    if (tagName === "IMG") {
      pictured = true;
      return photo(element);
    }
    if (element.hasAttribute("data-latex")) {
      const drawn = drawings.get(element);
      if (!drawn)
        return [
          new TextRun({
            text: element.getAttribute("data-latex")!,
            italics: true,
          }),
        ];
      pictured = true;
      return [drawn];
    }
    const styled = element.style;
    const tint = styled?.backgroundColor || element.getAttribute("data-color");
    const next: Marks = {
      ...marks,
      ...MARKS[tagName],
      ...(element.classList.contains("twyne-lead") ? { smallCaps: true } : {}),
      ...(tagName !== "MARK" && styled?.color
        ? inked(styled.color, "color")
        : {}),
      ...(tagName === "MARK" ? inked(tint || "#ffe58a", "shading") : {}),
    };
    const children = Array.from(element.childNodes).flatMap((child) =>
      runs(child, next),
    );
    const link = tagName === "A" ? (element.getAttribute("href") ?? "") : "";
    return /^(?:https?|mailto):/.test(link)
      ? [
          new ExternalHyperlink({
            link,
            children: Array.from(element.childNodes).flatMap((child) =>
              runs(child, { ...next, ...look.link.run } as Marks),
            ),
          }),
        ]
      : children;
  };
  const inside = (element: Element) =>
    Array.from(element.childNodes).flatMap((child) => runs(child));

  /* ── Blocks ──────────────────────────────────────────────────────────── */

  const para = (
    children: readonly ParagraphChild[],
    options: Omit<IParagraphOptions, "children" | "text">,
  ) => {
    const { spacing } = options;
    const loose = pictured && asked;
    pictured = false;
    return new Paragraph({
      ...options,
      ...(loose
        ? {
            spacing: {
              ...spacing,
              line: twips(type.leading),
              lineRule: LineRuleType.AT_LEAST,
            },
          }
        : {}),
      children,
    });
  };
  const styled = (
    key: StyleKey,
    children: readonly ParagraphChild[],
    more = {},
  ) => para(children, { style: styleId(key), ...more });

  let lists = 0;
  const starts = new Set<number>();
  const list = (element: Element, level = 0): FileChild[] => {
    const ordered = element.tagName === "OL";
    const start = Number(element.getAttribute("start")) || 1;
    if (ordered && start !== 1) starts.add(start);
    const instance = ++lists;
    return Array.from(element.children).flatMap((item) => {
      if (item.tagName !== "LI") return [];
      const task = item.getAttribute("data-type") === "taskItem";
      const numbered = {
        reference: !ordered
          ? "bullets"
          : start === 1
            ? "numbers"
            : `numbers-${start}`,
        level: Math.min(level, 8),
        instance: ordered ? instance : 0,
      };
      const holder = task ? (item.querySelector(":scope > div") ?? item) : item;
      const parts = Array.from(holder.childNodes);
      const blocks = parts.filter(
        (part): part is Element =>
          part.nodeType === 1 &&
          /^(P|UL|OL|PRE|BLOCKQUOTE|DIV|TABLE|FIGURE)$/.test(part.nodeName),
      );
      const sign = task
        ? [
            new TextRun(
              item.getAttribute("data-checked") === "true" ? "☑ " : "☐ ",
            ),
          ]
        : [];
      if (!blocks.length)
        return [
          para([...sign, ...inside(holder)], {
            style: "ListParagraph",
            ...(task ? {} : { numbering: numbered }),
          }),
        ];
      const opener = blocks.find((part) => part.tagName === "P");
      return blocks.flatMap((part): FileChild[] => {
        if (part.tagName === "UL" || part.tagName === "OL")
          return list(part, level + 1);
        if (part.tagName !== "P") return block(part);
        const lead = part === opener;
        return [
          para([...(lead ? sign : []), ...inside(part)], {
            style: "ListParagraph",
            ...(lead && !task
              ? { numbering: numbered }
              : { indent: { left: 360 * (level + 1) } }),
          }),
        ];
      });
    });
  };

  const counted = { Table: 0, Figure: 0 };
  const caption = (
    kind: "Table" | "Figure",
    words: Element | null,
    more = {},
  ) => {
    if (!words?.textContent?.trim()) return [];
    const label =
      asked && figure.numbered
        ? [
            new TextRun({ text: `${kind} `, bold: true }),
            new SimpleField(`SEQ ${kind} \\* ARABIC`, String(++counted[kind])),
            new TextRun("\u2002"),
          ]
        : [];
    return [styled("caption", [...label, ...inside(words)], more)];
  };

  const table = (element: Element, within = measure): FileChild[] => {
    const rows = Array.from(element.querySelectorAll("tr"));
    const looks: Record<string, Design["table"]["rules"]> = {
      grid: "grid",
      minimal: "lines",
      "banded-rows": "bands",
      plain: "plain",
    };
    const rules =
      looks[element.getAttribute("data-table-style") ?? ""] ??
      (asked ? design.table.rules : "grid");
    const line = (size: number, colour: string) => ({
      style: BorderStyle.SINGLE,
      size,
      color: asked ? hex(colour) : "auto",
    });
    const none = { style: BorderStyle.NONE, size: 0, color: "auto" };
    const thin = line(4, design.colour.rule);
    const edge =
      rules === "grid"
        ? thin
        : rules === "plain"
          ? none
          : line(rules === "lines" ? 12 : 6, design.colour.ink);
    const inner = rules === "grid" ? thin : none;
    /* The longest words of a column tell how wide it wants to be. */
    const wanted: number[] = [];
    for (const row of rows) {
      let at = 0;
      for (const cell of Array.from(row.children)) {
        const span = Number(cell.getAttribute("colspan")) || 1;
        const letters =
          Math.min(42, (cell.textContent ?? "").trim().length) / span;
        for (let step = 0; step < span; step++, at++)
          wanted[at] = Math.max(wanted[at] ?? 3, letters);
      }
    }
    const letter = 0.52 * (asked ? design.styles.table.size * type.size : 11);
    const natural = wanted.map((letters) => letters * letter + 14);
    const total = natural.reduce((sum, width) => sum + width, 0);
    const full = total > within || (asked && design.table.full);
    const widths = natural.map((width) =>
      twips(full ? (width / total) * within : width),
    );
    const words = element.querySelector("caption");
    const above = asked && design.table.caption === "above";
    const drawn = new Table({
      width: {
        size: widths.reduce((sum, width) => sum + width, 0),
        type: WidthType.DXA,
      },
      columnWidths: widths,
      borders: {
        top: edge,
        bottom: edge,
        left: inner,
        right: inner,
        insideHorizontal: inner,
        insideVertical: inner,
      },
      margins: { left: 90, right: 90, marginUnitType: WidthType.DXA },
      rows: rows.map((row, nth) => {
        const cells = Array.from(row.children);
        const head =
          cells.length > 0 && cells.every((cell) => cell.tagName === "TH");
        return new TableRow({
          tableHeader: nth === 0 && head,
          cantSplit: true,
          children: cells.map((cell) => {
            const titled = cell.tagName === "TH";
            const ground =
              cell.getAttribute("data-cell-background") ||
              (!asked
                ? ""
                : titled && design.table.head === "tint"
                  ? design.colour.tint
                  : rules === "bands" && nth % 2
                    ? design.colour.tint
                    : "");
            const side =
              cell.getAttribute("data-cell-horizontal-alignment") ||
              (cell as HTMLElement).style?.textAlign ||
              (cell.hasAttribute("data-figures") ? "right" : "left");
            const alignment =
              ALIGN[side as keyof typeof ALIGN] ?? AlignmentType.LEFT;
            const parts = Array.from(cell.children).filter((part) =>
              /^(P|UL|OL|DIV|FIGURE|PRE)$/.test(part.tagName),
            );
            const lines = (parts.length ? parts : [cell]).flatMap(
              (part): FileChild[] => {
                if (part.tagName === "UL" || part.tagName === "OL")
                  return list(part);
                const bold: Marks = titled ? { bold: true } : {};
                return [
                  styled(
                    "table",
                    Array.from(part.childNodes).flatMap((child) =>
                      runs(child, bold),
                    ),
                    { alignment, keepNext: nth === 0 && head },
                  ),
                ];
              },
            );
            const fill = ground && inked(ground, "shading").shading;
            return new TableCell({
              columnSpan: Number(cell.getAttribute("colspan")) || 1,
              rowSpan: Number(cell.getAttribute("rowspan")) || 1,
              verticalAlign:
                cell.getAttribute("data-cell-vertical-alignment") === "middle"
                  ? VerticalAlign.CENTER
                  : VerticalAlign.TOP,
              ...(fill ? { shading: fill } : {}),
              ...(rules === "lines" && nth === 0 && head
                ? { borders: { bottom: line(6, design.colour.ink) } }
                : {}),
              children: lines as Paragraph[],
            });
          }),
        });
      }),
    });
    return [
      ...(above ? caption("Table", words, { keepNext: true }) : []),
      drawn,
      ...(above || !words
        ? [
            new Paragraph({
              spacing: {
                before: 0,
                after: 0,
                line: twips(type.leading * 0.6),
                lineRule: LineRuleType.EXACT,
              },
            }),
          ]
        : caption("Table", words)),
    ];
  };

  const counting = asked && design.headings.numbered !== "none";
  const flow = { text: false, turn: false };
  const block = (element: Element): FileChild[] => {
    const { tagName } = element;
    const role = element.getAttribute("data-role") ?? "";
    const kind = element.getAttribute("data-type") ?? "";
    const followed = flow.text;
    flow.text = false;
    const fresh = flow.turn ? { pageBreakBefore: true } : {};
    flow.turn = false;

    if (tagName === "P") {
      const side = (element as HTMLElement).style
        ?.textAlign as keyof typeof ALIGN;
      const children = inside(element);
      if (!children.length) return [];
      flow.text = true;
      return [
        styled(
          followed && !(side in ALIGN && side !== "justify") ? "body" : "first",
          children,
          {
            ...(side in ALIGN ? { alignment: ALIGN[side] } : {}),
            ...(element.getAttribute("data-keep-with-next") === "true"
              ? { keepNext: true }
              : {}),
            ...fresh,
          },
        ),
      ];
    }
    if (/^H[1-6]$/.test(tagName)) {
      const level = Number(tagName[1]) - 1;
      return [
        para(inside(element), {
          heading: HEADINGS[level],
          ...(counting
            ? {
                numbering: {
                  reference: "headings",
                  level,
                  instance: 0,
                  custom: true,
                },
              }
            : {}),
          ...fresh,
        }),
      ];
    }
    if (tagName === "UL" || tagName === "OL") return list(element);
    if (tagName === "TABLE") return table(element);
    if (tagName === "PRE") {
      const lines = (element.textContent ?? "").replace(/\n$/, "").split("\n");
      return [
        styled(
          "code",
          lines.map(
            (text, at) => new TextRun({ text, ...(at ? { break: 1 } : {}) }),
          ),
          fresh,
        ),
      ];
    }
    if (tagName === "BLOCKQUOTE") {
      const parts = Array.from(element.children);
      return (parts.length ? parts : [element]).flatMap((part) =>
        part === element || part.tagName === "P"
          ? [styled("quote", inside(part))]
          : block(part),
      );
    }
    if (tagName === "HR")
      return [
        new Paragraph({
          border: {
            bottom: {
              style: BorderStyle.SINGLE,
              size: 4,
              color: "auto",
              space: 1,
            },
          },
        }),
      ];
    if (kind === "page-break" || element.hasAttribute("data-page-break")) {
      flow.turn = true;
      return [];
    }
    if (role === "scene-break") {
      const style = element.getAttribute("data-style") ?? "ornament";
      const sign = ornamentWords(design.breaks.ornament) || "* * *";
      return [
        styled("break", style === "ornament" ? [new TextRun(sign)] : [], {
          ...(style === "rule"
            ? {
                border: {
                  bottom: {
                    style: BorderStyle.SINGLE,
                    size: 4,
                    color: "auto",
                    space: 1,
                  },
                },
              }
            : {}),
        }),
      ];
    }
    if (role in ROLE_STYLES) {
      const signed = element.getAttribute("data-attribution");
      return [
        styled(
          ROLE_STYLES[role],
          [
            ...inside(element),
            ...(signed
              ? [new TextRun({ text: signed, italics: false, break: 1 })]
              : []),
          ],
          fresh,
        ),
      ];
    }
    if (kind === "mermaid-diagram" || element.hasAttribute("data-latex")) {
      const drawn = drawings.get(element);
      if (drawn) pictured = true;
      const source =
        element.getAttribute("data-latex") ??
        element.getAttribute("data-mermaid-source") ??
        "";
      if (!drawn && !source) return [];
      return drawn
        ? [
            para([drawn], {
              alignment: AlignmentType.CENTER,
              spacing: { before: 120, after: 120 },
            }),
          ]
        : [
            styled(
              "code",
              source
                .split("\n")
                .map(
                  (text, at) =>
                    new TextRun({ text, ...(at ? { break: 1 } : {}) }),
                ),
            ),
          ];
    }
    if (tagName === "FIGURE" || kind === "image") {
      const image = element.querySelector("img");
      const words = element.querySelector("figcaption");
      if (image) {
        const width =
          Number(
            element.getAttribute("data-image-width") ??
              image.getAttribute("data-image-width"),
          ) || 100;
        const ratio =
          Number(element.getAttribute("data-image-aspect-ratio")) || 0;
        const side = element.getAttribute(
          "data-image-align",
        ) as keyof typeof ALIGN;
        pictured = true;
        return [
          para(photo(image, Math.min(100, width) / 100, ratio), {
            alignment: ALIGN[side] ?? AlignmentType.CENTER,
            keepNext: Boolean(words?.textContent?.trim()),
            spacing: { before: 120, after: 60 },
          }),
          ...caption("Figure", words),
        ];
      }
    }
    if (element.classList.contains("twyne-byline"))
      return [styled("byline", inside(element))];
    if (element.classList.contains("twyne-end"))
      return [styled("end", inside(element))];
    const parts = Array.from(element.children);
    const blocks = parts.some((part) =>
      /^(P|H[1-6]|UL|OL|PRE|BLOCKQUOTE|TABLE|FIGURE|DIV|SECTION|HR)$/.test(
        part.tagName,
      ),
    );
    if (blocks) return parts.flatMap(block);
    const children = inside(element);
    flow.text = children.length > 0;
    return children.length
      ? [styled(followed ? "body" : "first", children, fresh)]
      : [];
  };

  /* ── Sheets ──────────────────────────────────────────────────────────── */

  const sheets: Sheet[] = [];
  const lay = (sheet: Partial<Sheet> = {}) => {
    const laid: Sheet = {
      blocks: [],
      type: SectionType.NEXT_PAGE,
      columns: asked ? page.columns : 1,
      text: true,
      opens: true,
      ...sheet,
    };
    sheets.push(laid);
    return laid;
  };
  const text = () => {
    const last = sheets.at(-1);
    return last?.text
      ? last
      : lay({ columns: apart ? 1 : asked ? page.columns : 1 });
  };
  /** A title above several columns stands on a sheet of its own. */
  const apart = asked && page.columns > 1 && opening.span && titles.length > 0;

  /* What stands above a title belongs to the chapter it opens. */
  const chapters = new Map<Element, Element>();
  for (const title of titles) {
    let first: Element = title;
    while (
      first.previousElementSibling?.matches(
        '[data-role="kicker"], [data-role="epigraph"]',
      )
    )
      first = first.previousElementSibling;
    chapters.set(first, title);
  }
  const chaptered = asked && opening.number && titles.length > 1;
  let letterhead: Paragraph[] = [];

  if (!asked)
    lay().blocks.push(
      new Paragraph({ text: payload.title, heading: HeadingLevel.TITLE }),
    );
  for (const element of Array.from(root.children)) {
    const name =
      [...element.classList].find((one) => one.startsWith("twyne-")) ?? "";
    if (name === "twyne-title-page") {
      const front = lay({ text: false, columns: 1 });
      Array.from(element.children).forEach((line, at) => {
        const big = line.className === "twyne-title-name";
        front.blocks.push(
          para(inside(line), {
            ...(big
              ? { heading: HeadingLevel.TITLE }
              : {
                  style: styleId(
                    told.length && line.className === "twyne-title-subtitle"
                      ? "subtitle"
                      : "front",
                  ),
                }),
            alignment: ALIGN[design.styles.title.align],
            ...(at === 0 ? { spacing: { before: twips(tallest * 0.24) } } : {}),
          }),
        );
      });
      continue;
    }
    if (name === "twyne-contents") {
      const whole = titles.length > 1;
      const sheet = whole ? lay({ text: false, columns: 1 }) : text();
      const link = (item: Element) => ({
        title: item.textContent?.trim() ?? "",
        level: item.classList.contains("is-lower") ? 2 : 1,
      });
      sheet.blocks.push(
        styled("contents", [new TextRun("Contents")]),
        new TableOfContents("Contents", {
          hyperlink: true,
          headingStyleRange: whole ? "1-2" : "2-3",
          cachedEntries: Array.from(element.querySelectorAll("li"), link),
        }) as FileChild,
      );
      continue;
    }
    if (name === "twyne-contact") {
      const [from, about] = Array.from(element.children, (part) =>
        Array.from(part.childNodes)
          .filter((node) => node.nodeType === 3)
          .map((node) => node.textContent ?? ""),
      );
      const lines = from.length ? from : [""];
      text().blocks.push(
        ...lines.map((words, at) =>
          styled(
            "contact",
            [
              new TextRun(words),
              ...(at === 0 && about?.length
                ? [new TextRun({ children: [new Tab(), about[0]] })]
                : []),
            ],
            {
              tabStops: [{ type: TabStopType.RIGHT, position: twips(measure) }],
            },
          ),
        ),
      );
      continue;
    }
    if (name === "twyne-letterhead") {
      const place = design.letterhead.place;
      const side =
        place === "center" ? "center" : place === "left" ? "left" : "right";
      const parts = Array.from(
        element.querySelectorAll(
          "img, .twyne-letterhead-name, .twyne-letterhead-lines",
        ),
      ).filter((part) => part.tagName === "IMG" || part.textContent);
      letterhead = parts.flatMap((part, at) => {
        const mark = part.tagName === "IMG" ? photos.get(part) : null;
        const children =
          part.tagName !== "IMG"
            ? Array.from(part.childNodes).flatMap((child) =>
                runs(
                  child,
                  part.className === "twyne-letterhead-name"
                    ? { bold: true }
                    : {},
                ),
              )
            : mark
              ? photo(
                  part,
                  1,
                  0,
                  (design.letterhead.logo * mark.width) / mark.height,
                )
              : [];
        return children.length
          ? [
              styled("letterhead", children, {
                alignment:
                  ALIGN[
                    place === "split" && part.tagName === "IMG" ? "left" : side
                  ],
                ...(at === parts.length - 1
                  ? { spacing: { after: twips(type.leading * 2) } }
                  : {}),
              }),
            ]
          : [];
      });
      continue;
    }

    const title = chapters.get(element);
    const nth = title ? titles.indexOf(title) + 1 : 0;
    if (nth) {
      const begins = asked && opening.start !== "run";
      const last = sheets.at(-1);
      if (last?.text && last.blocks.length && begins && nth > 1)
        lay({
          type:
            opening.start === "recto"
              ? SectionType.ODD_PAGE
              : SectionType.NEXT_PAGE,
          columns: apart ? 1 : page.columns,
        });
    }
    const heading = titles.includes(element);
    const matter =
      heading || element.classList.contains("twyne-head") || Boolean(title);
    let sheet = text();
    if (apart && !matter && sheet.columns === 1) {
      sheet = lay({ type: SectionType.CONTINUOUS, opens: false });
      sheet.columns = page.columns;
    }
    if (
      nth &&
      asked &&
      opening.sink > 0 &&
      (nth === 1 || opening.start !== "run")
    )
      sheet.blocks.push(
        new Paragraph({
          spacing: {
            before: 0,
            after: 0,
            line: twips(opening.sink * type.leading),
            lineRule: LineRuleType.EXACT,
          },
        }),
      );
    if (heading && chaptered)
      sheet.blocks.push(
        styled("number", [
          new TextRun(
            chapterNumber(opening.number, titles.indexOf(element) + 1),
          ),
        ]),
      );
    sheet.blocks.push(...block(element));
    const sign = heading && asked ? ornamentWords(opening.ornament) : "";
    if (sign) sheet.blocks.push(styled("ornament", [new TextRun(sign)]));
  }
  flow.text = false;
  const last = text();
  for (const element of Array.from(later.children))
    last.blocks.push(...block(element));

  /* ── Running heads ───────────────────────────────────────────────────── */

  const values: Record<string, string> = {
    ...Object.fromEntries(
      Object.entries(facts).filter(
        (entry): entry is [string, string] => typeof entry[1] === "string",
      ),
    ),
    TITLE: facts.title.toUpperCase(),
    surname: facts.author.split(" ").at(-1) ?? "",
  };
  const sections = root.querySelector("h2") !== null;
  const said = (name: string): ParagraphChild | string => {
    if (name === "page") return new TextRun({ children: [PageNumber.CURRENT] });
    if (name === "pages")
      return new TextRun({ children: [PageNumber.TOTAL_PAGES] });
    // By number: a German Word has no style called "Heading 1".
    if (name === "chapter" && titles.length)
      return new SimpleField("STYLEREF 1", titles[0].textContent ?? "");
    if (name === "section")
      return sections ? new SimpleField("STYLEREF 2") : "";
    return (name === "chapter" ? values.title : values[name]) ?? "";
  };
  /** "{author} / {title}", without a stray slash when a word is not there. */
  const filled = (slot: string): ParagraphChild[] => {
    if (!slot.includes("{")) return slot ? [new TextRun(slot)] : [];
    const out: ParagraphChild[] = [];
    let joint = "";
    let start = true;
    for (const part of slot.split(/(\{\w+\})/).filter(Boolean)) {
      const name = /^\{(\w+)\}$/.exec(part)?.[1];
      if (!name) {
        joint = part;
        continue;
      }
      const word = said(name);
      if (word === "") {
        start = false;
        continue;
      }
      if (joint && (out.length || start)) out.push(new TextRun(joint));
      joint = "";
      start = false;
      out.push(typeof word === "string" ? new TextRun(word) : word);
    }
    return out;
  };
  const row = (which: "head" | "foot", side: "Left" | "Right"): Paragraph[] => {
    const slots = [...furniture[`${which}${side}`]];
    const mine = which === "head" ? facts.header : facts.footer;
    if (mine)
      slots[side === "Left" && slots[0].includes("{page}") ? 2 : 0] = mine;
    const [start, middle, end] = slots.map((slot) =>
      (
        slot.includes("{page}")
          ? furniture.folios
          : furniture.heads || slot === mine
      )
        ? filled(slot)
        : [],
    );
    if (!start.length && !middle.length && !end.length) return [];
    const ruled = furniture.rule === "both" || furniture.rule === which;
    const rule = {
      style: BorderStyle.SINGLE,
      size: 4,
      color: hex(design.colour.ink),
      space: 4,
    };
    const tab = () => new TextRun({ children: [new Tab()] });
    const wide = page.width - page.inside - page.outside;
    return [
      new Paragraph({
        style: "Header",
        tabStops: [
          { type: TabStopType.CENTER, position: twips(wide / 2) },
          { type: TabStopType.RIGHT, position: twips(wide) },
        ],
        ...(ruled
          ? { border: which === "head" ? { bottom: rule } : { top: rule } }
          : {}),
        children: [
          ...start,
          ...(middle.length || end.length ? [tab()] : []),
          ...middle,
          ...(end.length ? [tab()] : []),
          ...end,
        ],
      }),
    ];
  };
  const quiet = asked && furniture.opening !== "all";
  const opens = quiet || letterhead.length > 0;
  const firstFoot =
    quiet && furniture.opening === "folio" && furniture.folios
      ? [
          new Paragraph({
            style: "Header",
            alignment: AlignmentType.CENTER,
            children: [new TextRun({ children: [PageNumber.CURRENT] })],
          }),
        ]
      : quiet
        ? []
        : asked
          ? row("foot", "Right")
          : [];

  const sheetSize = {
    width: twips(Math.min(page.width, page.height)),
    height: twips(Math.max(page.width, page.height)),
  };
  const turnedSheet = page.width > page.height;
  const headRoom =
    furniture.gap * type.leading +
    design.styles.furniture.size * type.size * 1.3;
  const first = sheets.findIndex((sheet) => sheet.text);
  const made = sheets.map(
    (sheet, at): ISectionOptions => ({
      ...(asked && at === first
        ? {
            headers: {
              default: new Header({ children: row("head", "Right") }),
              ...(page.facing
                ? { even: new Header({ children: row("head", "Left") }) }
                : {}),
              ...(opens
                ? {
                    first: new Header({
                      children: letterhead.length
                        ? letterhead
                        : quiet
                          ? []
                          : row("head", "Right"),
                    }),
                  }
                : {}),
            },
            footers: {
              default: new Footer({ children: row("foot", "Right") }),
              ...(page.facing
                ? { even: new Footer({ children: row("foot", "Left") }) }
                : {}),
              ...(opens ? { first: new Footer({ children: firstFoot }) } : {}),
            },
          }
        : {}),
      properties: {
        type: sheet.type,
        ...(asked
          ? {
              page: {
                size: turnedSheet
                  ? { ...sheetSize, orientation: PageOrientation.LANDSCAPE }
                  : sheetSize,
                margin: {
                  top: twips(page.top),
                  bottom: twips(page.bottom),
                  left: twips(page.inside),
                  right: twips(page.outside),
                  header: twips(Math.max(14, page.top - headRoom)),
                  footer: twips(Math.max(14, page.bottom - headRoom)),
                  gutter: 0,
                },
                ...(at === first ? { pageNumbers: { start: 1 } } : {}),
              },
              ...(sheet.columns > 1
                ? {
                    column: {
                      count: sheet.columns,
                      space: twips(page.gutter),
                      equalWidth: true,
                    },
                  }
                : {}),
              // Letterheads and quiet openings belong to first pages only.
              titlePage:
                sheet.text && sheet.opens && (quiet || (at === first && opens)),
              ...(design.paragraph.lineNumbers && sheet.text
                ? {
                    lineNumbers: {
                      countBy: design.paragraph.lineNumbers,
                      restart: LineNumberRestartFormat.CONTINUOUS,
                    },
                  }
                : {}),
            }
          : {}),
      },
      children: sheet.blocks.length ? sheet.blocks : [new Paragraph({})],
    }),
  );

  /* ── Bound ───────────────────────────────────────────────────────────── */

  const levels = (ordered: boolean, start = 1) =>
    Array.from({ length: 9 }, (_, level) => ({
      level,
      start: level ? 1 : start,
      format: ordered
        ? [
            LevelFormat.DECIMAL,
            LevelFormat.LOWER_LETTER,
            LevelFormat.LOWER_ROMAN,
          ][level % 3]
        : LevelFormat.BULLET,
      text: ordered ? `%${level + 1}.` : "•–"[level % 2],
      alignment: AlignmentType.LEFT,
      style: {
        paragraph: { indent: { left: 360 * (level + 1), hanging: 280 } },
      },
    }));
  const coded = root.querySelector("code, pre") !== null;
  const { mono: codeFace, ...faced } = type;
  const setIn = [faced.text, faced.display, faced.label, faced.furniture];
  const faces = asked
    ? usedFaces(design, own).filter(
        ({ id }) => coded || id !== codeFace || setIn.includes(id),
      )
    : [];
  const document = new Document({
    title: payload.title,
    creator: facts.author,
    lastModifiedBy: facts.author,
    ...(asked && design.colour.printPaper
      ? { background: { color: hex(design.colour.paper) } }
      : {}),
    ...(asked
      ? {
          customProperties: [
            { name: DRESSED, value: told.length ? "title" : "added" },
          ],
        }
      : {}),
    evenAndOddHeaderAndFooters: asked && page.facing,
    hyphenation: { autoHyphenation: asked && design.paragraph.hyphenate },
    fonts: await travelling(faces, readFont),
    styles: {
      default: {
        document: look.document,
        ...look.headings,
        ...(asked ? { title: look.headings.heading1 } : {}),
        listParagraph: { paragraph: { spacing: { after: asked ? 0 : 80 } } },
        hyperlink: look.link,
        footnoteText: look.note,
        endnoteText: look.note,
      },
      paragraphStyles: [
        {
          id: "Normal",
          name: "Normal",
          quickFormat: true,
          paragraph: look.text,
        },
        ...(Object.keys(WORD_STYLES) as StyleKey[]).map((key) => ({
          id: styleId(key),
          name: WORD_STYLES[key],
          basedOn: "Normal",
          next:
            key === "body" || key === "first"
              ? styleId("body")
              : styleId("first"),
          quickFormat: true,
          ...look.keyed[key],
        })),
      ],
    },
    numbering: {
      config: [
        ...(counting
          ? [{ reference: "headings", levels: headingLevels(design) }]
          : []),
        { reference: "bullets", levels: levels(false) },
        { reference: "numbers", levels: levels(true) },
        ...[...starts].map((start) => ({
          reference: `numbers-${start}`,
          levels: levels(true, start),
        })),
      ],
    },
    footnotes,
    endnotes,
    sections: made,
  });
  return finish(await Packer.toBlob(document), faces, asked && page.facing);
}

/** Chapters count even where only their sections show a number. */
const headingLevels = ({ headings: { numbered } }: Design) =>
  Array.from({ length: 6 }, (_, level) => ({
    level,
    format: LevelFormat.DECIMAL,
    text: Array.from({ length: level + 1 }, (_, at) => `%${at + 1}`)
      .slice(numbered === "all" ? 0 : 1)
      .join("."),
    suffix:
      level || numbered === "all" ? LevelSuffix.SPACE : LevelSuffix.NOTHING,
    alignment: AlignmentType.LEFT,
    style: { paragraph: { indent: { left: 0, hanging: 0 } } },
  }));

/** A colour written in the manuscript, for a run or behind it. */
function inked(colour: string, where: "color" | "shading"): Marks {
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(colour);
  const rgb = /^rgba?\((\d+)[,\s]+(\d+)[,\s]+(\d+)/.exec(colour);
  const value = short
    ? short
        .slice(1)
        .map((digit) => digit + digit)
        .join("")
    : rgb
      ? rgb
          .slice(1)
          .map((part) => Number(part).toString(16).padStart(2, "0"))
          .join("")
      : /^#([0-9a-f]{6})/i.exec(colour)?.[1];
  if (!value) return {};
  return where === "color"
    ? { color: value.toUpperCase() }
    : {
        shading: {
          type: ShadingType.CLEAR,
          color: "auto",
          fill: value.toUpperCase(),
        },
      };
}

/* ── Coming back ───────────────────────────────────────────────────────── */

/**
 * How Word's paragraphs become a manuscript again. What the design added is
 * left out, so it is not in the text twice when the piece is set once more.
 */
export function wordStyleMap(file: ArrayBuffer): string[] {
  const parts = unzipSync(new Uint8Array(file), {
    filter: ({ name }) => name === "docProps/custom.xml",
  });
  const dressed = Object.values(parts)
    .map(
      (part) =>
        new RegExp(`${DRESSED}"[^>]*>\\s*<[^>]*>(\\w+)<`).exec(
          strFromU8(part),
        )?.[1],
    )
    .find(Boolean);
  const added: StyleKey[] = [
    "number",
    "byline",
    "ornament",
    "contact",
    "end",
    "front",
    "contents",
  ];
  const p = (name: string) => `p[style-name='${name}']`;
  return [
    ...Object.entries(ROLE_STYLES).map(
      ([role, key]) =>
        `${p(WORD_STYLES[key])} => div[data-role='${role}']:fresh`,
    ),
    `${p(WORD_STYLES.break)} => div[data-role='scene-break'][data-style='ornament']:fresh`,
    `${p(WORD_STYLES.quote)} => blockquote > p:fresh`,
    `${p(WORD_STYLES.code)} => pre:separator('\\n')`,
    ...(dressed
      ? [
          `${p("Title")} => ${dressed === "title" ? "h1:fresh" : "!"}`,
          ...[
            ...added.map((key) => WORD_STYLES[key]),
            ...Array.from({ length: 9 }, (_, at) => `TOC ${at + 1}`),
          ].map((name) => `${p(name)} => !`),
        ]
      : []),
  ];
}

/* ── Typefaces ─────────────────────────────────────────────────────────── */

async function travelling(
  faces: readonly Face[],
  readFont: WordOptions["readFont"],
) {
  const fonts = [];
  for (const face of faces) {
    const data =
      "data" in face ? (face.data as Record<string, Uint8Array>) : null;
    if (!data && (!readFont || !opensInWord(face))) continue;
    const read = async (bold: boolean, italic: boolean) => {
      const file = face.files.find(
        (one) => one.italic === italic && one.weight >= 600 === bold,
      );
      if (!file) return undefined;
      const bytes = data ? data[file.file] : await readFont!(file.file);
      const outlines = new DataView(bytes.buffer, bytes.byteOffset).getUint32(
        0,
      );
      if (outlines !== 0x00010000 && outlines !== 0x74727565) return undefined;
      return data && readFontFile(bytes).embedding !== "allowed"
        ? undefined
        : (bytes as Buffer);
    };
    const [regular, bold, italic, boldItalic] = [
      await read(false, false),
      await read(true, false),
      await read(false, true),
      await read(true, true),
    ];
    if (regular)
      fonts.push({
        name: face.family,
        data: regular,
        bold,
        italic,
        boldItalic,
      });
  }
  return fonts;
}

/** What stands in when a face is not on the reader's computer. */
const ALIKE: Record<FaceKind, [name: string, family: string, pitch: string]> = {
  serif: ["Garamond", "roman", "variable"],
  sans: ["Calibri", "swiss", "variable"],
  mono: ["Consolas", "modern", "fixed"],
  typewriter: ["Courier New", "modern", "fixed"],
  display: ["Georgia", "decorative", "variable"],
};

/** What the library has no words for: mirrored margins and look-alike faces. */
async function finish(
  blob: Blob,
  faces: readonly Face[],
  facing: boolean,
): Promise<Blob> {
  const files = unzipSync(new Uint8Array(await blob.arrayBuffer()));
  const change = (name: string, edit: (xml: string) => string) => {
    if (files[name]) files[name] = strToU8(edit(strFromU8(files[name])));
  };
  if (facing)
    change("word/settings.xml", (xml) =>
      // The schema wants it after these and before everything else.
      xml.replace(
        /<w:settings\b[^>]*>(?:<w:(?:displayBackgroundShape|embedTrueTypeFonts|saveSubsetFonts)\b[^>]*\/>)*/,
        "$&<w:mirrorMargins/>",
      ),
    );
  const missing = faces.filter((face) => !opensInWord(face));
  if (missing.length)
    change("word/fontTable.xml", (xml) => {
      const fonts = missing
        .map((face) => {
          const [name, family, pitch] = ALIKE[face.kind];
          return `<w:font w:name="${face.family}"><w:altName w:val="${name}"/><w:family w:val="${family}"/><w:pitch w:val="${pitch}"/></w:font>`;
        })
        .join("");
      return /<w:fonts\b[^>]*\/>/.test(xml)
        ? xml.replace(/<w:fonts\b([^>]*)\/>/, `<w:fonts$1>${fonts}</w:fonts>`)
        : xml.replace("</w:fonts>", `${fonts}</w:fonts>`);
    });
  return new Blob([zipSync(files) as BlobPart], {
    type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  });
}
