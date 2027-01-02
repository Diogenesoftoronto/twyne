import { setZenMode } from "../../utils/zen-transition";
import {
  accountDisplayName,
  accountAvatarUrl,
} from "../../utils/account-display";
import { announceStartupSettled } from "../ui/after-startup";
import {
  component$,
  useStore,
  useSignal,
  useStyles$,
  useVisibleTask$,
  noSerialize,
  $,
} from "@qwik.dev/core";
import { Editor as TiptapEditor, type Editor } from "@tiptap/core";
import {
  discardDraftSheet,
  positionAtTextOffset,
  rememberDraftSheetGeometry,
  takeDraftSheet,
  takeEarlyEditor,
} from "./draft-sheet";
import {
  manuscriptEditorOptions,
  type ManuscriptBindings,
} from "./manuscript-editor";
import { pageGeometryVars } from "./page-geometry-vars";
import { dress, wearAgain } from "./design-dressing";
import { TextSelection } from "@tiptap/pm/state";
import type {
  CitationInsertionDetail,
  CitationInsertionResult,
  DraftContentDetail,
  LayoutSettings,
  Persona,
  PersonaNotePayload,
  PersonaReply,
} from "../../types";
import {
  DEFAULT_LAYOUT,
  DOC_WIDTH_REM,
  resolvePageSetup,
  resolveOpeningInitial,
} from "../../types";
import { computePageGeometry } from "./pagination-geometry";
import { markTyping } from "../../utils/motion";
import { pxToRem, rootFontSize } from "../../utils/css-units";
import { downloadBlob } from "../../utils/download-blob";
import { isFileDrag } from "../../utils/file-drag";
import { buildFolioExportPayload } from "../../utils/folio-export";
import {
  reportApplicationDiagnostic,
  reportApplicationError,
} from "../../utils/application-diagnostics";
import { detectCitations } from "../../utils/citations";
import { useConvexClient } from "../../utils/convex-context";
import {
  hasAuthenticatedConvexIdentity,
  useAuth,
} from "../../utils/auth-context";
import { DEFAULT_COMPOSITOR_TAB } from "../../utils/compositor-toolbar";
import {
  recaseTextSegments,
  type TextCase,
} from "../../utils/typography-options";
import {
  registerVoiceEditor,
  invalidateVoiceWorkspace,
  openReadAlong,
} from "../../utils/live-voice-workspace";
import { createRevisionSnapshot } from "../../utils/revision-history";
import { MANUSCRIPT_READING_ID, ManuscriptPanel } from "./manuscript-panel";
import { WorkspaceLoading } from "./manuscript-opening";
import { SuggestionPanel } from "./suggestion-panel";
import { UserCommentPanel } from "./user-comment-panel";
import { PersonaNotePanel } from "./persona-note-panel";
import { bindPersonaNoteHover } from "./persona-note-hover";
import type { NoteEvidence } from "../../utils/note-evidence";
import type {
  resolveQuotationForReveal,
  RevealQuoteDetail,
} from "../../utils/quote-grounding";
import { REVEAL_QUOTE_EVENT } from "../../utils/quote-events";
import { InsertPanels } from "./insert-panels";
import { CompositorPanel } from "./compositor-panel";
import {
  loadEditorViewPreferences,
  saveEditorViewPreferences,
} from "../../utils/editor-view-preferences";
import {
  FOCUS_SELECTION_ACTIONS_EVENT,
  SelectionActions,
} from "./selection-actions";
import { InstrumentDock } from "../instruments/instrument-dock";
import { SceneWorldDock } from "../instruments/scene-world-dock";
import { ThreadsInstrument } from "../in-flow/thread-instrument";
import { CopySlip } from "../copy/copy-slip";
import { StorySlip } from "../story/story-slip";
import { SET_HERE, SetLine } from "../set/set-line";
import { LineSlip } from "../composing/line-slip";
import { typesetHere } from "../composing/typeset-here";
import { openInstrumentDock } from "../../utils/instrument-dock";
import { openWorkingRoom } from "../../utils/working-rooms";
import {
  instrumentRoomAnchorMatches,
  type InstrumentRoomAnchor,
} from "../../utils/instrument-source";
import type {
  InstrumentRoomRequest,
  InstrumentRoomResult,
} from "../../utils/instrument-room";
import { buildEntityInstrumentIndex } from "../../utils/entity-instrument";
import { segmentDocument } from "../../utils/living-desk/segment";
import { livingDeskController } from "../../utils/living-desk-contract";
import {
  threadInstrumentController,
  threadInstrumentSnapshot,
} from "../../utils/thread-instrument";
import { inFlowController } from "./extensions/in-flow-anchor";
import { researchSelection } from "../../utils/background-work";

/**
 * The reading the toolbar owns. Stable rather than derived from the
 * selection, so the transport can find the reading it started.
 */
const REGISTRY_COMMAND_ALIASES: Partial<Record<EditorCommandId, string>> = {
  "format.bold": "bold",
  "format.italic": "italic",
  "format.underline": "underline",
  "format.strike": "strike",
  "format.highlight": "highlight",
  "format.superscript": "superscript",
  "format.subscript": "subscript",
  "format.clear": "clearFormatting",
  "paragraph.heading-1": "h1",
  "paragraph.heading-2": "h2",
  "paragraph.heading-3": "h3",
  "paragraph.bullet-list": "bullet",
  "paragraph.numbered-list": "ordered",
  "paragraph.task-list": "taskList",
  "paragraph.blockquote": "blockquote",
  "paragraph.code-block": "code",
  "paragraph.align-left": "left",
  "paragraph.align-center": "center",
  "paragraph.align-right": "right",
  "paragraph.justify": "justify",
  "insert.horizontal-rule": "horizontal",
  "insert.page-break": "pageBreak",
  "history.undo": "undo",
  "history.redo": "redo",
  "table.add-row-before": "addRowBefore",
  "table.add-row-after": "addRowAfter",
  "table.add-column-before": "addColumnBefore",
  "table.add-column-after": "addColumnAfter",
  "table.merge-cells": "mergeCells",
  "table.split-cell": "splitCell",
  "table.delete-row": "deleteRow",
  "table.delete-column": "deleteColumn",
  "table.delete-table": "deleteTable",
};

import { api } from "../../../convex/_generated/api";
import {
  loadUserComments,
  upsertUserComment,
  appendUserCommentReply,
  toggleUserCommentResolved,
  deleteUserComment,
  deleteUserComments,
  type UserCommentReply,
} from "../../utils/user-comments";
import {
  collectCommentMarkIdsFromHtml,
  reconcileCommentAnchors,
} from "../../utils/reconcile-comments";
import { reconcileCurrentCommentAnchors } from "../../utils/comment-reconciliation";
import { bindNetworkStatusEvents } from "../../utils/convex-sync";
import { applyDocumentMeta } from "../../utils/document";
import {
  removeCommentMarkById,
  syncCommentMarkResolution,
} from "./extensions/comment-mark";
import { removePersonaNoteMarkById } from "./extensions/persona-note-mark";
import { collectInlineNotes, noteKey, openInlineNote } from "./note-editing";
import {
  alternativesController,
  alternativesSnapshot,
} from "./extensions/alternatives";
import { AlternativesPalette } from "./alternatives-palette";
import { FindReplacePanel } from "./find-replace-panel";
import { ShortcutDialog } from "./shortcut-dialog";
import { EDITOR_KEYBINDINGS, chordMatches } from "../../utils/keybindings";
import { DocumentOutline } from "./document-outline";
import { buildDocumentOutline } from "../../utils/document-outline";
import { type RemoteCursor } from "./extensions/remote-cursors";
import { resolveKit, type KitId } from "../../utils/typst/kits";
import {
  FOLIO_CONTENT_SAVED,
  loadFolioContentSnapshotFromIdb,
  saveFolioKitToIdb,
  type FolioContentSavedDetail,
} from "../../utils/idb";
import { TypstWorkspace } from "./typst-workspace";
import {
  DRAFT_SNAPSHOT_REQUEST,
  type DraftSnapshotRequest,
  startPresence,
  stopPresence,
  updateCursor,
  watchRemoteChanges,
  stopWatchingRemote,
} from "../../utils/collaboration";
import { drawDiagrams } from "./mermaid-theme";
import {
  syncDraftToLix,
  mergeAgentChanges,
  proposeBlockEdit,
  splitBlocks,
} from "../../utils/lix";
import {
  updateSuggestionStatusLocally,
  saveSuggestionLocally,
} from "../../utils/convex-sync";
import type { SuggestionPayload, Suggestion } from "../../types";
import {
  computeFallbackCardGeometry,
  computeMarginCardGeometry,
  type AnchorRect,
  type PopoverGeometry,
} from "./popover-positioning";
import {
  EMPTY_TABLE_TOOLBAR_SNAPSHOT,
  FloatingTableToolbar,
  TableInsertionGrid,
  createTableToolbarController,
  runTableToolbarIntent,
  type TableToolbarIntent,
} from "./table-core";
import {
  runTableCellFormatIntent,
  type TableCellFormatIntent,
} from "./extensions/table-cell-format";
import { TableCellFormatControls } from "./table-cell-format-controls";
import { getSlashCommandState } from "./extensions/slash-command";
import { SlashCommandMenu } from "./slash-command-menu";
import type { EditorCommandId } from "../../utils/editor-commands";
import {
  chooseAndInsertImages,
  retryImageUpload,
  type ImageNodeAttributes,
} from "./extensions/image-node";
import { ImageInspector } from "./image-inspector";
import {
  createImageUploadAdapter,
  type ImageUploadAdapter,
} from "../../utils/image-upload";
import type {
  EditorStore,
  NotePopover,
  TwyneEditorProps,
} from "./editor-state";
export type { EditorNote, EditorStore } from "./editor-state";
import {
  MARGIN_SLOT_EVENT,
  OPEN_MARGIN_THREAD_EVENT,
  commentItemId,
  marginSurface,
  noteItemId,
  setMarginThread,
  suggestionItemId,
  slotPlacement,
  type MarginSlotDetail,
  type OpenMarginThreadDetail,
} from "../../utils/margin-surface";

const OPEN_WRITER_COMMENT_EVENT = "twyne:open-writer-comment";
interface OpenWriterCommentDetail {
  commentId: string;
  markEl: HTMLElement;
}

function reportCommentSyncError(operation: string, thrown: unknown): void {
  reportApplicationError(`twyne:editor:${operation}`, thrown, {
    source: "convex",
    title: "Comment sync is paused",
    dedupeKey: "comment-sync",
    metadata: { feature: "comments", operation },
  });
}

/**
 * Walk every table in the editor mount and ensure the first row of each
 * (i.e. the header row) carries a `.row-resize-handle` in every <th>.
 * Strips stale handles on cells that are no longer in the header row so
 * toggling the header row off cleans up the grip.
 */
const refreshRowResizeHandles = (mount: HTMLElement) => {
  const tables = mount.querySelectorAll("table");
  tables.forEach((table) => {
    const firstRow = table.querySelector("tr");
    if (!firstRow) return;
    const ths = firstRow.children;
    if (ths.length === 0) return;
    Array.from(ths).forEach((cell) => {
      if (cell.tagName !== "TH") {
        const stale = cell.querySelectorAll(".row-resize-handle");
        stale.forEach((n) => n.remove());
        return;
      }
      if (cell.querySelector(".row-resize-handle")) return;
      const handle = document.createElement("span");
      handle.className = "row-resize-handle";
      handle.setAttribute("contenteditable", "false");
      handle.setAttribute("aria-hidden", "true");
      cell.appendChild(handle);
    });
  });
};

