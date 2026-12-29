import { describe, expect, test } from "bun:test";
import { readBlocks, readFacts } from "./facts";
import { settled } from "./model";
import { Passages, type SampleId } from "./samples";
import { findTemplate } from "./templates";
import { standUpDom } from "./test-dom";

await standUpDom(["DOMParser", "Node", "Element", "HTMLElement"]);

const passages = (html: string, title = "Untitled") => {
  const blocks = readBlocks(html);
  return new Passages({ title, blocks, text: readFacts(blocks) });
};
const source = (html: string, id: SampleId, title?: string) =>
  passages(html, title).sample(id, 200, 90).source;

const LONG = `<p>Turret clocks are blunt instruments. A weight falls, a wheel turns, and an escapement lets the wheel go a tooth at a time in 1961.</p>`;
const SECOND = `<p>The county offered to electrify it twice, and both times the parish voted no, after a long evening and with very little said.</p>`;
const PIECE = `<h1>The Slow Bell</h1>${LONG}<h2>What the ledger says</h2>${SECOND}<table data-table-caption="Error at the weekly winding, in minutes"><tbody><tr><th><p>Year of it</p></th><th><p>Mean</p></th><th><p>Worst</p></th></tr><tr><td><p>1961</p></td><td><p>10.8</p></td><td><p>14.2</p></td></tr></tbody></table>`;

describe("samples of a piece", () => {
  test("are in the writer's own words", () => {
    expect(source(PIECE, "title")).toContain("The Slow Bell");
    expect(source(PIECE, "heading")).toContain("What the ledger says");
    expect(source(PIECE, "paragraph")).toContain("The county offered");
    expect(source(PIECE, "table")).toContain("Worst");
    expect(source(PIECE, "numerals")).toContain("1961");
  });

  test("a caption stands beside one short line, or nobody would see it", () => {
    const own = source(PIECE, "caption");
    expect(own).toContain("Error at the weekly winding, in minutes");
    expect(own).toContain("Year");
    expect(own).not.toContain("Year of it");
    expect(own).not.toContain("Worst");
    const none = source(`${LONG}${SECOND}`, "caption");
    expect(none).toContain("Turret clocks are blunt instruments");
  });

  test("a piece of a few words, or of none, still has every sample", () => {
    const ids: SampleId[] = [
      "paragraph",
      "word",
      "numerals",
      "pair",
      "title",
      "opening",
      "heading",
      "page",
      "heads",
      "ornament",
      "break",
      "quote",
      "note",
      "table",
      "caption",
      "code",
      "diagram",
      "chart",
      "inks",
      "letterhead",
      "first",
    ];
    for (const html of ["<p>Bell.</p>", ""])
      for (const id of ids) {
        const made = source(html, id, "The Slow Bell");
        expect([id, made.trim().length > 0]).toEqual([id, true]);
        expect(made).not.toMatch(/undefined|NaN|Infinity/);
      }
  });

  test("a sample is drawn once and kept", () => {
    const piece = passages(PIECE);
    expect(piece.sample("title", 200, 90)).toBe(piece.sample("title", 200, 90));
    expect(piece.sample("title", 201, 90)).not.toBe(
      piece.sample("title", 200, 90),
    );
  });

  test("what stands before the words does not stand before a choice", () => {
    const novel = settled(findTemplate("novel")!.design);
    const { with: dress } = passages(PIECE).sample("title", 200, 90);
    expect(dress(novel)).toMatchObject({
      "opening.sink": 0,
      "opening.initial": "none",
    });
  });
});
