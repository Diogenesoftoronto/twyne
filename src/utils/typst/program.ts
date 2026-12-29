/**
 * The Typst file Twyne compiles: one JSON value that says how the piece looks,
 * the template that reads it, and then the writer's own source.
 */
import { formatCitation } from "../bibliography";
import { readBlocks, readFacts, type TextFacts } from "../design/facts";
import { withChanges, type Design } from "../design/model";
import {
  designArt,
  pieceFacts,
  printDesign,
  type ArtAsset,
} from "../design/payload";
import {
  facesUsed,
  filesUsed,
  typstSetting,
  type DesignArt,
  type PieceFacts,
  type SpecimenWindow,
} from "../design/setting";
import type { ExportPayload } from "../exchange";
import {
  migrateTypstSource,
  prepareNativeParagraphs,
  typstToHtml,
} from "./document";
import { TYPST_SOURCE_MARKER } from "./errors";
import type { TypstAssetBytes } from "./protocol";
import { typstString } from "./string";
import TEMPLATE from "./template";

const FILES = "#let twyne-files = (:)";

/** A source read once, since one piece is set in many designs. */
interface Manuscript {
  source: string;
  prepared: string;
  blocks: Element[];
  text: TextFacts;
}
const recent: Manuscript[] = [];

export function readManuscript(source: string): Manuscript {
  let found = recent.find((item) => item.source === source);
  if (!found) {
    const native = migrateTypstSource(source);
    const blocks = readBlocks(typstToHtml(native));
    found = {
      source,
      prepared: prepareNativeParagraphs(native),
      blocks,
      text: readFacts(blocks),
    };
    recent.unshift(found);
    recent.length = Math.min(recent.length, 4);
  }
  return found;
}

export interface DressOptions {
  window?: SpecimenWindow | null;
  /** Leave notes on the pages for the inspector. */
  marks?: boolean;
  /** Facts about the whole piece, when `source` is only a part of it. */
  facts?: Partial<PieceFacts>;
  /** Print the piece's name whatever the design says. */
  named?: boolean;
}

export interface DressedPiece {
  source: string;
  /** Painted letters, frame and logo: where to get them, where to put them. */
  assets: ArtAsset[];
  art: DesignArt;
  /** Font files the page needs, by name. */
  fonts: string[];
  ownFonts: TypstAssetBytes[];
  design: Design;
}

const text = (value: string) => (value ? `#text(${typstString(value)})` : "");

/** Editors' notes and sources, printed after the text when asked for. */
function appendices(payload: ExportPayload): string {
  const section = (title: string, entries: string[]) =>
    entries.length
      ? `\n#heading(level: 2)[${text(title)}]\n#enum(${entries.map((entry) => `[${text(entry)}]`).join(",\n")})\n`
      : "";
  const lists =
    section(
      "Notes",
      (payload.marginalia ?? []).map(
        (note) =>
          `${note.personaName || "Editor"}: ${note.anchor ? `“${note.anchor}”: ` : ""}${note.feedback}`,
      ),
    ) +
    section(
      "Bibliography",
      (payload.bibliography ?? [])
        .filter((entry) => entry.url || entry.doi || entry.title)
        .map((entry) => formatCitation(entry, payload.citationStyle ?? "mla")),
    );
  return lists && `\n\n#twyne-ending()\n${lists}`;
}

/** Dress `source`, the writer's own Typst, in the payload's design. */
export function dressTypst(
  payload: ExportPayload,
  source: string,
  { window = null, marks = false, facts, named }: DressOptions = {},
): DressedPiece {
  const piece = readManuscript(source);
  const print = printDesign(payload);
  const { own = [] } = print;
  const design = named
    ? withChanges(print.design, { "opening.named": true })
    : print.design;
  const { art, assets } = designArt(design, piece.text, print.logo);
  const setting = typstSetting(
    design,
    { ...pieceFacts(payload, print, piece.text), ...facts },
    { art, own, window, marks },
  );
  const faces = facesUsed(design, source, own);
  return {
    source: [
      `#let twyne-setting = json(bytes(${typstString(JSON.stringify(setting))}))`,
      FILES,
      TEMPLATE,
      TYPST_SOURCE_MARKER,
      piece.prepared + (window ? "" : appendices(payload)),
    ].join("\n"),
    assets,
    art,
    fonts: filesUsed(faces.filter((face) => !face.own)),
    ownFonts: own.flatMap((face) =>
      faces.includes(face)
        ? face.files.map(({ file }) => ({ path: file, bytes: face.data[file] }))
        : [],
    ),
    design,
  };
}

/** The whole file as text, for callers that bring their own compiler. */
export function applyTypstPageSetup(
  source: string,
  payload?: ExportPayload,
): string {
  return payload ? dressTypst(payload, source).source : source;
}

/**
 * Put file bytes into the program itself. A file downloaded for another Typst
 * has no folder of pictures beside it.
 */
export function embedFiles(
  source: string,
  files: readonly TypstAssetBytes[],
): string {
  if (!files.length) return source;
  const entries = files.map(
    ({ path, bytes }) => `${typstString(path)}: bytes((${bytes.join(",")},))`,
  );
  return source.replace(
    FILES,
    // A function: `$` in the bytes' names must stay as it is.
    () => `#let twyne-files = (${entries.join(", ")},)`,
  );
}

export const hasTemplate = (source: string) => source.includes(`${FILES}\n`);
