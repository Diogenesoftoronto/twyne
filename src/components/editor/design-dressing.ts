/**
 * Dresses the sheet the writer types on in the piece's design. The last
 * dressing is remembered on the device, so a folio opens already dressed
 * instead of changing its typefaces under the writer a moment later.
 */
import { DEFAULT_LAYOUT, type LayoutSettings } from "../../types";
import { settled, STANDARD } from "../../utils/design/model";
import { dressDiagrams } from "./mermaid-theme";

export interface Dressed {
  /** The page settings the sheet is drawn with. */
  drawn: LayoutSettings;
  /** The design's name, for the panels beside the manuscript. */
  name: string;
  /** False for a piece that never asked for a design. */
  dressed: boolean;
}
interface Kept extends Omit<Dressed, "dressed"> {
  folioId: string;
  layout: string;
  css: string;
  fonts: {
    family: string;
    source: string;
    weight: string;
    style: string;
    unicodeRange?: string;
  }[];
}

const KEPT = "twyne.design-dressing.v1";
let sheet: CSSStyleSheet | null = null;

function wear(css: string) {
  if (!sheet) {
    if (!css) return;
    sheet = new CSSStyleSheet();
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  }
  sheet.replaceSync(css);
}

/** What this folio wore last time, put on at once; null when it wore nothing. */
export function wearAgain(
  folioId: string,
  layout: LayoutSettings,
): Dressed | null {
  try {
    const kept = JSON.parse(
      localStorage.getItem(KEPT) ?? "null",
    ) as Kept | null;
    if (kept?.folioId !== folioId || kept.layout !== JSON.stringify(layout))
      return null;
    for (const { family, source, ...how } of kept.fonts)
      document.fonts.add(
        new FontFace(family, source, { ...how, display: "swap" }),
      );
    wear(kept.css);
    return { drawn: kept.drawn, name: kept.name, dressed: true };
  } catch {
    return null;
  }
}

let figures: (() => void) | null = null;
/** Drawings have their colours baked in, so another room needs others. */
function dressFigures(draw: () => void) {
  if (!figures)
    new MutationObserver(() => figures?.()).observe(document.documentElement, {
      attributeFilter: ["data-theme"],
    });
  figures = draw;
  draw();
}

/** Read the piece's design and dress the sheet in it. */
export async function dress(
  folioId: string,
  layout: LayoutSettings | undefined,
  kit: string,
  current: () => boolean,
): Promise<Dressed | null> {
  const [{ loadLadder, resolveLook }, { dressing }, faces] = await Promise.all([
    import("../../utils/design/store"),
    import("../../utils/design/screen"),
    import("../../utils/design/web-faces"),
  ]);
  const settings = JSON.parse(
    JSON.stringify(layout ?? DEFAULT_LAYOUT),
  ) as LayoutSettings;
  const ladder = await loadLadder(folioId);
  if (!current()) return null;
  const look = resolveLook(ladder, settings, kit);
  const made = dressing(look, settings, ladder.own);
  if (made) faces.showSigns();
  for (const face of made?.faces ?? []) faces.showFace(face);
  wear(made?.css ?? "");
  dressFigures(() =>
    dressDiagrams(made ? look.design : settled(STANDARD), ladder.own),
  );
  const worn = {
    drawn: made?.drawn ?? settings,
    name: look.name,
    dressed: Boolean(made),
  };
  try {
    if (made)
      localStorage.setItem(
        KEPT,
        JSON.stringify({
          drawn: worn.drawn,
          name: worn.name,
          folioId,
          layout: JSON.stringify(settings),
          css: made.css,
          fonts: [...faces.SIGN_SOURCES, ...made.faces.flatMap(faces.sources)],
        } satisfies Kept),
      );
    else localStorage.removeItem(KEPT);
  } catch {
    // Storage may be full or closed; the sheet is dressed all the same.
  }
  return worn;
}
