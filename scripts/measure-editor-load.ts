/**
 * Measures how quickly the editor becomes usable against a running server.
 *
 *   bun scripts/measure-editor-load.ts [--base http://127.0.0.1:4173]
 *     [--runs 3] [--cpu 1] [--network none|fast4g]
 *
 * Each run uses a fresh browser profile with one saved ~3,000 word
 * manuscript, and measures two visits from navigation start:
 *   cold       first visit, empty HTTP cache
 *   returning  reload after typing an edit, which must be restored
 *
 * Reported per visit: first contentful paint, typeable (the saved draft
 * accepts input, via the early draft sheet or the editor), editor
 * (ProseMirror is contenteditable), first keystroke, skeletons cleared,
 * supporting features ready, and settled (network quiet afterwards).
 */
import { chromium, type Page } from "@playwright/test";
import {
  applyThrottle,
  browserArgs,
  EDITOR_SELECTOR,
  SURFACE_SELECTOR,
  loadClockScript,
  readLoadClock,
  seedManuscript,
  waitForLoadClock,
  type LoadClock,
  type Throttle,
} from "./editor-load-harness.ts";

const arg = (name: string, fallback: string) => {
  const index = process.argv.indexOf(`--${name}`);
  return index > -1 ? process.argv[index + 1] : fallback;
};
const BASE = arg("base", "http://127.0.0.1:4173");
const RUNS = Number(arg("runs", "3"));
const THROTTLE: Throttle = {
  cpu: Number(arg("cpu", "1")),
  network: arg("network", "none") as Throttle["network"],
};
const MARK = "Load-check edit";

type Visit = LoadClock & { fcp: number; restoredEdit?: boolean };

async function visit(page: Page, expectText: string): Promise<Visit> {
  await page.goto(`${BASE}/editor/`, { waitUntil: "commit" });
  await waitForLoadClock(page, ["typeable"]);
  // Type the moment anything accepts input, then confirm the keystrokes
  // reach the real editor once it takes over from the draft sheet.
  const probe = `ok${Math.random().toString(36).slice(2, 6)} `;
  await page
    .locator(SURFACE_SELECTOR)
    .first()
    .click({ position: { x: 40, y: 12 } });
  await page.keyboard.type(probe, { delay: 20 });
  await waitForLoadClock(page, [
    "typed",
    "editable",
    "workspace",
    "skeletons",
    "settled",
  ]);
  const [restoredEdit, keptTyping] = await page.evaluate(
    ([selector, text, typed]) => {
      const content = document.querySelector(selector)?.textContent ?? "";
      return [content.includes(text), content.includes(typed.trim())];
    },
    [EDITOR_SELECTOR, expectText, probe] as const,
  );
  if (!keptTyping)
    throw new Error(`typed text "${probe}" missing from the editor`);
  const fcp = await page.evaluate(
    () =>
      performance
        .getEntriesByType("paint")
        .find((e) => e.name === "first-contentful-paint")?.startTime ?? -1,
  );
  return { ...(await readLoadClock(page)), fcp, restoredEdit };
}

async function run(index: number) {
  const browser = await chromium.launch({ args: browserArgs(BASE) });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 860 },
    ignoreHTTPSErrors: true,
  });
  await context.addInitScript(loadClockScript, false);
  const page = await context.newPage();
  await seedManuscript(page, BASE);
  await applyThrottle(page, THROTTLE);
  const cold = await visit(page, "The harbour light");

  // A recognisable edit; give the autosave time to land before reloading.
  // At the end of the manuscript, clear of where each visit types its probe.
  await page.locator(EDITOR_SELECTOR).click({ position: { x: 40, y: 12 } });
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(` ${MARK} ${index}.`, { delay: 15 });
  await page.waitForTimeout(2_500);
  const returning = await visit(page, `${MARK} ${index}.`);
  await browser.close();
  return { cold, returning };
}

const ms = (value?: number) =>
  value === undefined ? "   n/a" : `${value.toFixed(0).padStart(5)}ms`;
const format = (v: Visit) =>
  `fcp ${ms(v.fcp)}  typeable ${ms(v.typeable)}  editor ${ms(v.editable)}  workspace ${ms(v.workspace)}  keystroke ${ms(v.typed)}  skeletons ${ms(v.skeletons)}  supporting ${ms(v.supporting)}  settled ${ms(v.settled)}  restored ${v.restoredEdit}`;

if (import.meta.main) {
  console.log(
    `base ${BASE}  cpu ${THROTTLE.cpu}x  network ${THROTTLE.network}  runs ${RUNS}`,
  );
  const results: Array<{ cold: Visit; returning: Visit }> = [];
  for (let i = 1; i <= RUNS; i++) {
    const result = await run(i);
    results.push(result);
    console.log(`run ${i} cold      ${format(result.cold)}`);
    console.log(`run ${i} returning ${format(result.returning)}`);
  }
  const median = (xs: number[]) =>
    [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
  for (const key of ["cold", "returning"] as const) {
    const pick = (field: keyof LoadClock | "fcp") =>
      ms(median(results.map((r) => (r[key][field] as number) ?? NaN)));
    console.log(
      `median ${key.padEnd(9)} fcp ${pick("fcp")}  typeable ${pick("typeable")}  editor ${pick("editable")}  workspace ${pick("workspace")}  keystroke ${pick("typed")}  skeletons ${pick("skeletons")}  supporting ${pick("supporting")}  settled ${pick("settled")}`,
    );
  }
}
