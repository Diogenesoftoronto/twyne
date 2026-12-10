/**
 * Track changes for synced copies: when a newer copy of the open piece
 * replaces the text on the page (another device, another tab, a settled sync
 * conflict), show what changed in the text itself, the way a word processor's
 * suggesting mode does.
 *
 *  - Removed words are struck through in red where they stood; new words get
 *    a soft green highlight with an underline. A removed paragraph appears
 *    struck through in place; an added paragraph is highlighted.
 *  - Hovering or focusing a change shows a small chip above it: where it came
 *    from, "Keep" and "Undo". Undo puts the previous text back as an ordinary,
 *    undoable edit that saves and syncs.
 *  - On a wide editor each change also gets a short editor's note in the
 *    right margin, in the house margin-slip style, aligned to its passage;
 *    the note carries the buttons and the chip only shows on hover.
 *  - A quiet status strip under the page counts the changes and offers
 *    previous/next (Alt+F5 / Shift+Alt+F5), Keep all and Restore all.
 *
 * Every mark is a ProseMirror decoration. Struck-through text is a widget, so
 * it is never part of the document: it cannot be saved, copied, counted or
 * exported. Nothing here is a dialog and nothing opens on its own. The diff
 * runs once per incoming copy, off the main thread (block-diff-client), and
 * only for the open piece; afterwards marks follow the text by mapping.
 *
 * The same machinery previews a past version ("history" mode, see
 * `previewVersion`): the page turns read-only and shows how that version
 * differs from the current text, with the colours read the other way round.
 */
import type { Editor } from "@tiptap/core";
import {
  DOMParser as PMDOMParser,
  Fragment,
  type Node as PMNode,
} from "@tiptap/pm/model";
import { Mapping, type Mappable } from "@tiptap/pm/transform";
import {
  Plugin,
  PluginKey,
  type EditorState,
  type Transaction,
} from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import type { BlockDiffHunk } from "../../../utils/block-diff";
import { computeBlockDiff } from "../../../utils/block-diff-client";
import { deviceName, incomingOrigin } from "../../../utils/device-label";
import { timeAgo } from "../../../utils/time-ago";
import styles from "./track-changes.css?inline";

export type ChangeKind = BlockDiffHunk["kind"];

/** Who wrote the copy a change came from. */
export interface ChangeOrigin {
  /** Device label ("iPad"), or undefined when the copy carried none. */
  device?: string;
  /** When that copy was written. */
  at: number;
}

export interface LiveHunk {
  id: number;
  kind: ChangeKind;
  /** Current-document range of the hunk's blocks; from === to for removals. */
  from: number;
  to: number;
  /** The previous top-level blocks this hunk replaced. */
  before: PMNode[];
  /** New-word ranges (document positions) inside a modified passage. */
  words: Array<[number, number]>;
  /** Removed words inside a modified passage, at the position they stood. */
  dels: Array<{ pos: number; text: string }>;
  origin?: ChangeOrigin;
}

export type TrackMode = "incoming" | "history";

interface TrackState {
  hunks: LiveHunk[];
  mode: TrackMode;
  /** Incoming changes set aside while a past version is previewed. */
  stash: LiveHunk[];
  /** Label of the previewed version (history mode). */
  version: string | null;
  deco: DecorationSet;
}

type Meta =
  | { type: "set"; hunks: LiveHunk[] }
  | { type: "drop"; ids: number[] }
  | { type: "clear" }
  | { type: "history"; hunks: LiveHunk[]; version: string }
  | { type: "history-exit" };

export const trackChangesKey = new PluginKey<TrackState>("twyneTrackChanges");

/* ── Reading blocks out of a document ─────────────────────────────── */

export interface DocBlocks {
  keys: string[];
  texts: string[];
  /** Start position of each top-level block. */
  starts: number[];
  nodes: PMNode[];
}

/** Text of a block from its text nodes only, so offsets map back exactly. */
export function blockText(node: PMNode): string {
  let text = "";
  node.descendants((child) => {
    if (child.isText) text += child.text ?? "";
    else if (child.isTextblock && text) text += "\n";
    return true;
  });
  return text;
}

export function readBlocks(doc: PMNode): DocBlocks {
  const out: DocBlocks = { keys: [], texts: [], starts: [], nodes: [] };
  doc.forEach((node, offset) => {
    out.nodes.push(node);
    out.starts.push(offset);
    out.texts.push(blockText(node));
    // Type, marks and text: a retyped or restyled block counts as changed.
    out.keys.push(node.toString());
  });
  return out;
}

/** Document position of each character of `blockText(node)` at `start`. */
function charPositions(node: PMNode, start: number): number[] {
  const positions: number[] = [];
  let sawText = false;
  node.descendants((child, pos) => {
    if (child.isText) {
      const base = start + 1 + pos;
      for (let i = 0; i < (child.text ?? "").length; i++)
        positions.push(base + i);
      sawText = true;
    } else if (child.isTextblock && sawText) {
      positions.push(start + 1 + pos); // the "\n" between textblocks
    }
    return true;
  });
  return positions;
}

/** Document position for a character offset (or the end) of a passage. */
function positionAt(positions: number[], offset: number, fallback: number) {
  for (let o = offset; o < positions.length; o++)
    if (positions[o]! >= 0) return positions[o]!;
  for (let o = Math.min(offset, positions.length) - 1; o >= 0; o--)
    if (positions[o]! >= 0) return positions[o]! + 1;
  return fallback;
}

/** Turn index-based hunks from the worker into live, position-based ones. */
export function toLiveHunks(
  before: DocBlocks,
  after: DocBlocks,
  hunks: BlockDiffHunk[],
  docSize: number,
  firstId = 1,
  origin?: ChangeOrigin,
): LiveHunk[] {
  let id = firstId;
  const endOf = (i: number) =>
    i < after.starts.length ? after.starts[i]! : docSize;
  return hunks.map((hunk) => {
    const from = endOf(hunk.afterStart);
    const to =
      hunk.afterEnd > hunk.afterStart
        ? after.starts[hunk.afterEnd - 1]! +
          after.nodes[hunk.afterEnd - 1]!.nodeSize
        : from;
    const words: Array<[number, number]> = [];
    const dels: Array<{ pos: number; text: string }> = [];
    if (hunk.kind === "modified") {
      // Offsets are over the after blocks' texts joined with "\n".
      const positions: number[] = [];
      for (let i = hunk.afterStart; i < hunk.afterEnd; i++) {
        if (i > hunk.afterStart) positions.push(-1);
        positions.push(...charPositions(after.nodes[i]!, after.starts[i]!));
      }
      for (const [start, end] of hunk.inserted) {
        let runStart = -1;
        let prev = -1;
        for (let o = start; o < end && o < positions.length; o++) {
          const pos = positions[o]!;
          if (pos >= 0 && runStart >= 0 && pos === prev + 1) {
            prev = pos;
            continue;
          }
          if (runStart >= 0) words.push([runStart, prev + 1]);
          runStart = pos;
          prev = pos;
        }
        if (runStart >= 0) words.push([runStart, prev + 1]);
      }
      for (const del of hunk.deleted ?? []) {
        const text = del.text.replace(/\s*\n\s*/g, " ");
        if (!text.trim()) continue;
        dels.push({ pos: positionAt(positions, del.at, to - 1), text });
      }
    }
    return {
      id: id++,
      kind: hunk.kind,
      from,
      to,
      before: before.nodes.slice(hunk.beforeStart, hunk.beforeEnd),
      words: words.filter(([a, b]) => a >= 0 && b > a),
      dels,
      ...(origin ? { origin } : {}),
    };
  });
}

