import type { Editor } from "@tiptap/core";
import { Icon } from "../ui/icon";
import {
  collectInlineNotes,
  noteKey,
  openInlineNote,
  type ManuscriptNote,
} from "../editor/note-editing";
import { DetectedRecord, NoteRegister, SourceRecord } from "./source-register";
import { indexReferences } from "./manuscript-index";
import styles from "./source-register.css?inline";
import { DestinationTag } from "../ui/destination-tag";
import { aiConsequenceFor } from "../../utils/consequence";
import {
  component$,
  Slot,
  type Signal,
  type NoSerialize,
  type PropFunction,
  useStyles$,
  useSignal,
  useStore,
  useTask$,
  $,
  useVisibleTask$,
} from "@qwik.dev/core";
import { Link } from "@qwik.dev/router";
import type {
  AiSettings,
  CitationInsertionDetail,
  CitationInsertionResult,
  DetectedCitation,
  Folio,
} from "../../types";
import { detectCitations } from "../../utils/citations";
import {
  type BibEntry,
  type CitationStyle,
  buildBibEntryFromFormattedCitation,
  bibliographyForFolio,
  loadBibliographyForFolio,
  deleteBibEntry,
  formatCitation,
  footnoteCite,
  mergeBibEntry,
  upsertBibEntry,
} from "../../utils/bibliography";
import {
  RESEARCH_IDLE_COPY,
  RESEARCH_IDLE_LABEL,
  retryBackgroundResearch,
  retryResearchTarget,
  snapshot as researchSnapshot,
  type ResearchActivityEntry,
  type ResearchIdleReason,
  type ResearchProgressItem,
} from "../../utils/background-research";
import { REVEAL_QUOTE_EVENT } from "../../utils/quote-grounding";
import { targetKindLabel } from "../../utils/research-targets";
import { EditorialActivity } from "../ui/editorial-activity";
import {
  loadAiSettingsFromIdb,
  loadApparatusSettingsFromIdb,
  saveApparatusSettingsToIdb,
} from "../../utils/idb";
import {
  hasConfiguredAiProvider,
  runClientCitationFormat,
} from "../../utils/ai-client";

interface CitationsStore {
  citations: DetectedCitation[];
  notes: ManuscriptNote[];
  ready: boolean;
  dismissed: string[];
  bibliography: BibEntry[];
  style: CitationStyle;
  embedUrl: string | null;
  embedTitle: string;
  /** Live status from the background-research module. */
  research: {
    status: "idle" | "running" | "saving" | "error";
    phase: string;
    idleReason: ResearchIdleReason;
    passActive: boolean;
    lastQuery: string;
    lastQueryAt: number;
    savedThisSession: number;
    lastTickAt: number;
    error?: string;
    /** Who is doing the searching. */
    route?: { kind: string; label: string };
    /** Claims being researched right now (or the last pass). */
    progress: ResearchProgressItem[];
    /** Recently-settled claims, newest first. */
    activity: ResearchActivityEntry[];
  };
  /** The most recent background-saved entry, used for a transient toast. */
  lastBackgroundSave: { saved: number; query: string } | null;
  aiSettings: AiSettings | null;
  aiEnhanceCitations: boolean;
  autoInsertFootnotes: boolean;
  autoFormatting: boolean;
  /** Track which detected citations are being formatted/saved. */
  formattingIds: Record<string, boolean>;
  pendingInsertions: Record<string, boolean>;
  citationNotice: string | null;
  signalCollapsed: boolean;
  deepTraceCollapsed: boolean;
}

interface CitationsPanelProps {
  editor: NoSerialize<Editor> | null;
  requestedNote: Signal<ManuscriptNote | undefined>;
  onCoverClose$: PropFunction<() => void>;
  activeFolio?: Folio | null;
}

