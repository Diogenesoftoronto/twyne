/**
 * The one mermaid configuration every Twyne surface shares: the manuscript,
 * the insert dialog's preview, the proof, the PDF and exported pages.
 *
 * Diagrams take their type, line weight and colours from the piece's design.
 * Concrete values, not CSS vars: mermaid bakes these into SVG attributes where
 * `var()` won't resolve.
 */
import { isGrey, legible, mix } from "../../utils/design/colour";
import { findFace, screenFamily, type Face } from "../../utils/design/faces";
import { STANDARD, settled, type Design } from "../../utils/design/model";
import { contrastRatio } from "../../utils/palette";

let dressed: Design = settled(STANDARD);
let ownFaces: readonly Face[] = [];

/** Type size mermaid draws at. The page scales a diagram so it matches. */
export const DIAGRAM_PX = 16;

/** The ink that reads best over every one of `grounds`. */
function over(grounds: readonly string[], ...inks: string[]): string {
  const worst = (ink: string) =>
    Math.min(...grounds.map((ground) => contrastRatio(ink, ground)));
  return inks.reduce((best, ink) => (worst(ink) > worst(best) ? ink : best));
}

export function mermaidTheme(design: Design, own: readonly Face[] = []) {
  const { colour, figure } = design;
  const face = findFace(design.type.label, own);
  const { ink, paper, secondary, rule } = colour;
  // Boxes are pale and lettered in ink; the colours carry lines and charts.
  const figures = colour.figures.length ? colour.figures : [colour.accent];
  const pale = figures.map((one) => mix(paper, one, isGrey(one) ? 0.12 : 0.16));
  const line = figure.line * (4 / 3);
  const at = <T>(list: readonly T[], index: number) =>
    list[index % list.length];
  const onFigures = over(figures, paper, ink, "#ffffff");
  const several = (count: number, make: (index: number) => object) =>
    Object.assign({}, ...Array.from({ length: count }, (_, i) => make(i)));
  return {
    theme: "base" as const,
    themeVariables: {
      // Printed under its own name, and measured here under ours.
      fontFamily: `"${face.family}", "${screenFamily(face)}", ${face.fallback}`,
      fontSize: `${DIAGRAM_PX}px`,
      background: paper,
      primaryColor: pale[0],
      primaryBorderColor: figures[0],
      primaryTextColor: ink,
      secondaryColor: at(pale, 1),
      secondaryBorderColor: at(figures, 1),
      secondaryTextColor: ink,
      tertiaryColor: at(pale, 2),
      tertiaryBorderColor: at(figures, 2),
      tertiaryTextColor: ink,
      lineColor: ink,
      textColor: ink,
      mainBkg: pale[0],
      nodeBorder: figures[0],
      nodeTextColor: ink,
      clusterBkg: mix(paper, ink, 0.04),
      clusterBorder: secondary,
      titleColor: ink,
      edgeLabelBackground: paper,
      actorBkg: pale[0],
      actorBorder: figures[0],
      actorTextColor: ink,
      actorLineColor: secondary,
      signalColor: ink,
      signalTextColor: ink,
      labelBoxBkgColor: at(pale, 1),
      labelBoxBorderColor: at(figures, 1),
      labelTextColor: ink,
      loopTextColor: ink,
      noteBkgColor: at(pale, 2),
      noteBorderColor: at(figures, 2),
      noteTextColor: ink,
      activationBkgColor: at(pale, 1),
      activationBorderColor: at(figures, 1),
      sectionBkgColor: mix(paper, ink, 0.05),
      altSectionBkgColor: paper,
      sectionBkgColor2: mix(paper, ink, 0.05),
      taskBkgColor: figures[0],
      taskBorderColor: figures[0],
      taskTextColor: over([figures[0]], paper, ink, "#ffffff"),
      taskTextLightColor: over([figures[0]], paper, ink, "#ffffff"),
      taskTextOutsideColor: ink,
      taskTextDarkColor: ink,
      activeTaskBkgColor: at(pale, 1),
      activeTaskBorderColor: at(figures, 1),
      doneTaskBkgColor: mix(paper, ink, 0.12),
      doneTaskBorderColor: secondary,
      critBkgColor: at(pale, 2),
      critBorderColor: at(figures, 2),
      gridColor: rule,
      todayLineColor: colour.accent,
      attributeBackgroundColorOdd: paper,
      attributeBackgroundColorEven: mix(paper, ink, 0.05),
      pieTitleTextSize: `${DIAGRAM_PX * 1.1}px`,
      pieTitleTextColor: ink,
      pieSectionTextSize: `${DIAGRAM_PX * 0.9}px`,
      pieSectionTextColor: onFigures,
      pieLegendTextSize: `${DIAGRAM_PX}px`,
      pieLegendTextColor: ink,
      pieStrokeColor: paper,
      pieStrokeWidth: "2px",
      pieOuterStrokeWidth: "0px",
      pieOpacity: "1",
      quadrant1Fill: pale[0],
      quadrant2Fill: paper,
      quadrant3Fill: mix(paper, ink, 0.05),
      quadrant4Fill: paper,
      quadrantPointFill: figures[0],
      quadrantPointTextFill: ink,
      quadrantXAxisTextFill: ink,
      quadrantYAxisTextFill: ink,
      quadrantInternalBorderStrokeFill: rule,
      quadrantExternalBorderStrokeFill: secondary,
      quadrantTitleFill: ink,
      xyChart: {
        backgroundColor: paper,
        titleColor: ink,
        xAxisLabelColor: ink,
        xAxisTitleColor: secondary,
        xAxisTickColor: secondary,
        xAxisLineColor: secondary,
        yAxisLabelColor: ink,
        yAxisTitleColor: secondary,
        yAxisTickColor: secondary,
        yAxisLineColor: secondary,
        plotColorPalette: figures.join(","),
      },
      ...several(12, (i) => ({
        [`pie${i + 1}`]: at(figures, i),
        [`cScale${i}`]: at(pale, i),
        [`cScaleLabel${i}`]: ink,
        [`cScalePeer${i}`]: at(figures, i),
        [`cScaleInv${i}`]: at(figures, i),
      })),
      ...several(8, (i) => ({
        [`git${i}`]: at(figures, i),
        [`gitBranchLabel${i}`]: over([at(figures, i)], paper, ink, "#ffffff"),
        [`fillType${i}`]: at(pale, i),
      })),
      commitLabelColor: ink,
      commitLabelBackground: paper,
      tagLabelColor: ink,
      tagLabelBackground: at(pale, 1),
      tagLabelBorder: at(figures, 1),
    },
    themeCSS: `
      .edgePath .path, .flowchart-link, .relation, .transition, .messageLine0,
      .messageLine1, .relationshipLine { stroke-width: ${line}px !important; }
      .node rect, .node circle, .node ellipse, .node polygon, .node path,
      .actor, .cluster rect, .note, .entityBox { stroke-width: ${line}px; }
    `,
  };
}

