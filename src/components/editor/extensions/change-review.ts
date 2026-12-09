/**
 * Change review: when the manuscript on the page is replaced by a newer copy
 * (another device, another tab, a restore, a settled conflict), show the
 * writer exactly what changed, in place.
 *
 * Added words get a sage wash; removed words stay visible as struck-through
 * ghosts where they were. Both are decorations, never part of the document,
 * so they cannot reach a save. A small bar offers Undo (put the previous text
 * back) and Done; the marks also fade on their own once the writer is back
 * to writing.
 */
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { DOMParser as PMDOMParser, type Node as PMNode } from "@tiptap/pm/model";
import type { Editor } from "@tiptap/core";
import {
  diffParagraphs,
  summarizeDiff,
  type DiffPart,
} from "../../../utils/text-diff";
import styles from "./change-review.css?inline";

export const changeReviewKey = new PluginKey<DecorationSet>("twyneChangeReview");

type Meta = { set: DecorationSet } | "clear";

export function changeReviewPlugin(): Plugin<DecorationSet> {
  return new Plugin<DecorationSet>({
    key: changeReviewKey,
    state: {
      init: () => DecorationSet.empty,
      apply(tr, set) {
        const meta = tr.getMeta(changeReviewKey) as Meta | undefined;
        if (meta === "clear") return DecorationSet.empty;
        if (meta) return meta.set;
        return tr.docChanged ? set.map(tr.mapping, tr.doc) : set;
      },
    },
    props: {
      decorations: (state) => changeReviewKey.getState(state),
    },
  });
}

/* ── Mapping text offsets onto document positions ─────────────────── */

const OBJECT = "￼";

export interface FlatDoc {
  /** One string per textblock, in document order. */
  blocks: string[];
  /** Document position of each character of `blocks.join("\n")`. */
  positions: number[];
  /** Position just inside the end of the last textblock. */
  end: number;
}

/** Flatten a document into paragraph strings plus a position per character. */
export function flattenDoc(doc: PMNode): FlatDoc {
  const blocks: string[] = [];
  const positions: number[] = [];
  let end = 0;
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    if (blocks.length > 0) positions.push(end); // the "\n" before this block
    let text = "";
    node.forEach((child, offset) => {
      const start = pos + 1 + offset;
      if (child.isText) {
        const value = child.text ?? "";
        for (let i = 0; i < value.length; i++) positions.push(start + i);
        text += value;
      } else {
        positions.push(start);
        text += child.type.name === "hardBreak" ? " " : OBJECT;
      }
    });
    blocks.push(text);
    end = pos + node.nodeSize - 1;
    return false;
  });
  return { blocks, positions, end };
}

function removedWidget(text: string): HTMLElement {
  const del = document.createElement("del");
  del.className = "change-review__removed";
  const shown = text
    .replace(/\n+/g, " ¶ ")
    .replace(new RegExp(OBJECT, "g"), "")
    .trim();
  del.textContent =
    shown.length > 320 ? `${shown.slice(0, 150)} … ${shown.slice(-150)}` : shown;
  if (shown.length > 320) del.title = shown;
  del.setAttribute("aria-label", `Removed: ${shown}`);
  del.contentEditable = "false";
  return del;
}

/** Build decorations on `doc` for the diff from `parts` (old → doc). */
export function buildChangeDecorations(
  doc: PMNode,
  flat: FlatDoc,
  parts: DiffPart[],
): Decoration[] {
  const decorations: Decoration[] = [];
  const { positions } = flat;
  const posAt = (index: number) =>
    index < positions.length ? positions[index] : flat.end;
  let index = 0;
  let widgetKey = 0;
  for (const part of parts) {
    if (part.op === "equal") {
      index += part.text.length;
      continue;
    }
    if (part.op === "delete") {
      if (part.text.replace(/\n/g, "").trim() === "") continue;
      const text = part.text;
      decorations.push(
        Decoration.widget(posAt(index), () => removedWidget(text), {
          side: -1,
          ignoreSelection: true,
          key: `removed-${widgetKey++}-${text.length}`,
        }),
      );
      continue;
    }
    // Insert: mark each run inside one block.
    let runStart = -1;
    const text = part.text;
    const close = (to: number) => {
      if (runStart < 0) return;
      // Hug the words: leave edge spaces unmarked.
      let a = runStart;
      let b = to;
      while (a < b && /\s/.test(text[a - index])) a++;
      while (b > a && /\s/.test(text[b - 1 - index])) b--;
      runStart = -1;
      if (a >= b) return;
      const from = positions[a];
      const last = positions[b - 1];
      if (from !== undefined && last !== undefined && last + 1 > from)
        decorations.push(
          Decoration.inline(from, last + 1, { class: "change-review__added" }),
        );
    };
    for (let i = 0; i < part.text.length; i++) {
      const at = index + i;
      if (part.text[i] === "\n") close(at);
      else if (runStart < 0) runStart = at;
    }
    close(index + part.text.length);
    index += part.text.length;
  }
  return decorations.filter((d) => d.from <= doc.content.size);
}

