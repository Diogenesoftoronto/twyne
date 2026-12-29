import { describe, expect, test } from "bun:test";
import { Schema } from "@tiptap/pm/model";
import { makeAnchor, placeAnchor } from "./anchors";
import {
  chapterFromDoc,
  chapterFromHtml,
  offsetOf,
  posOf,
  scenesOf,
  wordsBefore,
} from "./text";

const schema = new Schema({
  nodes: {
    doc: { content: "block+" },
    text: { group: "inline" },
    hardBreak: { group: "inline", inline: true },
    endnote: { group: "inline", inline: true, atom: true },
    paragraph: { group: "block", content: "inline*" },
    heading: {
      group: "block",
      content: "inline*",
      attrs: { level: { default: 1 } },
    },
    blockquote: { group: "block", content: "block+" },
    horizontalRule: { group: "block" },
    sceneBreak: { group: "block", atom: true },
  },
});
const { nodes } = schema;
const p = (...parts: (string | ReturnType<typeof nodes.endnote.create>)[]) =>
  nodes.paragraph.create(
    null,
    parts.map((part) => (typeof part === "string" ? schema.text(part) : part)),
  );

const DOC = nodes.doc.create(null, [
  nodes.heading.create({ level: 1 }, schema.text("The Low Causeway")),
  p("The lamp was ", nodes.endnote.create(), "out."),
  p("Ruth counted ", nodes.hardBreak.create(), "the boats & waited."),
  nodes.paragraph.create(),
  nodes.sceneBreak.create(),
  nodes.blockquote.create(null, [p("“Nobody crossed,” he said.")]),
  p("* * *"),
  p("Morning came."),
]);
const HTML =
  '<h1>The Low Causeway</h1><p>The lamp was <sup data-type="endnote" title="a > b"></sup>out.</p>' +
  "<p>Ruth counted <br>the boats &amp; waited.</p><p></p>" +
  '<div data-role="scene-break" contenteditable="false"></div>' +
  "<blockquote><p>“Nobody crossed,” he said.</p></blockquote><p>* * *</p><p>Morning came.</p>";

describe("reading a chapter", () => {
  test("the live document and its stored HTML give the same text", () => {
    const live = chapterFromDoc("a", "One", DOC);
    const stored = chapterFromHtml("a", "One", HTML);
    expect(stored.text).toBe(live.text);
    expect(stored.blocks.map((b) => [b.kind, b.at])).toEqual(
      live.blocks.map((b) => [b.kind, b.at]),
    );
    expect(live.text).toContain("The lamp was out.\nRuth counted \nthe boats");
  });

  test("offsets and positions lead back to each other across objects", () => {
    const live = chapterFromDoc("a", "One", DOC);
    for (const words of [
      "The lamp",
      "out.",
      "the boats",
      "“Nobody",
      "Morning",
    ]) {
      const at = live.text.indexOf(words);
      const from = posOf(live, at)!;
      const to = posOf(live, at + words.length, true)!;
      expect(DOC.textBetween(from, to)).toBe(words);
      expect(offsetOf(live, from)).toBe(at);
    }
  });

  test("formulas and scripts are not words", () => {
    const { text } = chapterFromHtml(
      "a",
      "",
      '<p>One <span class="twyne-math twyne-math-inline" data-latex="x > y">x > y</span>two</p><script>no()</script>',
    );
    expect(text).toBe("One two");
  });
});

describe("scenes", () => {
  test("rules, starred lines and headings begin a scene", () => {
    const { scenes, parts } = scenesOf([chapterFromDoc("a", "One", DOC)]);
    expect(scenes.map((s) => [s.title, s.opening, s.words])).toEqual([
      [
        "The Low Causeway",
        "The lamp was out. Ruth counted the boats & waited.",
        13,
      ],
      ["", "“Nobody crossed,” he said.", 4],
      ["", "Morning came.", 2],
    ]);
    expect(parts).toEqual([{ title: "One", folio: "a" }]);
  });

  test("a book kept in one folio has a part for each chapter heading", () => {
    const chapter = chapterFromHtml(
      "a",
      "The Book",
      "<h1>The Book</h1><p>By me.</p><h2>One</h2><p>Aa.</p><hr><p>Bb.</p><h2>Two</h2><p>Cc.</p>",
    );
    const { scenes, parts } = scenesOf([chapter]);
    expect(parts.map((part) => part.title)).toEqual(["The Book", "One", "Two"]);
    expect(scenes.map((s) => s.part)).toEqual([0, 1, 1, 2]);
  });

  test("an inked break cuts a scene the text does not", () => {
    const chapter = chapterFromHtml(
      "a",
      "One",
      "<p>Dark fell.</p><p>The next morning it rained.</p>",
    );
    const at = chapter.text.indexOf("The next");
    const note = {
      id: "dawn",
      anchor: makeAnchor("a", chapter.text, at, at + 16),
      starts: true,
    };
    expect(scenesOf([chapter]).scenes).toHaveLength(1);
    expect(scenesOf([chapter], [note]).scenes.map((s) => s.key)).toEqual([
      "a#0",
      "dawn",
    ]);
  });

  test("words are counted by where they begin", () => {
    const chapter = chapterFromHtml("a", "", "<p>one two</p><p>three</p>");
    expect([0, 1, 5, 8, 99].map((at) => wordsBefore(chapter, at))).toEqual([
      0, 1, 2, 2, 3,
    ]);
  });
});

describe("anchors survive editing", () => {
  const page =
    "The hall was cold. A wet umbrella stood in the stand by the door, dripping on the tiles. Nobody owned to it. Later the umbrella was gone.";
  const quote = "A wet umbrella stood in the stand by the door";
  const anchor = makeAnchor(
    "a",
    page,
    page.indexOf(quote),
    page.indexOf(quote) + quote.length,
  );
  const found = (text: string) => {
    const place = placeAnchor(text, anchor);
    return place && [text.slice(place.from, place.to), place.edited];
  };

  test("text added before it", () => {
    expect(found(`A new opening line.\n${page}`)).toEqual([quote, false]);
  });
  test("quotes and dashes set differently", () => {
    const fancy = makeAnchor("a", "He said “no—never” twice.", 8, 18);
    const plain = 'So He said "no-never" twice.';
    const place = placeAnchor(plain, fancy)!;
    expect(plain.slice(place.from, place.to)).toBe('"no-never"');
  });
  test("the passage itself rewritten", () => {
    expect(
      found(
        page.replace(quote, "A black umbrella, still wet, leaned by the door"),
      ),
    ).toEqual(["A black umbrella, still wet, leaned by the door", true]);
  });
  test("the passage and its neighbours rewritten", () => {
    const [words, edited] = found(
      "It was cold in there. A wet black umbrella stood dripping in the stand by the door. No one claimed it.",
    )!;
    expect(edited).toBe(true);
    expect(words).toBe("umbrella stood dripping in the stand by the door");
  });
  test("moved to the end of the chapter", () => {
    expect(found(`${page.replace(`${quote}, `, "")} ${quote}.`)).toEqual([
      quote,
      false,
    ]);
  });
  test("cut: it says so instead of settling on the other umbrella", () => {
    expect(
      found("The hall was cold. Nobody came. Later the umbrella was gone."),
    ).toBeNull();
  });
  test("a short name is held by its neighbours", () => {
    const text = "Ruth sat. Then Ruth stood. Then Ruth left.";
    const second = makeAnchor("a", text, 15, 19);
    const moved = `Ruth came in. ${text}`;
    expect(placeAnchor(moved, second)!.from).toBe(29);
  });
});
