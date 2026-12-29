import { beforeAll, describe, expect, test } from "bun:test";
// @ts-expect-error jsdom is intentionally untyped in this project's test harness.
import { JSDOM } from "jsdom";
import { readFile } from "node:fs/promises";
import sharp from "sharp";
import {
  createTypstCompiler,
  type TypstCompiler,
} from "@myriaddreamin/typst.ts/compiler";
import { loadFonts } from "@myriaddreamin/typst.ts/options.init";
import { DEFAULT_LAYOUT } from "../../../types";
import { BASE_FILES } from "../../design/faces";
import { PARTS } from "../../design/fields";
import {
  COVER_SYSTEMS,
  settled,
  withChanges,
  type Design,
} from "../../design/model";
import { spineWidth } from "../../design/cover";
import { groupsFor } from "../../design/options";
import { Passages, type Sample } from "../../design/samples";
import { findTemplate, TEMPLATES } from "../../design/templates";
import { dressCover } from "../cover";
import { htmlToTypst } from "../document";
import { dressTypst, readManuscript } from "../program";
import type { TypstAssetBytes } from "../protocol";
import TEMPLATE from ".";
import COVER from "./cover";

const root = new URL("../../../../", import.meta.url);
const html = [
  `<div data-role="kicker">Fieldwork</div><h1>The Slow Bell</h1>`,
  `<div data-role="standfirst">Eleven minutes, and nobody minded.</div>`,
  `<p>“The first thing a visitor notices is the bell,” said Ines Halloran. It rings the hour after the hour, in the soft gap when the radio has already begun the news and the <em>bus</em> has already gone, and people set their kettles by it.</p>`,
  `<p>Turret clocks are blunt instruments.<sup data-type="footnote" data-endnote-text="Cast in Whitchurch."></sup> A weight falls and a wheel turns.<sup data-type="endnote" data-endnote-text="Rebuilt twice."></sup></p>`,
  `<h2>What the ledger says</h2><p>Every Thursday has a line.</p><h3>In winter</h3>`,
  `<blockquote><p>You can put a thing right so hard that it stops being itself.</p></blockquote>`,
  `<ul><li><p>The watch was slow.</p></li><li><p>The boy was exact.</p></li></ul>`,
  `<div data-role="scene-break" data-style="line"></div>`,
  `<table data-table-caption="Error at the winding"><tbody><tr><th><p>Year</p></th><th><p>Mean</p></th></tr><tr><td><p>1961</p></td><td><p>10.8</p></td></tr><tr><td><p>1974</p></td><td><p>11.1</p></td></tr></tbody></table>`,
  `<pre data-highlight-lines="2"><code class="language-js">const slow = 11;\nring(slow);</code></pre>`,
  `<h1>The Boy</h1><p>A boy took over, and the boy had learned to read the time from the watch of his grandfather, which was slow.</p>`,
].join("");

let compiler: TypstCompiler;
const shadows = new Set<string>();

beforeAll(async () => {
  const dom = new JSDOM("");
  for (const name of ["DOMParser", "Node", "Element", "HTMLElement"])
    Object.defineProperty(globalThis, name, {
      configurable: true,
      writable: true,
      value: dom.window[name],
    });
  const used = new Set<string>([
    ...BASE_FILES,
    ...coverOf(settled(TEMPLATES[0].design), "front").fonts!,
  ]);
  for (const { design } of TEMPLATES)
    for (const file of dressed(settled(design)).fonts) used.add(file);
  picture.bytes = new Uint8Array(
    await sharp({
      create: { width: 300, height: 480, channels: 3, background: "#7a5b3a" },
    })
      .png()
      .toBuffer(),
  );
  compiler = createTypstCompiler();
  await compiler.init({
    getModule: () =>
      readFile(
        new URL(
          "node_modules/@myriaddreamin/typst-ts-web-compiler/pkg/typst_ts_web_compiler_bg.wasm",
          root,
        ),
      ),
    beforeBuild: [
      loadFonts(
        await Promise.all(
          [...used].map(
            async (name) =>
              new Uint8Array(
                await readFile(new URL(`src/assets/typst/${name}`, root)),
              ),
          ),
        ),
        { assets: false },
      ),
    ],
  });
});

