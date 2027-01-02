/**
 * The Write view in the look of its design: typefaces, paragraphs, headings
 * and the size of the sheet. Ink and paper stay those of the room the writer
 * works in, so no design turns a dark room white.
 */
import {
  resolveOpeningInitial,
  resolvePageSetup,
  type LayoutSettings,
} from "../../types";
import { legible } from "./colour";
import { cssRule, designCss, type SheetInks } from "./css";
import { findFace, screenFamily, type Face, type OwnFace } from "./faces";
import { isAsked, screenLayout } from "./layout";
import type { ResolvedDesign } from "./livery";
import { ROLES, type Design } from "./model";

/** Twice: the manuscript's own rules in `global.css` must give way. */
export const SHEET = ".twyne-editor .ProseMirror.ProseMirror";
/** The grounds of the light rooms and of the dark one. */
const DAY = "#fbf6e7";
const NIGHT = "#201d18";
const COMFORT = 13.5;

/** The manuscript's inks: the room's own, and the design's two colours. */
export const SCREEN_INKS: SheetInks = {
  ink: "var(--color-ink)",
  secondary: "var(--color-ink-light)",
  accent: "var(--twyne-design-accent)",
  link: "var(--twyne-design-link)",
  rule: "var(--color-paper-3)",
  tint: "color-mix(in srgb, var(--color-paper-3) 50%, transparent)",
};

export const screenStack = (face: Face) =>
  `"${screenFamily(face)}", ${face.fallback}`;

/** The design's two colours, legible in the light rooms and in the dark one. */
export function accentCss({ colour }: Design, scope = ""): string {
  const inks = (ground: string) => ({
    "--twyne-design-accent": legible(colour.accent, ground, 4.5),
    "--twyne-design-link": legible(colour.link, ground, 4.5),
  });
  return [
    cssRule(scope || ":root", inks(DAY)),
    cssRule(`[data-theme="nightpress"] ${scope}`.trim(), inks(NIGHT)),
  ].join("\n");
}

export interface Dressing {
  css: string;
  faces: Face[];
  /** The page settings the sheet is drawn with. */
  drawn: LayoutSettings;
}

/** Null for a piece that never asked for a design: it stays as it always was. */
export function dressing(
  look: ResolvedDesign,
  layout: LayoutSettings,
  own: readonly OwnFace[] = [],
): Dressing | null {
  if (!isAsked(look)) return null;
  const { design } = look;
  const pages = resolvePageSetup(layout).pagination === "paginated";
  // On a drawn sheet the type has its printed size; a scroll is for reading.
  const size = pages ? design.type.size : Math.max(COMFORT, design.type.size);
  const drawn = screenLayout(layout, design);
  const { opening } = design;
  return {
    css: [
      accentCss(design),
      designCss(design, {
        scope: SHEET,
        size: `${size / 12}rem`,
        family: screenStack,
        own,
        inks: SCREEN_INKS,
      }),
      resolveOpeningInitial(drawn).mode === "off"
        ? ""
        : cssRule(`${SHEET} .twyne-illuminated-initial`, {
            color: SCREEN_INKS[opening.initialInk],
            "font-family": screenStack(
              findFace(design.type[opening.initialFace], own),
            ),
          }),
    ].join("\n"),
    faces: [...new Set(ROLES.map((role) => design.type[role]))].map((id) =>
      findFace(id, own),
    ),
    drawn,
  };
}
