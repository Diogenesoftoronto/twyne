import { describe, expect, test } from "bun:test";
import { sanitizeHtml } from "../../../convex/lib/publicationStyle";
import { DEFAULT_LAYOUT } from "../../types";
import type { ExportPayload } from "../exchange";
import { articleDescription } from "../published-metadata";
import type { OwnFace } from "./faces";
import { settled, withChanges, type Changes } from "./model";
import { publishedBody } from "./publish";
import { readingLook } from "./published";
import { findTemplate } from "./templates";
import { standUpDom } from "./test-dom";

await standUpDom();

const title = "The Slow Bell";
const designed = (
  template: string,
  changes: Changes = {},
  own: OwnFace[] = [],
) => ({
  design: settled(withChanges(findTemplate(template)!.design, changes)),
  words: {
    author: "Marian Vale",
    house: "Quay Press",
    lines: ["12 Harbour Row", "marian@example.org"],
  },
  asked: true,
  own,
});
/** What the server keeps of a piece, as a reader's browser gets it. */
const online = async (piece: Partial<ExportPayload>) => {
  const content = sanitizeHtml(
    await publishedBody({ title, html: "", layout: DEFAULT_LAYOUT, ...piece }),
  );
  return { content, look: readingLook({ title, content }) };
};
const essay = `<h1>${title}</h1><p>It rings the hour after the hour.</p><p>Nobody minds.</p>`;
const book = "<h1>Morning</h1><p>One.</p><h1>Evening</h1><p>Two.</p>";

describe("a published piece", () => {
  test("keeps its design after the server has cleaned it", async () => {
    const { look } = await online({
      html: book,
      design: designed("novel", { "colour.accent": "#7a1f1f" }),
    });
    expect(look.designed).toBe(true);
    expect(look.fonts).toContain("EB+Garamond");
    expect(look.css).toContain('font-family: "EB Garamond"');
    expect(look.css).toContain(
      '"Chapter " counter(twyne-chapter, twyne-number)',
    );
    expect(look.ground["--color-vermilion"]).toBe("#7a1f1f");
  });

  test("shows its title once, in whichever place it stands", async () => {
    const own = await online({ html: essay, design: designed("magazine") });
    expect(own.look.titled).toBe(true);
    expect(own.content.match(/<h1/g)).toHaveLength(1);

    const bare = await online({
      html: "<p>It rings the hour after the hour.</p>",
      design: designed("letter"),
    });
    expect(bare.look.titled).toBe(true);
    expect(bare.content).toContain(`>${title}</h1>`);

    const chapters = await online({ html: book, design: designed("novel") });
    expect(chapters.look.titled).toBe(false);
    expect(chapters.content).not.toContain(title);

    const plain = await online({ html: essay });
    expect(plain.look.designed).toBe(false);
    expect(plain.look.css).toContain(
      ".twyne-blog-prose > h1 { display: none; }",
    );
    const other = await online({
      html: essay.replace(title, "Eleven Minutes"),
    });
    expect(other.look.css).not.toContain("> h1 { display: none; }");
  });

  test("names its author once", async () => {
    const signed = await online({ html: essay, design: designed("magazine") });
    expect(signed.look.signed).toBe(true);
    const unsigned = await online({
      html: essay,
      design: designed("magazine", { "opening.byline": "" }),
    });
    expect(unsigned.look.signed).toBe(false);
  });

  test("says nothing the writer did not put in it", async () => {
    const { content } = await online({
      html: essay,
      header: "PRIVATE DRAFT",
      brief: { answers: { goal: "Win the prize" } } as never,
      bibliography: [
        { id: "a", title: "A book nobody should know I read" } as never,
      ],
      marginalia: [
        {
          id: "m",
          personaName: "Ada",
          anchor: "hour",
          feedback: "Cut this.",
        } as never,
      ],
      design: designed("manuscript", {
        "furniture.headLeft": ["Not for release", "", ""],
      }),
    });
    for (const secret of [
      "12 Harbour Row",
      "marian@example.org",
      "PRIVATE DRAFT",
      "Win the prize",
      "nobody should know",
      "Cut this",
      "Not for release",
    ])
      expect(content).not.toContain(secret);
    const letter = await online({ html: essay, design: designed("letter") });
    expect(letter.content).toContain("Quay Press");
    expect(letter.content).not.toContain("12 Harbour Row");
  });

  test("lets a reader go from a number to its note and back", async () => {
    const { content } = await online({
      html: `<p>Slow.<sup data-type="footnote" data-endnote-text="Eleven minutes.">1</sup></p><p>Kept.<sup data-type="endnote" data-endnote-text="Since 1961.">1</sup></p>`,
      design: designed("paper"),
    });
    const page = new window.DOMParser().parseFromString(content, "text/html");
    for (const [kind, words] of [
      ["footnote", "Eleven minutes."],
      ["endnote", "Since 1961."],
    ]) {
      const mark = page.querySelector(`.${kind}-ref a`)!;
      const note = page.querySelector(mark.getAttribute("href")!)!;
      expect(note.textContent).toContain(words);
      expect(mark.getAttribute("title")).toContain(words);
      expect(
        page.querySelector(note.querySelector("a")!.getAttribute("href")!),
      ).toBe(mark.parentElement);
    }
  });

  test("names a shipped face where a House font cannot go along", async () => {
    const face = {
      id: "own:brandon",
      label: "Brandon",
      family: "Brandon",
      kind: "sans",
      note: "",
      files: [],
      cap: 0.7,
      width: 0.5,
      smallCaps: false,
      fallback: "sans-serif",
      own: true,
      data: {},
    } as OwnFace;
    const { content, look } = await online({
      html: essay,
      design: designed("report", { "type.display": face.id }, [face]),
    });
    expect(content).not.toContain("Brandon");
    expect(content).not.toContain("own:");
    expect(look.fonts).toContain("IBM+Plex+Sans");
  });

  test("describes itself in its own words, not in its design's", async () => {
    const { content } = await online({
      html: `<h1>${title}</h1><p>It rings late.</p><h2>One</h2><p>a</p><h2>Two</h2><p>b</p>`,
      design: designed("report"),
    });
    expect(content).toContain("Contents");
    expect(articleDescription({ briefSummary: null, content })).toStartWith(
      `${title} It rings late.`,
    );
  });
});

