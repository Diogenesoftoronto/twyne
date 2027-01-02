import { AccountKnowledge } from "../../components/knowledge/account-knowledge";
import {
  component$,
  useStore,
  useStylesScoped$,
  useStyles$,
  useVisibleTask$,
  useSignal,
  $,
} from "@qwik.dev/core";
import { Link, type DocumentHead } from "@qwik.dev/router";
import type { DetectedCitation, Folio } from "../../types";
import { Icon } from "../../components/ui/icon";
import {
  DetectedRecord,
  NoteRegister,
  SourceRecord,
} from "../../components/citations/source-register";
import {
  indexReferences,
  readManuscript,
} from "../../components/citations/manuscript-index";
import type { ManuscriptNote } from "../../components/editor/note-editing";
import styles from "../../components/citations/source-register.css?inline";
import {
  type BibEntry,
  type CitationStyle,
  bibliographyForFolio,
  loadBibliographyForFolio,
  deleteBibEntry,
  formatCitation,
  buildBibEntryFromFormattedCitation,
  mergeBibEntry,
} from "../../utils/bibliography";
import {
  loadApparatusSettingsFromIdb,
  loadActiveFolioIdFromIdb,
  loadFoliosFromIdb,
  loadFolioContentFromIdb,
  saveApparatusSettingsToIdb,
} from "../../utils/idb";
import {
  formatResearchTime,
  RESEARCH_IDLE_COPY,
  retryBackgroundResearch,
  retryResearchTarget,
  snapshot as researchSnapshot,
  type ResearchActivityEntry,
  type ResearchIdleReason,
  type ResearchProgressItem,
} from "../../utils/background-research";
import {
  researchDiagnosticsReport,
  researchFailureDetails,
  researchRecoveryLabel,
  type ResearchFailure,
} from "../../utils/research-failure";
import { targetKindLabel } from "../../utils/research-targets";
import type { McpResourceInfo } from "../../utils/mcp-client";
import {
  listMcpDocuments,
  mcpConvexClient,
  readMcpResource,
} from "../../utils/mcp-research";
import {
  hasConfiguredAiProvider,
  runClientCitationFormat,
  runClientSourceSummarize,
  runClientMissingSourceDetect,
} from "../../utils/ai-client";
import { loadAiSettingsFromIdb } from "../../utils/idb";
import type { AiSettings, SourceSummarizeResult } from "../../types";

interface ApparatusStore {
  bibliography: BibEntry[];
  citations: DetectedCitation[];
  notes: ManuscriptNote[];
  style: CitationStyle;
  activeFolio: Folio | null;
  embedUrl: string | null;
  embedTitle: string;
  embedMarkdown: string | null;
  embedProvider: string | null;
  embedLoading: boolean;
  research: {
    status: "idle" | "running" | "saving" | "error";
    phase: string;
    idleReason?: ResearchIdleReason;
    passActive: boolean;
    lastQuery: string;
    lastQueryAt: number;
    savedThisSession: number;
    lastTickAt: number;
    provider?: string;
    /** Who is doing the searching. */
    route?: { kind: string; label: string };
    error?: string;
    failure?: ResearchFailure;
    signedIn?: boolean;
    progress: ResearchProgressItem[];
    activity: ResearchActivityEntry[];
  };
  showResearchLog: boolean;
  /* ── AI-enhanced apparatus ─────────────────────────────────── */
  aiSettings: AiSettings | null;
  aiLoading: Record<string, boolean>;
  aiSummaries: Record<string, SourceSummarizeResult>;
  aiEnhanceCitations: boolean;
  flagMissingSources: boolean;
  aiMissingSources: {
    claims: Array<{
      claim: string;
      reason: string;
      suggestedQuery: string;
    }>;
    provider: string;
  } | null;
  aiScanningMissing: boolean;
  /** Documents exposed by the writer's MCP servers, listed but not read. */
  mcpDocuments: Array<{ server: string; resource: McpResourceInfo }>;
}

const STYLE_OPTIONS: ReadonlyArray<{ value: CitationStyle; label: string }> = [
  { value: "mla", label: "MLA" },
  { value: "apa", label: "APA" },
  { value: "chicago", label: "Chicago" },
];

/** Where each recovery leads; retry and copy are handled in the card. */
const RECOVERY_HREF: Partial<Record<ResearchFailure["recovery"], string>> = {
  sign_in: "/signin/?returnTo=%2Fapparatus%2F",
  add_credit: "https://id.notorganic.info/?view=usage",
  open_settings: "/settings/#research",
};