/* ── Plugin ───────────────────────────────────────────────────────── */

function mapHunks(hunks: LiveHunk[], tr: { mapping: Mappable }): LiveHunk[] {
  const out: LiveHunk[] = [];
  for (const hunk of hunks) {
    const from = tr.mapping.map(hunk.from, hunk.kind === "removed" ? -1 : 1);
    const to = tr.mapping.map(hunk.to, -1);
    // A passage the writer deleted outright has nothing left to mark.
    if (hunk.kind !== "removed" && to <= from) continue;
    const words = hunk.words
      .map(
        ([a, b]) =>
          [tr.mapping.map(a, 1), tr.mapping.map(b, -1)] as [number, number],
      )
      .filter(([a, b]) => b > a);
    const dels = hunk.dels
      .map((del) => ({ ...del, pos: tr.mapping.map(del.pos, -1) }))
      .filter((del) => del.pos > from && del.pos < to);
    out.push({
      ...hunk,
      from,
      to: hunk.kind === "removed" ? from : to,
      words,
      dels,
    });
  }
  return out;
}

function sameHunks(a: LiveHunk[], b: LiveHunk[]): boolean {
  return (
    a.length === b.length &&
    a.every(
      (h, i) =>
        h.kind === b[i]!.kind &&
        h.from === b[i]!.from &&
        h.to === b[i]!.to &&
        h.words.length === b[i]!.words.length &&
        h.dels.length === b[i]!.dels.length,
    )
  );
}

function sameBlocks(a: PMNode, b: PMNode): boolean {
  if (a.childCount !== b.childCount || a.content.size !== b.content.size)
    return false;
  for (let i = 0; i < a.childCount; i++)
    if (a.child(i).toString() !== b.child(i).toString()) return false;
  return true;
}

/**
 * How a piece of a change looks. Incoming changes read "was → now": text the
 * newer copy removed is struck, text it added is highlighted. A previewed
 * past version reads the other way: text that version lacks is struck, text
 * only it has is highlighted.
 */
function looks(mode: TrackMode) {
  const flip = mode === "history";
  return {
    current: flip ? "tw-chg-del" : "tw-chg-ins",
    previous: flip ? "tw-chg-ins" : "tw-chg-del",
    currentBlock: flip ? "tw-chg-block--del" : "tw-chg-block--ins",
    previousBlock: flip ? "tw-chg-block--ins" : "tw-chg-block--del",
  };
}

function previousBlocksWidget(hunk: LiveHunk, cls: string) {
  return () => {
    const el = document.createElement("div");
    el.className = `tw-chg-removed ${cls}`;
    el.contentEditable = "false";
    el.dataset.chg = String(hunk.id);
    for (const node of hunk.before) {
      const text = blockText(node);
      for (const line of text.split("\n")) {
        const p = document.createElement("p");
        const span = document.createElement(
          cls.endsWith("--del") ? "del" : "ins",
        );
        span.textContent = line || " ";
        p.append(span);
        el.append(p);
      }
    }
    return el;
  };
}

function buildDecorations(doc: PMNode, hunks: LiveHunk[], mode: TrackMode) {
  const decos: Decoration[] = [];
  const look = looks(mode);
  for (const hunk of hunks) {
    const data = { "data-chg": String(hunk.id) };
    if (hunk.kind === "removed") {
      decos.push(
        Decoration.widget(
          hunk.from,
          previousBlocksWidget(hunk, look.previousBlock),
          {
            side: -1,
            key: `chg-rm-${mode}-${hunk.id}`,
            ignoreSelection: true,
            marks: [],
          },
        ),
      );
      continue;
    }
    doc.nodesBetween(hunk.from, hunk.to, (node, pos) => {
      if (pos < hunk.from || pos + node.nodeSize > hunk.to) return false;
      decos.push(
        Decoration.node(pos, pos + node.nodeSize, {
          class: `tw-chg tw-chg--${hunk.kind}${
            hunk.kind === "added" ? ` ${look.currentBlock}` : ""
          }`,
          ...data,
        }),
      );
      return false;
    });
    if (hunk.kind !== "modified") continue;
    const insStarts = new Set(hunk.words.map(([a]) => a));
    for (const [a, b] of hunk.words)
      decos.push(Decoration.inline(a, b, { class: look.current, ...data }));
    hunk.dels.forEach((del, index) => {
      decos.push(
        Decoration.widget(
          del.pos,
          () => {
            // The words are marked; the spaces around them stay plain.
            const wrap = document.createElement("span");
            wrap.className = `tw-chg-was${
              insStarts.has(del.pos) ? " tw-chg-was--then-new" : ""
            }`;
            wrap.contentEditable = "false";
            wrap.dataset.chg = String(hunk.id);
            const words = del.text.trim();
            const lead = del.text.slice(0, del.text.indexOf(words));
            const trail = del.text.slice(lead.length + words.length);
            const el = document.createElement(
              look.previous === "tw-chg-del" ? "del" : "ins",
            );
            el.className = look.previous;
            el.dataset.chg = String(hunk.id);
            el.textContent = words;
            if (lead) wrap.append(lead);
            wrap.append(el);
            if (trail) wrap.append(trail);
            return wrap;
          },
          {
            side: -1,
            marks: [],
            ignoreSelection: true,
            key: `chg-was-${mode}-${hunk.id}-${index}-${del.text.length}`,
          },
        ),
      );
    });
  }
  return DecorationSet.create(doc, decos);
}

