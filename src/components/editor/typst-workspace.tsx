import { setZenMode } from "../../utils/zen-transition";
import {
  $,
  component$,
  noSerialize,
  Slot,
  useOnWindow,
  useSignal,
  useStore,
  useStyles$,
  useVisibleTask$,
  type NoSerialize,
} from "@qwik.dev/core";
import type { EditorPanelState } from "./editor-state";
import type { ProjectBrief } from "../../types";
import type {
  createTypstSession,
  TypstSessionState,
} from "../../utils/typst/session";
import { buildFolioExportPayload } from "../../utils/folio-export";
import { stripTypstAnnotationMetadata } from "../../utils/typst/document";
import { Icon } from "../ui/icon";
import { formatWordCount } from "../../utils/document";
import { LastSavedLine } from "./sync-indicator";
import {
  RUNNING_SECTION_EVENT,
  jumpToSection,
  type RunningSection,
} from "./running-foot";
import { DesignChoice } from "../composing/design-choice";
import { FlowRibbon } from "../in-flow/flow-ribbon";
import { RoomKeys } from "../rooms/room-keys";
import { ForecastLine } from "./forecast-line";
import { saveEditorViewPreferences } from "../../utils/editor-view-preferences";
import type { TypstCodeState } from "./typst-code-editor";
import { TypstSourceRibbon } from "./typst-source-ribbon";
import { isTypstProofActive } from "./typst-workspace-state";
import styles from "./typst-workspace.css?inline";

type Session = Awaited<ReturnType<typeof createTypstSession>>;
const views = [
  {
    id: "write",
    label: "Write",
    icon: "pen-nib",
    title: "Write and format your manuscript",
  },
  {
    id: "source",
    label: "Source",
    icon: "code-file",
    title: "Edit Typst source",
  },
  {
    id: "proof",
    label: "Proof",
    icon: "book-open",
    title: "Review typeset pages",
  },
] as const;

