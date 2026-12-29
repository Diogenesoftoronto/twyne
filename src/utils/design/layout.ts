/**
 * Page settings from before the composing room, read as part of a design.
 * They stay where they are in a folio: a piece that never visits the room
 * prints exactly as it did, and the ruler goes on moving the same margins.
 */
import {
  DEFAULT_LAYOUT,
  PAPER_SIZE_IN,
  resolveColumnGap,
  resolveColumns,
  resolveMargins,
  resolveOpeningInitial,
  resolvePageBorder,
  resolvePageSetup,
  type LayoutSettings,
  type OpeningInitialSize,
} from "../../types";
import {
  pieceDesign,
  type DesignLayer,
  type PieceDesign,
  type ResolvedDesign,
} from "./livery";
import {
  STANDARD,
  readValue,
  sameValue,
  type Changes,
  type Design,
  type DesignValue,
} from "./model";

/** Printed height of the opening letter, in points. */
const INITIAL_POINTS: Record<OpeningInitialSize, number> = {
  small: 40.5,
  medium: 56.7,
  large: 74.25,
};

/** The editor's screen gutters are too small for paper; these are the least. */
const MIN_SIDE = 36;
const MIN_HEAD = 54;
const MAX_REM = 8;
const POINTS_PER_REM = 12;

const points = (rem: number, least: number) =>
  Math.max(
    least,
    Math.min(MAX_REM, Math.max(0, Number.isFinite(rem) ? rem : 0)) *
      POINTS_PER_REM,
  );

/** A folio's page settings as values of a design. */
function pageValues(layout: LayoutSettings): Changes {
  const margins = resolveMargins(layout);
  const setup = resolvePageSetup({ ...layout, trim: undefined });
  const initial = resolveOpeningInitial(layout);
  return {
    "page.trim": setup.paper in PAPER_SIZE_IN ? setup.paper : "letter",
    "page.turned": setup.orientation === "landscape",
    "page.inside": points(margins.left, MIN_SIDE),
    "page.outside": points(margins.right, MIN_SIDE),
    "page.top": points(margins.top, MIN_HEAD),
    "page.bottom": points(margins.bottom, MIN_HEAD),
    "page.columns": resolveColumns(layout),
    "page.gutter": resolveColumnGap(layout) * POINTS_PER_REM,
    "page.border": resolvePageBorder(layout),
    "furniture.heads": layout.runningHeader === true,
    "furniture.folios": layout.pageNumbers !== false,
    "opening.initial": initial.mode === "off" ? "none" : initial.mode,
    "opening.initialSet": initial.collection,
    "opening.initialSize": INITIAL_POINTS[initial.size],
  };
}

/** The parts of a design that a folio's older page settings can say. */
export const PAGE_PATHS: ReadonlySet<string> = new Set(
  Object.keys(pageValues(DEFAULT_LAYOUT)),
);

/**
 * Whether anybody asked for this look. A piece with nothing but page settings
 * looks on every screen as it did before pieces had designs.
 */
export const isAsked = ({ chosenAt, from }: ResolvedDesign) =>
  chosenAt !== "template" ||
  Object.entries(from).some(
    ([path, level]) => level !== "piece" || !PAGE_PATHS.has(path),
  );

/** What a folio's page settings say differently from the standard page. */
export function layoutChanges(layout: LayoutSettings): Changes {
  return Object.fromEntries(
    Object.entries(pageValues(layout)).filter(
      ([path, value]) => !sameValue(value, readValue(STANDARD, path)),
    ),
  );
}

/** What this piece says about its own look, however it was said. */
export function pieceLayer(
  layout: LayoutSettings | null | undefined,
): PieceDesign | DesignLayer {
  const settings = layout ?? DEFAULT_LAYOUT;
  const page = layoutChanges(settings);
  const own = pieceDesign(settings.design);
  if (!own) return { changes: page };
  // The ruler or another app moved a page setting after the design was saved.
  const was = own.was ?? {};
  const moved: Changes = {};
  for (const path of new Set([...Object.keys(page), ...Object.keys(was)])) {
    const before = (was[path] ?? readValue(STANDARD, path)) as DesignValue;
    const now = (page[path] ?? readValue(STANDARD, path)) as DesignValue;
    if (!sameValue(before, now)) moved[path] = now;
  }
  return { ...own, changes: { ...own.changes, ...moved } };
}