export function trackChangesPlugin(): Plugin<TrackState> {
  return new Plugin<TrackState>({
    key: trackChangesKey,
    state: {
      init: () => ({
        hunks: [],
        mode: "incoming",
        stash: [],
        version: null,
        deco: DecorationSet.empty,
      }),
      apply(tr, prev, old, state) {
        const meta = tr.getMeta(trackChangesKey) as Meta | undefined;
        let { hunks, mode, stash, version } = prev;
        if (tr.docChanged && (hunks.length || stash.length)) {
          const mapped = mapHunks(hunks, tr);
          // A wholesale replace with the same blocks (a layout re-seeding the
          // editor with identical text) would map every mark away: keep them.
          const keep =
            mapped.length < hunks.length && sameBlocks(old.doc, state.doc);
          hunks = keep ? hunks : mapped;
          if (stash.length && !keep) stash = mapHunks(stash, tr);
        }
        if (meta?.type === "set") {
          // The same changes found again (a repeated sync of the same copy)
          // keep their identity, so a chip or note in use stays put.
          const target = mode === "history" ? stash : hunks;
          const next = sameHunks(target, meta.hunks) ? target : meta.hunks;
          if (mode === "history") stash = next;
          else hunks = next;
        } else if (meta?.type === "drop") {
          const ids = new Set(meta.ids);
          hunks = hunks.filter((h) => !ids.has(h.id));
        } else if (meta?.type === "clear") hunks = [];
        else if (meta?.type === "history") {
          if (mode === "incoming") stash = hunks;
          mode = "history";
          hunks = meta.hunks;
          version = meta.version;
        } else if (meta?.type === "history-exit" && mode === "history") {
          mode = "incoming";
          hunks = stash;
          stash = [];
          version = null;
        }
        if (
          hunks === prev.hunks &&
          mode === prev.mode &&
          stash === prev.stash &&
          !tr.docChanged
        )
          return prev;
        const deco = hunks.length
          ? buildDecorations(state.doc, hunks, mode)
          : DecorationSet.empty;
        return { hunks, mode, stash, version, deco };
      },
    },
    props: {
      decorations: (state) => trackChangesKey.getState(state)?.deco,
      // A previewed version is read-only; the chip and notes still act.
      editable: (state) => trackChangesKey.getState(state)?.mode !== "history",
      handleKeyDown(view, event) {
        return chromeFor(view)?.handleKey(event) ?? false;
      },
    },
    view: (view) => new TrackChrome(view),
  });
}

/* ── Commands ─────────────────────────────────────────────────────── */

export function getChanges(state: EditorState): LiveHunk[] {
  return trackChangesKey.getState(state)?.hunks ?? [];
}

export function trackMode(state: EditorState): TrackMode {
  return trackChangesKey.getState(state)?.mode ?? "incoming";
}

/** Move to the next (1) or previous (-1) change and focus its actions. */
export function stepChange(view: EditorView, dir: 1 | -1) {
  chromeFor(view)?.step(dir);
}

/** Accept the newer text for one change: just drop its marks. */
export function keepChange(view: EditorView, id: number) {
  view.dispatch(
    view.state.tr.setMeta(trackChangesKey, {
      type: "drop",
      ids: [id],
    } satisfies Meta),
  );
}

export function keepAllChanges(view: EditorView) {
  view.dispatch(
    view.state.tr.setMeta(trackChangesKey, { type: "clear" } satisfies Meta),
  );
}

/** Apply restores for `hunks` (any order) to `tr`, last position first. */
export function applyRestores(tr: Transaction, hunks: LiveHunk[]): Transaction {
  for (const hunk of [...hunks].sort((a, b) => b.from - a.from)) {
    // The previous text may come from an editor that has since remounted,
    // with its own schema instance: rebuild the nodes in this one.
    const schema = tr.doc.type.schema;
    const content = Fragment.fromArray(
      hunk.before.map((node) =>
        node.type.schema === schema ? node : schema.nodeFromJSON(node.toJSON()),
      ),
    );
    if (hunk.kind === "removed") tr.insert(hunk.from, content);
    else if (hunk.kind === "added") tr.delete(hunk.from, hunk.to);
    else tr.replaceWith(hunk.from, hunk.to, content);
  }
  return tr;
}

/** Put the previous text back for one change, as an ordinary edit. */
export function restoreChange(view: EditorView, id: number) {
  const hunk = getChanges(view.state).find((h) => h.id === id);
  if (!hunk) return;
  const tr = applyRestores(view.state.tr, [hunk]);
  tr.setMeta(trackChangesKey, { type: "drop", ids: [id] } satisfies Meta);
  if (tr.doc.childCount === 0) return;
  view.dispatch(tr);
}

export function restoreAllChanges(view: EditorView) {
  const hunks = getChanges(view.state);
  if (!hunks.length) return;
  const tr = applyRestores(view.state.tr, hunks);
  tr.setMeta(trackChangesKey, { type: "clear" } satisfies Meta);
  view.dispatch(tr);
}

/** The text as it was before the current changes (writer's edits kept). */
function documentBeforeChanges(state: EditorState): PMNode {
  const track = trackChangesKey.getState(state);
  // While a past version is previewed, the incoming changes wait in stash.
  const hunks = track?.mode === "history" ? track.stash : (track?.hunks ?? []);
  if (!hunks.length) return state.doc;
  return applyRestores(state.tr, hunks).doc;
}

/* ── Words for the chip and the notes ─────────────────────────────── */

function clip(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
}

/** A short excerpt of the previous text, around where it first differs. */
function wasExcerpt(hunk: LiveHunk, doc: PMNode): string {
  const before = hunk.before.map(blockText).join(" ").replace(/\s+/g, " ");
  if (hunk.kind !== "modified") return clip(before, 70);
  const after = doc.textBetween(hunk.from, hunk.to, " ", "");
  let i = 0;
  while (i < before.length && i < after.length && before[i] === after[i]) i++;
  // Back up to a word boundary so the excerpt opens on a whole word.
  let start = Math.max(0, i - 18);
  while (start > 0 && before[start - 1] !== " ") start--;
  const body = clip(before.slice(start), 54);
  return `${start > 0 ? "…" : ""}${body}`;
}

function originText(origin: ChangeOrigin | undefined): string {
  const device = deviceName(origin?.device);
  const when = origin ? timeAgo(origin.at) : "";
  return `From ${device}${when ? ` · ${when}` : ""}`;
}

interface NoteCopy {
  kicker: string;
  text: string;
  actions: Array<{ label: string; act: "keep" | "undo"; aria: string }>;
}

