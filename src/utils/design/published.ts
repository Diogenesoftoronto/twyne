/**
 * The look of a published piece. Its text may hold no stylesheet, so a design
 * goes online as data on the element around the text. The reading page checks
 * that data again and makes the stylesheet from it here, on the server too.
 */
import { designCss, type SheetInks } from "./css";
import { cssStack, findFace, type Face, type FaceKind } from "./faces";
import { cleanChanges } from "./fields";
import {
  difference,
  settled,
  STANDARD,
  under,
  withChanges,
  type Changes,
  type Design,
} from "./model";
import {
  matterCss,
  measure,
  paintedCss,
  reading,
  usedFaces,
  webFonts,
} from "./page";

const HOLDER = "data-twyne-design";
/** What only paper shows. A page's source is open, so it stays out of there. */
const PAPER = ["furniture", "cover", "opening.contact"];

/** The attribute that carries a design online. */
export function carryDesign(design: Design): [name: string, value: string] {
  const changes = Object.entries(difference(STANDARD, design)).filter(
    ([path]) => !PAPER.some((part) => under(path, part)),
  );
  const written = JSON.stringify({
    v: 1,
    changes: Object.fromEntries(changes),
  });
  return [
    HOLDER,
    // Whoever looks for the end of the tag must not find one in here.
    written.replace(/</g, "\\u003c").replace(/>/g, "\\u003e"),
  ];
}

const SIGNS: Record<string, string> = {
  quot: '"',
  amp: "&",
  lt: "<",
  gt: ">",
  nbsp: "\u00a0",
};
const CARRIED = new RegExp(`^\\s*<div\\b[^>]*?\\s${HOLDER}="([^"]*)"[^>]*>`);

function readDesign(html: string): Design | null {
  const written = CARRIED.exec(html)?.[1];
  if (!written) return null;
  try {
    const { v, changes } = JSON.parse(
      written.replace(
        /&(\w+);/g,
        (whole, name: string) => SIGNS[name] ?? whole,
      ),
    ) as { v?: unknown; changes?: Changes };
    return v === 1
      ? settled(withChanges(STANDARD, cleanChanges(changes)))
      : null;
  } catch {
    return null;
  }
}

/* ── What the text says itself ─────────────────────────────────────────── */

const plain = (html: string) =>
  html
    .replace(/<[^>]*>/g, "")
    .replace(/&(\w+);/g, (whole, name: string) => SIGNS[name] ?? whole)
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

/** The title a text begins with, when it is the title of the whole piece. */
function ownTitle(html: string): string | null {
  let rest = html.replace(CARRIED, "").trimStart();
  for (;;) {
    const title = /^<h1\b([^>]*)>([\s\S]*?)<\/h1>/.exec(rest);
    if (title)
      return html.split(/<h1\b/).length === 2 ||
        title[1].includes("data-twyne-added")
        ? plain(title[2])
        : null;
    // Words that belong to a title, or a letterhead, may stand before it.
    const block = /^<(header|div|p)\b([^>]*)>/.exec(rest);
    if (!block || !/data-role=|twyne-letterhead/.test(block[2])) return null;
    const end = rest.indexOf(`</${block[1]}>`);
    if (end < 0) return null;
    rest = rest.slice(end + block[1].length + 3).trimStart();
  }
}

/* ── The page ──────────────────────────────────────────────────────────── */

/** The House's ground for its reading pages, which `global.css` paints. */
const THEMED: SheetInks = {
  ink: "var(--color-ink)",
  secondary: "var(--color-ink-light)",
  accent: "var(--color-vermilion)",
  link: "var(--color-vermilion)",
  rule: "var(--color-paper-3)",
  tint: "color-mix(in srgb, var(--color-ink) 8%, transparent)",
};
const UNDRESSED: Changes = {};
/** A piece nobody designed is set in the reading page's own letters. */
const HOUSE_LETTERS: Record<FaceKind, string> = {
  serif: "var(--font-serif)",
  sans: "var(--font-sans)",
  mono: "var(--font-mono)",
  typewriter: "var(--font-typewriter)",
  display: "var(--font-display)",
};