/**
 * A research failure as the writer meets it: what happened, the one action
 * that fixes it, and the details a developer or support needs.
 */
const ResearchFailureCard = component$(
  (props: { failure: ResearchFailure; report: string }) => {
    const copied = useSignal(false);
    const f = props.failure;
    const label = researchRecoveryLabel(f.recovery);
    const href = RECOVERY_HREF[f.recovery];
    const copy = $(async () => {
      try {
        await navigator.clipboard.writeText(props.report);
        copied.value = true;
        setTimeout(() => (copied.value = false), 2000);
      } catch {
        /* clipboard blocked; the text is visible in the details */
      }
    });
    return (
      <div
        class="mt-3 border-l-2 border-[var(--color-vermilion)] pl-3"
        role="alert"
        data-research-failure={f.code ?? f.stage}
      >
        <p class="text-sm text-[var(--color-ink)]">{f.message}</p>
        <div
          class="mt-2 flex flex-wrap items-center gap-3"
          style={{ fontFamily: "var(--font-typewriter)" }}
        >
          {label &&
            (href ? (
              <a
                href={href}
                class="text-[0.65rem] tracking-[0.12em] uppercase border border-[var(--color-vermilion)] text-[var(--color-vermilion)] px-2 py-0.5"
                {...(href.startsWith("http")
                  ? { target: "_blank", rel: "noopener" }
                  : {})}
              >
                {label}
              </a>
            ) : (
              <button
                type="button"
                onClick$={() =>
                  f.recovery === "contact_support"
                    ? copy()
                    : retryBackgroundResearch()
                }
                class="text-[0.65rem] tracking-[0.12em] uppercase border border-[var(--color-vermilion)] text-[var(--color-vermilion)] px-2 py-0.5"
              >
                {label}
              </button>
            ))}
          {f.recovery !== "retry" && f.retryable && (
            <button
              type="button"
              onClick$={() => retryBackgroundResearch()}
              class="text-[0.65rem] tracking-[0.12em] uppercase text-[var(--color-ink-muted)]"
            >
              Try again now
            </button>
          )}
        </div>
        <details class="mt-2">
          <summary
            class="cursor-pointer text-[0.65rem] tracking-[0.12em] uppercase text-[var(--color-ink-muted)]"
            style={{ fontFamily: "var(--font-typewriter)" }}
          >
            What happened
          </summary>
          <pre
            class="mt-1 whitespace-pre-wrap text-[0.65rem] text-[var(--color-ink-muted)]"
            style={{ fontFamily: "var(--font-typewriter)" }}
          >
            {researchFailureDetails(f).join("\n")}
          </pre>
          <button
            type="button"
            onClick$={copy}
            class="mt-1 text-[0.65rem] underline text-[var(--color-ink-muted)]"
          >
            {copied.value ? "Copied" : "Copy diagnostics"}
          </button>
        </details>
      </div>
    );
  },
);