export const CitationsPanel = component$(
  ({
    editor,
    activeFolio,
    requestedNote,
    onCoverClose$,
  }: CitationsPanelProps) => {
    useStyles$(styles);
    const panel = useSignal<HTMLElement>();
    const store = useStore<CitationsStore>({
      citations: [],
      notes: [],
      ready: false,
      dismissed: [],
      bibliography: [],
      style: "mla",
      embedUrl: null,
      embedTitle: "",
      research: {
        status: "idle",
        phase: "idle",
        idleReason: "waiting",
        passActive: false,
        lastQuery: "",
        lastQueryAt: 0,
        savedThisSession: 0,
        lastTickAt: 0,
        progress: [],
        activity: [],
      },
      lastBackgroundSave: null,
      aiSettings: null,
      aiEnhanceCitations: false,
      autoInsertFootnotes: false,
      autoFormatting: false,
      formattingIds: {},
      pendingInsertions: {},
      citationNotice: null,
      signalCollapsed: true,
      deepTraceCollapsed: true,
    });

    const requestCitationInsertion = $(
      (entry: BibEntry, allowSelectionFallback = false) => {
        if (
          !editor?.isEditable ||
          editor.isDestroyed ||
          store.pendingInsertions[entry.id] ||
          collectInlineNotes(editor.state.doc).some(
            (note) => note.sourceId === entry.id,
          )
        )
          return;
        if (editor.view.dom.closest(".typst-writing[hidden]")) {
          store.citationNotice = "Switch to Write to add footnotes.";
          return;
        }
        store.pendingInsertions = {
          ...store.pendingInsertions,
          [entry.id]: true,
        };
        const detail: CitationInsertionDetail = {
          sourceId: entry.id,
          text: footnoteCite(entry, store.style),
          anchor: entry.target?.anchor,
          sourceUrl: entry.url || undefined,
          allowSelectionFallback,
        };
        window.dispatchEvent(
          new CustomEvent("twyne:insert-citation", { detail }),
        );
      },
    );

    const autoInsertEntries = $(async (entries: BibEntry[]) => {
      if (!store.autoInsertFootnotes || !activeFolio || !editor?.isEditable)
        return;
      const { links } = indexReferences(
        [],
        collectInlineNotes(editor.state.doc),
        entries,
      );
      for (const entry of entries) {
        if (
          entry.folioId !== activeFolio.id ||
          !entry.target?.anchor ||
          entry.support === "contradicts" ||
          links.has(entry.id) ||
          entry.citationInsertedAt
        ) {
          continue;
        }
        await requestCitationInsertion(entry, false);
      }
    });

    const autoFormatIfEnabled = $(async (citations: DetectedCitation[]) => {
      if (store.autoFormatting || !activeFolio || !store.aiEnhanceCitations) {
        return;
      }
      store.autoFormatting = true;
      try {
        const settings = await loadAiSettingsFromIdb();
        store.aiSettings = settings;
        if (!settings || !hasConfiguredAiProvider(settings)) return;
        const { isSaved } = indexReferences([], [], store.bibliography);
        const seen = new Set<string>();
        let all: BibEntry[] | null = null;
        for (const citation of citations.slice(0, 5)) {
          if (isSaved(citation) || seen.has(citation.text)) continue;
          const result = await runClientCitationFormat(
            {
              rawText: citation.text,
              style: store.style,
              context: activeFolio.name,
            },
            settings,
          );
          if (!result) continue;
          all = await mergeBibEntry(
            buildBibEntryFromFormattedCitation(
              citation,
              result,
              activeFolio.id,
            ),
          );
          seen.add(citation.text);
        }
        if (all)
          store.bibliography = bibliographyForFolio(all, activeFolio?.id);
      } finally {
        store.autoFormatting = false;
      }
    });

    const addToBibliography = $(async (citation: DetectedCitation) => {
      if (store.formattingIds[citation.id]) return;
      if (!activeFolio) return;
      store.formattingIds = { ...store.formattingIds, [citation.id]: true };
      try {
        const settings = await loadAiSettingsFromIdb();
        store.aiSettings = settings;
        if (settings && hasConfiguredAiProvider(settings)) {
          const result = await runClientCitationFormat(
            {
              rawText: citation.text,
              style: store.style,
              context: activeFolio.name,
            },
            settings,
          );
          if (result) {
            const all = await mergeBibEntry(
              buildBibEntryFromFormattedCitation(
                citation,
                result,
                activeFolio.id,
              ),
            );
            store.bibliography = bibliographyForFolio(all, activeFolio.id);
            return;
          }
        }
        const all = await mergeBibEntry(
          buildBibEntryFromFormattedCitation(
            citation,
            { title: citation.text, url: citation.lookupUrl },
            activeFolio.id,
          ),
        );
        store.bibliography = bibliographyForFolio(all, activeFolio.id);
      } finally {
        store.formattingIds = { ...store.formattingIds, [citation.id]: false };
      }
    });

    // The editor publishes complete snapshots, including empty scans. Offsets
    // can change as the writer types, so compare content for AI work.
    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(() => {
      const handler = (e: Event) => {
        const detail = (e as CustomEvent<DetectedCitation[]>).detail;
        const existing = new Set(store.citations.map((c) => c.text));
        store.citations = detail;
        const fresh = detail.filter((c) => !existing.has(c.text));
        if (fresh.length) void autoFormatIfEnabled(fresh);
      };
      const onNotes = (e: Event) => {
        store.notes = (e as CustomEvent<ManuscriptNote[]>).detail;
      };
      // A restored version uses setContent with emitUpdate disabled. Read it
      // locally without starting work for a folio that may be switching out.
      const onRestore = () => {
        if (editor && !editor.isDestroyed)
          store.citations = detectCitations(editor.getText());
      };
      window.addEventListener("twyne:load-folio", onRestore);
      window.addEventListener("twyne:citations", handler);
      window.addEventListener("twyne:manuscript-notes", onNotes);
      return () => {
        window.removeEventListener("twyne:load-folio", onRestore);
        window.removeEventListener("twyne:citations", handler);
        window.removeEventListener("twyne:manuscript-notes", onNotes);
      };
    });

    // Arriving from the sheet, unfold the linked record or focus the
    // writer's own note. The request also survives a cold board mount.
    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(({ track, cleanup }) => {
      const note = track(() => requestedNote.value);
      if (!track(() => store.ready) || !note || !editor || editor.isDestroyed)
        return;
      store.notes = collectInlineNotes(editor.state.doc);
      // During the opening transition the board has a width but is still
      // visibility:hidden. Wait for it to be focusable, including on mobile.
      let cancelled = false;
      const frame = requestAnimationFrame(async () => {
        const root = panel.value;
        const board = root?.closest(".editorial-overlay");
        if (!root || !board) return;
        await Promise.allSettled(
          board.getAnimations().map((animation) => animation.finished),
        );
        if (cancelled || !root.isConnected) return;
        const { links } = indexReferences([], [note], store.bibliography);
        const sourceId =
          note.sourceId || (links.size === 1 && links.keys().next().value);
        const source =
          sourceId &&
          root.querySelector<HTMLDetailsElement>(
            `[data-source-record="${CSS.escape(sourceId)}"] details`,
          );
        if (source) source.open = true;
        const row = source
          ? source.querySelector("summary")
          : root.querySelector<HTMLElement>(
              `[data-note-key="${noteKey(note)}"]`,
            );
        row?.focus({ preventScroll: true });
        row?.scrollIntoView({ block: "center" });
        requestedNote.value = undefined;
      });
      cleanup(() => {
        cancelled = true;
        cancelAnimationFrame(frame);
      });
    });

    // Confirm insertion before marking a bibliography source as cited. An
    // anchor may have been edited since research ran, and a failed lookup must
    // never silently drop the footnote at the current cursor.
    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(() => {
      const handler = (event: Event) => {
        const result = (event as CustomEvent<CitationInsertionResult>).detail;
        if (!result?.sourceId) return;
        const pending = { ...store.pendingInsertions };
        delete pending[result.sourceId];
        store.pendingInsertions = pending;

        if (!result.inserted) {
          store.citationNotice =
            result.reason === "anchor-not-found"
              ? "The claim has changed. Select its current wording, then cite again."
              : "Select the passage this source supports, then cite again.";
          return;
        }

        const entry = store.bibliography.find(
          (candidate) => candidate.id === result.sourceId,
        );
        if (!entry) return;
        if (editor && !editor.isDestroyed)
          store.notes = collectInlineNotes(editor.state.doc);
        const updated = { ...entry, citationInsertedAt: Date.now() };
        void upsertBibEntry(updated).then((all) => {
          store.bibliography = bibliographyForFolio(all, activeFolio?.id);
        });
        store.citationNotice = null;
      };
      window.addEventListener("twyne:citation-inserted", handler);
      return () =>
        window.removeEventListener("twyne:citation-inserted", handler);
    });

    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(async () => {
      const [bibliography, apparatusSettings, aiSettings] = await Promise.all([
        loadBibliographyForFolio(activeFolio?.id),
        loadApparatusSettingsFromIdb(),
        loadAiSettingsFromIdb(),
      ]);
      store.bibliography = bibliography;
      store.style = apparatusSettings.defaultCitationStyle;
      store.aiEnhanceCitations = apparatusSettings.aiEnhanceCitations;
      store.autoInsertFootnotes = apparatusSettings.autoInsertFootnotes;
      store.aiSettings = aiSettings;
      if (!editor || editor.isDestroyed) return;
      store.notes = collectInlineNotes(editor.state.doc);
      store.citations = detectCitations(editor.getText());
      store.ready = true;
      if (store.citations.length) await autoFormatIfEnabled(store.citations);
      await autoInsertEntries(bibliography);
    });

    // Background-research status: render the live state from the
    // module-level watcher. Updates whenever twyne:background-research
    // or twyne:background-sources fires.
    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(() => {
      const pull = () => {
        const s = researchSnapshot();
        store.research = {
          status: s.status as CitationsStore["research"]["status"],
          phase: s.phase,
          idleReason: s.idleReason,
          passActive: s.passActive,
          lastQuery: s.lastQuery,
          lastQueryAt: s.lastQueryAt,
          savedThisSession: s.savedThisSession,
          lastTickAt: s.lastTickAt,
          error: s.error,
          route: s.route,
          progress: s.progress,
          activity: s.activity,
        };
      };
      const onSources = (e: Event) => {
        const detail = (e as CustomEvent).detail as {
          saved: number;
          query: string;
        };
        if (detail.saved > 0) {
          store.lastBackgroundSave = detail;
          // Drop the toast after a few seconds.
          setTimeout(() => {
            if (store.lastBackgroundSave === detail) {
              store.lastBackgroundSave = null;
            }
          }, 6_000);
        }
        // Refresh the bibliography so newly-saved entries show up.
        void loadBibliographyForFolio(activeFolio?.id).then((entries) => {
          store.bibliography = entries;
          void autoInsertEntries(entries);
        });
      };
      pull();
      window.addEventListener("twyne:background-research", pull);
      window.addEventListener("twyne:background-sources", onSources);
      return () => {
        window.removeEventListener("twyne:background-research", pull);
        window.removeEventListener("twyne:background-sources", onSources);
      };
    });

    const scanNow = $(() => {
      if (!editor || editor.isDestroyed) return;
      store.dismissed = [];
      store.notes = collectInlineNotes(editor.state.doc);
      store.citations = detectCitations(editor.getText());
    });

    const showNote = $(async (note: ManuscriptNote) => {
      if (!editor || editor.isDestroyed) return;
      if (editor.view.dom.closest(".typst-writing[hidden]")) {
        store.citationNotice = "Switch to Write to open notes.";
        return;
      }
      store.citationNotice = null;
      if (
        panel.value?.closest(".editorial-overlay--wide") ||
        window.matchMedia("(max-width: 720px)").matches
      ) {
        await onCoverClose$();
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => resolve()),
        );
      }
      if (!openInlineNote(editor, note)) {
        store.citationNotice = "The notes changed. Try the updated number.";
      }
    });

    const dropEntry = $(async (id: string) => {
      const all = await deleteBibEntry(id, activeFolio?.id);
      store.bibliography = bibliographyForFolio(all, activeFolio?.id);
    });

    const citeInDraft = $((entry: BibEntry) =>
      requestCitationInsertion(entry, true),
    );

    const openEmbed = $((entry: BibEntry) => {
      store.embedUrl = entry.url;
      store.embedTitle = entry.title;
    });

    const closeEmbed = $(() => {
      store.embedUrl = null;
    });

    const register = indexReferences(
      store.citations,
      store.notes,
      store.bibliography,
    );
    const detected = register.detected.filter(
      (c) => !store.dismissed.includes(c.text),
    );
    const backgroundCount = store.bibliography.filter(
      (entry) => entry.provenance === "background",
    ).length;
    const hasResearchErrors =
      store.research.status === "error" ||
      store.research.progress.some((p) => p.status === "error");
    const researchError =
      store.research.error ||
      store.research.progress.find((item) => item.status === "error")?.error;
    const activeSearchCount = store.research.progress.filter(
      (item) => item.status === "searching" || item.status === "queued",
    ).length;

    return (
      <section ref={panel} class="source-panel" aria-label="Apparatus">
        <header class="source-toolbar">
          <h2 class="source-heading">
            Sources <span>{store.bibliography.length}</span>
          </h2>
          <div class="source-keys">
            <select
              class="focus-ring"
              aria-label="Citation style"
              title="Citation style for new notes"
              value={store.style}
              onChange$={async (_, el) => {
                const style = el.value as CitationStyle;
                store.style = style;
                const settings = await loadApparatusSettingsFromIdb();
                await saveApparatusSettingsToIdb({
                  ...settings,
                  defaultCitationStyle: style,
                });
              }}
            >
              <option value="mla">MLA</option>
              <option value="apa">APA</option>
              <option value="chicago">Chicago</option>
            </select>
            <button
              type="button"
              class="focus-ring source-auto"
              aria-pressed={store.autoInsertFootnotes}
              disabled={!store.ready || !editor?.isEditable}
              title="Automatically insert researched sources as footnotes"
              aria-label="Automatically insert researched sources as footnotes"
              onClick$={async () => {
                const next = !store.autoInsertFootnotes;
                store.autoInsertFootnotes = next;
                const settings = await loadApparatusSettingsFromIdb();
                await saveApparatusSettingsToIdb({
                  ...settings,
                  autoInsertFootnotes: next,
                });
                if (next) await autoInsertEntries(store.bibliography);
              }}
            >
              † Auto
            </button>
            <button
              type="button"
              class="focus-ring"
              onClick$={scanNow}
              title="Re-scan manuscript"
              aria-label="Re-scan manuscript"
            >
              <Icon name="refresh" size={15} />
            </button>
            <Link
              href="/apparatus/"
              class="focus-ring"
              onClick$={() =>
                window.dispatchEvent(new Event("twyne:flush-manuscript"))
              }
              title="Full Apparatus"
              aria-label="Full Apparatus"
            >
              <Icon name="fullscreen" size={15} />
            </Link>
          </div>
        </header>
        {store.citationNotice && (
          <p class="source-notice" role="status">
            {store.citationNotice}
          </p>
        )}

        <div class="source-scroll">
          <div class="source-columns">
            {store.bibliography.length > 0 && (
              <div class="source-group">
                {store.bibliography.map((entry) => (
                  <SourceRecord
                    key={entry.id}
                    entry={entry}
                    citation={formatCitation(entry, store.style)}
                    cited={register.isCited(entry)}
                    note={register.links.get(entry.id)}
                    placing={store.pendingInsertions[entry.id]}
                    onCite$={editor?.isEditable ? citeInDraft : undefined}
                    onNote$={showNote}
                    onOpen$={openEmbed}
                    onDrop$={dropEntry}
                  />
                ))}
              </div>
            )}
            {(store.notes.length > 0 || detected.length > 0) && (
              <div class="source-section">
                {store.notes.length > 0 && (
                  <NoteRegister
                    notes={store.notes}
                    bibliography={store.bibliography}
                    folioId={activeFolio?.id ?? ""}
                    onNote$={showNote}
                  />
                )}
                {detected.length > 0 && (
                  <section class="source-group">
                    <h2 class="source-heading">
                      Detected in the manuscript <span>{detected.length}</span>
                    </h2>
                    {detected.map((c) => (
                      <DetectedRecord
                        key={c.id}
                        citation={c}
                        isAdded={register.isSaved(c)}
                        isFormatting={!!store.formattingIds[c.id]}
                        hasAi={hasConfiguredAiProvider(store.aiSettings)}
                        onAdd$={addToBibliography}
                        onDismiss$={() => {
                          store.dismissed = [...store.dismissed, c.text];
                        }}
                      />
                    ))}
                  </section>
                )}
              </div>
            )}
          </div>
          {store.ready &&
            !store.bibliography.length &&
            !detected.length &&
            !store.notes.length && (
              <div class="source-empty">
                <Icon name="book-open" size={24} />
                <p>Link a source or add a footnote in the draft.</p>
                <span>
                  URLs, DOIs, ISBNs and author–year citations appear here.
                </span>
              </div>
            )}
        </div>
        <div class="source-research">
          {/* Signal Desk: the calm overview. The exact calls remain one level
            down in Deep Trace so an active search is legible at a glance. */}
          <section class="apparatus-monitor-card apparatus-signal-desk">
            <header class="apparatus-monitor-card__head">
              <div class="flex min-w-0 items-center gap-2.5">
                {!hasResearchErrors && store.research.passActive ? (
                  <EditorialActivity
                    iconOnly
                    kind={
                      store.research.phase === "saving"
                        ? "saving"
                        : store.research.phase === "searching"
                          ? "searching"
                          : "reading"
                    }
                    label="Research in progress"
                  />
                ) : (
                  <span
                    class={[
                      "apparatus-status-dot",
                      { "animate-pulse": store.research.passActive },
                    ]}
                    style={{
                      background: hasResearchErrors
                        ? "var(--color-vermilion)"
                        : store.research.phase === "saving"
                          ? "var(--color-cobalt)"
                          : store.research.passActive
                            ? "var(--color-mustard)"
                            : "var(--color-accent-green)",
                    }}
                    aria-hidden="true"
                  />
                )}
                <div class="min-w-0">
                  <p class="dept-label">Signal</p>
                  <p
                    class="apparatus-monitor-card__summary"
                    title={hasResearchErrors ? researchError : undefined}
                  >
                    {hasResearchErrors &&
                      (researchError || "Research needs attention")}
                    {!hasResearchErrors &&
                      store.research.phase === "extracting" &&
                      "Reading draft"}
                    {!hasResearchErrors &&
                      store.research.phase === "searching" &&
                      `${activeSearchCount} search${activeSearchCount === 1 ? "" : "es"}`}
                    {!hasResearchErrors &&
                      store.research.phase === "saving" &&
                      "Saving source"}
                    {!hasResearchErrors &&
                      store.research.status === "idle" &&
                      (backgroundCount > 0
                        ? `${backgroundCount} source${backgroundCount === 1 ? "" : "s"} found by the Room`
                        : RESEARCH_IDLE_LABEL[store.research.idleReason])}
                  </p>
                  {!store.signalCollapsed && store.research.route && (
                    <p
                      class="panel-meta truncate"
                      data-research-route={store.research.route.kind}
                      title={store.research.route.label}
                    >
                      {store.research.route.label}
                    </p>
                  )}
                </div>
              </div>
              <div class="flex items-center gap-1.5">
                {hasResearchErrors && (
                  <button
                    type="button"
                    onClick$={() => retryBackgroundResearch()}
                    class="apparatus-retry"
                    title="Re-run the research pass against the current draft."
                  >
                    ↻ retry pass{" "}
                    <DestinationTag
                      to={aiConsequenceFor(store.aiSettings)}
                      quiet
                    />
                  </button>
                )}
                <button
                  type="button"
                  class="apparatus-disclosure-toggle focus-ring"
                  onClick$={() => {
                    store.signalCollapsed = !store.signalCollapsed;
                  }}
                  aria-expanded={!store.signalCollapsed}
                  aria-label={
                    store.signalCollapsed
                      ? "Expand Signal Desk"
                      : "Collapse Signal Desk"
                  }
                >
                  {store.signalCollapsed ? "▸" : "▾"}
                </button>
              </div>
            </header>
            {!store.signalCollapsed && store.research.status === "idle" && (
              <p class="source-idle">
                {RESEARCH_IDLE_COPY[store.research.idleReason]}
              </p>
            )}
            {!store.signalCollapsed && store.research.lastQuery && (
              <p
                class="apparatus-monitor-card__query"
                title={store.research.lastQuery}
              >
                {store.research.lastQuery}
              </p>
            )}
          </section>

          {/* Live claims: what the watcher decided needs a source, and how
            each one is resolving. Streams as the pass runs. */}
          {store.research.progress.length > 0 && (
            <section class="apparatus-monitor-card apparatus-deep-trace">
              <header class="apparatus-monitor-card__head">
                <p class="dept-label">
                  Deep trace · {store.research.progress.length}
                </p>
                <button
                  type="button"
                  class="apparatus-disclosure-toggle focus-ring"
                  onClick$={() => {
                    store.deepTraceCollapsed = !store.deepTraceCollapsed;
                  }}
                  aria-expanded={!store.deepTraceCollapsed}
                  aria-label={
                    store.deepTraceCollapsed
                      ? "Expand Deep Trace"
                      : "Collapse Deep Trace"
                  }
                >
                  {store.deepTraceCollapsed ? "▸" : "▾"}
                </button>
              </header>
              {!store.deepTraceCollapsed && (
                <ul class="apparatus-trace-list">
                  {store.research.progress.map((item) => {
                    const dot =
                      item.status === "searching"
                        ? {
                            background: "var(--color-cobalt)",
                          }
                        : item.status === "found"
                          ? { background: "var(--color-accent-green)" }
                          : item.status === "contradicted"
                            ? { background: "var(--color-vermilion)" }
                            : item.status === "missed"
                              ? { background: "var(--color-ink-muted)" }
                              : { background: "var(--color-paper-3)" };
                    return (
                      <TraceItem key={item.key} status={item.status}>
                        <details
                          open={
                            item.status === "searching" ||
                            item.status === "error"
                          }
                        >
                          <summary>
                            <span
                              class={[
                                "apparatus-status-dot",
                                {
                                  "room-trace-reading":
                                    item.status === "searching",
                                },
                              ]}
                              data-ambient={
                                item.status === "searching" ? "" : undefined
                              }
                              style={dot}
                              aria-hidden="true"
                            />
                            <span class="apparatus-trace-list__claim">
                              <strong>{targetKindLabel(item.kind)}</strong>“
                              {item.anchor.slice(0, 90)}
                              {item.anchor.length > 90 ? "…" : ""}”
                            </span>
                            <span
                              class={`apparatus-trace-list__state apparatus-trace-list__state--${item.status}`}
                            >
                              {item.status === "searching"
                                ? (item.step ?? "searching")
                                : item.status === "found"
                                  ? `${item.count ?? 0} support${item.count === 1 ? "s" : ""}`
                                  : item.status === "contradicted"
                                    ? "contradicted"
                                    : item.status === "missed"
                                      ? "unsourced"
                                      : item.status === "error"
                                        ? "failed"
                                        : "queued"}
                            </span>
                          </summary>
                          <div class="apparatus-trace-list__detail">
                            <p>
                              <span>What this means</span>
                              {item.status === "found"
                                ? `${item.count ?? 0} source${item.count === 1 ? " says" : "s say"} what this claim says, in the passage shown on the source.${item.contradicted ? ` ${item.contradicted} other${item.contradicted === 1 ? " says" : "s say"} otherwise.` : ""}`
                                : item.status === "contradicted"
                                  ? `No source backed this claim, and ${item.contradicted ?? 1} says otherwise. Read it before you keep this wording.`
                                  : item.status === "missed"
                                    ? `Searched ${item.searches ?? 1} way${item.searches === 1 ? "" : "s"}${item.read ? ` and read ${item.read} page${item.read === 1 ? "" : "s"}` : ""}; nothing said what this claim says. It may need softer wording, or a source you add yourself.`
                                    : item.status === "error"
                                      ? "The search did not run to the end. This is a failure, not an empty result. Retry it."
                                      : "Not settled yet."}
                            </p>
                            <button
                              type="button"
                              class="apparatus-retry"
                              onClick$={() =>
                                window.dispatchEvent(
                                  new CustomEvent(REVEAL_QUOTE_EVENT, {
                                    detail: { quote: item.anchor, context: "" },
                                  }),
                                )
                              }
                              title="Show this claim in the manuscript"
                            >
                              Go to the claim
                            </button>
                            <p>
                              <span>Exact query</span>
                              {item.query}
                            </p>
                            {item.error && (
                              <p class="apparatus-trace-list__error">
                                <span>Error</span>
                                {item.error}
                              </p>
                            )}
                            {item.status === "error" && (
                              <button
                                type="button"
                                onClick$={() => retryResearchTarget(item.key)}
                                class="apparatus-retry"
                                title="Retry this claim only."
                              >
                                ↻ retry this search{" "}
                                <DestinationTag
                                  to={aiConsequenceFor(store.aiSettings)}
                                  quiet
                                />
                              </button>
                            )}
                          </div>
                        </details>
                      </TraceItem>
                    );
                  })}
                </ul>
              )}
            </section>
          )}

          {/* Transient toast when background agents save new sources */}
          {store.lastBackgroundSave && (
            <div
              class="mx-3 mt-3 px-3 py-2 border"
              style={{
                borderColor: "var(--color-mustard)",
                background: "rgba(212, 160, 23, 0.08)",
                borderRadius: "2px",
              }}
              role="status"
            >
              <p
                class="truncate text-[0.65rem] text-[var(--color-ink)]"
                style={{ fontFamily: "var(--font-typewriter)" }}
                title={store.lastBackgroundSave.query}
              >
                Saved {store.lastBackgroundSave.saved} ·{" "}
                {store.lastBackgroundSave.query}
              </p>
            </div>
          )}
        </div>

        {/* Embed overlay */}
        {store.embedUrl && (
          <div
            class="fixed inset-0 z-50 flex items-center justify-center p-6"
            style="background: rgba(20, 16, 10, 0.55);"
            role="dialog"
            aria-label={`Preview: ${store.embedTitle}`}
            onClick$={closeEmbed}
          >
            <div
              class="bg-[var(--color-paper)] border border-[var(--color-paper-3)] w-full max-w-3xl max-h-[85vh] flex flex-col"
              style="border-radius: 2px;"
              stoppropagation:click
            >
              <div class="px-5 py-3 border-b border-[var(--color-paper-3)] flex items-center justify-between gap-3">
                <div class="min-w-0">
                  <p
                    class="text-sm text-[var(--color-ink)] truncate"
                    style={{
                      fontFamily: "var(--font-display)",
                      fontWeight: 600,
                    }}
                  >
                    {store.embedTitle}
                  </p>
                  <p
                    class="text-[0.6rem] text-[var(--color-ink-muted)] truncate"
                    style={{ fontFamily: "var(--font-mono)" }}
                  >
                    {store.embedUrl}
                  </p>
                </div>
                <div class="flex items-center gap-2">
                  <a
                    href={store.embedUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    class="text-[0.65rem] tracking-[0.15em] uppercase text-[var(--color-ink-muted)] hover:text-[var(--color-accent)]"
                    style="font-family: var(--font-typewriter);"
                  >
                    Open ↗
                  </a>
                  <button
                    onClick$={closeEmbed}
                    class="text-[0.65rem] tracking-[0.15em] uppercase text-[var(--color-ink-muted)] hover:text-[var(--color-vermilion)]"
                    style="font-family: var(--font-typewriter);"
                  >
                    ✕
                  </button>
                </div>
              </div>
              <div class="flex-1 overflow-auto p-5">
                <iframe
                  src={store.embedUrl}
                  title={store.embedTitle}
                  class="w-full h-[60vh] border border-[var(--color-paper-3)]"
                  sandbox="allow-scripts allow-same-origin allow-popups"
                />
              </div>
            </div>
          </div>
        )}
      </section>
    );
  },
);

/** A restored found item is already filed; only a status transition flashes. */
const TraceItem = component$<{ status: ResearchProgressItem["status"] }>(
  (props) => {
    const previous = useSignal(props.status);
    const fresh = useSignal(false);
    useTask$(({ track }) => {
      const status = track(() => props.status);
      fresh.value = status === "found" && previous.value !== "found";
      previous.value = status;
    });
    return (
      <li class={{ "room-trace-found": fresh.value }}>
        <Slot />
      </li>
    );
  },
);
