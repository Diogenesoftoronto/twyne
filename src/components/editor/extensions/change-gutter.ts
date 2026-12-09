/**
 * Change gutter: when a newer copy of the open piece replaces the text on the
 * page (another device, another tab, a settled sync conflict), mark what
 * changed the way a code editor's version-control gutter does.
 *
 *  - A thin bar in the left margin beside each added or modified passage, and
 *    a small wedge where a passage was removed.
 *  - New words inside a modified passage carry a quiet wash, in the text.
 *  - Clicking a marker opens a peek inline, in the flow of the page, showing
 *    the previous text with "Keep this" and "Restore previous".
 *  - A quiet status strip under the page counts the changes and offers
 *    previous/next, Keep all and Restore all.
 *
 * Nothing here is a dialog or an overlay, nothing opens on its own, and every
 * mark is a decoration, so none of it can reach a save. Restoring is an
 * ordinary edit that saves and syncs like typing. The diff is computed once,
 * off the main thread (block-diff-client), and only for the open piece;
 * after that, marks follow the text through edits by position mapping.
 */
import type { Editor } from "@tiptap/core";
import { Fragment, type Node as PMNode } from "@tiptap/pm/model";
import { Mapping, type Mappable } from "@tiptap/pm/transform";
import {
  Plugin,
  PluginKey,
  type EditorState,
  type Transaction,
} from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import { diffWords } from "../../../utils/text-diff";
import type { BlockDiffHunk } from "../../../utils/block-diff";
import { computeBlockDiff } from "../../../utils/block-diff-client";
import styles from "./change-gutter.css?inline";

export type ChangeKind = BlockDiffHunk["kind"];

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
}

interface GutterState {
  hunks: LiveHunk[];
  open: number | null;
  deco: DecorationSet;
}

type Meta =
  | { type: "set"; hunks: LiveHunk[]; open?: number | null }
  | { type: "open"; id: number | null }
  | { type: "drop"; ids: number[] }
  | { type: "clear" };

export const changeGutterKey = new PluginKey<GutterState>("twyneChangeGutter");

const LABEL: Record<ChangeKind, string> = {
  added: "Added",
  modified: "Changed",
  removed: "Removed",
};

/* ── Reading blocks out of a document ─────────────────────────────── */

export interface DocBlocks {
  keys: string[];
  texts: string[];
  /** Start position of each top-level block. */
  starts: number[];
  nodes: PMNode[];
}

/** Text of a block from its text nodes only, so offsets map back exactly. */
function blockText(node: PMNode): string {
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

/** Turn index-based hunks from the worker into live, position-based ones. */
export function toLiveHunks(
  before: DocBlocks,
  after: DocBlocks,
  hunks: BlockDiffHunk[],
  docSize: number,
  firstId = 1,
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
    if (hunk.kind === "modified" && hunk.inserted.length) {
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
    }
    return {
      id: id++,
      kind: hunk.kind,
      from,
      to,
      before: before.nodes.slice(hunk.beforeStart, hunk.beforeEnd),
      words: words.filter(([a, b]) => a >= 0 && b > a),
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
    out.push({ ...hunk, from, to: hunk.kind === "removed" ? from : to, words });
  }
  return out;
}

function sameBlocks(a: PMNode, b: PMNode): boolean {
  if (a.childCount !== b.childCount || a.content.size !== b.content.size)
    return false;
  for (let i = 0; i < a.childCount; i++)
    if (a.child(i).toString() !== b.child(i).toString()) return false;
  return true;
}

function hunkNumber(hunks: LiveHunk[], id: number): number {
  return hunks.findIndex((h) => h.id === id) + 1;
}

function buildPeek(view: EditorView, hunk: LiveHunk, total: number, n: number) {
  const root = document.createElement("div");
  root.className = `tw-chg-peek tw-chg-peek--${hunk.kind}`;
  root.contentEditable = "false";
  root.setAttribute("role", "group");
  root.setAttribute("aria-label", `Change ${n} of ${total}`);
  root.dataset.chgPeek = String(hunk.id);

  const head = document.createElement("div");
  head.className = "tw-chg-peek__head";
  const title = document.createElement("span");
  title.className = "tw-chg-peek__title";
  title.textContent = `${LABEL[hunk.kind]} · ${n} of ${total}`;
  head.append(title);
  const nav = document.createElement("span");
  nav.className = "tw-chg-peek__nav";
  const button = (label: string, action: () => void, extra = "") => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.className = `tw-chg-btn ${extra}`.trim();
    b.addEventListener("mousedown", (e) => e.preventDefault());
    b.addEventListener("click", (e) => {
      e.preventDefault();
      action();
    });
    return b;
  };
  const prev = button("‹", () => stepChange(view, -1));
  prev.setAttribute("aria-label", "Previous change");
  const next = button("›", () => stepChange(view, 1));
  next.setAttribute("aria-label", "Next change");
  const close = button("×", () => openChange(view, null));
  close.setAttribute("aria-label", "Close");
  nav.append(prev, next, close);
  head.append(nav);
  root.append(head);

  const body = document.createElement("div");
  body.className = "tw-chg-peek__body";
  const beforeText = hunk.before.map(blockText).join("\n");
  if (hunk.kind === "added") {
    const p = document.createElement("p");
    p.className = "tw-chg-peek__note";
    p.textContent = "New passage. There was nothing here before.";
    body.append(p);
  } else if (hunk.kind === "removed") {
    for (const text of beforeText.split("\n")) {
      const p = document.createElement("p");
      const del = document.createElement("del");
      del.textContent = text;
      p.append(del);
      body.append(p);
    }
  } else {
    const afterText = view.state.doc.textBetween(hunk.from, hunk.to, "\n", "");
    let p = document.createElement("p");
    body.append(p);
    for (const part of diffWords(beforeText, afterText)) {
      const chunks = part.text.split("\n");
      chunks.forEach((chunk, i) => {
        if (i > 0) {
          p = document.createElement("p");
          body.append(p);
        }
        if (!chunk) return;
        const el =
          part.op === "equal"
            ? document.createElement("span")
            : document.createElement(part.op === "insert" ? "ins" : "del");
        el.textContent = chunk;
        p.append(el);
      });
    }
  }
  root.append(body);

  const actions = document.createElement("div");
  actions.className = "tw-chg-peek__actions";
  actions.append(
    button("Keep this", () => keepChange(view, hunk.id), "tw-chg-btn--primary"),
    button("Restore previous", () => restoreChange(view, hunk.id)),
  );
  root.append(actions);
  return root;
}