function dressed(design: Design, sample?: Sample) {
  return dressTypst(
    {
      title: "The Slow Bell",
      html,
      layout: DEFAULT_LAYOUT,
      design: { design, words: { author: "Marian Vale", house: "Quay Press" } },
    },
    sample?.source ?? htmlToTypst(html),
    { window: sample?.window, facts: sample?.facts },
  );
}

const picture = {
  bytes: new Uint8Array(),
  width: 300,
  height: 480,
  id: "picture.png",
};
function coverOf(
  design: Design,
  part: "front" | "wrap",
  {
    title = "The Slow Bell",
    blurb = "Eleven minutes, and nobody minded.",
  } = {},
) {
  return dressCover(
    { title, html, layout: DEFAULT_LAYOUT },
    {
      design,
      words: {
        author: "Marian Vale",
        subtitle: "A novel",
        series: "The Harbour Books",
        house: "Quay Press",
      },
      cover: { title, blurb, isbn: "978-1-4028-9462-6" },
    },
    { pages: 240, part, marks: part === "wrap", picture },
  ).request;
}

/** A front of a cover, and the sheet it belongs to, both typeset. */
async function coverProblems(...said: Parameters<typeof coverOf>) {
  const job = coverOf(...said);
  return problems({ ...job, assets: [] }, job.assets);
}

async function problems(
  job: Pick<ReturnType<typeof dressed>, "source" | "assets">,
  files: readonly TypstAssetBytes[] = [],
): Promise<string[]> {
  for (const { path, bytes } of files) compiler.mapShadow(path, bytes);
  for (const { path, url } of job.assets) {
    if (shadows.has(path)) continue;
    shadows.add(path);
    compiler.mapShadow(
      path,
      new Uint8Array(
        await sharp(await readFile(new URL(`public${url}`, root)))
          .png()
          .toBuffer(),
      ),
    );
  }
  compiler.addSource("/main.typ", job.source);
  const { diagnostics, result } = await compiler.runWithWorld(
    { mainFilePath: "/main.typ", inputs: {} },
    (world) => world.vector({ diagnostics: "full" }),
  );
  const found = (diagnostics ?? [])
    .filter(({ severity }) => severity === "error")
    .map(({ message, range }) => `${range} ${message}`);
  return found.length || result ? found : ["Nothing was typeset."];
}

test("the bundled template is the Typst file", async () => {
  expect(TEMPLATE).toBe(
    await readFile(new URL("twyne.typ", import.meta.url), "utf8"),
  );
});

test("the bundled cover template is the Typst file", async () => {
  expect(COVER).toBe(
    await readFile(new URL("cover.typ", import.meta.url), "utf8"),
  );
});

