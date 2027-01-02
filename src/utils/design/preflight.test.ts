import { describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import sharp from "sharp";
import type { PressMark } from "../typst/press";
import { contrastRatio } from "../palette";
import { strangersIn } from "./coverage";
import { readValue, settled, withChanges, type Changes } from "./model";
import {
  inspect,
  inspectCover,
  pixelSize,
  sentence,
  type Finding,
  type Proof,
} from "./preflight";
import { linesOf, type ProofLine } from "./proof";
import { NO_FACTS } from "./setting";
import { findTemplate } from "./templates";

/** A plain page of 300 by 400 points with a text block of 200 by 300. */
const PLAIN: Changes = {
  "page.trim": "custom",
  "page.width": 300,
  "page.height": 400,
  "page.inside": 50,
  "page.outside": 50,
  "page.top": 50,
  "page.bottom": 50,
  "page.facing": false,
  "page.columns": 1,
  "type.size": 10,
  "type.leading": 14,
};
const design = (changes: Changes = {}) =>
  settled(withChanges(findTemplate("novel")!.design, { ...PLAIN, ...changes }));

const line = (
  y: number,
  text = "x".repeat(60),
  more: Partial<ProofLine> = {},
) => ({
  x: 50,
  y,
  width: 200,
  size: 10,
  text,
  ...more,
});
const page = (...lines: ProofLine[]) => ({ width: 300, height: 400, lines });
const full = () =>
  page(...Array.from({ length: 20 }, (_, at) => line(62 + at * 14)));
const mark = (
  kind: string,
  onPage: number,
  y: number,
  more = {},
): PressMark => ({
  kind,
  page: onPage,
  x: 50,
  y,
  ...more,
});

function found(proof: Partial<Proof>, changes: Changes = {}) {
  return inspect({
    design: design(changes),
    facts: { ...NO_FACTS, title: "The Slow Bell" },
    pages: [full()],
    marks: [],
    pixels: () => null,
    strangers: { missing: [], borrowed: [] },
    ...proof,
  });
}
const one = (proof: Partial<Proof>, id: string, changes: Changes = {}) =>
  found(proof, changes).findings.find((finding) => finding.id === id);

test("a sound page passes every check", () => {
  const { findings, good } = found({});
  expect(findings).toEqual([]);
  expect(good.length).toBeGreaterThan(8);
});

describe("length of line", () => {
  test("is counted on the page, and the margins put it right", () => {
    const pages = [
      page(...full().lines.map((each) => ({ ...each, text: "x".repeat(90) }))),
    ];
    const long = one({ pages }, "measure")!;
    expect(long.text).toContain("about 90 characters");
    const { changes } = long.fix!;
    const measure =
      300 - Number(changes["page.inside"]) - Number(changes["page.outside"]);
    expect(measure / (200 / 90)).toBeCloseTo(66, 0);
  });

  test("too short in columns asks for a column fewer", () => {
    const lines = full().lines.map((each) => ({
      ...each,
      width: 94,
      text: "x".repeat(18),
    }));
    const short = one({ pages: [page(...lines)] }, "measure", {
      "page.columns": 2,
      "page.gutter": 12,
    })!;
    expect(short.fix?.changes).toEqual({ "page.columns": 1 });
  });
});

describe("widows and orphans", () => {
  const pages = [full(), full(), full()];
  const lastLine = 62 + 19 * 14;

  test("are found where a paragraph crosses pages", () => {
    const marks = [
      mark("paragraph", 1, lastLine),
      mark("end", 2, 62 + 14),
      mark("paragraph", 2, 200),
      mark("end", 3, 62),
    ];
    const orphan = one({ pages, marks }, "orphan")!;
    expect(sentence(orphan)).toContain("at the foot of page 1.");
    expect(orphan.places[0]).toMatchObject({ page: 0, x: 50 });
    const widow = one({ pages, marks }, "widow", { "paragraph.guard": false })!;
    expect(sentence(widow)).toContain("at the head of page 3.");
    expect(widow.fix?.changes).toEqual({ "paragraph.guard": true });
  });

  test("two lines on either side are fine, and notes do not confuse the count", () => {
    const marks = [
      mark("paragraph", 1, lastLine - 14),
      mark("paragraph", 1, 340),
      mark("end", 1, 340),
      mark("end", 2, 62 + 14),
    ];
    expect(found({ pages, marks }).findings).toEqual([]);
  });
});

test("a heading left without its text is found", () => {
  const pages = [
    page(...full().lines.slice(0, 5), line(132, "What the ledger says")),
    full(),
  ];
  const marks = [
    mark("heading", 1, 132),
    mark("paragraph", 2, 62),
    mark("end", 2, 300),
  ];
  expect(sentence(one({ pages, marks }, "heading")!)).toContain(
    "foot of page 1,",
  );
  expect(
    one({ pages, marks: [marks[0], mark("paragraph", 1, 146)] }, "heading"),
  ).toBeUndefined();
});

describe("lines that run out of the text", () => {
  const pages = [
    page(...full().lines, line(200, "const slow = 11;", { width: 240 })),
  ];

  test("in code can be set smaller", () => {
    const over = one({ pages, marks: [mark("code", 1, 190)] }, "overfull")!;
    expect(over.places[0]).toMatchObject({ x: 250, width: 40 });
    const size = Number(over.fix!.changes["styles.code.size"]);
    expect(size).toBeLessThanOrEqual((design().styles.code.size * 200) / 240);
    expect(over.text).toContain("40 points");
  });

  test("in the text have no fix, and hanging points are not counted", () => {
    expect(
      one({ pages, marks: [mark("paragraph", 1, 190)] }, "overfull")!.fix,
    ).toBeUndefined();
    const hung = [page(line(62, "and so,", { width: 202 }))];
    expect(one({ pages: hung }, "overfull")).toBeUndefined();
  });

  test("are not looked for inside a picture", () => {
    const picture = mark("picture", 1, 190, {
      source: "a",
      width: 300,
      height: 40,
    });
    expect(one({ pages, marks: [picture] }, "overfull")).toBeUndefined();
  });
});

test("three divided words in a row are remarked on, two are not", () => {
  const ends = (count: number) => [
    page(
      ...full().lines.map((each, at) =>
        at < count ? { ...each, text: `${"x".repeat(59)}-` } : each,
      ),
    ),
  ];
  expect(one({ pages: ends(2) }, "hyphens")).toBeUndefined();
  const ladder = one({ pages: ends(3) }, "hyphens")!;
  expect(ladder.weight).toBe("remark");
  expect(ladder.places).toHaveLength(1);
});

describe("pages with nothing on them", () => {
  const marks = [mark("title", 1, 62), mark("title", 3, 62)];

  test("are a fault unless the design wants them", () => {
    const pages = [full(), page(), full()];
    expect(
      sentence(one({ pages, marks }, "blank", { "opening.start": "page" })!),
    ).toBe("There is nothing on page 2.");
    const meant = one({ pages, marks }, "recto", { "opening.start": "recto" })!;
    expect(meant.weight).toBe("remark");
    expect(meant.fix?.changes).toEqual({ "opening.start": "page" });
  });

  test("a last page with a line or two is remarked on", () => {
    expect(
      one({ pages: [full(), page(line(62), line(76))] }, "thin")!.places[0]
        .page,
    ).toBe(1);
    expect(one({ pages: [full(), full()] }, "thin")).toBeUndefined();
  });
});

test("a running head without words can print the title", () => {
  const heads = one(
    { marks: [mark("bare", 1, 30, { slot: "{author}" })] },
    "heads",
    {
      "furniture.headRight": ["{author}", "", "{page}"],
      "furniture.headLeft": ["{page}", "", "{title}"],
    },
  )!;
  expect(heads.text).toContain("nobody is named");
  expect(heads.fix?.changes).toEqual({
    "furniture.headRight": ["{title}", "", "{page}"],
  });
});

test("a picture is judged by the size it is printed at", () => {
  const picture = (width: number) =>
    mark("picture", 1, 60, { source: "photo", width, height: width / 2 });
  const pixels = () => ({ width: 600, height: 300 });
  const at = (width: number) =>
    one({ marks: [picture(width)], pixels }, "pictures");
  expect(at(144)).toBeUndefined(); // 300 to the inch
  expect(at(216)!.weight).toBe("remark"); // 200
  expect(at(432)!.weight).toBe("fault"); // 100
  expect(at(432)!.text).toContain("needs 1800 pixels");
  expect(
    one({ marks: [picture(432)], pixels: () => null }, "pictures"),
  ).toBeUndefined();
});

test("a gap where a picture should be says why, and passes nobody by", () => {
  const gap = mark("gap", 2, 60, {
    why: "The file is damaged.",
    width: 200,
    height: 90,
  });
  const finding = one(
    { pages: [full(), full()], marks: [gap] },
    "pictures-gone",
  )!;
  expect(finding.weight).toBe("fault");
  expect(sentence(finding)).toBe(
    "A picture is missing on page 2. The file is damaged.",
  );
  expect(finding.places).toEqual([
    { page: 1, x: 50, y: 60, width: 200, height: 90 },
  ]);
  expect(found({ marks: [gap] }).good).not.toContain("pictures");
});

test("every fix clears its own finding", () => {
  const spoiled: Changes = {
    "colour.ink": "#b0a89a",
    "type.size": 7,
    "type.leading": 7.4,
  };
  const { findings } = found({}, spoiled);
  expect(findings.map(({ id }) => id)).toEqual(
    expect.arrayContaining(["contrast-ink", "small", "leading"]),
  );
  for (const { id, fix } of findings)
    if (fix)
      expect([id, one({}, id, { ...spoiled, ...fix.changes })]).toEqual([
        id,
        undefined,
      ]);
  const ink = findings.find(({ id }) => id === "contrast-ink")!.fix!.changes[
    "colour.ink"
  ];
  expect(
    contrastRatio(String(ink), String(readValue(design(), "colour.paper"))),
  ).toBeGreaterThanOrEqual(4.5);
});

test("a thick book needs a wider margin at the fold", () => {
  const pages = Array.from({ length: 320 }, full);
  const thick = one({ pages }, "fold", {
    "page.facing": true,
    "page.inside": 36,
  })!;
  expect(thick.fix?.changes).toEqual({ "page.inside": 45 });
  expect(
    one({ pages }, "fold", { "page.facing": true, "page.inside": 45 }),
  ).toBeUndefined();
});

test("a finding names its first six pages", () => {
  const places = [0, 0, 1, 2, 3, 4, 5, 6, 7].map((at) => ({
    page: at,
    x: 0,
    y: 0,
    width: 1,
    height: 1,
  }));
  const finding = {
    id: "x",
    weight: "fault",
    text: "Look at {pages}.",
    places,
  } as Finding;
  expect(sentence(finding)).toBe("Look at pages 1, 2, 3, 4, 5, 6 and 2 more.");
});

describe("the cover", () => {
  const sound = { words: {}, density: null, elsewhere: false, crowded: null };

  test("passes when there is nothing to say", () => {
    expect(inspectCover(design(), sound)).toEqual([]);
  });

  test("is told off for its number, its picture and its colours", () => {
    const ids = inspectCover(
      design({ "cover.ink": "#d9d0b8", "cover.ground": "#f4ecd8" }),
      {
        words: { isbn: "978-1-4028-9462-7" },
        density: 90,
        elsewhere: false,
        crowded: 7.5,
      },
    ).map(({ id }) => id);
    expect(ids).toEqual([
      "cover-isbn",
      "cover-pixels",
      "cover-blurb",
      "cover-ink",
    ]);
    expect(inspectCover(design(), { ...sound, elsewhere: true })[0].id).toBe(
      "cover-picture",
    );
  });
});

test("characters are looked up in the faces that print them", async () => {
  const read = async (file: string) =>
    new Uint8Array(
      await readFile(new URL(`../../assets/typst/${file}`, import.meta.url)),
    );
  const { missing, borrowed } = await strangersIn(
    "Ünique “quotes” ✦ 漢字",
    design(),
    [],
    read,
  );
  expect(missing).toEqual(["字", "漢"]);
  expect(borrowed).toEqual(["✦"]);
  const { findings } = found({ strangers: { missing, borrowed } });
  expect(findings.map(({ id }) => id)).toEqual(["missing", "borrowed"]);
});

test("the size of a picture is read from its first bytes", async () => {
  const picture = sharp({
    create: { width: 123, height: 45, channels: 3, background: "#7a5b3a" },
  });
  for (const kind of ["png", "jpeg", "gif", "webp"] as const) {
    const bytes = new Uint8Array(
      await picture.clone().toFormat(kind).toBuffer(),
    );
    expect([kind, pixelSize(bytes)]).toEqual([
      kind,
      { width: 123, height: 45 },
    ]);
  }
  const lossless = new Uint8Array(
    await picture.clone().webp({ lossless: true }).toBuffer(),
  );
  expect(pixelSize(lossless)).toEqual({ width: 123, height: 45 });
  expect(
    pixelSize(
      new TextEncoder().encode(
        `<svg xmlns="http://www.w3.org/2000/svg" width="9"/>`,
      ),
    ),
  ).toBeNull();
});

test("runs of one line are read as one line, with its note", () => {
  const run = (
    str: string,
    x: number,
    up: number,
    size: number,
    width: number,
  ) => ({
    str,
    width,
    transform: [size, 0, 0, size, x, up],
  });
  const lines = linesOf(
    [
      run("The bell", 50, 300, 10, 40),
      run("rang.", 94, 300, 10, 25),
      run("1", 119, 303.5, 6, 3),
      run("Nobody", 50, 286, 10, 30),
      { str: "turned", width: 30, transform: [0, 10, -10, 0, 20, 100] },
    ],
    400,
  );
  expect(lines.map(({ text }) => text)).toEqual(["The bell rang.1", "Nobody"]);
  expect(lines[0]).toMatchObject({ x: 50, y: 100, width: 72, size: 10 });
});