function buildDecorations(doc: PMNode, hunks: LiveHunk[], open: number | null) {
  const decos: Decoration[] = [];
  const total = hunks.length;
  for (const hunk of hunks) {
    const n = hunkNumber(hunks, hunk.id);
    const isOpen = open === hunk.id;
    if (hunk.kind === "removed") {
      decos.push(
        Decoration.widget(
          hunk.from,
          () => {
            const el = document.createElement("div");
            el.className = `tw-chg-removed${isOpen ? " is-open" : ""}`;
            el.contentEditable = "false";
            const wedge = document.createElement("button");
            wedge.type = "button";
            wedge.className = "tw-chg-wedge";
            wedge.dataset.chg = String(hunk.id);
            wedge.setAttribute(
              "aria-label",
              `Removed passage, change ${n} of ${total}`,
            );
            el.append(wedge);
            return el;
          },
          {
            side: -1,
            key: `chg-rm-${hunk.id}-${isOpen}-${n}`,
            ignoreSelection: true,
          },
        ),
      );
    } else {
      doc.nodesBetween(hunk.from, hunk.to, (node, pos) => {
        if (pos < hunk.from || pos + node.nodeSize > hunk.to) return false;
        decos.push(
          Decoration.node(pos, pos + node.nodeSize, {
            class: `tw-chg tw-chg--${hunk.kind}${isOpen ? " is-open" : ""}`,
            "data-chg": String(hunk.id),
          }),
        );
        return false;
      });
      for (const [a, b] of hunk.words)
        decos.push(Decoration.inline(a, b, { class: "tw-chg-word" }));
    }
    if (isOpen) {
      decos.push(
        Decoration.widget(hunk.to, (view) => buildPeek(view, hunk, total, n), {
          side: 1,
          key: `chg-peek-${hunk.id}-${n}-${total}`,
          stopEvent: () => true,
          ignoreSelection: true,
        }),
      );
    }
  }
  return DecorationSet.create(doc, decos);
}

