/**
 * History slider: scrub through the saved versions of the open piece, in
 * place. One tick per saved version (this device's revision snapshots and
 * the server's manuscript history, merged and de-duplicated), "Now" at the
 * end. Dragging previews the nearest version read-only, with the same
 * track-changes marks and margin notes as an incoming copy; each difference
 * can be brought back on its own, or the whole version restored.
 *
 * Never on by default and never opens by itself: the writer turns it on
 * from the status strip or from Version History. Versions load lazily (the
 * server's list only when the slider opens, each version's text only when
 * it is previewed), diffs run in the worker and are cached, and dragging is
 * debounced, so scrubbing never blocks typing or the page.
 */
import type { Editor } from "@tiptap/core";
import {
  DOMParser as PMDOMParser,
  type Node as PMNode,
} from "@tiptap/pm/model";
import type { EditorView } from "@tiptap/pm/view";
import { manuscriptHash } from "../../../../convex/lib/contentHash";
import type { BlockDiffHunk } from "../../../utils/block-diff";
import { computeBlockDiff } from "../../../utils/block-diff-client";
import {
  listServerHistory,
  loadServerHistoryRevision,
  type ServerHistoryEntry,
} from "../../../utils/convex-sync";
import { deviceName } from "../../../utils/device-label";
import {
  createRevisionSnapshot,
  loadRevisionHistory,
  type RevisionSnapshot,
} from "../../../utils/revision-history";
import {
  addStripExtra,
  exitVersionPreview,
  getChanges,
  previewVersion,
  restoreAllChanges,
  trackMode,
  type DocBlocks,
} from "./track-changes";
import styles from "./history-slider.css?inline";

/** Window event: open (or close) the slider for the open piece. */
export const HISTORY_SLIDER_EVENT = "twyne:history-slider";
export interface HistorySliderDetail {
  open?: boolean;
}

export interface VersionTick {
  id: string;
  /** When this text was saved. */
  at: number;
  /** "This device", a device label, or "another device". */
  device: string;
  source: "local" | "server";
  wordCount: number;
  /** Content fingerprint, when known, for de-duplication. */
  hash?: string;
  load: () => Promise<string | null>;
}

const DEDUPE_WINDOW_MS = 60_000;

/**
 * One timeline from this device's snapshots and the server's history,
 * oldest first. A server copy and a local snapshot of the same text (same
 * fingerprint, or same length saved within a minute) are one version.
 */
export function mergeVersions(
  local: RevisionSnapshot[],
  server: ServerHistoryEntry[],
  loadServer: (id: string) => Promise<string | null>,
  currentHash?: string,
): VersionTick[] {
  const ticks: VersionTick[] = [];
  const seen = new Set<string>();
  if (currentHash) seen.add(currentHash);
  for (const snap of local) {
    const hash = manuscriptHash({
      html: snap.html,
      typstSource: snap.typstSource,
    });
    if (seen.has(hash)) continue;
    seen.add(hash);
    ticks.push({
      id: `local:${snap.id}`,
      at: snap.createdAt,
      device: "This device",
      source: "local",
      wordCount: snap.wordCount,
      hash,
      load: async () => snap.html,
    });
  }
  for (const entry of server) {
    if (entry.contentHash && seen.has(entry.contentHash)) continue;
    const twin = ticks.find(
      (t) =>
        t.source === "local" &&
        t.wordCount === entry.wordCount &&
        Math.abs(t.at - entry.savedAt) < DEDUPE_WINDOW_MS,
    );
    if (twin) continue;
    if (entry.contentHash) seen.add(entry.contentHash);
    ticks.push({
      id: `server:${entry._id}`,
      at: entry.savedAt,
      device: deviceName(entry.deviceLabel),
      source: "server",
      wordCount: entry.wordCount,
      hash: entry.contentHash,
      load: () => loadServer(entry._id),
    });
  }
  return ticks.sort((a, b) => a.at - b.at);
}

