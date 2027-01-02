/**
 * Where each part of a look comes from. A House sets its livery, a Collection
 * refines it, and one piece may depart from both, except in the parts the
 * House keeps the same everywhere. Pure: storage lives in `store.ts`.
 */
import { cleanChanges, isFixedBy, PARTS, type PartId } from "./fields";
import {
  flatten,
  sameValue,
  settled,
  under,
  withChanges,
  type Changes,
  type Design,
  type DesignValue,
} from "./model";
import type { PieceFacts } from "./setting";
import { findTemplate, templateForKit, type Template } from "./templates";

/** What one level says about looks. It stands on its own when it travels. */
export interface DesignLayer {
  /** A shipped template to start from. Absent: the level above decides. */
  template?: string;
  /** What the writer calls this design, when they named it. */
  name?: string;
  changes: Changes;
}

/** Words the title page, heads and cover need and the text may not hold. */
export type PieceWords = Partial<
  Pick<PieceFacts, "author" | "subtitle" | "series" | "date">
>;

/** The words and picture on a cover, where they differ from the piece's own. */
export interface CoverWords {
  title?: string;
  blurb?: string;
  isbn?: string;
  /** Paper stock, for the width of the spine. */
  stock?: string;
  /** Where the writer's own picture is kept on this device. */
  picture?: string;
}

/** What a folio stores under `layout.design`. */
export interface PieceDesign extends DesignLayer {
  v: 1;
  words?: PieceWords;
  cover?: CoverWords;
  /** What the folio's older page settings said when this was saved. */
  was?: Changes;
}

export interface HouseDesign extends DesignLayer {
  /** Parts no collection or piece may change. */
  fixed: PartId[];
}

/** The name and address a letterhead, a title page and a spine print. */
export interface HouseIdentity {
  /** Empty: the name on the House page. */
  name: string;
  /** The byline used when a piece names no other author. */
  author: string;
  lines: string[];
}

export interface SavedDesign extends DesignLayer {
  id: string;
  name: string;
  savedAt: number;
}

export interface Livery {
  version: 1;
  house: HouseDesign;
  identity: HouseIdentity;
  collections: Record<string, DesignLayer>;
  /** Designs the writer named and kept, for any piece. */
  designs: SavedDesign[];
  updatedAt: number;
}

export function emptyLivery(): Livery {
  return {
    version: 1,
    house: { changes: {}, fixed: [] },
    identity: { name: "", author: "", lines: [] },
    collections: {},
    designs: [],
    updatedAt: 0,
  };
}

export type Level = "template" | "house" | "collection" | "piece";
export const LEVEL_LABELS: Record<Level, string> = {
  template: "The template",
  house: "The House",
  collection: "The collection",
  piece: "This piece",
};

const text = (value: unknown, limit = 200) =>
  typeof value === "string" ? value.slice(0, limit) : "";

export function cleanLayer(raw: unknown): DesignLayer {
  const layer = (raw && typeof raw === "object" ? raw : {}) as DesignLayer;
  const template = findTemplate(text(layer.template));
  const name = text(layer.name, 80).trim();
  return {
    ...(template ? { template: template.id } : {}),
    ...(name ? { name } : {}),
    changes: cleanChanges(layer.changes),
  };
}

const WORDS = ["author", "subtitle", "series", "date"] as const;
const COVER = ["title", "blurb", "isbn", "stock", "picture"] as const;

/** The design stored in a folio, or null when it never had one. */
export function pieceDesign(raw: unknown): PieceDesign | null {
  if (!raw || typeof raw !== "object" || (raw as PieceDesign).v !== 1)
    return null;
  const { words, cover, was } = raw as PieceDesign;
  const pick = <K extends string>(from: unknown, keys: readonly K[]) => {
    const source = (from && typeof from === "object" ? from : {}) as Record<
      string,
      unknown
    >;
    return Object.fromEntries(
      keys
        .map((key) => [key, text(source[key], key === "blurb" ? 4000 : 300)])
        .filter(([, value]) => value),
    ) as Partial<Record<K, string>>;
  };
  return {
    v: 1,
    ...cleanLayer(raw),
    words: pick(words, WORDS),
    cover: pick(cover, COVER),
    was: cleanChanges(was),
  };
}

export function cleanLivery(raw: unknown): Livery {
  const base = emptyLivery();
  if (!raw || typeof raw !== "object") return base;
  const from = raw as Partial<Livery>;
  const known = new Set<string>(PARTS.map((part) => part.id));
  return {
    version: 1,
    house: {
      ...cleanLayer(from.house),
      fixed: Array.isArray(from.house?.fixed)
        ? from.house.fixed.filter((part) => known.has(part))
        : [],
    },
    identity: {
      name: text(from.identity?.name),
      author: text(from.identity?.author),
      lines: Array.isArray(from.identity?.lines)
        ? from.identity.lines.map((line) => text(line)).slice(0, 8)
        : [],
    },
    collections: Object.fromEntries(
      Object.entries(from.collections ?? {}).map(([id, layer]) => [
        id,
        cleanLayer(layer),
      ]),
    ),
    designs: Array.isArray(from.designs)
      ? from.designs.map((design) => ({
          ...cleanLayer(design),
          id: text(design.id, 80),
          name: text(design.name, 80) || "Untitled design",
          savedAt: Number(design.savedAt) || 0,
        }))
      : [],
    updatedAt: Number(from.updatedAt) || 0,
  };
}

