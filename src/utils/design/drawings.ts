/**
 * Diagrams and equations as pictures, for places that take no drawings: Word,
 * and a published page, whose text may hold plain elements only.
 */
import { findFace, type OwnFace } from "./faces";
import { lightenFont } from "./lighten";
import type { Design } from "./model";
import { dataAddress, fontRule } from "./page-files";
import { drawAs, type PixelBox } from "./pictures";

/** The type size Mermaid draws at. */
const DIAGRAM_PX = 16;

export interface Drawing {
  /** The element of the manuscript that says what is drawn. */
  holder: Element;
  svg: SVGSVGElement;
  /** An equation's source; null for a diagram. */
  latex: string | null;
  /** Shares of the text size. */
  width: number;
  height: number;
}

/** What `drawFigures` has drawn in `root`, at the size its design gives it. */
export function findDrawings(root: Element, design: Design): Drawing[] {
  return Array.from(root.querySelectorAll("svg")).flatMap((svg) => {
    const holder = svg.closest("[data-latex], [data-mermaid-source]");
    if (!holder) return [];
    const latex = holder.getAttribute("data-latex");
    const [, , wide, high] = (svg.getAttribute("viewBox") ?? "")
      .split(/[\s,]+/)
      .map(Number);
    const ex = (name: string) =>
      parseFloat(svg.getAttribute(name) ?? "0") * 0.5;
    const width =
      latex === null
        ? (wide / DIAGRAM_PX) * design.styles.table.size
        : ex("width");
    const height = (latex === null ? 0 : ex("height")) || (width * high) / wide;
    return width > 0 && height > 0
      ? [{ holder, svg, latex, width, height }]
      : [];
  });
}

/** What a diagram says, for a reader who cannot see it. */
export const drawingWords = ({ svg, latex }: Drawing): string =>
  latex ??
  `Diagram: ${[
    ...new Set(
      Array.from(svg.querySelectorAll("text"), (label) =>
        (label.textContent ?? "").replace(/\s+/g, " ").trim(),
      ).filter(Boolean),
    ),
  ].join(", ")}`;

/** A drawing used as a picture sees no typeface but the ones inside it. */
async function typefaces(
  svg: Element,
  design: Design,
  own: readonly OwnFace[],
): Promise<string> {
  const face = findFace(design.type.label, own);
  const letters = new Set(
    [...(svg.textContent ?? "")].map((letter) => letter.codePointAt(0)!),
  );
  const { fetchFont } = await import("./font-files");
  const rules = face.files.map(async (style) => {
    const bytes = lightenFont(
      face.own
        ? (face as OwnFace).data[style.file]
        : await fetchFont(style.file),
      letters,
    );
    return fontRule(
      { face, ...style, letters, bytes },
      `url(${dataAddress("font/sfnt", bytes)})`,
    );
  });
  return (await Promise.all(rules)).join("\n");
}

/** Draw it with exactly this many pixels, in `ink` where it takes its colour from the text. */
export async function pictureOf(
  type: "image/png" | "image/webp",
  { svg }: Drawing,
  size: PixelBox,
  {
    design,
    own,
    ink,
  }: { design: Design; own: readonly OwnFace[]; ink: string },
): Promise<Blob> {
  const copy = svg.cloneNode(true) as SVGSVGElement;
  if (copy.querySelector("text")) {
    const style = copy.ownerDocument.createElementNS(
      "http://www.w3.org/2000/svg",
      "style",
    );
    style.textContent = await typefaces(copy, design, own);
    copy.prepend(style);
  }
  return drawAs(
    type,
    new XMLSerializer().serializeToString(copy).replaceAll("currentColor", ink),
    size,
  );
}
