/**
 * Records the editor opening a saved manuscript and being typed into, with an
 * on-screen clock measured from navigation start.
 *
 *   bun scripts/record-editor-load.ts [--base http://127.0.0.1:4173]
 *     [--out output/editor-load] [--cpu 1] [--network none|fast4g]
 *
 * The clock is painted by this harness (see `loadClockScript`), not by the
 * app. Two takes in one tab, mirroring scripts/measure-editor-load.ts:
 *   cold.mp4        first visit, empty HTTP cache; types as soon as the
 *                   saved draft accepts input (the early draft sheet or the
 *                   editor) and checks the text reaches the editor
 *   returning.mp4   reload; the edit from the first take must be restored
 *
 * Frames come from a CDP screencast (every fourth painted frame, JPEG) and
 * are assembled with their real timestamps, which costs the throttled page
 * far less than continuous video capture.
 */
import { chromium, type CDPSession, type Page } from "@playwright/test";
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  applyThrottle,
  browserArgs,
  EDITOR_SELECTOR,
  SURFACE_SELECTOR,
  loadClockScript,
  readLoadClock,
  seedManuscript,
  waitForLoadClock,
  type Throttle,
} from "./editor-load-harness.ts";

const arg = (name: string, fallback: string) => {
  const index = process.argv.indexOf(`--${name}`);
  return index > -1 ? process.argv[index + 1] : fallback;
};
const BASE = arg("base", "http://127.0.0.1:4173");
const OUT = resolve(arg("out", "output/editor-load"));
const THROTTLE: Throttle = {
  cpu: Number(arg("cpu", "1")),
  network: arg("network", "none") as Throttle["network"],
};

type Frame = { data: string; at: number };

async function startCapture(cdp: CDPSession) {
  const frames: Frame[] = [];
  const onFrame = (frame: {
    data: string;
    sessionId: number;
    metadata: { timestamp?: number };
  }) => {
    frames.push({
      data: frame.data,
      at: frame.metadata.timestamp ?? Date.now() / 1000,
    });
    void cdp
      .send("Page.screencastFrameAck", { sessionId: frame.sessionId })
      .catch(() => undefined);
  };
  cdp.on("Page.screencastFrame", onFrame);
  await cdp.send("Page.startScreencast", {
    format: "jpeg",
    quality: 60,
    maxWidth: 960,
    maxHeight: 645,
    everyNthFrame: 4,
  });
  return async () => {
    await cdp.send("Page.stopScreencast");
    cdp.off("Page.screencastFrame", onFrame);
    return frames;
  };
}

/** Write frames with their real durations and encode an H.264 mp4. */
function encode(frames: Frame[], file: string) {
  const dir = `${file}.frames`;
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const name = (index: number) =>
    join(dir, `${String(index).padStart(5, "0")}.jpg`);
  const lines: string[] = [];
  frames.forEach((frame, index) => {
    writeFileSync(name(index), Buffer.from(frame.data, "base64"));
    const next = frames[index + 1]?.at ?? frame.at + 0.5;
    lines.push(
      `file '${name(index)}'`,
      `duration ${Math.max(0.001, next - frame.at)}`,
    );
  });
  // The concat demuxer needs the last file repeated to honour its duration.
  lines.push(`file '${name(frames.length - 1)}'`);
  writeFileSync(join(dir, "list.txt"), lines.join("\n"));
  const result = spawnSync("ffmpeg", [
    ...["-v", "error", "-y", "-f", "concat", "-safe", "0"],
    ...["-i", join(dir, "list.txt")],
    ...["-vf", "fps=30,scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p"],
    ...["-c:v", "libx264", "-crf", "20", "-movflags", "+faststart", file],
  ]);
  if (result.status !== 0) throw new Error(String(result.stderr));
  rmSync(dir, { recursive: true, force: true });
}

async function take(
  page: Page,
  cdp: CDPSession,
  file: string,
  text: string,
  expectText?: string,
) {
  const stop = await startCapture(cdp);
  await page.goto(`${BASE}/editor/`, { waitUntil: "commit" });
  await waitForLoadClock(page, ["typeable"]);
  // Type the moment the manuscript accepts input: no settle time.
  await page
    .locator(SURFACE_SELECTOR)
    .first()
    .click({ position: { x: 40, y: 12 } });
  await page.keyboard.press("ControlOrMeta+Home");
  await page.keyboard.type(text, { delay: 35 });
  await waitForLoadClock(page, [
    "typed",
    "editable",
    "workspace",
    "skeletons",
    "settled",
  ]);
  const content = await page.evaluate(
    (selector) => document.querySelector(selector)?.textContent ?? "",
    EDITOR_SELECTOR,
  );
  if (!content.includes(text.trim()))
    throw new Error("typed text missing from the editor");
  await page.waitForTimeout(2_000); // hold the final frame; let autosave land
  encode(await stop(), file);
  return {
    ...(await readLoadClock(page)),
    restored: expectText ? content.includes(expectText) : undefined,
  };
}

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ args: browserArgs(BASE) });
const context = await browser.newContext({
  viewport: { width: 1280, height: 860 },
  ignoreHTTPSErrors: true,
});
await context.addInitScript(loadClockScript, true);
const page = await context.newPage();
await seedManuscript(page, BASE);
await applyThrottle(page, THROTTLE);
const cdp = await context.newCDPSession(page);

const first = "Typed at once. ";
const cold = await take(page, cdp, join(OUT, "cold.mp4"), first);
const returning = await take(
  page,
  cdp,
  join(OUT, "returning.mp4"),
  "Again. ",
  first.trim(),
);
await browser.close();

const list = join(OUT, "list.txt");
writeFileSync(
  list,
  ["cold.mp4", "returning.mp4"]
    .map((file) => `file '${join(OUT, file)}'`)
    .join("\n"),
);
spawnSync("ffmpeg", [
  ...["-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", list],
  ...["-c", "copy", join(OUT, "editor-load.mp4")],
]);
rmSync(list);
console.log(
  JSON.stringify({ base: BASE, throttle: THROTTLE, cold, returning }, null, 2),
);
