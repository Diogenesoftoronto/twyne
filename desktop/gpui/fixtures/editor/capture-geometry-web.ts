/**
 * Where the web editor puts every kind of block, and how it sets their words.
 * `src/editor/view_geometry_tests.rs` lays the same manuscript out natively
 * and compares the boxes.
 *
 * Start the local web app, then record:
 *
 *   TWYNE_VISUAL_RUN=1 TWYNE_DEV_PORT=5395 bunx vite --mode ssr --host 127.0.0.1 --port 5395 --strictPort
 *   bun desktop/gpui/fixtures/editor/capture-geometry-web.ts
 *
 * Most paragraphs are one short line; three long ones show where lines break and
 * how they are filled. Letters keep their own widths, as on a sharp screen:
 * without hinting. Nothing leaves this machine.
 */
import { chromium } from "@playwright/test";
import { serveFonts } from "./web-fonts";

const base = process.env.TWYNE_WEB ?? "http://127.0.0.1:5395";
const picture =
  "data:image/svg+xml;base64," +
  btoa('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200"><rect width="400" height="200" fill="#8aa"/></svg>');
const cell = (text: string, head = false) => `<${head ? "th" : "td"}><p>${text}</p></${head ? "th" : "td"}>`;
/** Prose of ordinary words in no order, always the same, for many line ends. */
const prose = (length: number) => {
  const words =
    "the of and a to in he was that it his her with as had she for on at but not they were from by this have which or all been one their there would so said no if them out when who will more about up into time only some could these two may then do first any my now such like our over man me even most made after also did many before must through years where much way well down should because each just those people how too little good very make world still own see men work long here between both life being under never day same another know while last might us great old year off come since go against came right used take three states himself few house use during without again place around however home small found".split(" ");
  let state = 7;
  let text = "";
  while (text.length < length) {
    state = (state * 1103515245 + 12345) % 2147483648;
    text += (text ? " " : "") + words[state % words.length];
  }
  return `${text}.`;
};
const html = [
  "<p>Opening words</p><p>Second paragraph</p>",
  "<h1>Part</h1><p>After a part</p><h2>Chapter</h2><p>After a chapter</p><h3>Section</h3><p>After a section</p>",
  "<blockquote><p>Quoted words</p><p>More quoted words</p></blockquote><p>After a quote</p>",
  "<ul><li><p>Bullet one</p></li><li><p>Bullet two</p><p>Two again</p><ul><li><p>Inner one</p></li><li><p>Inner two</p><ul><li><p>Deepest</p></li></ul></li></ul></li><li><p>Bullet three</p></li></ul><p>After bullets</p>",
  '<ol><li><p>Number one</p></li><li><p>Number two</p><ol><li><p>Letter one</p></li><li><p>Letter two</p></li></ol></li></ol><p>After numbers</p><ol start="9"><li><p>Number nine</p></li><li><p>Number ten</p></li></ol>',
  '<ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p>Task open</p></li><li data-type="taskItem" data-checked="true"><p>Task done</p></li></ul><p>After tasks</p>',
  "<hr><p>After a rule</p>",
  "<pre><code>let one = 1;\nlet two = 2;</code></pre><p>After code</p>",
  `<table><tbody><tr>${cell("Head a", true)}${cell("Head b", true)}</tr><tr>${cell("Cell a")}${cell("Cell b")}</tr><tr>${cell("Cell c")}${"<td><p>Cell d</p><p>Cell d again</p></td>"}</tr></tbody></table><p>After a table</p>`,
  '<p data-indent="2">Indented words</p><p style="text-align: center">Centred words</p><blockquote><ul><li><p>Quoted bullet</p></li></ul></blockquote>',
  '<p>Marks <code>code</code> <mark>marked</mark> <mark data-color="#ffd6e0" style="background-color: #ffd6e0">coloured</mark> <a href="https://example.com">link</a> x<sup>up</sup> x<sub>down</sub></p>',
  "<p>The lamp had been burning since four, and nobody in the house could say who had lit it. She counted the stairs again, though she knew the number, and stood a while at the turn where the wallpaper had come away; the extraordinary thing about waiting, she thought, is how much furniture it needs.</p>",
  "<blockquote><p>He wrote the letter three times before breakfast, and each version was kinder than the one before, until there was almost nothing left in it that anybody could disagree with.</p></blockquote>",
  `<p>${prose(6000)}</p>`,
  "<p>The very last words</p>",
].join("");

