import { describe, expect, test } from "bun:test";
import { EndnoteNode } from "../editor/extensions/endnote-node";
import { collectInlineNotes, convertInlineNote } from "../editor/note-editing";
import { withEditor } from "../editor/test-harness";
import { footnoteCite, type BibEntry } from "../../utils/bibliography";
import { indexReferences, readManuscript } from "./manuscript-index";

const source: BibEntry = {
  id: "trade",
  title: "The Salt Trade",
  folioId: "salt",
  url: "https://example.org/trade",
  accessedAt: 1,
  citationInsertedAt: 2,
};

describe("Apparatus manuscript index", () => {
  test("saved and live notes keep independent numbering and source links", async () => {
    await withEditor(
      {
        content:
          '<p>A<sup data-type="footnote" data-endnote-text="A &amp; B"></sup> and B<sup data-type="endnote" data-endnote-text="Bell" data-source-id="trade"></sup></p>',
        extensions: [EndnoteNode],
      },
      ({ editor }) => {
        const linked = collectInlineNotes(editor.state.doc)[1];
        convertInlineNote(editor, linked.pos, "footnote");
        const { notes, citations } = readManuscript(editor.getHTML());
        expect(notes.map((n) => [n.number, n.text])).toEqual([
          [1, "A & B"],
          [2, "Bell"],
        ]);
        const register = indexReferences(citations, notes, [source]);
        expect(register.links.get("trade")).toMatchObject({
          kind: "footnote",
          number: 2,
        });
        expect(register.isCited(source)).toBe(true);
        expect(indexReferences([], [], [source]).isCited(source)).toBe(false);
      },
    );
  });

  test("a writer's note contributes identifiers without treating the prose as a citation", async () => {
    await withEditor(() => {
      const { notes, citations } = readManuscript(
        '<p>See https://example.org/book</p><p>Next.<sup data-type="footnote" data-endnote-text="Compare (Bell, 1909) at https://example.org/trade/"></sup></p>',
      );
      expect(citations.map((c) => c.text)).toEqual([
        "https://example.org/book",
      ]);
      const register = indexReferences(citations, notes, [source]);
      expect(register.detected.map((c) => c.text)).toEqual([
        "https://example.org/book",
        "https://example.org/trade/",
      ]);
      expect(register.detected[1].metadata?.note).toBe("Footnote 1");
      expect(register.isSaved(register.detected[1])).toBe(true);
      expect(register.links.get("trade")?.number).toBe(1);
    });
  });

  test("recognises the DOI and original URL after a formatter changes the source link", () => {
    const entry = {
      ...source,
      doi: "10.1234/salt",
      lookupUrl: "https://example.org/original",
    };
    const notes = [
      { kind: "footnote" as const, number: 1, text: "See doi:10.1234/salt." },
      { kind: "endnote" as const, number: 1, text: entry.lookupUrl },
    ];
    const register = indexReferences([], notes, [entry]);
    expect(register.detected).toHaveLength(2);
    expect(register.detected.every(register.isSaved)).toBe(true);
    expect(register.links.has(entry.id)).toBe(true);
    const afterRemoval = indexReferences([], notes, []);
    expect(afterRemoval.detected.some(afterRemoval.isSaved)).toBe(false);
  });

  test("ISBN lookups at the same catalogue remain distinct", () => {
    const url = "https://www.worldcat.org/search?q=isbn:0306406152";
    const notes = [
      { kind: "footnote" as const, number: 1, text: "ISBN 0131103628" },
    ];
    const register = indexReferences([], notes, [{ ...source, url }]);
    expect(register.detected[0].type).toBe("isbn");
    expect(register.isSaved(register.detected[0])).toBe(false);
    expect(register.links.has(source.id)).toBe(false);
  });

  test("short citations without author or page are still identifiable", () => {
    expect(footnoteCite(source, "mla")).toBe("(The Salt Trade)");
    expect(footnoteCite({ ...source, author: "Bell, Ana" }, "mla")).toBe(
      "(Bell)",
    );
  });
});