export const TwyneEditor = component$(
  ({
    editorSignal,
    initialContent = "",
    activeFolioId,
    activeFolio,
    brief,
    dossierPending = false,
    sharedLixId,
    readOnly = false,
    onCopyPassages$,
    onEditorialContext$,
    onManuscriptFocus$,
  }: TwyneEditorProps) => {
    const clientSig = useConvexClient();
    const auth = useAuth();
    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(({ track }) => {
      track(() => JSON.stringify(brief?.answers ?? {}));
      track(() => auth.value.user?.id);
      livingDeskController()?.refreshContext();
    });
    const threadDrafts = useStore<Record<string, string>>({});
    const editorRoot = useSignal<HTMLDivElement>();
    const threadRequest = useSignal(0);
    const startupFailed = useSignal(false);
    const supportingReady = useSignal(false);
    const store = useStore<EditorStore>({
      editor: null,
      meta: {
        title: "Untitled",
        wordCount: 0,
        characterCount: 0,
        readingTime: 1,
      },
      isDragOver: false,
      isAnalysisRunning: false,
      active: {
        isInTable: false,
      },
      showImageInput: false,
      imageUrl: "",
      imageUploadAdapter: null,
      selectedImage: null,
      imageUploadError: null,
      showMermaidInput: false,
      codeLinesInput: null,
      mermaidSource: "",
      noteInputKind: null,
      noteText: "",
      notes: [],
      hasSelection: false,
      selectionAction: null,
      notePopover: null,
      suggestionPopover: null,
      stampVisible: false,
      lastSavedAt: null,
      userCommentPopover: null,
      canUndo: false,
      canRedo: false,
      activeFolioId: activeFolioId ?? "",
      layout: activeFolio?.layout ?? DEFAULT_LAYOUT,
      drawn: activeFolio?.layout ?? DEFAULT_LAYOUT,
      dressed: false,
      designName: "",
      kit: "essay" as KitId,
      headerText: activeFolio?.header ?? "",
      footerText: activeFolio?.footer ?? "",
      showLayout: false,
      layoutPanelMaxH: 544,
      exportingPdf: false,
      includePersonaCommentsInExport: false,
      showFindReplace: false,
      showShortcutDialog: false,
      showOutline: false,
      outline: {
        items: [],
        flat: [],
        byId: {},
        documentSize: 0,
      },
      showTableInsertion: false,
      tableToolbar: EMPTY_TABLE_TOOLBAR_SNAPSHOT,
      cellFormat: {
        cellCount: 0,
        backgroundColor: null,
        horizontalAlignment: null,
        verticalAlignment: null,
        borderColor: null,
        borderStyle: null,
        borderWidth: null,
        stylePreset: null,
      },
      slashOpen: false,
      slashQuery: "",
      slashLeft: 0,
      slashTop: 0,
      zenMode: true,
      compositorOpen: false,
      openPicker: null,
      currentColor: null,
      currentHighlight: null,
      currentFontFamily: null,
      currentFontSize: null,
      currentLineHeight: null,
      currentSpaceBefore: null,
      currentSpaceAfter: null,
      currentKeepWithNext: false,
      pageCount: 1,
      paginationActive: false,
      toolbarTab: DEFAULT_COMPOSITOR_TAB,
    });

    useStyles$(`
    .twyne-editor {
      min-height: 100%;
    }
    /* Zen mode: quiet the manuscript down to plain text while writing.
       The marks (and their data) are untouched, only the visual
       highlighting and hover previews are suppressed, so nothing is lost
       on toggle-off. */
    .twyne-editor.zen-mode .twyne-persona-note {
      background: none !important;
      border-bottom: none !important;
      animation: none !important;
      cursor: text;
    }
    .twyne-editor.zen-mode .ProseMirror .twyne-comment-mark {
      background: none !important;
      border-bottom: none !important;
      cursor: text;
    }
    .twyne-editor.zen-mode .ProseMirror .citation-mark {
      background: none;
      border-bottom: none;
      cursor: text;
    }
    .twyne-editor.zen-mode .twyne-suggestion {
      background: none !important;
      text-decoration: none;
    }
    .twyne-editor.zen-mode .twyne-endnote {
      color: var(--color-ink-muted);
      background: none;
    }
    /* Keep the toolbar quiet even while the pointer passes over it. */
    .twyne-editor.zen-mode .twyne-toolbar {
      opacity: 0.15;
      transition: opacity 0.3s ease;
    }
    .persona-note-thread {
      max-height: 240px;
      overflow-y: auto;
    }
    .persona-note-thread > [data-author-kind="user"] > div {
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
    }
    .persona-note-thread > [data-author-kind="persona"] > div {
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.18);
    }
    .persona-note-typing .typing-dots {
      display: inline-flex;
      gap: 2px;
      font-weight: 700;
    }
    .persona-note-typing .typing-dots span {
      animation: persona-note-bounce 1.1s infinite ease-in-out;
    }
    .persona-note-typing .typing-dots span:nth-child(2) {
      animation-delay: 0.18s;
    }
    .persona-note-typing .typing-dots span:nth-child(3) {
      animation-delay: 0.36s;
    }
    @keyframes persona-note-bounce {
      0%, 80%, 100% {
        transform: translateY(0);
        opacity: 0.4;
      }
      40% {
        transform: translateY(-3px);
        opacity: 1;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .persona-note-typing .typing-dots span {
        animation: none;
      }
    }
  `);

    // The sheet wears the piece's design from the composing room.
    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(({ track, cleanup }) => {
      const folioId = track(() => store.activeFolioId);
      const layout = track(() => store.layout);
      const kit = track(() => store.kit);
      const put = (worn: Awaited<ReturnType<typeof dress>>) => {
        if (!worn) return;
        store.dressed = worn.dressed;
        store.drawn = worn.drawn;
        store.designName = worn.name;
      };
      if (!store.designName) put(wearAgain(folioId, layout));
      let gone = false;
      const read = () => {
        void dress(folioId, layout, kit, () => !gone).then(put, () => {});
      };
      read();
      window.addEventListener("twyne:livery-changed", read);
      window.addEventListener("twyne:house-changed", read);
      cleanup(() => {
        gone = true;
        window.removeEventListener("twyne:livery-changed", read);
        window.removeEventListener("twyne:house-changed", read);
      });
    });

    // Apply the live layout to the editor surface via CSS custom properties,
    // so the same LayoutSettings drive editor / export / print.
    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(({ track }) => {
      const layout = track(() => store.drawn);
      const editor = track(() => store.editor);
      editor?.commands.setOpeningInitial(resolveOpeningInitial(layout));
      const root = document.documentElement;
      const vars = pageGeometryVars(layout, rootFontSize());
      for (const [name, value] of Object.entries(vars.set))
        root.style.setProperty(name, value);
      for (const name of vars.remove) root.style.removeProperty(name);
      rememberDraftSheetGeometry(store.activeFolioId, vars.set, {
        zen: track(() => store.zenMode),
        paginated: resolvePageSetup(layout).pagination === "paginated",
      });
    });

    // Capture replies before Qwik loads a lazy event handler or another thread
    // opens. The field carries its own identity, independent of the active card.
    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(({ cleanup }) => {
      const root = editorRoot.value;
      if (!root) return;
      const saveThreadDraft = (event: Event) => {
        const field = event.target;
        if (!(field instanceof HTMLTextAreaElement)) return;
        const id = field.dataset.threadDraftId;
        const kind = field.dataset.threadDraftKind;
        if (!id) return;
        const draft = field.value;
        if (kind === "note") {
          threadDrafts[noteItemId(id)] = draft;
          const note = store.notePopover;
          if (note?.id === id) store.notePopover = { ...note, draft };
        } else if (kind === "comment") {
          threadDrafts[commentItemId(id)] = draft;
          const comment = store.userCommentPopover;
          if (comment?.id === id) {
            store.userCommentPopover = { ...comment, draft };
          }
        }
      };
      root.addEventListener("input", saveThreadDraft, true);
      cleanup(() => root.removeEventListener("input", saveThreadDraft, true));
    });

    // Dismiss the editor popovers on outside click.
    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(({ cleanup, track }) => {
      const layoutOpen = track(() => store.showLayout);
      const pickerOpen = track(() => store.openPicker);
      if (!layoutOpen && !pickerOpen) return;
      const onDoc = (e: MouseEvent) => {
        const t = e.target as HTMLElement | null;
        if (t && t.closest("[data-layout-popover]")) return;
        if (t && t.closest('[aria-label="Page layout"]')) return;
        // The formatting popovers and the buttons that open them. Matching on
        // the wrapper rather than each control keeps a click on a swatch from
        // closing the picker it came from.
        if (t && t.closest("[data-color-picker]")) return;
        if (t && t.closest("[data-type-popover]")) return;
        if (t && t.closest("[aria-expanded]")) return;
        store.showLayout = false;
        store.openPicker = null;
      };
      document.addEventListener("mousedown", onDoc);
      cleanup(() => document.removeEventListener("mousedown", onDoc));
    });

    // Qwik must capture these QRLs before the editor setup task is extracted.
    /**
     * Open the user-comment popover for a given mark. Loads the body,
     * replies, and resolve state from Lix (Convex will catch up on
     * the next sync). The popover position is anchored to the mark's
     * bounding rect, with a small offset to keep it readable.
     */
    const openUserCommentPopover = $(
      async (commentId: string, markEl: HTMLElement) => {
        const token = ++threadRequest.value;
        const rect = markEl.getBoundingClientRect();
        const pageRect = markEl
          .closest<HTMLElement>(".page-canvas")
          ?.getBoundingClientRect();
        const geom = computeMarginCardGeometry({
          vw: window.innerWidth,
          vh: window.innerHeight,
          rect: {
            left: rect.left,
            top: rect.top,
            bottom: rect.bottom,
          },
          page: pageRect
            ? { left: pageRect.left, right: pageRect.right }
            : { left: rect.left, right: rect.right },
        });
        const itemId = commentItemId(commentId);
        const slot = await marginSurface()?.reveal(itemId, rect.top);
        const place = slot
          ? { ...slotPlacement(slot), margin: itemId }
          : { x: geom.x, top: geom.top, bottom: geom.bottom, maxH: geom.maxH };
        const all = await loadUserComments();
        if (token !== threadRequest.value || !markEl.isConnected) return;
        store.notePopover = null;
        store.suggestionPopover = null;
        store.selectionAction = null;
        const c = all.find(
          (x) => x.id === commentId && x.folioId === store.activeFolioId,
        );
        if (!c) {
          // The mark exists but the body didn't sync. Show a placeholder
          // so the writer can resolve or delete it; the next addComment
          // round-trip will populate the body.
          store.userCommentPopover = {
            mode: "thread",
            visible: true,
            id: commentId,
            author: "You",
            text: "(comment body not yet synced)",
            quote: markEl.textContent ?? "",
            createdAt: Date.now(),
            ...place,
            from: null,
            to: null,
            resolved: false,
            replies: [],
            draft: threadDrafts[itemId] ?? "",
          };
          return;
        }
        store.userCommentPopover = {
          mode: "thread",
          visible: true,
          id: c.id,
          author: c.author,
          text: c.text,
          quote: c.anchor ?? markEl.textContent ?? "",
          createdAt: c.createdAt,
          ...place,
          from: null,
          to: null,
          resolved: c.resolved,
          replies: c.replies,
          draft: threadDrafts[itemId] ?? "",
        };
      },
    );

    /** Persist the captured comment locally and sync only to the same account. */
    const persistNewComment = $(
      async (
        commentId: string,
        text: string,
        anchor: string,
        folioId: string,
        expectedAccount?: string | null,
      ) => {
        const account = auth.value.user?.id ?? null;
        if (expectedAccount !== undefined && expectedAccount !== account)
          return false;
        try {
          await upsertUserComment({
            id: commentId,
            folioId,
            text,
            author: "You",
            anchor,
            resolved: false,
            createdAt: Date.now(),
            updatedAt: Date.now(),
            replies: [],
          });
          // A local write already in progress belongs to its captured folio.
          // Never sync that write using a different account after an await.
          if ((auth.value.user?.id ?? null) !== account) return true;
          const client = clientSig.value;
          if (client && folioId && hasAuthenticatedConvexIdentity(auth.value)) {
            try {
              await client.mutation(api.userComments.addComment, {
                commentId,
                folioId,
                text,
                author: "You",
                anchor,
              });
            } catch (err) {
              reportCommentSyncError("add-comment", err);
            }
          }
          // The Marginalia panel lives in a sibling component and watches
          // this event to know when to refetch. Fire it once the local
          // write is committed so the writer's new note shows up there
          // without a manual reload.
          window.dispatchEvent(new CustomEvent("twyne:user-comments-changed"));
          return true;
        } catch (err) {
          console.warn("[twyne:editor] persistNewComment failed:", err);
          return false;
        }
      },
    );

    /** Create one anchored marginal note from a preserved text range. */
    const createSelectionComment = $(
      async (
        body: string,
        range: { from: number; to: number },
        openPopover: boolean,
        notifyMentions = true,
        expected?: {
          anchor: InstrumentRoomAnchor;
          accountId: string | null;
          editor: Editor;
        },
      ): Promise<string | null> => {
        const editor = store.editor;
        if (
          !editor ||
          range.from >= range.to ||
          range.to > editor.state.doc.content.size
        ) {
          return null;
        }
        // A QRL can load asynchronously after the caller checked its source.
        // Validate again inside this function, immediately before marking text.
        if (
          expected &&
          (readOnly ||
            editor !== expected.editor ||
            editor.isDestroyed ||
            !editor.isEditable ||
            (auth.value.user?.id ?? null) !== expected.accountId ||
            range.from !== expected.anchor.from ||
            range.to !== expected.anchor.to ||
            !instrumentRoomAnchorMatches(
              editor.state.doc,
              store.activeFolioId ?? "",
              expected.anchor,
            ))
        )
          return null;
        const folioId = store.activeFolioId || "";
        const anchor = editor.state.doc.textBetween(range.from, range.to, " ");
        if (!anchor.trim()) return null;

        const commentId = crypto.randomUUID();
        editor
          .chain()
          .focus()
          .setTextSelection(range)
          .setMark("commentMark", {
            id: commentId,
            author: "You",
            color: "var(--color-writer-note)",
          })
          .run();

        const persisted = await persistNewComment(
          commentId,
          body,
          anchor,
          folioId,
          expected?.accountId,
        );
        if (!persisted) return null;

        if (notifyMentions)
          window.dispatchEvent(
            new CustomEvent("twyne:user-comment-mentions", {
              detail: { commentId, text: body },
            }),
          );

        if (openPopover) {
          requestAnimationFrame(() => {
            const markEl = document.querySelector(
              `.twyne-comment-mark[data-comment-id="${commentId}"]`,
            ) as HTMLElement | null;
            if (markEl) void openUserCommentPopover(commentId, markEl);
          });
        }
        return commentId;
      },
    );

    /** Instruments keep a source snapshot after the ordinary selection closes. */
    const askInstrumentRoom = $(
      async (
        request: InstrumentRoomRequest,
        anchor: InstrumentRoomAnchor,
      ): Promise<InstrumentRoomResult> => {
        const editor = store.editor;
        const account = auth.value.user?.id ?? null;
        const fresh = () =>
          !!editor &&
          !editor.isDestroyed &&
          editor.isEditable &&
          !readOnly &&
          store.editor === editor &&
          (auth.value.user?.id ?? null) === account &&
          instrumentRoomAnchorMatches(
            editor.state.doc,
            store.activeFolioId ?? "",
            anchor,
          );
        if (!fresh() || !request.body.trim() || request.body.length > 32_000)
          return {
            ok: false,
            message:
              "The source changed. Reopen the instrument before inviting an editor.",
          };
        const { loadPersonasFromIdb } = await import("../../utils/idb");
        const { PERSONAS } = await import("../../utils/personas");
        const cast = await loadPersonasFromIdb();
        const persona = (cast?.length ? cast : PERSONAS).find(
          (item) => item.id === request.personaId,
        );
        if (!fresh() || !persona || persona.name !== request.personaName)
          return {
            ok: false,
            message: "The room or source changed. Invite an editor again.",
          };
        // The request quotes tool context. Any @name inside that evidence is data,
        // not another invitation through the ordinary mention dispatcher.
        const commentId = await createSelectionComment(
          request.body,
          anchor,
          true,
          false,
          { anchor, accountId: account, editor: editor! },
        );
        if (!commentId)
          return {
            ok: false,
            message: "The margin request could not be saved.",
          };
        if (!fresh())
          return {
            ok: false,
            message:
              "The question was saved with its earlier passage. No editor was called after the context changed.",
          };
        store.selectionAction = null;
        await onEditorialContext$?.("comments");
        if (!fresh())
          return {
            ok: false,
            message:
              "The question was saved. Reopen its margin thread to invite an editor.",
          };
        window.dispatchEvent(
          new CustomEvent("twyne:ask-persona-on-comment", {
            detail: {
              commentId,
              personaId: persona.id,
              personaName: persona.name,
            },
          }),
        );
        return {
          ok: true,
          message: `The request for ${persona.name} is saved in the margin.`,
        };
      },
    );

    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(({ track }) => {
      track(() => auth.value.user?.image);
      track(() => auth.value.user?.name);
      const editor = track(() => store.editor);
      if (editor)
        editor.view.dispatch(
          editor.state.tr.setMeta("twyneAnchorIdentity", true),
        );
    });

    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(({ track, cleanup }) => {
      const editor = track(() => store.editor);
      const pending = track(() => dossierPending);
      const context = track(() => brief) ?? null;
      if (!editor || pending || !activeFolioId || readOnly) return;
      // The background readers (living desk, quick review), the in-flow
      // tools and the flow conductor bring judgement clients, the tool
      // catalogue and the AI client; load them once the editor is open.
      let stopped = false;
      const stops: Array<() => void> = [];
      cleanup(() => {
        stopped = true;
        for (const stop of stops) stop();
      });
      void Promise.all([
        import("./extensions/struggle-tracker"),
        import("./extensions/flow-conductor"),
        import("./extensions/living-desk"),
        import("./extensions/quick-review"),
      ])
        .then(
          ([
            { startInFlowTools },
            { startFlowConductor },
            { startLivingDesk },
            { startQuickReview },
          ]) => {
            if (stopped) return;
            stops.push(
              startLivingDesk(editor, {
                getClient: () => clientSig.value,
                folioId: activeFolioId,
                getReviewContext: () => ({
                  brief: JSON.stringify(brief?.answers ?? {}),
                }),
                getAccountKey: () => auth.value.user?.id ?? null,
              }),
              startQuickReview(
                editor,
                () => clientSig.value,
                activeFolioId,
                context,
              ),
              startInFlowTools(editor, {
                getClient: () => clientSig.value,
                isSignedIn: () => hasAuthenticatedConvexIdentity(auth.value),
                folioId: activeFolioId,
                brief: context,
                openPanel: (panel) => void onEditorialContext$?.(panel),
                onAskRoom: (request, anchor) =>
                  askInstrumentRoom(request, anchor),
              }),
              startFlowConductor(editor, {
                getClient: () => clientSig.value,
                folioId: activeFolioId,
                brief: context,
              }),
            );
          },
        )
        .catch((error) =>
          reportApplicationDiagnostic("twyne:editor:in-flow-tools", error),
        );
    });

    // The live story of this piece: what is filed, tied to the words it was
    // filed on. The slip, the board's Story tab and the wall all read it.
    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(({ track, cleanup }) => {
      const editor = track(() => store.editor);
      const pending = track(() => dossierPending);
      if (!editor || pending || !activeFolioId || readOnly) return;
      let stopped = false;
      let stop: (() => void) | undefined;
      cleanup(() => {
        stopped = true;
        stop?.();
      });
      void import("../story/story-desk")
        .then(({ startStoryDesk }) => {
          if (!stopped) stop = startStoryDesk(editor, { folioId: activeFolioId });
        })
        .catch((error) =>
          reportApplicationDiagnostic("twyne:editor:story", error),
        );
    });

    // The copy desk of this piece: what the corrector finds, followed through
    // every edit. The marks, the slip and the board's Copy desk all read it.
    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(({ track, cleanup }) => {
      const editor = track(() => store.editor);
      const pending = track(() => dossierPending);
      if (!editor || pending || !activeFolioId) return;
      let stopped = false;
      let stop: (() => void) | undefined;
      cleanup(() => {
        stopped = true;
        stop?.();
      });
      void import("../copy/copy-desk")
        .then(({ startCopyDesk }) => {
          if (!stopped)
            stop = startCopyDesk(editor, { folioId: activeFolioId, readOnly });
        })
        .catch((error) =>
          reportApplicationDiagnostic("twyne:editor:copy-desk", error),
        );
    });

    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(
      ({ cleanup }) => {
        let disposed = false;
        cleanup(() => {
          disposed = true;
        });
        const initialize = ({ Editor }: { Editor: typeof TiptapEditor }) => {
          if (disposed) return;
          performance.mark("twyne:editor-runtime-ready");
          const el = editorRoot.value?.querySelector<HTMLElement>(
            "#twyne-editor-mount",
          );
          if (!el) throw new Error("The manuscript editor mount is missing.");
          let anchorCast: Persona[] = [];
          const offlineImageAdapter = createImageUploadAdapter({
            mode: "offline",
          });
          const imageUploadAdapter: ImageUploadAdapter = {
            mode: navigator.onLine ? "online" : "offline",
            upload(file, onProgress) {
              if (!navigator.onLine) {
                return offlineImageAdapter.upload(file, onProgress);
              }
              const client = clientSig.value;
              if (!client) {
                return Promise.reject(
                  new Error(
                    "Image storage is not connected yet. Try again shortly.",
                  ),
                );
              }
              return createImageUploadAdapter({
                mode: "online",
                client,
                folioId: () => store.activeFolioId,
              }).upload(file, onProgress);
            },
          };
          store.imageUploadAdapter = noSerialize(imageUploadAdapter);
          // ── The update path ────────────────────────────────────────────────
          //
          // `onUpdate` fires on every keystroke, so nothing O(document) may run
          // in it directly. Two schedulers sit behind it:
          //
          //   scheduleLiveMeta  throttled, cheap, keeps the word count moving
          //                                         while the writer types
          //   scheduleDerive    debounced, heavy, one `getHTML()` feeding
          //                                         persistence, comments, the
          //                                         Lix mirror and citations
          //
          // `getHTML()` is a full DOMSerializer pass over the manuscript and is
          // the most expensive call in the path, so it belongs in the second
          // group only. The debounce carries a max-wait so a writer who never
          // pauses still gets persisted on a bounded schedule.
          const LIVE_META_THROTTLE_MS = 200;
          const DERIVE_DEBOUNCE_MS = 500;
          const DERIVE_MAX_WAIT_MS = 2500;

          let liveMetaTimer: ReturnType<typeof setTimeout> | null = null;
          const scheduleLiveMeta = (e: Editor) => {
            if (liveMetaTimer) return; // leading-edge throttle: counts keep moving
            liveMetaTimer = setTimeout(() => {
              liveMetaTimer = null;
              applyDocumentMeta(store.meta, e.getText());
            }, LIVE_META_THROTTLE_MS);
          };

          let deriveTimer: ReturnType<typeof setTimeout> | null = null;
          let deriveDeadline = 0;
          const runDerive = (e: Editor) => {
            if (deriveTimer) clearTimeout(deriveTimer);
            deriveTimer = null;
            deriveDeadline = 0;

            const text = e.getText();
            const html = e.getHTML();

            applyDocumentMeta(store.meta, text);
            reconcileCommentsDebounced();
            mirrorDraft(html);

            // An empty scan clears the last reference when it is removed.
            window.dispatchEvent(
              new CustomEvent("twyne:citations", {
                detail: detectCitations(text),
              }),
            );

            // Consumers read the derived fields off the detail. None of them
            // should run regexes back over `html` to recover prose or counts.
            window.dispatchEvent(
              new CustomEvent<DraftContentDetail>("twyne:content", {
                detail: { html, text, wordCount: store.meta.wordCount },
              }),
            );
          };
          const scheduleDerive = (e: Editor) => {
            const now = Date.now();
            if (!deriveDeadline) deriveDeadline = now + DERIVE_MAX_WAIT_MS;
            if (deriveTimer) clearTimeout(deriveTimer);
            deriveTimer = setTimeout(
              () => runDerive(e),
              Math.max(0, Math.min(DERIVE_DEBOUNCE_MS, deriveDeadline - now)),
            );
          };
          cleanup(() => {
            if (liveMetaTimer) clearTimeout(liveMetaTimer);
            if (deriveTimer) clearTimeout(deriveTimer);
          });

          // A debounce that never fires is lost work. If the writer closes the
          // tab mid-window, derive now so the route can persist the last
          // keystrokes: it flushes straight to disk once the page is hidden.
          const flushDerive = () => {
            if (deriveTimer) runDerive(editor);
          };
          const cancelDerive = () => {
            if (deriveTimer) clearTimeout(deriveTimer);
            deriveTimer = null;
            deriveDeadline = 0;
          };
          const cancelReplacedDerive = (event: Event) => {
            const detail = (
              event as CustomEvent<{ folioId: string; origin?: string }>
            ).detail;
            if (
              detail.folioId === store.activeFolioId &&
              detail.origin !== "local"
            )
              cancelDerive();
          };
          window.addEventListener("pagehide", flushDerive);
          window.addEventListener("twyne:flush-manuscript", flushDerive);
          document.addEventListener("visibilitychange", flushDerive);
          window.addEventListener("twyne:typst-applying", cancelReplacedDerive);
          window.addEventListener(
            "twyne:folio-content-saved",
            cancelReplacedDerive,
          );
          cleanup(() => {
            window.removeEventListener("pagehide", flushDerive);
            window.removeEventListener("twyne:flush-manuscript", flushDerive);
            document.removeEventListener("visibilitychange", flushDerive);
            window.removeEventListener(
              "twyne:typst-applying",
              cancelReplacedDerive,
            );
            window.removeEventListener(
              "twyne:folio-content-saved",
              cancelReplacedDerive,
            );
          });

          // The route stamps this once content is actually on disk locally.
          const onDraftSaved = () => {
            store.lastSavedAt = Date.now();
          };
          window.addEventListener("twyne:draft-saved", onDraftSaved);
          cleanup(() =>
            window.removeEventListener("twyne:draft-saved", onDraftSaved),
          );

          // Mirror of the manuscript into Lix key_value blocks, so editor
          // branches (proposed edits) have real content to fork from.
          //
          // Only a shared session needs a *continuous* mirror: `watchRemoteChanges`
          // is the sole reader, and it only runs when `sharedLixId` is set. Solo
          // writers were paying for a full DOMParser re-parse plus one SQLite
          // round trip per block, on the main thread, every time they paused
          // typing: to populate rows nobody read. The accept-suggestion flow
          // syncs on demand right before it needs the blocks, so it stays correct
          // either way.
          let mirrorTimer: ReturnType<typeof setTimeout> | null = null;
          const mirrorDraft = (html: string) => {
            if (!sharedLixId) return;
            if (mirrorTimer) clearTimeout(mirrorTimer);
            mirrorTimer = setTimeout(() => {
              void syncDraftToLix(store.activeFolioId, html);
            }, 1200);
          };
          const mirrorSourceCommit = (event: Event) => {
            const detail = (
              event as CustomEvent<{
                folioId: string;
                source: string;
                html: string;
              }>
            ).detail;
            if (!sharedLixId || detail.folioId !== store.activeFolioId) return;
            if (mirrorTimer) clearTimeout(mirrorTimer);
            mirrorTimer = null;
            void syncDraftToLix(
              detail.folioId,
              detail.html,
              detail.source,
            ).catch((error) =>
              reportApplicationDiagnostic(
                "twyne:editor:source-collaboration",
                error,
                { operation: "sync" },
              ),
            );
          };
          window.addEventListener(
            "twyne:typst-source-committed",
            mirrorSourceCommit,
          );
          cleanup(() => {
            if (mirrorTimer) clearTimeout(mirrorTimer);
            window.removeEventListener(
              "twyne:typst-source-committed",
              mirrorSourceCommit,
            );
          });

          // Reconciliation of writer comments against the current document.
          // A deleted anchor means its thread has no remaining manuscript
          // subject, so remove it too rather than leaving unreachable ghosts
          // in Marginalia. Debouncing avoids walking the document per keypress.
          let reconcileTimer: ReturnType<typeof setTimeout> | null = null;
          let reconcileGeneration = 0;
          const reconcileCommentsDebounced = () => {
            if (reconcileTimer) clearTimeout(reconcileTimer);
            const generation = ++reconcileGeneration;
            const folioId = store.activeFolioId;
            const account = auth.value.user?.id ?? null;
            reconcileTimer = setTimeout(() => {
              reconcileTimer = null;
              void (async () => {
                const current = () =>
                  !!folioId &&
                  generation === reconcileGeneration &&
                  store.activeFolioId === folioId &&
                  (auth.value.user?.id ?? null) === account &&
                  store.editor === editor &&
                  !editor.isDestroyed &&
                  editor.isEditable;
                if (!current() || !folioId) return;
                // The typing snapshot may predate a fresh invitation. Read the
                // actual marks after storage returns, before identifying ghosts.
                const markIds = () =>
                  collectCommentMarkIdsFromHtml(editor.getHTML());
                let result = await reconcileCurrentCommentAnchors({
                  folioId,
                  loadThreads: loadUserComments,
                  isCurrent: current,
                  currentMarkIds: markIds,
                });
                if (!result) return;
                if (result.ghost.length > 0) {
                  const candidates = result.ghost.map((thread) => thread.id);
                  let deletionMarks: Set<string> | null = null;
                  const retained = await deleteUserComments(
                    candidates,
                    (thread) => {
                      if (!current() || thread.folioId !== folioId)
                        return false;
                      // deleteUserComments has another async read. An undo or a
                      // new mark during that read must still preserve the body.
                      deletionMarks ??= new Set(markIds());
                      return !deletionMarks.has(thread.id);
                    },
                  );
                  if (!current()) return;
                  const retainedIds = new Set(
                    retained.map((thread) => thread.id),
                  );
                  const deletedIds = candidates.filter(
                    (id) => !retainedIds.has(id),
                  );
                  result = reconcileCommentAnchors(
                    retained.filter((thread) => thread.folioId === folioId),
                    markIds(),
                  );
                  const client = clientSig.value;
                  if (
                    deletedIds.length &&
                    client &&
                    hasAuthenticatedConvexIdentity(auth.value)
                  ) {
                    await Promise.all(
                      deletedIds.map(async (commentId) => {
                        try {
                          await client.mutation(
                            api.userComments.deleteComment,
                            {
                              commentId,
                            },
                          );
                        } catch (err) {
                          reportCommentSyncError("delete-orphan-comment", err);
                        }
                      }),
                    );
                  }
                  if (!current()) return;
                  if (
                    store.userCommentPopover?.id &&
                    deletedIds.includes(store.userCommentPopover.id)
                  ) {
                    store.userCommentPopover = null;
                  }
                  if (deletedIds.length)
                    window.dispatchEvent(
                      new CustomEvent("twyne:user-comments-changed"),
                    );
                }
                if (!current()) return;
                window.dispatchEvent(
                  new CustomEvent("twyne:comments-reconciled", {
                    detail: result,
                  }),
                );
              })();
            }, 400);
          };
          // The workspace may arrive to find the manuscript already open: an
          // early editor (manuscript-boot.ts) built from the draft sheet, or the
          // sheet itself holding keystrokes. Adopt whichever is there.
          const manuscriptBindings: ManuscriptBindings = {
            uploadAdapter: imageUploadAdapter,
            onUploadError: (error) => {
              store.imageUploadError = error.message;
            },
            writer: () => ({
              personaId: "writer",
              name: auth.value.user
                ? accountDisplayName(auth.value.user)
                : "You",
              imageUrl: accountAvatarUrl(auth.value.user?.image),
            }),
            personas: () =>
              anchorCast.map((persona) => ({
                personaId: persona.id,
                name: persona.name,
                color: persona.color,
                imageUrl: persona.imageUrl,
              })),
            onUpdate: (e) => {
              scheduleLiveMeta(e);
              scheduleDerive(e);
            },
          };
          const early = takeEarlyEditor(store.activeFolioId);
          const draftSheet = early ? null : takeDraftSheet(store.activeFolioId);
          performance.mark("twyne:editor-construct-start");
          let editor: Editor;
          if (early) {
            editor = early.editor;
            const hadFocus = editor.view.dom.contains(document.activeElement);
            early.bind(manuscriptBindings);
            el.appendChild(editor.view.dom);
            (editor.options as { element?: Element }).element = el;
            early.wrap.remove();
            editor.setEditable(!readOnly);
            if (hadFocus) editor.view.focus();
            // Edits made before the workspace arrived are saved like any other.
            if (early.dirty) scheduleDerive(editor);
          } else {
            editor = new Editor({
              element: el,
              editable: !readOnly,
              ...manuscriptEditorOptions(
                manuscriptBindings,
                resolveOpeningInitial(store.drawn),
              ),
              content: draftSheet?.html ?? initialContent,
            });
          }
          performance.mark("twyne:editor-constructed");
          if (draftSheet) {
            if (draftSheet.caret !== null) {
              editor.commands.setTextSelection(
                positionAtTextOffset(editor.state.doc, draftSheet.caret),
              );
              // Focus now, while the sheet still holds focus: Tiptap's focus
              // command waits a frame, and keys pressed in between would land
              // on <body> once the sheet is removed.
              editor.view.focus();
              editor.commands.scrollIntoView();
            }
            // Same task as construction: no keystroke can land in between.
            draftSheet.remove();
            // Edits typed into the sheet are saved like any other edit.
            if (draftSheet.html !== null) scheduleDerive(editor);
          }
          // While the rest of the workspace mounts, Qwik may move DOM around
          // the editor, which drops focus to nothing. A writer who is already
          // typing (after the draft sheet, or straight away) must keep it, so
          // put it back once that update has finished. A deliberate move
          // elsewhere has a related target and is kept.
          const keepFocusUntil = Date.now() + 5000;
          const keepFocus = (event: FocusEvent) => {
            if (event.relatedTarget || Date.now() > keepFocusUntil) return;
            queueMicrotask(() => {
              const active = document.activeElement;
              if (!editor.isDestroyed && (!active || active === document.body))
                editor.view.focus();
            });
          };
          const focusTarget = editor.view.dom;
          focusTarget.addEventListener("focusout", keepFocus);
          setTimeout(
            () => focusTarget.removeEventListener("focusout", keepFocus),
            5000,
          );

          // ProseMirror handles pointer events inside its own managed DOM and
          // can stop them before Qwik's delegated listener reaches the mount
          // wrapper. A drag selection is only final on pointer release, so
          // keep the action card out of the transaction churn until then.
          let selectionPointerActive = false;
          let nativeTextDragActive = false;
          const dismissEditorialFurniture = () => {
            store.showImageInput = false;
            store.selectionAction = null;
            const comment = store.userCommentPopover;
            store.userCommentPopover =
              comment?.mode === "compose"
                ? { ...comment, visible: false }
                : null;
            store.openPicker = null;
            void onManuscriptFocus$?.();
          };

          // Sharing must serialize the exact document Tiptap owns, including
          // edits still inside the route's persistence debounce. The share
          // control requests this snapshot synchronously immediately before it
          // mirrors and serializes Lix.
          const provideDraftSnapshot = (event: Event) => {
            const detail = (event as CustomEvent<DraftSnapshotRequest>).detail;
            if (detail.folioId === store.activeFolioId) {
              detail.html = editor.getHTML();
            }
          };
          window.addEventListener(DRAFT_SNAPSHOT_REQUEST, provideDraftSnapshot);
          cleanup(() =>
            window.removeEventListener(
              DRAFT_SNAPSHOT_REQUEST,
              provideDraftSnapshot,
            ),
          );

          /** Record the finished text range as a durable manuscript action. */
          const refreshSelectionAction = () => {
            if (
              nativeTextDragActive ||
              threadInstrumentSnapshot().open ||
              alternativesSnapshot()
            ) {
              store.selectionAction = null;
              return;
            }
            const { from, to } = editor.state.selection;
            store.hasSelection = from !== to;
            if (
              from !== to &&
              editor.state.selection instanceof TextSelection
            ) {
              const text = editor.state.doc.textBetween(from, to, " ").trim();
              if (text) {
                const start = editor.view.coordsAtPos(from);
                const end = editor.view.coordsAtPos(to);
                const cardHalfWidth = Math.min(
                  16 * rootFontSize(),
                  window.innerWidth / 2 - 8,
                );
                const center =
                  (Math.min(start.left, end.left) +
                    Math.max(start.right, end.right)) /
                  2;
                const x = Math.max(
                  cardHalfWidth,
                  Math.min(window.innerWidth - cardHalfWidth, center),
                );
                const placement = start.top > 112 ? "above" : "below";
                const prior = store.selectionAction;
                store.selectionAction = {
                  from,
                  to,
                  text,
                  x,
                  y: placement === "above" ? start.top - 10 : end.bottom + 10,
                  placement,
                  error:
                    prior?.from === from && prior.to === to
                      ? prior.error
                      : null,
                };
              } else {
                store.selectionAction = null;
              }
            } else {
              store.selectionAction = null;
            }
          };

          const finishSelectionPointer = () => {
            selectionPointerActive = false;
            document.removeEventListener("pointerup", finishSelectionPointer);
            document.removeEventListener(
              "pointercancel",
              finishSelectionPointer,
            );
            // Browser selection and ProseMirror selection settle after pointerup.
            // Waiting one frame makes the menu deterministic for a drag that
            // ends over either text or the manuscript's empty page area.
            requestAnimationFrame(refreshSelectionAction);
          };
          const beginSelectionPointer = () => {
            selectionPointerActive = true;
            dismissEditorialFurniture();
            document.addEventListener("pointerup", finishSelectionPointer);
            document.addEventListener("pointercancel", finishSelectionPointer);
          };
          // A native text drag emits pointercancel. It is not a completed selection:
          // reopening the action card here covers the paragraph the writer wants to drop onto.
          const beginTextDrag = () => {
            nativeTextDragActive = true;
            store.selectionAction = null;
          };
          const finishTextDrag = () => {
            nativeTextDragActive = false;
            selectionPointerActive = false;
            requestAnimationFrame(refreshSelectionAction);
          };
          editor.view.dom.addEventListener("dragstart", beginTextDrag, true);
          document.addEventListener("dragend", finishTextDrag);
          editor.view.dom.addEventListener(
            "pointerdown",
            beginSelectionPointer,
            true,
          );
          cleanup(() => {
            editor.view.dom.removeEventListener(
              "dragstart",
              beginTextDrag,
              true,
            );
            document.removeEventListener("dragend", finishTextDrag);
            editor.view.dom.removeEventListener(
              "pointerdown",
              beginSelectionPointer,
              true,
            );
            document.removeEventListener("pointerup", finishSelectionPointer);
            document.removeEventListener(
              "pointercancel",
              finishSelectionPointer,
            );
          });

          // ── Mod-A is always the document, never the page ──
          // ProseMirror's own keymap selects the document on Mod-A, but only
          // when the key reaches it: once focus sits on a toolbar button, the
          // page margin, or a widget inside the manuscript, the browser falls
          // through to a page-wide selection instead. Capture at the document,
          // ahead of every other listener, so the outcome is deterministic
          // wherever the writer is working:
          //   field (input/textarea/select), another editable, or a dialog
          //                                → native selection there
          //   anywhere else on the page    → the whole manuscript, focused
          const selectManuscript = (e: KeyboardEvent) => {
            if (e.key.toLowerCase() !== "a" || e.shiftKey || e.altKey) return;
            if (!e.ctrlKey && !e.metaKey) return;
            if (editor.isDestroyed) return;
            const target = e.target instanceof Element ? e.target : null;
            if (
              target &&
              !editor.view.dom.contains(target) &&
              (target.closest(
                "input, textarea, select, [role='dialog'], dialog",
              ) ||
                (target instanceof HTMLElement && target.isContentEditable))
            ) {
              return;
            }
            if (
              target &&
              editor.view.dom.contains(target) &&
              target.matches("input, textarea, select")
            ) {
              return;
            }
            e.preventDefault();
            e.stopPropagation();
            editor
              .chain()
              .focus(null, { scrollIntoView: false })
              .selectAll()
              .run();
          };
          document.addEventListener("keydown", selectManuscript, true);
          cleanup(() => {
            document.removeEventListener("keydown", selectManuscript, true);
          });

          const refreshActive = () => {
            if (!selectionPointerActive) refreshSelectionAction();
            const active = {
              bold: editor.isActive("bold"),
              italic: editor.isActive("italic"),
              underline: editor.isActive("underline"),
              strike: editor.isActive("strike"),
              highlight: editor.isActive("highlight"),
              h1: editor.isActive("heading", { level: 1 }),
              h2: editor.isActive("heading", { level: 2 }),
              h3: editor.isActive("heading", { level: 3 }),
              bullet: editor.isActive("bulletList"),
              ordered: editor.isActive("orderedList"),
              taskList: editor.isActive("taskList"),
              blockquote: editor.isActive("blockquote"),
              code: editor.isActive("codeBlock"),
              left: editor.isActive({ textAlign: "left" }),
              center: editor.isActive({ textAlign: "center" }),
              right: editor.isActive({ textAlign: "right" }),
              justify: editor.isActive({ textAlign: "justify" }),
              superscript: editor.isActive("superscript"),
              subscript: editor.isActive("subscript"),
              isInTable: editor.isActive("table"),
              canMergeCells:
                editor.isActive("table") && editor.can().mergeCells(),
              canSplitCell:
                editor.isActive("table") && editor.can().splitCell(),
            };
            // Keep formatting subscribers quiet while typing in an unchanged
            // style; replacing this object invalidated the entire compositor.
            Object.assign(store.active, active);
            store.selectedImage = editor.isActive("image")
              ? (editor.getAttributes("image") as ImageNodeAttributes)
              : null;
            // Current values, as opposed to on/off states. The pickers show
            // what is applied here rather than merely whether anything is.
            const attrs = editor.getAttributes("textStyle");
            store.currentColor = attrs.color ?? null;
            store.currentFontFamily = attrs.fontFamily ?? null;
            store.currentFontSize = attrs.fontSize ?? null;
            store.currentHighlight =
              editor.getAttributes("highlight").color ?? null;
            const paragraphAttrs = editor.isActive("heading")
              ? editor.getAttributes("heading")
              : editor.getAttributes("paragraph");
            store.currentLineHeight = paragraphAttrs.lineHeight ?? null;
            store.currentSpaceBefore =
              paragraphAttrs.spaceBefore == null
                ? null
                : Number(paragraphAttrs.spaceBefore);
            store.currentSpaceAfter =
              paragraphAttrs.spaceAfter == null
                ? null
                : Number(paragraphAttrs.spaceAfter);
            store.currentKeepWithNext =
              paragraphAttrs.keepWithNext === true ||
              editor.isActive("heading");
            // History availability: driven by the Tiptap history
            // extension, which the StarterKit includes by default.
            // `can().undo()` / `can().redo()` are safe on every transaction.
            store.canUndo = editor.can().undo();
            store.canRedo = editor.can().redo();
          };
          // `transaction` already covers selection-only changes, so registering
          // `selectionUpdate` too just ran this, and its four `editor.can()`
          // dry-run transactions: a second time per keystroke.
          editor.on("transaction", refreshActive);

          // Walk the doc for endnote/footnote atoms so the bottom-of-manuscript
          // notes panel stays in sync, numbered per kind, in reading order,
          // matching the CSS-counter numbering of the inline markers.
          const refreshNotes = () => {
            const notes = collectInlineNotes(editor.state.doc);
            store.notes = notes;
            window.dispatchEvent(
              new CustomEvent("twyne:manuscript-notes", { detail: notes }),
            );
          };

          const refreshOutline = () => {
            store.outline = buildDocumentOutline(editor.state.doc);
          };

          // The outline rail, the notes panel and the diagram renderer each walk
          // or re-render the whole document. None of them has to keep up with
          // the keyboard: they only have to be right once the writer pauses.
          // Previously all three ran on every transaction, so moving the caret
          // through a long manuscript re-walked it twice and re-ran Mermaid.
          const STRUCTURE_DEBOUNCE_MS = 300;
          let structureTimer: ReturnType<typeof setTimeout> | null = null;
          const scheduleStructureRefresh = () => {
            if (structureTimer) clearTimeout(structureTimer);
            structureTimer = setTimeout(() => {
              structureTimer = null;
              refreshOutline();
              refreshNotes();
              renderMermaid();
            }, STRUCTURE_DEBOUNCE_MS);
          };
          editor.on("update", scheduleStructureRefresh);
          cleanup(() => {
            if (structureTimer) clearTimeout(structureTimer);
          });

          refreshNotes();
          refreshOutline();

          const refreshSlashMenu = () => {
            const slash = getSlashCommandState(editor.state);
            store.slashOpen = slash.open;
            store.slashQuery = slash.query;
            if (!slash.open) return;
            try {
              const coords = editor.view.coordsAtPos(slash.to);
              store.slashLeft = coords.left;
              store.slashTop = coords.bottom + 6;
            } catch {
              store.slashOpen = false;
            }
          };
          editor.on("transaction", refreshSlashMenu);
          refreshSlashMenu();

          // Seed the colophon (word count, folios) from the loaded draft.
          applyDocumentMeta(store.meta, editor.getText());

          // ── Mermaid rendering ──
          function renderMermaid() {
            void drawDiagrams(editor.view.dom);
          }
          let supportTimer: ReturnType<typeof setTimeout> | undefined;
          const supportFrame = requestAnimationFrame(() => {
            supportTimer = setTimeout(() => {
              if (disposed) return;
              performance.mark("twyne:supporting-ready");
              supportingReady.value = true;
              announceStartupSettled();
              renderMermaid();
              void import("../../utils/idb")
                .then(({ loadPersonasFromIdb }) => loadPersonasFromIdb())
                .then((personas) => {
                  if (disposed || !personas.length) return;
                  anchorCast = personas;
                  editor.view.dispatch(
                    editor.state.tr.setMeta("twyneAnchorIdentity", true),
                  );
                })
                .catch((error) =>
                  reportApplicationDiagnostic(
                    "twyne:editor:anchor-cast",
                    error,
                  ),
                );
            }, 0);
          });
          cleanup(() => {
            cancelAnimationFrame(supportFrame);
            clearTimeout(supportTimer);
          });

          // ── Multiplayer: presence + remote cursors + remote content sync ──
          if (sharedLixId && clientSig.value) {
            const mpClient = clientSig.value;
            const folioForSync = activeFolioId ?? "";

            startPresence(mpClient, sharedLixId);
            watchRemoteChanges(editor, folioForSync);

            // Report local cursor + selection to the presence layer.
            const reportCursor = () => {
              const { from, to } = editor.state.selection;
              updateCursor(
                mpClient,
                from,
                from !== to ? from : undefined,
                from !== to ? to : undefined,
              );
            };
            editor.on("selectionUpdate", reportCursor);

            // Poll presence → update remote cursor decorations.
            const pollPresence = async () => {
              try {
                const presence = (await mpClient.query(
                  api.collaboration.getPresence,
                  { lixId: sharedLixId },
                )) as RemoteCursor[];
                editor.commands.setRemoteCursors(presence);
              } catch {
                // best-effort
              }
            };
            void pollPresence();
            const presenceTimer = setInterval(pollPresence, 3000);

            // Cleanup
            const origDestroy = editor.destroy.bind(editor);
            editor.destroy = () => {
              clearInterval(presenceTimer);
              stopPresence();
              stopWatchingRemote();
              origDestroy();
            };
          }

          // Build a persona-note popover in the manuscript's outside margin.
          // Position is computed by the same pure geometry used for writer
          // comments, so both authors share one interaction grammar. Splitting attribute
          // read from geometry lets us re-use the same attribute
          // extractor when opening from the mark-anchor chip (where the
          // chip's own rect is the anchor, not the marked text's rect).
          const buildNotePopoverFromRect = (
            rect: DOMRect,
            attrs: {
              id: string;
              author: string;
              color: string;
              label: string;
              note: string;
              quote?: string;
              briefTitle?: string;
            },
            pinned: boolean,
          ): NotePopover => {
            const pageRect = el
              .closest<HTMLElement>(".page-canvas")
              ?.getBoundingClientRect();
            const geom = computeMarginCardGeometry({
              vw: window.innerWidth,
              vh: window.innerHeight,
              rect: {
                left: rect.left,
                top: rect.top,
                bottom: rect.bottom,
              },
              page: pageRect
                ? { left: pageRect.left, right: pageRect.right }
                : { left: rect.left, right: rect.right },
            });
            return {
              id: attrs.id,
              author: attrs.author,
              color: attrs.color,
              label: attrs.label,
              note: attrs.note,
              quote: attrs.quote,
              briefTitle: attrs.briefTitle,
              draft: threadDrafts[noteItemId(attrs.id)] ?? "",
              dismissed: false,
              pinned,
              x: geom.x,
              top: geom.top,
              bottom: geom.bottom,
              maxH: geom.maxH,
              placement: geom.placement,
              thread: [],
              replying: false,
              streamingReply: "",
              error: null,
            };
          };

          const readPersonaNoteAttrs = (noteSpan: HTMLElement) => ({
            id: noteSpan.getAttribute("data-persona-note-id") ?? "",
            author: noteSpan.getAttribute("data-persona-note-author") ?? "",
            color:
              noteSpan.getAttribute("data-persona-note-color") ??
              "var(--color-vermilion)",
            label: noteSpan.getAttribute("data-persona-note-label") ?? "",
            note: noteSpan.getAttribute("data-persona-note-note") ?? "",
            quote:
              noteSpan.getAttribute("data-persona-note-quote") ?? undefined,
            briefTitle:
              noteSpan.getAttribute("data-persona-note-brief") ?? undefined,
          });

          const buildNotePopover = (
            noteSpan: HTMLElement,
            pinned: boolean,
          ): NotePopover =>
            buildNotePopoverFromRect(
              noteSpan.getBoundingClientRect(),
              readPersonaNoteAttrs(noteSpan),
              pinned,
            );
          // When a new popover is born, ask the personas panel for any
          // existing reply thread for this note so the popover can
          // render the conversation inline. The panel mirrors it back
          // via `twyne:persona-reply-thread`.
          const requestThreadFor = (noteId: string) => {
            if (!noteId) return;
            window.dispatchEvent(
              new CustomEvent("twyne:request-persona-thread", {
                detail: { noteId },
              }),
            );
          };
          const buildAndPin = (noteSpan: HTMLElement, pinned: boolean) => {
            const pop = buildNotePopover(noteSpan, pinned);
            store.notePopover = pop;
            requestThreadFor(pop.id);
          };

          // Open a persona note's conversation. While the flow surface is
          // carrying the margin, the note already has a card there, so the
          // conversation unfolds in that card's slot rather than floating in
          // a second place.
          const openNoteThread = async (
            noteSpan: HTMLElement,
            anchorRect: DOMRect,
          ) => {
            const token = ++threadRequest.value;
            const attrs = readPersonaNoteAttrs(noteSpan);
            const itemId = noteItemId(attrs.id);
            const slot = await marginSurface()?.reveal(
              itemId,
              noteSpan.getBoundingClientRect().top,
            );
            if (token !== threadRequest.value || !noteSpan.isConnected) return;
            const pop = buildNotePopoverFromRect(anchorRect, attrs, true);
            // One conversation at a time, but never throw away a reply the
            // writer has started.
            store.userCommentPopover = null;
            store.suggestionPopover = null;
            store.selectionAction = null;
            store.notePopover = slot
              ? {
                  ...pop,
                  ...slotPlacement(slot),
                  placement: "below",
                  margin: itemId,
                }
              : pop;
            requestThreadFor(pop.id);
          };

          // Open the suggestion card from any source (click on the
          // marked text, click on its mark-anchor chip). The chip's own
          // rect is usually a better anchor than the marked text's (it
          // sits at the end of the run and is unambiguous), so we accept
          // an explicit `anchorEl` when one is available.
          const openSuggestionPopover = (
            suggestionSpan: HTMLElement,
            anchorEl?: HTMLElement,
          ) => {
            const token = ++threadRequest.value;
            const target = anchorEl ?? suggestionSpan;
            const rect = target.getBoundingClientRect();
            const pageRect = el
              .closest<HTMLElement>(".page-canvas")
              ?.getBoundingClientRect();
            // A proposed rewrite is read beside its passage, like any note,
            // never over a dimmed page.
            const geom = computeMarginCardGeometry({
              vw: window.innerWidth,
              vh: window.innerHeight,
              rect: { left: rect.left, top: rect.top, bottom: rect.bottom },
              page: pageRect
                ? { left: pageRect.left, right: pageRect.right }
                : { left: rect.left, right: rect.right },
            });
            const id = suggestionSpan.getAttribute("data-suggestion-id") ?? "";
            store.notePopover = null;
            store.userCommentPopover = null;
            store.selectionAction = null;
            store.suggestionPopover = {
              id,
              versionId:
                suggestionSpan.getAttribute("data-suggestion-versionId") ?? "",
              author:
                suggestionSpan.getAttribute("data-suggestion-author") ?? "",
              color:
                suggestionSpan.getAttribute("data-suggestion-color") ??
                "var(--color-vermilion)",
              original: suggestionSpan.textContent ?? "",
              replacement:
                suggestionSpan.getAttribute("data-suggestion-replacement") ??
                "",
              rationale:
                suggestionSpan.getAttribute("data-suggestion-rationale") ?? "",
              x: geom.x,
              top: geom.top,
              bottom: geom.bottom,
              maxH: geom.maxH,
              busy: false,
            };
            const itemId = suggestionItemId(id);
            void marginSurface()
              ?.reveal(itemId, suggestionSpan.getBoundingClientRect().top)
              .then((slot) => {
                if (
                  !slot ||
                  token !== threadRequest.value ||
                  store.suggestionPopover?.id !== id
                )
                  return;
                store.suggestionPopover = {
                  ...store.suggestionPopover,
                  ...slotPlacement(slot),
                  margin: itemId,
                };
              });
          };

          // ── Hover: preview a persona note below its sentence ──
          // Non-blocking rules:
          //   1. A short hover-intent delay avoids accidental previews;
          //      a grace period keeps them reachable across the margin.
          //   2. Typing disarm; once the writer types (or deletes /
          //      hits Enter), the next hover is suppressed. We re-arm
          //      only on real mouse motion (>3px), filtering the
          //      synthetic mousemove that scroll-under-cursor fires.
          //   3. Pinned / replying / has-thread cards never close from
          //      mouseout alone.
          // `openUserCommentPopover` is declared further down the component,
          // after this task, so the optimizer cannot hand it to this closure.
          // Ask for it by event; the task beside its declaration answers.
          const openWriterComment = (commentId: string, markEl: HTMLElement) =>
            window.dispatchEvent(
              new CustomEvent<OpenWriterCommentDetail>(
                OPEN_WRITER_COMMENT_EVENT,
                {
                  detail: { commentId, markEl },
                },
              ),
            );
          let hoverTimer: ReturnType<typeof setTimeout> | null = null;
          let hoverArmed = true;
          let hoveredWriterCommentId: string | null = null;
          let lastMouse = { x: 0, y: 0 };
          const clearHoverTimer = () => {
            if (hoverTimer) {
              clearTimeout(hoverTimer);
              hoverTimer = null;
            }
          };
          const noteHover = bindPersonaNoteHover(el, {
            canOpen: () =>
              !store.zenMode &&
              !marginSurface() &&
              !store.notePopover?.pinned &&
              hoverArmed &&
              editor.state.selection.empty,
            openId: () => store.notePopover?.id,
            open: (mark) => buildAndPin(mark, false),
            canClose: () => {
              const note = store.notePopover;
              return (
                !!note &&
                !note.pinned &&
                !note.replying &&
                note.thread.length === 0 &&
                !note.draft.trim()
              );
            },
            close: () => {
              store.notePopover = null;
            },
          });
          el.addEventListener("mouseover", (e) => {
            if (store.zenMode) {
              clearHoverTimer();
              return;
            }
            const target = e.target as HTMLElement;
            const writerCommentSpan = target.closest(
              '.twyne-comment-mark:not([data-comment-resolved="true"])',
            ) as HTMLElement | null;
            if (!writerCommentSpan) return;
            // With the margin carrying notes, pointing at a passage peeks its
            // card there (the flow surface draws the connection); the floating
            // preview would be a second copy of the same note.
            if (marginSurface()) {
              clearHoverTimer();
              return;
            }
            if (writerCommentSpan) {
              if (store.userCommentPopover?.visible) return;
              if (!hoverArmed) return;
              const commentId =
                writerCommentSpan.getAttribute("data-comment-id") ?? "";
              if (!commentId) return;
              clearHoverTimer();
              hoverTimer = setTimeout(() => {
                if (store.zenMode) return;
                hoveredWriterCommentId = commentId;
                openWriterComment(commentId, writerCommentSpan);
              }, 350);
              return;
            }
          });
          el.addEventListener("mouseout", (e) => {
            const related = (e as MouseEvent)
              .relatedTarget as HTMLElement | null;
            // Stay open while moving onto the card, the marked span, or
            // its corresponding anchor chip (text → chip → card).
            if (related?.closest(".manuscript-comment-card")) return;
            if (related?.closest(".twyne-persona-note")) return;
            if (related?.closest(".twyne-comment-mark")) return;
            if (related?.closest(".twyne-mark-anchor")) return;
            // Even when we don't close, cancel any pending hover-open
            // timer so a fast pass-through doesn't surprise the writer.
            clearHoverTimer();
            if (hoveredWriterCommentId) {
              if (
                store.userCommentPopover?.id === hoveredWriterCommentId &&
                !store.userCommentPopover.draft.trim()
              ) {
                store.userCommentPopover = null;
              }
              hoveredWriterCommentId = null;
              return;
            }
          });

          // ── Click handler: anchor-chip routes by data-anchor-kind; mark
          // clicks fall through to ProseMirror (caret placement, no popover). ──
          el.addEventListener("click", (e) => {
            dismissEditorialFurniture();
            noteHover.cancel();
            const target = e.target as HTMLElement;

            // Anchor chip first, must preventDefault so clicking the
            // chip doesn't also place the caret.
            const chip = target.closest(
              ".twyne-mark-anchor",
            ) as HTMLElement | null;
            if (chip) {
              e.preventDefault();
              const kind = chip.getAttribute("data-anchor-kind");
              const id = chip.getAttribute("data-anchor-id") ?? "";
              if (!id) return;
              const chipRect = chip.getBoundingClientRect();
              if (kind === "comment") {
                hoveredWriterCommentId = null;
                const span = el.querySelector(
                  `.twyne-comment-mark[data-comment-id="${CSS.escape(id)}"]`,
                ) as HTMLElement | null;
                if (span) openWriterComment(id, span);
              } else if (kind === "suggestion") {
                const span = el.querySelector(
                  `.twyne-suggestion[data-suggestion-id="${CSS.escape(id)}"]`,
                ) as HTMLElement | null;
                if (span) openSuggestionPopover(span, chip);
              } else if (kind === "note") {
                const span = el.querySelector(
                  `.twyne-persona-note[data-persona-note-id="${CSS.escape(id)}"]`,
                ) as HTMLElement | null;
                if (span) void openNoteThread(span, chipRect);
              }
              return;
            }

            // Plain click on a marked span, defer to ProseMirror for
            // caret placement. Only act to close stray cards (click-away).
            if (!target.closest(".persona-note-card")) {
              const inNote = !!target.closest(".twyne-persona-note");
              if (!inNote) store.notePopover = null;
            }
            if (
              !target.closest(".twyne-suggestion") &&
              !target.closest(".suggestion-card")
            ) {
              store.suggestionPopover = null;
            }
            if (
              !target.closest(".twyne-comment-mark") &&
              !target.closest(".user-comment-card")
            ) {
              store.userCommentPopover = null;
            }
          });

          // ── Double-click on a comment mark: dismiss the popover and drop
          // the caret into the marked passage. Now a safety net since the
          // single-click path no longer opens the popover for marked text. ──
          el.addEventListener("dblclick", (e) => {
            const target = e.target as HTMLElement;
            const commentMark = target.closest(
              ".twyne-comment-mark",
            ) as HTMLElement | null;
            if (!commentMark) return;
            store.userCommentPopover = null;
            const pos = editor.view.posAtDOM(commentMark, 0);
            if (typeof pos === "number" && pos >= 0) {
              editor.commands.focus(pos);
            } else {
              editor.commands.focus();
            }
          });

          // ── Typing suppression: disarm hover, close no-thread previews ──
          // We listen on the editor element rather than
          // `editor.on("transaction")` so that remote multiplayer
          // transactions don't disarm hover based on *someone else's*
          // keystrokes.
          el.addEventListener("keydown", (e) => {
            if (e.ctrlKey || e.metaKey || e.altKey) return;
            const k = e.key;
            const isPrintable = k.length === 1;
            if (
              !isPrintable &&
              k !== "Backspace" &&
              k !== "Delete" &&
              k !== "Enter"
            ) {
              return;
            }
            hoverArmed = false;
            clearHoverTimer();
            noteHover.cancel();
            // Ambient life (the desk lamp, idle wobble) rests for the burst.
            markTyping();
            // An unpinned preview (no thread, not replying) closes, but a
            // pinned card or one that's mid-thread stays open so the
            // conversation can continue.
            const p = store.notePopover;
            if (p && !p.pinned && !p.replying && p.thread.length === 0) {
              store.notePopover = null;
            }
          });
          // Re-arm hover only on real mouse motion (not synthetic scroll
          // mousemove events). Listener on `document` so moving out of the
          // editor area still re-arms.
          const rearmOnMove = (e: MouseEvent) => {
            const dx = e.clientX - lastMouse.x;
            const dy = e.clientY - lastMouse.y;
            lastMouse = { x: e.clientX, y: e.clientY };
            if (Math.hypot(dx, dy) > 3) {
              hoverArmed = true;
            }
          };
          document.addEventListener("mousemove", rearmOnMove);

          // ── Global Escape: close any of the three popovers ──
          // Listens on `window` so it works even when focus is in the
          // reply textarea.
          const onGlobalKeydown = (e: KeyboardEvent) => {
            const target = e.target as HTMLElement | null;
            const editingField =
              !!target &&
              (target.matches("input, textarea, select") ||
                (target.isContentEditable && !target.closest(".ProseMirror")));
            const key = e.key.toLowerCase();
            // Tab indents only in the manuscript. On a button, link or panel
            // it is how keyboard writers move between controls.
            const tabOutsideText =
              key === "tab" && !target?.closest(".ProseMirror");

            if (
              !editingField &&
              !tabOutsideText &&
              !e.defaultPrevented &&
              !store.typstSourcePending &&
              (!store.typstView || store.typstView === "write")
            ) {
              const matched = EDITOR_KEYBINDINGS.find((binding) =>
                chordMatches(
                  {
                    key,
                    metaKey: e.metaKey,
                    ctrlKey: e.ctrlKey,
                    altKey: e.altKey,
                    shiftKey: e.shiftKey,
                  },
                  binding.shortcut,
                ),
              );
              if (matched) {
                e.preventDefault();
                // Straight to the desk: the next letter typed must not land
                // on the words being filed.
                if (matched.commandId === "review.story-file") {
                  window.dispatchEvent(new CustomEvent("twyne:story-file"));
                  return;
                }
                if (matched.commandId === "view.typeset-here") {
                  typesetHere();
                  return;
                }
                window.dispatchEvent(
                  new CustomEvent("twyne:editor-shortcut", {
                    detail: matched.commandId,
                  }),
                );
                return;
              }
            }
            if (e.key !== "Escape") return;
            clearHoverTimer();
            noteHover.cancel();
            threadRequest.value++;
            store.selectionAction = null;
            if (store.notePopover) store.notePopover = null;
            if (store.userCommentPopover) store.userCommentPopover = null;
            if (store.suggestionPopover) store.suggestionPopover = null;
            if (store.openPicker) store.openPicker = null;
            store.showFindReplace = false;
            store.showOutline = false;
          };
          window.addEventListener("keydown", onGlobalKeydown);

          const openCopyDesk = () =>
            void onEditorialContext$?.("tools").then(() => {
              window.dispatchEvent(new CustomEvent("twyne:open-copy-desk"));
            });
          window.addEventListener("twyne:request-copy-desk", openCopyDesk);
          cleanup(() =>
            window.removeEventListener("twyne:request-copy-desk", openCopyDesk),
          );
          store.editor = editor;
          cleanup(registerVoiceEditor(editor));
          if (editorSignal) editorSignal.value = noSerialize(editor);

          // Return from the full Apparatus to this folio's numbered marker.
          const params = new URLSearchParams(window.location.search);
          const noteTarget = params.get("note");
          if (noteTarget && params.get("folio") === activeFolioId) {
            const note = store.notes.find(
              (item) => noteKey(item) === noteTarget,
            );
            if (note) requestAnimationFrame(() => openInlineNote(editor, note));
          }
          const tableToolbarController = createTableToolbarController(
            editor,
            (snapshot, cellFormat) => {
              store.tableToolbar = snapshot;
              store.cellFormat = cellFormat;
            },
          );

          // ── Vertical (row-height) resize on the header row ──
          // Tiptap's Table extension only ships a column-resize handle
          // (the 3px vertical strip on the right edge of each cell).
          // Header rows are tall by default and the writer often wants
          // them shorter: so we attach a thin horizontal grip along
          // the bottom of each <th> in the first row and translate
          // vertical mouse drags into row.style.height.
          const REFRESH = () => refreshRowResizeHandles(el);
          editor.on("update", REFRESH);
          REFRESH();

          el.addEventListener("mousedown", (e) => {
            const handle = (e.target as HTMLElement).closest(
              ".row-resize-handle",
            ) as HTMLElement | null;
            if (!handle) return;
            e.preventDefault();
            e.stopPropagation();
            const th = handle.closest("th") as HTMLElement | null;
            const tr = th?.closest("tr") as HTMLTableRowElement | null;
            if (!tr) return;
            const startY = e.clientY;
            const startH = tr.getBoundingClientRect().height;
            const minH = 24;
            const onMove = (ev: MouseEvent) => {
              const next = Math.max(minH, startH + (ev.clientY - startY));
              tr.style.height = `${next}px`;
              for (const cell of Array.from(tr.children)) {
                (cell as HTMLElement).style.height = `${next}px`;
              }
            };
            const onUp = () => {
              document.removeEventListener("mousemove", onMove);
              document.removeEventListener("mouseup", onUp);
              el.classList.remove("row-resize-cursor");
            };
            document.addEventListener("mousemove", onMove);
            document.addEventListener("mouseup", onUp);
            el.classList.add("row-resize-cursor");
          });

          // ── Listen for folio switches ──
          const onLoadFolio = (e: Event) => {
            invalidateVoiceWorkspace();
            cancelDerive();
            const content = (e as CustomEvent).detail as string;
            editor.commands.setContent(content, { emitUpdate: false });
            applyDocumentMeta(store.meta, editor.getText());
            refreshNotes();
          };
          window.addEventListener("twyne:load-folio", onLoadFolio);

          // ── Hand the live draft text to whoever asks (personas panel) ──
          const onRequestDraft = () => {
            window.dispatchEvent(
              new CustomEvent("twyne:draft-text", { detail: editor.getText() }),
            );
          };
          window.addEventListener("twyne:request-draft", onRequestDraft);

          // ── Hand the live draft HTML to whoever asks (export menu) ──
          const onRequestDraftHtml = () => {
            window.dispatchEvent(
              new CustomEvent("twyne:draft-html", { detail: editor.getHTML() }),
            );
          };
          window.addEventListener(
            "twyne:request-draft-html",
            onRequestDraftHtml,
          );

          // ── Place a citation beside the passage it actually supports ──
          const onInsertCitation = (event: Event) => {
            const detail = (event as CustomEvent<CitationInsertionDetail>)
              .detail;
            if (
              !detail?.sourceId ||
              !detail.text ||
              readOnly ||
              !editor.isEditable
            )
              return;

            let target = detail.anchor
              ? findTextRange(editor.state.doc, detail.anchor)
              : null;
            if (!target && !detail.anchor && detail.sourceUrl) {
              target = findTextRange(editor.state.doc, detail.sourceUrl);
            }
            if (
              !target &&
              detail.allowSelectionFallback &&
              !editor.state.selection.empty &&
              editor.state.selection.$to.parent.inlineContent
            ) {
              target = {
                from: editor.state.selection.from,
                to: editor.state.selection.to,
              };
            }

            if (!target) {
              window.dispatchEvent(
                new CustomEvent<CitationInsertionResult>(
                  "twyne:citation-inserted",
                  {
                    detail: {
                      sourceId: detail.sourceId,
                      inserted: false,
                      reason: detail.anchor
                        ? "anchor-not-found"
                        : "select-passage",
                    },
                  },
                ),
              );
              return;
            }

            const inserted = editor
              .chain()
              .focus()
              .setTextSelection(target.to)
              .setFootnote({ text: detail.text, sourceId: detail.sourceId })
              .run();
            window.dispatchEvent(
              new CustomEvent<CitationInsertionResult>(
                "twyne:citation-inserted",
                {
                  detail: { sourceId: detail.sourceId, inserted },
                },
              ),
            );
          };
          window.addEventListener("twyne:insert-citation", onInsertCitation);

          // ── Persona notes: pin feedback to the passages it concerns ──
          const onPersonaNotes = (e: Event) => {
            const notes = (e as CustomEvent).detail as PersonaNotePayload[];
            for (const n of notes) {
              const range = findTextRange(editor.state.doc, n.quote);
              if (!range) continue;
              editor
                .chain()
                .setTextSelection(range)
                .setPersonaNote({
                  id: n.id,
                  author: n.author,
                  color: n.color,
                  label: n.label,
                  note: n.note,
                  quote: n.quote,
                  briefTitle: n.briefTitle,
                })
                .setTextSelection(range.to)
                .run();
            }
          };
          window.addEventListener("twyne:persona-notes", onPersonaNotes);

          const onClearPersonaNotes = () => {
            removeAllPersonaNotes(editor);
            store.notePopover = null;
          };
          window.addEventListener(
            "twyne:clear-persona-notes",
            onClearPersonaNotes,
          );

          const onScrollToNote = (e: Event) => {
            const id = (e as CustomEvent).detail as string;
            flashMarkedElement(
              el,
              `[data-persona-note-id="${CSS.escape(id)}"]`,
            );
          };
          window.addEventListener(
            "twyne:scroll-to-persona-note",
            onScrollToNote,
          );

          // ── A quotation inside a note, sent to the passage it quotes ──
          // Resolved again against the live document, so an edit since the
          // note rendered can never send the writer to the wrong sentence.
          const onRevealQuote = async (e: Event) => {
            const detail = (e as CustomEvent<RevealQuoteDetail>).detail;
            if (!detail?.quote) return;
            // Quote matching (and its Markdown renderer) loads on first use.
            const { resolveQuotationForReveal } = await import(
              "../../utils/quote-grounding"
            );
            if (editor.isDestroyed) return;
            const range = findQuotationRange(
              editor.state.doc,
              detail.quote,
              detail.context,
              resolveQuotationForReveal,
              detail,
            );
            if (!range) return;
            editor.chain().focus().setTextSelection(range).run();
            const { node } = editor.view.domAtPos(range.from);
            const element =
              node instanceof Element ? node : (node.parentElement ?? null);
            element?.scrollIntoView({
              block: "center",
              behavior: window.matchMedia("(prefers-reduced-motion: reduce)")
                .matches
                ? "auto"
                : "smooth",
            });
          };
          window.addEventListener(REVEAL_QUOTE_EVENT, onRevealQuote);

          // ── Inline reply thread, mirrored from the personas panel ──
          // The popover is a live conversation: the panel sends the writer's
          // optimistic reply, the persona's response, an in-flight flag, and
          // any error string. We patch the popover in place, but only when
          // the open popover is for the same note, so the writer sees the
          // thread right where they wrote it.
          const onReplyThread = (e: Event) => {
            const detail = (e as CustomEvent).detail as {
              noteId?: string;
              replies?: PersonaReply[];
              evidence?: NoteEvidence;
              replyFailure?: { replyId: string; message: string } | null;
              replying?: boolean;
              filedWriterText?: string;
            };
            if (!detail?.noteId) return;
            const draftKey = noteItemId(detail.noteId);
            const clearDraft =
              detail.filedWriterText !== undefined &&
              threadDrafts[draftKey]?.trim() === detail.filedWriterText.trim();
            if (clearDraft) threadDrafts[draftKey] = "";
            if (detail.noteId !== store.notePopover?.id) return;
            store.notePopover = {
              ...store.notePopover,
              thread: detail.replies ?? [],
              ...(clearDraft ? { draft: "" } : {}),
              ...(detail.replyFailure !== undefined
                ? {
                    error: detail.replyFailure?.message ?? null,
                    retryReplyId: detail.replyFailure?.replyId,
                  }
                : {}),
              ...(detail.replying !== undefined
                ? { replying: detail.replying }
                : {}),
              ...(detail.evidence ? { evidence: detail.evidence } : {}),
            };
          };
          const onReplying = (e: Event) => {
            const detail = (e as CustomEvent).detail as {
              noteId?: string;
              replying?: boolean;
            };
            if (!detail?.noteId || !store.notePopover) return;
            if (detail.noteId !== store.notePopover.id) return;
            store.notePopover = {
              ...store.notePopover,
              replying: !!detail.replying,
            };
          };
          // The reply as the editor writes it. Arrives as the full visible text
          // each time, so a discarded-and-regenerated answer simply resets.
          const onReplyStream = (e: Event) => {
            const detail = (e as CustomEvent).detail as {
              noteId?: string;
              text?: string;
            };
            if (!detail?.noteId || !store.notePopover) return;
            if (detail.noteId !== store.notePopover.id) return;
            store.notePopover = {
              ...store.notePopover,
              streamingReply: detail.text ?? "",
            };
          };
          const onReplyError = (e: Event) => {
            const detail = (e as CustomEvent).detail as {
              noteId?: string;
              message?: string;
              replyId?: string;
            };
            if (!detail?.noteId || !store.notePopover) return;
            if (detail.noteId !== store.notePopover.id) return;
            store.notePopover = {
              ...store.notePopover,
              error: detail.message ?? null,
              retryReplyId: detail.replyId,
            };
          };
          // A card in the margin asked for its conversation.
          const onOpenMarginThread = (e: Event) => {
            const detail = (e as CustomEvent<OpenMarginThreadDetail>).detail;
            if (!detail?.id) return;
            hoveredWriterCommentId = null;
            if (detail.kind === "comment") {
              const span = el.querySelector<HTMLElement>(
                `.twyne-comment-mark[data-comment-id="${CSS.escape(detail.id)}"]`,
              );
              if (!span) return;
              openWriterComment(detail.id, span);
            } else {
              const span = el.querySelector<HTMLElement>(
                `.twyne-persona-note[data-persona-note-id="${CSS.escape(detail.id)}"]`,
              );
              if (span) void openNoteThread(span, span.getBoundingClientRect());
            }
          };
          // The slot follows its passage as the page scrolls or reflows.
          const onMarginSlot = (e: Event) => {
            const { itemId, slot } = (e as CustomEvent<MarginSlotDetail>)
              .detail;
            const place = slotPlacement(slot);
            if (store.notePopover?.margin === itemId)
              store.notePopover = { ...store.notePopover, ...place };
            if (store.userCommentPopover?.margin === itemId)
              store.userCommentPopover = {
                ...store.userCommentPopover,
                ...place,
              };
            if (store.suggestionPopover?.margin === itemId)
              store.suggestionPopover = {
                ...store.suggestionPopover,
                ...place,
              };
          };
          window.addEventListener(OPEN_MARGIN_THREAD_EVENT, onOpenMarginThread);
          window.addEventListener(MARGIN_SLOT_EVENT, onMarginSlot);
          window.addEventListener("twyne:persona-reply-thread", onReplyThread);
          window.addEventListener("twyne:persona-replying", onReplying);
          window.addEventListener("twyne:persona-reply-stream", onReplyStream);
          window.addEventListener("twyne:persona-reply-error", onReplyError);

          // Phase 4: the sync dot and the "Saved Xs ago" line read
          // the browser's online/offline events. Wire them once at
          // mount; the function is idempotent.
          bindNetworkStatusEvents();

          // ── Suggestions: pin an editor's proposed rewrite to its passage ──
          const applySuggestionMark = (s: SuggestionPayload) => {
            const range = findTextRange(editor.state.doc, s.quote);
            if (!range) return;
            editor
              .chain()
              .setTextSelection(range)
              .setSuggestion({
                id: s.id,
                versionId: s.versionId,
                author: s.author,
                color: s.color,
                replacement: s.replacement,
                rationale: s.rationale,
              })
              .setTextSelection(range.to)
              .run();
          };
          const onSuggestions = (e: Event) => {
            for (const s of (e as CustomEvent).detail as SuggestionPayload[]) {
              applySuggestionMark(s);
            }
          };
          window.addEventListener("twyne:suggestions", onSuggestions);

          // ── Propose-edit: the panel produced a rewrite; we own the doc, so we
          // locate the block, open a Lix branch for the edit, persist the
          // proposal, and render the inline tracked change. ──
          const onProposeEdit = (e: Event) => {
            const d = (e as CustomEvent).detail as {
              id: string;
              personaId: string;
              personaName: string;
              color: string;
              original: string;
              replacement: string;
              rationale: string;
              kind: Suggestion["kind"];
            };
            void (async () => {
              const folioId = store.activeFolioId;
              const html = editor.getHTML();
              await syncDraftToLix(folioId, html);
              const norm = (s: string) => s.replace(/\s+/g, " ").trim();
              const stripHtml = (h: string) => {
                const tmp = document.createElement("div");
                tmp.innerHTML = h;
                return tmp.textContent ?? "";
              };
              const blocks = splitBlocks(html);
              const target =
                blocks.find((b) =>
                  norm(stripHtml(b.html)).includes(norm(d.original)),
                ) ?? blocks[0];
              const blockId = target?.id ?? "b0";
              const newBlockHtml = target
                ? target.html.replace(d.original, d.replacement)
                : `<p>${d.replacement}</p>`;

              let versionId = "";
              try {
                versionId = await proposeBlockEdit({
                  folioId,
                  personaName: d.personaName,
                  blockId,
                  html: newBlockHtml,
                });
              } catch (err) {
                console.warn("[twyne:suggestion] proposeBlockEdit failed", err);
              }

              const suggestion: Suggestion = {
                id: d.id,
                folioId,
                versionId,
                personaId: d.personaId,
                personaName: d.personaName,
                color: d.color,
                blockId,
                original: d.original,
                replacement: d.replacement,
                rationale: d.rationale,
                kind: d.kind,
                status: "open",
                createdAt: Date.now(),
              };
              await saveSuggestionLocally(suggestion, folioId);
              const client = clientSig.value;
              if (client) {
                try {
                  await client.mutation(api.sync.putSuggestion, {
                    folioId,
                    suggestionId: suggestion.id,
                    versionId: suggestion.versionId,
                    personaId: suggestion.personaId,
                    personaName: suggestion.personaName,
                    color: suggestion.color,
                    blockId: suggestion.blockId,
                    original: suggestion.original,
                    replacement: suggestion.replacement,
                    rationale: suggestion.rationale,
                    kind: suggestion.kind,
                    status: "open",
                  });
                } catch {
                  /* sync will retry */
                }
              }
              applySuggestionMark({
                id: suggestion.id,
                versionId: suggestion.versionId,
                author: suggestion.personaName,
                color: suggestion.color,
                original: suggestion.original,
                replacement: suggestion.replacement,
                rationale: suggestion.rationale,
                quote: suggestion.original,
              });
            })();
          };
          window.addEventListener("twyne:propose-edit", onProposeEdit);

          const onClearSuggestions = () => {
            removeAllSuggestions(editor);
            store.suggestionPopover = null;
          };
          window.addEventListener(
            "twyne:clear-suggestions",
            onClearSuggestions,
          );

          const onScrollToSuggestion = (e: Event) => {
            const id = (e as CustomEvent).detail as string;
            flashMarkedElement(el, `[data-suggestion-id="${CSS.escape(id)}"]`);
          };
          window.addEventListener(
            "twyne:scroll-to-suggestion",
            onScrollToSuggestion,
          );

          // ── The juice: a vermilion approval stamp on accept ──
          let stampTimer: ReturnType<typeof setTimeout> | null = null;
          const onStamp = () => {
            store.stampVisible = false;
            // next tick so the animation restarts even on rapid accepts
            requestAnimationFrame(() => {
              store.stampVisible = true;
            });
            if (stampTimer) clearTimeout(stampTimer);
            stampTimer = setTimeout(() => {
              store.stampVisible = false;
            }, 1400);
          };
          window.addEventListener("twyne:stamp", onStamp);

          cleanup(() => {
            store.imageUploadAdapter = null;
            if (stampTimer) clearTimeout(stampTimer);
            window.removeEventListener("twyne:stamp", onStamp);
            window.removeEventListener("twyne:load-folio", onLoadFolio);
            window.removeEventListener("twyne:request-draft", onRequestDraft);
            window.removeEventListener(
              "twyne:request-draft-html",
              onRequestDraftHtml,
            );
            window.removeEventListener(
              "twyne:insert-citation",
              onInsertCitation,
            );
            window.removeEventListener("twyne:persona-notes", onPersonaNotes);
            window.removeEventListener(
              "twyne:clear-persona-notes",
              onClearPersonaNotes,
            );
            window.removeEventListener(
              "twyne:scroll-to-persona-note",
              onScrollToNote,
            );
            window.removeEventListener(REVEAL_QUOTE_EVENT, onRevealQuote);
            window.removeEventListener(
              "twyne:persona-reply-thread",
              onReplyThread,
            );
            window.removeEventListener("twyne:persona-replying", onReplying);
            window.removeEventListener(
              "twyne:persona-reply-stream",
              onReplyStream,
            );
            window.removeEventListener(
              "twyne:persona-reply-error",
              onReplyError,
            );
            window.removeEventListener(
              OPEN_MARGIN_THREAD_EVENT,
              onOpenMarginThread,
            );
            window.removeEventListener(MARGIN_SLOT_EVENT, onMarginSlot);
            window.removeEventListener("twyne:suggestions", onSuggestions);
            window.removeEventListener("twyne:propose-edit", onProposeEdit);
            window.removeEventListener(
              "twyne:clear-suggestions",
              onClearSuggestions,
            );
            window.removeEventListener(
              "twyne:scroll-to-suggestion",
              onScrollToSuggestion,
            );
            clearHoverTimer();
            noteHover.destroy();
            document.removeEventListener("mousemove", rearmOnMove);
            window.removeEventListener("keydown", onGlobalKeydown);
            editor.off("transaction", refreshSlashMenu);
            tableToolbarController.destroy();
            if (editorSignal?.value === editor) editorSignal.value = undefined;
            editor.destroy();
            store.editor = null;
          });
        };
        performance.mark("twyne:editor-task-start");
        // Tiptap is already in this task's bundle (every extension imports
        // it), so build the editor now rather than a module-load task later.
        try {
          initialize({ Editor: TiptapEditor });
        } catch (error) {
          if (!disposed) {
            discardDraftSheet();
            startupFailed.value = true;
            reportApplicationError("twyne:editor:initialize", error, {
              source: "application",
              metadata: { operation: "initialize-editor" },
            });
          }
        }
      },
      { strategy: "document-ready" },
    );

    const dismissNote = $((id: string) => {
      if (store.editor) removePersonaNote(store.editor, id);
      store.notePopover = null;
    });

    /** Jump from a bottom-of-manuscript notes-panel entry to its marker in the text. */
    const jumpToNote = $((pos: number) => {
      const editor = store.editor;
      if (!editor) return;
      const dom = editor.view.nodeDOM(pos) as HTMLElement | null;
      const reduceMotion = window.matchMedia(
        "(prefers-reduced-motion: reduce)",
      ).matches;
      dom?.scrollIntoView({
        behavior: reduceMotion ? "auto" : "smooth",
        block: "center",
      });
      dom?.classList.add("is-flashing");
      setTimeout(() => dom?.classList.remove("is-flashing"), 1600);
      editor.chain().focus().setTextSelection(pos).run();
    });

    /**
     * Accept an editor's proposed rewrite: swap the original passage for the
     * replacement in the manuscript, merge the proposal's Lix branch into the
     * writer's version (the version-control record), flip its status, and
     * stamp the page. The visible text and the merged branch agree because
     * the replacement is exactly what was written on the branch.
     */
    const acceptSuggestion = $(async () => {
      const pop = store.suggestionPopover;
      const editor = store.editor;
      if (!pop || !editor) return;
      store.suggestionPopover = { ...pop, busy: true };

      await createRevisionSnapshot({
        folioId: store.activeFolioId,
        html: editor.getHTML(),
        label: `Before accepting ${pop.author}'s suggestion`,
        source: "feedback",
        force: true,
      });

      const range = findSuggestionRange(editor, pop.id);
      if (range) {
        editor
          .chain()
          .setTextSelection(range)
          .insertContent(pop.replacement)
          .run();
      }
      removeSuggestionMark(editor, pop.id);

      try {
        if (pop.versionId) await mergeAgentChanges(pop.versionId);
      } catch (err) {
        console.warn("[twyne:suggestion] merge failed", err);
      }
      await updateSuggestionStatusLocally(
        pop.id,
        "accepted",
        store.activeFolioId,
      );
      const client = clientSig.value;
      if (client) {
        try {
          await client.mutation(api.sync.updateSuggestionStatus, {
            folioId: store.activeFolioId,
            suggestionId: pop.id,
            status: "accepted",
          });
        } catch {
          /* sync will retry */
        }
      }
      store.suggestionPopover = null;
      // The juice: a vermilion approval stamp thunks onto the page.
      window.dispatchEvent(
        new CustomEvent("twyne:stamp", { detail: { color: pop.color } }),
      );
    });

    /** Strike a proposal: remove the mark, leave the manuscript untouched. */
    const strikeSuggestion = $(async () => {
      const pop = store.suggestionPopover;
      if (!pop) return;
      if (store.editor) removeSuggestionMark(store.editor, pop.id);
      await updateSuggestionStatusLocally(
        pop.id,
        "rejected",
        store.activeFolioId,
      );
      const client = clientSig.value;
      if (client) {
        try {
          await client.mutation(api.sync.updateSuggestionStatus, {
            folioId: store.activeFolioId,
            suggestionId: pop.id,
            status: "rejected",
          });
        } catch {
          /* sync will retry */
        }
      }
      store.suggestionPopover = null;
    });

    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(({ cleanup }) => {
      const onOpen = (event: Event) => {
        const { commentId, markEl } = (
          event as CustomEvent<OpenWriterCommentDetail>
        ).detail;
        if (!markEl.isConnected) return;
        // One conversation at a time, as for notes.
        void openUserCommentPopover(commentId, markEl);
      };
      window.addEventListener(OPEN_WRITER_COMMENT_EVENT, onOpen);
      cleanup(() =>
        window.removeEventListener(OPEN_WRITER_COMMENT_EVENT, onOpen),
      );
    });

    const closeUserCommentPopover = $(() => {
      threadRequest.value++;
      const popover = store.userCommentPopover;
      store.userCommentPopover =
        popover?.mode === "compose" ? { ...popover, visible: false } : null;
    });

    const submitUserCommentReply = $(async (commentId: string) => {
      const popover = store.userCommentPopover;
      if (!popover || popover.id !== commentId) return;
      const text = popover.draft.trim();
      if (!text) return;
      const reply: UserCommentReply = {
        id: `ucr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        author: "You",
        authorKind: "user",
        text,
        createdAt: Date.now(),
      };
      // Local persistence
      const all = await appendUserCommentReply(commentId, reply);
      const updated = all.find((x) => x.id === commentId);
      if (updated) {
        const savedDraft = threadDrafts[commentItemId(commentId)]?.trim();
        if (savedDraft === text) threadDrafts[commentItemId(commentId)] = "";
        if (store.userCommentPopover?.id === commentId)
          store.userCommentPopover = {
            ...store.userCommentPopover,
            replies: updated.replies,
            draft: threadDrafts[commentItemId(commentId)] ?? "",
          };
      }
      // Local replies sync only when there is an authenticated identity.
      const client = clientSig.value;
      if (client && hasAuthenticatedConvexIdentity(auth.value)) {
        try {
          await client.mutation(api.userComments.addReply, {
            replyId: reply.id,
            commentId,
            author: reply.author,
            text: reply.text,
          });
        } catch (err) {
          reportCommentSyncError("add-comment-reply", err);
        }
      }
      // Tell the Marginalia panel (and any other listener) the thread grew.
      // Without this, the right-rail view stays stale until the panel
      // remounts, which makes it look like the reply vanished.
      window.dispatchEvent(new CustomEvent("twyne:user-comments-changed"));
      window.dispatchEvent(
        new CustomEvent("twyne:user-comment-mentions", {
          detail: { commentId, text },
        }),
      );
    });

    const toggleResolveUserComment = $(async (commentId: string) => {
      const all = await toggleUserCommentResolved(commentId);
      const updated = all.find((x) => x.id === commentId);
      const popover = store.userCommentPopover;
      if (popover && popover.id === commentId && updated) {
        store.userCommentPopover = { ...popover, resolved: updated.resolved };
      }
      const client = clientSig.value;
      if (client && updated && hasAuthenticatedConvexIdentity(auth.value)) {
        try {
          await client.mutation(api.userComments.setCommentResolved, {
            commentId,
            resolved: updated.resolved,
          });
        } catch (err) {
          reportCommentSyncError("resolve-comment", err);
        }
      }
      window.dispatchEvent(new CustomEvent("twyne:user-comments-changed"));
    });

    const deleteUserCommentLocal = $(async (commentId: string) => {
      await deleteUserComment(commentId);
      // Strike exactly this mark from the document. A second margin may quote
      // the same passage and must remain visible.
      if (store.editor) removeCommentMarkById(store.editor, commentId);
      if (store.userCommentPopover?.id === commentId) {
        store.userCommentPopover = null;
      }
      const client = clientSig.value;
      if (client && hasAuthenticatedConvexIdentity(auth.value)) {
        try {
          await client.mutation(api.userComments.deleteComment, { commentId });
        } catch (err) {
          reportCommentSyncError("delete-comment", err);
        }
      }
      window.dispatchEvent(new CustomEvent("twyne:user-comments-changed"));
    });

    // Whichever conversation is open in the margin, its card steps aside for
    // it; when it closes (Escape, click-away, resolve), the card returns.
    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(({ track }) => {
      const comment = track(() =>
        store.userCommentPopover?.visible
          ? (store.userCommentPopover.margin ?? null)
          : null,
      );
      const note = track(() => store.notePopover?.margin ?? null);
      const suggestion = track(() => store.suggestionPopover?.margin ?? null);
      setMarginThread(comment ?? note ?? suggestion);
    });

    // Fallback conversations own no margin slot. Read their live passage on
    // scroll/reflow; the margin-slot listener above continues to own slot cards.
    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(({ track, cleanup }) => {
      const editor = track(() => store.editor);
      const commentKey = track(() =>
        store.userCommentPopover?.visible &&
        store.userCommentPopover.margin == null
          ? `${store.userCommentPopover.mode}:${store.userCommentPopover.id}`
          : null,
      );
      const noteKey = track(() =>
        store.notePopover &&
        !store.notePopover.dismissed &&
        store.notePopover.margin == null
          ? store.notePopover.id
          : null,
      );
      const suggestionKey = track(() =>
        store.suggestionPopover && store.suggestionPopover.margin == null
          ? store.suggestionPopover.id
          : null,
      );
      if (!editor || (!commentKey && !noteKey && !suggestionKey)) return;
      const mount = editor.view.dom;
      const canvas = mount.closest<HTMLElement>(".page-canvas");
      const scroller = canvas?.parentElement;
      if (!canvas || !scroller) return;
      let frame = 0;
      const reposition = () => {
        frame = 0;
        if (editor.isDestroyed || !mount.isConnected) return;
        const page = canvas.getBoundingClientRect();
        const scrollRect = scroller.getBoundingClientRect();
        const viewport = {
          top: Math.max(0, scrollRect.top),
          bottom: Math.min(window.innerHeight, scrollRect.bottom),
        };
        const markedRect = (
          attribute: string,
          id: string,
        ): AnchorRect | null => {
          const rects = Array.from(
            mount.querySelectorAll<HTMLElement>(
              `[${attribute}="${CSS.escape(id)}"]`,
            ),
          ).map((span) => span.getBoundingClientRect());
          // A mark may be split across nodes: a visible fragment still owns
          // the conversation even when its first fragment has scrolled away.
          return (
            rects.find(
              (rect) =>
                rect.bottom > viewport.top && rect.top < viewport.bottom,
            ) ??
            rects[0] ??
            null
          );
        };
        const place = (
          rect: AnchorRect | null,
          keepOpen: boolean,
          idealH?: number,
        ) =>
          computeFallbackCardGeometry({
            vw: window.innerWidth,
            vh: window.innerHeight,
            page,
            viewport,
            // A removed mark follows the same close/protect rule as one off screen.
            rect: rect ?? {
              left: page.left,
              top: viewport.top - 1,
              bottom: viewport.top - 1,
            },
            keepOpen,
            idealH,
          });
        // Replacing a Qwik popover also wakes this task. Write only changed
        // geometry so the first placement cannot start a frame/render loop.
        const moved = (
          card: {
            x: number;
            top: number | null;
            bottom: number | null;
            maxH: number;
          },
          geometry: PopoverGeometry,
        ) =>
          card.x !== geometry.x ||
          card.top !== geometry.top ||
          card.bottom !== geometry.bottom ||
          card.maxH !== geometry.maxH;

        const note = store.notePopover;
        if (note && !note.dismissed && note.margin == null) {
          const geometry = place(
            markedRect("data-persona-note-id", note.id),
            note.pinned || !!note.draft.trim(),
          );
          if (!geometry) store.notePopover = null;
          else if (
            moved(note, geometry) ||
            note.placement !== geometry.placement
          )
            store.notePopover = { ...note, ...geometry };
        }
        const comment = store.userCommentPopover;
        if (comment?.visible && comment.margin == null) {
          let rect: AnchorRect | null = null;
          if (
            comment.mode === "compose" &&
            comment.from != null &&
            comment.to != null
          ) {
            try {
              const range = findTextRange(editor.state.doc, comment.quote) ?? {
                from: comment.from,
                to: comment.to,
              };
              const start = editor.view.coordsAtPos(range.from);
              const end = editor.view.coordsAtPos(range.to);
              rect = {
                left: Math.min(start.left, end.left),
                top: Math.min(start.top, end.top),
                bottom: Math.max(start.bottom, end.bottom),
              };
            } catch {
              // The selection was removed while the writer kept a draft open.
            }
          } else rect = markedRect("data-comment-id", comment.id);
          const geometry = place(
            rect,
            !!comment.draft.trim(),
            comment.mode === "compose" ? 360 : undefined,
          );
          if (!geometry) store.userCommentPopover = null;
          else if (moved(comment, geometry))
            store.userCommentPopover = { ...comment, ...geometry };
        }
        const suggestion = store.suggestionPopover;
        if (suggestion && suggestion.margin == null) {
          const geometry = place(
            markedRect("data-suggestion-id", suggestion.id),
            false,
          );
          if (!geometry) store.suggestionPopover = null;
          else if (moved(suggestion, geometry))
            store.suggestionPopover = { ...suggestion, ...geometry };
        }
      };
      const schedule = () => {
        if (!frame) frame = requestAnimationFrame(reposition);
      };
      scroller.addEventListener("scroll", schedule, { passive: true });
      window.addEventListener("resize", schedule);
      editor.on("update", schedule);
      const observer = new ResizeObserver(schedule);
      observer.observe(canvas);
      schedule();
      cleanup(() => {
        cancelAnimationFrame(frame);
        scroller.removeEventListener("scroll", schedule);
        window.removeEventListener("resize", schedule);
        editor.off("update", schedule);
        observer.disconnect();
      });
    });

    // Keep struck-thread highlights in step with the local thread records,
    // including initial load, undo, and changes made from the Marginalia list.
    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(({ cleanup, track }) => {
      const editor = track(() => store.editor);
      const folioId = track(() => store.activeFolioId);
      let refresh = 0;
      let disposed = false;
      let knownComments: ReadonlyArray<{ id: string; resolved: boolean }> = [];
      const onDeleteUserComment = (event: Event) => {
        const detail = (event as CustomEvent<{ commentId?: string }>).detail;
        if (!detail?.commentId) return;
        void deleteUserCommentLocal(detail.commentId);
      };
      const onUserCommentsChanged = () => {
        const request = ++refresh;
        void loadUserComments().then((all) => {
          if (disposed || request !== refresh) return;
          knownComments = all.filter((comment) => comment.folioId === folioId);
          if (editor && !editor.isDestroyed && store.editor === editor)
            syncCommentMarkResolution(editor, knownComments);
          const current = store.userCommentPopover;
          if (!current || current.mode !== "thread") return;
          const latest = all.find((comment) => comment.id === current.id);
          if (!latest) return;
          store.userCommentPopover = {
            ...current,
            author: latest.author,
            text: latest.text,
            quote: latest.anchor ?? current.quote,
            createdAt: latest.createdAt,
            resolved: latest.resolved,
            replies: latest.replies,
          };
        });
      };
      const onToggleUserCommentResolved = (event: Event) => {
        const detail = (
          event as CustomEvent<{ commentId?: string; resolved?: boolean }>
        ).detail;
        if (!detail?.commentId || typeof detail.resolved !== "boolean") return;
        const client = clientSig.value;
        if (!client || !hasAuthenticatedConvexIdentity(auth.value)) return;
        void client
          .mutation(api.userComments.setCommentResolved, {
            commentId: detail.commentId,
            resolved: detail.resolved,
          })
          .catch((err) => {
            reportCommentSyncError("resolve-comment-from-rail", err);
          });
      };
      window.addEventListener("twyne:delete-user-comment", onDeleteUserComment);
      window.addEventListener(
        "twyne:toggle-user-comment-resolved",
        onToggleUserCommentResolved,
      );
      window.addEventListener(
        "twyne:user-comments-changed",
        onUserCommentsChanged,
      );
      const onTransaction = ({
        transaction,
      }: {
        transaction: { docChanged: boolean };
      }) => {
        if (transaction.docChanged && editor && !editor.isDestroyed)
          syncCommentMarkResolution(editor, knownComments);
      };
      editor?.on("transaction", onTransaction);
      onUserCommentsChanged();
      cleanup(() => {
        disposed = true;
        editor?.off("transaction", onTransaction);
        window.removeEventListener(
          "twyne:delete-user-comment",
          onDeleteUserComment,
        );
        window.removeEventListener(
          "twyne:toggle-user-comment-resolved",
          onToggleUserCommentResolved,
        );
        window.removeEventListener(
          "twyne:user-comments-changed",
          onUserCommentsChanged,
        );
      });
    });

    /** Open the writer's note beside the selected passage without filing it. */
    const openWriterMarginComposer = $(
      (range: { from: number; to: number }) => {
        const editor = store.editor;
        if (!editor || range.from >= range.to) return;
        const quote = editor.state.doc.textBetween(range.from, range.to, " ");
        if (!quote.trim()) return;

        const start = editor.view.coordsAtPos(range.from);
        const end = editor.view.coordsAtPos(range.to);
        const pageRect = editor.view.dom
          .closest<HTMLElement>(".page-canvas")
          ?.getBoundingClientRect();
        const geom = computeMarginCardGeometry({
          vw: window.innerWidth,
          vh: window.innerHeight,
          rect: {
            left: Math.min(start.left, end.left),
            top: Math.min(start.top, end.top),
            bottom: Math.max(start.bottom, end.bottom),
          },
          page: pageRect
            ? { left: pageRect.left, right: pageRect.right }
            : {
                left: Math.min(start.left, end.left),
                right: Math.max(start.right, end.right),
              },
          idealH: 360,
        });
        const prior = store.userCommentPopover;
        const restoreDraft =
          prior?.mode === "compose" &&
          prior.from === range.from &&
          prior.to === range.to
            ? prior.draft
            : "";
        store.userCommentPopover = {
          mode: "compose",
          visible: true,
          id: "draft-margin",
          author: "You",
          text: "",
          quote,
          createdAt: Date.now(),
          x: geom.x,
          top: geom.top,
          bottom: geom.bottom,
          maxH: geom.maxH,
          from: range.from,
          to: range.to,
          resolved: false,
          replies: [],
          draft: restoreDraft,
        };
        store.selectionAction = null;
      },
    );

    const submitWriterMargin = $(async () => {
      const popover = store.userCommentPopover;
      if (
        !popover ||
        popover.mode !== "compose" ||
        popover.from == null ||
        popover.to == null ||
        !popover.draft.trim()
      ) {
        return;
      }
      await createSelectionComment(
        popover.draft.trim(),
        { from: popover.from, to: popover.to },
        true,
      );
    });

    const discardWriterMargin = $(() => {
      if (store.userCommentPopover?.mode === "compose") {
        store.userCommentPopover = null;
      }
    });

    // Only a file drag gets the "Drop plate or tabular here" prompt. Dragging a
    // selection through the manuscript is an ordinary editing gesture, and
    // raising a full-surface overlay for it both lies about what will happen and
    // re-renders the panel on every dragover frame.
    const handleDragOver = $((event: DragEvent) => {
      if (!isFileDrag(event.dataTransfer)) return;
      store.isDragOver = true;
    });

    const handleDragLeave = $(() => {
      store.isDragOver = false;
    });

    const handleDrop = $(() => {
      store.isDragOver = false;
    });

    const insertImage = $((src: string, alt?: string) => {
      store.editor
        ?.chain()
        .focus()
        .insertContent({
          type: "image",
          attrs: { src, alt: alt || "", offline: src.startsWith("data:") },
        })
        .run();
    });

    const chooseImageFiles = $(async () => {
      const editor = store.editor;
      const adapter = store.imageUploadAdapter;
      if (!editor || !adapter) return;
      store.imageUploadError = null;
      await chooseAndInsertImages(editor, adapter, undefined, (error) => {
        store.imageUploadError = error.message;
      });
      store.showImageInput = false;
    });

    const patchSelectedImage = $((patch: Partial<ImageNodeAttributes>) => {
      store.editor?.chain().focus().updateAttributes("image", patch).run();
    });

    const retrySelectedImage = $(async () => {
      const editor = store.editor;
      const adapter = store.imageUploadAdapter;
      const uploadId = store.selectedImage?.uploadId;
      if (!editor || !adapter || !uploadId) return;
      store.imageUploadError = null;
      await retryImageUpload(editor, uploadId, adapter, undefined, (error) => {
        store.imageUploadError = error.message;
      });
    });

    const removeSelectedImage = $(() => {
      store.editor?.chain().focus().deleteSelection().run();
    });

    /** Push the new layout to the parent (which writes to the Folio) and apply live CSS vars. */
    const emitLayout = $((next: LayoutSettings) => {
      if (readOnly) return;
      store.layout = next;
      if (!store.dressed) store.drawn = next;
      window.dispatchEvent(new CustomEvent("twyne:layout", { detail: next }));
    });

    /** A setting changed on the sheet as it is drawn, its design included. */
    const emitDrawn = $(async (next: LayoutSettings) => {
      if (readOnly) return;
      if (!store.dressed) return emitLayout(next);
      const { changeDrawn } = await import("../../utils/design/layout");
      const layout = changeDrawn(store.layout, store.drawn, next);
      store.drawn = next;
      return emitLayout(layout);
    });

    const changeKit = $(async (kit: KitId) => {
      if (readOnly || !store.activeFolioId) return;
      store.kit = kit;
      await saveFolioKitToIdb(store.activeFolioId, kit);
    });

    /**
     * How wide the ruler should be. On a paginated canvas the ruler describes
     * the sheet, so its markers land on the real page margins; in continuous
     * mode there is no sheet and it describes the chosen column instead.
     */
    const pageWidthRem = () => {
      const setup = resolvePageSetup(store.drawn);
      if (setup.pagination !== "paginated") {
        return DOC_WIDTH_REM[store.drawn.width];
      }
      const root = rootFontSize();
      return pxToRem(computePageGeometry(store.drawn, root).pageW, root);
    };

    /**
     * How tall the canvas must be to contain every sheet. The chrome is
     * absolutely positioned and contributes no height, so the canvas has to be
     * told; otherwise a final page that is only a third full is clipped where
     * the prose stops rather than showing a whole sheet.
     */
    const canvasMinHeight = () => {
      const g = computePageGeometry(store.drawn, rootFontSize());
      return Math.max(0, store.pageCount * (g.pageH + g.gap) - g.gap);
    };

    /** The page box, in the CSS pixels the chrome overlay positions against. */
    const pageChromeGeometry = () => {
      const g = computePageGeometry(store.drawn, rootFontSize());
      return {
        pageH: g.pageH,
        gap: g.gap,
        marginTop: g.marginTop,
        marginBottom: g.marginBottom,
        marginLeft: g.marginLeft,
        marginRight: g.marginRight,
      };
    };

    /**
     * Print the manuscript with the page setup the writer just chose. Goes
     * through the same payload builder as the File menu, so the PDF carries
     * the bibliography and marginalia rather than a bare draft.
     */
    const saveAsPdf = $(async () => {
      if (store.exportingPdf) return;
      store.exportingPdf = true;
      try {
        const payload = await buildFolioExportPayload({
          folioId: activeFolioId ?? null,
          folioName: activeFolio?.name || store.meta.title || "Untitled",
          brief: brief ?? null,
          layout: store.layout,
          header: store.headerText,
          footer: store.footerText,
          includePersonaComments: store.includePersonaCommentsInExport,
        });
        const { exportTypst } = await import("../../utils/typst/export");
        downloadBlob(
          await exportTypst(payload, "pdf"),
          `${payload.title || "Untitled"}.pdf`,
        );
      } catch (err) {
        reportApplicationDiagnostic("twyne:editor:export-pdf", err, {
          operation: "export",
        });
      } finally {
        store.exportingPdf = false;
      }
    });

    const updateChromeText = $((kind: "header" | "footer", next: string) => {
      if (readOnly) return;
      if (kind === "header") store.headerText = next;
      else store.footerText = next;
      window.dispatchEvent(new CustomEvent(`twyne:${kind}`, { detail: next }));
    });

    /** Read Along starts from the selection, or the draft when nothing is selected. */
    const readAloud = $(() => {
      const editor = store.editor;
      if (!editor) return;
      const { from, to } = editor.state.selection;
      const selectionOffset =
        from !== to ? editor.state.doc.textBetween(0, from, "\n\n").length : 0;
      const rawText =
        from !== to
          ? editor.state.doc.textBetween(from, to, "\n\n")
          : editor.getText();
      const leadingWhitespace = rawText.length - rawText.trimStart().length;
      const text = rawText.trim();
      if (!text) return;
      openReadAlong(
        text,
        MANUSCRIPT_READING_ID,
        selectionOffset + leadingWhitespace,
      );
    });

    /** Apply or clear the highlighter. Colours are hex literals, see palette.ts. */
    const applyHighlight = $((hex: string | null) => {
      const chain = store.editor?.chain().focus();
      if (!chain) return;
      if (hex) chain.setHighlight({ color: hex }).run();
      else chain.unsetHighlight().run();
      store.openPicker = null;
    });

    const applyTextColor = $((hex: string | null) => {
      const chain = store.editor?.chain().focus();
      if (!chain) return;
      if (hex) chain.setColor(hex).run();
      else chain.unsetColor().run();
      store.openPicker = null;
    });

    const applyFontFamily = $((stack: string | null) => {
      const chain = store.editor?.chain().focus();
      if (!chain) return;
      if (stack) chain.setFontFamily(stack).run();
      else chain.unsetFontFamily().run();
    });

    const applyFontSize = $((size: string | null) => {
      const chain = store.editor?.chain().focus();
      if (!chain) return;
      if (size) chain.setFontSize(size).run();
      else chain.unsetFontSize().run();
    });

    const applyLineHeight = $((value: string | null) => {
      const chain = store.editor?.chain().focus();
      if (!chain) return;
      chain.setParagraphLineHeight(value).run();
    });

    const applySpaceBefore = $((points: number | null) => {
      store.editor?.chain().focus().setSpaceBefore(points).run();
    });

    const applySpaceAfter = $((points: number | null) => {
      store.editor?.chain().focus().setSpaceAfter(points).run();
    });

    const applyKeepWithNext = $((enabled: boolean) => {
      store.editor?.chain().focus().setKeepWithNext(enabled).run();
    });

    /**
     * Recase the selection in place.
     *
     * Only text nodes are replaced, in reverse document order. That preserves
     * the marks on each node (bold, links, comments, suggestions) instead of
     * flattening the selected range into unformatted text.
     */
    const applyTextCase = $((mode: TextCase) => {
      const editor = store.editor;
      if (!editor) return;
      const { from, to } = editor.state.selection;
      if (from === to) return;
      const segments: Array<{
        from: number;
        to: number;
        text: string;
        marks: readonly any[];
      }> = [];
      editor.state.doc.nodesBetween(from, to, (node, pos) => {
        if (!node.isText || !node.text) return;
        const segmentFrom = Math.max(from, pos);
        const segmentTo = Math.min(to, pos + node.nodeSize);
        if (segmentFrom >= segmentTo) return;
        const start = segmentFrom - pos;
        const end = segmentTo - pos;
        segments.push({
          from: segmentFrom,
          to: segmentTo,
          text: node.text.slice(start, end),
          marks: node.marks,
        });
      });
      const edits = recaseTextSegments(segments, mode);
      let tr = editor.state.tr;
      for (let i = edits.length - 1; i >= 0; i--) {
        const edit = edits[i];
        if (edit.text === segments[i].text) continue;
        tr = tr.replaceWith(
          edit.from,
          edit.to,
          editor.state.schema.text(edit.text, segments[i].marks),
        );
      }
      if (!tr.docChanged) return;
      tr.setSelection(
        TextSelection.create(tr.doc, from, Math.min(to, tr.doc.content.size)),
      );
      editor.view.dispatch(tr);
      editor.commands.focus();
    });

    const runCommand = $(async (command: string) => {
      const chain = store.editor?.chain().focus();
      if (!chain) return;
      switch (command) {
        case "bold":
          chain.toggleBold().run();
          break;
        case "italic":
          chain.toggleItalic().run();
          break;
        case "underline":
          chain.toggleUnderline().run();
          break;
        case "strike":
          chain.toggleStrike().run();
          break;
        case "highlight":
          chain.toggleHighlight().run();
          break;
        case "superscript":
          // Mutually exclusive with subscript: text cannot be raised and
          // lowered at once, and TipTap will happily apply both.
          chain.unsetSubscript().toggleSuperscript().run();
          break;
        case "subscript":
          chain.unsetSuperscript().toggleSubscript().run();
          break;
        case "justify":
          chain.setTextAlign("justify").run();
          break;
        case "clearFormatting":
          // Marks and block type both, "clear formatting" that left a
          // heading a heading would not match anyone's expectation.
          chain.unsetAllMarks().unsetParagraphFormat().clearNodes().run();
          break;
        case "paragraph":
          chain.setParagraph().run();
          break;
        case "h1":
          chain.toggleHeading({ level: 1 }).run();
          break;
        case "h2":
          chain.toggleHeading({ level: 2 }).run();
          break;
        case "h3":
          chain.toggleHeading({ level: 3 }).run();
          break;
        case "bullet":
          chain.toggleBulletList().run();
          break;
        case "ordered":
          chain.toggleOrderedList().run();
          break;
        case "taskList":
          chain.toggleTaskList().run();
          break;
        case "blockquote":
          chain.toggleBlockquote().run();
          break;
        case "code":
          chain.toggleCodeBlock().run();
          break;
        case "left":
          chain.setTextAlign("left").run();
          break;
        case "center":
          chain.setTextAlign("center").run();
          break;
        case "right":
          chain.setTextAlign("right").run();
          break;
        case "horizontal":
          chain.setHorizontalRule().run();
          break;
        case "pageBreak":
          chain.setPageBreak().run();
          break;
        case "undo":
          chain.undo().run();
          break;
        case "redo":
          chain.redo().run();
          break;
        case "versionHistory":
          await onEditorialContext$?.("history");
          break;
        case "insertTable":
          chain.insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
          break;
        case "addRowBefore":
          chain.addRowBefore().run();
          break;
        case "addRowAfter":
          chain.addRowAfter().run();
          break;
        case "deleteRow":
          chain.deleteRow().run();
          break;
        case "addColumnBefore":
          chain.addColumnBefore().run();
          break;
        case "addColumnAfter":
          chain.addColumnAfter().run();
          break;
        case "deleteColumn":
          chain.deleteColumn().run();
          break;
        case "toggleHeaderRow":
          chain.toggleHeaderRow().run();
          break;
        case "toggleHeaderColumn":
          chain.toggleHeaderColumn().run();
          break;
        case "mergeCells":
          chain.mergeCells().run();
          break;
        case "splitCell":
          chain.splitCell().run();
          break;
        case "deleteTable":
          chain.deleteTable().run();
          break;
        case "addComment": {
          const editor = store.editor!;
          const { from, to } = editor.state.selection;
          if (from === to) break;
          await openWriterMarginComposer({ from, to });
          break;
        }
        case "insertNote": {
          const noteText = store.noteText.trim();
          if (noteText) {
            if (store.noteInputKind === "footnote") {
              chain.setFootnote({ text: noteText }).run();
            } else {
              chain.setEndnote({ text: noteText }).run();
            }
            store.editor?.chain().insertContent(" ").run();
          }
          store.noteText = "";
          store.noteInputKind = null;
          break;
        }

        case "insertMermaid": {
          if (store.mermaidSource.trim()) {
            chain
              .setMermaidDiagram({ source: store.mermaidSource.trim() })
              .run();
            store.mermaidSource = "";
            store.showMermaidInput = false;
          }
          break;
        }
      }
    });

    const handleTableToolbarIntent = $((intent: TableToolbarIntent) => {
      const editor = store.editor;
      if (!editor) return;
      runTableToolbarIntent(editor, intent, store.tableToolbar.anchor?.width);
    });

    const handleCellFormatIntent = $((intent: TableCellFormatIntent) => {
      const editor = store.editor;
      if (!editor) return;
      runTableCellFormatIntent(editor, intent);
    });

    const insertTableDimensions = $(
      (rows: number, columns: number, withHeaderRow: boolean) => {
        store.editor
          ?.chain()
          .focus()
          .insertTable({ rows, cols: columns, withHeaderRow })
          .run();
        store.showTableInsertion = false;
      },
    );

    /**
     * Lock a span for Alternatives: the given range, the selection, or the
     * word at the caret. A span that cannot be locked says why on the
     * selection card (or in the status line when there is no card).
     */
    const openAlternatives = $(
      (range: { from: number; to: number } | undefined) => {
        if (readOnly || !store.editor) return;
        const result = alternativesController()?.open(range);
        if (!result) return;
        if (result.ok) {
          store.selectionAction = null;
          return;
        }
        const current = store.selectionAction;
        if (current)
          store.selectionAction = { ...current, error: result.message };
        else alternativesController()?.refuse(result.message);
      },
    );

    const runRegistryCommand = $(async (commandId: EditorCommandId) => {
      const alias = REGISTRY_COMMAND_ALIASES[commandId];
      if (alias) {
        await runCommand(alias);
        return;
      }

      const editor = store.editor;
      switch (commandId) {
        case "code.highlight-lines":
          if (editor?.isActive("codeBlock"))
            store.codeLinesInput =
              (editor.getAttributes("codeBlock").highlightLines as string) ??
              "";
          break;
        case "role.subtitle":
          editor?.chain().focus().toggleSubtitle().run();
          break;
        case "role.kicker":
          editor?.chain().focus().toggleKicker().run();
          break;
        case "role.standfirst":
          editor?.chain().focus().toggleStandfirst().run();
          break;
        case "role.epigraph":
          editor?.chain().focus().toggleEpigraph().run();
          break;
        case "role.scene-break":
          editor?.chain().focus().setSceneBreak().run();
          break;
        case "role.abstract":
          editor?.chain().focus().toggleAbstract().run();
          break;
        case "role.character-cue":
          editor?.chain().focus().toggleCharacterCue().run();
          break;
        case "role.stage-direction":
          editor?.chain().focus().toggleStageDirection().run();
          break;
        case "insert.image":
          store.showImageInput = true;
          break;
        case "insert.table":
          store.showTableInsertion = true;
          break;
        case "insert.mermaid":
          store.showMermaidInput = true;
          break;
        case "insert.math-inline":
          editor?.chain().focus().setInlineMath({ source: "" }).run();
          break;
        case "insert.math-block":
          editor?.chain().focus().setBlockMath({ source: "" }).run();
          break;
        case "insert.endnote":
          store.noteInputKind = "endnote";
          store.noteText = "";
          break;
        case "insert.footnote":
          store.noteInputKind = "footnote";
          store.noteText = "";
          break;
        case "review.comment":
          await runCommand("addComment");
          break;
        case "review.read-aloud":
          await readAloud();
          break;
        case "review.copy-next":
          window.dispatchEvent(new CustomEvent("twyne:copy-next"));
          break;
        case "review.copy-marks":
          window.dispatchEvent(new CustomEvent("twyne:copy-marks"));
          break;
        case "review.alternatives":
          openAlternatives(undefined);
          break;
        case "navigate.find":
        case "navigate.replace":
          store.showFindReplace = true;
          break;
        case "navigate.outline":
          store.showOutline = true;
          break;
        case "navigate.selection-actions":
          window.dispatchEvent(new CustomEvent(FOCUS_SELECTION_ACTIONS_EVENT));
          break;
        case "view.shortcuts":
          store.showShortcutDialog = true;
          break;
        case "view.zen":
          // followZenChoice flips store.zenMode inside the transition.
          setZenMode({ on: !store.zenMode });
          break;
        case "view.composing-room":
          openWorkingRoom("composing");
          break;
        case "view.typeset-here":
          typesetHere();
          break;
        case "view.story-wall":
          openWorkingRoom("story");
          break;
        case "review.story-file":
          window.dispatchEvent(new CustomEvent("twyne:story-file"));
          break;
        case "view.story-marks":
          window.dispatchEvent(new CustomEvent("twyne:story-marks"));
          break;
        case "view.set":
          openWorkingRoom("scene");
          break;
        case "view.set-here":
          window.dispatchEvent(new CustomEvent(SET_HERE));
          break;
        default:
          break;
      }
    });

    // Register after the QRL exists; the editor's key listener must not capture
    // a forward declaration when Qwik extracts the initialization task.
    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(({ cleanup }) => {
      const runShortcut = (event: Event) => {
        void runRegistryCommand((event as CustomEvent<EditorCommandId>).detail);
      };
      window.addEventListener("twyne:editor-shortcut", runShortcut);
      // The piece type lives beside the manuscript, so follow both the first
      // read and any later save (local choice or remote sync).
      const followKit = (event: Event) => {
        const detail = (event as CustomEvent<FolioContentSavedDetail>).detail;
        if (detail?.folioId === store.activeFolioId)
          store.kit = resolveKit(detail.kit).id;
      };
      window.addEventListener(FOLIO_CONTENT_SAVED, followKit);
      // The composing room sets how the piece looks from outside the editor.
      const followLayout = (event: Event) => {
        const { folioId, layout } = (
          event as CustomEvent<{ folioId: string; layout: LayoutSettings }>
        ).detail;
        if (folioId === store.activeFolioId) void emitLayout(layout);
      };
      window.addEventListener("twyne:set-layout", followLayout);
      if (store.activeFolioId)
        void loadFolioContentSnapshotFromIdb(store.activeFolioId).then(
          (snapshot) => {
            store.kit = resolveKit(snapshot?.kit).id;
          },
        );
      const followZenChoice = (event: Event) => {
        const detail = (event as CustomEvent<{ on?: boolean; source?: string }>)
          .detail;
        // Automatic flow quiets transient chrome; it must not undo a chosen view.
        if (detail?.source === "flow") return;
        store.zenMode = !!detail?.on;
        if (detail?.source !== "preference")
          saveEditorViewPreferences(localStorage, {
            zenMode: store.zenMode,
            compositorOpen: !!store.compositorOpen,
          });
      };
      window.addEventListener("twyne:zen-mode", followZenChoice);
      const preferences = loadEditorViewPreferences(localStorage);
      Object.assign(store, preferences);
      // Explicit panel deep links remain reachable without changing a preference.
      if (new URLSearchParams(window.location.search).has("folio") || new URLSearchParams(window.location.search).get("panel"))
        store.zenMode = false;
      window.dispatchEvent(
        new CustomEvent("twyne:zen-mode", {
          detail: { on: store.zenMode, source: "preference" },
        }),
      );
      cleanup(() => {
        window.removeEventListener("twyne:editor-shortcut", runShortcut);
        window.removeEventListener(FOLIO_CONTENT_SAVED, followKit);
        window.removeEventListener("twyne:set-layout", followLayout);
        window.removeEventListener("twyne:zen-mode", followZenChoice);
      });
    });

    // Entering Zen also closes previews that were already open or loading.
    // Draft text lives in threadDrafts and remains available when reopened.
    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(({ track }) => {
      if (!track(() => store.zenMode)) return;
      threadRequest.value++;
      store.notePopover = null;
      store.suggestionPopover = null;
      store.selectionAction = null;
      const comment = store.userCommentPopover;
      store.userCommentPopover =
        comment?.mode === "compose" ? { ...comment, visible: false } : null;
    });

    const selectSlashCommand = $(async (commandId: EditorCommandId) => {
      const editor = store.editor;
      if (!editor) return;
      editor.commands.removeSlashCommandQuery();
      await runRegistryCommand(commandId);
      editor.commands.focus();
      store.slashOpen = false;
    });

    const getSourcesForSelection = $(async () => {
      const selection = store.selectionAction;
      if (!selection) return;
      await onEditorialContext$?.("citations");
      const result = await researchSelection({
        anchor: selection.text,
        folioId: store.activeFolioId,
      });
      const current = store.selectionAction;
      if (
        !result.ok &&
        current?.from === selection.from &&
        current.to === selection.to
      ) {
        store.selectionAction = {
          ...current,
          error: result.message ?? "The Apparatus could not start.",
        };
      }
    });

    const addMarginForSelection = $(async () => {
      const selection = store.selectionAction;
      if (!selection || !store.editor) return;
      store.editor.commands.setTextSelection({
        from: selection.from,
        to: selection.to,
      });
      await openWriterMarginComposer({
        from: selection.from,
        to: selection.to,
      });
    });

    const sendSelectionToPersona = $(
      async (personaId: string, personaName: string) => {
        const selection = store.selectionAction;
        if (!selection) return;
        const commentId = await createSelectionComment(
          `Please give me ${personaName}'s editorial reading of this passage.`,
          { from: selection.from, to: selection.to },
          false,
        );
        if (!commentId) {
          const current = store.selectionAction;
          if (current) {
            store.selectionAction = {
              ...current,
              error: "The margin request could not be filed.",
            };
          }
          return;
        }
        store.selectionAction = null;
        await onEditorialContext$?.("comments");
        window.dispatchEvent(
          new CustomEvent("twyne:ask-persona-on-comment", {
            detail: { commentId, personaId },
          }),
        );
      },
    );

    return (
      <div ref={editorRoot} class="flex h-full flex-1 flex-col min-h-0">
        {readOnly && (
          <div
            class="border-b border-[var(--color-paper-3)] bg-[var(--color-paper-soft)] px-4 py-2 text-xs text-[var(--color-ink-light)]"
            role="status"
          >
            Commenter access. You can read and discuss this folio, but only its
            owner and editors can change the manuscript.
          </div>
        )}
        <TypstWorkspace
          store={store}
          editor={store.editor ? noSerialize(store.editor) : undefined}
          readOnly={readOnly}
          folioName={activeFolio?.name ?? "Untitled"}
          brief={brief}
        >
          <div
            q:slot="compositor"
            class="editor-writing-compositor"
            hidden={store.typstView !== "write"}
          >
            {supportingReady.value ? (
              <CompositorPanel
                compact
                store={store}
                readOnly={readOnly}
                onCommand$={runCommand}
                onHighlight$={applyHighlight}
                onTextColor$={applyTextColor}
                onFontFamily$={applyFontFamily}
                onFontSize$={applyFontSize}
                onLineHeight$={applyLineHeight}
                onSpaceBefore$={applySpaceBefore}
                onSpaceAfter$={applySpaceAfter}
                onKeepWithNext$={applyKeepWithNext}
                onTextCase$={applyTextCase}
                onReadAloud$={readAloud}
                onLayoutChange$={emitDrawn}
                onKitChange$={changeKit}
                onChromeTextChange$={updateChromeText}
                onSavePdf$={saveAsPdf}
              />
            ) : (
              !startupFailed.value && (
                <WorkspaceLoading label="Opening the compositor…" />
              )
            )}
          </div>
          {/* Sticky chrome stack: toolbar plus whichever inline input bar is
            active (image, note, comment, mermaid). All live in one sticky
            wrapper so the active bar always sits flush under the toolbar
            rather than scrolling out of view as the manuscript scrolls. */}
          <div
            q:slot="writing-tools"
            class="sticky top-0"
            hidden={store.typstView === "source" || store.typstView === "proof"}
            inert={store.typstSourcePending}
            style={{
              zIndex: "var(--z-sticky)",
              opacity: store.typstSourcePending ? "0.5" : undefined,
            }}
          >
            {store.showFindReplace && (
              <div
                class="fixed right-4 top-16"
                style={{ zIndex: "var(--z-dropdown)" }}
              >
                <FindReplacePanel
                  editor={store.editor ? noSerialize(store.editor) : null}
                  onClose$={() => {
                    store.showFindReplace = false;
                  }}
                />
              </div>
            )}

            {store.showOutline && (
              <aside
                class="fixed bottom-16 left-4 top-20 w-72 overflow-hidden border border-[var(--color-paper-3)] bg-[var(--color-paper)] p-3 shadow-lg"
                style={{ zIndex: "var(--z-dropdown)" }}
                aria-label="Document outline panel"
              >
                <div class="mb-2 flex items-center justify-between gap-3">
                  <p class="dept-label">Document outline</p>
                  <button
                    type="button"
                    class="tool-btn"
                    aria-label="Close document outline"
                    onClick$={() => {
                      store.showOutline = false;
                    }}
                  >
                    ×
                  </button>
                </div>
                <DocumentOutline
                  outline={store.outline}
                  editor={store.editor ? noSerialize(store.editor) : undefined}
                />
              </aside>
            )}

            {store.editor && (
              <ShortcutDialog
                open={store.showShortcutDialog}
                onClose$={() => {
                  store.showShortcutDialog = false;
                }}
              />
            )}

            {store.editor && (
              <InsertPanels
                noteKind={store.noteInputKind}
                mermaidOpen={store.showMermaidInput}
                imageOpen={store.showImageInput}
                imageUrl={store.imageUrl}
                imageUploadAvailable={!!store.imageUploadAdapter}
                imageUploadError={store.imageUploadError}
                onCancelNote$={() => {
                  store.noteInputKind = null;
                  store.noteText = "";
                }}
                onConfirmNote$={async (value) => {
                  store.noteText = value.trim();
                  if (!store.noteText) {
                    store.noteInputKind = null;
                    return;
                  }
                  await runCommand("insertNote");
                }}
                codeLinesOpen={store.codeLinesInput}
                onCancelCodeLines$={() => {
                  store.codeLinesInput = null;
                  store.editor?.commands.focus();
                }}
                onConfirmCodeLines$={(value) => {
                  store.editor
                    ?.chain()
                    .focus()
                    .setCodeHighlightLines(value)
                    .run();
                  store.codeLinesInput = null;
                }}
                onCancelMermaid$={() => {
                  store.showMermaidInput = false;
                  store.mermaidSource = "";
                }}
                onConfirmMermaid$={async (value) => {
                  store.mermaidSource = value.trim();
                  if (!store.mermaidSource) {
                    store.showMermaidInput = false;
                    return;
                  }
                  await runCommand("insertMermaid");
                }}
                onChooseImage$={chooseImageFiles}
                onImageUrlChange$={(value) => {
                  store.imageUrl = value;
                }}
                onInsertImage$={(url) => {
                  if (url) insertImage(url);
                  store.showImageInput = false;
                  store.imageUrl = "";
                }}
                onCancelImage$={() => {
                  store.showImageInput = false;
                  store.imageUrl = "";
                }}
              />
            )}
            {store.editor && (
              <SlashCommandMenu
                open={store.slashOpen}
                query={store.slashQuery}
                left={store.slashLeft}
                top={store.slashTop}
                context={{
                  hasSelection: store.hasSelection,
                  inTable: !!store.active.isInTable,
                  canMergeCells: !!store.active.canMergeCells,
                  canSplitCell: !!store.active.canSplitCell,
                  canUndo: store.canUndo,
                  canRedo: store.canRedo,
                  hasDocument: true,
                  paginationActive: store.paginationActive,
                  kitCommands: resolveKit(store.kit).roles,
                }}
                onSelect$={selectSlashCommand}
                onClose$={() => {
                  store.editor?.commands.closeSlashCommand();
                  store.slashOpen = false;
                }}
              />
            )}

            {store.showTableInsertion && (
              <div
                class="fixed left-1/2 top-16 -translate-x-1/2"
                style={{ zIndex: "var(--z-dropdown)" }}
              >
                <TableInsertionGrid
                  onInsert$={insertTableDimensions}
                  onCancel$={() => {
                    store.showTableInsertion = false;
                  }}
                />
              </div>
            )}

            {store.editor && (
              <FloatingTableToolbar
                snapshot={store.tableToolbar}
                onIntent$={handleTableToolbarIntent}
                onTypeset$={() => typesetHere()}
              />
            )}
            {store.tableToolbar.visible &&
              store.tableToolbar.position &&
              store.tableToolbar.position.cellRowTop != null &&
              store.cellFormat.cellCount > 0 && (
                <div
                  data-table-cell-format-panel
                  class="fixed overflow-x-auto border border-[var(--color-paper-3)] bg-[var(--color-paper)] p-2 shadow-lg"
                  style={{
                    left: `${store.tableToolbar.position.left}px`,
                    top: `${store.tableToolbar.position.cellRowTop}px`,
                    width: `${store.tableToolbar.position.width}px`,
                    zIndex: "var(--z-dropdown)",
                  }}
                >
                  <TableCellFormatControls
                    format={store.cellFormat}
                    onIntent$={handleCellFormatIntent}
                  />
                </div>
              )}

            {store.selectedImage && (
              <div
                class="fixed right-4 top-24 w-72 shadow-lg"
                style={{ zIndex: "var(--z-dropdown)" }}
              >
                <ImageInspector
                  attributes={store.selectedImage}
                  onPatch$={patchSelectedImage}
                  onChooseFiles$={chooseImageFiles}
                  onRetry$={retrySelectedImage}
                  onRemove$={removeSelectedImage}
                  onTypeset$={() => typesetHere()}
                />
              </div>
            )}
          </div>
          <ManuscriptPanel
            onCopyPassages$={onCopyPassages$}
            folioName={activeFolio?.name}
            startupFailed={startupFailed.value}
            supportingReady={supportingReady.value}
            store={store}
            readOnly={readOnly}
            pageWidthRem={pageWidthRem()}
            canvasMinHeight={canvasMinHeight()}
            pageChromeGeometry={pageChromeGeometry()}
            onDragOver$={handleDragOver}
            onDragLeave$={handleDragLeave}
            onDrop$={handleDrop}
            onLayoutChange$={emitDrawn}
            onHeaderCommit$={(value) => updateChromeText("header", value)}
            onFooterCommit$={(value) => updateChromeText("footer", value)}
            onJumpToNote$={jumpToNote}
          />
        </TypstWorkspace>

        {store.editor && (
          <SelectionActions
            selection={
              store.userCommentPopover?.visible ||
              store.notePopover ||
              store.suggestionPopover
                ? null
                : store.selectionAction
            }
            onGetSources$={getSourcesForSelection}
            disabled={readOnly}
            onAlternatives$={() => {
              const selection = store.selectionAction;
              openAlternatives(
                selection
                  ? { from: selection.from, to: selection.to }
                  : undefined,
              );
            }}
            onSentenceBench$={() => {
              const text = store.selectionAction?.text;
              inFlowController()?.openKind("sentence-lab", text);
              store.selectionAction = null;
            }}
            onHear$={() => {
              void readAloud();
            }}
            onThreads$={() => {
              threadInstrumentController()?.open(store.selectionAction?.text);
              store.selectionAction = null;
            }}
            onTaskDesk$={() => {
              openInstrumentDock("tasks", store.selectionAction?.text);
              store.selectionAction = null;
            }}
            onSet$={() => {
              window.dispatchEvent(new CustomEvent(SET_HERE));
              store.selectionAction = null;
            }}
            onAddMargin$={addMarginForSelection}
            onTypeset$={() => {
              typesetHere();
              store.selectionAction = null;
            }}
            onStory$={() => {
              window.dispatchEvent(new CustomEvent("twyne:story-file"));
              store.selectionAction = null;
            }}
            onSendToPersona$={sendSelectionToPersona}
            onClose$={() => {
              store.selectionAction = null;
            }}
          />
        )}

        {supportingReady.value && <AlternativesPalette />}
        {supportingReady.value && <StorySlip />}
        {supportingReady.value && <CopySlip />}
        {supportingReady.value && store.activeFolioId && (
          <LineSlip
            folioId={store.activeFolioId}
            layout={store.layout}
            kit={store.kit}
            editor={store.editor ? noSerialize(store.editor) : undefined}
            readOnly={readOnly}
          />
        )}
        {supportingReady.value && store.activeFolioId && (
          <SetLine
            folioId={store.activeFolioId}
            editor={store.editor ? noSerialize(store.editor) : undefined}
            readOnly={readOnly}
            onBeside$={() => onEditorialContext$?.("set")}
          />
        )}

        {supportingReady.value && store.activeFolioId && (
          <InstrumentDock
            folioId={store.activeFolioId}
            selectedText={store.selectionAction?.text}
            disabled={readOnly}
            onEntities$={() =>
              store.editor
                ? buildEntityInstrumentIndex(
                    segmentDocument(store.editor.state.doc),
                  )
                : null
            }
            onEntityJump$={(span, indexKey) => {
              const editor = store.editor;
              if (
                !editor ||
                indexKey !==
                  buildEntityInstrumentIndex(segmentDocument(editor.state.doc))
                    .key ||
                editor.state.doc.textBetween(span.from, span.to) !== span.text
              )
                return false;
              editor
                .chain()
                .setTextSelection({ from: span.from, to: span.to })
                .scrollIntoView()
                .focus()
                .run();
              return true;
            }}
          />
        )}
        {supportingReady.value && !store.zenMode && (
          <div class="writing-threads-host">
            <ThreadsInstrument readOnly={readOnly} />
          </div>
        )}
        {store.activeFolioId && (
          <SceneWorldDock folioId={store.activeFolioId} />
        )}

        {store.editor && (
          <PersonaNotePanel
            note={store.notePopover}
            onPin$={(noteId) => {
              const note = store.notePopover;
              if (note?.id === noteId && !note.pinned) {
                store.notePopover = { ...note, pinned: true };
              }
            }}
            onClose$={() => {
              threadRequest.value++;
              store.notePopover = null;
            }}
            onReply$={(noteId, text, author) => {
              if (store.notePopover?.replying || !text.trim()) return;
              window.dispatchEvent(
                new CustomEvent("twyne:persona-reply", {
                  detail: { noteId, text, author },
                }),
              );
            }}
            onRetryReply$={(noteId, replyId) => {
              window.dispatchEvent(
                new CustomEvent("twyne:persona-reply-retry", {
                  detail: { noteId, replyId },
                }),
              );
            }}
            onStrike$={(noteId) => {
              dismissNote(noteId);
              if (store.notePopover?.id === noteId) {
                store.notePopover = null;
              }
            }}
            onDismissError$={(noteId) => {
              const note = store.notePopover;
              if (note?.id === noteId) {
                store.notePopover = {
                  ...note,
                  error: null,
                  retryReplyId: undefined,
                };
              }
            }}
          />
        )}
        {store.editor && (
          <SuggestionPanel
            suggestion={store.suggestionPopover}
            stampVisible={store.stampVisible}
            onClose$={() => {
              threadRequest.value++;
              store.suggestionPopover = null;
            }}
            onStrike$={strikeSuggestion}
            onAccept$={acceptSuggestion}
          />
        )}

        {store.editor && (
          <UserCommentPanel
            comment={store.userCommentPopover}
            onClose$={closeUserCommentPopover}
            onCreate$={submitWriterMargin}
            onDiscard$={discardWriterMargin}
            onSubmit$={submitUserCommentReply}
            onToggleResolved$={toggleResolveUserComment}
            onDelete$={deleteUserCommentLocal}
          />
        )}
      </div>
    );
  },
);

