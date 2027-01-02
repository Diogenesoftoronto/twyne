/** Pictures inside a piece: equations, diagrams and the writer's own images. */
import { findFace, type Face } from "../design/faces";
import type { Design } from "../design/model";
import { loadAssets } from "./assets";
import { embedFiles, hasTemplate } from "./program";
import type { TypstAssetBytes } from "./protocol";
import { typstString } from "./string";
import { typstCodeMatches } from "./syntax";

const ATOMS =
  /#twyne-(math|mermaid)\(("(?:[^"\\]|\\.)*")(?:,\s*block:\s*(true|false))?\)/g;
const IMAGES =
  /#twyne-image\(("(?:[^"\\]|\\.)*"),\s*width:\s*([\d.]+)%,\s*alt:\s*("(?:[^"\\]|\\.)*")\)/g;

function decodeString(value: string): string {
  return value
    .slice(1, -1)
    .replace(/\\u\{([\da-f]+)\}|\\([\\"nrt])/gi, (_, hex, escape) =>
      hex
        ? String.fromCodePoint(parseInt(hex, 16))
        : ({ n: "\n", r: "\r", t: "\t" }[escape as string] ?? escape),
    );
}

/** A short name for content, so equal pictures share one file. */
function digest(value: string): string {
  let a = 0x811c9dc5;
  let b = 0x1000193;
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    a = Math.imul(a ^ code, 0x01000193);
    b = Math.imul(b ^ code, 0x85ebca6b);
  }
  return (
    (a >>> 0).toString(36).padStart(7, "0") +
    (b >>> 0).toString(36).padStart(7, "0")
  );
}

let equationEngine:
  | Promise<(latex: string, block: boolean) => string>
  | undefined;
export async function equationSvg(
  latex: string,
  block: boolean,
  ink: string,
): Promise<string> {
  equationEngine ??= Promise.all([
    import("mathjax-full/js/mathjax.js"),
    import("mathjax-full/js/input/tex.js"),
    import("mathjax-full/js/output/svg.js"),
    import("mathjax-full/js/adaptors/liteAdaptor.js"),
    import("mathjax-full/js/handlers/html.js"),
    import("mathjax-full/js/input/tex/AllPackages.js"),
  ]).then(
    ([
      { mathjax },
      { TeX },
      { SVG },
      { liteAdaptor },
      { RegisterHTMLHandler },
      { AllPackages },
    ]) => {
      const adaptor = liteAdaptor();
      RegisterHTMLHandler(adaptor);
      const document = mathjax.document("", {
        InputJax: new TeX({
          packages: AllPackages.filter(
            (name) => !["require", "autoload"].includes(name),
          ),
        }),
        OutputJax: new SVG({ fontCache: "none" }),
      });
      return (source, display) => {
        const output = adaptor.outerHTML(document.convert(source, { display }));
        const svg = output.match(/<svg[\s\S]*<\/svg>/)?.[0];
        if (!svg || output.includes("data-mjx-error"))
          throw new Error(
            "An equation could not be rendered. Check its LaTeX source.",
          );
        return svg;
      };
    },
  );
  // MathJax uses currentColor; an explicit ink keeps the SVG self-contained.
  return (await equationEngine)(latex, block).replaceAll("currentColor", ink);
}

async function diagramSvg(
  source: string,
  design?: Design,
  own: readonly Face[] = [],
): Promise<string> {
  const { drawMermaid } = await import(
    "../../components/editor/mermaid-theme"
  );
  // Typst draws real SVG text, not the browser's HTML labels.
  const svg = await drawMermaid(source, { design, own, plainLabels: true });
  const face = design && findFace(design.type.label, own);
  // Typst files some faces under another name than a stylesheet does.
  return face?.typst
    ? svg
        .replaceAll(`"${face.family}"`, `"${face.typst.family}"`)
        .replace("<svg ", '<svg font-stretch="condensed" ')
    : svg;
}

interface DrawnAtom {
  match: RegExpMatchArray;
  svg: string;
  /** The file's place, made from what was drawn and how. */
  path: string;
}

/** Drawings survive a change of page, but not of ink, type or line weight. */
const drawings = new Map<string, Promise<string>>();
const MAX_DRAWINGS = 200;

function drawn(key: string, draw: () => Promise<string>): Promise<string> {
  let found = drawings.get(key);
  if (!found) {
    found = draw();
    drawings.set(key, found);
    found.catch(() => drawings.delete(key));
    if (drawings.size > MAX_DRAWINGS)
      drawings.delete(drawings.keys().next().value!);
  }
  return found;
}

async function drawAtoms(
  source: string,
  design: Design | undefined,
  signal?: AbortSignal,
  own: readonly Face[] = [],
): Promise<DrawnAtom[]> {
  const atoms: DrawnAtom[] = [];
  const ink = design?.colour.ink ?? "#181818";
  const look = design
    ? digest(
        JSON.stringify([
          design.colour,
          design.figure,
          design.type.label,
          design.styles.caption,
        ]),
      )
    : "";
  // Only explicit Twyne atoms are drawn; arbitrary Typst remains untouched.
  for (const match of typstCodeMatches(source, ATOMS)) {
    signal?.throwIfAborted();
    const content = decodeString(match[2]);
    const block = match[3] === "true";
    const key =
      match[1] === "math"
        ? `equation:${block}:${ink}:${content}`
        : `diagram:${look}:${content}`;
    const svg = await drawn(key, () =>
      match[1] === "math"
        ? equationSvg(content, block, ink)
        : diagramSvg(content, design, own),
    );
    signal?.throwIfAborted();
    atoms.push({ match, svg, path: `/twyne-asset/${digest(key)}.svg` });
  }
  return atoms;
}

/** MathJax measures in ex; half an em each. */
const em = (svg: string, pattern: RegExp, fallback: number) =>
  Number(pattern.exec(svg)?.[1] ?? fallback) / 2;
const mathHeight = (svg: string) =>
  Math.max(0.1, em(svg, /\bheight="([\d.]+)ex"/, 2.4));
const mathDepth = (svg: string) =>
  Math.max(0, em(svg, /vertical-align:\s*-([\d.]+)ex/, 0));

const drawnWidth = (svg: string) =>
  Number(/\bviewBox="[-\d.]+[ ,]+[-\d.]+[ ,]+([\d.]+)/.exec(svg)?.[1] ?? 0);

function replaceAll(
  source: string,
  changes: { match: RegExpMatchArray; to: string }[],
): string {
  return changes.reduceRight(
    (text, { match, to }) =>
      text.slice(0, match.index) +
      to +
      text.slice(match.index! + match[0].length),
    source,
  );
}

/** Draw equations and diagrams into files, and name those files in the source. */
export async function drawTypstAtoms(
  source: string,
  design?: Design,
  signal?: AbortSignal,
  own: readonly Face[] = [],
): Promise<{ source: string; files: TypstAssetBytes[] }> {
  const atoms = await drawAtoms(source, design, signal, own);
  const files = new Map(
    atoms.map(({ path, svg }) => [
      path,
      { path, bytes: new TextEncoder().encode(svg) },
    ]),
  );
  return {
    source: replaceAll(
      source,
      atoms.map(({ match, svg, path }) => ({
        match,
        to:
          match[1] === "math"
            ? `#twyne-equation(${typstString(path)}, height: ${mathHeight(svg)}em, depth: ${mathDepth(svg)}em, display: ${match[3] === "true"}, alt: ${match[2]})`
            : `#twyne-diagram(${typstString(path)}, px: ${drawnWidth(svg)}, alt: ${match[2]})`,
      })),
    ),
    files: [...files.values()],
  };
}

/** Give each of the writer's images one place, however often it is used. */
export function linkImages(source: string): {
  source: string;
  assets: { path: string; url: string }[];
} {
  const assets = new Map<string, { path: string; url: string }>();
  const changes = typstCodeMatches(source, IMAGES).flatMap((match) => {
    const url = decodeString(match[1]);
    if (url.startsWith("/twyne-asset/")) return [];
    const asset = assets.get(url) ?? {
      path: `/twyne-asset/${digest(url)}`,
      url,
    };
    assets.set(url, asset);
    const width = Math.min(100, Math.max(1, Number(match[2])));
    return [
      {
        match,
        to: `#twyne-image(${typstString(asset.path)}, width: ${width}%, alt: ${match[3]})`,
      },
    ];
  });
  return { source: replaceAll(source, changes), assets: [...assets.values()] };
}

/** Mark the places of pictures that are not there, with the reason. */
export function markMissing(
  source: string,
  missing: ReadonlyMap<string, string>,
): string {
  let marked = source;
  for (const [path, why] of missing)
    marked = marked.replaceAll(
      `#twyne-image(${typstString(path)},`,
      `#twyne-image(none, why: ${typstString(why)},`,
    );
  return marked;
}

/** The design a dressed program carries. */
function designIn(source: string): Design | undefined {
  const setting = /^#let twyne-setting = json\(bytes\(("(?:[^"\\]|\\.)*")\)\)$/m.exec(
    source,
  );
  return setting ? JSON.parse(decodeString(setting[1])).design : undefined;
}

/**
 * One self-contained string: every picture travels inside it. The native app
 * and downloaded files use this; the browser hands files to its compiler.
 */
export async function prepareTypstAssets(
  source: string,
  signal: AbortSignal = new AbortController().signal,
  design?: Design,
): Promise<string> {
  if (hasTemplate(source)) {
    const drawing = await drawTypstAtoms(
      source,
      design ?? designIn(source),
      signal,
    );
    const linked = linkImages(drawing.source);
    const images = await loadAssets(linked, signal);
    return embedFiles(linked.source, [...drawing.files, ...images]);
  }
  const atoms = await drawAtoms(source, design, signal);
  source = replaceAll(
    source,
    atoms.map(({ match, svg }) => {
      const block = match[3] === "true" || match[1] === "mermaid";
      const size =
        match[1] === "mermaid" ? "width: 100%" : `height: ${mathHeight(svg)}em`;
      const picture = `image(bytes((${new TextEncoder().encode(svg).join(",")},)), format: "svg", alt: ${match[2]}, ${size})`;
      return {
        match,
        to: block
          ? `#block[#align(center)[#${picture}]]`
          : `#box(baseline: ${mathDepth(svg)}em)[#${picture}]`,
      };
    }),
  );
  const matches = typstCodeMatches(source, IMAGES);
  const images = await loadAssets(
    {
      assets: matches.map((match, index) => ({
        path: `/native-image-${index}`,
        url: decodeString(match[1]),
      })),
    },
    signal,
  );
  return replaceAll(
    source,
    matches.map((match, index) => ({
      match,
      to: `#image(bytes((${images[index].bytes.join(",")},)), width: ${Math.min(100, Math.max(1, Number(match[2])))}%, alt: ${match[3]})`,
    })),
  );
}