test("no name in a template is given twice", () => {
  // The later one would silently take over whatever is set after it.
  for (const source of [TEMPLATE, COVER]) {
    const names = [...source.matchAll(/^#let ([a-z][\w-]*)/gm)].map(
      ([, name]) => name,
    );
    expect(names.length).toBeGreaterThan(20);
    expect(names.filter((name, at) => names.indexOf(name) !== at)).toEqual([]);
  }
});

describe("every template typesets a piece that uses everything", () => {
  for (const { id, design } of TEMPLATES)
    test(id, async () => {
      expect(await problems(dressed(settled(design)))).toEqual([]);
    });
});

test("a picture that is not there leaves its place, and a note of it", async () => {
  const job = dressTypst(
    { title: "The Slow Bell", html, layout: DEFAULT_LAYOUT },
    '#twyne-image(none, why: "The file is damaged.", width: 60%, alt: "The harbour")',
    { marks: true },
  );
  expect(await problems(job)).toEqual([]);
  const marks = await compiler.runWithWorld(
    { mainFilePath: "/main.typ", inputs: {} },
    async (world) => {
      await world.vector({ diagnostics: "full" });
      return world.query<Record<string, unknown>[]>({
        selector: "<twyne-mark>",
        field: "value",
      });
    },
  );
  const gap = marks.find(({ kind }) => kind === "gap")!;
  expect(gap.why).toBe("The file is damaged.");
  expect(gap.width).toBeGreaterThan(100);
  expect(gap.height).toBeGreaterThan(50);
});

describe("every offered choice can be drawn", () => {
  for (const id of ["standard", "novel", "magazine"])
    for (const { id: part } of PARTS)
      test(`${id}, ${part}`, async () => {
        const base = settled(findTemplate(id)!.design);
        const { blocks, text } = readManuscript(htmlToTypst(html));
        const passages = new Passages({ title: "The Slow Bell", blocks, text });
        const failed: string[] = [];
        for (const group of groupsFor(part, base)) {
          if (!group.sample) continue;
          if (group.sample === "cover") {
            for (const option of group.options) {
              const chosen = settled(withChanges(base, option.changes));
              const found = await coverProblems(chosen, "front");
              if (found.length)
                failed.push(`${group.id}/${option.id}: ${found[0]}`);
            }
            continue;
          }
          const sample = passages.sample(group.sample, 180, group.height || 90);
          for (const option of group.options) {
            const chosen = settled(withChanges(base, option.changes));
            const found = await problems(
              dressed(
                settled(withChanges(chosen, sample.with(chosen))),
                sample,
              ),
            );
            if (found.length)
              failed.push(`${group.id}/${option.id}: ${found[0]}`);
          }
        }
        expect(failed).toEqual([]);
      }, 60_000);
});

describe("covers", () => {
  const titles = {
    plain: "The Slow Bell",
    "one word": "Unquiet",
    long: "What We Talk About When We Talk About the Weather in the Outer Hebrides",
    "broken by hand": "What We\nTalk About",
    "a number": "1984",
    none: "",
  };
  for (const system of COVER_SYSTEMS)
    test(`${system} takes any title, picture and blurb`, async () => {
      const failed: string[] = [];
      for (const shown of ["none", "plate", "full"] as const)
        for (const [name, title] of Object.entries(titles)) {
          const design = settled(
            withChanges(findTemplate("novel")!.design, {
              "cover.system": system,
              "cover.picture": shown,
            }),
          );
          const blurb =
            name === "long" ? "A very long story. ".repeat(180) : "";
          const found = await coverProblems(design, "wrap", { title, blurb });
          if (found.length) failed.push(`${shown}, ${name}: ${found[0]}`);
        }
      expect(failed).toEqual([]);
    }, 60_000);

  test("a wide House mark stays inside a narrow spine", async () => {
    const mark = await sharp({
      create: { width: 400, height: 100, channels: 3, background: "#1d3a5f" },
    })
      .png()
      .toBuffer();
    const pages = 160;
    const { source, assets } = dressCover(
      { title: "The Slow Bell", html, layout: DEFAULT_LAYOUT },
      {
        design: settled(findTemplate("novel")!.design),
        words: { house: "Quay Press" },
      },
      {
        pages,
        part: "wrap",
        marks: false,
        logo: { path: "/mark.png", bytes: new Uint8Array(mark) },
      },
    ).request;
    expect(await problems({ source, assets: [] }, assets)).toEqual([]);
    const pictures = await compiler.runWithWorld(
      { mainFilePath: "/main.typ", inputs: {} },
      async (world) => {
        await world.compile({ diagnostics: "none" });
        return world.query<{ width: string }[]>({ selector: "image" });
      },
    );
    const free = spineWidth(pages, undefined) - 9;
    // Typst writes a width as "0% + 19.8pt".
    const widths = pictures.map(({ width }) =>
      Number(/([\d.]+)pt/.exec(width)?.[1]),
    );
    expect(widths.filter((width) => width > 0)).toEqual([
      expect.closeTo(free, 1),
    ]);
  }, 60_000);
});
