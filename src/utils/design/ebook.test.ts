import { describe, expect, mock, test } from "bun:test";
import { strFromU8, unzipSync } from "fflate";
import { readFile } from "node:fs/promises";
import { DEFAULT_LAYOUT } from "../../types";
import { settled, withChanges, type Changes } from "./model";
import { findTemplate } from "./templates";
import { standUpDom } from "./test-dom";

const { DOMParser } = await standUpDom([
  "DOMParser",
  "window",
  "document",
  "Node",
  "Element",
  "XMLSerializer",
]);
// Vite finds the font files; here they come straight from the disk.
mock.module("./font-files", () => ({
  FONT_URLS: new Map(),
  fetchFont: async (file: string) =>
    new Uint8Array(
      await readFile(new URL(`../../assets/typst/${file}`, import.meta.url)),
    ),
}));
const { buildEbook } = await import("./ebook");

const BOOK = [
  '<div data-role="kicker">Part one</div><h1>The Slow Bell</h1><p>It rang at two &amp; nobody came.<sup data-type="endnote" data-endnote-text="Rebuilt twice."></sup></p>',
  "<h2>What the ledger says</h2><p>Every Thursday<br>has a line.</p>",
  "<h1>The Boy</h1><p>A boy took over.</p>",
].join("");

async function book(
  template: string,
  changes: Changes = {},
  html = BOOK,
  cover?: Uint8Array,
) {
  const bytes = await buildEbook(
    {
      title: 'Bells & "Clocks"',
      html,
      layout: DEFAULT_LAYOUT,
      design: {
        design: settled(withChanges(findTemplate(template)!.design, changes)),
        asked: true,
        words: { author: "Marian Vale", lines: ["12 Harbour Row"] },
      },
    },
    { author: "Marian Vale", language: "en" },
    cover,
  );
  const files = unzipSync(bytes);
  const text = (name: string) => strFromU8(files[`book/${name}`]);
  return {
    bytes,
    files,
    text,
    pages: Object.keys(files)
      .filter((name) => /text-\d+\.xhtml$/.test(name))
      .map((name) => name.slice(5)),
  };
}

describe("an e-book", () => {
  test("is packed the way every reader expects", async () => {
    const { bytes, files, text } = await book("novel");
    // The kind of file has to stand first, and unpacked.
    expect(strFromU8(bytes.subarray(30, 58))).toBe(
      "mimetypeapplication/epub+zip",
    );
    expect(strFromU8(files["META-INF/container.xml"])).toContain(
      "book/book.opf",
    );
    const listed = [...text("book.opf").matchAll(/href="([^"]+)"/g)].map(
      ([, name]) => name,
    );
    const packed = Object.keys(files)
      .filter((name) => name.startsWith("book/") && !name.endsWith(".opf"))
      .map((name) => name.slice(5));
    expect([...listed].sort()).toEqual(packed.sort());
    expect(new Set(listed).size).toBe(listed.length);
  });

  test("is well formed in every part, whatever the title holds", async () => {
    const { files, text } = await book("novel", {}, BOOK, new Uint8Array([1]));
    for (const name of Object.keys(files).filter((name) =>
      /\.(xhtml|opf|xml)$/.test(name),
    )) {
      const read = new DOMParser().parseFromString(
        strFromU8(files[name]),
        "application/xml",
      );
      expect([name, read.querySelector("parsererror")]).toEqual([name, null]);
    }
    expect(text("book.opf")).toContain("Bells &amp; &quot;Clocks&quot;");
  });

  test("gives each chapter a file, its kicker with it, and a place in the contents", async () => {
    const { pages, text } = await book("novel");
    expect(pages).toEqual(["text-1.xhtml", "text-2.xhtml"]);
    expect(text("text-1.xhtml")).toContain("Part one");
    const nav = new DOMParser().parseFromString(
      text("nav.xhtml"),
      "application/xml",
    );
    const links = Array.from(nav.querySelectorAll("nav a"), (link: Element) => [
      link.textContent,
      link.getAttribute("href"),
    ]);
    expect(
      links.map(([words]) => words!.replace(/^Chapter \w+ |^\w+ (?=The )/, "")),
    ).toEqual(["The Slow Bell", "What the ledger says", "The Boy", "Notes"]);
    for (const [, href] of links) {
      const [name, id] = href!.split("#");
      expect(text(name)).toContain(`id="${decodeURIComponent(id)}"`);
    }
  });

  test("wears the design, with its typefaces inside", async () => {
    const { files, text } = await book("novel");
    const css = text("style.css");
    const faces = [...css.matchAll(/url\("([^"]+)"\)/g)].map(
      ([, name]) => name,
    );
    expect(faces.length).toBeGreaterThan(1);
    for (const name of faces) expect(files[`book/${name}`]).toBeDefined();
    expect(css).toContain('"EB Garamond"');
    const total = faces.reduce(
      (sum, name) => sum + files[`book/${name}`].length,
      0,
    );
    expect(total).toBeLessThan(2_000_000);
  });

  test("leaves the writer's address and what belongs to paper behind", async () => {
    const { pages, text } = await book("manuscript");
    for (const name of pages) {
      expect(text(name)).not.toContain("Harbour Row");
      expect(text(name)).not.toContain("twyne-title-page");
    }
  });

  test("keeps a note and the way back to it in reach of each other", async () => {
    const { pages, text } = await book("novel");
    const all = pages.map((name) => [name, text(name)] as const);
    const links = all.flatMap(([from, words]) =>
      [...words.matchAll(/href="([^":]*)#([^"]+)"/g)].map(
        ([, to, id]) => [to || from, id] as const,
      ),
    );
    expect(links.length).toBeGreaterThan(1);
    for (const [name, id] of links) expect(text(name)).toContain(`id="${id}"`);
    const whole = all.map(([, words]) => words).join("");
    expect(whole).toMatch(/<a [^>]*epub:type="noteref"[^>]*>¹<\/a>/);
    expect(whole).toMatch(/<li [^>]*epub:type="endnote"/);
  });

  test("a piece of one paragraph is a book too", async () => {
    const { pages, text } = await book("poetry", {}, "<p>One line.</p>");
    expect(pages).toHaveLength(1);
    expect(text("nav.xhtml")).toContain("<li>");
  });
});
