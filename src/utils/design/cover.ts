/**
 * The arithmetic of a cover: how thick the book is, how large the sheet that
 * wraps it, and the bars that name it to a till.
 */
import { contrastRatio } from "../palette";
import { legible } from "./colour";
import type { CoverWords } from "./livery";
import type { Design } from "./model";

const INCH = 72;
/** What a printer trims off, and how far words keep from the cut. */
export const BLEED = 0.125 * INCH;

/* ── Paper and spine ───────────────────────────────────────────────────── */

export interface Stock {
  id: string;
  label: string;
  /** Inches that one page adds to the spine. */
  page: number;
}

/** Papers of the largest print-on-demand house, with its own figures. */
export const STOCKS: readonly Stock[] = [
  { id: "cream", label: "Cream, black ink", page: 0.0025 },
  { id: "white", label: "White, black ink", page: 0.002252 },
  { id: "colour", label: "White, premium colour", page: 0.002347 },
];

/** A width the writer's printer gave: "mm:12.5". */
const OWN_WIDTH = /^mm:(\d+(?:\.\d+)?)$/;
export const ownSpine = (stock: string | undefined): number | null => {
  const width = Number(OWN_WIDTH.exec(stock ?? "")?.[1]);
  return width > 0 && width <= 100 ? width : null;
};

/** Pages a binder binds: both sides of every leaf. */
export const boundPages = (pages: number) =>
  Math.max(2, 2 * Math.ceil(pages / 2));

/** The width of the spine in points. */
export function spineWidth(pages: number, stock: string | undefined): number {
  const own = ownSpine(stock);
  if (own) return (own / 25.4) * INCH;
  const { page } = STOCKS.find(({ id }) => id === stock) ?? STOCKS[0];
  return boundPages(pages) * page * INCH;
}

/** Printers ask for this before they let words onto a spine. */
export const SPINE_WORDS_FROM = 80;
/** Narrower than this, no words stand on it. */
const NARROW = 0.17 * INCH;
export const takesSpineWords = (pages: number, stock: string | undefined) =>
  spineWidth(pages, stock) >= NARROW &&
  (ownSpine(stock) !== null || boundPages(pages) >= SPINE_WORDS_FROM);

/* ── ISBN and barcode ──────────────────────────────────────────────────── */

const checkDigit = (twelve: string) =>
  String(
    (10 -
      ([...twelve].reduce(
        (sum, digit, at) => sum + Number(digit) * (at % 2 ? 3 : 1),
        0,
      ) %
        10)) %
      10,
  );

export interface Isbn {
  /** Thirteen digits. */
  digits: string;
  /** As the writer groups it. */
  text: string;
}

/** Read an ISBN of ten or thirteen digits, or say what is wrong with it. */
export function readIsbn(typed: string): Isbn | { fault: string } | null {
  const text = typed.replace(/^\s*(?:ISBN(?:-1[03])?:?)?\s*/i, "").trim();
  if (!text) return null;
  const digits = text.replace(/[\s‐‑–-]/g, "").toUpperCase();
  if (/^\d{9}[\dX]$/.test(digits)) {
    const sum = [...digits].reduce(
      (total, digit, at) =>
        total + (digit === "X" ? 10 : Number(digit)) * (10 - at),
      0,
    );
    if (sum % 11)
      return { fault: "The last digit does not match. One digit is wrong." };
    const twelve = `978${digits.slice(0, 9)}`;
    const whole = twelve + checkDigit(twelve);
    const groups = text.split(/[\s‐‑–-]+/);
    return {
      digits: whole,
      text:
        groups.length === 4
          ? ["978", ...groups.slice(0, 3), whole[12]].join("-")
          : whole,
    };
  }
  if (!/^\d+$/.test(digits)) return { fault: "An ISBN has only digits." };
  if (digits.length !== 13)
    return { fault: `An ISBN has 13 digits. This one has ${digits.length}.` };
  if (!/^97[89]/.test(digits))
    return { fault: "An ISBN begins with 978 or 979." };
  if (checkDigit(digits.slice(0, 12)) !== digits[12])
    return { fault: "The last digit does not match. One digit is wrong." };
  return { digits, text: text.replace(/[\s‐‑–]+/g, "-") };
}

