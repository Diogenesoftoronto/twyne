/**
 * The look an export carries. Whoever gathers a folio for export resolves its
 * design once, through the House and its collections, and every exporter reads
 * the result here. A payload without one, from the native app or an older
 * caller, is dressed from the folio's own settings.
 */
import { DEFAULT_LAYOUT, type LayoutSettings } from "../../types";
import {
  illuminatedInitialArtwork,
  openingInitial,
} from "../illuminated-initials";
import type { OwnFace } from "./faces";
import type { TextFacts } from "./facts";
import { isAsked, pieceLayer } from "./layout";
import {
  resolveDesign,
  type CoverWords,
  type HouseDesign,
  type HouseIdentity,
  type DesignLayer,
  type PieceDesign,
} from "./livery";
import { withChanges, type Changes, type Design } from "./model";
import { NO_FACTS, type DesignArt, type PieceFacts } from "./setting";

export interface PrintDesign {
  /** Settled. */
  design: Design;
  /** What the writer or the House said about the piece. */
  words: Partial<PieceFacts>;
  cover?: CoverWords;
  /** The House's mark, as an address the page can load. */
  logo?: string | null;
  /** Faces the House keeps on this device. */
  own?: readonly OwnFace[];
  /** Somebody chose this look, for the piece, its collection or the House. */
  asked?: boolean;
}

/** The parts of an export payload a design is made from. */
export interface DesignSource {
  title: string;
  html: string;
  kit?: string;
  layout?: LayoutSettings;
  header?: string;
  footer?: string;
  /** An interior for a print-on-demand paperback. */
  paperback?: boolean;
  design?: PrintDesign;
}

/** The page the paperback exporter used before pieces had designs. */
const PAPERBACK: Changes = {
  "page.trim": "digest",
  "page.turned": false,
  "page.inside": 64.8,
  "page.outside": 39.6,
  "page.top": 46.8,
  "page.bottom": 46.8,
  "page.columns": 1,
};
/** Sheets a paperback can be cut to. */
const BOOK_TRIMS = ["pocket", "b", "digest", "royal", "crown", "a5"];

export interface LookLayers {
  layout?: LayoutSettings | null;
  kit?: string | null;
  house?: HouseDesign | null;
  collection?: DesignLayer | null;
}

/** Resolve the ladder for one piece. */
export function lookOf({ layout, kit, house, collection }: LookLayers) {
  return resolveDesign({ kit, house, collection, piece: pieceLayer(layout) });
}

/** The words around the text, from the piece first and then its House. */
export function wordsOf(
  layout: LayoutSettings | null | undefined,
  identity?: HouseIdentity | null,
  names: { house?: string; series?: string } = {},
): Partial<PieceFacts> {
  const own = (layout?.design as PieceDesign | undefined)?.words ?? {};
  return {
    author: own.author || identity?.author || "",
    subtitle: own.subtitle || "",
    series: own.series || names.series || "",
    date: own.date || "",
    house: identity?.name || names.house || "",
    lines: identity?.lines ?? [],
  };
}

function ownDesign({ layout, kit }: DesignSource): PrintDesign {
  const look = lookOf({ layout: layout ?? DEFAULT_LAYOUT, kit });
  return {
    design: look.design,
    words: wordsOf(layout),
    cover: (layout?.design as PieceDesign | undefined)?.cover,
    asked: isAsked(look),
  };
}

export function printDesign(source: DesignSource): PrintDesign {
  const chosen = source.design ?? ownDesign(source);
  if (!source.paperback) return chosen;
  const { page } = chosen.design;
  return {
    ...chosen,
    design: withChanges(chosen.design, {
      ...(BOOK_TRIMS.includes(page.trim) && !page.turned
        ? {}
        : { ...PAPERBACK, "page.width": 396, "page.height": 612 }),
      "page.facing": true,
      "page.border": "none",
      "colour.printPaper": false,
    }),
  };
}

export function pieceFacts(
  source: DesignSource,
  print: PrintDesign,
  text: TextFacts,
): PieceFacts {
  const typed = source.title.trim();
  const { words } = print;
  return {
    ...NO_FACTS,
    ...Object.fromEntries(
      Object.entries(words).filter(([, value]) => value !== undefined),
    ),
    // A folio nobody named is called by its only heading.
    title: typed && typed !== "Untitled" ? typed : text.heading || typed,
    subtitle: words.subtitle || text.subtitle,
    words: text.words,
    chapters: text.chapters,
    titled: text.titled,
    matter: text.matter,
    header: source.header ?? "",
    footer: source.footer ?? "",
  };
}

export interface ArtAsset {
  path: string;
  url: string;
}

/** Where the compiler finds a picture, by its address in the app. */
const artPath = (url: string) =>
  `/twyne-decoration/${url
    .split("/")
    .at(-1)!
    .replace(/\.avif$/, ".png")}`;

function nameOf(content: string): string {
  let hash = 5381;
  for (let index = 0; index < content.length; index++)
    hash = (Math.imul(hash, 33) ^ content.charCodeAt(index)) >>> 0;
  return `${content.length.toString(36)}${hash.toString(36)}`;
}

const prose = (node: Node): string => {
  if (node.nodeType === 3) return node.textContent ?? "";
  if (node.nodeType !== 1) return "";
  const element = node as Element;
  if (element.matches("img, br, [data-type], [data-typst-source]")) return "￼";
  return Array.from(node.childNodes).map(prose).join("");
};

const FRAME_PARTS = ["nw", "n", "ne", "w", "e", "sw", "s", "se"];

/** The painted letters, frame and mark a design needs, and where to get them. */
export function designArt(
  design: Design,
  text: TextFacts,
  logo?: string | null,
): { art: DesignArt; assets: ArtAsset[] } {
  const assets: ArtAsset[] = [];
  const add = (url: string, path: string) => {
    if (!assets.some((asset) => asset.path === path))
      assets.push({ path, url });
    return path;
  };
  const initials: DesignArt["initials"] = {};
  if (design.opening.initial === "illuminated")
    for (const paragraph of design.opening.each
      ? text.openings
      : text.openings.slice(0, 1)) {
      const opening = openingInitial(prose(paragraph));
      const url =
        opening &&
        illuminatedInitialArtwork(opening.glyph, design.opening.initialSet);
      if (opening && url)
        initials[opening.glyph.toUpperCase()] = add(
          url,
          artPath(`initial-${url.split("/").at(-1)}`),
        );
    }
  const { border, width, height } = design.page;
  let frame: DesignArt["frame"] = null;
  if (border !== "none" && border !== "plain") {
    // Whole motifs only: 36 pt tiles inside an 18 pt inset.
    const tiles = (sheet: number, motif: number) =>
      Math.max(1, Math.round((sheet - 108) / ((36 * motif) / 320)));
    frame = {
      slices: Object.fromEntries(
        FRAME_PARTS.map((part) => [
          part,
          add(
            `/assets/page-borders/slices/${border}-${part}.avif`,
            `/twyne-decoration/frame-${border}-${part}.png`,
          ),
        ]),
      ),
      across: tiles(width, 384),
      down: tiles(height, 896),
    };
  }
  // Named by its content: a typesetter keeps every file it was once sent.
  const mark = logo
    ? { path: add(logo, `/twyne-decoration/logo-${nameOf(logo)}`) }
    : null;
  return { art: { initials, frame, logo: mark }, assets };
}
