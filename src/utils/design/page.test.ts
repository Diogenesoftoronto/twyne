import { describe, expect, test } from "bun:test";
import { removePrintedOrnaments } from "../print-ornaments";
import { settled, withChanges, type Changes } from "./model";
import { designedPage, dressPiece, webFonts, usedFaces } from "./page";
import { NO_FACTS, type PieceFacts } from "./setting";
import { findTemplate } from "./templates";
import { standUpDom } from "./test-dom";

const { document } = await standUpDom();

const design = (template: string, changes: Changes = {}) =>
  settled(withChanges(findTemplate(template)!.design, changes));
const PLAIN: Changes = {
  "front.title": false,
  "front.contents": false,
  "letterhead.place": "none",
  "opening.contact": false,
  "opening.byline": "",
  "opening.lead": "none",
  "breaks.end": "",
};

function dressed(
  html: string,
  changes: Changes = {},
  facts: Partial<PieceFacts> = {},
  logo?: string,
): HTMLElement {
  const root = document.createElement("article");
  root.innerHTML = html;
  dressPiece(
    root,
    design("standard", { ...PLAIN, ...changes }),
    { ...NO_FACTS, ...facts },
    { logo },
  );
  return root;
}
const added = (root: Element) =>
  Array.from(root.querySelectorAll("[data-twyne-added]"));

describe("what a stylesheet cannot do for a piece", () => {
  test("columns of figures line up, and names, dates in words and the first column do not", () => {
    const row = (tag: string, ...cells: string[]) =>
      `<tr>${cells.map((cell) => `<${tag}>${cell}</${tag}>`).join("")}</tr>`;
    const root = dressed(
      `<table>${row("th", "Year", "Mean", "Cost", "Remark")}${row("td", "1961", "10.8 min", "£1,200", "New rope")}${row("td", "1974", "−11.1", "$900.50", "12 votes")}</table>`,
      { "table.lineUp": true },
    );
    expect(
      Array.from(root.querySelectorAll("tr:nth-child(2) > *"), (cell) =>
        cell.hasAttribute("data-figures"),
      ),
    ).toEqual([false, true, true, false]);
    // The heading goes with its column.
    expect(root.querySelectorAll("th[data-figures]")).toHaveLength(2);
  });

  test("a table with joined cells has no columns to line up", () => {
    const root = dressed(
      `<table><tr><td colspan="2">1961</td></tr><tr><td>1</td><td>2</td></tr></table>`,
      { "table.lineUp": true },
    );
    expect(root.querySelector("[data-figures]")).toBeNull();
  });

  test("the opening words are marked through whatever marks they carry", () => {
    const root = dressed(
      "<h1>Bell</h1><p>The <em>first thing</em> a visitor notices.</p><p>Not this.</p>",
      { "opening.lead": "words" },
    );
    const lead = Array.from(root.querySelectorAll(".twyne-lead"));
    expect(lead.map((span) => span.textContent!.trim())).toEqual([
      "The",
      "first thing",
      "a",
    ]);
    expect(root.querySelector("em .twyne-lead")).not.toBeNull();
    expect(root.textContent).toBe(
      "BellThe first thing a visitor notices.Not this.",
    );
  });

  test("each line of verse can hang, and prose in the same piece is left alone", () => {
    const root = dressed("<p>One<br>Two, a long one</p><p>Prose.</p>", {
      "paragraph.verse": true,
    });
    expect(
      Array.from(
        root.querySelectorAll(".twyne-verse"),
        (line) => line.textContent,
      ),
    ).toEqual(["One", "Two, a long one"]);
    expect(root.lastElementChild!.innerHTML).toBe("Prose.");
  });

  test("the contents name every section with its number, and lead there", () => {
    const root = dressed(
      "<h1>Report</h1><p>x</p><h2>Summary</h2><p>x</p><h3>Costs</h3><p>x</p><h2 id='mine'>Sources</h2>",
      { "front.contents": true, "headings.numbered": "sections" },
    );
    const links = Array.from(
      root.querySelectorAll<HTMLAnchorElement>(".twyne-contents a"),
    );
    expect(links.map((link) => link.textContent)).toEqual([
      "1\u2002Summary",
      "1.1\u2002Costs",
      "2\u2002Sources",
    ]);
    for (const link of links)
      expect(root.querySelector(link.getAttribute("href")!)).not.toBeNull();
    expect(links[2].getAttribute("href")).toBe("#mine");
    // One piece: they follow its title.
    expect(root.querySelector("h1 + .twyne-contents")).not.toBeNull();
  });

  test("a name, an address and a mark come from the writer's House, never made up", () => {
    const wants: Changes = {
      "opening.byline": "by {author}",
      "opening.contact": true,
      "letterhead.place": "left",
    };
    const facts = {
      author: "Marian Vale",
      house: "Quay Press",
      lines: ["12 Harbour Row"],
      words: 2344,
    };
    const root = dressed(
      "<h1>Bell</h1><p>x</p>",
      wants,
      facts,
      "data:image/png;base64,AA==",
    );
    expect(root.querySelector("h1 + .twyne-byline")!.textContent).toBe(
      "by Marian Vale",
    );
    expect(root.querySelector(".twyne-contact")!.textContent).toContain(
      "about 2300 words",
    );
    expect(
      root.querySelector(".twyne-letterhead img")!.getAttribute("alt"),
    ).toBe("Quay Press");
    const bare = dressed("<h1>Bell</h1><p>x</p>", wants);
    expect(bare.querySelector(".twyne-byline, .twyne-letterhead")).toBeNull();
  });

  test("everything it adds goes again when the page is brought back", () => {
    const html =
      '<div data-role="kicker">Fieldwork</div><h1>Bell</h1><p>The <em>first</em> thing a visitor notices.</p><h2>Two</h2><p>x</p>';
    const root = dressed(
      html,
      {
        "front.title": true,
        "front.contents": true,
        "opening.byline": "by {author}",
        "opening.contact": true,
        "opening.lead": "words",
        "letterhead.place": "center",
        "breaks.end": "square",
      },
      { title: "Bell", author: "Marian Vale", house: "Quay Press", words: 9 },
    );
    expect(added(root).length).toBeGreaterThan(5);
    removePrintedOrnaments(root);
    expect(added(root)).toEqual([]);
    expect(root.querySelector(".twyne-lead")).toBeNull();
    expect(root.textContent).toBe(
      "FieldworkBellThe first thing a visitor notices.Twox",
    );
  });
});