function noteCopy(
  hunk: LiveHunk,
  doc: PMNode,
  mode: TrackMode,
  version: string | null,
): NoteCopy {
  if (mode === "history") {
    const back = {
      label: "Bring this back",
      act: "undo" as const,
      aria: `Bring back this passage as it was in ${version ?? "that version"}`,
    };
    const keep = {
      label: "Keep now",
      act: "keep" as const,
      aria: "Keep the current text",
    };
    if (hunk.kind === "removed")
      return {
        kicker: "Cut since",
        text: `“${wasExcerpt(hunk, doc)}”`,
        actions: [back, keep],
      };
    if (hunk.kind === "added")
      return {
        kicker: "Not in that version",
        text: `“${clip(doc.textBetween(hunk.from, hunk.to, " ", ""), 70)}”`,
        actions: [back, keep],
      };
    return {
      kicker: "Different then",
      text: `then “${wasExcerpt(hunk, doc)}”`,
      actions: [back, keep],
    };
  }
  const device = deviceName(hunk.origin?.device);
  if (hunk.kind === "removed")
    return {
      kicker: "Removed",
      text: `“${wasExcerpt(hunk, doc)}”`,
      actions: [
        { label: "Bring back", act: "undo", aria: "Bring back this passage" },
        { label: "Keep", act: "keep", aria: "Keep it removed" },
      ],
    };
  if (hunk.kind === "added")
    return {
      kicker: `Added on ${device}`,
      text: `“${clip(doc.textBetween(hunk.from, hunk.to, " ", ""), 70)}”`,
      actions: [
        { label: "Keep", act: "keep", aria: "Keep this passage" },
        { label: "Remove", act: "undo", aria: "Remove this passage" },
      ],
    };
  return {
    kicker: `Changed on ${device}`,
    text: `was “${wasExcerpt(hunk, doc)}”`,
    actions: [
      { label: "Keep", act: "keep", aria: "Keep this change" },
      { label: "Undo", act: "undo", aria: "Undo this change" },
    ],
  };
}

/* ── The chrome: status strip, hover chip, margin notes ───────────── */

/** Editor width at which notes appear in the margin. */
export const NOTES_MIN_WIDTH = 1100;
const NOTE_WIDTH = 240;
const NOTE_GAP = 8;

const chromes = new WeakMap<EditorView, TrackChrome>();
function chromeFor(view: EditorView): TrackChrome | undefined {
  return chromes.get(view);
}

function button(
  label: string,
  aria: string,
  action: () => void,
  extra = "",
): HTMLButtonElement {
  const b = document.createElement("button");
  b.type = "button";
  b.className = `tw-chg-btn ${extra}`.trim();
  b.textContent = label;
  b.setAttribute("aria-label", aria);
  b.addEventListener("mousedown", (e) => e.preventDefault());
  b.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    action();
  });
  return b;
}

class TrackChrome {
  private strip: HTMLElement | null = null;
  private count: HTMLElement | null = null;
  private layer: HTMLElement | null = null;
  private chip: HTMLElement | null = null;
  private notes: HTMLElement | null = null;
  private noteEls = new Map<number, HTMLElement>();
  /** Change under the pointer. */
  private hot: number | null = null;
  /** Change reached by keyboard or by the caret. */
  private active: number | null = null;
  /** The active change came from Alt+F5 (focus is in the chip or note). */
  private viaKeys = false;
  private wide = false;
  private hideTimer: ReturnType<typeof setTimeout> | null = null;
  private frame = 0;
  private resize: ResizeObserver | null = null;
  private shownHunks: LiveHunk[] | null = null;
  private shownMode: TrackMode | null = null;
  /** Extra controls a caller (the history slider) puts in the strip. */
  static stripExtras: Array<(view: EditorView, strip: HTMLElement) => void> =
    [];

  constructor(private view: EditorView) {
    chromes.set(view, this);
    view.dom.addEventListener("mouseover", this.onTextOver);
    view.dom.addEventListener("mouseout", this.onTextOut);
    this.update(view);
  }

  /* Events from the manuscript */

  private onTextOver = (event: MouseEvent) => {
    const el = (event.target as HTMLElement | null)?.closest<HTMLElement>(
      "[data-chg]",
    );
    if (!el || !this.view.dom.contains(el)) return;
    this.setHot(Number(el.dataset.chg));
  };

  private onTextOut = (event: MouseEvent) => {
    const to = event.relatedTarget as Node | null;
    if (to && this.layer?.contains(to)) return;
    const el = (to as HTMLElement | null)?.closest?.("[data-chg]");
    if (el && this.view.dom.contains(el)) return;
    this.scheduleCool();
  };

  private onLayerOver = (event: MouseEvent) => {
    const target = event.target as HTMLElement | null;
    if (target?.closest(".tw-chg-chip")) {
      this.cancelCool();
      return;
    }
    const note = target?.closest<HTMLElement>("[data-chg-note]");
    if (note) this.setHot(Number(note.dataset.chgNote));
  };

  private onLayerOut = (event: MouseEvent) => {
    const to = event.relatedTarget as Node | null;
    if (to && (this.layer?.contains(to) || this.view.dom.contains(to))) {
      const el = (to as HTMLElement).closest?.("[data-chg],[data-chg-note]");
      if (el || this.chip?.contains(to)) return;
    }
    this.scheduleCool();
  };

  private onLayerFocus = (event: FocusEvent) => {
    const target = event.target as HTMLElement | null;
    const owner = target?.closest<HTMLElement>(
      "[data-chg-note],[data-chg-chip]",
    );
    const id = Number(owner?.dataset.chgNote ?? owner?.dataset.chgChip);
    if (Number.isFinite(id) && id !== this.active) {
      this.active = id;
      this.paint();
    }
  };

  private onLayerKey = (event: KeyboardEvent) => {
    if (this.handleKey(event)) event.preventDefault();
  };

  handleKey(event: KeyboardEvent): boolean {
    const hunks = getChanges(this.view.state);
    if (!hunks.length) return false;
    if (event.key === "F5" && event.altKey) {
      this.step(event.shiftKey ? -1 : 1);
      return true;
    }
    if (event.key === "Escape" && this.active !== null) {
      const inLayer = this.layer?.contains(document.activeElement);
      this.active = null;
      this.viaKeys = false;
      this.paint();
      if (inLayer) this.view.focus();
      return true;
    }
    return false;
  }

  private setHot(id: number | null) {
    this.cancelCool();
    if (this.hot === id) return;
    this.hot = id;
    this.paint();
  }

  private scheduleCool() {
    this.cancelCool();
    this.hideTimer = setTimeout(() => {
      this.hideTimer = null;
      this.hot = null;
      this.paint();
    }, 180);
  }

  private cancelCool() {
    if (this.hideTimer) clearTimeout(this.hideTimer);
    this.hideTimer = null;
  }

  /* Navigation */

  step(dir: 1 | -1) {
    const hunks = getChanges(this.view.state);
    if (!hunks.length) return;
    let index = hunks.findIndex((h) => h.id === this.active);
    if (index < 0) {
      // From the caret: the first change after it (or before it, going back).
      const caret = this.view.state.selection.from;
      index =
        dir > 0
          ? hunks.findIndex((h) => h.from >= caret) - 1
          : (() => {
              for (let i = hunks.length - 1; i >= 0; i--)
                if (hunks[i]!.to <= caret) return i + 1;
              return hunks.length;
            })();
      if (dir > 0 && index === -2) index = hunks.length - 1;
    }
    const next = hunks[(index + dir + hunks.length * 2) % hunks.length]!;
    this.active = next.id;
    this.viaKeys = true;
    this.hot = null;
    this.paint();
    const target = this.view.dom.querySelector(`[data-chg="${next.id}"]`);
    target?.scrollIntoView({ block: "center", behavior: "smooth" });
    this.focusActions(next.id);
  }

