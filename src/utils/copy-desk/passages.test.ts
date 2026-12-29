import { describe, expect, test } from "bun:test";
import {
  br,
  code,
  doc,
  endnote,
  heading,
  list,
  marked,
  math,
  p,
  quote,
  rule,
} from "./page.fixture";
import { isPlain, passagesOf } from "./passages";

describe("the manuscript as the corrector reads it", () => {
  const page = doc(
    heading("The Glass Harbour"),
    p("The lamp was ", marked("bold", "out"), endnote(), "."),
    rule(),
    p(),
    quote(p("Nobody crossed.")),
    list("bread", "a lamp"),
    code("let lamp = 0;"),
    p("With ", math(), " and ", marked("code", "git push"), " it holds."),
  );

  test("tells the kinds of passage apart, and leaves code alone", () => {
    expect(passagesOf(page).map(({ sort }) => sort)).toEqual([
      "heading",
      "paragraph",
      "quotation",
      "item",
      "item",
      "paragraph",
    ]);
  });

  test("keeps every character at its place in the document", () => {
    for (const { pos, text, block } of passagesOf(page)) {
      expect(text).toHaveLength(block.content.size);
      // Read back from the document, words are where the passage has them.
      for (const word of text.match(/[a-z]{3,}/gi) ?? []) {
        const at = pos + text.indexOf(word);
        expect(page.textBetween(at, at + word.length)).toBe(word);
      }
    }
  });

  test("a thing in the line is no word, and a note's number is not there", () => {
    const [, lamp, , , , last] = passagesOf(page);
    expect(lamp.text).toBe("The lamp was out\u00AD.");
    expect(last.text).toBe(
      `With \uFFFC and ${"\uFFFC".repeat("git push".length)} it holds.`,
    );
    expect(isPlain("lamp was out")).toBe(true);
    expect(isPlain("out\u00AD.")).toBe(false);
    expect(isPlain("With \uFFFC")).toBe(false);
  });

  test("short lines broken by hand are verse", () => {
    const [verse] = passagesOf(
      doc(p("The lamp was out,", br(), "the boats were in,", br(), "and I")),
    );
    expect(verse.sort).toBe("verse");
    expect(verse.text).toBe("The lamp was out,\nthe boats were in,\nand I");
    const [address] = passagesOf(doc(p("Ruth Vane", br(), "The Low Causeway")));
    expect(address.sort).toBe("paragraph");
  });
});