export default component$(() => {
  const store = useStore<ApparatusStore>({
    bibliography: [],
    citations: [],
    notes: [],
    style: "mla",
    activeFolio: null,
    embedUrl: null,
    embedTitle: "",
    embedMarkdown: null,
    embedProvider: null,
    embedLoading: false,
    research: {
      status: "idle",
      phase: "idle",
      passActive: false,
      lastQuery: "",
      lastQueryAt: 0,
      savedThisSession: 0,
      lastTickAt: 0,
      progress: [],
      activity: [],
    },
    showResearchLog: false,
    aiSettings: null,
    aiLoading: {},
    aiSummaries: {},
    aiEnhanceCitations: false,
    flagMissingSources: false,
    aiMissingSources: null,
    aiScanningMissing: false,
    mcpDocuments: [],
  });

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(async () => {
    const apparatusSettings = await loadApparatusSettingsFromIdb();
    store.style = apparatusSettings.defaultCitationStyle;
    store.aiEnhanceCitations = apparatusSettings.aiEnhanceCitations;
    store.flagMissingSources = apparatusSettings.flagMissingSources;
    const folios = await loadFoliosFromIdb();
    const activeFolioId = await loadActiveFolioIdFromIdb();
    store.activeFolio =
      folios.find((folio) => folio.id === activeFolioId) ?? folios[0] ?? null;
    store.bibliography = await loadBibliographyForFolio(store.activeFolio?.id);
    if (store.activeFolio) {
      const html = await loadFolioContentFromIdb(store.activeFolio.id);
      const { notes, citations } = readManuscript(html);
      store.citations = citations;
      store.notes = notes;
    }
    store.aiSettings = await loadAiSettingsFromIdb();

    // Knowledge bases are listed, not read: listing is one round trip per
    // server, while reading every document on page load would not be.
    if (apparatusSettings.mcpServers.some((s) => s.enabled && s.useResources)) {
      try {
        store.mcpDocuments = await listMcpDocuments(
          apparatusSettings,
          mcpConvexClient(),
        );
      } catch {
        // An unreachable server is reported in Settings, not here.
      }
    }

    if (store.aiEnhanceCitations && store.activeFolio) {
      for (const citation of store.citations) {
        const settings = await loadAiSettingsFromIdb();
        store.aiSettings = settings;
        if (!settings || !hasConfiguredAiProvider(settings)) break;
        if (indexReferences([], [], store.bibliography).isSaved(citation)) continue;
        const result = await runClientCitationFormat(
          {
            rawText: citation.text,
            style: store.style,
            context: store.activeFolio.name,
          },
          settings,
        );
        if (!result) continue;
        const all = await mergeBibEntry(
          buildBibEntryFromFormattedCitation(
            citation,
            result,
            store.activeFolio.id,
          ),
        );
        store.bibliography = bibliographyForFolio(all, store.activeFolio?.id);
      }
    }
  });

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(() => {
    const pull = () => {
      const s = researchSnapshot();
      store.research = {
        status: s.status as ApparatusStore["research"]["status"],
        phase: s.phase,
        idleReason: s.idleReason,
        passActive: s.passActive,
        lastQuery: s.lastQuery,
        lastQueryAt: s.lastQueryAt,
        savedThisSession: s.savedThisSession,
        lastTickAt: s.lastTickAt,
        provider: s.provider,
        route: s.route,
        error: s.error,
        failure: s.failure,
        signedIn: s.signedIn,
        progress: s.progress,
        activity: s.activity,
      };
    };
    const onSources = () => {
      void loadBibliographyForFolio(store.activeFolio?.id).then((entries) => {
        store.bibliography = entries;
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

  useStyles$(styles);
  useStylesScoped$(`
    .card {
      border: 1px solid var(--color-paper-3);
      background: var(--color-paper);
      border-radius: 4px;
    }
    .row {
      padding: 0.85rem 1rem;
      border-bottom: 1px dashed var(--color-paper-3);
    }
    .row:last-child { border-bottom: none; }
    .empty {
      padding: 2rem 1rem;
      text-align: center;
      color: var(--color-ink-muted);
    }
    .status-dot {
      display: inline-block; width: 0.5rem; height: 0.5rem; border-radius: 999px;
    }
  `);

  const setStyle = $(async (s: CitationStyle) => {
    store.style = s;
    const current = await loadApparatusSettingsFromIdb();
    await saveApparatusSettingsToIdb({
      ...current,
      defaultCitationStyle: s,
    });
  });

  const dropEntry = $(async (id: string) => {
    const all = await deleteBibEntry(id, store.activeFolio?.id);
    store.bibliography = bibliographyForFolio(all, store.activeFolio?.id);
  });

  const openEmbed = $(async (entry: BibEntry) => {
    store.embedUrl = entry.url;
    store.embedTitle = entry.title;
    store.embedMarkdown = null;
    store.embedProvider = null;
    store.embedLoading = true;
    // The Convex action lives in convex/research; the background-research
    // module is the single source of truth for the embed markdown. For now
    // we show the iframe and let the writer click "Open ↗" for the live
    // preview. The background watcher will refresh the panel once data
    // arrives.
    store.embedProvider = "iframe";
    store.embedLoading = false;
  });

  const closeEmbed = $(() => {
    store.embedUrl = null;
    store.embedMarkdown = null;
    store.embedProvider = null;
  });

  /**
   * Read one MCP document into the existing source overlay.
   *
   * The overlay is built around a url, and a resource uri is not one (it may be
   * `file://`, `notes://`, anything the server chose), so the markdown is set
   * directly and the iframe path is skipped.
   */
  const openMcpDocument = $(async (uri: string) => {
    const settings = await loadApparatusSettingsFromIdb();
    store.embedUrl = uri;
    store.embedTitle = uri;
    store.embedMarkdown = null;
    store.embedProvider = "mcp";
    store.embedLoading = true;
    try {
      const doc = await readMcpResource(uri, settings, mcpConvexClient());
      if (doc) {
        store.embedTitle = doc.title;
        store.embedMarkdown = doc.text;
      } else {
        store.embedMarkdown = "That document could not be read.";
      }
    } catch (error) {
      store.embedMarkdown =
        error instanceof Error ? error.message : String(error);
    } finally {
      store.embedLoading = false;
    }
  });

  const copied = useSignal(false);
  const copyAll = $(async () => {
    const text = store.bibliography
      .map((b) => formatCitation(b, store.style))
      .join("\n\n");
    try {
      await navigator.clipboard.writeText(text);
      copied.value = true;
      setTimeout(() => (copied.value = false), 2000);
    } catch {
      /* ignore */
    }
  });

  /* ── AI-enhanced apparatus actions ────────────────────────────── */

  const hasAi = hasConfiguredAiProvider(store.aiSettings);
  const canFlagMissingSources = hasAi && store.flagMissingSources;

  const addToBibliography = $(async (citation: DetectedCitation) => {
    const key = `fmt-${citation.id}`;
    if (store.aiLoading[key]) return;
    store.aiLoading = { ...store.aiLoading, [key]: true };
    try {
      const settings = await loadAiSettingsFromIdb();
      store.aiSettings = settings;
      if (settings && hasConfiguredAiProvider(settings)) {
        const result = await runClientCitationFormat(
          {
            rawText: citation.text,
            style: store.style,
            context: store.activeFolio?.name,
          },
          settings,
        );
        if (result) {
          const all = await mergeBibEntry(
            buildBibEntryFromFormattedCitation(
              citation,
              result,
              store.activeFolio?.id ?? "",
            ),
          );
          store.bibliography = bibliographyForFolio(all, store.activeFolio?.id);
          return;
        }
      }
      // Fallback: save raw citation without AI formatting.
      const all = await mergeBibEntry(
        buildBibEntryFromFormattedCitation(
          citation,
          { title: citation.text, url: citation.lookupUrl },
          store.activeFolio?.id ?? "",
        ),
      );
      store.bibliography = bibliographyForFolio(all, store.activeFolio?.id);
    } finally {
      store.aiLoading = { ...store.aiLoading, [key]: false };
    }
  });

  const summarizeSourceAi = $(async (entry: BibEntry) => {
    const key = `sum-${entry.id}`;
    if (store.aiLoading[key]) return;
    store.aiLoading = { ...store.aiLoading, [key]: true };
    try {
      const settings = await loadAiSettingsFromIdb();
      store.aiSettings = settings;
      if (!settings || !hasConfiguredAiProvider(settings)) return;
      const result = await runClientSourceSummarize(
        { title: entry.title, url: entry.url, author: entry.author },
        settings,
      );
      if (result) {
        store.aiSummaries = { ...store.aiSummaries, [entry.id]: result };
      }
    } finally {
      store.aiLoading = { ...store.aiLoading, [key]: false };
    }
  });

  const detectMissingSourcesAi = $(async () => {
    if (
      store.aiScanningMissing ||
      !store.flagMissingSources ||
      !store.activeFolio
    )
      return;
    store.aiScanningMissing = true;
    store.aiMissingSources = null;
    try {
      const settings = await loadAiSettingsFromIdb();
      store.aiSettings = settings;
      if (!settings || !hasConfiguredAiProvider(settings)) return;
      const html = await loadFolioContentFromIdb(store.activeFolio.id);
      const text = html.replace(/<[^>]+>/g, " ");
      const existing = writerEntries.map((e) => e.title);
      const result = await runClientMissingSourceDetect(
        { draftText: text, existingSources: existing },
        settings,
      );
      store.aiMissingSources = result;
    } finally {
      store.aiScanningMissing = false;
    }
  });

  const register = indexReferences(
    store.citations,
    store.notes,
    store.bibliography,
  );
  const backgroundEntries = store.bibliography.filter(
    (b) => b.provenance === "background",
  );
  const writerEntries = store.bibliography.filter(
    (b) => b.provenance !== "background",
  );

  return (
    <div
      class="min-h-screen bg-[var(--color-paper-soft)] text-[var(--color-ink)]"
      style={{ fontFamily: "var(--font-serif)" }}
    >
      <div class="source-page">
        <header class="source-masthead">
          <div>
            <p class="dept-label">Twyne · IV</p>
            <h1>The Apparatus</h1>
            {store.activeFolio && (
              <p class="source-folio">{store.activeFolio.name}</p>
            )}
          </div>
          <Link href="/editor/?panel=citations" class="source-desk">
            <Icon name="arrow-left" size={15} /> Back to desk
          </Link>
        </header>

        <div class="source-toolbar">
          <div class="source-style" role="group" aria-label="Citation style">
            {STYLE_OPTIONS.map((s) => (
              <button
                type="button"
                key={s.value}
                onClick$={() => setStyle(s.value)}
                aria-pressed={store.style === s.value}
              >
                {s.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            class="source-copy-all"
            onClick$={copyAll}
            disabled={!store.bibliography.length}
            title="Copy all formatted sources"
          >
            <Icon name={copied.value ? "check" : "document-text"} size={15} />
            {copied.value ? "Copied" : "Copy all"}
          </button>
        </div>

        <div class="source-columns">
          <div class="source-section">
            {[writerEntries, backgroundEntries].map(
              (entries, group) =>
                (entries.length > 0 || group === 0) && (
                  <section key={group} class="source-group">
                    <h2 class="source-heading">
                      {group === 0
                        ? "Your bibliography"
                        : "Found by the agents"}{" "}
                      <span>{entries.length}</span>
                    </h2>
                    {!entries.length && (
                      <div class="source-empty">
                        <Icon name="book-open" size={24} />
                        <p>
                          {store.activeFolio
                            ? "Save a reference from the manuscript to start your list."
                            : "No active folio."}
                        </p>
                      </div>
                    )}
                    {entries.map((entry) => {
                      const summary = store.aiSummaries[entry.id];
                      const busy = !!store.aiLoading[`sum-${entry.id}`];
                      return (
                        <SourceRecord
                          key={entry.id}
                          entry={entry}
                          full
                          citation={formatCitation(entry, store.style)}
                          cited={register.isCited(entry)}
                          note={register.links.get(entry.id)}
                          onOpen$={openEmbed}
                          onDrop$={dropEntry}
                        >
                          {summary && (
                            <div class="source-abstract">
                              <b>AI summary</b> {summary.summary}
                              <ul>
                                {summary.keyClaims.map((claim, i) => (
                                  <li key={i}>{claim}</li>
                                ))}
                              </ul>
                            </div>
                          )}
                          {hasAi && (
                            <button
                              type="button"
                              q:slot="actions"
                              onClick$={() => summarizeSourceAi(entry)}
                              disabled={busy}
                              title="Ask the configured AI to summarize this source"
                            >
                              {busy ? "Summarizing…" : "✦ Summarize"}
                            </button>
                          )}
                        </SourceRecord>
                      );
                    })}
                  </section>
                ),
            )}
          </div>
          <div class="source-section">
            {store.notes.length > 0 && store.activeFolio && (
              <NoteRegister
                notes={store.notes}
                bibliography={store.bibliography}
                folioId={store.activeFolio.id}
              />
            )}
            <section class="source-group">
              <h2 class="source-heading">
                Detected in the manuscript{" "}
                <span>{register.detected.length}</span>
              </h2>
              {!register.detected.length && (
                <div class="source-empty">
                  <p>No references detected.</p>
                  <span>
                    URLs, DOIs, ISBNs and author–year citations appear here.
                  </span>
                </div>
              )}
              {register.detected.map((c) => (
                <DetectedRecord
                  key={c.id}
                  citation={c}
                  isAdded={register.isSaved(c)}
                  isFormatting={!!store.aiLoading[`fmt-${c.id}`]}
                  hasAi={hasAi}
                  onAdd$={addToBibliography}
                />
              ))}
            </section>
          </div>
        </div>

        <section class="source-log">
          <button
            type="button"
            class="source-log-toggle"
            aria-expanded={store.showResearchLog}
            onClick$={() => {
              store.showResearchLog = !store.showResearchLog;
            }}
          >
            <span
              class="status-dot"
              style={{
                background:
                  store.research.status === "error"
                    ? "var(--color-vermilion)"
                    : store.research.passActive
                      ? "var(--color-mustard)"
                      : "var(--color-sage)",
              }}
              aria-hidden="true"
            />
            <span class="dept-label">Research</span>
            <span class="source-log-status">
              {store.research.status === "error"
                ? (store.research.failure?.title ?? "Research needs attention")
                : store.research.passActive
                  ? "Research in progress…"
                  : "Activity & searches"}
            </span>
            <Icon name="chevron-down" size={15} />
          </button>
          {store.showResearchLog && (
            <div class="source-log-details">
              {store.research.status === "idle" && (
                <p>
                  {RESEARCH_IDLE_COPY[store.research.idleReason ?? "waiting"]}
                </p>
              )}
              {store.research.lastQuery ? (
                <p
                  class="text-[0.7rem] text-[var(--color-ink-muted)] mt-0.5 truncate"
                  style={{ fontFamily: "var(--font-typewriter)" }}
                  title={store.research.lastQuery}
                >
                  last query: {store.research.lastQuery}
                </p>
              ) : null}
              {(store.research.route || store.research.provider) && (
                <p
                  class="text-[0.65rem] text-[var(--color-ink-muted)] mt-0.5"
                  style={{ fontFamily: "var(--font-typewriter)" }}
                  data-research-route={store.research.route?.kind}
                >
                  {store.research.route?.label ??
                    `provider: ${store.research.provider}`}
                </p>
              )}
            </div>
          )}
          {store.research.failure ? (
            <ResearchFailureCard
              failure={store.research.failure}
              report={researchDiagnosticsReport({
                status: store.research.status,
                route: store.research.route?.label,
                signedIn: !!store.research.signedIn,
                failure: store.research.failure,
              })}
            />
          ) : (
            store.research.error && (
              <div
                class="mt-2 flex items-center gap-2"
                style={{ fontFamily: "var(--font-typewriter)" }}
              >
                <p class="text-[0.7rem] text-[var(--color-vermilion)] flex-1 min-w-0">
                  {store.research.error}
                </p>
                {(store.research.status === "error" ||
                  store.research.progress.some(
                    (p) => p.status === "error",
                  )) && (
                  <button
                    onClick$={() => retryBackgroundResearch()}
                    class="text-[0.6rem] tracking-[0.12em] uppercase text-[var(--color-vermilion)] hover:text-[var(--color-crimson)] flex-shrink-0 border border-[var(--color-vermilion)] px-1.5 py-0.5"
                    title="Re-run the research pass."
                  >
                    ↻ retry
                  </button>
                )}
              </div>
            )
          )}
          {store.showResearchLog &&
            (store.research.progress.length > 0 ||
              store.research.activity.length > 0) && (
              <div class="mt-3 pt-3 border-t border-[var(--color-paper-3)]">
                {store.research.progress.length > 0 && (
                  <>
                    <p
                      class="text-[0.6rem] tracking-[0.18em] uppercase text-[var(--color-ink-muted)] mb-2"
                      style={{ fontFamily: "var(--font-typewriter)" }}
                    >
                      {store.research.passActive
                        ? "Live: researching these claims"
                        : "Last pass"}
                    </p>
                    <ul class="space-y-2 mb-3">
                      {store.research.progress.map((item) => {
                        const dot =
                          item.status === "searching"
                            ? {
                                background: "var(--color-mustard)",
                                animation: "pulse 1.4s ease-in-out infinite",
                              }
                            : item.status === "found"
                              ? { background: "var(--color-accent-green)" }
                              : item.status === "contradicted"
                                ? { background: "var(--color-vermilion)" }
                                : item.status === "missed"
                                  ? { background: "var(--color-ink-muted)" }
                                  : { background: "var(--color-paper-3)" };
                        return (
                          <li
                            key={item.key}
                            class="flex items-start gap-2"
                            style={{ fontFamily: "var(--font-typewriter)" }}
                          >
                            <span
                              class="inline-block w-1.5 h-1.5 rounded-full mt-1 flex-shrink-0"
                              style={dot}
                              aria-hidden="true"
                            />
                            <div class="min-w-0 flex-1">
                              <p class="text-[0.65rem] leading-4 text-[var(--color-ink)]">
                                <span class="uppercase text-[var(--color-ink-muted)]">
                                  {targetKindLabel(item.kind)} ·{" "}
                                </span>
                                “{item.anchor.slice(0, 100)}
                                {item.anchor.length > 100 ? "…" : ""}”
                              </p>
                              <p
                                class="text-[0.6rem] text-[var(--color-ink-muted)] truncate"
                                title={
                                  item.status === "error"
                                    ? (item.error ?? item.query)
                                    : item.query
                                }
                              >
                                {item.status === "searching"
                                  ? `${item.step ?? "searching"}…`
                                  : item.status === "found"
                                    ? `${item.count ?? 0} source${(item.count ?? 1) === 1 ? " supports" : "s support"} it`
                                    : item.status === "contradicted"
                                      ? `contradicted by ${item.contradicted ?? 1} source${item.contradicted === 1 ? "" : "s"}`
                                      : item.status === "missed"
                                        ? `nothing backed it after ${item.searches ?? 1} search${item.searches === 1 ? "" : "es"}`
                                        : item.status === "error"
                                          ? `⚠ ${item.error ?? "failed to research"}`
                                          : "queued"}
                              </p>
                            </div>
                            {item.status === "error" && (
                              <button
                                onClick$={() => retryResearchTarget(item.key)}
                                class="text-[0.55rem] tracking-[0.12em] uppercase text-[var(--color-vermilion)] hover:text-[var(--color-crimson)] flex-shrink-0"
                                title="Retry this claim only."
                              >
                                ↻ retry
                              </button>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </>
                )}
                {store.research.activity.length > 0 && (
                  <>
                    <p
                      class="text-[0.6rem] tracking-[0.18em] uppercase text-[var(--color-ink-muted)] mb-1.5"
                      style={{ fontFamily: "var(--font-typewriter)" }}
                    >
                      Recent research
                    </p>
                    <ul class="space-y-1">
                      {store.research.activity.slice(0, 6).map((a) => (
                        <li
                          key={a.id}
                          class="flex items-baseline gap-1.5 text-[0.62rem] leading-4"
                          style={{ fontFamily: "var(--font-typewriter)" }}
                        >
                          <span
                            class={
                              a.outcome === "found"
                                ? "text-[var(--color-accent-green)] flex-shrink-0"
                                : a.outcome === "error" ||
                                    a.outcome === "contradicted"
                                  ? "text-[var(--color-vermilion)] flex-shrink-0"
                                  : "text-[var(--color-ink-muted)] flex-shrink-0"
                            }
                            title={a.outcome === "error" ? a.error : undefined}
                          >
                            {a.outcome === "found"
                              ? `✦ +${a.count}`
                              : a.outcome === "contradicted"
                                ? "≠"
                                : a.outcome === "error"
                                  ? "⚠"
                                  : "✗"}
                          </span>
                          <span class="truncate text-[var(--color-ink-muted)]">
                            “{a.anchor.slice(0, 60)}
                            {a.anchor.length > 60 ? "…" : ""}”
                          </span>
                          <span class="ml-auto text-[var(--color-ink-muted)] flex-shrink-0">
                            {formatResearchTime(a.at)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </div>
            )}
        </section>

        {/* Missing citations: AI scans the draft for claims that need sourcing. */}
        {store.flagMissingSources && (
          <section class="mt-6">
            <div class="flex items-center justify-between mb-2 gap-3 flex-wrap">
              <div>
                <h2
                  class="text-base font-semibold"
                  style={{ fontFamily: "var(--font-display)" }}
                >
                  Missing citations
                </h2>
                <p
                  class="text-[0.7rem] text-[var(--color-ink-muted)] mt-0.5"
                  style={{ fontFamily: "var(--font-typewriter)" }}
                >
                  Ask the configured AI to flag claims in the draft that need a
                  source.
                </p>
              </div>
              {canFlagMissingSources && (
                <button
                  onClick$={detectMissingSourcesAi}
                  disabled={store.aiScanningMissing || !store.activeFolio}
                  class="text-[0.65rem] tracking-[0.15em] uppercase text-[var(--color-mustard)] hover:text-[var(--color-ink)] disabled:opacity-40"
                  style="font-family: var(--font-typewriter);"
                  title="Scan the active draft for claims that need a source."
                >
                  {store.aiScanningMissing
                    ? "scanning…"
                    : store.aiMissingSources
                      ? "✦ re-scan"
                      : "✦ scan for missing citations"}
                </button>
              )}
            </div>
            {!canFlagMissingSources && (
              <p
                class="text-xs text-[var(--color-ink-muted)] italic"
                style={{ fontFamily: "var(--font-serif)" }}
              >
                Configure an AI provider in Settings to enable claim scanning.
              </p>
            )}
            {canFlagMissingSources && store.aiMissingSources && (
              <div class="card">
                {store.aiMissingSources.claims.length === 0 ? (
                  <div class="empty">
                    <p class="text-sm italic">
                      No unsourced claims detected. The draft looks
                      well-attested.
                    </p>
                  </div>
                ) : (
                  store.aiMissingSources.claims.map((claim, i) => (
                    <div key={i} class="row">
                      <p
                        class="text-[0.6rem] tracking-[0.18em] uppercase text-[var(--color-mustard)] mb-1"
                        style={{ fontFamily: "var(--font-typewriter)" }}
                      >
                        claim
                      </p>
                      <p
                        class="text-sm text-[var(--color-ink)] leading-6"
                        style={{ fontFamily: "var(--font-serif)" }}
                      >
                        {claim.claim}
                      </p>
                      <p
                        class="text-[0.7rem] text-[var(--color-ink-light)] mt-1.5"
                        style={{ fontFamily: "var(--font-serif)" }}
                      >
                        {claim.reason}
                      </p>
                      {claim.suggestedQuery && (
                        <p
                          class="text-[0.6rem] text-[var(--color-ink-muted)] mt-1.5 italic"
                          style={{ fontFamily: "var(--font-typewriter)" }}
                        >
                          try searching:{" "}
                          <span class="text-[var(--color-ink)]">
                            {claim.suggestedQuery}
                          </span>
                        </p>
                      )}
                    </div>
                  ))
                )}
              </div>
            )}
          </section>
        )}

        <section class="mt-6">
          <AccountKnowledge compact />
        </section>

        {/* Knowledge bases (documents the writer's MCP servers expose. */}
        {store.mcpDocuments.length > 0 && (
          <section class="mt-6">
            <div class="mb-2">
              <h2
                class="text-base font-semibold"
                style={{ fontFamily: "var(--font-display)" }}
              >
                Knowledge bases
              </h2>
              <p
                class="text-[0.7rem] text-[var(--color-ink-muted)] mt-0.5"
                style={{ fontFamily: "var(--font-typewriter)" }}
              >
                Documents from your connected MCP servers. Open one to read it
                alongside the draft.
              </p>
            </div>
            <div class="space-y-1">
              {store.mcpDocuments.map((doc) => (
                <div
                  key={`${doc.server}:${doc.resource.uri}`}
                  class="flex items-baseline justify-between gap-3 py-1 border-b border-[var(--color-paper-3)]"
                >
                  <div class="min-w-0">
                    <button
                      onClick$={() => openMcpDocument(doc.resource.uri)}
                      disabled={doc.resource.template}
                      class="text-sm text-left hover:text-[var(--color-vermilion)] disabled:opacity-50 disabled:hover:text-inherit truncate"
                      style={{ fontFamily: "var(--font-typewriter)" }}
                      title={
                        doc.resource.template
                          ? "This is a template, and it needs arguments Twyne does not have yet."
                          : doc.resource.uri
                      }
                    >
                      {doc.resource.title ||
                        doc.resource.name ||
                        doc.resource.uri}
                    </button>
                    {doc.resource.description && (
                      <p
                        class="text-[0.65rem] text-[var(--color-ink-muted)] truncate"
                        style={{ fontFamily: "var(--font-typewriter)" }}
                      >
                        {doc.resource.description}
                      </p>
                    )}
                  </div>
                  <span
                    class="text-[0.6rem] uppercase tracking-[0.15em] text-[var(--color-ink-light)] shrink-0"
                    style={{ fontFamily: "var(--font-typewriter)" }}
                  >
                    {doc.server}
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}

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
                {store.embedLoading ? (
                  <p
                    class="text-xs text-[var(--color-ink-muted)]"
                    style={{ fontFamily: "var(--font-typewriter)" }}
                  >
                    Loading…
                  </p>
                ) : store.embedMarkdown !== null ? (
                  // MCP documents arrive as text, and their uri is often not
                  // something a browser can navigate to (file://, notes://).
                  <pre
                    class="text-sm whitespace-pre-wrap leading-relaxed"
                    style={{ fontFamily: "var(--font-typewriter)" }}
                  >
                    {store.embedMarkdown}
                  </pre>
                ) : (
                  <iframe
                    src={store.embedUrl}
                    title={store.embedTitle}
                    class="w-full h-[60vh] border border-[var(--color-paper-3)]"
                    sandbox="allow-scripts allow-same-origin allow-popups"
                  />
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
});

export const head: DocumentHead = {
  title: "The Apparatus · Twyne",
  meta: [
    {
      name: "description",
      content:
        "Background research + bibliography for the Twyne writer. Discover sources, save what is useful, cite without breaking flow.",
    },
  ],
};