/** Corners are an attribute: not every reader of SVG takes them from CSS. */
function cornered(svg: string, corners: number): string {
  if (!corners) return svg;
  const radius = (corners * 4) / 3;
  return svg.replace(
    /<rect(?=[^>]*class="[^"]*\b(?:label-container|actor|note|task|entityBox)\b)([^>]*?)(\/?)>/g,
    (_, attributes: string, close: string) =>
      `<rect${attributes.replace(/ r[xy]="[^"]*"/g, "")} rx="${radius}" ry="${radius}"${close}>`,
  );
}

let queue: Promise<unknown> = Promise.resolve();
let drawnCount = 0;

export interface DrawOptions {
  design?: Design;
  own?: readonly Face[];
  /** Real SVG text for readers that have no HTML inside a drawing. */
  plainLabels?: boolean;
  id?: string;
}

/** Mermaid itself, set up in the look of the open piece. */
export async function initializeTwyneMermaid() {
  const { default: mermaid } = await import("mermaid");
  mermaid.initialize({
    startOnLoad: false,
    ...mermaidTheme(inRoom(dressed), ownFaces),
  });
  return mermaid;
}

/** Boxes are cut to the width of their words, so the typeface comes first. */
async function readyLabels(design: Design, own: readonly Face[]) {
  if (typeof document === "undefined" || !document.fonts?.load) return;
  const face = findFace(design.type.label, own);
  const { showFace } = await import("../../utils/design/web-faces");
  showFace(face);
  await document.fonts.load(`${DIAGRAM_PX}px "${screenFamily(face)}"`);
}

