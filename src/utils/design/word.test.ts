import { afterAll, describe, expect, test } from "bun:test";
import { strFromU8, unzipSync } from "fflate";
// @ts-expect-error jsdom is intentionally untyped in this project's test harness.
import { JSDOM } from "jsdom";
import { DEFAULT_LAYOUT } from "../../types";
import { exportDocx, importAs } from "../exchange";
import { lockBrowserGlobalsForTestFile } from "../test-browser-globals-lock";
import { settled, withChanges, type Changes } from "./model";
import { findTemplate } from "./templates";
import { buildWord } from "./word";

const release = await lockBrowserGlobalsForTestFile();
const { window } = new JSDOM("", { url: "https://twyne.test/" });
const before = new Map(
  ["DOMParser", "window"].map((name) => [
    name,
    Object.getOwnPropertyDescriptor(globalThis, name),
  ]),
);
Object.defineProperty(globalThis, "DOMParser", {
  configurable: true,
  value: window.DOMParser,
});
Object.defineProperty(globalThis, "window", {
  configurable: true,
  value: window,
});
afterAll(() => {
  for (const [name, descriptor] of before)
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  release();
});

const words = {
  author: "Marian Vale",
  house: "Quay Press",
  lines: ["12 Harbour Row"],
};
const piece = (template: string, html: string, changes: Changes = {}) => ({
  title: "The Slow Bell",
  html,
  layout: DEFAULT_LAYOUT,
  design: {
    design: settled(withChanges(findTemplate(template)!.design, changes)),
    asked: true,
    words,
  },
});
const read = async (blob: Blob) => {
  const files = unzipSync(new Uint8Array(await blob.arrayBuffer()));
  const part = (name: string) =>
    strFromU8(files[`word/${name}.xml`] ?? new Uint8Array());
  return {
    text: part("document"),
    styles: part("styles"),
    settings: part("settings"),
    fonts: part("fontTable"),
    numbering: part("numbering"),
    notes: part("footnotes"),
    ends: part("endnotes"),
    heads: Object.keys(files)
      .filter((name) => /word\/(header|footer)\d+\.xml/.test(name))
      .map((name) => strFromU8(files[name])),
    names: Object.keys(files),
  };
};
const word = (template: string, html: string, changes?: Changes) =>
  buildWord(piece(template, html, changes)).then(read);
const style = (styles: string, id: string) =>
  new RegExp(`<w:style [^>]*w:styleId="${id}".*?</w:style>`).exec(styles)![0];
/** Paragraphs as [style, words]. */
const paragraphs = (xml: string) =>
  [...xml.matchAll(/<w:p>.*?<\/w:p>/g)].map(([p]) => [
    /<w:pStyle w:val="([^"]+)"/.exec(p)?.[1] ?? "",
    [...p.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)]
      .map(([, t]) => t)
      .join(""),
  ]);

const NOVEL =
  '<h1>The Boy</h1><p>He was exact.</p><p>He was <em>slow</em>.</p><div data-role="scene-break" data-style="ornament"></div><p>It rang.</p><h1>The Keeper</h1><p>She wound it.</p>';

describe("a novel", () => {
  test("has its page, its mirrored margins and its chapters", async () => {
    const { text, settings, styles } = await word("novel", NOVEL);
    const { page, type, opening } = piece("novel", "").design.design;
    expect(text).toContain(
      `<w:pgSz w:w="${page.width * 20}" w:h="${page.height * 20}"`,
    );
    expect(text).toContain(`w:left="${Math.round(page.inside * 20)}"`);
    expect(settings).toMatch(
      /<w:settings[^>]*>(<w:displayBackgroundShape\/>)?<w:mirrorMargins\/>/,
    );
    expect(settings).toContain("<w:evenAndOddHeaders/>");
    // One section for each chapter, and the last one closes the body.
    expect(text.match(/<w:sectPr/g)).toHaveLength(2);
    expect(style(styles, "Heading1")).toContain('<w:outlineLvl w:val="0"/>');
    expect(style(styles, "Heading1")).toContain(`w:ascii="EB Garamond"`);
    expect(styles).toContain(`<w:sz w:val="${Math.round(type.size * 2)}"/>`);
    expect(opening.number).toBe("Chapter {One}");
    expect(paragraphs(text).filter(([, said]) => said)).toEqual([
      ["ChapterNumber", "Chapter One"],
      ["Heading1", "The Boy"],
      ["FirstParagraph", "He was exact."],
      ["BodyText", "He was slow."],
      ["SceneBreak", "⁂"],
      ["FirstParagraph", "It rang."],
      ["ChapterNumber", "Chapter Two"],
      ["Heading1", "The Keeper"],
      ["FirstParagraph", "She wound it."],
    ]);
  });

  test("has running heads Word keeps up to date, and none where a chapter opens", async () => {
    const { heads, text } = await word("novel", NOVEL, {
      "furniture.headRight": ["{chapter}", "", "{page}"],
      "furniture.headLeft": ["{page}", "", "{author} / {series}"],
    });
    const all = heads.join("\n");
    expect(all).toContain('w:instr="STYLEREF 1"');
    expect(all).toContain("PAGE");
    // No stray slash for a series the piece has not got.
    expect(all).toContain("Marian Vale");
    expect(all).not.toContain(" / ");
    expect(text.match(/<w:titlePg\/>/g)).toHaveLength(2);
  });

  test("says what stands in for a face Word cannot show from inside a file", async () => {
    const { fonts } = await word("novel", NOVEL);
    expect(fonts).toContain(
      '<w:font w:name="EB Garamond"><w:altName w:val="Garamond"/>',
    );
  });
});

