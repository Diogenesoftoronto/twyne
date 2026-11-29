/**
 * Shared pieces for measuring and recording how fast the editor opens.
 *
 * Nothing here routes or intercepts requests: Playwright request routing
 * disables the HTTP cache and adds latency to every request, which would
 * misreport both cold and returning loads.
 */
import type { Page } from "@playwright/test";

/** The editor inside the full workspace (after TwyneEditor adopts it). */
export const EDITOR_SELECTOR = "#twyne-editor-mount .ProseMirror";
/** Any real Tiptap editor: early (manuscript-boot.ts) or in the workspace. */
export const TIPTAP_SELECTOR = '.tiptap.ProseMirror[contenteditable="true"]';
/** The editor, or the early draft sheet that stands in for it while loading. */
export const SURFACE_SELECTOR = `${TIPTAP_SELECTOR}, #twyne-draft-sheet[contenteditable="true"]`;

export type Throttle = { cpu: number; network: "none" | "fast4g" };

/**
 * Chromium flags for a `*.test` base URL: maps it on port 443 to a local
 * HTTPS/HTTP-2 front end (default 127.0.0.1:4443), so the page sees an
 * ordinary public origin like production (no port, not loopback), which is
 * what the Bluesky OAuth client and the metadata route expect.
 */
export function browserArgs(base: string): string[] {
  const { hostname } = new URL(base);
  if (!hostname.endsWith(".test")) return [];
  const target = process.env.TEST_HOST_TARGET ?? "127.0.0.1:4443";
  return [`--host-resolver-rules=MAP ${hostname}:443 ${target}`];
}

/** Mid-range phone on a good 4G connection, as in Lighthouse's mobile run. */
export async function applyThrottle(page: Page, { cpu, network }: Throttle) {
  if (cpu <= 1 && network === "none") return;
  const cdp = await page.context().newCDPSession(page);
  if (cpu > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpu });
  if (network === "fast4g") {
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 150,
      downloadThroughput: (9 * 1024 * 1024) / 8,
      uploadThroughput: (1.5 * 1024 * 1024) / 8,
    });
  }
}

/**
 * A returning writer: one saved ~3,000 word manuscript, nudges dismissed.
 * Seeds IndexedDB from a static same-origin file so no app code runs.
 */