export function changeGutterPlugin(): Plugin<GutterState> {
  return new Plugin<GutterState>({
    key: changeGutterKey,
    state: {
      init: () => ({ hunks: [], open: null, deco: DecorationSet.empty }),
      apply(tr, prev, old, state) {
        const meta = tr.getMeta(changeGutterKey) as Meta | undefined;
        let { hunks, open } = prev;
        if (tr.docChanged && hunks.length) {
          const mapped = mapHunks(hunks, tr);
          // A wholesale replace with the same blocks (a layout re-seeding the
          // editor with identical text) would map every mark away: keep them.
          hunks =
            mapped.length < hunks.length && sameBlocks(old.doc, state.doc)
              ? hunks
              : mapped;
        }
        if (meta?.type === "set") {
          hunks = meta.hunks;
          open = meta.open ?? null;
        } else if (meta?.type === "open") open = meta.id;
        else if (meta?.type === "drop") {
          const ids = new Set(meta.ids);
          hunks = hunks.filter((h) => !ids.has(h.id));
        } else if (meta?.type === "clear") hunks = [];
        if (open !== null && !hunks.some((h) => h.id === open)) open = null;
        if (hunks === prev.hunks && open === prev.open && !tr.docChanged)
          return prev;
        if (!hunks.length)
          return { hunks, open: null, deco: DecorationSet.empty };
        return { hunks, open, deco: buildDecorations(state.doc, hunks, open) };
      },
    },
    props: {
      decorations: (state) => changeGutterKey.getState(state)?.deco,
      handleDOMEvents: {
        mousedown(view, event) {
          const target = event.target as HTMLElement | null;
          const marked = target?.closest<HTMLElement>("[data-chg]");
          if (!marked) return false;
          const id = Number(marked.dataset.chg);
          // A wedge is a button; a passage opens only from its margin bar.
          if (!marked.classList.contains("tw-chg-wedge")) {
            const rect = marked.getBoundingClientRect();
            if (event.clientX >= rect.left) return false;
          }
          event.preventDefault();
          const current = changeGutterKey.getState(view.state)?.open;
          openChange(view, current === id ? null : id);
          return true;
        },
      },
      handleKeyDown(view, event) {
        const state = changeGutterKey.getState(view.state);
        if (!state?.hunks.length) return false;
        if (event.key === "F5" && event.altKey) {
          stepChange(view, event.shiftKey ? -1 : 1);
          return true;
        }
        if (event.key === "Escape" && state.open !== null) {
          openChange(view, null);
          return true;
        }
        return false;
      },
    },
    view: (view) => new StatusStrip(view),
  });
}

/* ── Commands ─────────────────────────────────────────────────────── */

export function getChanges(state: EditorState): LiveHunk[] {
  return changeGutterKey.getState(state)?.hunks ?? [];
}

export function openChange(view: EditorView, id: number | null) {
  view.dispatch(
    view.state.tr.setMeta(changeGutterKey, { type: "open", id } satisfies Meta),
  );
  if (id === null) return;
  // Bring the passage into view without moving the writer's caret.
  requestAnimationFrame(() => {
    const el = view.dom.querySelector(
      `[data-chg-peek="${id}"], [data-chg="${id}"]`,
    );
    el?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  });
}

export function stepChange(view: EditorView, dir: 1 | -1) {
  const state = changeGutterKey.getState(view.state);
  if (!state?.hunks.length) return;
  const hunks = state.hunks;
  let index = hunks.findIndex((h) => h.id === state.open);
  if (index < 0) {
    // From the caret: the first change after it (or before it, going back).
    const caret = view.state.selection.from;
    index =
      dir > 0
        ? hunks.findIndex((h) => h.from >= caret) - 1
        : (() => {
            for (let i = hunks.length - 1; i >= 0; i--)
              if (hunks[i]!.to <= caret) return i + 1;
            return hunks.length;
          })();
  }
  const next = (index + dir + hunks.length * 2) % hunks.length;
  openChange(view, hunks[next]!.id);
}

/** Accept the newer text for one change: just drop its marks. */
export function keepChange(view: EditorView, id: number) {
  view.dispatch(
    view.state.tr.setMeta(changeGutterKey, {
      type: "drop",
      ids: [id],
    } satisfies Meta),
  );
}

export function keepAllChanges(view: EditorView) {
  view.dispatch(
    view.state.tr.setMeta(changeGutterKey, { type: "clear" } satisfies Meta),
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
  tr.setMeta(changeGutterKey, { type: "drop", ids: [id] } satisfies Meta);
  if (tr.doc.childCount === 0) return;
  view.dispatch(tr.scrollIntoView());
}

export function restoreAllChanges(view: EditorView) {
  const hunks = getChanges(view.state);
  if (!hunks.length) return;
  const tr = applyRestores(view.state.tr, hunks);
  tr.setMeta(changeGutterKey, { type: "clear" } satisfies Meta);
  view.dispatch(tr);
}

/** The text as it was before the current changes (writer's edits kept). */
function documentBeforeChanges(state: EditorState): PMNode {
  const hunks = getChanges(state);
  if (!hunks.length) return state.doc;
  return applyRestores(state.tr, hunks).doc;
}

/* ── Status strip ─────────────────────────────────────────────────── */

class StatusStrip {
  private el: HTMLElement | null = null;
  private count: HTMLElement | null = null;
  private shown = -1;

  constructor(private view: EditorView) {
    this.update(view);
  }

  private build() {
    const el = document.createElement("div");
    el.className = "tw-chg-status";
    el.setAttribute("role", "status");
    el.setAttribute("aria-live", "polite");
    const count = document.createElement("span");
    count.className = "tw-chg-status__count";
    const btn = (label: string, aria: string, action: () => void) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "tw-chg-btn";
      b.textContent = label;
      b.setAttribute("aria-label", aria);
      b.addEventListener("mousedown", (e) => e.preventDefault());
      b.addEventListener("click", (e) => {
        e.preventDefault();
        action();
      });
      return b;
    };
    el.append(
      count,
      btn("‹", "Previous change (Shift+Alt+F5)", () =>
        stepChange(this.view, -1),
      ),
      btn("›", "Next change (Alt+F5)", () => stepChange(this.view, 1)),
      btn("Keep all", "Keep all changes", () => keepAllChanges(this.view)),
      btn("Restore all", "Restore all previous text", () =>
        restoreAllChanges(this.view),
      ),
    );
    this.count = count;
    // In the page's flow, under the manuscript: never over it.
    this.view.dom.insertAdjacentElement("afterend", el);
    return el;
  }

  update(view: EditorView) {
    this.view = view;
    const n = getChanges(view.state).length;
    if (n === this.shown) return;
    this.shown = n;
    if (!n) {
      this.el?.remove();
      this.el = null;
      return;
    }
    this.el ??= this.build();
    this.count!.textContent = `${n} ${n === 1 ? "change" : "changes"} since this device last synced`;
  }

  destroy() {
    this.el?.remove();
    this.el = null;
  }
}

