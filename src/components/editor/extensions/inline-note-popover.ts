import type { Editor, NodeViewRendererProps } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import type { NodeView } from "@tiptap/pm/view";
import {
  renderTwyneIconSvg,
  type TwyneIconName,
} from "../../../utils/icon-system";
import { EndnoteNode } from "./endnote-node";
import {
  SHOW_APPARATUS_NOTE,
  adjacentInlineNote,
  convertInlineNote,
  deleteInlineNote,
  findInlineNote,
  focusInlineNoteReference,
  normalizeInlineNoteKind,
  updateInlineNote,
  type InlineNoteKind,
} from "../note-editing";

function button(label: string, icon: TwyneIconName): HTMLButtonElement {
  const element = document.createElement("button");
  element.type = "button";
  element.title = label;
  element.setAttribute("aria-label", label);
  element.innerHTML = renderTwyneIconSvg(icon, { size: 16 });
  return element;
}

function positionPopover(popover: HTMLElement, marker: HTMLElement): void {
  const rect = marker.getBoundingClientRect();
  const width = popover.getBoundingClientRect().width || 352;
  const height = popover.getBoundingClientRect().height || 260;
  const sheet = marker.closest(".manuscript-scroller")?.getBoundingClientRect();
  const right =
    sheet && sheet.width >= width + 32 ? sheet.right : window.innerWidth;
  const left = Math.max(16, Math.min(rect.left, right - width - 16));
  const below = rect.bottom + 8;
  const above = rect.top - height - 8;
  const top =
    below + height <= window.innerHeight - 16 ? below : Math.max(16, above);

  popover.style.left = `${left}px`;
  popover.style.top = `${top}px`;
  popover.style.maxHeight = `${Math.max(120, window.innerHeight - 32)}px`;
  popover.style.overflowY = "auto";
}

export class InlineNotePopoverView implements NodeView {
  dom: HTMLElement;

  private node: ProseMirrorNode;

  private readonly editor: Editor;

  private readonly getPos: NodeViewRendererProps["getPos"];

  private popover: HTMLElement | null = null;

  private textarea: HTMLTextAreaElement | null = null;

  private outsidePointerDown: ((event: PointerEvent) => void) | null = null;

  private placementObserver: ResizeObserver | null = null;

  private readonly place = () => {
    if (this.popover) positionPopover(this.popover, this.dom);
  };

  private readonly refreshMarker = () => {
    this.renderMarker();
    if (this.popover) {
      this.syncPopover();
      positionPopover(this.popover, this.dom);
    }
  };