/* ── Persona note helpers ─────────────────────────────────────── */

/**
 * Locate `quote` inside a single text block of the document and return its
 * absolute position range. Quotes never span blocks (they are sentences),
 * so the search resets per block.
 */

function findTextRange(
  doc: any,
  quote: string,
): { from: number; to: number } | null {
  // Whitespace-tolerant: the quote may come from tag-stripped HTML where
  // inline markup left extra spaces behind.
  const escaped = quote
    .trim()
    .split(/\s+/)
    .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("\\s+");
  if (!escaped) return null;
  const pattern = new RegExp(escaped);

  let found: { from: number; to: number } | null = null;
  doc.descendants((node: any, pos: number) => {
    if (found) return false;
    if (!node.isTextblock) return true;
    let text = "";
    const positions: number[] = [];
    node.forEach((child: any, offset: number) => {
      if (!child.isText || !child.text) return;
      for (let i = 0; i < child.text.length; i++) {
        positions.push(pos + 1 + offset + i);
      }
      text += child.text;
    });
    const match = pattern.exec(text);
    if (match) {
      found = {
        from: positions[match.index],
        to: positions[match.index + match[0].length - 1] + 1,
      };
    }
    return false;
  });
  return found;
}

/**
 * Locate a quotation from a note, using the same deterministic matching the
 * notes panel used to decide it was linkable. Blocks are joined by a blank
 * line so a quotation never spans paragraphs.
 */