  /** Focus a change's actions so Enter keeps or undoes it right away. */
  private focusActions(id: number) {
    requestAnimationFrame(() => {
      const scope = this.wide
        ? this.noteEls.get(id)
        : this.chip?.dataset.chgChip === String(id)
          ? this.chip
          : null;
      scope?.querySelector<HTMLButtonElement>("button")?.focus({
        preventScroll: true,
      });
    });
  }

  /* Rendering */

  update(view: EditorView) {
    this.view = view;
    const track = trackChangesKey.getState(view.state);
    const hunks = track?.hunks ?? [];
    const mode = track?.mode ?? "incoming";
    this.updateStrip(hunks, mode);
    if (!hunks.length) {
      this.teardownLayer();
      this.active = null;
      this.hot = null;
      this.shownHunks = hunks;
      return;
    }
    if (this.active !== null && !hunks.some((h) => h.id === this.active))
      this.active = null;
    if (this.hot !== null && !hunks.some((h) => h.id === this.hot))
      this.hot = null;
    // The caret inside a change shows its chip, without taking focus.
    if (view.hasFocus()) this.viaKeys = false;
    if (!this.viaKeys && view.hasFocus()) {
      const head = view.state.selection.head;
      const at = hunks.find((h) =>
        h.kind === "removed" ? head === h.from : head > h.from && head < h.to,
      );
      this.active = at?.id ?? null;
    }
    if (this.shownHunks !== hunks || this.shownMode !== mode) {
      this.shownHunks = hunks;
      this.shownMode = mode;
      this.renderNotes(hunks, mode, track?.version ?? null);
    }
    this.schedule();
  }

  private updateStrip(hunks: LiveHunk[], mode: TrackMode) {
    const n = hunks.length;
    // A previewed version has its own bar (the history slider).
    const show = n > 0 && mode === "incoming";
    if (!show) {
      this.strip?.remove();
      this.strip = null;
      return;
    }
    if (!this.strip) this.strip = this.buildStrip();
    this.count!.textContent = `${n} ${n === 1 ? "change" : "changes"} since this device last synced`;
  }

  private buildStrip() {
    const el = document.createElement("div");
    el.className = "tw-chg-status";
    el.setAttribute("role", "status");
    el.setAttribute("aria-live", "polite");
    const count = document.createElement("span");
    count.className = "tw-chg-status__count";
    const nav = document.createElement("span");
    nav.className = "tw-chg-status__actions";
    nav.append(
      button("‹", "Previous change (Shift+Alt+F5)", () => this.step(-1)),
      button("›", "Next change (Alt+F5)", () => this.step(1)),
      button("Keep all", "Keep all changes", () => keepAllChanges(this.view)),
      button("Restore all", "Restore all previous text", () =>
        restoreAllChanges(this.view),
      ),
    );
    el.append(count, nav);
    this.count = count;
    for (const extra of TrackChrome.stripExtras) extra(this.view, el);
    // In the page's flow, under the manuscript: never over it.
    this.view.dom.insertAdjacentElement("afterend", el);
    return el;
  }

  private ensureLayer(): HTMLElement | null {
    if (this.layer?.isConnected) return this.layer;
    const host = this.view.dom.parentElement;
    if (!host) return null;
    if (getComputedStyle(host).position === "static")
      host.style.position = "relative";
    const layer = document.createElement("div");
    layer.className = "tw-chg-layer";
    layer.addEventListener("mouseover", this.onLayerOver);
    layer.addEventListener("mouseout", this.onLayerOut);
    layer.addEventListener("focusin", this.onLayerFocus);
    layer.addEventListener("keydown", this.onLayerKey);
    const notes = document.createElement("div");
    notes.className = "tw-chg-notes";
    notes.setAttribute("role", "list");
    notes.setAttribute("aria-label", "Changes in the margin");
    const chip = document.createElement("div");
    chip.className = "tw-chg-chip";
    chip.setAttribute("role", "group");
    chip.hidden = true;
    layer.append(notes, chip);
    host.append(layer);
    this.layer = layer;
    this.notes = notes;
    this.chip = chip;
    if (typeof ResizeObserver !== "undefined") {
      this.resize = new ResizeObserver(() => this.schedule());
      this.resize.observe(this.view.dom);
    }
    window.addEventListener("resize", this.onResize);
    return layer;
  }

  private onResize = () => this.schedule();

  private teardownLayer() {
    this.cancelCool();
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.resize?.disconnect();
    this.resize = null;
    window.removeEventListener("resize", this.onResize);
    this.layer?.remove();
    this.layer = this.notes = this.chip = null;
    this.noteEls.clear();
    this.view.dom.parentElement?.classList.remove("tw-chg-has-notes");
    this.wide = false;
  }

  private act(id: number, act: "keep" | "undo") {
    const index = getChanges(this.view.state).findIndex((h) => h.id === id);
    const hadFocus = this.layer?.contains(document.activeElement);
    if (act === "keep") keepChange(this.view, id);
    else restoreChange(this.view, id);
    // Keep the keyboard flowing: on to the next change, or back to the text.
    if (!hadFocus) return;
    const left = getChanges(this.view.state);
    if (!left.length) {
      this.view.focus();
      return;
    }
    this.active = left[Math.min(index, left.length - 1)]!.id;
    this.viaKeys = true;
    this.hot = null;
    this.paint();
    this.focusActions(this.active);
  }