export async function seedManuscript(page: Page, base: string) {
  await page.goto(`${base}/robots.txt`);
  await page.evaluate(async () => {
    const sentences = [
      "The harbour light came on at six, as it had every evening that winter.",
      "She kept the ledger open on the table and wrote down what the tide carried in.",
      "Nobody in the village asked why the boats had stopped going out past the reef.",
      "Her brother sent letters that said nothing and arrived months after they were written.",
    ];
    const paragraphs: string[] = ["<h1>The Harbour Ledger</h1>"];
    for (let i = 0; i < 70; i++) {
      const body = Array.from({ length: 4 }, (_, j) => sentences[(i + j) % 4]);
      paragraphs.push(`<p>${body.join(" ")}</p>`);
    }
    // Mirrors `upgradeTwyneDatabase` in src/utils/idb.ts (DB_VERSION 4).
    const db: IDBDatabase = await new Promise((resolve, reject) => {
      const req = indexedDB.open("twyne", 4);
      req.onupgradeneeded = () => {
        const d = req.result;
        const make = (name: string, keyPath: string) =>
          d.objectStoreNames.contains(name)
            ? null
            : d.createObjectStore(name, { keyPath });
        for (const [name, keyPath] of [
          ["folios", "id"],
          ["folio-content", "folioId"],
          ["brief", "folioId"],
          ["comments", "id"],
          ["personas", "id"],
          ["meta", "key"],
          ["ai-settings", "key"],
          ["lix-blob", "key"],
          ["voice-notes", "id"],
          ["models", "id"],
        ])
          make(name, keyPath);
        make("ai-usage-events", "eventKey")?.createIndex(
          "by-occurred-at",
          "occurredAt",
          { unique: false },
        );
        make("writing-activity-detail", "activityKey")?.createIndex(
          "by-day",
          "day",
          { unique: false },
        );
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const now = Date.now();
    const id = "load-check";
    const t = db.transaction(["folios", "folio-content", "meta"], "readwrite");
    t.objectStore("folios").put({
      id,
      name: "The Harbour Ledger",
      type: "draft",
      createdAt: now,
      updatedAt: now,
    });
    t.objectStore("folio-content").put({
      folioId: id,
      html: paragraphs.join(""),
      updatedAt: now,
    });
    const meta = t.objectStore("meta");
    meta.put({ key: "active-folio-id", value: id, updatedAt: now });
    meta.put({ key: "signin-toast-dismissed", value: true, updatedAt: now });
    await new Promise((resolve, reject) => {
      t.oncomplete = resolve;
      t.onerror = () => reject(t.error);
    });
    db.close();
  });
}

export interface LoadClock {
  /** The saved manuscript accepts typing: the early draft sheet or the editor. */
  typeable?: number;
  /** The real Tiptap editor is editable (early, or already in the workspace). */
  editable?: number;
  /** The editor sits in the full workspace, with its toolbar and margins. */
  workspace?: number;
  /** The first keystroke changed the manuscript's text. */
  typed?: number;
  /** No loading placeholder is visible in the viewport. */
  skeletons?: number;
  /** The editor's deferred features (margins, compositor, tools) mounted. */
  supporting?: number;
  /** The last request before 1.5 s of network quiet, after `supporting`. */
  settled?: number;
}

/**
 * Init script: tracks the milestones above from navigation start and, when
 * `overlay` is set, paints a small clock in the corner for recordings.
 */
export function loadClockScript(overlay: boolean) {
  const SKELETONS = [
    ".editor-loading",
    ".editorial-loader",
    ".workspace-loading__lines",
    ".alt-margin__skeleton",
    "[data-loading-skeleton]",
  ].join(",");
  const EDITOR = "#twyne-editor-mount .ProseMirror";
  const state: Record<string, number> & { baseline?: number } = {};
  (window as any).__loadClock = state;
  if (location.pathname.endsWith(".txt")) return;

  const visibleSkeleton = () =>
    // The draft sheet / early editor covers the whole viewport while it is up.
    !document.querySelector("[data-draft-sheet]") &&
    [...document.querySelectorAll<HTMLElement>(SKELETONS)].some((el) => {
      if (
        !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
      )
        return false;
      if (el.closest("[inert],[aria-hidden=true]")) return false;
      const r = el.getBoundingClientRect();
      return (
        r.width > 0 &&
        r.height > 0 &&
        r.right > 0 &&
        r.bottom > 0 &&
        r.left < innerWidth &&
        r.top < innerHeight
      );
    });
  let lastRequestEnd = 0;
  let lastRequestStart = 0;
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries() as PerformanceResourceTiming[]) {
      lastRequestStart = Math.max(lastRequestStart, entry.startTime);
      lastRequestEnd = Math.max(lastRequestEnd, entry.responseEnd);
    }
  }).observe({ type: "resource", buffered: true });
  performance.setResourceTimingBufferSize?.(5000);

  const sample = () => {
    const now = performance.now();
    const mounted = document.querySelector<HTMLElement>(EDITOR);
    const editor = document.querySelector<HTMLElement>(
      '.tiptap.ProseMirror[contenteditable="true"]',
    );
    const sheet = document.getElementById("twyne-draft-sheet");
    if (state.workspace === undefined && mounted?.isContentEditable)
      state.workspace = now;
    const surface = editor?.isContentEditable
      ? editor
      : sheet?.isContentEditable
        ? sheet
        : null;
    if (state.editable === undefined && editor?.isContentEditable)
      state.editable = now;
    if (state.typeable === undefined && surface) {
      state.typeable = now;
      state.baseline = surface.textContent?.length ?? 0;
    }
    if (
      state.typed === undefined &&
      surface &&
      state.typeable !== undefined &&
      (surface.textContent?.length ?? 0) !== state.baseline
    )
      state.typed = now;
    // The last moment a placeholder was on screen: a skeleton that comes
    // back (say, while the workspace mounts) resets the clock.
    if (state.editable !== undefined && state.settled === undefined) {
      if (visibleSkeleton()) delete state.skeletons;
      else if (state.skeletons === undefined) state.skeletons = now;
    }
    if (state.supporting === undefined) {
      const mark = performance.getEntriesByName("twyne:supporting-ready")[0];
      if (mark) state.supporting = mark.startTime;
    }
    if (
      state.supporting !== undefined &&
      state.settled === undefined &&
      now - Math.max(lastRequestStart, lastRequestEnd, state.supporting) > 1500
    )
      state.settled = Math.max(lastRequestEnd, state.supporting);
    return now;
  };

  let box: HTMLElement | null = null;
  const row = (label: string, value: number | undefined, good: number) =>
    `<div>${label.padEnd(18, " ").replace(/ /g, "&nbsp;")}${
      value === undefined
        ? '<span style="opacity:.5">…</span>'
        : `<span style="color:${value <= good ? "#8fe388" : "#ffb454"}">${(value / 1000).toFixed(2)} s</span>`
    }</div>`;
  const tick = () => {
    const now = sample();
    if (overlay && document.body) {
      if (!box) {
        box = document.createElement("div");
        box.setAttribute("data-load-clock", "");
        box.style.cssText =
          "position:fixed;right:12px;bottom:44px;z-index:2147483647;font:600 15px/1.45 ui-monospace,Menlo,monospace;background:rgba(17,17,17,.88);color:#f5f1e6;padding:10px 14px;border-radius:8px;pointer-events:none;min-width:270px;box-shadow:0 4px 16px rgba(0,0,0,.3)";
        document.body.appendChild(box);
      }
      box.innerHTML =
        `<div style="opacity:.7;font-size:12px">since navigation start</div>` +
        `<div style="font-size:22px">${(now / 1000).toFixed(2)} s</div>` +
        row("typeable", state.typeable, 2000) +
        row("editor ready", state.editable, 2000) +
        row("in workspace", state.workspace, 2500) +
        row("first keystroke", state.typed, 2500) +
        row("skeletons cleared", state.skeletons, 10000) +
        row("fully loaded", state.settled, 10000);
    }
    const done =
      state.settled !== undefined &&
      state.typed !== undefined &&
      state.workspace !== undefined;
    if (done && !overlay) return;
    if (done) setTimeout(() => requestAnimationFrame(tick), 250);
    else requestAnimationFrame(tick);
  };
  tick();
  // rAF pauses in background tabs; keep sampling for the network-quiet check.
  const interval = setInterval(() => {
    sample();
    if (state.settled !== undefined) clearInterval(interval);
  }, 250);
}

export async function readLoadClock(page: Page): Promise<LoadClock> {
  return page.evaluate(() => {
    const { baseline: _baseline, ...clock } = (window as any).__loadClock ?? {};
    return clock;
  });
}

export async function waitForLoadClock(
  page: Page,
  keys: Array<keyof LoadClock>,
  timeout = 60_000,
) {
  await page.waitForFunction(
    (wanted) =>
      wanted.every((key) => (window as any).__loadClock?.[key] !== undefined),
    keys,
    { timeout, polling: 50 },
  );
}