const LEFT = [
  "0001101",
  "0011001",
  "0010011",
  "0111101",
  "0100011",
  "0110001",
  "0101111",
  "0111011",
  "0110111",
  "0001011",
];
/** Which of the first six digits are written the other way round. */
const PARITY = [
  "LLLLLL",
  "LLGLGG",
  "LLGGLG",
  "LLGGGL",
  "LGLLGG",
  "LGGLLG",
  "LGGGLL",
  "LGLGLG",
  "LGLGGL",
  "LGGLGL",
];
const flipped = (bars: string) =>
  bars.replace(/[01]/g, (bar) => (bar === "1" ? "0" : "1"));
const reversed = (bars: string) => [...bars].reverse().join("");

/** The 95 places of an EAN-13, a bar for every 1. */
export function ean13(digits: string): string {
  const parity = PARITY[Number(digits[0])];
  const left = [...digits.slice(1, 7)].map((digit, at) => {
    const bars = LEFT[Number(digit)];
    return parity[at] === "L" ? bars : reversed(flipped(bars));
  });
  const right = [...digits.slice(7)].map((digit) =>
    flipped(LEFT[Number(digit)]),
  );
  return `101${left.join("")}01010${right.join("")}101`;
}

/* ── The sheet ─────────────────────────────────────────────────────────── */

/** The whole sheet, the front as it is cut, or the front as shops show it. */
export type CoverPart = "wrap" | "front" | "shop";

export interface CoverSheet {
  part: CoverPart;
  /** The size of the closed book, in points. */
  width: number;
  height: number;
  spine: number;
  bleed: number;
  /** Lines that show the printer where to cut and fold. */
  marks: boolean;
  /** Room around the bleed for those lines. */
  slug: number;
  /** Whether the spine takes words. */
  words: boolean;
  pages: number;
}

/** The picture shops ask for, in pixels. It is taller than most books. */
export const SHOP_PICTURE = { width: 1600, height: 2560 };

export function coverSheet(
  { page }: Design,
  pages: number,
  stock: string | undefined,
  part: CoverPart,
  marks = false,
): CoverSheet {
  if (part !== "wrap")
    return {
      part,
      width: page.width,
      height:
        part === "front"
          ? page.height
          : (page.width * SHOP_PICTURE.height) / SHOP_PICTURE.width,
      spine: 0,
      bleed: 0,
      marks: false,
      slug: 0,
      words: false,
      pages,
    };
  return {
    part,
    width: page.width,
    height: page.height,
    spine: spineWidth(pages, stock),
    bleed: BLEED,
    marks,
    slug: marks ? 0.3 * INCH : 0,
    words: takesSpineWords(pages, stock),
    pages,
  };
}

/** The whole sheet of paper, in points. */
export const sheetSize = ({
  part,
  width,
  height,
  spine,
  bleed,
  slug,
}: CoverSheet) => ({
  width: (part === "wrap" ? 2 * width + spine : width) + 2 * (bleed + slug),
  height: height + 2 * (bleed + slug),
});

/* ── Colours ───────────────────────────────────────────────────────────── */

/** The colours a cover is printed in, with one for words on the accent. */
export function coverInks({ cover }: Design) {
  const { ground, ink, accent } = cover;
  const best = [ink, ground, "#ffffff", "#141414"].find(
    (colour) => contrastRatio(colour, accent) >= 4.5,
  );
  return { ground, ink, accent, on: best ?? legible(ink, accent, 4.5) };
}

/** Pixels to the inch of a picture that covers `width` by `height` points. */
export const pictureDensity = (
  picture: { width: number; height: number },
  width: number,
  height: number,
) => Math.min(picture.width / (width / INCH), picture.height / (height / INCH));

export const coverTitle = (words: CoverWords | undefined, title: string) =>
  words?.title?.trim() || title;