/** `layout` with `piece` saved in it. */
export function withPieceDesign(
  layout: LayoutSettings,
  piece: DesignLayer & Partial<PieceDesign>,
): LayoutSettings {
  return {
    ...layout,
    design: { ...piece, v: 1, was: layoutChanges(layout) },
  };
}

const OFFICE = ["letter", "legal", "a4"] as const;
const MARGINS = ["page.inside", "page.outside", "page.top", "page.bottom"];
const rem = (value: number) => value / POINTS_PER_REM;

/**
 * The layout the Write view draws with. Sheets take the design's paper and
 * margins; the scrolling column keeps the writer's own, since it is no page.
 */
export function screenLayout(
  layout: LayoutSettings,
  design: Design,
): LayoutSettings {
  const { page, opening, furniture } = design;
  const height =
    opening.initialSize ||
    (opening.initialLines - 1) * design.type.leading + 0.7 * design.type.size;
  const size = (
    Object.entries(INITIAL_POINTS) as [OpeningInitialSize, number][]
  ).sort((a, b) => Math.abs(a[1] - height) - Math.abs(b[1] - height))[0][0];
  const office = OFFICE.find((paper) => paper === page.trim);
  const paginated = resolvePageSetup(layout).pagination === "paginated";
  return {
    ...layout,
    ...(office
      ? { paper: office, trim: undefined }
      : { trim: { w: page.width / 72, h: page.height / 72 } }),
    orientation: page.turned ? "landscape" : "portrait",
    pageBorder: page.border,
    columns: page.columns,
    columnGap: rem(page.gutter),
    runningHeader: furniture.heads,
    pageNumbers: furniture.folios,
    openingInitial: {
      mode: opening.initial === "none" ? "off" : opening.initial,
      collection: opening.initialSet,
      size,
    },
    ...(paginated
      ? {
          marginLeft: rem(page.inside),
          marginRight: rem(page.outside),
          marginTop: rem(page.top),
          marginBottom: rem(page.bottom),
        }
      : {}),
  };
}

/**
 * A page setting changed beside the line, by the ruler or the compositor, on a
 * sheet drawn as `drawn`. What the design also decides goes into the piece's
 * own design; everything else stays a setting of the folio.
 */
export function changeDrawn(
  layout: LayoutSettings,
  drawn: LayoutSettings,
  next: LayoutSettings,
): LayoutSettings {
  const changed = Object.fromEntries(
    Object.entries(next).filter(
      ([key, value]) =>
        key !== "design" &&
        JSON.stringify(value) !==
          JSON.stringify(drawn[key as keyof LayoutSettings]),
    ),
  ) as Partial<LayoutSettings>;
  const settings = { ...layout, ...changed, trim: undefined };
  const before = pageValues(drawn);
  const pages = resolvePageSetup(layout).pagination === "paginated";
  const said = Object.fromEntries(
    Object.entries(pageValues(next)).filter(
      ([path, value]) =>
        // The gutters of a scroll are not the margins of a page.
        (pages || !MARGINS.includes(path)) &&
        (!sameValue(value, before[path]) ||
          // Leaving a book's size for a sheet of office paper.
          (path === "page.trim" && drawn.trim && !next.trim)),
    ),
  );
  const own = pieceLayer(layout);
  // Taken note of, or it would later pass for a page setting moved elsewhere.
  if (!Object.keys(said).length)
    return layout.design ? withPieceDesign(settings, own) : settings;
  return withPieceDesign(settings, {
    ...own,
    changes: { ...own.changes, ...said },
  });
}