/* ── Pending reviews and the live editors they apply to ───────────── */

interface PendingReview {
  beforeHtml: string;
  label: string;
  queuedAt: number;
}

const PENDING_TTL_MS = 30_000;
const pending = new Map<string, PendingReview>();
const liveEditors = new Map<
  string,
  {
    editor: Editor;
    consume: () => void;
    /** The review on screen, if any. */
    active: () => PendingReview | null;
  }
>();

/**
 * The page's manuscript for `folioId` is about to be replaced. Remember what
 * it showed, so the editor that opens next can mark what changed.
 * `beforeHtml` defaults to the live editor's current content.
 */
export function markIncomingChange(
  folioId: string,
  label: string,
  beforeHtml?: string,
): void {
  const entry = liveEditors.get(folioId);
  const live = entry?.editor;
  // A review is already on screen: keep its starting point, so the marks
  // grow to cover everything that changed since the writer last looked
  // instead of restarting on each newer copy.
  const showing = entry && !live?.isDestroyed ? entry.active() : null;
  const queued = pending.get(folioId);
  const html =
    showing?.beforeHtml ??
    (queued && Date.now() - queued.queuedAt <= PENDING_TTL_MS
      ? queued.beforeHtml
      : undefined) ??
    beforeHtml ??
    (live && !live.isDestroyed ? live.getHTML() : null);
  if (html === null || html === undefined) return;
  pending.set(folioId, {
    beforeHtml: html,
    label: showing && showing.label !== label ? "Updated from several places" : label,
    queuedAt: Date.now(),
  });
}

/* ── The bar ─────────────────────────────────────────────────────── */

let bar: HTMLElement | null = null;
let teardownBar: (() => void) | null = null;
/** Removes a bar left up across an editor remount if no editor claims it. */
let orphanTimer: ReturnType<typeof setTimeout> | null = null;

/** Keep the bar up (inert) while a replacement editor mounts. */
function orphanBar() {
  if (!bar) return;
  bar.inert = true;
  if (orphanTimer) clearTimeout(orphanTimer);
  orphanTimer = setTimeout(() => {
    orphanTimer = null;
    teardownBar?.();
  }, 1000);
}

function ensureStyles() {
  if (document.getElementById("change-review-styles")) return;
  const style = document.createElement("style");
  style.id = "change-review-styles";
  style.textContent = styles;
  document.head.append(style);
}