/* ── Resolution ────────────────────────────────────────────────────────── */

/**
 * What a House's taste carries to a page it was not drawn on. Margins, sizes
 * and openings belong to the template they were set for; these do not.
 */
const TRAVELS = [
  "type.text",
  "type.display",
  "type.label",
  "type.mono",
  "type.furniture",
  "type.figures",
  "paragraph.language",
  "colour",
  "links",
  "letterhead",
  "figure",
  "table",
  "code",
  "breaks.ornament",
  "breaks.ink",
  "cover",
];

export interface Layers {
  /** The piece type, whose standard page is the starting point. */
  kit?: string | null;
  house?: HouseDesign | null;
  collection?: DesignLayer | null;
  piece?: DesignLayer | null;
}

export interface ResolvedDesign {
  /** Ready to print. */
  design: Design;
  template: Template;
  /** Which level chose the template. */
  chosenAt: Level;
  /** The writer's name for the design, or the template's. */
  name: string;
  /** For every value that is not the template's own, the level that set it. */
  from: Record<string, Level>;
  fixed: readonly PartId[];
}

export function resolveDesign(layers: Layers): ResolvedDesign {
  const levels = (["house", "collection", "piece"] as const).flatMap((level) =>
    layers[level] ? [{ level, layer: layers[level] as DesignLayer }] : [],
  );
  const standard = templateForKit(layers.kit);
  let template = standard;
  let chosenAt: Level = "template";
  let name = standard.label;
  for (const { level, layer } of levels) {
    const chosen = findTemplate(layer.template);
    if (chosen) {
      template = chosen;
      chosenAt = level;
      name = layer.name || chosen.label;
    } else if (layer.name) name = layer.name;
  }

  const values = flatten(template.design);
  const from: Record<string, Level> = {};
  const fixed = layers.house?.fixed ?? [];
  let drawnFor = standard;
  for (const { level, layer } of levels) {
    drawnFor = findTemplate(layer.template) ?? drawnFor;
    const elsewhere = level !== "piece" && drawnFor.id !== template.id;
    for (const [path, value] of Object.entries(layer.changes)) {
      if (!(path in values)) continue;
      if (level !== "house" && isFixedBy(path, fixed)) continue;
      if (
        elsewhere &&
        (!TRAVELS.some((prefix) => under(path, prefix)) ||
          template.keeps?.some((prefix) => under(path, prefix)))
      )
        continue;
      values[path] = value;
      from[path] = level;
    }
  }
  if (fixed.length) {
    const house = flatten(
      withChanges(
        (findTemplate(layers.house!.template) ?? standard).design,
        layers.house!.changes,
      ),
    );
    for (const path of Object.keys(values))
      if (isFixedBy(path, fixed)) {
        values[path] = house[path];
        from[path] = "house";
      }
  }
  return {
    design: settled(withChanges(template.design, values)),
    template,
    chosenAt,
    name,
    from,
    fixed,
  };
}

const OFFICE = ["letter", "a4", "legal"];

/**
 * A whole design taken up in place of the present one. The office paper and
 * the language stay: they belong to the writer, not to the design.
 */
export function takeUp(
  layer: DesignLayer,
  now: Design,
  resolve: (layer: DesignLayer) => ResolvedDesign,
): DesignLayer {
  const next = resolve(layer).design;
  const bare = { ...layer, changes: {} };
  const changes = { ...layer.changes };
  if (OFFICE.includes(now.page.trim) && OFFICE.includes(next.page.trim))
    changes["page.trim"] = now.page.trim;
  changes["paragraph.language"] = now.paragraph.language;
  return setValues(bare, resolve(bare), changes);
}

/** The deepest level that says something about any of `paths`. */
export function decidedAt(
  resolved: ResolvedDesign,
  paths: readonly string[],
): Level {
  const order: Level[] = ["piece", "collection", "house"];
  return (
    order.find((level) =>
      paths.some((path) => resolved.from[path] === level),
    ) ?? "template"
  );
}

/**
 * `layer` after a choice at its level. A value that the level above already
 * gives is not written down again, so the layer goes on following it.
 */
export function setValues(
  layer: DesignLayer,
  above: ResolvedDesign,
  values: Changes,
): DesignLayer {
  const inherited = flatten(above.design);
  const changes = { ...layer.changes };
  for (const [path, value] of Object.entries(values))
    if (path in inherited && sameValue(inherited[path], value))
      delete changes[path];
    else changes[path] = value as DesignValue;
  return { ...layer, changes };
}

/** `layer` without anything it says about `paths`. */
export function forgetValues(
  layer: DesignLayer,
  paths: readonly string[],
): DesignLayer {
  const changes = { ...layer.changes };
  for (const path of paths) delete changes[path];
  return { ...layer, changes };
}