  private renderNotes(
    hunks: LiveHunk[],
    mode: TrackMode,
    version: string | null,
  ) {
    if (!this.ensureLayer()) return;
    const doc = this.view.state.doc;
    const keep = new Set<number>();
    for (const hunk of hunks) {
      keep.add(hunk.id);
      const copy = noteCopy(hunk, doc, mode, version);
      let note = this.noteEls.get(hunk.id);
      if (!note) {
        note = document.createElement("div");
        note.setAttribute("role", "listitem");
        note.dataset.chgNote = String(hunk.id);
        this.notes!.append(note);
        this.noteEls.set(hunk.id, note);
      }
      const accent =
        mode === "history"
          ? "var(--color-cobalt)"
          : hunk.kind === "removed"
            ? "var(--color-vermilion)"
            : hunk.kind === "added"
              ? "var(--color-accent-green)"
              : "var(--color-mustard, var(--color-ink-light))";
      note.className = `flow-card tw-chg-note tw-chg-note--${hunk.kind}`;
      note.style.setProperty("--flow-accent", accent);
      note.replaceChildren();
      const head = document.createElement("div");
      head.className = "flow-card__head";
      const kicker = document.createElement("span");
      kicker.className = "flow-card__kicker";
      kicker.textContent = copy.kicker;
      head.append(kicker);
      if (mode === "incoming" && hunk.origin) {
        const when = document.createElement("span");
        when.className = "tw-chg-note__when";
        when.textContent = timeAgo(hunk.origin.at);
        head.append(when);
      }
      const text = document.createElement("p");
      text.className = "flow-card__text tw-chg-note__text";
      text.textContent = copy.text;
      const actions = document.createElement("div");
      actions.className = "tw-chg-note__actions";
      copy.actions.forEach((a, i) =>
        actions.append(
          button(
            a.label,
            a.aria,
            () => this.act(hunk.id, a.act),
            i === 0 ? "tw-chg-btn--primary" : "",
          ),
        ),
      );
      note.append(head, text, actions);
    }
    for (const [id, el] of this.noteEls)
      if (!keep.has(id)) {
        el.remove();
        this.noteEls.delete(id);
      }
  }

  private schedule() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.layout();
    });
  }

  /** Where notes go: beside the text on a wide editor, otherwise nowhere. */
  private notesPlacement(host: HTMLElement): number | null {
    const scroller =
      this.view.dom.closest<HTMLElement>(".manuscript-scroller") ??
      host.parentElement ??
      host;
    if (scroller.clientWidth < NOTES_MIN_WIDTH) return null;
    const hostRect = host.getBoundingClientRect();
    const paginated = !!this.view.dom.closest(".is-paginated");
    if (!paginated) {
      // Make room inside the page: the text column narrows while changes
      // are under review, and the notes sit in the space it leaves.
      host.classList.add("tw-chg-has-notes");
      return hostRect.width - NOTE_WIDTH;
    }
    // Pages have a set width: use the room beside the sheet, if any.
    const canvas = this.view.dom.closest<HTMLElement>(".page-canvas") ?? host;
    const room =
      scroller.getBoundingClientRect().right -
      canvas.getBoundingClientRect().right;
    if (room < NOTE_WIDTH + 32) return null;
    return canvas.getBoundingClientRect().right - hostRect.left + 16;
  }

  private anchorRect(hunk: LiveHunk): DOMRect | null {
    const view = this.view;
    if (hunk.kind === "removed") {
      const el = view.dom.querySelector(
        `.tw-chg-removed[data-chg="${hunk.id}"]`,
      );
      return el?.getBoundingClientRect() ?? null;
    }
    const first = view.dom.querySelector(
      `.tw-chg-ins[data-chg="${hunk.id}"], .tw-chg-del[data-chg="${hunk.id}"]`,
    );
    if (first && hunk.kind === "modified")
      return first.getClientRects()[0] ?? first.getBoundingClientRect();
    try {
      const c = view.coordsAtPos(Math.min(hunk.from + 1, hunk.to));
      return new DOMRect(c.left, c.top, 1, c.bottom - c.top);
    } catch {
      return null;
    }
  }

  private layout() {
    const layer = this.layer;
    const host = this.view.dom.parentElement;
    const hunks = getChanges(this.view.state);
    if (!layer || !host || !hunks.length) return;
    const hostRect = host.getBoundingClientRect();
    const left = this.notesPlacement(host);
    const wide = left !== null;
    if (!wide) host.classList.remove("tw-chg-has-notes");
    this.wide = wide;
    layer.classList.toggle("is-wide", wide);
    this.notes!.hidden = !wide;
    if (wide) {
      this.notes!.style.left = `${left}px`;
      this.notes!.style.width = `${NOTE_WIDTH}px`;
      // Each note level with its passage; a crowded stretch stacks downward.
      const placed = hunks
        .map((hunk) => {
          const block =
            hunk.kind === "removed"
              ? this.anchorRect(hunk)
              : (() => {
                  try {
                    const c = this.view.coordsAtPos(
                      Math.min(hunk.from + 1, hunk.to),
                    );
                    return { top: c.top };
                  } catch {
                    return null;
                  }
                })();
          return { hunk, top: block ? block.top - hostRect.top : 0 };
        })
        .sort((a, b) => a.top - b.top);
      let floor = -Infinity;
      for (const { hunk, top } of placed) {
        const el = this.noteEls.get(hunk.id);
        if (!el) continue;
        const y = Math.max(top - 4, floor);
        el.style.top = `${Math.round(y)}px`;
        floor = y + el.offsetHeight + NOTE_GAP;
      }
    }
    this.paint();
  }

  /** Highlight the hot change everywhere and place the chip. */
  private paint() {
    const hunks = getChanges(this.view.state);
    const lit = this.hot ?? this.active;
    this.paintHot(lit);
    for (const [id, el] of this.noteEls)
      el.classList.toggle("is-hovered", id === lit);
    const chip = this.chip;
    const host = this.view.dom.parentElement;
    if (!chip || !host) return;
    // Wide: the note carries the buttons, the chip is a hover-only caption.
    // Narrow: the chip shows for hover, the caret, or keyboard navigation.
    const id = this.wide ? this.hot : (this.hot ?? this.active);
    const hunk = hunks.find((h) => h.id === id);
    const rect = hunk ? this.anchorRect(hunk) : null;
    if (!hunk || !rect) {
      if (!chip.contains(document.activeElement)) chip.hidden = true;
      return;
    }
    const mode = trackMode(this.view.state);
    const version = trackChangesKey.getState(this.view.state)?.version ?? null;
    if (
      chip.dataset.chgChip !== String(hunk.id) ||
      chip.dataset.wide !== String(this.wide)
    ) {
      chip.dataset.chgChip = String(hunk.id);
      chip.dataset.wide = String(this.wide);
      chip.replaceChildren();
      const n = hunks.findIndex((h) => h.id === hunk.id) + 1;
      chip.setAttribute("aria-label", `Change ${n} of ${hunks.length}`);
      const meta = document.createElement("span");
      meta.className = "tw-chg-chip__meta";
      meta.textContent =
        mode === "history"
          ? `In ${version ?? "that version"}`
          : originText(hunk.origin);
      chip.append(meta);
      if (!this.wide) {
        chip.append(
          button(
            "✓ Keep",
            mode === "history" ? "Keep the current text" : "Keep this change",
            () => this.act(hunk.id, "keep"),
            "tw-chg-btn--keep",
          ),
          button(
            mode === "history" ? "↶ Bring back" : "✕ Undo",
            mode === "history"
              ? "Bring back this passage from that version"
              : "Undo this change",
            () => this.act(hunk.id, "undo"),
            "tw-chg-btn--undo",
          ),
        );
      }
    }
    chip.hidden = false;
    const hostRect = host.getBoundingClientRect();
    const width = chip.offsetWidth;
    const height = chip.offsetHeight;
    let top = rect.top - hostRect.top - height - 6;
    if (rect.top - height - 6 < 0) top = rect.bottom - hostRect.top + 6;
    const maxLeft = Math.max(0, hostRect.width - width);
    const leftPx = Math.min(
      Math.max(0, rect.left - hostRect.left - 6),
      maxLeft,
    );
    chip.style.top = `${Math.round(top)}px`;
    chip.style.left = `${Math.round(leftPx)}px`;
  }

  private hotStyle: HTMLStyleElement | null = null;
  private hotShown: number | null = null;

  /**
   * Light one change in the text. Never by touching ProseMirror's own nodes
   * (a changed attribute makes it redraw them): a small stylesheet names the
   * change instead.
   */
  private paintHot(id: number | null) {
    if (id === this.hotShown) return;
    this.hotShown = id;
    if (id === null) {
      if (this.hotStyle) this.hotStyle.textContent = "";
      return;
    }
    if (!this.hotStyle?.isConnected) {
      this.hotStyle = document.createElement("style");
      this.hotStyle.dataset.twTrackHot = "";
      document.head.append(this.hotStyle);
    }
    const at = (sel: string) => `.ProseMirror ${sel}[data-chg="${id}"]`;
    const ins = "color-mix(in srgb, var(--chg-ins) 26%, transparent)";
    const del = "color-mix(in srgb, var(--chg-del) 10%, transparent)";
    this.hotStyle.textContent = [
      `${at(".tw-chg-ins")}, ${at(".tw-chg-block--ins")}, ${at(".tw-chg-removed.tw-chg-block--ins")} ins { background: ${ins}; }`,
      `${at(".tw-chg-block--ins")} { box-shadow: 0 0 0 0.3rem ${ins}; }`,
      `${at(".tw-chg-del")}, ${at(".tw-chg-block--del")}, ${at(".tw-chg-removed.tw-chg-block--del")} { background: ${del}; }`,
    ].join("\n");
  }

  destroy() {
    this.hotStyle?.remove();
    this.hotStyle = null;
    chromes.delete(this.view);
    this.view.dom.removeEventListener("mouseover", this.onTextOver);
    this.view.dom.removeEventListener("mouseout", this.onTextOut);
    this.teardownLayer();
    this.strip?.remove();
    this.strip = null;
  }
}