export const TypstWorkspace = component$<{
  store: EditorPanelState;
  editor?: NoSerialize<import("@tiptap/core").Editor>;
  readOnly?: boolean;
  folioName: string;
  brief?: ProjectBrief | null;
}>((props) => {
  useStyles$(styles);
  const state = useStore<TypstSessionState>({
    source: "",
    dirty: false,
    conflict: false,
    status: "Preparing typesetter…",
    error: "",
    diagnostics: [],
    pages: [],
    pdfUrl: "",
    proofStale: true,
    applying: false,
  });
  const mode = useSignal<"write" | "source" | "proof">("write");
  const split = useSignal(false);
  const wrapping = useSignal(true);
  const zoom = useSignal(100);
  const codeState = useStore<TypstCodeState>({
    line: 1,
    column: 1,
    lines: 1,
    canUndo: false,
    canRedo: false,
  });
  const session = useSignal<NoSerialize<Session>>();
  const code =
    useSignal<
      NoSerialize<
        ReturnType<
          (typeof import("./typst-code-editor"))["mountTypstCodeEditor"]
        >
      >
    >();
  const sourceMount = useSignal<HTMLElement>();
  const workspaceRef = useSignal<HTMLElement>();
  const pageTo = useSignal(0);
  // The running foot's section, announced by the manuscript's scroller.
  const runningSection = useSignal<RunningSection | null>(null);
  useOnWindow(
    RUNNING_SECTION_EVENT,
    $((event: Event) => {
      runningSection.value = (event as CustomEvent<RunningSection | null>).detail;
    }),
  );

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    const page = track(() => pageTo.value);
    const view = track(() => mode.value);
    track(() => state.pages.length);
    if (view !== "proof" || !page) return;
    const frame = requestAnimationFrame(() => {
      workspaceRef.value
        ?.querySelector(`[data-typst-page="${page}"]`)
        ?.scrollIntoView({ block: "start" });
    });
    cleanup(() => cancelAnimationFrame(frame));
  });

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track }) => {
    const open = track(() => props.store.compositorOpen);
    const zen = track(() => props.store.zenMode);
    if (!open || zen) {
      props.store.openPicker = null;
      props.store.showLayout = false;
    }
  });

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track }) => {
    const view = track(() => mode.value);
    const splitOpen = track(() => split.value);
    const current = track(() => session.value);
    props.store.typstView = view;
    current?.setProofActive(isTypstProofActive(view, splitOpen));
  });

  // Focus after the source pane has become visible.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    const activeMode = track(() => mode.value);
    const codeEditor = track(() => code.value);
    if (activeMode !== "source" || !codeEditor) return;
    const frame = requestAnimationFrame(() => codeEditor.focus());
    cleanup(() => cancelAnimationFrame(frame));
  });

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(async ({ track, cleanup }) => {
    const editor = track(() => props.editor);
    const folioId = track(() => props.store.activeFolioId);
    const readOnly = track(() => props.readOnly);
    if (!editor || !folioId || !sourceMount.value) return;
    let disposed = false;
    let current: Session | undefined;
    let codeEditor:
      | ReturnType<
          (typeof import("./typst-code-editor"))["mountTypstCodeEditor"]
        >
      | undefined;
    cleanup(() => {
      disposed = true;
      current?.destroy();
      codeEditor?.destroy();
      session.value = undefined;
      code.value = undefined;
      props.store.typstSourcePending = false;
      props.store.typstView = "write";
    });
    try {
      const [{ createTypstSession }, { mountTypstCodeEditor }] =
        await Promise.all([
          import("../../utils/typst/session"),
          import("./typst-code-editor"),
        ]);
      if (disposed) return;
      codeEditor = mountTypstCodeEditor(sourceMount.value, "", {
        readOnly: true,
        onChange: (source) => current?.changeSource(source),
        onApply: () => {
          void current?.apply();
        },
        onState: (next) => Object.assign(codeState, next),
      });
      codeEditor.setWrapping(wrapping.value);
      code.value = noSerialize(codeEditor);
      current = await createTypstSession({
        editor,
        folioId,
        readOnly: !!readOnly,
        proofActive: isTypstProofActive(mode.value, split.value),
        onState: (next) => {
          if (disposed) return;
          Object.assign(state, next);
          props.store.typstSourcePending = next.dirty || next.applying;
          codeEditor?.setSource(next.source);
          codeEditor?.setErrors(next.diagnostics);
          codeEditor?.setReadOnly(!current || !!readOnly || next.applying);
        },
        getPayload: (source) =>
          buildFolioExportPayload({
            folioId,
            folioName: props.folioName,
            brief: props.brief,
            layout: props.store.layout,
            header: props.store.headerText,
            footer: props.store.footerText,
            typstSource: source,
          }),
        onPages: (count) => {
          props.store.pageCount = count;
          props.store.paginationActive = false;
        },
      });
      if (disposed) {
        current.destroy();
        return;
      }
      session.value = noSerialize(current);
      codeEditor.setReadOnly(!!readOnly || state.applying);
    } catch (error) {
      if (!disposed) {
        state.error = String(error);
        state.status = "Typesetter unavailable";
      }
    }
  });
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track }) => {
    track(() => JSON.stringify(props.store.layout));
    track(() => props.store.headerText);
    track(() => props.store.footerText);
    session.value?.refreshProof(false);
  });
  useOnWindow(
    "twyne:livery-changed",
    $(() => {
      session.value?.refreshProof(false);
    }),
  );
  const saveSourceCopy = $(() => {
    const url = URL.createObjectURL(
      new Blob([stripTypstAnnotationMetadata(state.source)], {
        type: "text/plain;charset=utf-8",
      }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = `${props.folioName || "Untitled"}.typ`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  return (
    <section
      ref={workspaceRef}
      class="typst-workspace"
      aria-label="Manuscript workspace"
    >
      <div class="editor-desk-controls" aria-label="Writing desk controls">
        <button
          type="button"
          class="tool-btn editor-compositor-toggle"
          aria-label="Toggle compositor"
          aria-controls="document-compositor"
          aria-expanded={!!props.store.compositorOpen && !props.store.zenMode}
          onClick$={() => {
            const opening = !props.store.compositorOpen || props.store.zenMode;
            props.store.compositorOpen = opening;
            if (opening && props.store.zenMode) {
              setZenMode({ on: false });
            }
            saveEditorViewPreferences(localStorage, {
              zenMode: opening ? false : props.store.zenMode,
              compositorOpen: opening,
            });
          }}
        >
          <Icon name="settings" size={16} /> Compositor
        </button>
        <div class="typst-views" role="group" aria-label="Editor view">
          {views.map((view) => (
            <button
              key={view.id}
              type="button"
              class="compositor-tab typst-view"
              title={view.title}
              aria-pressed={mode.value === view.id}
              onClick$={() => {
                if (view.id !== "write") session.value?.flushVisual();
                mode.value = view.id;
              }}
            >
              <Icon name={view.icon} size={17} />
              {view.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          class="tool-btn typst-tool-btn typst-split-toggle"
          title="Show typeset proof beside your manuscript or source"
          aria-label="Split"
          aria-pressed={split.value && mode.value !== "proof"}
          onClick$={() => {
            const enabled = split.value && mode.value !== "proof";
            split.value = !enabled;
            if (mode.value === "proof") mode.value = "write";
          }}
        >
          <Icon name="sidebar-right" size={17} /> <span>Split</span>
        </button>
        <RoomKeys />
        {state.pdfUrl && !state.error && (
          <a
            class="tool-btn typst-tool-btn editor-pdf-download"
            href={state.pdfUrl}
            download={`${props.folioName || "Untitled"}.pdf`}
            title={
              state.proofStale
                ? "Download previous PDF (proof is out of date)"
                : state.dirty
                  ? "Download draft PDF"
                  : "Download PDF"
            }
            aria-label={
              state.proofStale
                ? "Download previous PDF (proof is out of date)"
                : state.dirty
                  ? "Download draft PDF"
                  : "Download PDF"
            }
          >
            <Icon name="file-download" size={17} />{" "}
            <span class="typst-action-label">
              {state.proofStale ? "Previous PDF" : "PDF"}
            </span>
          </a>
        )}
        <div
          id="document-compositor"
          class="editor-compositor"
          role="group"
          aria-label="Compositor"
          hidden={!props.store.compositorOpen || props.store.zenMode}
          onKeyDown$={(event, element) => {
            if (event.key !== "Escape") return;
            event.preventDefault();
            event.stopPropagation();
            if (props.store.openPicker || props.store.showLayout) {
              props.store.openPicker = null;
              props.store.showLayout = false;
              element
                .querySelector<HTMLButtonElement>(
                  '[role="tab"][aria-selected="true"]',
                )
                ?.focus();
              return;
            }
            props.store.compositorOpen = false;
            saveEditorViewPreferences(localStorage, {
              zenMode: props.store.zenMode,
              compositorOpen: false,
            });
            element
              .closest(".typst-workspace")
              ?.querySelector<HTMLButtonElement>(".editor-compositor-toggle")
              ?.focus();
          }}
        >
          <Slot name="compositor" />
          {mode.value === "source" && (
            <TypstSourceRibbon
              canUndo={codeState.canUndo}
              canRedo={codeState.canRedo}
              codeReady={!!code.value}
              sessionReady={!!session.value}
              readOnly={props.readOnly}
              applying={state.applying}
              wrapping={wrapping.value}
              onCommand$={(command) => code.value?.command(command)}
              onInsert$={(snippet) => code.value?.insert(snippet)}
              onToggleWrap$={() => {
                wrapping.value = !wrapping.value;
                code.value?.setWrapping(wrapping.value);
              }}
              onSaveCopy$={saveSourceCopy}
            />
          )}
          {mode.value === "proof" && (
            <div class="typst-proof-tools" role="group" aria-label="Proof zoom">
              <span class="typst-pane-title">
                <Icon name="book-open" size={16} /> Typeset proof
              </span>
              <DesignChoice
                folioId={props.store.activeFolioId}
                layout={props.store.layout}
                kit={props.store.kit}
                readOnly={!!props.readOnly}
              />
              <button
                type="button"
                class="tool-btn typst-tool-btn"
                aria-label="Zoom out"
                disabled={zoom.value <= 50}
                onClick$={() => {
                  zoom.value = Math.max(50, zoom.value - 25);
                }}
              >
                <Icon name="section-divider" size={16} />
              </button>
              <span class="typst-zoom-value">{zoom.value}%</span>
              <button
                type="button"
                class="tool-btn typst-tool-btn"
                aria-label="Zoom in"
                disabled={zoom.value >= 200}
                onClick$={() => {
                  zoom.value = Math.min(200, zoom.value + 25);
                }}
              >
                <Icon name="add" size={16} />
              </button>
              <button
                type="button"
                class="tool-btn typst-tool-btn"
                onClick$={() => {
                  zoom.value = 100;
                }}
                title="Fit proof to available width"
              >
                <Icon name="fullscreen" size={16} /> Fit
              </button>
            </div>
          )}
        </div>
      </div>
      <Slot name="writing-tools" />
      {state.dirty && !state.conflict && (
        <div class="typst-draft-bar">
          <span class="typst-draft-message">
            <Icon name="edit" size={16} /> Source draft{" "}
            <span class="typst-draft-detail">
              {mode.value === "write" && !props.readOnly
                ? "· apply or discard to resume writing"
                : "· kept on this device"}
            </span>
          </span>
          <div class="typst-draft-actions">
            <button
              type="button"
              class="tool-btn typst-tool-btn"
              aria-label="Discard source changes"
              title="Discard source changes and restore the manuscript source"
              disabled={state.applying}
              onClick$={async () => {
                await session.value?.discard();
              }}
            >
              <Icon name="undo" size={16} /> Discard
            </button>
            <button
              type="button"
              class="tool-btn typst-tool-btn typst-apply"
              aria-label="Apply source"
              title="Apply source to manuscript (⌘/Ctrl Enter)"
              disabled={
                !!props.readOnly ||
                !session.value ||
                state.applying ||
                state.conflict
              }
              onClick$={async () => {
                await session.value?.apply();
              }}
            >
              <Icon name="check" size={16} />
              {state.applying ? "Applying…" : "Apply source"}
            </button>
          </div>
        </div>
      )}
      {state.conflict ? (
        <div class="typst-draft-bar typst-conflict" role="alert">
          <span class="typst-conflict-message">
            <Icon name="alert-triangle" size={16} />
            Manuscript updated elsewhere. Your draft is kept on this device.
          </span>
          <div class="typst-draft-actions">
            <button
              type="button"
              class="tool-btn typst-tool-btn"
              onClick$={saveSourceCopy}
            >
              <Icon name="code-file" size={16} /> Save source copy
            </button>
            <button
              type="button"
              class="tool-btn typst-tool-btn"
              aria-label="Discard source changes"
              title="Discard your draft and load the latest manuscript"
              disabled={state.applying}
              onClick$={async () => {
                await session.value?.discard();
              }}
            >
              <Icon name="undo" size={16} /> Discard draft
            </button>
          </div>
        </div>
      ) : state.error ? (
        <div class="typst-error" role="alert">
          <Icon name="alert-triangle" size={18} />
          <div>
            <strong>Check your source</strong>
            <p>{state.error}</p>
          </div>
        </div>
      ) : null}
      <div
        class={{
          "typst-panes": true,
          "typst-panes--split": split.value && mode.value !== "proof",
        }}
      >
        <div class="typst-writing" hidden={mode.value !== "write"}>
          <Slot />
        </div>
        <div class="typst-source" hidden={mode.value !== "source"}>
          <div class="typst-source-heading">
            <span
              class="typst-source-filename"
              title={`${props.folioName || "Untitled"}.typ`}
            >
              <Icon name="code-file" size={15} />
              {props.folioName || "Untitled"}.typ
            </span>
            <span>{props.readOnly ? "Read only" : "Typst"}</span>
          </div>
          <div ref={sourceMount} class="typst-source-editor" />
        </div>
        <div
          class={{ "typst-proof": true, "typst-split": mode.value !== "proof" }}
          hidden={mode.value !== "proof" && !split.value}
          aria-label="Typeset pages"
        >
          {mode.value !== "proof" && (
            <div class="typst-split-heading">
              <Icon name="book-open" size={15} /> Typeset proof
            </div>
          )}
          {!state.pages.length && (
            <div class="typst-proof-empty">
              <Icon name="book-open" size={32} />
              <p>
                {state.error
                  ? "Proof is waiting for valid source."
                  : "Preparing your typeset pages…"}
              </p>
            </div>
          )}
          <div
            class="typst-proof-pages"
            style={
              mode.value === "proof"
                ? {
                    width: `${zoom.value}%`,
                    maxWidth: `${(54 * zoom.value) / 100}rem`,
                  }
                : undefined
            }
          >
            {state.pages.map((page, index) => (
              <figure key={page} data-typst-page={index + 1}>
                <img
                  src={page}
                  width={800}
                  height={1130}
                  alt={`Typeset page ${index + 1}`}
                />
                <figcaption>
                  Page {index + 1} of {state.pages.length}
                </figcaption>
              </figure>
            ))}
          </div>
        </div>
      </div>
      <footer
        class="typst-statusbar editor-bottom-bar"
        aria-label="Manuscript status"
      >
        <span class="editor-word-count">
          {formatWordCount(props.store.meta.wordCount)} words
        </span>
        {!props.readOnly && (
          <ForecastLine
            folioId={props.store.activeFolioId}
            wordCount={props.store.meta.wordCount}
            zen={props.store.zenMode}
          />
        )}
        <select
          class="editor-page-navigation"
          aria-label="Go to page"
          value={String(pageTo.value)}
          disabled={!state.pages.length}
          onChange$={(_, element) => {
            pageTo.value = Number(element.value);
            if (pageTo.value) mode.value = "proof";
          }}
        >
          <option value="0">
            {state.pages.length
              ? `${state.pages.length} ${state.pages.length === 1 ? "page" : "pages"}`
              : "Pages"}
          </option>
          {state.pages.map((_, index) => (
            <option key={index} value={String(index + 1)}>
              {`Page ${index + 1} of ${state.pages.length}`}
            </option>
          ))}
        </select>
        {!props.readOnly && <FlowRibbon />}
        <span class="editor-last-saved">
          <LastSavedLine savedAt={props.store.lastSavedAt} />
        </span>
        {/* The running foot: the section being read, set again as the
            writer scrolls into the next one. Pressing it returns there. */}
        <span class="press-running-foot">
          {runningSection.value && (
            <button
              key={`${runningSection.value.index}:${runningSection.value.text}`}
              type="button"
              class="press-running-foot__slip"
              title="Back to this section's heading"
              aria-label={`Reading ${runningSection.value.text}. Back to its heading.`}
              onClick$={() => {
                const section = runningSection.value;
                if (section) jumpToSection(section.index);
              }}
            >
              <span aria-hidden="true">§</span>
              <span class="press-running-foot__text">
                {runningSection.value.text}
              </span>
            </button>
          )}
        </span>
        <button
          type="button"
          class="tool-btn editor-zen-toggle"
          aria-label="Toggle Zen mode"
          aria-pressed={props.store.zenMode}
          title="Toggle distraction-free writing"
          onClick$={() => setZenMode({ on: !props.store.zenMode })}
        >
          <Icon name="eye" size={15} />{" "}
          {props.store.zenMode ? "Writing focus" : "Zen"}
        </button>
        <span class="typst-status sr-only" role="status" aria-live="polite">
          <Icon
            name={
              state.error || state.conflict
                ? "alert-triangle"
                : state.pages.length
                  ? "file-check"
                  : "page"
            }
            size={14}
          />
          {state.status}
        </span>
        {mode.value === "source" && (
          <span class="typst-cursor" title={`${codeState.lines} lines`}>
            Ln {codeState.line}, Col {codeState.column}
          </span>
        )}
      </footer>
    </section>
  );
});
