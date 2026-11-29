/**
 * Builds the real manuscript editor before the workspace UI has rendered.
 *
 * Loaded by the draft sheet's inline script (see draft-sheet.ts) once the
 * sheet is on screen. It replaces the plain contenteditable sheet with the
 * Tiptap editor the writer will keep using, carrying over what they typed and
 * where their caret was. TwyneEditor later adopts this instance
 * (`takeEarlyEditor`) and moves it into the workspace, so history, selection
 * and focus continue without a rebuild.
 *
 * Built as its own entry chunk (vite-editor-critical-preloads.ts) and
 * self-registering: nothing in the app imports it.
 */
import { Editor } from "@tiptap/core";
import { DEFAULT_LAYOUT, resolveOpeningInitial } from "../../types";
import { writeCrashMirror } from "../../utils/crash-mirror";
import { caretTextOffset, positionAtTextOffset } from "./draft-sheet";
import type { EarlyEditorHandle } from "./draft-sheet";
import {
  createLateBindings,
  manuscriptEditorOptions,
} from "./manuscript-editor";

function bootManuscriptEditor(): void {
  if (window.__twyneEditorMounted || window.__twyneEarlyEditor) return;
  const sheet = window.__twyneDraftSheet;
  if (!sheet) return;
  const boot = window.__twyneWorkspaceBoot;
  const folio = boot?.folios.find((entry) => entry.id === sheet.folioId);
  const focused = sheet.el.contains(document.activeElement);
  const caret = focused ? caretTextOffset(sheet.el) : null;
  const html =
    !sheet.dirty && boot?.folioId === sheet.folioId && boot.html
      ? boot.html
      : sheet.el.innerHTML;

  let handle: EarlyEditorHandle | null = null;
  let mirrorTimer = 0;
  const saveMirror = () => {
    mirrorTimer = 0;
    if (handle?.dirty && window.__twyneEarlyEditor === handle)
      writeCrashMirror(handle.folioId, handle.editor.getHTML());
  };
  const late = createLateBindings(() => {
    if (!handle) return;
    handle.dirty = true;
    if (!mirrorTimer) mirrorTimer = window.setTimeout(saveMirror, 800);
  });

  // Swap the sheet for the editor in one task: no keystroke falls between.
  const container = document.createElement("div");
  sheet.el.replaceWith(container);
  window.__twyneDraftSheet = undefined;
  const editor = new Editor({
    element: container,
    editable: true,
    ...manuscriptEditorOptions(
      late.bindings,
      resolveOpeningInitial(folio?.layout ?? DEFAULT_LAYOUT),
    ),
    content: html,
  });
  if (caret !== null) {
    editor.commands.setTextSelection(
      positionAtTextOffset(editor.state.doc, caret),
    );
    editor.view.focus();
  }
  handle = {
    folioId: sheet.folioId,
    editor,
    wrap: sheet.wrap,
    dirty: sheet.dirty,
    bind: late.bind,
  };
  window.__twyneEarlyEditor = handle;
  addEventListener("pagehide", saveMirror);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") saveMirror();
  });
  performance.mark("twyne:early-editor");
}

window.__twyneBootManuscript = bootManuscriptEditor;