/** Let another module (the history slider) add controls to the strip. */
export function addStripExtra(
  extra: (view: EditorView, strip: HTMLElement) => void,
): void {
  TrackChrome.stripExtras.push(extra);
}

/* ── Previewing a past version ────────────────────────────────────── */

/**
 * Show how `past` differs from the current text, in place and read-only.
 * Restoring a difference (or all of them) brings that version's text back
 * as an ordinary edit. Resolves false if the editor moved on meanwhile.
 */
export async function previewVersion(
  view: EditorView,
  past: PMNode,
  version: string,
  diff: (before: DocBlocks, after: DocBlocks) => Promise<BlockDiffHunk[]> = (
    before,
    after,
  ) =>
    computeBlockDiff({
      before: before.keys,
      after: after.keys,
      beforeText: before.texts,
      afterText: after.texts,
    }),
): Promise<boolean> {
  const current = view.state.doc;
  const before = readBlocks(past);
  const after = readBlocks(current);
  const hunks = await diff(before, after);
  if (view.isDestroyed || view.state.doc !== current) return false;
  view.dispatch(
    view.state.tr
      .setMeta(trackChangesKey, {
        type: "history",
        hunks: toLiveHunks(
          before,
          after,
          hunks,
          current.content.size,
          nextId(),
        ),
        version,
      } satisfies Meta)
      .setMeta("addToHistory", false),
  );
  return true;
}

/** Leave a previewed version: the page is editable again. */
export function exitVersionPreview(view: EditorView): void {
  if (trackMode(view.state) !== "history") return;
  view.dispatch(
    view.state.tr
      .setMeta(trackChangesKey, { type: "history-exit" } satisfies Meta)
      .setMeta("addToHistory", false),
  );
}

let idCounter = 1;
function nextId(): number {
  const id = idCounter;
  idCounter += 10_000;
  return id;
}

/* ── Wiring to the editor and the sync events ─────────────────────── */

interface Pending {
  folioId: string;
  /** The previous text, or (before any editor is up) its stored HTML. */
  doc: PMNode | null;
  html?: string;
  /** When an editor-less base was taken; it goes stale after a minute. */
  at?: number;
  origin?: ChangeOrigin;
}

const UNMOUNTED_BASE_MS = 60_000;
function stale(base: Pending | null): boolean {
  return (
    !!base &&
    base.doc === null &&
    Date.now() - (base.at ?? 0) > UNMOUNTED_BASE_MS
  );
}

/** The pending base as a document of `editor`'s schema. */
function baseDoc(editor: Editor, base: Pending): PMNode {
  if (base.doc) return base.doc;
  const inert = new window.DOMParser().parseFromString(
    base.html ?? "",
    "text/html",
  );
  base.doc = PMDOMParser.fromSchema(editor.schema).parse(inert.body);
  return base.doc;
}

let live: {
  editor: Editor;
  folioId: string;
  handle?: TrackChangesHandle;
} | null = null;
/**
 * The text an editor showed just before its whole document was last replaced
 * (another code path, such as the Typst session, can install a synced copy
 * before the route announces it). Used as the base when the announcement
 * follows shortly after.
 */
let recentReplace: {
  editor: Editor;
  folioId: string;
  doc: PMNode;
  at: number;
} | null = null;
const RECENT_REPLACE_MS = 10_000;
/** Which piece each mounted editor shows, so a remount can hand marks on. */
const editorFolio = new WeakMap<Editor, string>();
let pending: Pending | null = null;

/**
 * Newer text for `folioId` is about to replace the page. Remember the text
 * the writer is looking at (with any changes still under review folded back
 * in), so the editor that shows the newer copy can mark what changed.
 * Synchronous and cheap: it keeps a reference to an immutable document.
 */