describe("a piece as a page of its own", () => {
  const page = (template: string, changes: Changes = {}, words = {}) =>
    designedPage(
      {
        title: "The Slow Bell",
        html: "",
        header: "",
        footer: "",
      },
      {
        design: design(template, changes),
        words: { author: "Marian Vale", house: "Quay Press", ...words },
        asked: true,
      },
      {
        title: 'Bell & "Clock" </title><script>',
        html: "<h1>The Slow Bell</h1><p>It rang.</p>",
        apparatus: "",
        comments: false,
      },
    );

  test("the title cannot end its own tag, and a plain page runs no script", () => {
    const html = page("novel");
    expect(html).toContain(
      "<title>Bell &amp; &quot;Clock&quot; &lt;/title&gt;&lt;script&gt;</title>",
    );
    expect(html).not.toContain("<script");
    // The importer finds the piece by this tag, and only in this form.
    expect(html).toContain("<article>\n");
  });

  test("a note and its number lead to each other, and go again with the page", () => {
    const html = designedPage(
      { title: "Bell", html: "", header: "", footer: "" },
      { design: design("novel"), words: {}, asked: true },
      {
        title: "Bell",
        html: '<p>It rang.<sup class="footnote-ref">¹</sup> Twice.<sup class="footnote-ref">²</sup></p>',
        apparatus:
          '<section class="footnotes"><ol><li id="footnote-1"><sup>¹</sup> At two.</li><li id="footnote-2"><sup>²</sup> At three.</li></ol></section>',
        comments: false,
      },
    );
    const root = document.createElement("div");
    root.innerHTML = html;
    const mark = root.querySelector('sup.footnote-ref a[href="#footnote-2"]')!;
    expect(mark.textContent).toBe("²");
    expect(mark.getAttribute("title")).toBe("At three.");
    expect(
      root.querySelector('#footnote-2 a[href="#footnote-mark-2"]')!.textContent,
    ).toBe("²");
    removePrintedOrnaments(root);
    expect(root.querySelector("article a")).toBeNull();
    expect(root.querySelector("article p")!.textContent).toBe(
      "It rang.¹ Twice.²",
    );
  });

  test("a House name cannot end the stylesheet or the string it stands in", () => {
    const html = page(
      "report",
      { "furniture.headRight": ["{house}", "", ""], "front.title": false },
      { house: '"; } </style><script>alert(1)</script>' },
    );
    expect(html.match(/<\/style/g)).toHaveLength(1);
    expect(html).not.toContain("<script");
    expect(html).toContain('content: "\\"; } \\3c /style>');
  });

  test("a reader's browser is told where every shipped face is", () => {
    for (const id of ["novel", "report", "magazine"]) {
      const faces = usedFaces(design(id));
      const link = webFonts(faces);
      expect([id, link.match(/family=/g)?.length]).toEqual([
        id,
        faces.flatMap(({ web }) => web ?? []).length,
      ]);
      expect(page(id)).toContain(link.replace(/&/g, "&amp;"));
    }
  });
});
