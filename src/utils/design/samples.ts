/**
 * Small settings of the writer's own words. Every choice is shown on a passage
 * that has what the choice is about. When the piece has no table or diagram
 * yet, one is made from the piece itself, never from stock text.
 */
import { htmlToTypst } from "../typst/document";
import type { TextFacts } from "./facts";
import type { Changes, Design } from "./model";
import type { PieceFacts, SpecimenWindow } from "./setting";

export type SampleId =
  | "paragraph"
  | "word"
  | "pair"
  | "numerals"
  | "title"
  | "opening"
  | "letterhead"
  | "first"
  | "heading"
  | "page"
  | "heads"
  | "ornament"
  | "break"
  | "quote"
  | "note"
  | "table"
  | "caption"
  | "code"
  | "diagram"
  | "chart"
  | "inks";
/** A cover has a template of its own, so it is no passage of the text. */
export type SlipSample = SampleId | "cover";

export interface Sample {
  source: string;
  /** Null: a whole page of the design's own size. */
  window: SpecimenWindow | null;
  /** Settings that would stand in front of what is being chosen. */
  with: (design: Design) => Changes;
  facts?: Partial<PieceFacts>;
  /** The page to show, when the sample is a whole page. */
  page: number;
}

export interface SamplePiece {
  title: string;
  blocks: readonly Element[];
  text: TextFacts;
}

const words = (element: Element | undefined) =>
  (element?.textContent ?? "").split(/\s+/).filter(Boolean);
const escape = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
const first = (list: readonly string[], count: number) =>
  list
    .slice(0, count)
    .join(" ")
    .replace(/[\s,;:.–—-]+$/, "");

/** A paragraph without notes and pictures, which belong to their own page. */
function plain(element: Element): string {
  const copy = element.cloneNode(true) as Element;
  for (const extra of copy.querySelectorAll(
    "sup[data-type], img, br, [data-typst-source]",
  ))
    extra.remove();
  return copy.outerHTML;
}

/** Nothing that belongs to the first words of a piece. */
const BARE: Changes = {
  "opening.initial": "none",
  "opening.lead": "none",
  "opening.sink": 0,
  "paragraph.lineNumbers": 0,
};
/** An ornament alone on its slip, in the middle whatever the leading is. */
const SORT: Changes = {
  ...BARE,
  "type.size": 11,
  "type.leading": 14,
  "paragraph.style": "indent",
};
const DRESS: Partial<
  Record<SampleId, (design: Design, height: number) => Changes>
> = {
  page: () => ({ "front.title": false, "front.contents": false }),
  heads: () => ({ "front.title": false, "front.contents": false }),
  // The title sinks as far down its slip as it does down the page.
  opening: (design, height) => ({
    "opening.start": "run",
    "opening.sink":
      design.opening.sink * Math.min(1, height / (design.page.height * 0.8)),
  }),
  first: () => ({ "opening.start": "run" }),
  title: () => ({
    ...BARE,
    "opening.number": "",
    "opening.ornament": "none",
    "opening.byline": "",
    "opening.contact": false,
  }),
  // Shown where it is printed most: a small label, and links.
  inks: () => ({
    ...BARE,
    "styles.h3.ink": "accent",
    "styles.h3.above": 0,
    "headings.numbered": "none",
  }),
  break: () => SORT,
  ornament: (design) => ({
    ...SORT,
    "breaks.ornament": design.opening.ornament,
    "breaks.ink": "accent",
  }),
};

/** Clear paper above the first line, in points. */
const TOP: Partial<Record<SampleId, number>> = {
  title: 6,
  inks: 6,
  break: 0,
  ornament: 0,
};

/** The parts of a piece the samples draw on, found once. */
export class Passages {
  readonly title: string;
  readonly paragraphs: Element[];
  readonly headings: Element[];
  private readonly sources = new Map<string, Sample>();

  constructor(private readonly piece: SamplePiece) {
    const { blocks, text } = piece;
    this.title = (text.heading || piece.title || "").trim() || "Untitled";
    const prose = blocks.filter(
      (block) => block.tagName === "P" && words(block).length > 0,
    );
    const long = prose.filter((block) => words(block).length >= 18);
    this.paragraphs = long.length ? long : prose;
    this.headings = blocks.filter((block) => /^H[2-4]$/.test(block.tagName));
  }

  private paragraph(at: number): string {
    const { paragraphs } = this;
    return paragraphs.length
      ? plain(paragraphs[at % paragraphs.length])
      : `<p>${escape(this.title)}</p>`;
  }