/* ── Wiring to the editor and the sync events ─────────────────────── */

interface Pending {
  folioId: string;
  doc: PMNode;
  /** Index of the change whose peek was open, carried across a remount. */
  openIndex?: number;
}

let live: {
  editor: Editor;
  folioId: string;
  handle?: ChangeGutterHandle;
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
export function markIncomingChange(folioId: string): void {
  if (!live || live.folioId !== folioId || live.editor.isDestroyed) return;
  if (pending?.folioId === folioId) return; // keep the oldest unseen base
  const recent = recentReplace;
  recentReplace = null;
  if (
    recent &&
    recent.editor === live.editor &&
    recent.folioId === folioId &&
    Date.now() - recent.at < RECENT_REPLACE_MS
  ) {
    pending = { folioId, doc: recent.doc };
    return;
  }
  pending = { folioId, doc: documentBeforeChanges(live.editor.state) };
}

function injectStyles() {
  if (typeof document === "undefined") return;
  if (document.getElementById("tw-change-gutter-styles")) return;
  const style = document.createElement("style");
  style.id = "tw-change-gutter-styles";
  style.textContent = styles;
  document.head.append(style);
}

export interface ChangeGutterHandle {
  /** Mark changes against a pending previous copy, if one is waiting. */
  consume(folioId: string): void;
  destroy(): void;
}

/** How long a base waits for the newer copy to reach a fresh editor. */
const WHOLESALE_WAIT_MS = 8000;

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
    if (sameBlocks(base.doc, doc)) return;
    done();
    retry();
  }, 300);
}

export function attachChangeGutter(
  editor: Editor,
  folioId: string,
): ChangeGutterHandle {
  injectStyles();
  if (!changeGutterKey.get(editor.state))
    editor.registerPlugin(changeGutterPlugin());
  editorFolio.set(editor, folioId);
  let generation = 0;
  const noteWholesale = ({ transaction }: { transaction: Transaction }) => {
    if (!transaction.docChanged || transaction.getMeta(changeGutterKey)) return;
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
  const handle: ChangeGutterHandle = {
    consume(nextFolioId) {
      live = { editor, folioId: nextFolioId, handle };
      editorFolio.set(editor, nextFolioId);
      const base = pending;
      const gen = ++generation;
      const view = editor.view;
      if (!base || base.folioId !== nextFolioId) {
        if (getChanges(view.state).length) keepAllChanges(view);
        if (base && base.folioId !== nextFolioId) pending = null;
        return;
      }
      // Left pending until marks land: an editor replaced mid-diff (remount)
      // hands the same base to its successor.
      const afterDoc = editor.state.doc;
      const before = readBlocks(base.doc);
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
          );
          const now = editor.state.doc;
          if (now !== afterDoc && !sameBlocks(afterDoc, now))
            liveHunks = mapHunks(liveHunks, { mapping: since });
          if (pending === base) pending = null;
          editor.view.dispatch(
            editor.state.tr
              .setMeta(changeGutterKey, {
                type: "set",
                hunks: liveHunks,
                open:
                  base.openIndex !== undefined && base.openIndex >= 0
                    ? (liveHunks[base.openIndex]?.id ?? null)
                    : null,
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
        const gutter = changeGutterKey.getState(editor.state);
        if (folio && !pending && gutter?.hunks.length)
          pending = {
            folioId: folio,
            doc: documentBeforeChanges(editor.state),
            openIndex: gutter.hunks.findIndex((h) => h.id === gutter.open),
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

/** For tests. */
export function __resetChangeGutter() {
  live = null;
  pending = null;
  recentReplace = null;
}