function findQuotationRange(
  doc: any,
  quote: string,
  context: string,
  resolve: typeof resolveQuotationForReveal,
  hint?: RevealQuoteDetail,
): { from: number; to: number } | null {
  let text = "";
  const positions: number[] = [];
  doc.descendants((node: any, pos: number) => {
    if (!node.isTextblock) return true;
    if (text) {
      text += "\n\n";
      positions.push(-1, -1);
    }
    node.forEach((child: any, offset: number) => {
      if (!child.isText || !child.text) return;
      for (let i = 0; i < child.text.length; i++) {
        positions.push(pos + 1 + offset + i);
      }
      text += child.text;
    });
    return false;
  });
  const result = resolve(quote, text, context, hint);
  if (result.status !== "resolved") return null;
  const from = positions[result.from];
  const last = positions[result.to - 1];
  if (from == null || from < 0 || last == null || last < 0) return null;
  return { from, to: last + 1 };
}

function flashMarkedElement(root: HTMLElement, selector: string): void {
  const element = root.querySelector(selector) as HTMLElement | null;
  if (!element) return;
  const reduceMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  ).matches;
  element.scrollIntoView({
    behavior: reduceMotion ? "auto" : "smooth",
    block: "center",
  });
  element.classList.add("is-flashing");
  setTimeout(() => element.classList.remove("is-flashing"), 1600);
}