function dateTime(at: number): string {
  return new Date(at).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function tickLabel(tick: VersionTick): string {
  return `${dateTime(tick.at)} · ${tick.device}`;
}

/** Parse stored HTML into a document of the editor's schema, inertly. */
function parseVersion(editor: Editor, html: string): PMNode {
  const inert = new window.DOMParser().parseFromString(html, "text/html");
  return PMDOMParser.fromSchema(editor.schema).parse(inert.body);
}

const SCRUB_DEBOUNCE_MS = 140;

class HistorySlider {
  private bar: HTMLElement | null = null;
  private range: HTMLInputElement | null = null;
  private status: HTMLElement | null = null;
  private ticks: VersionTick[] = [];
  private docs = new Map<string, PMNode>();
  private diffs = new Map<
    string,
    { current: PMNode; hunks: BlockDiffHunk[] }
  >();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private shown: string | null = null;
  private token = 0;

  constructor(
    private editor: Editor,
    private folioId: () => string,
  ) {}

  get isOpen() {
    return !!this.bar?.isConnected;
  }

  toggle(open = !this.isOpen) {
    if (open) void this.open();
    else this.close();
  }

  private async open() {
    if (this.isOpen || this.editor.isDestroyed) return;
    const folioId = this.folioId();
    if (!folioId) return;
    this.build();
    this.setStatus("Loading versions…");
    const token = ++this.token;
    const current = this.editor.getHTML();
    const [local, server] = await Promise.all([
      loadRevisionHistory(folioId).catch(() => [] as RevisionSnapshot[]),
      listServerHistory(folioId).catch(() => null),
    ]);
    if (token !== this.token || !this.isOpen) return;
    this.ticks = mergeVersions(
      local,
      server ?? [],
      async (id) => (await loadServerHistoryRevision(id))?.html ?? null,
      manuscriptHash({ html: current }),
    );
    this.renderTicks();
  }

  close() {
    this.token++;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    exitVersionPreview(this.editor.view);
    this.bar?.remove();
    this.bar = this.range = this.status = null;
    this.shown = null;
    this.docs.clear();
    this.diffs.clear();
  }

  private build() {
    const bar = document.createElement("div");
    bar.className = "tw-hist";
    bar.setAttribute("role", "group");
    bar.setAttribute("aria-label", "Version history slider");
    bar.innerHTML = `
      <div class="tw-hist__row">
        <span class="tw-hist__title">History</span>
        <span class="tw-hist__status" aria-live="polite"></span>
        <span class="tw-hist__actions"></span>
      </div>
      <div class="tw-hist__track">
        <input class="tw-hist__range" type="range" min="0" max="0" step="1" value="0" />
        <div class="tw-hist__ticks" aria-hidden="true"></div>
      </div>
      <div class="tw-hist__ends" aria-hidden="true"><span></span><span>Now</span></div>`;
    const range = bar.querySelector<HTMLInputElement>(".tw-hist__range")!;
    range.setAttribute("aria-label", "Version");
    range.disabled = true;
    range.addEventListener("input", () => this.scrub());
    range.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        this.close();
        this.editor.view.focus();
      }
    });
    const actions = bar.querySelector<HTMLElement>(".tw-hist__actions")!;
    const button = (label: string, cls: string, act: () => void) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = `tw-chg-btn ${cls}`;
      b.textContent = label;
      b.addEventListener("click", (e) => {
        e.preventDefault();
        act();
      });
      return b;
    };
    actions.append(
      button(
        "Restore this version",
        "tw-hist__restore",
        () => void this.restoreAll(),
      ),
      button("Back to now", "tw-chg-btn--primary tw-hist__now", () => {
        this.close();
        this.editor.view.focus();
      }),
    );
    this.range = range;
    this.status = bar.querySelector(".tw-hist__status");
    // Under the manuscript, beside the status strip; never over the page.
    const strip = this.editor.view.dom.parentElement?.querySelector(
      ":scope > .tw-chg-status",
    );
    (strip ?? this.editor.view.dom).insertAdjacentElement("afterend", bar);
    this.bar = bar;
    this.syncButtons();
  }

  private renderTicks() {
    const range = this.range;
    const bar = this.bar;
    if (!range || !bar) return;
    const n = this.ticks.length;
    range.max = String(n);
    range.value = String(n);
    range.disabled = n === 0;
    const ticksEl = bar.querySelector<HTMLElement>(".tw-hist__ticks")!;
    ticksEl.replaceChildren();
    this.ticks.forEach((tick, i) => {
      const mark = document.createElement("span");
      mark.className = `tw-hist__tick tw-hist__tick--${tick.source}`;
      mark.style.left = `${(i / Math.max(1, n)) * 100}%`;
      mark.title = tickLabel(tick);
      ticksEl.append(mark);
    });
    const now = document.createElement("span");
    now.className = "tw-hist__tick tw-hist__tick--now";
    now.style.left = "100%";
    ticksEl.append(now);
    const ends = bar.querySelectorAll<HTMLElement>(".tw-hist__ends > span");
    ends[0]!.textContent = n ? dateTime(this.ticks[0]!.at) : "";
    this.describe(n);
    this.setStatus(
      n
        ? `${n} saved ${n === 1 ? "version" : "versions"}`
        : "No earlier versions saved yet",
    );
  }

  private describe(index: number) {
    const tick = this.ticks[index];
    this.range?.setAttribute(
      "aria-valuetext",
      tick ? tickLabel(tick) : "Now, the current text",
    );
  }

  private setStatus(text: string) {
    if (this.status) this.status.textContent = text;
  }

  private syncButtons() {
    const previewing = trackMode(this.editor.state) === "history";
    const restore =
      this.bar?.querySelector<HTMLButtonElement>(".tw-hist__restore");
    if (restore) restore.disabled = !previewing;
  }

  private scrub() {
    const index = Number(this.range?.value ?? 0);
    this.describe(index);
    if (this.timer) clearTimeout(this.timer);
    // Preview the tick the slider rests on, once dragging pauses.
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.show(index);
    }, SCRUB_DEBOUNCE_MS);
  }

  private async show(index: number) {
    const view = this.editor.view;
    const tick = this.ticks[index];
    const token = ++this.token;
    if (!tick) {
      exitVersionPreview(view);
      this.shown = null;
      this.setStatus("Now · the current text");
      this.syncButtons();
      return;
    }
    if (this.shown === tick.id && trackMode(view.state) === "history") return;
    this.setStatus(`Loading ${tickLabel(tick)}…`);
    let past = this.docs.get(tick.id);
    if (!past) {
      const html = await tick.load().catch(() => null);
      if (token !== this.token || !this.isOpen) return;
      if (html === null) {
        this.setStatus(`Couldn't load ${tickLabel(tick)}`);
        return;
      }
      past = parseVersion(this.editor, html);
      this.docs.set(tick.id, past);
    }
    // Leave the previous preview first, so the diff is against the real text.
    exitVersionPreview(view);
    const cached = this.diffs.get(tick.id);
    const ok = await previewVersion(
      view,
      past,
      tickLabel(tick),
      (before: DocBlocks, after: DocBlocks) => {
        if (cached && cached.current === view.state.doc)
          return Promise.resolve(cached.hunks);
        const current = view.state.doc;
        return computeBlockDiff({
          before: before.keys,
          after: after.keys,
          beforeText: before.texts,
          afterText: after.texts,
        }).then((hunks) => {
          this.diffs.set(tick.id, { current, hunks });
          return hunks;
        });
      },
    );
    if (token !== this.token || !this.isOpen) {
      if (ok) exitVersionPreview(view);
      return;
    }
    if (!ok) return;
    this.shown = tick.id;
    const n = getChanges(view.state).length;
    this.setStatus(
      n
        ? `${tickLabel(tick)} · ${n} ${n === 1 ? "difference" : "differences"}`
        : `${tickLabel(tick)} · same as now`,
    );
    this.syncButtons();
  }

  /** Bring back the whole previewed version, after keeping the current text. */
  private async restoreAll() {
    const view: EditorView = this.editor.view;
    if (trackMode(view.state) !== "history") return;
    const tick = this.ticks.find((t) => t.id === this.shown);
    const folioId = this.folioId();
    // The current copy goes to Version History first, so this is reversible
    // even beyond undo.
    await createRevisionSnapshot({
      folioId,
      html: this.editor.getHTML(),
      label: `Before restoring ${tick ? tickLabel(tick) : "an earlier version"}`,
      source: "manual",
      force: true,
    }).catch(() => null);
    if (trackMode(view.state) !== "history") return;
    restoreAllChanges(view);
    this.close();
    view.focus();
  }

  /** Called on every editor update: keep the buttons honest. */
  refresh() {
    if (this.isOpen) this.syncButtons();
  }
}

