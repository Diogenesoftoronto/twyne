import { describe, expect, test } from "bun:test";
import {
  chapterNumber,
  designCss,
  paperCss,
  signsOf,
  type PaperWords,
  type SheetOptions,
} from "./css";
import { cssStack } from "./faces";
import { settled, withChanges, type Changes } from "./model";
import { TEMPLATES, findTemplate } from "./templates";
import { standUpDom } from "./test-dom";

const window = await standUpDom();
const { document } = window;

const design = (template: string, changes: Changes = {}) =>
  settled(withChanges(findTemplate(template)!.design, changes));

/** The words as a browser would dress them. */
function sheet(
  html: string,
  template = "standard",
  changes: Changes = {},
  options: Partial<SheetOptions> = {},
) {
  const css = designCss(design(template, changes), {
    scope: "article",
    size: "1em",
    family: cssStack,
    ...options,
  });
  document.head.innerHTML = `<style>${css}</style>`;
  document.body.innerHTML = `<article>${html}</article>`;
  const above = (selector: string) =>
    parseFloat(
      window.getComputedStyle(document.querySelector(selector)!).marginTop,
    );
  return { css, above };
}

test("chapters are counted in the words and figures a book uses", () => {
  const all = (pattern: string) =>
    [1, 4, 9, 21, 40, 49, 50].map((nth) => chapterNumber(pattern, nth));
  expect(all("Chapter {One}")).toEqual([
    "Chapter One",
    "Chapter Four",
    "Chapter Nine",
    "Chapter Twenty-One",
    "Chapter Forty",
    "Chapter 49",
    "Chapter 50",
  ]);
  expect(all("{I}")).toEqual(["I", "IV", "IX", "XXI", "XL", "XLIX", "50"]);
  expect(all("{one}.")[3]).toBe("twenty-one.");
  expect(all("{1}")[3]).toBe("21");
});

describe("the sheet", () => {
  test("a title stays with its kicker, and a later chapter stands clear", () => {
    const { above } = sheet(
      '<div data-role="kicker">Fieldwork</div><h1 id="one">One</h1><p>x</p><h1 id="two">Two</h1>',
      "novel",
      { "styles.title.above": 0 },
    );
    expect(above("#two")).toBeGreaterThan(above("#one") + 1);
  });

  test("numbers stand in the sheet or in the words, never in both", () => {
    const html = "<h1>Report</h1><h2>Summary</h2>";
    const counted = sheet(html, "report").css;
    expect(counted).toContain("counter(twyne-h2)");
    const written = sheet(html, "report", {}, { numbersInText: true }).css;
    expect(written).not.toMatch(/counter\(/);
  });

  test("the notes under a piece are no section of it", () => {
    const { css } = sheet("<p>x</p>", "report");
    expect(css).toMatch(/\.endnotes h2[^}]*counter-increment: none/);
    expect(css).toMatch(/\.endnotes h2::before[^}]*content: none/);
  });

  test("signs that no typeface is sure to have are named, common ones are not", () => {
    const signs = (changes: Changes) => signsOf(design("novel", changes));
    expect(
      signs({
        "opening.ornament": "fleuron",
        "breaks.ornament": "stars",
        "breaks.end": "",
      }),
    ).toBe("❦✦✦✦");
    expect(
      signs({
        "opening.ornament": "none",
        "breaks.ornament": "asterisks",
        "breaks.end": "",
      }),
    ).toBe("");
  });

  test("every template gives a stylesheet a browser can read to its end", () => {
    for (const { id } of TEMPLATES) {
      const { css } = sheet("<p>x</p>", id);
      const bare = css.replace(/"(?:[^"\\]|\\.)*"/g, '""');
      expect([id, bare.split("{").length]).toEqual([
        id,
        bare.split("}").length,
      ]);
      expect(css).not.toMatch(/undefined|NaN|\[object/);
      // The parser stops at the first rule it cannot read.
      const rules = document.styleSheets[0].cssRules;
      expect(rules[rules.length - 1].cssText.length).toBeGreaterThan(5);
    }
  });
});

describe("the page a browser prints", () => {
  const paper = (changes: Changes, words: Partial<PaperWords> = {}) =>
    paperCss(
      design("novel", {
        "front.title": false,
        "furniture.heads": true,
        "furniture.folios": true,
        ...changes,
      }),
      { title: "The Slow Bell", author: "Marian Vale", ...words },
      { scope: "article", family: cssStack },
    );

  test("facing pages mirror their margins and their heads", () => {
    const css = paper({
      "page.facing": true,
      "page.inside": 60,
      "page.outside": 40,
      "page.top": 50,
      "page.bottom": 70,
    });
    expect(css).toMatch(/:right \{ margin: 50pt 40pt 70pt 60pt;/);
    expect(css).toMatch(/:left \{ margin: 50pt 60pt 70pt 40pt;/);
  });

  test("the first page keeps what an opening keeps", () => {
    const slots: Changes = {
      "furniture.headRight": ["", "{title}", ""],
      "furniture.footRight": ["", "", "{page}"],
    };
    const first = (opening: string) =>
      /@page :first \{(.*)\}/.exec(
        paper({ ...slots, "furniture.opening": opening }),
      )?.[1] ?? "";
    expect(first("all")).toBe("");
    expect(first("folio")).toContain("@top-center { content: none; }");
    expect(first("folio")).not.toContain("@bottom-right");
    expect(first("none")).toContain("@bottom-right { content: none; }");
  });

  test("a head says the title as it is written, and nothing when switched off", () => {
    const slots: Changes = {
      "furniture.headRight": ["{title}", "", "{surname}"],
    };
    const css = paper(slots, { title: 'Bell "and" Clock' });
    expect(css).toContain('@top-left { content: "Bell \\"and\\" Clock"');
    expect(css).toContain('@top-right { content: "Vale"');
    expect(paper({ ...slots, "furniture.heads": false })).not.toContain("Vale");
  });
});