/**
 * Draw one diagram as standalone SVG, by default in the look of the open piece
 * on the ground of the room. Throws on syntax errors. Mermaid keeps one global
 * configuration, so drawings wait for each other.
 */
export function drawMermaid(
  source: string,
  {
    design = inRoom(dressed),
    own = ownFaces,
    plainLabels = false,
    id,
  }: DrawOptions = {},
): Promise<string> {
  const run = queue.then(async () => {
    const [{ default: mermaid }] = await Promise.all([
      import("mermaid"),
      readyLabels(design, own).catch(() => {}),
    ]);
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      ...mermaidTheme(design, own),
      ...(plainLabels
        ? { htmlLabels: false, flowchart: { htmlLabels: false } }
        : {}),
    });
    const { svg } = await mermaid.render(
      id ?? `twyne-diagram-${++drawnCount}`,
      source,
    );
    return cornered(svg, design.figure.corners);
  });
  queue = run.catch(() => {});
  return run;
}

/* ── On the sheet the writer types on ──────────────────────────────────── */

const ROOM = {
  paper: ["--color-editor-bg", "#fbf6e7"],
  ink: ["--color-ink", "#1f1b16"],
  secondary: ["--color-ink-light", "#4a3f33"],
  rule: ["--color-paper-3", "#ddd0b1"],
} as const;

function roomColours(): Record<keyof typeof ROOM, string> {
  const style =
    typeof document === "undefined"
      ? null
      : getComputedStyle(document.documentElement);
  const read = ([token, usual]: readonly [string, string]) => {
    const value = style?.getPropertyValue(token).trim() ?? "";
    return /^#[0-9a-f]{6}$/i.test(value) ? value : usual;
  };
  return {
    paper: read(ROOM.paper),
    ink: read(ROOM.ink),
    secondary: read(ROOM.secondary),
    rule: read(ROOM.rule),
  };
}

/** `design` with its colours made to be seen in the room, light or dark. */
export function inRoom(design: Design): Design {
  const { colour } = design;
  const room = roomColours();
  const figures = colour.figures.length ? colour.figures : [colour.accent];
  return {
    ...design,
    colour: {
      ...colour,
      ...room,
      accent: legible(colour.accent, room.paper),
      figures: figures.map((one) => legible(one, room.paper, 3)),
    },
  };
}

/** Draw a sheet's diagrams: those not drawn yet, or every one again. */
export async function drawDiagrams(
  sheet: ParentNode,
  again = false,
): Promise<void> {
  const nodes = sheet.querySelectorAll<HTMLElement>(
    `.twyne-mermaid-diagram${again ? "" : ":not([data-processed])"}`,
  );
  await Promise.all(
    Array.from(nodes, async (node) => {
      const source = node.dataset.mermaidSource ?? "";
      node.dataset.processed = "true";
      // Words that cannot be drawn stay in sight as they are.
      const svg = await drawMermaid(source).catch(() => "");
      if (svg && node.isConnected && node.dataset.mermaidSource === source)
        node.innerHTML = svg;
    }),
  );
}

let worn = "";
/** Dress the diagrams of the open sheet; drawn ones change when they have to. */
export function dressDiagrams(design: Design, own: readonly Face[] = []): void {
  dressed = design;
  ownFaces = own;
  const { colour, figure, type } = inRoom(design);
  const next = JSON.stringify([colour, figure, type.label]);
  if (next === worn) return;
  const first = !worn;
  worn = next;
  const sheet = document.querySelector("#twyne-editor-mount");
  // The first drawing waits for the editor, which asks for it itself.
  if (sheet && !(first && !sheet.querySelector("[data-processed]")))
    void drawDiagrams(sheet, true);
}