  /** What the piece is made of: its headings, or the start of its paragraphs. */
  private outline(): { name: string; words: number }[] {
    const { blocks } = this.piece;
    const parts: { name: string; words: number }[] = [];
    for (const block of blocks) {
      if (/^H[12]$/.test(block.tagName) && words(block).length)
        parts.push({ name: first(words(block), 5), words: 0 });
      else if (parts.length) parts.at(-1)!.words += words(block).length;
    }
    const named = parts.filter((part) => part.words > 0);
    const found =
      named.length > 1
        ? named
        : this.paragraphs.map((paragraph) => ({
            name: `${first(words(paragraph), 3)}…`,
            words: words(paragraph).length,
          }));
    return found.length
      ? found.slice(0, 5)
      : [{ name: this.title, words: this.piece.text.words }];
  }

  private ownTable(): Element | null {
    for (const block of this.piece.blocks) {
      const table =
        block.tagName === "TABLE" ? block : block.querySelector("table");
      if (table) return table;
    }
    return null;
  }

  private table(): string {
    const table = this.ownTable();
    if (table && table.querySelectorAll("tr").length <= 8)
      return table.outerHTML;
    const cell = (tag: string, value: string) =>
      `<${tag}><p>${escape(value)}</p></${tag}>`;
    const rows = this.outline().slice(0, 4);
    const all = rows.reduce((sum, part) => sum + part.words, 0) || 1;
    return `<table><tbody><tr>${["Part", "Words", "Share"].map((name) => cell("th", name)).join("")}</tr>${rows
      .map(
        (part) =>
          `<tr>${cell("td", part.name)}${cell("td", String(part.words))}${cell("td", `${Math.round((100 * part.words) / all)}%`)}</tr>`,
      )
      .join("")}</tbody></table>`;
  }

  /** One row of a table, under or over the words a figure of the piece has. */
  private caption(): string {
    const own = this.piece.blocks
      .flatMap((block) => [block, ...block.querySelectorAll("*")])
      .map((element) =>
        element.tagName === "FIGCAPTION"
          ? element.textContent
          : element.getAttribute("data-table-caption"),
      )
      .find((text) => text?.trim());
    const text = first(
      own ? own.trim().split(/\s+/) : words(this.paragraphs[0]),
      own ? 16 : 8,
    );
    // One line high, so that there is room for the caption beside it.
    const heads = Array.from(
      this.ownTable()?.querySelector("tr")?.children ?? [],
    )
      .map((cell) => words(cell)[0])
      .filter(Boolean);
    const names = this.outline().map(({ name }) =>
      name
        .split(" ")
        .reduce((longest, word) =>
          word.length > longest.length ? word : longest,
        ),
    );
    const cells = (heads.length > 1 ? heads : names).slice(0, 2);
    return `<table data-table-caption="${escape(text || this.title)}"><tbody><tr>${cells
      .map((cell) => `<td><p>${escape(cell)}</p></td>`)
      .join("")}</tr></tbody></table>`;
  }