test("a manuscript goes out in standard format, its typewriter face inside", async () => {
  const asked: string[] = [];
  const { text, heads, styles, names } = await buildWord(
    piece("manuscript", `<h1>The Slow Bell</h1><p>${"word ".repeat(1230)}</p>`),
    {
      readFont: async (file) => {
        asked.push(file);
        return new Uint8Array(
          await Bun.file(`src/assets/typst/${file}`).arrayBuffer(),
        );
      },
    },
  ).then(read);
  const [first, second] = paragraphs(text);
  expect(first).toEqual(["Contact", "Marian Vale" + "about 1200 words"]);
  expect(second).toEqual(["Contact", "12 Harbour Row"]);
  expect(heads.join()).toContain("Vale");
  expect(heads.join()).toContain("THE SLOW BELL");
  expect(style(styles, "Normal")).toContain('w:line="480"');
  expect(asked.some((file) => file.includes("CourierPrime-Italic"))).toBe(true);
  expect(names.filter((name) => name.endsWith(".odttf"))).toHaveLength(4);
});

test("notes, tables and numbers are Word's own", async () => {
  const { text, notes, ends, numbering } = await word(
    "report",
    `<h1>Night buses</h1><h2>Waits</h2><p>Long.<sup data-type="footnote" data-endnote-text="In Whitchurch."></sup> Dark.<sup data-type="endnote" data-endnote-text="Twice."></sup></p><h3>By hour</h3><table><caption>Error</caption><tbody><tr><th><p>Year</p></th><th><p>Mean</p></th></tr><tr><td><p>1961</p></td><td><p>10.8</p></td></tr></tbody></table><ol start="3"><li><p>Third</p><ul><li><p>Below</p></li></ul></li></ol>`,
    { "notes.place": "written", "front.title": false, "front.contents": false },
  );
  expect(notes).toContain("In Whitchurch.");
  expect(ends).toContain("Twice.");
  expect(text).toContain("<w:tblHeader/>");
  expect(text).toMatch(/w:instr="SEQ Table/);
  // Figures stand on the right.
  expect(text).toMatch(/<w:jc w:val="(right|end)"\/>(?:(?!<w:p>).)*10\.8/);
  expect(text).not.toMatch(/>1(\.1)?\s*(Waits|By hour)</);
  expect(numbering).toContain('<w:lvlText w:val="%2.%3"/>');
  expect(numbering).toContain('<w:start w:val="3"/>');
});

test("columns begin under a title that crosses them", async () => {
  const { text } = await word(
    "paper",
    `<h1>Clocks</h1><div data-role="abstract">We measured.</div><h2>Method</h2><p>Slowly.</p>`,
  );
  const [first, second] = [...text.matchAll(/<w:sectPr.*?<\/w:sectPr>/g)].map(
    ([s]) => s,
  );
  expect(first).not.toContain("<w:cols");
  expect(second).toContain('w:num="2"');
  expect(second).toContain('<w:type w:val="continuous"/>');
});

test("a piece comes back from Word as it went out", async () => {
  const kicker = '<div data-role="kicker">Fieldwork</div>';
  const html = `<h1>The Slow Bell</h1><div data-role="standfirst">Eleven minutes.</div><h2>What the ledger says</h2><p>Every <strong>Thursday</strong> has a line.</p><div data-role="scene-break" data-style="ornament"></div><blockquote><p>You can.</p></blockquote><ul><li>The watch</li><li>The boy</li></ul><pre>const slow = 11;</pre>`;
  for (const template of ["novel", "report", "manuscript", "magazine", "paper"])
    for (const front of [true, false]) {
      // A title page takes the title with it, so nothing can stand above it.
      const sent = front ? html : kicker + html;
      const blob = await buildWord(
        piece(template, sent, { "front.title": front, "front.contents": true }),
      );
      const back = await importAs(new File([blob], "back.docx"));
      expect([template, back.title]).toEqual([template, "The Slow Bell"]);
      expect(back.html.replace(/<a id="[^"]*"><\/a>/g, "")).toBe(sent);
    }
});

test("a piece nobody designed keeps Word's own look", async () => {
  const blob = await exportDocx({
    title: "Plain",
    html: "<p>One.</p><p>Two.</p>",
  });
  const { text, styles, settings } = await read(blob);
  expect(paragraphs(text)).toEqual([
    ["Title", "Plain"],
    ["FirstParagraph", "One."],
    ["BodyText", "Two."],
  ]);
  expect(styles).not.toContain("Lora");
  expect(settings).not.toContain("mirrorMargins");
});