const browser = await chromium.launch({ args: ["--font-render-hinting=none"] });
const context = await browser.newContext({ viewport: { width: 1000, height: 860 }, locale: "en-US" });
const page = await context.newPage();
page.setDefaultNavigationTimeout(180000);
await context.route(
  (url) => !["127.0.0.1", "localhost"].includes(url.hostname) && url.protocol.startsWith("http"),
  (route) => route.abort(),
);
await serveFonts(context);
await context.route(/\/api\/auth\//, (route) => route.fulfill({ contentType: "application/json", body: "null" }));
await context.route("**/__seed", (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html>" }));
await page.goto(`${base}/__seed`);
await page.evaluate(async (content) => {
  const db = await import(/* @vite-ignore */ "/src/utils/idb.ts" as string);
  const now = Date.now();
  await db.saveFoliosToIdb([{ id: "geometry", name: "Geometry", type: "draft", createdAt: now, updatedAt: now }]);
  await db.saveFolioContentToIdb("geometry", content);
  await db.saveActiveFolioIdToIdb("geometry");
  await db.saveMetaToIdb("live-review-enabled", false);
  await db.saveMetaToIdb("signin-toast-dismissed", true);
  localStorage.setItem("living-desk-open", "false");
}, html);
await page.goto(`${base}/editor/`, { waitUntil: "domcontentloaded" });
// A plain sheet holds the words until the editor itself has arrived.
const editor = page.locator(".ProseMirror:not(#twyne-draft-sheet)").first();
await editor.getByText("The very last words").waitFor({ timeout: 180000 });
await page.locator("#twyne-draft-sheet").waitFor({ state: "detached", timeout: 60000 });
await page.evaluate(() => document.fonts.ready);
const loaded = await page.evaluate(() => [...document.fonts].filter((face) => face.status === "loaded").length);
if (loaded < 6) throw new Error(`Only ${loaded} typefaces were loaded`);
await page.waitForTimeout(2500);

const recorded = await editor.evaluate((root) => {
  const style = getComputedStyle(root);
  const box = root.getBoundingClientRect();
  const left = box.left + parseFloat(style.paddingLeft) + parseFloat(style.borderLeftWidth);
  const top = box.top + parseFloat(style.paddingTop) + parseFloat(style.borderTopWidth);
  const width = box.width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  const round = (value: number) => Math.round(value * 100) / 100;
  const place = (rect: DOMRect) => ({
    x: round(rect.left - left),
    y: round(rect.top - top),
    w: round(rect.width),
    h: round(rect.height),
  });
  const type = (element: Element) => {
    const css = getComputedStyle(element);
    return {
      size: parseFloat(css.fontSize),
      line: css.lineHeight,
      weight: css.fontWeight,
      style: css.fontStyle,
      family: css.fontFamily.split(",")[0]!.replace(/["']/g, ""),
      color: css.color,
      background: css.backgroundColor,
      spacing: css.letterSpacing,
      transform: css.textTransform,
      align: css.textAlign,
      decoration: css.textDecorationLine,
    };
  };
  /** Every line of a block: its words, and the edges of its first and last letter. */
  const lines = (element: Element) => {
    const found: Array<{ text: string; top: number; left: number; right: number }> = [];
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent!;
      for (let at = 0; at < text.length; at++) {
        const range = document.createRange();
        range.setStart(node, at);
        range.setEnd(node, at + 1);
        // The first letter after a hyphen also has an empty box on the line before.
        const rect = [...range.getClientRects()].at(-1)!;
        const line = found.at(-1);
        // A space at the end of a line hangs there without a place of its own.
        const space = text[at] === " ";
        if (line && (space || Math.abs(rect.top - line.top) < 4)) {
          line.text += text[at];
          if (!space) line.right = round(rect.right - left);
        } else {
          found.push({ text: text[at]!, top: rect.top, left: round(rect.left - left), right: round(rect.right - left) });
        }
      }
    }
    return found.map(({ text, left, right }) => ({ text, left, right }));
  };
  const words = [...root.querySelectorAll("p, h1, h2, h3, pre")].map((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const text = range.getClientRects()[0];
    return {
      tag: element.tagName.toLowerCase(),
      text: element.textContent!,
      ...place(element.getBoundingClientRect()),
      ink: text ? place(text) : null,
      ...(element.textContent!.length > 100 ? { lines: lines(element) } : {}),
      type: type(element),
    };
  });
  const frames = [...root.querySelectorAll("blockquote, ul, ol, li, li > label, li input, hr, table, tr, th, td, .tableWrapper")].map(
    (element) => {
      const css = getComputedStyle(element);
      return {
        tag: element.tagName.toLowerCase(),
        text: element.textContent!,
        ...place(element.getBoundingClientRect()),
        padding: css.padding,
        margin: css.margin,
        border: `${css.borderTopWidth} ${css.borderRightWidth} ${css.borderBottomWidth} ${css.borderLeftWidth}`,
        borderColor: css.borderLeftColor,
        background: css.backgroundColor,
        list: css.listStyleType,
        marker: (() => {
          const marker = getComputedStyle(element, "::marker");
          return `${marker.color} ${marker.fontSize} ${marker.fontFamily.split(",")[0]}`;
        })(),
      };
    },
  );
  const marks = [...root.querySelectorAll("p > code, p > mark, p > a, p > sup, p > sub")].map((element) => {
    const css = getComputedStyle(element);
    return {
      tag: element.tagName.toLowerCase(),
      text: element.textContent!,
      ...place(element.getBoundingClientRect()),
      padding: css.padding,
      image: css.backgroundImage,
      underline: `${css.textDecorationLine} ${css.textDecorationThickness} ${css.textDecorationColor} ${css.textUnderlineOffset}`,
      vertical: css.verticalAlign,
      type: type(element),
    };
  });
  return { width: round(width), words, frames, marks };
});
await browser.close();
const output = new URL("./geometry-web-reference.json", import.meta.url).pathname;
await Bun.write(output, `${JSON.stringify({ html, ...recorded }, null, 1)}\n`);
console.log(`${recorded.words.length} blocks at ${recorded.width}px -> ${output}`);