describe("a design from a stranger", () => {
  const forged = (changes: unknown) => ({
    title,
    content: sanitizeHtml(
      `<div data-twyne-design="${JSON.stringify({ v: 1, changes }).replaceAll("&", "&amp;").replaceAll('"', "&quot;")}"><h1>A</h1><p>b</p><h1>C</h1><p>d</p></div>`,
    ),
  });
  const honest = readingLook(forged({}));

  test("cannot write into the stylesheet", () => {
    for (const changes of [
      { "colour.ink": "red; } body { display: none" },
      { "colour.paper": "url(https://evil.example/x)" },
      { "type.text": 'x"; } body { display: none } a { b: "' },
      { "type.size": "12; } body { display: none" },
      { "styles.title.weight": "400; } body { display: none" },
      { "styles.title.constructor": "body { display: none" },
      { constructor: "body { display: none" },
      { "__proto__.toString": "body { display: none" },
      "body { display: none",
      ["body { display: none"],
    ])
      expect(readingLook(forged(changes))).toEqual(honest);
    expect({}.toString()).toBe("[object Object]");
  });

  test("keeps its words inside their quotation marks", () => {
    for (const words of [
      'x"; } body { display: none } a { content: "',
      "x\n; } body { display: none } a { content: ",
      "x\f; } body { display: none } a { content: ",
      "x\r; } body { display: none } a { content: ",
      "x\\",
      "</style><script>alert(1)</script>",
    ]) {
      const { css } = readingLook(forged({ "opening.number": words }));
      expect(css).not.toContain("<");
      // Take the strings away: what is left is what an honest design says.
      const bare = css.replace(/"(?:[^"\\\n\r\f]|\\.)*"/g, '""');
      expect(bare).not.toContain("body");
      expect(bare).not.toContain("script");
    }
  });

  test("is no design at all when it cannot be read", () => {
    for (const content of [
      '<div data-twyne-design="{"><p>a</p></div>',
      '<div data-twyne-design="null"><p>a</p></div>',
      '<div data-twyne-design="{&quot;v&quot;:2}"><p>a</p></div>',
      '<p>a</p><div data-twyne-design="{&quot;v&quot;:1}"><p>b</p></div>',
    ])
      expect(readingLook({ title, content }).designed).toBe(false);
  });

  test("does not keep the server busy", () => {
    const content = `${'<div data-role="character-cue">Ines</div>'.repeat(5000)}<p>End</p>`;
    const start = performance.now();
    readingLook({ title, content });
    expect(performance.now() - start).toBeLessThan(500);
  });
});

test("the House's dark ground takes its own inks", async () => {
  const { content } = await online({ html: essay, design: designed("report") });
  const look = readingLook({ title, content, theme: "midnight" });
  expect(look.ground).toEqual({});
  expect(look.css).toContain("color: var(--color-ink)");
  expect(look.css).toContain("filter: invert(1)");
});