const sliders = new WeakMap<Editor, HistorySlider>();
let stripHooked = false;

/** Wire the slider to an editor: the strip toggle and the window event. */
export function attachHistorySlider(
  editor: Editor,
  folioId: () => string,
): () => void {
  if (!document.getElementById("tw-history-slider-styles")) {
    const style = document.createElement("style");
    style.id = "tw-history-slider-styles";
    style.textContent = styles;
    document.head.append(style);
  }
  const slider = new HistorySlider(editor, folioId);
  sliders.set(editor, slider);
  if (!stripHooked) {
    stripHooked = true;
    addStripExtra((view, strip) => {
      const actions = strip.querySelector(".tw-chg-status__actions") ?? strip;
      const b = document.createElement("button");
      b.type = "button";
      b.className = "tw-chg-btn tw-chg-status__history";
      b.textContent = "History";
      b.setAttribute("aria-label", "Scrub through saved versions");
      b.addEventListener("mousedown", (e) => e.preventDefault());
      b.addEventListener("click", (e) => {
        e.preventDefault();
        window.dispatchEvent(
          new CustomEvent<HistorySliderDetail>(HISTORY_SLIDER_EVENT, {
            detail: {},
          }),
        );
        void view;
      });
      actions.append(b);
    });
  }
  const onToggle = (event: Event) => {
    const detail = (event as CustomEvent<HistorySliderDetail>).detail ?? {};
    slider.toggle(detail.open);
  };
  const onUpdate = () => slider.refresh();
  window.addEventListener(HISTORY_SLIDER_EVENT, onToggle);
  editor.on("transaction", onUpdate);
  return () => {
    window.removeEventListener(HISTORY_SLIDER_EVENT, onToggle);
    editor.off("transaction", onUpdate);
    slider.close();
    sliders.delete(editor);
  };
}
