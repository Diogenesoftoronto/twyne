/** What a design says about itself: the measure, and the colophon. */
import { findFace, type Face } from "./faces";
import { ORNAMENT_LABELS, type PartId } from "./fields";
import { TRIMS, type Design } from "./model";

/** Average characters in a full line of text. */
export function charactersPerLine(
  design: Design,
  own: readonly Face[] = [],
): number {
  const { page, type } = design;
  const measure =
    (page.width -
      page.inside -
      page.outside -
      (page.columns - 1) * page.gutter) /
    page.columns;
  return Math.round(measure / (findFace(type.text, own).width * type.size));
}

/** The comfortable range for reading: narrower columns take shorter lines. */
export function measureVerdict(
  characters: number,
  columns: number,
): "short" | "good" | "long" {
  const [low, high] = columns > 1 ? [30, 60] : [45, 80];
  return characters < low ? "short" : characters > high ? "long" : "good";
}

const PARTS_OF_ONE: Record<string, string> = {
  "0.25": "¼",
  "0.5": "½",
  "0.75": "¾",
};
/** 11.25 as a printer writes it. */
export function printersNumber(value: number): string {
  const whole = Math.floor(value + 0.001);
  const rest = PARTS_OF_ONE[String(Number((value - whole).toFixed(2)))];
  if (rest) return `${whole || ""}${rest}`;
  return String(Number(value.toFixed(2)));
}

const inches = (points: number) => printersNumber(points / 72);

/** "5½ × 8½ in", or millimetres for sheets that are measured in them. */
export function sheetName(design: Design): string {
  const { trim, turned, width, height } = design.page;
  if (trim === "letter" || trim === "a4" || trim === "a5" || trim === "legal")
    return `${TRIMS[trim].label}${turned ? " turned" : ""}`;
  if (trim === "b") return "129 × 198 mm";
  return `${inches(width)} × ${inches(height)} in`;
}

export interface ColophonPhrase {
  text: string;
  /** The drawer that changes it. */
  part?: PartId;
}

const LEADS = {
  none: "",
  words: "the first words in small capitals",
  line: "the first line in small capitals",
};
const INITIALS = {
  none: "",
  plain: "a large first letter",
  illuminated: "a painted first letter",
};

/**
 * The design as the note at the back of a book. Every phrase that names a
 * decision leads to the drawer where it is made.
 */
export function colophon(
  design: Design,
  own: readonly Face[] = [],
): ColophonPhrase[] {
  const { type, page, paragraph, opening, furniture, headings, colour } =
    design;
  const text = findFace(type.text, own);
  const titleRole = design.styles.title.face;
  const title = findFace(type[titleRole], own);
  const out: ColophonPhrase[] = [];
  const say = (words: string, part?: PartId) =>
    out.push({ text: words, ...(part ? { part } : {}) });

  say("Set in ");
  say(
    `${text.label}, ${printersNumber(type.size)} on ${printersNumber(type.leading)} point`,
    "type",
  );
  if (title.id !== text.id) {
    say(", with titles in ");
    say(title.label, "type");
  }
  say(". The page is ");
  say(sheetName(design), "page");
  say(
    `${page.columns > 1 ? `, in ${page.columns === 2 ? "two" : "three"} columns` : ""}, with `,
  );
  say(`${charactersPerLine(design, own)} characters to the line`, "page");
  say(". Paragraphs are ");
  say(
    `${paragraph.style === "indent" ? "indented" : "spaced"}${paragraph.align === "left" ? " and ragged" : ""}`,
    "paragraph",
  );
  say("; ");
  const ways = [
    INITIALS[opening.initial],
    LEADS[opening.lead],
    opening.ornament === "none"
      ? ""
      : `${/^[aeiou]/i.test(ORNAMENT_LABELS[opening.ornament]) ? "an" : opening.ornament === "stars" || opening.ornament === "dots" || opening.ornament === "asterisks" ? "" : "a"} ${ORNAMENT_LABELS[opening.ornament].toLowerCase()} under the title`.trim(),
  ].filter(Boolean);
  say(
    ways.length ? `openings have ${ways.join(" and ")}` : "openings are plain",
    "opening",
  );
  say(". ");
  say(
    furniture.heads
      ? "Running heads"
      : furniture.folios
        ? "Page numbers only"
        : "No running heads",
    "furniture",
  );
  if (headings.numbered !== "none") {
    say(", ");
    say("numbered headings", "headings");
  }
  say(", printed in ");
  say(colour.accent === colour.ink ? "one ink" : "two inks", "colour");
  say(
    colour.printPaper && colour.paper !== "#ffffff"
      ? " on tinted paper."
      : " on white.",
  );
  return out;
}