export interface ReadingLook {
  css: string;
  /** Where a reader's browser finds the typefaces. */
  fonts: string;
  /** The colours of the page around the text. */
  ground: Record<string, string>;
  /** Somebody chose this design for the piece. */
  designed: boolean;
  /** The text shows its title, so the page need not. */
  titled: boolean;
  /** The text names its author. */
  signed: boolean;
}

export interface PublishedText {
  title: string;
  content: string;
  theme?: string | null;
}

export function readingLook({
  title,
  content,
  theme,
}: PublishedText): ReadingLook {
  const carried = readDesign(content);
  const design = carried ?? settled(withChanges(STANDARD, UNDRESSED));
  const scope = carried ? `[${HOLDER}]` : ".twyne-blog-prose";
  const themed = theme === "linen" || theme === "midnight";
  const { colour, styles, type } = design;
  const inks = carried && !themed ? colour : THEMED;
  const family = carried ? cssStack : ({ kind }: Face) => HOUSE_LETTERS[kind];
  const chapters = content.split(/<h1\b/).length - 1;
  const own = ownTitle(content);
  const letters = (name: "title" | "furniture", size: number) => {
    const { face, weight, italic, leading, tracking, ink, ...style } =
      styles[name];
    return [
      `font: ${italic ? "italic " : ""}${weight} ${style.size * size}em/${leading} ${family(findFace(type[face]))};`,
      `letter-spacing: ${tracking}em;`,
      style.case === "upper" ? "text-transform: uppercase;" : "",
      style.case === "small" ? "font-variant-caps: small-caps;" : "",
      `text-align: ${styles.title.align === "center" ? "center" : "left"};`,
      `color: ${inks[ink]};`,
    ].join(" ");
  };
  const css = [
    matterCss(design, scope, [], inks),
    designCss(design, {
      scope,
      size: "1em",
      family,
      chapters,
      ...(inks === colour ? {} : { inks }),
    }),
    ...(carried
      ? [
          paintedCss(design, [], inks),
          `.twyne-reading { max-width: calc(${measure(design)}em + 3rem); font-size: ${reading(type.size)}rem; }`,
          `@media (max-width: 40rem) { .twyne-reading { font-size: ${reading(type.size) * 0.95}rem; } }`,
          `.twyne-reading-line { ${letters("furniture", 1)} margin-bottom: 2.4em; }`,
          `.twyne-reading-title { ${letters("title", chapters > 1 ? 1.35 : 1)} margin-bottom: 1.6em; text-wrap: balance; }`,
        ]
      : // The page prints the title above the text already.
        own !== null && own === plain(title)
        ? [`${scope} > h1 { display: none; }`]
        : []),
    // Dark drawings, and marks as pale as a highlighter, on a dark ground.
    ...(theme === "midnight"
      ? [
          `${scope} mark { color: #221d16 !important; }`,
          `${scope} [data-math-display] img { filter: invert(1); }`,
          `${scope} [data-type="mermaid-diagram"] img { box-sizing: border-box; padding: 1em; background: ${colour.paper}; }`,
        ]
      : []),
  ].join("\n");
  return {
    // The words of a design stand in the stylesheet; none may end it.
    css: css.replace(/</g, "\\3c "),
    fonts: carried ? webFonts(usedFaces(design)) : "",
    ground:
      carried && !themed
        ? {
            "--color-paper": colour.paper,
            "--color-paper-3": colour.rule,
            "--color-ink": colour.ink,
            "--color-ink-light": colour.secondary,
            "--color-ink-muted": colour.secondary,
            "--color-vermilion": colour.accent,
          }
        : {},
    designed: carried !== null,
    titled: carried !== null && own !== null,
    signed: /class="[^"]*\btwyne-byline\b/.test(content),
  };
}
