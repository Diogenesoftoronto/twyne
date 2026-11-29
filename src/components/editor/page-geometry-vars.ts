import {
  DOC_WIDTH_REM,
  resolveMargins,
  resolvePageSetup,
  type LayoutSettings,
} from "../../types";
import { computePageGeometry } from "./pagination-geometry";

/** Root custom properties that size the manuscript canvas for a layout. */
export function pageGeometryVars(
  layout: LayoutSettings,
  rootPx: number,
): { set: Record<string, string>; remove: string[] } {
  if (resolvePageSetup(layout).pagination === "paginated") {
    // The sheet, not the writer's column preference, decides how wide the
    // canvas is. `--doc-width` is a border-box max-width, so it carries the
    // full page — margins included — and the padding carves the text column.
    const g = computePageGeometry(layout, rootPx);
    return {
      set: {
        "--doc-width": `${g.pageW}px`,
        "--doc-pad-left": `${g.marginLeft}px`,
        "--doc-pad-right": `${g.marginRight}px`,
        "--doc-pad-y": `${g.marginTop}px`,
        "--doc-pad-bottom": `${g.marginBottom}px`,
        // Read by the sheet paint and by the `img { max-height }` rule that
        // stops a plate from being taller than the page it sits on.
        "--page-h": `${g.pageH}px`,
        "--page-w": `${g.pageW}px`,
        "--page-gap": `${g.gap}px`,
        "--page-content-h": `${g.contentH}px`,
      },
      remove: [],
    };
  }
  const m = resolveMargins(layout);
  return {
    set: {
      "--doc-width": `${DOC_WIDTH_REM[layout.width]}rem`,
      "--doc-pad-left": `${m.left}rem`,
      "--doc-pad-right": `${m.right}rem`,
      "--doc-pad-y": `${m.top}rem`,
      "--doc-pad-bottom": `${m.bottom}rem`,
    },
    remove: ["--page-h", "--page-w", "--page-gap", "--page-content-h"],
  };
}