export function markIncomingChange(
  folioId: string,
  previousHtml?: string,
): void {
  if (stale(pending)) pending = null;
  if (pending?.folioId === folioId) return; // keep the oldest unseen base
  const origin = incomingOrigin(folioId);
  if (!live || live.folioId !== folioId || live.editor.isDestroyed) {
    // No editor is showing this piece yet (the page is still booting, or
    // the editor is between mounts): the one that mounts marks the changes
    // against the text the page was about to show.
    if (previousHtml !== undefined)
      pending = {
        folioId,
        doc: null,
        html: previousHtml,
        at: Date.now(),
        origin,
      };
    return;
  }
  const recent = recentReplace;
  recentReplace = null;
  if (
    recent &&
    recent.editor === live.editor &&
    recent.folioId === folioId &&
    Date.now() - recent.at < RECENT_REPLACE_MS
  ) {
    pending = { folioId, doc: recent.doc, origin };
    return;
  }
  // A preview of a past version ends when a newer copy arrives.
  exitVersionPreview(live.editor.view);
  pending = {
    folioId,
    doc: documentBeforeChanges(live.editor.state),
    origin,
  };
}

function injectStyles() {
  if (typeof document === "undefined") return;
  if (document.getElementById("tw-track-changes-styles")) return;
  const style = document.createElement("style");
  style.id = "tw-track-changes-styles";
  style.textContent = styles;
  document.head.append(style);
}

export interface TrackChangesHandle {
  /** Mark changes against a pending previous copy, if one is waiting. */
  consume(folioId: string): void;
  destroy(): void;
}

/** How long a base waits for the newer copy to reach a fresh editor. */
const WHOLESALE_WAIT_MS = 20_000;

function awaitWholesaleReplace(
  editor: Editor,
  base: Pending,
  retry: () => void,
): void {
  // The newer copy can arrive by a transaction or by a state swap that emits
  // none, so watch the document itself, briefly and cheaply (identity first).
  const started = Date.now();
  let seen = editor.state.doc;
  const timer: ReturnType<typeof setInterval> = setInterval(() => {
    const done = (): void => clearInterval(timer);
    if (pending !== base) return done();
    if (editor.isDestroyed || Date.now() - started > WHOLESALE_WAIT_MS) {
      done();
      if (pending === base) pending = null;
      return;
    }
    const doc = editor.state.doc;
    if (doc === seen) return;
    seen = doc;
    if (sameBlocks(baseDoc(editor, base), doc)) return;
    done();
    retry();
  }, 300);
}

export function attachTrackChanges(
  editor: Editor,
  folioId: string,
): TrackChangesHandle {
  injectStyles();
  if (!trackChangesKey.get(editor.state))
    editor.registerPlugin(trackChangesPlugin());
  editorFolio.set(editor, folioId);
  let generation = 0;
  const noteWholesale = ({ transaction }: { transaction: Transaction }) => {
    if (!transaction.docChanged || transaction.getMeta(trackChangesKey)) return;
    const size = transaction.before.content.size;
    const wholesale = transaction.steps.some((step) => {
      const range = step as unknown as { from?: number; to?: number };
      return range.from === 0 && (range.to ?? 0) >= size - 1;
    });
    const folio = editorFolio.get(editor);
    if (!wholesale || !folio) return;
    // editor.state is still the state before this transaction.
    recentReplace = {
      editor,
      folioId: folio,
      doc: documentBeforeChanges(editor.state),
      at: Date.now(),
    };
  };
  editor.on("beforeTransaction", noteWholesale);
  const handle: TrackChangesHandle = {
    consume(nextFolioId) {
      live = { editor, folioId: nextFolioId, handle };
      editorFolio.set(editor, nextFolioId);
      if (stale(pending)) pending = null;
      const base = pending;
      const gen = ++generation;
      const view = editor.view;
      if (!base || base.folioId !== nextFolioId) {
        exitVersionPreview(view);
        if (getChanges(view.state).length) keepAllChanges(view);
        if (base && base.folioId !== nextFolioId) pending = null;
        return;
      }
      // Left pending until marks land: an editor replaced mid-diff (remount)
      // hands the same base to its successor.
      const afterDoc = editor.state.doc;
      const before = readBlocks(baseDoc(editor, base));
      const after = readBlocks(afterDoc);
      // Edits made while the diff runs (typing, layout passes) are followed
      // by mapping, so the marks land where their text now is.
      const since = new Mapping();
      const follow = ({ transaction }: { transaction: Transaction }) => {
        if (transaction.docChanged) since.appendMapping(transaction.mapping);
      };
      editor.on("transaction", follow);
      void computeBlockDiff({
        before: before.keys,
        after: after.keys,
        beforeText: before.texts,
        afterText: after.texts,
      })
        .then((hunks) => {
          editor.off("transaction", follow);
          if (gen !== generation || editor.isDestroyed) return;
          if (!hunks.length) {
            // Same text as before: this editor may have mounted with the
            // older copy and be about to receive the newer one wholesale.
            // Keep the base briefly and look again when that happens.
            awaitWholesaleReplace(editor, base, () =>
              handle.consume(nextFolioId),
            );
            return;
          }
          let liveHunks = toLiveHunks(
            before,
            after,
            hunks,
            afterDoc.content.size,
            nextId(),
            base.origin ?? { at: Date.now() },
          );
          const now = editor.state.doc;
          if (now !== afterDoc && !sameBlocks(afterDoc, now))
            liveHunks = mapHunks(liveHunks, { mapping: since });
          if (pending === base) pending = null;
          editor.view.dispatch(
            editor.state.tr
              .setMeta(trackChangesKey, {
                type: "set",
                hunks: liveHunks,
              } satisfies Meta)
              .setMeta("addToHistory", false),
          );
        })
        .catch(() => {
          editor.off("transaction", follow);
          // No marks is the safe failure: the text itself is already right.
          if (pending === base) pending = null;
        });
    },
    destroy() {
      generation++;
      editor.off("beforeTransaction", noteWholesale);
      if (recentReplace?.editor === editor) recentReplace = null;
      // A remount (same piece, new editor) must not lose the marks: hand the
      // previous text forward so the successor marks the same changes.
      const folio = editorFolio.get(editor);
      try {
        const track = trackChangesKey.getState(editor.state);
        const incoming =
          track?.mode === "history" ? track.stash : (track?.hunks ?? []);
        if (folio && !pending && incoming.length)
          pending = {
            folioId: folio,
            doc: documentBeforeChanges(editor.state),
            origin: incoming[0]?.origin,
          };
      } catch {
        /* an editor torn down too far to read hands nothing on */
      }
      if (live?.editor === editor) live = null;
      // The successor may already be up; let it take the hand-off now.
      else if (
        pending &&
        live?.handle &&
        live.folioId === pending.folioId &&
        !getChanges(live.editor.state).length
      )
        live.handle.consume(live.folioId);
    },
  };
  live = { editor, folioId, handle };
  return handle;
}

/** The editor showing the open piece, for the history slider. */
export function liveTrackEditor(): { editor: Editor; folioId: string } | null {
  return live && !live.editor.isDestroyed
    ? { editor: live.editor, folioId: live.folioId }
    : null;
}

/** For tests. */
export function __resetTrackChanges() {
  live = null;
  pending = null;
  recentReplace = null;
}