  private diagram(kind: "flow" | "chart"): string {
    const own = this.piece.blocks
      .map((block) =>
        (block.matches("[data-mermaid-source]")
          ? block
          : block.querySelector("[data-mermaid-source]")
        )?.getAttribute("data-mermaid-source"),
      )
      .find(
        (source) =>
          source &&
          /^\s*(pie|xychart|quadrant|gantt)/m.test(source) ===
            (kind === "chart"),
      );
    const label = (value: string) =>
      first(value.replace(/["[\]{}()|<>;#]/g, "").split(/\s+/), 2);
    const parts = this.outline().slice(0, 4);
    const source =
      own ??
      (kind === "chart"
        ? `pie showData\n${parts.map((part) => `  "${label(part.name)}" : ${Math.max(1, part.words)}`).join("\n")}`
        : `flowchart LR\n  a["${label(parts[0].name)}"] --> b["${label(parts[1]?.name ?? this.title)}"]`);
    return `<div data-type="mermaid-diagram" data-mermaid-source="${escape(source)}"></div>`;
  }

  private code(): string {
    const own = this.piece.blocks.find((block) => block.tagName === "PRE");
    if (own) {
      const copy = own.cloneNode(true) as Element;
      const code = copy.querySelector("code") ?? copy;
      code.textContent = (code.textContent ?? "")
        .split("\n")
        .slice(0, 6)
        .join("\n");
      return copy.outerHTML;
    }
    const { words: count, chapters } = this.piece.text;
    return `<pre><code class="language-json">${escape(
      JSON.stringify({ title: this.title, words: count, chapters }, null, 2),
    )}</code></pre>`;
  }

  /** The start of the piece, about `count` words of it. */
  private start(count: number): string {
    const taken: string[] = [];
    let total = 0;
    const titled = this.piece.text.titled;
    if (!titled) taken.push(`<h1>${escape(this.title)}</h1>`);
    for (const block of this.piece.blocks) {
      if (total >= count) break;
      taken.push(block.outerHTML);
      total += words(block).length;
    }
    // A short piece still has to fill the page it is judged on.
    for (let at = 0; total < count && this.paragraphs.length; at++) {
      const block = this.paragraphs[at % this.paragraphs.length];
      taken.push(plain(block));
      total += Math.max(8, words(block).length);
    }
    return taken.join("");
  }

  private html(id: SampleId): string {
    const title = `<h1>${escape(this.title)}</h1>`;
    const digits = this.paragraphs
      .flatMap((paragraph) =>
        (paragraph.textContent ?? "").split(/(?<=[.!?])\s+/),
      )
      .find((sentence) => /\d{2,}/.test(sentence));
    switch (id) {
      case "paragraph":
        return this.paragraph(1);
      case "word":
        return `<p>${escape(first(words(this.paragraphs[0]), 1) || this.title)}</p>`;
      case "numerals":
        return `<p>${escape(digits ?? `${this.piece.text.words} words`)} 1234567890</p>`;
      case "pair":
        return [1, 2]
          .map((at) => {
            const text = words(this.paragraphs[at % this.paragraphs.length]);
            return `<p>${escape(at === 1 ? text.slice(-16).join(" ") : text.slice(0, 40).join(" "))}</p>`;
          })
          .join("");
      case "title":
        return title;
      case "opening": {
        const { titled, matter } = this.piece.text;
        const own = titled
          ? this.piece.blocks.slice(
              0,
              this.piece.blocks.findIndex((block) => block.tagName === "H1") +
                (matter ? 2 : 1),
            )
          : [];
        return (
          (own.length ? own.map((block) => block.outerHTML).join("") : title) +
          this.paragraph(0) +
          this.paragraph(1)
        );
      }
      case "heading": {
        const own = this.headings[0];
        const name = own
          ? (own.textContent ?? "")
          : first(words(this.paragraphs.at(-1)), 4) || this.title;
        return `<h2>${escape(name)}</h2>${this.paragraph(2)}`;
      }
      case "page":
        return this.start(700);
      case "heads":
        // Running pages only: a page that opens a chapter keeps less.
        return `${title}${Array.from(
          {
            length: Math.ceil(
              1500 /
                Math.max(
                  20,
                  this.paragraphs
                    .slice(0, 8)
                    .reduce((sum, block) => sum + words(block).length, 0),
                ),
            ),
          },
          () => this.paragraphs.slice(0, 8).map(plain).join(""),
        ).join("")}`;
      case "quote": {
        const own = this.piece.blocks.find(
          (block) => block.tagName === "BLOCKQUOTE",
        );
        return (
          this.paragraph(1).replace(
            /^(<p[^>]*>)[\s\S]*?((?:\S+\s+){0,8}\S+<\/p>)$/,
            "$1$2",
          ) +
          (own?.outerHTML ??
            `<blockquote><p>${escape(first(words(this.paragraphs[0]), 16))}</p></blockquote>`)
        );
      }
      case "note":
        return this.paragraph(1).replace(
          /<\/p>$/,
          `<sup data-type="footnote" data-endnote-text="${escape(first(words(this.paragraphs[0]), 14))}."></sup></p>`,
        );
      case "table":
        return this.table();
      case "caption":
        return this.caption();
      case "code":
        return this.code();
      case "diagram":
        return this.diagram("flow");
      case "chart":
        return this.diagram("chart");
      case "inks": {
        const [one = "", two = ""] = [
          this.paragraphs[0],
          this.paragraphs[1],
        ].map((block) => words(block).join(" "));
        const text = `${one} ${two}`.split(/\s+/).filter(Boolean);
        return `<h3>${escape(first(words(this.headings[0]), 3) || first(this.title.split(/\s+/), 3))}</h3><p>${escape(text.slice(0, 7).join(" "))} <a href="https://example.com">${escape(first(text.slice(7, 10), 3) || "a link")}</a> ${escape(text.slice(10, 22).join(" "))}</p>`;
      }
      case "letterhead":
      case "first":
        return this.paragraph(0) + this.paragraph(1);
      case "ornament":
      case "break":
        return '<div data-role="scene-break" data-style="ornament"></div>';
    }
  }

  sample(id: SampleId, width: number, height: number): Sample {
    const key = `${id} ${width} ${height}`;
    const known = this.sources.get(key);
    if (known) return known;
    const whole = id === "page" || id === "heads";
    const narrow = width < 120;
    const side = narrow ? 5 : 10;
    const dress = DRESS[id];
    const made: Sample = {
      source:
        // A heading lies inside a chapter, so its number starts with one.
        (id === "heading" ? "#counter(heading).update(1)\n\n" : "") +
        htmlToTypst(this.html(id)),
      window: whole
        ? null
        : {
            width,
            height,
            margin: [TOP[id] ?? 9, side, 0, side],
            columns: 1,
            ...(id === "letterhead" ? { letterhead: true } : {}),
          },
      with: (design) => (dress ? dress(design, height) : BARE),
      // The words around the title belong to the whole piece.
      facts: {
        titled: true,
        matter: "",
        chapters: this.piece.text.chapters,
        words: this.piece.text.words,
      },
      page: id === "heads" ? 2 : 0,
    };
    this.sources.set(key, made);
    return made;
  }
}
