/**
 * What an exported page carries with it, so that it looks the same on a
 * machine that has never heard of Twyne: its typefaces, its diagrams and
 * equations drawn, its marks and ornaments.
 */
import { findFace, type Face, type OwnFace } from "./faces";
import { STANDARD, type Design, type Role } from "./model";
import { usedFaces } from "./page";
import { shrunk } from "./pictures";
import { printDesign, type DesignSource } from "./payload";
import { ELEMENT_SELECTORS, SIGN_FAMILY, signsOf } from "./css";
import { lightenFont, packFont } from "./lighten";

const base64 = (bytes: Uint8Array): string => {
  let binary = "";
  for (let at = 0; at < bytes.length; at += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(binary);
};
export const dataAddress = (type: string, bytes: Uint8Array) =>
  `data:${type};base64,${base64(bytes)}`;

/* ── Figures ───────────────────────────────────────────────────────────── */

const FIGURES =
  '[data-type="mermaid-diagram"][data-mermaid-source], [data-math-display][data-latex]';

/** Draw the diagrams and equations a page holds as source. */
export async function drawFigures(
  root: Element,
  design: Design = STANDARD,
  own: readonly OwnFace[] = [],
): Promise<void> {
  for (const figure of root.querySelectorAll(FIGURES)) {
    const latex = figure.getAttribute("data-latex");
    const source = latex ?? figure.getAttribute("data-mermaid-source") ?? "";
    if (!source.trim()) continue;
    let svg: string;
    try {
      svg =
        latex === null
          ? await import("../../components/editor/mermaid-theme").then(
              ({ drawMermaid }) =>
                drawMermaid(source, { design, own, plainLabels: true }),
            )
          : await import("../typst/render-assets").then(({ equationSvg }) =>
              equationSvg(
                source,
                figure.getAttribute("data-math-display") === "block",
                "currentColor",
              ),
            );
    } catch {
      // A drawing with a mistake in it stays readable as its source.
      continue;
    }
    figure.innerHTML = svg;
    const drawing = figure.querySelector("svg");
    drawing?.setAttribute("role", "img");
    if (latex) drawing?.setAttribute("aria-label", latex);
  }
}

/* ── Pictures ──────────────────────────────────────────────────────────── */

/** The painted letters are large pictures, and an inch high on paper. */
const LETTER = 640;

export async function embedPicture(image: HTMLImageElement): Promise<void> {
  const address = image.getAttribute("src") ?? "";
  const url = new URL(address, location.href);
  // Pictures from elsewhere stay where they are.
  if (url.protocol !== "blob:" && url.origin !== location.origin) return;
  const response = await fetch(url);
  if (!response.ok) return;
  const whole = await response.blob();
  if (!whole.type.startsWith("image/")) return;
  const letter = image.classList.contains("export-initial-artwork");
  const file = letter ? await shrunk(whole, LETTER) : whole;
  image.src = dataAddress(
    file.type.split(";")[0],
    new Uint8Array(await file.arrayBuffer()),
  );
  if (letter) image.parentElement?.classList.add("is-illuminated");
}

/* ── Typefaces ─────────────────────────────────────────────────────────── */

export interface PageFont {
  face: Face;
  file: string;
  weight: number;
  italic: boolean;
  /** The letters the page uses, and the only ones with outlines. */
  letters: ReadonlySet<number>;
  bytes: Uint8Array;
}

/** The files a page needs: the styles it uses, slanted and bold where it is. */
export async function pageFonts(
  root: Element,
  design: Design,
  own: readonly OwnFace[],
  words: string,
): Promise<PageFont[]> {
  const faces = new Map(usedFaces(design, own).map((face) => [face.id, face]));
  const wanted = new Map<string, Omit<PageFont, "bytes" | "letters">>();
  const want = (role: Role, weight: number, italic: boolean) => {
    const face = faces.get(design.type[role])!;
    const same = face.files.filter((file) => file.italic === italic);
    const [best] = [...(same.length ? same : face.files)].sort(
      (a, b) => Math.abs(a.weight - weight) - Math.abs(b.weight - weight),
    );
    if (best) wanted.set(best.file, { face, ...best });
  };
  const slanted = root.querySelector("em, i") !== null;
  const bold = root.querySelector("strong, b, th") !== null;
  const add = (role: Role, weight: number, italic: boolean) => {
    want(role, weight, italic);
    if (slanted) want(role, weight, !italic);
    if (bold) want(role, 700, italic);
  };
  add("text", 400, false);
  if (root.querySelector("code, pre")) add("mono", 400, false);
  for (const [element, style] of Object.entries(design.styles)) {
    const selector =
      ELEMENT_SELECTORS[element as keyof typeof ELEMENT_SELECTORS];
    if (selector && !root.querySelector(selector)) continue;
    add(style.face, style.weight, style.italic);
  }
  const letters = new Set(BASICS);
  for (const letter of words + words.toUpperCase())
    letters.add(letter.codePointAt(0)!);
  const { fetchFont } = await import("./font-files");
  const fonts = [...wanted.values()].map(async (font) => ({
    ...font,
    letters,
    bytes: lightenFont(
      font.face.own
        ? (font.face as OwnFace).data[font.file]
        : await fetchFont(font.file),
      letters,
    ),
  }));
  const signs = signsOf(design);
  if (signs) {
    const letters = new Set([...signs].map((sign) => sign.codePointAt(0)!));
    const file = signs.includes("⁂")
      ? "LibertinusSerif-Regular.otf"
      : "DejaVuSansMono.ttf";
    fonts.push(
      fetchFont(file).then((bytes) => ({
        face: { ...findFace(design.type.text, own), family: SIGN_FAMILY },
        file,
        weight: 400,
        italic: false,
        letters,
        bytes: lightenFont(bytes, letters),
      })),
    );
  }
  return Promise.all(fonts);
}

/** Letters a browser puts in by itself, and those a reader may type later. */
const BASICS = [
  ...Array.from({ length: 95 }, (_, at) => at + 32),
  0xa0,
  0xad,
  0x2010,
  0x2011,
  0x2013,
  0x2014,
  0x2018,
  0x2019,
  0x201c,
  0x201d,
  0x2022,
  0x2026,
];

/** The other letters come from the next face in line, not out as nothing. */
function ranges(letters: Iterable<number>): string {
  const sorted = [...letters].sort((a, b) => a - b);
  const found: [number, number][] = [];
  for (const letter of sorted) {
    const last = found.at(-1);
    if (last && letter === last[1] + 1) last[1] = letter;
    else found.push([letter, letter]);
  }
  return found
    .map(([from, to]) =>
      from === to
        ? `U+${from.toString(16)}`
        : `U+${from.toString(16)}-${to.toString(16)}`,
    )
    .join(", ");
}

export const fontRule = (
  { face, weight, italic, letters }: PageFont,
  source: string,
) =>
  `@font-face { font-family: "${face.family}"; font-style: ${italic ? "italic" : "normal"}; font-weight: ${weight}; src: ${source}; unicode-range: ${ranges(letters)}; }`;

/** `html` is a page from `exportHtml`, made from the same `source`. */
export async function completePage(
  html: string,
  source: DesignSource,
): Promise<string> {
  const page = new DOMParser().parseFromString(html, "text/html");
  const print = printDesign(source);
  const { design, own = [], asked } = print;
  if (!asked && !page.querySelector(FIGURES)) return html;
  const article = page.querySelector("article")!;
  await drawFigures(article, design, own);
  if (asked) {
    await Promise.all(
      Array.from(page.images, (image) => embedPicture(image).catch(() => {})),
    );
    const fonts = await pageFonts(
      article,
      design,
      own,
      `${article.textContent}${page.querySelector("style")?.textContent}`,
    );
    const style = page.createElement("style");
    style.textContent = fonts
      .map((font) =>
        fontRule(
          font,
          `url(${dataAddress("font/woff", packFont(font.bytes))}) format("woff")`,
        ),
      )
      .join("\n");
    page.querySelector("link[data-twyne-faces]")?.remove();
    page.head.append(style);
  }
  return `<!DOCTYPE html>\n${page.documentElement.outerHTML}`;
}