  constructor(props: NodeViewRendererProps) {
    this.node = props.node;
    this.editor = props.editor;
    this.getPos = props.getPos;

    this.dom = document.createElement("sup");
    this.dom.className = "twyne-endnote twyne-inline-note-reference";
    this.dom.tabIndex = 0;
    this.dom.setAttribute("role", "button");
    this.dom.setAttribute("contenteditable", "false");
    this.dom.setAttribute("aria-haspopup", "dialog");

    this.dom.addEventListener("click", (event) => {
      event.preventDefault();
      this.open();
    });
    this.dom.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        this.open();
      } else if (event.key === "Escape") {
        event.preventDefault();
        this.returnFocusToReference();
      }
    });

    this.editor.on("transaction", this.refreshMarker);
    this.renderMarker();
  }

  update(node: ProseMirrorNode): boolean {
    if (node.type !== this.node.type) return false;
    this.node = node;
    this.refreshMarker();
    return true;
  }

  stopEvent(event: Event): boolean {
    const target = event.target;
    return (
      target instanceof globalThis.Node &&
      (this.dom.contains(target) || Boolean(this.popover?.contains(target)))
    );
  }

  ignoreMutation(): boolean {
    return true;
  }

  destroy(): void {
    this.editor.off("transaction", this.refreshMarker);
    this.close(false);
  }

  open(): void {
    if (this.popover) {
      this.textarea?.focus();
      return;
    }

    const note = this.currentNote();
    if (!note) return;

    const popover = document.createElement("div");
    popover.className = "twyne-inline-note-popover";
    popover.dataset.inlineNotePopover = "true";
    popover.setAttribute("role", "dialog");
    popover.setAttribute("aria-modal", "false");
    popover.style.position = "fixed";
    popover.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      this.returnFocusToReference();
    });

    const header = document.createElement("header");
    const heading = document.createElement("strong");
    heading.dataset.noteHeading = "true";
    const previous = button("Previous note", "arrow-left");
    previous.dataset.notePrevious = "true";
    previous.addEventListener("click", () => this.openAdjacent("previous"));
    const next = button("Next note", "arrow-right");
    next.dataset.noteNext = "true";
    next.addEventListener("click", () => this.openAdjacent("next"));
    const reference = button("Return to reference", "close-circle");
    reference.dataset.noteReference = "true";
    reference.addEventListener("click", () => this.returnFocusToReference());
    header.append(heading, previous, next, reference);

    const textarea = document.createElement("textarea");
    textarea.value = note.text;
    textarea.rows = 4;
    textarea.readOnly = !this.editor.isEditable;
    textarea.setAttribute("aria-label", "Note text");
    textarea.addEventListener("input", () => {
      updateInlineNote(this.editor, this.getPos, { text: textarea.value });
    });

    const kindSelect = document.createElement("select");
    kindSelect.setAttribute("aria-label", "Note kind");
    for (const [value, label] of [
      ["footnote", "Footnote"],
      ["endnote", "Endnote"],
    ] as const) {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = label;
      kindSelect.append(option);
    }
    kindSelect.value = note.kind;
    kindSelect.addEventListener("change", () => {
      convertInlineNote(
        this.editor,
        this.getPos,
        normalizeInlineNoteKind(kindSelect.value),
      );
    });
    kindSelect.disabled = !this.editor.isEditable;

    const apparatus = button("Show in the Apparatus", "book-open");
    apparatus.append("Apparatus");
    apparatus.dataset.noteApparatus = "true";
    apparatus.addEventListener("click", () => {
      const current = this.currentNote();
      if (!current) return;
      this.close(false);
      window.dispatchEvent(
        new window.CustomEvent(SHOW_APPARATUS_NOTE, { detail: current }),
      );
    });

    const remove = button("Delete note", "trash");
    remove.dataset.noteDelete = "true";
    remove.disabled = !this.editor.isEditable;
    remove.addEventListener("click", () => {
      this.close(false);
      deleteInlineNote(this.editor, this.getPos);
      this.editor.view.focus();
    });

    const actions = document.createElement("footer");
    actions.append(kindSelect, apparatus, remove);
    popover.append(header, textarea, actions);
    document.body.append(popover);
    this.popover = popover;
    this.textarea = textarea;
    this.syncPopover();
    this.place();
    const sheet = this.dom.closest(".manuscript-scroller");
    if (sheet && typeof ResizeObserver !== "undefined") {
      this.placementObserver = new ResizeObserver(this.place);
      this.placementObserver.observe(sheet);
      sheet.addEventListener("scroll", this.place);
    }

    this.outsidePointerDown = (event) => {
      const target = event.target;
      if (!(target instanceof globalThis.Node)) return;
      if (this.dom.contains(target) || popover.contains(target)) return;
      this.close(false);
    };
    document.addEventListener("pointerdown", this.outsidePointerDown, true);

    requestAnimationFrame(() => {
      this.textarea?.focus();
      this.textarea?.setSelectionRange(
        this.textarea.value.length,
        this.textarea.value.length,
      );
    });
  }

  close(returnFocus = false): void {
    if (this.outsidePointerDown) {
      document.removeEventListener(
        "pointerdown",
        this.outsidePointerDown,
        true,
      );
      this.outsidePointerDown = null;
    }
    this.placementObserver?.disconnect();
    this.placementObserver = null;
    this.dom
      .closest(".manuscript-scroller")
      ?.removeEventListener("scroll", this.place);
    this.popover?.remove();
    this.popover = null;
    this.textarea = null;

    if (returnFocus) {
      focusInlineNoteReference(this.editor, this.getPos);
      this.dom.focus();
    }
  }

  private currentNote() {
    return findInlineNote(this.editor.state.doc, this.getPos);
  }

  private renderMarker(): void {
    const note = this.currentNote();
    if (!note) return;

    const kind = normalizeInlineNoteKind(note.kind);
    this.dom.dataset.type = kind;
    this.dom.dataset.inlineNoteNumber = String(note.number);
    this.dom.setAttribute("data-endnote-text", note.text);
    if (note.sourceId) this.dom.dataset.sourceId = note.sourceId;
    else delete this.dom.dataset.sourceId;
    this.dom.title = note.text;
    this.dom.setAttribute(
      "aria-label",
      `${kind === "footnote" ? "Footnote" : "Endnote"} ${note.number}: ${
        note.text || "Empty note"
      }. Activate to edit.`,
    );
  }

  private syncPopover(): void {
    const note = this.currentNote();
    if (!note || !this.popover) return;

    const heading = this.popover.querySelector<HTMLElement>(
      "[data-note-heading]",
    );
    const select = this.popover.querySelector<HTMLSelectElement>(
      'select[aria-label="Note kind"]',
    );
    const previous = this.popover.querySelector<HTMLButtonElement>(
      "[data-note-previous]",
    );
    const next =
      this.popover.querySelector<HTMLButtonElement>("[data-note-next]");

    this.popover.dataset.kind = note.kind;
    if (heading) {
      heading.textContent = `${
        note.kind === "footnote" ? "Footnote" : "Endnote"
      } ${note.number}`;
      this.popover.setAttribute("aria-label", heading.textContent);
    }
    if (select && select.value !== note.kind) select.value = note.kind;
    if (this.textarea && document.activeElement !== this.textarea) {
      this.textarea.value = note.text;
    }

    if (previous) {
      previous.disabled = !adjacentInlineNote(
        this.editor.state.doc,
        this.getPos,
        "previous",
      );
    }
    if (next) {
      next.disabled = !adjacentInlineNote(
        this.editor.state.doc,
        this.getPos,
        "next",
      );
    }
  }

  private returnFocusToReference(): void {
    this.close(true);
  }

  private openAdjacent(direction: "previous" | "next"): void {
    const adjacent = adjacentInlineNote(
      this.editor.state.doc,
      this.getPos,
      direction,
    );
    if (!adjacent) return;

    this.close(false);
    focusInlineNoteReference(this.editor, adjacent.pos);
    const target = this.editor.view.nodeDOM(adjacent.pos);
    const marker =
      target instanceof HTMLElement
        ? target
        : target?.parentElement instanceof HTMLElement
          ? target.parentElement
          : null;
    marker?.closest<HTMLElement>(".twyne-inline-note-reference")?.click();
  }
}

export const InlineNoteNode = EndnoteNode.extend({
  addNodeView() {
    return (props) => new InlineNotePopoverView(props);
  },
});

export type { InlineNoteKind };