function removeEditorMark(
  editor: Editor,
  markName: "personaNote" | "suggestion",
  id: string | null,
): void {
  const { state, view } = editor;
  const type = state.schema.marks[markName];
  if (!type) return;
  const transaction = state.tr;
  state.doc.descendants((node: any, pos: number) => {
    if (!node.isText) return true;
    for (const mark of node.marks) {
      if (mark.type === type && (id === null || mark.attrs.id === id)) {
        transaction.removeMark(pos, pos + node.nodeSize, type);
      }
    }
    return true;
  });
  if (transaction.docChanged) view.dispatch(transaction);
}

function removePersonaNote(editor: Editor, id: string | null): void {
  if (id === null) {
    removeEditorMark(editor, "personaNote", null);
    return;
  }
  removePersonaNoteMarkById(editor, id);
}

function removeAllPersonaNotes(editor: Editor): void {
  removePersonaNote(editor, null);
}

/** Find the absolute range of the suggestion mark with `id`, if present. */
function findSuggestionRange(
  editor: Editor,
  id: string,
): { from: number; to: number } | null {
  const type = editor.state.schema.marks.suggestion;
  if (!type) return null;
  let from: number | null = null;
  let to: number | null = null;
  editor.state.doc.descendants((node: any, pos: number) => {
    if (!node.isText) return true;
    if (node.marks.some((m: any) => m.type === type && m.attrs.id === id)) {
      from = from === null ? pos : Math.min(from, pos);
      to =
        to === null ? pos + node.nodeSize : Math.max(to, pos + node.nodeSize);
    }
    return true;
  });
  return from === null || to === null ? null : { from, to };
}

function removeSuggestionMark(editor: Editor, id: string | null): void {
  removeEditorMark(editor, "suggestion", id);
}

function removeAllSuggestions(editor: Editor): void {
  removeSuggestionMark(editor, null);
}