function plural(n: number, word: string) {
  return `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;
}

function showBar(options: {
  label: string;
  parts: DiffPart[];
  onUndo: () => void;
  onDone: () => void;
  onNext: () => void;
}) {
  // Replacing a bar that is already up (the review grew): swap in place
  // rather than sliding one out and another in.
  if (orphanTimer) clearTimeout(orphanTimer);
  orphanTimer = null;
  const replacing = bar;
  if (replacing) {
    teardownBar?.();
    replacing.remove();
  } else teardownBar?.();
  ensureStyles();
  const summary = summarizeDiff(options.parts);
  const el = document.createElement("aside");
  el.className = replacing ? "change-review-bar is-steady" : "change-review-bar";
  el.setAttribute("role", "status");
  el.setAttribute("aria-live", "polite");
  const text = document.createElement("p");
  const strong = document.createElement("strong");
  strong.textContent = options.label;
  const detail = document.createElement("span");
  const bits = [plural(summary.changes, "change")];
  if (summary.wordsAdded) bits.push(`+${summary.wordsAdded.toLocaleString()}`);
  if (summary.wordsRemoved)
    bits.push(`−${summary.wordsRemoved.toLocaleString()}`);
  detail.textContent = bits.join(" · ");
  text.append(strong, detail);
  const actions = document.createElement("div");
  const button = (label: string, action: () => void, primary = false) => {
    const node = document.createElement("button");
    node.type = "button";
    node.className = primary ? "change-review-bar__primary" : "";
    node.textContent = label;
    node.addEventListener("click", action);
    actions.append(node);
  };
  if (summary.changes > 1) button("Next change", options.onNext);
  button("Undo", options.onUndo);
  button("Done", options.onDone, true);
  el.append(text, actions);
  document.body.append(el);
  bar = el;
  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Escape" && bar === el) options.onDone();
  };
  document.addEventListener("keydown", onKey);
  teardownBar = () => {
    document.removeEventListener("keydown", onKey);
    el.classList.add("is-leaving");
    setTimeout(() => el.remove(), 220);
    if (bar === el) bar = null;
    teardownBar = null;
  };
}

/* ── Wiring into one editor ──────────────────────────────────────── */

/** Marks fade this long after the writer resumes typing. */
const FADE_AFTER_TYPING_MS = 12_000;

/**
 * Attach change review to an editor showing `folioId`. Call `consume()` after
 * the editor's content is set; it applies any pending review for the folio.
 */
export function attachChangeReview(
  editor: Editor,
  folioId: string,
): { consume: () => void; destroy: () => void } {
  if (changeReviewKey.getState(editor.state) === undefined)
    editor.registerPlugin(changeReviewPlugin());
  let fadeTimer: ReturnType<typeof setTimeout> | null = null;
  let reviewing = false;
  /** The review on screen, handed on if this editor is replaced mid-review. */
  let current: PendingReview | null = null;
  let applying = false;
  let cursor = -1;

  const clear = () => {
    if (fadeTimer) clearTimeout(fadeTimer);
    fadeTimer = null;
    cursor = -1;
    if (reviewing) teardownBar?.();
    reviewing = false;
    current = null;
    if (editor.isDestroyed) return;
    editor.view.dom.classList.remove("change-review--fading");
    if (changeReviewKey.getState(editor.state)?.find().length)
      editor.view.dispatch(
        editor.state.tr
          .setMeta(changeReviewKey, "clear" satisfies Meta)
          .setMeta("addToHistory", false),
      );
  };

  const fadeThenClear = () => {
    if (editor.isDestroyed) return;
    editor.view.dom.classList.add("change-review--fading");
    fadeTimer = setTimeout(clear, 900);
  };

  const onUpdate = ({ transaction }: { transaction: { getMeta: (k: unknown) => unknown } }) => {
    if (!reviewing || applying || fadeTimer) return;
    if (transaction.getMeta(changeReviewKey)) return;
    fadeTimer = setTimeout(fadeThenClear, FADE_AFTER_TYPING_MS);
  };
  editor.on("update", onUpdate as never);

  const next = () => {
    const set = changeReviewKey.getState(editor.state);
    const found = (set?.find() ?? []).sort((a, b) => a.from - b.from);
    if (!found.length) return;
    // Step to the next distinct place.
    const places = found.filter(
      (d, i) => i === 0 || d.from - found[i - 1].to > 1,
    );
    cursor = (cursor + 1) % places.length;
    const target = places[cursor].from;
    const at = editor.view.domAtPos(Math.min(target, editor.state.doc.content.size));
    const node =
      at.node.nodeType === Node.TEXT_NODE
        ? at.node.parentElement
        : ((at.node.childNodes[at.offset] as HTMLElement | undefined) ??
          (at.node as HTMLElement));
    node?.scrollIntoView?.({ block: "center", behavior: "smooth" });
  };

  const consume = () => {
    const review = pending.get(folioId);
    if (!review || editor.isDestroyed) return;
    pending.delete(folioId);
    if (Date.now() - review.queuedAt > PENDING_TTL_MS) return;
    clear();
    const holder = document.createElement("div");
    holder.innerHTML = review.beforeHtml;
    const beforeDoc = PMDOMParser.fromSchema(editor.schema).parse(holder);
    const before = flattenDoc(beforeDoc);
    const after = flattenDoc(editor.state.doc);
    const parts = diffParagraphs(before.blocks, after.blocks);
    if (!parts.some((part) => part.op !== "equal")) return;
    const set = DecorationSet.create(
      editor.state.doc,
      buildChangeDecorations(editor.state.doc, after, parts),
    );
    ensureStyles();
    editor.view.dispatch(
      editor.state.tr
        .setMeta(changeReviewKey, { set } satisfies Meta)
        .setMeta("addToHistory", false),
    );
    reviewing = true;
    current = review;
    showBar({
      label: review.label,
      parts,
      onNext: next,
      onDone: clear,
      onUndo: () => {
        clear();
        applying = true;
        try {
          // An ordinary edit: saved, synced, and itself undoable.
          editor.commands.setContent(review.beforeHtml, { emitUpdate: true });
        } finally {
          applying = false;
        }
      },
    });
  };

  if (folioId)
    liveEditors.set(folioId, { editor, consume, active: () => current });

  return {
    consume,
    destroy: () => {
      editor.off("update", onUpdate as never);
      if (fadeTimer) clearTimeout(fadeTimer);
      // A remount replaces this editor with one showing the same text: let
      // that one pick the review up rather than dropping it.
      if (reviewing && current && !pending.has(folioId))
        pending.set(folioId, { ...current, queuedAt: Date.now() });
      if (reviewing) {
        if (pending.has(folioId)) orphanBar();
        else teardownBar?.();
      }
      const live = liveEditors.get(folioId);
      if (live?.editor === editor) liveEditors.delete(folioId);
      // The replacement may have mounted first; hand it the review now.
      else if (live && !live.editor.isDestroyed) queueMicrotask(live.consume);
    },
  };
}
