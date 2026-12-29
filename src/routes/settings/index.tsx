import { PREFERENCES_APPLIED } from "../../utils/preference-outbox";
import { AccountKnowledge } from "../../components/knowledge/account-knowledge";
import { component$, useStore, useVisibleTask$, $ } from "@qwik.dev/core";
import { Link, type DocumentHead } from "@qwik.dev/router";
import { ApplicationNotice } from "../../components/ui/application-notice";
import { LanguageSettings } from "../../components/settings/language-settings";
import {
  DEFAULT_EDITOR_VIEW_PREFERENCES,
  loadEditorViewPreferences,
  saveEditorViewPreferences,
  type DeskHeaderLayout,
} from "../../utils/editor-view-preferences";
import { JudgementModelSettings } from "../../components/settings/judgement-model-settings";
import { SceneMediaSettingsPanel } from "../../components/settings/scene-media-settings";
import { useGT } from "gt-qwik";
import { translate } from "gt-qwik/runtime";
import { SearchableModelSelect } from "../../components/ui/searchable-model-select";
import { ThemedDialog } from "../../components/ui/themed-dialog";
import { NumericStepper } from "../../components/ui/numeric-stepper";
import { useConvexClient } from "../../utils/convex-context";
import type {
  AiSettings,
  JudgementSettings,
  SceneMediaSettings,
  AiProviderConfig,
  AiFeature,
  AiFeatureOverride,
  AiModelModalities,
  AiReasoningEffort,
  AiModelReasoningSetting,
  AiModelReasoningOption,
  ApparatusSettings,
  McpServerConfig,
  SearchBackendConfig,
  SearchBackendId,
  WriterSettings,
  WriterProfile,
} from "../../types";
import {
  DEFAULT_AI_SETTINGS,
  DEFAULT_APPARATUS_SETTINGS,
  DEFAULT_MCP_SERVER,
  DEFAULT_WRITER_PROFILE,
  PROVIDER_METAS,
} from "../../types";
import {
  SEARCH_BACKEND_IDS,
  SEARCH_BACKENDS,
} from "../../utils/research-backends";
import type { ConvexClient } from "convex/browser";
import { connectMcpServer, type McpServerHandle } from "../../utils/mcp-client";
import { pickSearchTool } from "../../utils/mcp-research";
import {
  loadAiSettingsFromIdb,
  saveAiSettingsToIdb,
  loadWriterSettingsFromIdb,
  saveWriterSettingsToIdb,
  loadApparatusSettingsFromIdb,
  saveApparatusSettingsToIdb,
} from "../../utils/idb";
import {
  discoverProviderModels,
  providerSupportsFeature,
  testProvider,
  resolveFeatureConfig,
  normalizeAiSettings,
  stripManagedDesktopLocalProvider,
  stripManagedSupertonicProvider,
} from "../../utils/ai-client";
import { supportsReasoningEffort } from "../../utils/reasoning-effort";
import { LOCAL_PROVIDER_ID } from "../../utils/desktop-bridge";
import { SiteSelect } from "../../components/ui/site-select";
import {
  BROWSER_TTS_BUNDLE_BYTES,
  BROWSER_TTS_MANIFEST_FILES,
  BROWSER_TTS_PROVIDER_ID,
} from "../../utils/browser-inference";
import {
  modelDownloadState,
  onModelDownload,
  type ModelDownloadState,
} from "../../utils/models-cache";
import { useFeatureFlags } from "../../utils/posthog-context";
import { captureProductEvent } from "../../utils/product-analytics";
import type { AppError } from "../../types/application-errors";
import {
  createAppError,
  normalizeApplicationError,
} from "../../utils/application-errors";
import { reportApplicationDiagnostic } from "../../utils/application-diagnostics";
import {
  DEFAULT_THEME_PREFERENCE,
  THEME_PRESETS,
  THEME_TOKENS,
  WCAG_AA_CONTRAST,
  applyTheme,
  getThemePreset,
  normalizeThemePreference,
  readThemePreference,
  resolveThemePreset,
  resolvedThemeTokens,
  themeContrast,
  writeThemePreference,
  type ThemePreference,
  type ThemePresetId,
  type ThemeTokenId,
} from "../../utils/theme";
import {
  MOTION_PREFERENCES,
  applyMotion,
  readMotionPreference,
  writeMotionPreference,
  type MotionPreference,
} from "../../utils/motion";
import {
  applyCursors,
  CURSOR_PREFERENCES,
  readCursorPreference,
  writeCursorPreference,
  type CursorPreference,
} from "../../utils/cursors";
import {
  findModelsDevProvider,
  loadModelsDevCatalog,
  modelsDevModelsForFeature,
  searchModelsDevProviders,
  type ModelsDevModel,
  type ModelsDevProvider,
} from "../../utils/models-dev";

/** A compact, human bytes label for progress reads. */
function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
}

/* ── Types ──────────────────────────────────────────────────────── */

interface SettingsStore {
  settings: AiSettings;
  loaded: boolean;
  saving: boolean;
  saveRevision: number;
  saveError: string | null;
  toast: string | null;
  /* provider form */
  showAddProvider: boolean;
  newProviderType: string;
  newProviderName: string;
  newProviderKey: string;
  newProviderBaseUrl: string;
  newProviderApiMode: "chat" | "responses";
  providerSearch: string;
  modelsDevProviders: ModelsDevProvider[];
  modelsDevError: AppError | null;
  modelsDevProviderId: string | null;
  testingProviderId: string | null;
  testResults: Record<
    string,
    | {
        ok: boolean;
        latencyMs: number;
        error?: AppError;
        modelCount?: number;
        models?: string[];
      }
    | undefined
  >;
  /**
   * Provider awaiting a second click before it is removed. Deleting a
   * provider throws away a stored API key, so the button asks once.
   */
  removingProviderId: string | null;
  discoveringProviderId: string | null;
  providerModelErrors: Record<string, AppError | undefined>;
  /* browser voice download */
  supertonicStatus: ModelDownloadState | null;
  supertonicDownloading: boolean;
  supertonicError: AppError | null;
  /* editing */
  editingProviderId: string | null;
  editKey: string;
  /* per-feature overrides open */
  openFeature: AiFeature | null;
  /* writer preferences */
  writerStyle: WriterSettings["interviewStyle"];
  writerProfile: WriterProfile;
  writerToast: string | null;
  /* apparatus */
  defaultCitationStyle: ApparatusSettings["defaultCitationStyle"];
  aiEnhanceCitations: boolean;
  flagMissingSources: boolean;
  autoInsertFootnotes: boolean;
  researchProvider: ApparatusSettings["researchProvider"];
  searchBackend: SearchBackendConfig;
  maxResults: number;
  mcpServers: McpServerConfig[];
  /** Per-server connection report from "Test", keyed by server id. */
  mcpProbes: Record<string, string>;
  mcpProbeBusy: string | null;
  showResetDialog: boolean;
  /* appearance */
  theme: ThemePreference;
  themeCustomOpen: boolean;
  themeToast: string | null;
  deskHeaderLayout: DeskHeaderLayout;
  motion: MotionPreference;
  cursors: CursorPreference;
}

const FEATURE_LABELS: Record<AiFeature, string> = {
  "persona-feedback": "Read My Draft (room notes)",
  "persona-reply": "Reply Thread",
  "persona-rewrite": "Edit My Draft (rewrites)",
  "persona-analysis": "Full Analysis (per editor)",
  "room-synthesis": "Room Synthesis",
  "rubric-judge": "Galley Proof",
  "rubric-review": "Full Review (narrative)",
  "voice-narration": "Voice Narration",
  "voice-transcription": "Voice Transcription",
  "comment-reply": "Ask Editor (Notes)",
  "citation-format": "Citation Format",
  "source-summarize": "Source Summarize",
  "source-detect-missing": "Missing Source Detection",
  "research-web-search": "Apparatus Web Search",
  "research-extract": "Auto-Research (claim finding)",
  "interview-turn": "Conversational Interview",
  "dossier-check": "Read My Draft",
  "in-flow-tool": "In-flow Tools",
  alternatives: "Alternatives",
  "scene-image": "Scene Pictures",
  "scene-reading": "Scene Picture Comparison",
  "scene-world": "Interactive Scene World (Genie 4)",
};

const FEATURE_DESCRIPTIONS: Record<AiFeature, string> = {
  "persona-feedback": "All five editors read your draft at once.",
  "persona-reply": "A single editor responds in a threaded conversation.",
  "persona-rewrite": "Editors propose specific text replacements.",
  "persona-analysis":
    "Each editor writes a full-page analysis of the whole document, in their own voice.",
  "room-synthesis":
    "The room combines the five analyses into a single editorial verdict.",
  "rubric-judge": "Five judges score the draft, then the rubric combines.",
  "rubric-review":
    "A full-page narrative review that explains the grade and a revision plan.",
  "voice-narration":
    "Turns selected prose into spoken audio. BYOK uses your speech-capable provider; Pro can use Twyne-hosted voice.",
  "voice-transcription":
    "Turns your voice notes and spoken interview answers into text. BYOK uses your speech-capable provider; Pro can use Twyne-hosted transcription.",
  "comment-reply": "Ask an editor to weigh in on a margin note.",
  "citation-format": "Auto-format detected citations in your chosen style.",
  "source-summarize": "AI summarizes saved sources for your bibliography.",
  "source-detect-missing":
    "AI detects claims in your draft that need citations.",
  "research-web-search":
    "The Apparatus asks a model endpoint with web-search support for source candidates.",
  "research-extract":
    "The Apparatus reads your draft and decides which claims, quotes, films, and figures need a source, then hunts each one down automatically.",
  "interview-turn":
    "The room interviews you, one question at a time, and synthesises a dossier from your answers.",
  "dossier-check":
    "Cross-references the dossier against the current draft and surfaces where the draft has outgrown the brief.",
  "in-flow-tool":
    "Fills the small tools that appear in the margin while you write: sentence variants and reader questions.",
  alternatives:
    "Writes replacements close to the original length. Hosted sentences and paragraphs use Mercury 2. Choose a local provider here to keep rewriting on this device.",
  "scene-image":
    "Makes a picture from the words of a scene in the set when you choose your own models under Scene Pictures. Needs a model that outputs images.",
  "scene-reading":
    "Reads a picture of a scene against its page. Needs a model that can see images.",
  "scene-world":
    "Streams a live interactive Genie 4 world from a selected passage when you choose your own Google Gemini key under Scene Worlds.",
};

function providerMetaFor(type: AiProviderConfig["type"]) {
  return PROVIDER_METAS.find((m) => m.type === type);
}

function providerMetaForForm(type: string) {
  return PROVIDER_METAS.find((m) => m.type === type);
}

function isTinkerProvider(provider: AiProviderConfig): boolean {
  return (
    provider.baseUrl?.toLowerCase().includes("tinker.thinkingmachines.dev") ??
    false
  );
}

/**
 * Which models expose a thinking control in the live catalog.
 *
 * The catalog is the authority, not the provider type: the same OpenAI key
 * reaches both a reasoning model and a plain one, and a thinking parameter
 * sent to the plain one is a hard API error. So the dial is offered only for
 * the model the provider actually defaults to, and only when models.dev marks
 * that model as reasoning. Returns null when there is nothing safe to offer —
 * including when the catalog has not loaded, since an unknown model is not a
 * known-reasoning one.
 */
function reasoningModelsFor(
  provider: AiProviderConfig,
  catalog: ModelsDevProvider[],
): ModelsDevModel[] {
  if (!supportsReasoningEffort(provider.type)) return [];
  const model = catalogModelsForProvider(provider, catalog).find(
    (candidate) => candidate.id === provider.defaultModel,
  );
  if (!model) return [];
  const reasoningOptions =
    model.reasoningOptions ?? provider.modelReasoningOptions?.[model.id];
  return reasoningOptions?.length ? [{ ...model, reasoningOptions }] : [];
}

function supportsOpenAiApiMode(provider: AiProviderConfig): boolean {
  return (
    provider.type === "openai" ||
    provider.type === "openai-compatible" ||
    provider.type === "deepseek" ||
    provider.type === "openrouter" ||
    provider.type === "ollama" ||
    provider.type === "zai" ||
    provider.type === "minimax" ||
    provider.type === "litert"
  );
}

function catalogModelModalities(
  provider: ModelsDevProvider | undefined,
): Record<string, AiModelModalities> {
  return Object.fromEntries(
    (provider?.models ?? [])
      .filter((model) => model.modalities)
      .map((model) => [model.id, model.modalities as AiModelModalities]),
  );
}

function catalogModelReasoningOptions(
  provider: ModelsDevProvider | undefined,
): Record<string, AiModelReasoningOption[]> {
  return Object.fromEntries(
    (provider?.models ?? [])
      .filter((model) => model.reasoningOptions?.length)
      .map((model) => [model.id, model.reasoningOptions ?? []]),
  );
}

function providerModelOptions(provider: AiProviderConfig): string[] {
  return Array.from(
    new Set(
      [
        ...(provider.availableModels ?? []),
        provider.defaultModel,
        ...(providerMetaFor(provider.type)?.defaultModels ?? []),
      ].filter(Boolean),
    ),
  );
}

function catalogModelsForProvider(
  provider: AiProviderConfig,
  catalog: ModelsDevProvider[],
  feature: AiFeature | "language" = "language",
): ModelsDevModel[] {
  const catalogProvider = provider.modelsDevId
    ? catalog.find((entry) => entry.id === provider.modelsDevId)
    : findModelsDevProvider(catalog, provider);
  const catalogModels = modelsDevModelsForFeature(
    catalogProvider?.models ?? [],
    feature === "voice-narration" ||
      feature === "voice-transcription" ||
      feature === "scene-image" ||
      feature === "scene-reading"
      ? feature
      : "language",
  );
  const known = new Map(catalogModels.map((model) => [model.id, model]));
  for (const id of providerModelOptions(provider)) {
    if (!known.has(id)) known.set(id, { id, name: id });
  }
  return Array.from(known.values());
}

function buildApparatusSettings(store: SettingsStore): ApparatusSettings {
  return {
    defaultCitationStyle: store.defaultCitationStyle,
    aiEnhanceCitations: store.aiEnhanceCitations,
    flagMissingSources: store.flagMissingSources,
    autoInsertFootnotes: store.autoInsertFootnotes,
    researchProvider: store.researchProvider,
    searchBackend: { ...store.searchBackend },
    maxResults: store.maxResults,
    mcpServers: store.mcpServers.map((s) => ({ ...s })),
  };
}

/**
 * Connect to one server and describe what came back.
 *
 * Discovery is the whole point of the Test button: an MCP server's tool names
 * are not guessable, and the writer needs to see them to know whether to name
 * one as the search tool. It also reports the route taken, because "this only
 * works relayed" explains why it needs a sign-in.
 */
async function probeMcpServer(
  config: McpServerConfig,
  convex: ConvexClient | null,
): Promise<string> {
  if (!config.url.trim()) return "Add a URL first.";
  let handle: McpServerHandle | null = null;
  try {
    handle = await connectMcpServer(config, convex);
    const lines: string[] = [];
    lines.push(
      `Connected${handle.serverName ? ` to ${handle.serverName}` : ""} (${
        handle.route === "relay" ? "relayed through Twyne" : "direct"
      }).`,
    );
    lines.push(
      handle.tools.length
        ? `Tools: ${handle.tools.map((t) => t.name).join(", ")}`
        : "No tools exposed.",
    );
    const chosen = pickSearchTool(handle);
    if (chosen && !config.searchToolName.trim()) {
      lines.push(`Twyne would search with "${chosen.name}".`);
    }
    lines.push(
      handle.resources.length
        ? `Documents: ${handle.resources.length}`
        : "No documents exposed.",
    );
    return lines.join("\n");
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  } finally {
    await handle?.close();
  }
}

/* ── Component ──────────────────────────────────────────────────── */

export default component$(() => {
  const language = useGT();
  const featureFlags = useFeatureFlags();
  const convexClientSig = useConvexClient();
  const store = useStore<SettingsStore>({
    settings: DEFAULT_AI_SETTINGS,
    loaded: false,
    saving: false,
    saveRevision: 0,
    saveError: null,
    toast: null,
    showAddProvider: false,
    newProviderType: "openai",
    newProviderName: "",
    newProviderKey: "",
    newProviderBaseUrl: "",
    newProviderApiMode: "chat",
    providerSearch: "",
    modelsDevProviders: [],
    modelsDevError: null,
    modelsDevProviderId: null,
    testingProviderId: null,
    testResults: {},
    removingProviderId: null,
    discoveringProviderId: null,
    providerModelErrors: {},
    supertonicStatus: null,
    supertonicDownloading: false,
    supertonicError: null,
    editingProviderId: null,
    editKey: "",
    openFeature: null,
    defaultCitationStyle: DEFAULT_APPARATUS_SETTINGS.defaultCitationStyle,
    aiEnhanceCitations: DEFAULT_APPARATUS_SETTINGS.aiEnhanceCitations,
    flagMissingSources: DEFAULT_APPARATUS_SETTINGS.flagMissingSources,
    autoInsertFootnotes: DEFAULT_APPARATUS_SETTINGS.autoInsertFootnotes,
    researchProvider: DEFAULT_APPARATUS_SETTINGS.researchProvider,
    searchBackend: { ...DEFAULT_APPARATUS_SETTINGS.searchBackend },
    maxResults: DEFAULT_APPARATUS_SETTINGS.maxResults,
    mcpServers: [],
    mcpProbes: {},
    mcpProbeBusy: null,
    writerStyle: "form",
    writerProfile: { ...DEFAULT_WRITER_PROFILE },
    writerToast: null,
    showResetDialog: false,
    theme: { ...DEFAULT_THEME_PREFERENCE },
    themeCustomOpen: false,
    themeToast: null,
    deskHeaderLayout: DEFAULT_EDITOR_VIEW_PREFERENCES.deskHeaderLayout,
    motion: "system",
    cursors: "house",
  });

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(async ({ cleanup }) => {
    const refresh = async () => {
      // Local preferences must be ready independently of the remote catalog.
      const [raw, writer, apparatus] = await Promise.all([
        loadAiSettingsFromIdb(),
        loadWriterSettingsFromIdb(),
        loadApparatusSettingsFromIdb(),
      ]);
      store.settings = normalizeAiSettings(raw);
      store.writerStyle = writer.interviewStyle;
      store.writerProfile = writer.profile;
      store.defaultCitationStyle = apparatus.defaultCitationStyle;
      store.aiEnhanceCitations = apparatus.aiEnhanceCitations;
      store.flagMissingSources = apparatus.flagMissingSources;
      store.autoInsertFootnotes = apparatus.autoInsertFootnotes;
      store.researchProvider = apparatus.researchProvider;
      store.searchBackend = { ...apparatus.searchBackend };
      store.maxResults = apparatus.maxResults;
      store.mcpServers = apparatus.mcpServers.map((s) => ({ ...s }));
      store.theme = readThemePreference();
      store.themeCustomOpen = Boolean(store.theme.custom);
      store.deskHeaderLayout =
        loadEditorViewPreferences(localStorage).deskHeaderLayout;
      store.motion = readMotionPreference();
      store.cursors = readCursorPreference();
      store.loaded = true;
    };
    window.addEventListener(PREFERENCES_APPLIED, refresh);
    cleanup(() => window.removeEventListener(PREFERENCES_APPLIED, refresh));
    await refresh();
  });

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(async ({ track, cleanup }) => {
    if (!track(() => store.loaded)) return;
    let cancelled = false;
    cleanup(() => {
      cancelled = true;
    });
    try {
      const catalog = await loadModelsDevCatalog();
      if (cancelled) return;
      store.modelsDevProviders = catalog;
      // Enrich the current choices, never the snapshot from initial hydration:
      // the writer may have toggled BYOK or edited a provider during the fetch.
      store.settings = {
        ...store.settings,
        providers: store.settings.providers.map((provider) => {
          const catalogProvider = findModelsDevProvider(catalog, provider);
          const catalogModels = modelsDevModelsForFeature(
            catalogProvider?.models ?? [],
            "language",
          ).map((model) => model.id);
          return {
            ...provider,
            modelsDevId: catalogProvider?.id ?? provider.modelsDevId,
            modelModalities: {
              ...provider.modelModalities,
              ...catalogModelModalities(catalogProvider),
            },
            modelReasoningOptions: {
              ...provider.modelReasoningOptions,
              ...catalogModelReasoningOptions(catalogProvider),
            },
            availableModels: Array.from(
              new Set([...catalogModels, ...providerModelOptions(provider)]),
            ),
          };
        }),
      };
    } catch (error) {
      if (cancelled) return;
      store.modelsDevError = normalizeApplicationError(error, {
        source: "fetch",
        metadata: { operation: "load-models-dev-catalog" },
      });
    }
  });

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track }) => {
    track(() => featureFlags.value.loaded);
    track(() => featureFlags.value.flags.localAi);
    if (!track(() => store.loaded)) return;
    store.settings = normalizeAiSettings(
      stripManagedDesktopLocalProvider(store.settings),
    );
  });

  // Sections render only once settings load, after the router has already
  // looked for a link's #anchor, so a deep link scrolls here instead.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track }) => {
    if (!track(() => store.loaded)) return;
    const id = decodeURIComponent(location.hash.slice(1));
    if (!id) return;
    requestAnimationFrame(() =>
      document.getElementById(id)?.scrollIntoView({ block: "start" }),
    );
  });

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    const unsubscribe = onModelDownload(BROWSER_TTS_PROVIDER_ID, (state) => {
      store.supertonicStatus = { ...state };
      store.supertonicDownloading = state.phase === "downloading";
      if (state.phase === "error") {
        store.supertonicError = createAppError("NETWORK_UNAVAILABLE", {
          source: "fetch",
          recovery: { action: "retry", canRetry: true },
          metadata: {
            feature: "voice-narration",
            operation: "download",
          },
        });
      } else if (store.supertonicError) {
        store.supertonicError = null;
      }
    });
    void modelDownloadState(BROWSER_TTS_PROVIDER_ID, BROWSER_TTS_MANIFEST_FILES)
      .then((state) => {
        store.supertonicStatus = { ...state };
      })
      .catch(() => {});
    cleanup(() => unsubscribe());
  });

  const downloadSupertonic = $(async () => {
    if (store.supertonicDownloading) return;
    store.supertonicDownloading = true;
    store.supertonicError = null;
    try {
      const { downloadSupertonicPack } = await import(
        "../../utils/supertonic-tts"
      );
      await downloadSupertonicPack();
      store.toast = "Voice pack downloaded";
    } catch (err) {
      store.supertonicError = normalizeApplicationError(err, {
        source: "fetch",
        metadata: {
          feature: "voice-narration",
          operation: "download",
        },
      });
    } finally {
      store.supertonicDownloading = false;
    }
  });

  const clearSupertonic = $(async () => {
    const { clearSupertonicPack } = await import("../../utils/supertonic-tts");
    await clearSupertonicPack();
    store.supertonicStatus = null;
    store.toast = "Voice pack removed";
  });

  const persist = $(async () => {
    if (!store.loaded) return false;
    const revision = ++store.saveRevision;
    store.saving = true;
    store.saveError = null;
    store.toast = null;
    try {
      // Managed providers are re-injected on load; keep the writer's choices.
      const settings = stripManagedSupertonicProvider(
        stripManagedDesktopLocalProvider(store.settings),
      );
      await saveAiSettingsToIdb(settings);
      const defaultProvider = settings.providers.find(
        (provider) => provider.id === settings.defaultProviderId,
      );
      void captureProductEvent("ai_settings_saved", {
        provider: defaultProvider?.type ?? "none",
        feature_override_count: Object.keys(settings.perFeature).length,
      });
      if (revision === store.saveRevision) {
        store.toast = "Settings saved";
        setTimeout(() => {
          if (revision === store.saveRevision) store.toast = null;
        }, 2000);
      }
      return true;
    } catch {
      if (revision === store.saveRevision) {
        store.saveError =
          "Your AI settings could not be saved in this browser. Try again.";
      }
      return false;
    } finally {
      if (revision === store.saveRevision) store.saving = false;
    }
  });

  const toggleByok = $(async () => {
    if (!store.loaded || store.saving) return;
    const previous = store.settings.advancedMode;
    store.settings = { ...store.settings, advancedMode: !previous };
    if (!(await persist())) {
      store.settings = { ...store.settings, advancedMode: previous };
    }
  });

  const setWriterStyle = $(
    async (interviewStyle: WriterSettings["interviewStyle"]) => {
      store.writerStyle = interviewStyle;
      await saveWriterSettingsToIdb({
        interviewStyle,
        profile: store.writerProfile,
      });
      store.writerToast =
        interviewStyle === "conversational"
          ? "Conversation mode set"
          : "Form mode set";
      setTimeout(() => (store.writerToast = null), 1800);
    },
  );

  const saveWriterProfile = $(async (profile: WriterProfile) => {
    store.writerProfile = profile;
    await saveWriterSettingsToIdb({
      interviewStyle: store.writerStyle,
      profile,
    });
    store.writerToast = "Writer context saved";
    setTimeout(() => (store.writerToast = null), 1800);
  });

  const toggleFeedbackFocus$ = $(async (focusId: string) => {
    const current = store.writerProfile.feedbackFocus ?? [];
    const next = current.includes(focusId)
      ? current.filter((id) => id !== focusId)
      : [...current, focusId];
    await saveWriterProfile({
      ...store.writerProfile,
      feedbackFocus: next,
    });
  });

  const persistApparatusSettings = $(async (settings: ApparatusSettings) => {
    store.defaultCitationStyle = settings.defaultCitationStyle;
    store.aiEnhanceCitations = settings.aiEnhanceCitations;
    store.flagMissingSources = settings.flagMissingSources;
    store.autoInsertFootnotes = settings.autoInsertFootnotes;
    store.researchProvider = settings.researchProvider;
    store.searchBackend = { ...settings.searchBackend };
    store.maxResults = settings.maxResults;
    store.mcpServers = settings.mcpServers.map((s) => ({ ...s }));
    await saveApparatusSettingsToIdb(settings);
    store.toast = "Preferences saved";
    setTimeout(() => (store.toast = null), 1800);
  });

  /**
   * Local first, then a best-effort push to the account.
   *
   * The order matters. The palette is applied to `<html>` immediately so the
   * page re-inks as you click rather than on the next mount, then written to
   * localStorage — which is what the bootstrap script reads before first
   * paint. The Convex write is last and its failure is swallowed: this app
   * works offline, and a theme is not worth an error.
   */
  const persistTheme = $(async (next: ThemePreference) => {
    const preference = normalizeThemePreference(next);
    store.theme = preference;

    if (typeof document !== "undefined") {
      const prefersDark =
        typeof window !== "undefined" &&
        window.matchMedia("(prefers-color-scheme: dark)").matches;
      applyTheme(preference, document.documentElement, prefersDark);
    }
    writeThemePreference(preference);
    store.themeToast = "Appearance saved";
    setTimeout(() => (store.themeToast = null), 1800);
  });

  /** Motion is a device preference: applied at once, kept in localStorage. */
  /** Cursors are a device preference too: applied at once. */
  const persistCursors = $((preference: CursorPreference) => {
    store.cursors = preference;
    applyCursors(preference);
    writeCursorPreference(preference);
    store.themeToast = "Cursors saved";
    setTimeout(() => (store.themeToast = null), 1800);
  });

  const persistMotion = $((preference: MotionPreference) => {
    store.motion = preference;
    applyMotion(preference);
    writeMotionPreference(preference);
    store.themeToast = "Motion saved";
    setTimeout(() => (store.themeToast = null), 1800);
  });

  const refreshProviderModels = $(async (id: string) => {
    const provider = store.settings.providers.find((p) => p.id === id);
    if (!provider) return;
    store.discoveringProviderId = id;
    store.providerModelErrors = {
      ...store.providerModelErrors,
      [id]: undefined,
    };
    try {
      let catalog = store.modelsDevProviders;
      try {
        catalog = await loadModelsDevCatalog();
        store.modelsDevProviders = catalog;
        store.modelsDevError = null;
      } catch (error) {
        if (catalog.length === 0) throw error;
      }
      const catalogProvider = findModelsDevProvider(catalog, provider);
      const result = catalogProvider
        ? {
            models: modelsDevModelsForFeature(
              catalogProvider.models,
              "language",
            ).map((model) => model.id),
            source: "models.dev" as const,
          }
        : await discoverProviderModels(provider);
      const models = result.models;
      store.settings = {
        ...store.settings,
        providers: store.settings.providers.map((p) =>
          p.id === id
            ? {
                ...p,
                modelsDevId: catalogProvider?.id ?? p.modelsDevId,
                modelModalities: {
                  ...p.modelModalities,
                  ...catalogModelModalities(catalogProvider),
                },
                modelReasoningOptions: {
                  ...p.modelReasoningOptions,
                  ...catalogModelReasoningOptions(catalogProvider),
                },
                availableModels: models,
                defaultModel:
                  models.includes(p.defaultModel) && p.defaultModel
                    ? p.defaultModel
                    : (models[0] ?? p.defaultModel),
              }
            : p,
        ),
      };
      await persist();
    } catch (err) {
      reportApplicationDiagnostic(
        "twyne:settings:discover-provider-models",
        err,
        {
          operation: "discover-provider-models",
          providerId: id,
        },
      );
      store.providerModelErrors = {
        ...store.providerModelErrors,
        [id]: normalizeApplicationError(err, {
          source: "provider",
          metadata: {
            operation: "discover-provider-models",
            providerId: id,
          },
        }),
      };
    } finally {
      store.discoveringProviderId = null;
    }
  });

  const addProvider = $(async () => {
    const catalogProvider = store.modelsDevProviderId
      ? store.modelsDevProviders.find(
          (provider) => provider.id === store.modelsDevProviderId,
        )
      : undefined;
    const meta = PROVIDER_METAS.find((m) => m.type === store.newProviderType);
    if (!meta) return;
    const name = store.newProviderName.trim();
    const apiKey =
      store.newProviderKey.trim() ||
      (meta.apiKeyOptional ? meta.defaultApiKey : "");
    const baseUrl =
      store.newProviderBaseUrl.trim() || meta.defaultBaseUrl?.trim() || "";
    if (!name || !apiKey || (meta.needsBaseUrl && !baseUrl)) return;

    const config: AiProviderConfig = {
      id: `pv-${Date.now()}`,
      name,
      type: store.newProviderType as AiProviderConfig["type"],
      modelsDevId: catalogProvider?.id,
      apiKey,
      baseUrl: baseUrl || undefined,
      defaultModel:
        modelsDevModelsForFeature(catalogProvider?.models ?? [], "language")[0]
          ?.id ?? "",
      availableModels: modelsDevModelsForFeature(
        catalogProvider?.models ?? [],
        "language",
      ).map((model) => model.id),
      modelModalities: catalogModelModalities(catalogProvider),
      modelReasoningOptions: catalogModelReasoningOptions(catalogProvider),
      apiMode: store.newProviderApiMode,
    };

    store.settings = {
      ...store.settings,
      advancedMode: true,
      providers: [...store.settings.providers, config],
      defaultProviderId: store.settings.defaultProviderId ?? config.id,
    };
    store.showAddProvider = false;
    store.newProviderName = "";
    store.newProviderKey = "";
    store.newProviderBaseUrl = "";
    store.newProviderApiMode = "chat";
    store.providerSearch = "";
    store.modelsDevProviderId = null;
    await persist();
    if (!catalogProvider) await refreshProviderModels(config.id);
  });

  // Typing a key or address saves after a short pause, not per keystroke.
  const setJudgement = $((next: JudgementSettings) => {
    store.settings = { ...store.settings, judgement: next };
    clearTimeout(
      (window as { __twyneJudgementSave?: number }).__twyneJudgementSave,
    );
    (window as { __twyneJudgementSave?: number }).__twyneJudgementSave =
      window.setTimeout(() => void persist(), 500);
  });

  const setSceneMedia = $((next: SceneMediaSettings) => {
    store.settings = { ...store.settings, sceneMedia: next };
    void persist();
  });

  const removeProvider = $((id: string) => {
    store.removingProviderId = null;
    const next = store.settings.providers.filter((p) => p.id !== id);
    const isDefault = store.settings.defaultProviderId === id;
    store.settings = {
      ...store.settings,
      providers: next,
      defaultProviderId: isDefault
        ? (next[0]?.id ?? null)
        : store.settings.defaultProviderId,
      perFeature: Object.fromEntries(
        Object.entries(store.settings.perFeature).filter(
          ([, v]) => v?.providerId !== id,
        ),
      ) as SettingsStore["settings"]["perFeature"],
    };
    void persist();
  });

  const setDefaultProvider = $((id: string) => {
    store.settings = { ...store.settings, defaultProviderId: id };
    void persist();
  });

  const updateProviderKey = $((id: string) => {
    if (!store.editKey.trim()) {
      store.editingProviderId = null;
      return;
    }
    store.settings = {
      ...store.settings,
      providers: store.settings.providers.map((p) =>
        p.id === id ? { ...p, apiKey: store.editKey.trim() } : p,
      ),
    };
    store.editingProviderId = null;
    store.editKey = "";
    void persist();
  });

  const updateProviderDefaultModel = $((id: string, model: string) => {
    const nextModel = model.trim();
    if (!nextModel) return;
    store.settings = {
      ...store.settings,
      providers: store.settings.providers.map((p) =>
        p.id === id ? { ...p, defaultModel: nextModel } : p,
      ),
    };
    void persist();
  });

  const updateProviderApiMode = $(
    (id: string, apiMode: "chat" | "responses") => {
      store.settings = {
        ...store.settings,
        providers: store.settings.providers.map((provider) =>
          provider.id === id ? { ...provider, apiMode } : provider,
        ),
      };
      void persist();
    },
  );

  /**
   * Set — or clear — how hard one model should think.
   *
   * Stored against the model id rather than the provider, and an empty
   * choice deletes the entry outright rather than recording a level. That
   * distinction is the safety net: a model with no entry has no thinking
   * parameter sent for it at all, which is the only correct request for a
   * model that does not reason.
   */
  const updateProviderReasoning = $(
    (id: string, modelId: string, setting: AiModelReasoningSetting | null) => {
      store.settings = {
        ...store.settings,
        providers: store.settings.providers.map((provider) => {
          if (provider.id !== id) return provider;
          const next = { ...(provider.modelReasoning ?? {}) };
          if (setting) next[modelId] = setting;
          else delete next[modelId];
          return Object.keys(next).length > 0
            ? { ...provider, modelReasoning: next }
            : { ...provider, modelReasoning: undefined };
        }),
      };
      void persist();
    },
  );

  const runTest = $(async (config: AiProviderConfig) => {
    store.testingProviderId = config.id;
    store.testResults = { ...store.testResults, [config.id]: undefined };
    const result = await testProvider(config);
    const safeResult: {
      ok: boolean;
      latencyMs: number;
      error?: AppError;
      modelCount?: number;
      models?: string[];
    } = result.ok
      ? {
          ok: true,
          latencyMs: result.latencyMs,
          modelCount: result.modelCount,
          models: result.models,
        }
      : {
          ok: false,
          latencyMs: result.latencyMs,
          error: normalizeApplicationError(
            result.error ?? "Provider connection failed",
            {
              source: "provider",
              metadata: {
                operation: "test-provider",
                providerId: config.id,
              },
            },
          ),
        };
    if (!result.ok) {
      reportApplicationDiagnostic(
        "twyne:settings:test-provider",
        result.error ?? "Provider connection failed",
        {
          operation: "test-provider",
          providerId: config.id,
        },
      );
    }
    store.testResults = { ...store.testResults, [config.id]: safeResult };
    if (result.ok && result.models) {
      store.settings = {
        ...store.settings,
        providers: store.settings.providers.map((provider) =>
          provider.id === config.id
            ? {
                ...provider,
                availableModels: result.models,
                defaultModel:
                  result.models?.includes(provider.defaultModel) &&
                  provider.defaultModel
                    ? provider.defaultModel
                    : (result.models?.[0] ?? provider.defaultModel),
              }
            : provider,
        ),
      };
      await persist();
    }
    store.testingProviderId = null;
    if (result.ok) {
      await refreshProviderModels(config.id);
    }
  });

  const setFeatureOverride = $(
    (feature: AiFeature, override: AiFeatureOverride | undefined) => {
      const cleaned =
        override &&
        (override.providerId ||
          override.model ||
          override.temperature !== undefined ||
          override.maxTokens !== undefined ||
          override.voice ||
          override.speed !== undefined ||
          override.responseFormat ||
          override.instructions)
          ? override
          : undefined;
      store.settings = {
        ...store.settings,
        perFeature: {
          ...store.settings.perFeature,
          [feature]: cleaned,
        },
      };
      void persist();
    },
  );

  const resetAll = $(async () => {
    store.showResetDialog = false;
    const previous = store.settings;
    store.settings = DEFAULT_AI_SETTINGS;
    if (await persist()) {
      store.toast = "Reset to defaults";
    } else {
      store.settings = previous;
    }
  });

  return (
    <div
      class="settings-page min-h-screen bg-[var(--color-paper-soft)] text-[var(--color-ink)]"
      style={{ fontFamily: "var(--font-serif)" }}
    >
      <div class="max-w-4xl mx-auto px-6 py-8">
        {/* Header */}
        <div class="flex items-center justify-between mb-8">
          <div>
            <p
              class="dept-label mb-1"
              style={{ fontFamily: "var(--font-typewriter)" }}
            >
              Twyne
            </p>
            <h1
              style={{
                fontFamily: "var(--font-display)",
                fontWeight: 700,
                fontSize: "1.75rem",
              }}
            >
              {translate(language, "settings.title")}
            </h1>
            <p class="text-sm text-[var(--color-ink-light)] mt-1">
              {translate(language, "settings.subtitle")}
            </p>
          </div>
          <div class="flex items-center gap-3">
            <Link
              href="/account/"
              class="btn-paper text-sm"
              style={{ fontFamily: "var(--font-display)" }}
            >
              Account
            </Link>
            <Link
              href="/editor/"
              class="btn-paper text-sm"
              style={{ fontFamily: "var(--font-display)" }}
            >
              {translate(language, "settings.back")}
            </Link>
          </div>
        </div>

        {!store.loaded && (
          <div class="text-center py-20 text-[var(--color-ink-muted)]">
            <p style={{ fontFamily: "var(--font-typewriter)" }}>
              {translate(language, "settings.loading")}
            </p>
          </div>
        )}

        {store.loaded && (
          <div class="space-y-8">
            <LanguageSettings />
            {/* ── Appearance ── */}
            <section class="folio p-5">
              <h2
                class="text-base font-semibold"
                style={{ fontFamily: "var(--font-display)" }}
              >
                {translate(language, "settings.appearance")}
              </h2>
              <p class="text-xs text-[var(--color-ink-light)] mt-1 max-w-2xl">
                The palette the room is printed in. This changes the app only —
                colours you apply to your own prose are written into the
                document and stay exactly as you set them, in Twyne and in
                anything you export.
              </p>

              <div class="mt-4 grid gap-3 sm:grid-cols-2">
                {(
                  [
                    ...THEME_PRESETS,
                    {
                      id: "system" as ThemePresetId,
                      label: "System",
                      description:
                        "Follow the machine — Editorial by day, Nightpress when your OS asks for dark.",
                      dark: false,
                      tokens: getThemePreset("editorial").tokens,
                    },
                  ] as const
                ).map((preset) => {
                  const active = store.theme.preset === preset.id;
                  const swatches =
                    preset.id === "system"
                      ? getThemePreset("editorial").tokens
                      : preset.tokens;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      aria-pressed={active}
                      onClick$={() =>
                        persistTheme({
                          preset: preset.id as ThemePresetId,
                          custom: store.theme.custom,
                        })
                      }
                      class="text-left p-3 border transition-colors"
                      style={{
                        borderRadius: "2px",
                        borderColor: active
                          ? "var(--color-vermilion)"
                          : "var(--color-paper-3)",
                        background: active
                          ? "color-mix(in srgb, var(--color-vermilion) 6%, transparent)"
                          : "transparent",
                      }}
                    >
                      <span class="flex items-center gap-2">
                        <span
                          class="text-sm text-[var(--color-ink)]"
                          style={{ fontFamily: "var(--font-display)" }}
                        >
                          {preset.label}
                        </span>
                        {active && (
                          <span
                            class="text-[0.6rem] uppercase tracking-[0.15em] text-[var(--color-vermilion)]"
                            style={{ fontFamily: "var(--font-typewriter)" }}
                          >
                            in use
                          </span>
                        )}
                        <span class="ml-auto flex gap-1" aria-hidden="true">
                          {(
                            [
                              "paper",
                              "paper-3",
                              "ink",
                              "vermilion",
                            ] as ThemeTokenId[]
                          ).map((id) => (
                            <span
                              key={id}
                              class="inline-block h-4 w-4 border border-[var(--color-paper-3)]"
                              style={{ background: swatches[id] }}
                            />
                          ))}
                        </span>
                      </span>
                      <span class="block text-[0.65rem] text-[var(--color-ink-muted)] mt-1">
                        {preset.description}
                      </span>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                class="mt-4 text-xs text-[var(--color-ink-light)] hover:text-[var(--color-vermilion)]"
                style={{ fontFamily: "var(--font-typewriter)" }}
                aria-expanded={store.themeCustomOpen}
                onClick$={() =>
                  (store.themeCustomOpen = !store.themeCustomOpen)
                }
              >
                {store.themeCustomOpen ? "▾" : "▸"} Customise palette
              </button>

              {store.themeCustomOpen && (
                <div class="mt-3 space-y-2">
                  <p class="text-[0.65rem] text-[var(--color-ink-muted)] max-w-2xl">
                    Overrides sit on top of whichever preset is selected, so
                    changing preset keeps your edits. Anything you leave alone
                    follows the preset.
                  </p>
                  {THEME_TOKENS.map((token) => {
                    const resolved = resolvedThemeTokens(store.theme);
                    const overridden = Boolean(store.theme.custom?.[token.id]);
                    return (
                      <div
                        key={token.id}
                        class="flex items-center gap-3 py-1.5 border-b border-[var(--color-paper-3)] last:border-b-0"
                      >
                        <input
                          type="color"
                          value={resolved[token.id]}
                          aria-label={token.label}
                          class="h-7 w-9 shrink-0 cursor-pointer border border-[var(--color-paper-3)] bg-transparent p-0"
                          onChange$={(e) =>
                            persistTheme({
                              preset: store.theme.preset,
                              custom: {
                                ...store.theme.custom,
                                [token.id]: (e.target as HTMLInputElement)
                                  .value,
                              },
                            })
                          }
                        />
                        <span class="min-w-0">
                          <span class="block text-xs text-[var(--color-ink)]">
                            {token.label}
                          </span>
                          <span class="block text-[0.62rem] text-[var(--color-ink-muted)]">
                            {token.description}
                          </span>
                        </span>
                        <span
                          class="ml-auto text-[0.62rem] text-[var(--color-ink-muted)]"
                          style={{ fontFamily: "var(--font-mono)" }}
                        >
                          {resolved[token.id]}
                        </span>
                        {overridden && (
                          <button
                            type="button"
                            class="text-[0.62rem] text-[var(--color-ink-muted)] hover:text-[var(--color-vermilion)]"
                            aria-label={`Reset ${token.label}`}
                            onClick$={() => {
                              const custom = { ...store.theme.custom };
                              delete custom[token.id];
                              void persistTheme({
                                preset: store.theme.preset,
                                custom,
                              });
                            }}
                          >
                            reset
                          </button>
                        )}
                      </div>
                    );
                  })}

                  {/*
                    A custom palette is the one place a writer can make the app
                    unreadable, so say so rather than letting them discover it
                    an hour later.
                  */}
                  {(() => {
                    const ratio = themeContrast(store.theme);
                    const passes = ratio >= WCAG_AA_CONTRAST;
                    return (
                      <p
                        class="text-[0.65rem] pt-1"
                        style={{
                          fontFamily: "var(--font-typewriter)",
                          color: passes
                            ? "var(--color-ink-muted)"
                            : "var(--color-accent-red)",
                        }}
                      >
                        {passes ? "✓" : "⚠"} Ink on paper: {ratio.toFixed(1)}:1
                        {passes
                          ? " — clears WCAG AA."
                          : ` — below the ${WCAG_AA_CONTRAST}:1 needed for body text.`}
                      </p>
                    );
                  })()}

                  {store.theme.custom && (
                    <button
                      type="button"
                      class="btn-paper px-3 py-1.5 text-xs mt-1"
                      onClick$={() =>
                        persistTheme({ preset: store.theme.preset })
                      }
                    >
                      Reset to{" "}
                      {
                        getThemePreset(
                          resolveThemePreset(
                            store.theme.preset,
                            typeof window !== "undefined" &&
                              window.matchMedia("(prefers-color-scheme: dark)")
                                .matches,
                          ),
                        ).label
                      }
                    </button>
                  )}
                </div>
              )}

              <div class="mt-6 border-t border-[var(--color-paper-3)] pt-3">
                <label class="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
                  <input
                    type="checkbox"
                    class="size-4 shrink-0 accent-[var(--color-vermilion)]"
                    checked={store.deskHeaderLayout === "compact"}
                    aria-describedby="compact-desk-header-help"
                    onChange$={(_, input) => {
                      const deskHeaderLayout = input.checked
                        ? "compact"
                        : "wordmark";
                      store.deskHeaderLayout = deskHeaderLayout;
                      saveEditorViewPreferences(localStorage, {
                        deskHeaderLayout,
                      });
                    }}
                  />
                  Compact Desk header
                </label>
                <p
                  id="compact-desk-header-help"
                  class="text-xs text-[var(--color-ink-light)]"
                >
                  Put the folio dividers and Desk controls on one row. Kept on
                  this device.
                </p>
              </div>

              <fieldset class="mt-6 border-t border-[var(--color-paper-3)] pt-4">
                <legend
                  class="text-sm text-[var(--color-ink)] pr-2"
                  style={{ fontFamily: "var(--font-display)" }}
                >
                  Motion
                </legend>
                <p class="text-xs text-[var(--color-ink-light)] mt-1 max-w-2xl">
                  How much the room moves. Your manuscript never does: motion
                  only answers what you press, marks arrivals, and lights the
                  desk. Kept on this device.
                </p>
                <div
                  class="mt-3 grid gap-2 sm:grid-cols-4"
                  role="radiogroup"
                  aria-label="Motion"
                >
                  {MOTION_PREFERENCES.map((option) => {
                    const active = store.motion === option.id;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick$={() => persistMotion(option.id)}
                        class="text-left p-3 border transition-colors"
                        style={{
                          borderRadius: "2px",
                          borderColor: active
                            ? "var(--color-vermilion)"
                            : "var(--color-paper-3)",
                          background: active
                            ? "color-mix(in srgb, var(--color-vermilion) 6%, transparent)"
                            : "transparent",
                        }}
                      >
                        <span
                          class="block text-sm text-[var(--color-ink)]"
                          style={{ fontFamily: "var(--font-display)" }}
                        >
                          {option.label}
                        </span>
                        <span class="block text-[0.65rem] text-[var(--color-ink-muted)] mt-1">
                          {option.description}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <Link
                  href="/settings/garden-print/"
                  class="mt-3 inline-block text-sm text-[var(--color-ink)] underline underline-offset-4"
                >
                  Edit the homepage garden animation
                </Link>
              </fieldset>

              <fieldset class="mt-6 border-t border-[var(--color-paper-3)] pt-4">
                <legend
                  class="text-sm text-[var(--color-ink)] pr-2"
                  style={{ fontFamily: "var(--font-display)" }}
                >
                  Cursors
                </legend>
                <p class="text-xs text-[var(--color-ink-light)] mt-1 max-w-2xl">
                  Twyne draws its own pointer over things you can pick up and
                  where you write. A drawn pointer cannot follow the size or
                  colour you set in your operating system, so you can keep your
                  own. Kept on this device.
                </p>
                <div
                  class="mt-3 grid gap-2 sm:grid-cols-4"
                  role="radiogroup"
                  aria-label="Cursors"
                >
                  {CURSOR_PREFERENCES.map((option) => {
                    const active = store.cursors === option.id;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick$={() => persistCursors(option.id)}
                        class="text-left p-3 border transition-colors"
                        style={{
                          borderRadius: "2px",
                          borderColor: active
                            ? "var(--color-vermilion)"
                            : "var(--color-paper-3)",
                          background: active
                            ? "color-mix(in srgb, var(--color-vermilion) 6%, transparent)"
                            : "transparent",
                        }}
                      >
                        <span
                          class="block text-sm text-[var(--color-ink)]"
                          style={{ fontFamily: "var(--font-display)" }}
                        >
                          {option.label}
                        </span>
                        <span class="block text-[0.65rem] text-[var(--color-ink-muted)] mt-1">
                          {option.description}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              {store.themeToast && (
                <p
                  class="text-[0.65rem] text-[var(--color-accent-green)] mt-3"
                  style={{ fontFamily: "var(--font-typewriter)" }}
                >
                  {store.themeToast}
                </p>
              )}
            </section>

            {/* ── Writer preferences (always shown, no BYOK required) ── */}
            <section class="folio p-5">
              <h2
                class="text-base font-semibold"
                style={{ fontFamily: "var(--font-display)" }}
              >
                About the writer
              </h2>
              <p class="text-xs text-[var(--color-ink-light)] mt-1 max-w-2xl">
                This private context helps the room address you as a person
                while you draft. It syncs with your account when you sign in and
                is not part of your public profile.
              </p>
              <div class="mt-4 grid gap-4 sm:grid-cols-3">
                <label class="block">
                  <span
                    class="block text-[0.6rem] tracking-[0.2em] uppercase text-[var(--color-ink-light)] mb-1"
                    style={{ fontFamily: "var(--font-typewriter)" }}
                  >
                    What should they call you?
                  </span>
                  <input
                    value={store.writerProfile.displayName}
                    placeholder="Your name"
                    onInput$={(e) => {
                      store.writerProfile = {
                        ...store.writerProfile,
                        displayName: (e.target as HTMLInputElement).value,
                      };
                    }}
                    onBlur$={() => void saveWriterProfile(store.writerProfile)}
                    class="w-full text-sm px-3 py-2 border border-[var(--color-paper-3)] bg-[var(--color-paper)] focus:border-[var(--color-vermilion)] focus:outline-none"
                    style={{ borderRadius: "2px" }}
                  />
                </label>
                <label class="block">
                  <span
                    class="block text-[0.6rem] tracking-[0.2em] uppercase text-[var(--color-ink-light)] mb-1"
                    style={{ fontFamily: "var(--font-typewriter)" }}
                  >
                    Primary genre / form
                  </span>
                  <SiteSelect
                    value={store.writerProfile.primaryGenre ?? "essay"}
                    ariaLabel="Primary genre"
                    options={[
                      { value: "essay", label: "Essay / Commentary" },
                      { value: "fiction", label: "Literary Fiction" },
                      { value: "journalism", label: "Journalism / Reporting" },
                      { value: "nonfiction", label: "General Non-fiction" },
                      { value: "academic", label: "Academic / Research" },
                      { value: "memoir", label: "Memoir / Narrative" },
                      { value: "poetry", label: "Poetry" },
                      { value: "technical", label: "Technical & Systems" },
                      { value: "philosophy", label: "Philosophy & Criticism" },
                    ]}
                    onChange$={(value) => {
                      void saveWriterProfile({
                        ...store.writerProfile,
                        primaryGenre: value,
                      });
                    }}
                  />
                </label>
                <label class="block">
                  <span
                    class="block text-[0.6rem] tracking-[0.2em] uppercase text-[var(--color-ink-light)] mb-1"
                    style={{ fontFamily: "var(--font-typewriter)" }}
                  >
                    Experience level
                  </span>
                  <SiteSelect
                    value={store.writerProfile.experienceLevel ?? "practicing"}
                    ariaLabel="Experience level"
                    options={[
                      {
                        value: "emerging",
                        label: "Emerging — developing voice & craft",
                      },
                      {
                        value: "practicing",
                        label: "Practicing — drafts regularly",
                      },
                      {
                        value: "published",
                        label: "Published — experienced author",
                      },
                      {
                        value: "expert",
                        label: "Specialist — domain authority",
                      },
                    ]}
                    onChange$={(value) => {
                      void saveWriterProfile({
                        ...store.writerProfile,
                        experienceLevel:
                          value as WriterProfile["experienceLevel"],
                      });
                    }}
                  />
                </label>
              </div>

              <div class="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <label class="block">
                  <span
                    class="block text-[0.6rem] tracking-[0.2em] uppercase text-[var(--color-ink-light)] mb-1"
                    style={{ fontFamily: "var(--font-typewriter)" }}
                  >
                    Feedback pressure
                  </span>
                  <SiteSelect
                    value={store.writerProfile.feedbackStyle}
                    ariaLabel="Feedback pressure"
                    options={[
                      { value: "direct", label: "Direct and demanding" },
                      { value: "balanced", label: "Balanced, candid, useful" },
                      { value: "gentle", label: "Gentle, protect momentum" },
                    ]}
                    onChange$={(value) => {
                      void saveWriterProfile({
                        ...store.writerProfile,
                        feedbackStyle: value as WriterProfile["feedbackStyle"],
                      });
                    }}
                  />
                </label>
                <label class="block">
                  <span
                    class="block text-[0.6rem] tracking-[0.2em] uppercase text-[var(--color-ink-light)] mb-1"
                    style={{ fontFamily: "var(--font-typewriter)" }}
                  >
                    Critique delivery style
                  </span>
                  <SiteSelect
                    value={store.writerProfile.critiqueTone ?? "direct"}
                    ariaLabel="Critique delivery style"
                    options={[
                      {
                        value: "direct",
                        label: "Direct — concrete prescriptions",
                      },
                      {
                        value: "socratic",
                        label: "Socratic — question premises",
                      },
                      {
                        value: "analytical",
                        label: "Diagnostic — reader observations",
                      },
                    ]}
                    onChange$={(value) => {
                      void saveWriterProfile({
                        ...store.writerProfile,
                        critiqueTone: value as WriterProfile["critiqueTone"],
                      });
                    }}
                  />
                </label>
                <label class="block">
                  <span
                    class="block text-[0.6rem] tracking-[0.2em] uppercase text-[var(--color-ink-light)] mb-1"
                    style={{ fontFamily: "var(--font-typewriter)" }}
                  >
                    Praise preference
                  </span>
                  <SiteSelect
                    value={store.writerProfile.praisePreference ?? "balanced"}
                    ariaLabel="Praise preference"
                    options={[
                      {
                        value: "minimal",
                        label: "Minimal — straight to critique",
                      },
                      {
                        value: "balanced",
                        label: "Balanced — affirm strengths",
                      },
                      {
                        value: "encouraging",
                        label: "Encouraging — lead with praise",
                      },
                    ]}
                    onChange$={(value) => {
                      void saveWriterProfile({
                        ...store.writerProfile,
                        praisePreference:
                          value as WriterProfile["praisePreference"],
                      });
                    }}
                  />
                </label>
                <label class="block">
                  <span
                    class="block text-[0.6rem] tracking-[0.2em] uppercase text-[var(--color-ink-light)] mb-1"
                    style={{ fontFamily: "var(--font-typewriter)" }}
                  >
                    Fact adherence mode
                  </span>
                  <SiteSelect
                    value={store.writerProfile.factChecking ?? "strict"}
                    ariaLabel="Fact adherence mode"
                    options={[
                      {
                        value: "strict",
                        label: "Strict — enforce stated facts",
                      },
                      {
                        value: "flexible",
                        label: "Flexible — allow interpretation",
                      },
                      {
                        value: "creative",
                        label: "Creative — imaginative freedom",
                      },
                    ]}
                    onChange$={(value) => {
                      void saveWriterProfile({
                        ...store.writerProfile,
                        factChecking: value as WriterProfile["factChecking"],
                      });
                    }}
                  />
                </label>
              </div>

              <div class="mt-4">
                <span
                  class="block text-[0.6rem] tracking-[0.2em] uppercase text-[var(--color-ink-light)] mb-2"
                  style={{ fontFamily: "var(--font-typewriter)" }}
                >
                  Priority feedback focus (click to toggle)
                </span>
                <div class="flex flex-wrap gap-2">
                  {[
                    { id: "structure", label: "Structure & Flow" },
                    { id: "argument", label: "Argument & Logic" },
                    { id: "evidence", label: "Evidence & Facts" },
                    { id: "voice", label: "Voice & Tone" },
                    { id: "pacing", label: "Pacing & Rhythm" },
                    { id: "line-edits", label: "Line-level Craft" },
                  ].map((focusItem) => {
                    const active = (
                      store.writerProfile.feedbackFocus ?? [
                        "argument",
                        "voice",
                        "structure",
                      ]
                    ).includes(focusItem.id);
                    return (
                      <button
                        key={focusItem.id}
                        type="button"
                        onClick$={() => void toggleFeedbackFocus$(focusItem.id)}
                        class={`px-2.5 py-1 text-xs rounded-[3px] border transition-colors ${
                          active
                            ? "border-[var(--color-vermilion)] bg-[var(--color-vermilion)]/10 text-[var(--color-ink)] font-medium"
                            : "border-[var(--color-paper-3)] text-[var(--color-ink-muted)] hover:border-[var(--color-ink-light)]"
                        }`}
                        style={{ fontFamily: "var(--font-typewriter)" }}
                      >
                        {active ? "✓ " : "+ "}
                        {focusItem.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div class="mt-4">
                <label class="block">
                  <span
                    class="block text-[0.6rem] tracking-[0.2em] uppercase text-[var(--color-ink-light)] mb-1"
                    style={{ fontFamily: "var(--font-typewriter)" }}
                  >
                    Personal facts &amp; lived background
                  </span>
                  <textarea
                    value={store.writerProfile.personalFacts}
                    rows={4}
                    placeholder="Your background, lived experience, subjects you know well, or facts the room must respect and not contradict. One fact per line works well."
                    onInput$={(e) => {
                      store.writerProfile = {
                        ...store.writerProfile,
                        personalFacts: (e.target as HTMLTextAreaElement).value,
                      };
                    }}
                    onBlur$={() => void saveWriterProfile(store.writerProfile)}
                    class="w-full text-sm px-3 py-2 border border-[var(--color-paper-3)] bg-[var(--color-paper)] focus:border-[var(--color-vermilion)] focus:outline-none resize-y"
                    style={{ borderRadius: "2px" }}
                  />
                </label>
              </div>

              <div class="mt-4 grid gap-4 sm:grid-cols-2">
                <label class="block">
                  <span
                    class="block text-[0.6rem] tracking-[0.2em] uppercase text-[var(--color-ink-light)] mb-1"
                    style={{ fontFamily: "var(--font-typewriter)" }}
                  >
                    How I like feedback
                  </span>
                  <textarea
                    value={store.writerProfile.feedbackNotes}
                    rows={4}
                    placeholder="For example: question my assumptions before fixing sentences; do not praise every paragraph; flag places where I am hiding behind abstraction."
                    onInput$={(e) => {
                      store.writerProfile = {
                        ...store.writerProfile,
                        feedbackNotes: (e.target as HTMLTextAreaElement).value,
                      };
                    }}
                    onBlur$={() => void saveWriterProfile(store.writerProfile)}
                    class="w-full text-sm px-3 py-2 border border-[var(--color-paper-3)] bg-[var(--color-paper)] focus:border-[var(--color-vermilion)] focus:outline-none resize-y"
                    style={{ borderRadius: "2px" }}
                  />
                </label>
                <label class="block">
                  <span
                    class="block text-[0.6rem] tracking-[0.2em] uppercase text-[var(--color-ink-light)] mb-1"
                    style={{ fontFamily: "var(--font-typewriter)" }}
                  >
                    Things to avoid in feedback
                  </span>
                  <textarea
                    value={store.writerProfile.feedbackAvoid ?? ""}
                    rows={4}
                    placeholder="Specific pet peeves or off-limits critique moves (e.g., don't suggest plot twists, no patronizing praise, don't nitpick commas)."
                    onInput$={(e) => {
                      store.writerProfile = {
                        ...store.writerProfile,
                        feedbackAvoid: (e.target as HTMLTextAreaElement).value,
                      };
                    }}
                    onBlur$={() => void saveWriterProfile(store.writerProfile)}
                    class="w-full text-sm px-3 py-2 border border-[var(--color-paper-3)] bg-[var(--color-paper)] focus:border-[var(--color-vermilion)] focus:outline-none resize-y"
                    style={{ borderRadius: "2px" }}
                  />
                </label>
              </div>
              {store.writerToast && (
                <p
                  class="text-[0.65rem] tracking-[0.18em] uppercase text-[var(--color-accent-green)] mt-3"
                  style={{ fontFamily: "var(--font-typewriter)" }}
                >
                  {store.writerToast}
                </p>
              )}
            </section>

            <section class="folio p-5">
              <h2
                class="text-base font-semibold"
                style={{ fontFamily: "var(--font-display)" }}
              >
                Interview style
              </h2>
              <p class="text-xs text-[var(--color-ink-light)] mt-1">
                The dossier interview has two modes. The form is fast and
                concrete; the conversation is slower but the room fills in the
                dossier from your answers.
              </p>
              <div class="mt-4 grid sm:grid-cols-2 gap-3">
                <button
                  onClick$={() => {
                    void setWriterStyle("form");
                  }}
                  class={`text-left rounded-lg border p-3 transition-colors ${
                    store.writerStyle === "form"
                      ? "border-[var(--color-vermilion)] bg-[var(--color-vermilion)]/5"
                      : "border-[var(--color-surface-3)] hover:border-[var(--color-ink-muted)]"
                  }`}
                >
                  <p
                    class="text-sm font-semibold"
                    style={{ fontFamily: "var(--font-display)" }}
                  >
                    Form
                  </p>
                  <p
                    class="text-[0.7rem] text-[var(--color-ink-muted)] mt-1"
                    style={{ fontFamily: "var(--font-typewriter)" }}
                  >
                    Eight fixed fields. Fast.
                  </p>
                </button>
                <button
                  onClick$={() => {
                    void setWriterStyle("conversational");
                  }}
                  class={`text-left rounded-lg border p-3 transition-colors ${
                    store.writerStyle === "conversational"
                      ? "border-[var(--color-vermilion)] bg-[var(--color-vermilion)]/5"
                      : "border-[var(--color-surface-3)] hover:border-[var(--color-ink-muted)]"
                  }`}
                >
                  <p
                    class="text-sm font-semibold"
                    style={{ fontFamily: "var(--font-display)" }}
                  >
                    Conversation
                  </p>
                  <p
                    class="text-[0.7rem] text-[var(--color-ink-muted)] mt-1"
                    style={{ fontFamily: "var(--font-typewriter)" }}
                  >
                    The room interviews you, one question at a time.
                  </p>
                </button>
              </div>
              {store.writerToast && (
                <p
                  class="text-[0.65rem] tracking-[0.18em] uppercase text-[var(--color-accent-green)] mt-2"
                  style={{ fontFamily: "var(--font-typewriter)" }}
                >
                  {store.writerToast}
                </p>
              )}
            </section>

            {/* ── BYOK Toggle ── */}
            <section class="folio p-5">
              <div class="flex items-center justify-between">
                <div>
                  <h2
                    class="text-base font-semibold"
                    style={{ fontFamily: "var(--font-display)" }}
                  >
                    Bring Your Own Key
                  </h2>
                  <p class="text-xs text-[var(--color-ink-light)] mt-1">
                    Enable advanced mode to use your own API keys instead of the
                    shared server.
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Bring your own key"
                  disabled={!store.loaded || store.saving}
                  aria-busy={store.saving}
                  onClick$={toggleByok}
                  class={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                    store.settings.advancedMode
                      ? "bg-[var(--color-vermilion)]"
                      : "bg-[var(--color-paper-3)]"
                  }`}
                  aria-pressed={store.settings.advancedMode}
                >
                  <span
                    class={`inline-block h-4 w-4 transform rounded-full bg-[var(--color-paper)] transition-transform ${
                      store.settings.advancedMode
                        ? "translate-x-6"
                        : "translate-x-1"
                    }`}
                  />
                </button>
              </div>

              {store.saveError && (
                <p
                  role="alert"
                  class="mt-3 text-xs text-[var(--color-vermilion)]"
                >
                  {store.saveError}
                </p>
              )}

              {store.settings.advancedMode &&
                store.settings.providers.length === 0 && (
                  <div class="mt-4 p-3 bg-[rgba(193,39,45,0.05)] border border-[var(--color-vermilion)]">
                    <p
                      class="text-xs text-[var(--color-vermilion-2)]"
                      style={{ fontFamily: "var(--font-typewriter)" }}
                    >
                      ⚠ No providers configured yet. Add one below to start
                      using your own keys.
                    </p>
                  </div>
                )}
            </section>

            {/* ── AI Providers ── */}
            {store.settings.advancedMode && (
              <section class="folio p-5">
                <div class="flex items-center justify-between mb-4">
                  <h2
                    class="text-base font-semibold"
                    style={{ fontFamily: "var(--font-display)" }}
                  >
                    AI Providers
                  </h2>
                  {!store.showAddProvider && (
                    <button
                      onClick$={() => {
                        store.showAddProvider = true;
                        store.newProviderType = "openai";
                        store.modelsDevProviderId = null;
                        store.providerSearch = "";
                      }}
                      class="btn-press text-xs"
                    >
                      Add provider
                    </button>
                  )}
                </div>

                {/* Provider list */}
                <div class={store.showAddProvider ? "hidden" : "space-y-3"}>
                  {store.settings.providers.map((p) => {
                    const isManagedLocal = p.id === LOCAL_PROVIDER_ID;
                    const isManagedBrowserVoice =
                      p.id === BROWSER_TTS_PROVIDER_ID;
                    const isManagedVoice =
                      isManagedLocal || isManagedBrowserVoice;
                    const isDefault = store.settings.defaultProviderId === p.id;
                    // Only offered for models the catalog marks as reasoning.
                    const thinkingModels = reasoningModelsFor(
                      p,
                      store.modelsDevProviders,
                    );
                    return (
                      <div
                        key={p.id}
                        class="desk-card border border-[var(--color-paper-3)] bg-[var(--color-paper-soft)]"
                        style={{
                          ["--card-accent" as never]: isDefault
                            ? "var(--color-accent-green)"
                            : "var(--color-ink-muted)",
                        }}
                      >
                        {/* Name against the left margin, what it is stamped
                          against the right, the endpoint as the byline. */}
                        <div class="desk-card__head">
                          <p
                            class="desk-card__name desk-card__name--wrap"
                            title={p.name}
                          >
                            {p.name}
                          </p>
                          <span class="desk-card__stamp">
                            {isDefault
                              ? "default"
                              : isManagedLocal
                                ? "desktop"
                                : isManagedBrowserVoice
                                  ? "on device"
                                  : (PROVIDER_METAS.find(
                                      (m) => m.type === p.type,
                                    )?.label ?? p.type)}
                          </span>
                          <div class="desk-card__byline">
                            <span class="truncate">
                              {PROVIDER_METAS.find((m) => m.type === p.type)
                                ?.label ?? p.type}
                            </span>
                          </div>
                        </div>
                        <div class="flex-1 min-w-0">
                          <div>
                            <div class="space-y-1">
                              {p.baseUrl && (
                                <p class="desk-card__detail">{p.baseUrl}</p>
                              )}
                              {isTinkerProvider(p) &&
                                p.type === "anthropic-compatible" && (
                                  <p
                                    class="text-[0.65rem] text-[var(--color-ink-light)]"
                                    style={{
                                      fontFamily: "var(--font-typewriter)",
                                    }}
                                  >
                                    Tinker blocks direct browser requests, so
                                    Twyne uses a fixed same-origin bridge to its
                                    OpenAI-compatible route. Your key passes
                                    through only for that request and is not
                                    stored or logged by Twyne.
                                  </p>
                                )}
                              <p
                                class="text-[0.65rem] text-[var(--color-ink-muted)]"
                                style={{ fontFamily: "var(--font-typewriter)" }}
                              >
                                {providerModelOptions(p).length > 0
                                  ? `${providerModelOptions(p).length} model options available`
                                  : "No model catalog loaded yet"}
                              </p>
                            </div>

                            {store.editingProviderId === p.id ? (
                              <div class="mt-2 space-y-2">
                                <input
                                  type="password"
                                  value={store.editKey}
                                  onInput$={(e) => {
                                    store.editKey = (
                                      e.target as HTMLInputElement
                                    ).value;
                                  }}
                                  onBlur$={() => {
                                    updateProviderKey(p.id);
                                  }}
                                  placeholder="New API key"
                                  class="w-full text-xs px-2 py-1.5 border border-[var(--color-paper-3)] bg-[var(--color-paper)] focus:border-[var(--color-vermilion)] focus:outline-none"
                                  style={{
                                    fontFamily: "var(--font-typewriter)",
                                    borderRadius: "2px",
                                  }}
                                />
                                <div class="flex gap-2">
                                  <button
                                    onClick$={() => updateProviderKey(p.id)}
                                    class="btn-press text-xs"
                                  >
                                    Update key
                                  </button>
                                  <button
                                    onClick$={() => {
                                      store.editingProviderId = null;
                                      store.editKey = "";
                                    }}
                                    class="btn-paper text-xs"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </div>
                            ) : (
                              // Maintenance on the left, the two decisions
                              // that change what this provider *is* — make it
                              // default, take it away — on the right.
                              <div class="desk-card__foot">
                                <div class="desk-card__foot-start">
                                  {!isManagedVoice && (
                                    <button
                                      onClick$={() => {
                                        store.editingProviderId = p.id;
                                        store.editKey = "";
                                      }}
                                      class="card-key"
                                      title="Replace the stored API key"
                                    >
                                      Change key
                                    </button>
                                  )}
                                  {!isManagedBrowserVoice && (
                                    <button
                                      onClick$={() => runTest(p)}
                                      disabled={
                                        store.testingProviderId === p.id
                                      }
                                      class="card-key card-key--go"
                                      title="Validate the key by asking the endpoint for its model list"
                                    >
                                      {store.testingProviderId === p.id
                                        ? "Testing key…"
                                        : "Test key"}
                                    </button>
                                  )}
                                  {!isManagedBrowserVoice && (
                                    <button
                                      onClick$={() =>
                                        refreshProviderModels(p.id)
                                      }
                                      disabled={
                                        store.discoveringProviderId === p.id
                                      }
                                      class="card-key"
                                      title="Read the model catalog from this endpoint"
                                    >
                                      {store.discoveringProviderId === p.id
                                        ? "Loading models…"
                                        : "Refresh models"}
                                    </button>
                                  )}
                                </div>
                                <div class="desk-card__foot-end">
                                  {!isManagedBrowserVoice && !isDefault && (
                                    <button
                                      onClick$={() => setDefaultProvider(p.id)}
                                      class="card-key"
                                      title="Use this provider wherever no other is chosen"
                                    >
                                      Make default
                                    </button>
                                  )}
                                  {!isManagedVoice && (
                                    <button
                                      onClick$={() => {
                                        if (store.removingProviderId === p.id) {
                                          removeProvider(p.id);
                                        } else {
                                          store.removingProviderId = p.id;
                                        }
                                      }}
                                      onBlur$={() => {
                                        if (store.removingProviderId === p.id) {
                                          store.removingProviderId = null;
                                        }
                                      }}
                                      class={`card-key card-key--danger${
                                        store.removingProviderId === p.id
                                          ? " card-key--arming"
                                          : ""
                                      }`}
                                      aria-label={
                                        store.removingProviderId === p.id
                                          ? `Confirm removal of ${p.name}`
                                          : `Remove ${p.name}`
                                      }
                                    >
                                      {store.removingProviderId === p.id
                                        ? "Confirm remove"
                                        : "Remove"}
                                    </button>
                                  )}
                                </div>
                              </div>
                            )}

                            {!isManagedVoice &&
                              (supportsOpenAiApiMode(p) ||
                                thinkingModels.length > 0) && (
                                <div class="provider-controls">
                                  {supportsOpenAiApiMode(p) && (
                                    <label class="card-field">
                                      <span>Generation API</span>
                                      <SiteSelect
                                        value={p.apiMode ?? "chat"}
                                        ariaLabel={`Generation API for ${p.name}`}
                                        options={[
                                          {
                                            value: "chat",
                                            label: "Chat Completions",
                                            description:
                                              "The widely supported chat endpoint.",
                                          },
                                          {
                                            value: "responses",
                                            label: "Responses API",
                                            description:
                                              "Use only when this endpoint exposes /responses.",
                                          },
                                        ]}
                                        onChange$={(value) =>
                                          updateProviderApiMode(
                                            p.id,
                                            value as "chat" | "responses",
                                          )
                                        }
                                      />
                                      <span class="card-field__hint">
                                        Select Responses only when this endpoint
                                        exposes <code>/responses</code>.
                                      </span>
                                    </label>
                                  )}

                                  {thinkingModels.flatMap((model) =>
                                    (model.reasoningOptions ?? []).map(
                                      (option, optionIndex) => {
                                        const setting =
                                          p.modelReasoning?.[model.id];
                                        const label = `Thinking: ${
                                          model.name || model.id
                                        }`;
                                        if (option.type === "budget_tokens") {
                                          return (
                                            <div
                                              key={`${model.id}-${option.type}-${optionIndex}`}
                                              class="card-field"
                                            >
                                              <span title={model.id}>
                                                {label}
                                              </span>
                                              <NumericStepper
                                                ariaLabel={`${label} token budget`}
                                                min={option.min}
                                                max={option.max}
                                                suffix="tok"
                                                placeholder="Model default"
                                                value={
                                                  setting?.type ===
                                                  "budget_tokens"
                                                    ? setting.value
                                                    : ""
                                                }
                                                onValue$={(value) => {
                                                  updateProviderReasoning(
                                                    p.id,
                                                    model.id,
                                                    value !== null
                                                      ? {
                                                          type: "budget_tokens",
                                                          value,
                                                        }
                                                      : null,
                                                  );
                                                }}
                                              />
                                              <span class="card-field__hint">
                                                Token budget, {option.min} to{" "}
                                                {option.max}. Blank uses the
                                                model default.
                                              </span>
                                            </div>
                                          );
                                        }
                                        if (option.type === "toggle") {
                                          return (
                                            <label
                                              key={`${model.id}-${option.type}-${optionIndex}`}
                                              class="card-field"
                                            >
                                              <span title={model.id}>
                                                {label}
                                              </span>
                                              <SiteSelect
                                                value={
                                                  setting?.type === "toggle"
                                                    ? String(setting.value)
                                                    : ""
                                                }
                                                ariaLabel={label}
                                                options={[
                                                  {
                                                    value: "",
                                                    label: "Model default",
                                                  },
                                                  {
                                                    value: "true",
                                                    label: "On",
                                                  },
                                                  {
                                                    value: "false",
                                                    label: "Off",
                                                  },
                                                ]}
                                                onChange$={(value) => {
                                                  updateProviderReasoning(
                                                    p.id,
                                                    model.id,
                                                    value
                                                      ? {
                                                          type: "toggle",
                                                          value:
                                                            value === "true",
                                                        }
                                                      : null,
                                                  );
                                                }}
                                              />
                                              <span class="card-field__hint">
                                                This model exposes an on or off
                                                thinking mode.
                                              </span>
                                            </label>
                                          );
                                        }
                                        const values = option.values.filter(
                                          (value): value is AiReasoningEffort =>
                                            value !== null,
                                        );
                                        return (
                                          <label
                                            key={`${model.id}-${option.type}-${optionIndex}`}
                                            class="card-field"
                                          >
                                            <span title={model.id}>
                                              {label}
                                            </span>
                                            <SiteSelect
                                              value={
                                                setting?.type === "effort"
                                                  ? setting.value
                                                  : ""
                                              }
                                              ariaLabel={label}
                                              options={[
                                                {
                                                  value: "",
                                                  label: "Model default",
                                                },
                                                ...values.map((value) => ({
                                                  value,
                                                  label:
                                                    value
                                                      .charAt(0)
                                                      .toUpperCase() +
                                                    value.slice(1),
                                                })),
                                              ]}
                                              onChange$={(rawValue) => {
                                                const value = rawValue as
                                                  | AiReasoningEffort
                                                  | "";
                                                updateProviderReasoning(
                                                  p.id,
                                                  model.id,
                                                  value
                                                    ? {
                                                        type: "effort",
                                                        value,
                                                      }
                                                    : null,
                                                );
                                              }}
                                            />
                                            <span class="card-field__hint">
                                              Choices reported for this model by
                                              models.dev.
                                            </span>
                                          </label>
                                        );
                                      },
                                    ),
                                  )}
                                </div>
                              )}

                            {store.testResults[p.id] && (
                              <>
                                {store.testResults[p.id]?.ok ? (
                                  <p
                                    class="mt-1.5 text-[0.65rem] text-[var(--color-accent-green)]"
                                    style={{
                                      fontFamily: "var(--font-typewriter)",
                                    }}
                                  >
                                    Connected in{" "}
                                    {store.testResults[p.id]?.latencyMs ?? 0}
                                    ms
                                    {store.testResults[p.id]?.modelCount !==
                                    undefined
                                      ? `, ${store.testResults[p.id]?.modelCount} models found`
                                      : ""}
                                  </p>
                                ) : (
                                  store.testResults[p.id]?.error && (
                                    <div class="mt-2">
                                      <ApplicationNotice
                                        error={
                                          store.testResults[p.id]
                                            ?.error as AppError
                                        }
                                        compact
                                        onRetry$={() => runTest(p)}
                                      />
                                    </div>
                                  )
                                )}
                              </>
                            )}
                            {store.providerModelErrors[p.id] && (
                              <div class="mt-2">
                                {(() => {
                                  const modelError =
                                    store.providerModelErrors[p.id];
                                  return modelError ? (
                                    <ApplicationNotice
                                      error={modelError}
                                      compact
                                      onRetry$={() =>
                                        refreshProviderModels(p.id)
                                      }
                                    />
                                  ) : null;
                                })()}
                              </div>
                            )}

                            {isManagedBrowserVoice && (
                              <div class="mt-3 p-3 border border-dashed border-[var(--color-paper-3)]">
                                <div class="flex items-center justify-between gap-2">
                                  <p
                                    class="text-[0.65rem] text-[var(--color-ink-muted)]"
                                    style={{
                                      fontFamily: "var(--font-display)",
                                    }}
                                  >
                                    On-device voice
                                  </p>
                                  {store.supertonicStatus?.phase === "ready" ? (
                                    <button
                                      onClick$={clearSupertonic}
                                      class="text-[0.6rem] tracking-[0.15em] uppercase text-[var(--color-ink-muted)] hover:text-[var(--color-vermilion)]"
                                      style={{
                                        fontFamily: "var(--font-typewriter)",
                                      }}
                                    >
                                      Remove pack
                                    </button>
                                  ) : (
                                    <button
                                      onClick$={downloadSupertonic}
                                      disabled={store.supertonicDownloading}
                                      class="btn-press text-xs"
                                    >
                                      {store.supertonicDownloading
                                        ? "Downloading…"
                                        : "Download pack"}
                                    </button>
                                  )}
                                </div>
                                {store.supertonicDownloading &&
                                  store.supertonicStatus && (
                                    <div class="mt-2">
                                      <div class="h-1 w-full bg-[var(--color-paper-3)]">
                                        <div
                                          class="h-full bg-[var(--color-vermilion)] transition-[width]"
                                          style={{
                                            width: `${Math.round(
                                              (store.supertonicStatus.progress *
                                                100) as number,
                                            )}%`,
                                          }}
                                        />
                                      </div>
                                      <p
                                        class="mt-1 text-[0.6rem] text-[var(--color-ink-muted)]"
                                        style={{
                                          fontFamily: "var(--font-typewriter)",
                                        }}
                                      >
                                        {formatBytes(
                                          store.supertonicStatus
                                            .downloadedBytes,
                                        )}{" "}
                                        of{" "}
                                        {formatBytes(
                                          store.supertonicStatus.totalBytes,
                                        )}
                                      </p>
                                    </div>
                                  )}
                                <p
                                  class="mt-1 text-[0.6rem] text-[var(--color-ink-muted)]"
                                  style={{
                                    fontFamily: "var(--font-typewriter)",
                                  }}
                                >
                                  {store.supertonicStatus?.phase === "ready"
                                    ? "Ready — reading works offline."
                                    : `${formatBytes(
                                        BROWSER_TTS_BUNDLE_BYTES,
                                      )} downloaded once, then voiced entirely in this browser with no key or network.`}
                                </p>
                                {store.supertonicError && (
                                  <div class="mt-2">
                                    <ApplicationNotice
                                      error={store.supertonicError}
                                      compact
                                      onRecovery$={downloadSupertonic}
                                    />
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Add provider form */}
                {store.showAddProvider && (
                  <div class="p-4 border border-[var(--color-paper-3)] bg-[var(--color-paper-soft)]">
                    <h3
                      class="text-sm font-semibold mb-3"
                      style={{
                        fontFamily: "var(--font-display)",
                        color: "var(--color-vermilion)",
                      }}
                    >
                      New provider
                    </h3>
                    <div class="space-y-3">
                      <div>
                        <label
                          class="block text-[0.6rem] tracking-[0.2em] uppercase text-[var(--color-ink-light)] mb-1"
                          style={{ fontFamily: "var(--font-typewriter)" }}
                        >
                          Provider
                        </label>
                        <input
                          value={store.providerSearch}
                          onInput$={(event) => {
                            store.providerSearch = (
                              event.target as HTMLInputElement
                            ).value;
                          }}
                          placeholder="Search models.dev providers"
                          class="w-full text-sm px-2 py-1.5 border border-[var(--color-paper-3)] bg-[var(--color-paper)] focus:border-[var(--color-vermilion)] focus:outline-none"
                          style={{
                            fontFamily: "var(--font-typewriter)",
                            borderRadius: "2px",
                          }}
                        />
                        <div class="mt-1 max-h-48 overflow-y-auto border border-[var(--color-paper-3)] bg-[var(--color-paper)]">
                          {searchModelsDevProviders(
                            store.modelsDevProviders,
                            store.providerSearch,
                          )
                            .slice(0, 80)
                            .map((provider) => (
                              <button
                                key={provider.id}
                                type="button"
                                class={`block w-full px-2 py-1.5 text-left hover:bg-[var(--color-paper-soft)] ${
                                  store.modelsDevProviderId === provider.id
                                    ? "bg-[var(--color-paper-soft)]"
                                    : ""
                                }`}
                                onClick$={() => {
                                  store.modelsDevProviderId = provider.id;
                                  store.newProviderType = provider.type;
                                  store.newProviderName = provider.name;
                                  store.newProviderBaseUrl =
                                    provider.api ??
                                    providerMetaFor(provider.type)
                                      ?.defaultBaseUrl ??
                                    "";
                                  const meta = providerMetaFor(provider.type);
                                  if (
                                    meta?.apiKeyOptional &&
                                    !store.newProviderKey.trim()
                                  ) {
                                    store.newProviderKey =
                                      meta.defaultApiKey ?? "";
                                  }
                                }}
                              >
                                <span
                                  class="block text-xs text-[var(--color-ink)]"
                                  style="font-family: var(--font-typewriter);"
                                >
                                  {provider.name}
                                </span>
                                <span class="block text-[10px] text-[var(--color-ink-muted)]">
                                  {provider.id} · {provider.models.length}{" "}
                                  models
                                </span>
                              </button>
                            ))}
                          {store.modelsDevProviders.length === 0 && (
                            <p class="px-2 py-2 text-xs text-[var(--color-ink-muted)]">
                              The models.dev catalog is unavailable. Choose a
                              custom provider below.
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          class="mt-1 text-[10px] tracking-[0.12em] uppercase text-[var(--color-ink-muted)] hover:text-[var(--color-vermilion)]"
                          style="font-family: var(--font-typewriter);"
                          onClick$={() => {
                            store.modelsDevProviderId = null;
                            store.newProviderType = "openai-compatible";
                            store.newProviderName = "Custom provider";
                            store.newProviderBaseUrl = "";
                          }}
                        >
                          Use a custom OpenAI-compatible provider
                        </button>
                      </div>

                      <div>
                        <label
                          class="block text-[0.6rem] tracking-[0.2em] uppercase text-[var(--color-ink-light)] mb-1"
                          style={{ fontFamily: "var(--font-typewriter)" }}
                        >
                          Name
                        </label>
                        <input
                          value={store.newProviderName}
                          onInput$={(e) => {
                            store.newProviderName = (
                              e.target as HTMLInputElement
                            ).value;
                          }}
                          placeholder="e.g. My OpenAI"
                          class="w-full text-sm px-2 py-1.5 border border-[var(--color-paper-3)] bg-[var(--color-paper)] focus:border-[var(--color-vermilion)] focus:outline-none"
                          style={{
                            fontFamily: "var(--font-typewriter)",
                            borderRadius: "2px",
                          }}
                        />
                      </div>

                      <div>
                        <label
                          class="block text-[0.6rem] tracking-[0.2em] uppercase text-[var(--color-ink-light)] mb-1"
                          style={{ fontFamily: "var(--font-typewriter)" }}
                        >
                          API key
                        </label>
                        <input
                          type="password"
                          value={store.newProviderKey}
                          onInput$={(e) => {
                            store.newProviderKey = (
                              e.target as HTMLInputElement
                            ).value;
                          }}
                          placeholder={
                            providerMetaForForm(store.newProviderType)
                              ?.apiKeyOptional
                              ? "Optional"
                              : "sk-..."
                          }
                          class="w-full text-sm px-2 py-1.5 border border-[var(--color-paper-3)] bg-[var(--color-paper)] focus:border-[var(--color-vermilion)] focus:outline-none"
                          style={{
                            fontFamily: "var(--font-typewriter)",
                            borderRadius: "2px",
                          }}
                        />
                        <p
                          class="mt-1 text-[0.6rem] text-[var(--color-ink-muted)]"
                          style={{ fontFamily: "var(--font-typewriter)" }}
                        >
                          Stored only in your browser. Remote AI requests pass
                          through Twyne to reach your provider; keys are not
                          stored or logged by the relay.
                        </p>
                      </div>

                      {PROVIDER_METAS.find(
                        (m) => m.type === store.newProviderType,
                      )?.needsBaseUrl && (
                        <div>
                          <label
                            class="block text-[0.6rem] tracking-[0.2em] uppercase text-[var(--color-ink-light)] mb-1"
                            style={{ fontFamily: "var(--font-typewriter)" }}
                          >
                            Base URL
                          </label>
                          <input
                            value={store.newProviderBaseUrl}
                            onInput$={(e) => {
                              store.newProviderBaseUrl = (
                                e.target as HTMLInputElement
                              ).value;
                            }}
                            placeholder={
                              providerMetaForForm(store.newProviderType)
                                ?.defaultBaseUrl ?? "https://api.example.com/v1"
                            }
                            class="w-full text-sm px-2 py-1.5 border border-[var(--color-paper-3)] bg-[var(--color-paper)] focus:border-[var(--color-vermilion)] focus:outline-none"
                            style={{
                              fontFamily: "var(--font-typewriter)",
                              borderRadius: "2px",
                            }}
                          />
                        </div>
                      )}

                      {supportsOpenAiApiMode({
                        id: "new-provider",
                        name: store.newProviderName,
                        type: store.newProviderType as AiProviderConfig["type"],
                        apiKey: store.newProviderKey,
                        defaultModel: "",
                      }) && (
                        <div>
                          <label
                            class="block text-[0.6rem] tracking-[0.2em] uppercase text-[var(--color-ink-light)] mb-1"
                            style={{ fontFamily: "var(--font-typewriter)" }}
                          >
                            Generation API
                          </label>
                          <SiteSelect
                            value={store.newProviderApiMode}
                            ariaLabel="Generation API for new provider"
                            options={[
                              {
                                value: "chat",
                                label: "Chat Completions",
                                description:
                                  "The widely supported chat endpoint.",
                              },
                              {
                                value: "responses",
                                label: "Responses API",
                                description:
                                  "Use only when this endpoint exposes /responses.",
                              },
                            ]}
                            onChange$={(value) => {
                              store.newProviderApiMode = value as
                                | "chat"
                                | "responses";
                            }}
                          />
                        </div>
                      )}

                      <p
                        class="text-[0.65rem] text-[var(--color-ink-muted)]"
                        style={{ fontFamily: "var(--font-typewriter)" }}
                      >
                        Provider and model metadata comes from models.dev. Your
                        API key remains stored in this browser and is only used
                        with the provider you configure. Remote requests pass
                        through Twyne without storing your key. Local models
                        connect directly from your device.
                      </p>

                      <div class="flex gap-2 pt-1">
                        <button
                          onClick$={addProvider}
                          class="btn-press text-xs"
                        >
                          Add provider
                        </button>
                        <button
                          onClick$={() => {
                            store.showAddProvider = false;
                          }}
                          class="btn-paper text-xs"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </section>
            )}

            {/* ── Default Models ── */}
            {store.settings.advancedMode &&
              store.settings.providers.length > 0 && (
                <section class="folio p-5">
                  <h2
                    class="text-base font-semibold mb-1"
                    style={{ fontFamily: "var(--font-display)" }}
                  >
                    Default Models
                  </h2>
                  <p class="text-xs text-[var(--color-ink-light)] mb-4">
                    Connection details live with the provider. Model choice
                    lives here.
                  </p>

                  <div class="space-y-3">
                    {store.settings.providers.map((provider) => {
                      const models = catalogModelsForProvider(
                        provider,
                        store.modelsDevProviders,
                      );
                      return (
                        <div
                          key={`model-${provider.id}`}
                          class="border border-[var(--color-paper-3)] bg-[var(--color-paper-soft)] p-3"
                          style={{ borderRadius: "2px" }}
                        >
                          <div class="flex items-center justify-between gap-3">
                            <div>
                              <p
                                class="text-sm text-[var(--color-ink)]"
                                style={{
                                  fontFamily: "var(--font-display)",
                                  fontWeight: 600,
                                }}
                              >
                                {provider.name}
                              </p>
                              <p
                                class="text-[0.65rem] text-[var(--color-ink-muted)]"
                                style={{ fontFamily: "var(--font-typewriter)" }}
                              >
                                {providerMetaFor(provider.type)?.label ??
                                  provider.type}
                              </p>
                            </div>
                            <button
                              onClick$={() =>
                                refreshProviderModels(provider.id)
                              }
                              disabled={
                                store.discoveringProviderId === provider.id
                              }
                              class="text-[0.65rem] tracking-[0.15em] uppercase text-[var(--color-ink-muted)] hover:text-[var(--color-accent)] disabled:opacity-40"
                              style={{
                                fontFamily: "var(--font-typewriter)",
                              }}
                            >
                              {store.discoveringProviderId === provider.id
                                ? "Loading models…"
                                : "Refresh models"}
                            </button>
                          </div>

                          <div class="mt-3">
                            <label
                              class="block text-[0.6rem] tracking-[0.2em] uppercase text-[var(--color-ink-light)] mb-1"
                              style={{ fontFamily: "var(--font-typewriter)" }}
                            >
                              Default model
                            </label>
                            <SearchableModelSelect
                              value={provider.defaultModel}
                              models={models}
                              onSelect$={(model) =>
                                updateProviderDefaultModel(provider.id, model)
                              }
                            />
                            <p
                              class="mt-1 text-[0.6rem] text-[var(--color-ink-muted)]"
                              style={{ fontFamily: "var(--font-typewriter)" }}
                            >
                              {models.length > 0
                                ? `${models.length} searchable models available.`
                                : "No catalog available yet. Refresh models or enter a model id manually."}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

            {/* ── Per-Feature Models ── */}
            {store.settings.advancedMode &&
              store.settings.providers.length > 0 && (
                <section class="folio p-5">
                  <h2
                    class="text-base font-semibold mb-1"
                    style={{ fontFamily: "var(--font-display)" }}
                  >
                    Per-Feature Models
                  </h2>
                  <p class="text-xs text-[var(--color-ink-light)] mb-4">
                    Choose which provider handles each feature. Unconfigured
                    features use the default provider.
                  </p>

                  <div class="space-y-2">
                    {(Object.keys(FEATURE_LABELS) as AiFeature[]).map(
                      (feature) => {
                        const resolved = resolveFeatureConfig(
                          store.settings,
                          feature,
                        );
                        const isOpen = store.openFeature === feature;
                        const eligibleProviders =
                          store.settings.providers.filter((provider) =>
                            providerSupportsFeature(
                              provider.type,
                              feature,
                              provider,
                            ),
                          );
                        const configuredProviderId =
                          store.settings.perFeature[feature]?.providerId;
                        const selectedProvider =
                          eligibleProviders.find(
                            (provider) => provider.id === configuredProviderId,
                          ) ??
                          eligibleProviders.find(
                            (provider) =>
                              provider.id === store.settings.defaultProviderId,
                          ) ??
                          eligibleProviders[0];
                        const selectedProviderId = configuredProviderId ?? "";
                        const selectedProviderModels = selectedProvider
                          ? providerModelOptions(selectedProvider)
                          : [];
                        const selectedModel =
                          store.settings.perFeature[feature]?.model ??
                          resolved?.model ??
                          "";
                        const selectedModelOptions = selectedModel
                          ? Array.from(
                              new Set([
                                selectedModel,
                                ...selectedProviderModels,
                              ]),
                            )
                          : selectedProviderModels;
                        const selectedCatalogModels = selectedProvider
                          ? catalogModelsForProvider(
                              {
                                ...selectedProvider,
                                availableModels: selectedModelOptions,
                              },
                              store.modelsDevProviders,
                              feature,
                            )
                          : selectedModelOptions.map((id) => ({
                              id,
                              name: id,
                            }));
                        return (
                          <div
                            key={feature}
                            class="border border-[var(--color-paper-3)]"
                            style={{ borderRadius: "2px" }}
                          >
                            <button
                              onClick$={() => {
                                store.openFeature = isOpen ? null : feature;
                              }}
                              class="w-full text-left px-3 py-2.5 flex items-center justify-between"
                            >
                              <div>
                                <p
                                  class="text-sm text-[var(--color-ink)]"
                                  style={{
                                    fontFamily: "var(--font-display)",
                                    fontWeight: 600,
                                  }}
                                >
                                  {FEATURE_LABELS[feature]}
                                </p>
                                <p
                                  class="text-[0.65rem] text-[var(--color-ink-muted)] mt-0.5"
                                  style={{
                                    fontFamily: "var(--font-typewriter)",
                                  }}
                                >
                                  {FEATURE_DESCRIPTIONS[feature]}
                                </p>
                              </div>
                              <div class="flex items-center gap-3">
                                <span
                                  class="text-[0.65rem] tracking-[0.1em] text-[var(--color-ink-light)]"
                                  style={{
                                    fontFamily: "var(--font-typewriter)",
                                  }}
                                >
                                  {resolved
                                    ? `${resolved.provider.name} · ${resolved.model}`
                                    : "Default provider"}
                                </span>
                                <span class="text-[var(--color-ink-muted)]">
                                  {isOpen ? "▾" : "▸"}
                                </span>
                              </div>
                            </button>

                            {isOpen && (
                              <div class="px-3 pb-3 border-t border-[var(--color-paper-3)] bg-[var(--color-paper-soft)]">
                                <div class="mt-3 space-y-3">
                                  <div>
                                    <label
                                      class="block text-[0.6rem] tracking-[0.2em] uppercase text-[var(--color-ink-light)] mb-1"
                                      style={{
                                        fontFamily: "var(--font-typewriter)",
                                      }}
                                    >
                                      Provider
                                    </label>
                                    <SiteSelect
                                      value={selectedProviderId}
                                      ariaLabel={`Provider for ${FEATURE_LABELS[feature] ?? feature}`}
                                      options={[
                                        {
                                          value: "",
                                          label: selectedProvider
                                            ? `Automatic (${selectedProvider.name})`
                                            : "No compatible provider",
                                        },
                                        ...eligibleProviders.map(
                                          (provider) => ({
                                            value: provider.id,
                                            label: provider.name,
                                            description: provider.type,
                                          }),
                                        ),
                                      ]}
                                      onChange$={(providerId) => {
                                        const existing =
                                          store.settings.perFeature[feature];
                                        setFeatureOverride(feature, {
                                          providerId: providerId || undefined,
                                          // Models are provider-specific. Do
                                          // not carry a model chosen for the
                                          // old provider into the new one.
                                          model: undefined,
                                          temperature: existing?.temperature,
                                          maxTokens: existing?.maxTokens,
                                          voice: existing?.voice,
                                          speed: existing?.speed,
                                          responseFormat:
                                            existing?.responseFormat,
                                          instructions: existing?.instructions,
                                        });
                                      }}
                                    />
                                  </div>

                                  <div class="grid grid-cols-3 gap-3">
                                    <div>
                                      <label
                                        class="block text-[0.6rem] tracking-[0.2em] uppercase text-[var(--color-ink-light)] mb-1"
                                        style={{
                                          fontFamily: "var(--font-typewriter)",
                                        }}
                                      >
                                        Model
                                      </label>
                                      <SearchableModelSelect
                                        value={selectedModel}
                                        models={selectedCatalogModels}
                                        placeholder="Search or enter a model ID"
                                        disabled={!selectedProvider}
                                        onSelect$={(model) => {
                                          const existing =
                                            store.settings.perFeature[feature];
                                          setFeatureOverride(feature, {
                                            providerId:
                                              existing?.providerId ?? undefined,
                                            model:
                                              feature !== "voice-narration" &&
                                              selectedProvider &&
                                              model ===
                                                selectedProvider.defaultModel
                                                ? undefined
                                                : model || undefined,
                                            temperature: existing?.temperature,
                                            maxTokens: existing?.maxTokens,
                                            voice: existing?.voice,
                                            speed: existing?.speed,
                                            responseFormat:
                                              existing?.responseFormat,
                                            instructions:
                                              existing?.instructions,
                                          });
                                        }}
                                      />
                                    </div>
                                    <div>
                                      <label
                                        class="block text-[0.6rem] tracking-[0.2em] uppercase text-[var(--color-ink-light)] mb-1"
                                        style={{
                                          fontFamily: "var(--font-typewriter)",
                                        }}
                                      >
                                        Temperature
                                      </label>
                                      <NumericStepper
                                        ariaLabel={`${FEATURE_LABELS[feature]} temperature`}
                                        min={0}
                                        max={1}
                                        step={0.1}
                                        value={
                                          store.settings.perFeature[feature]
                                            ?.temperature ?? ""
                                        }
                                        placeholder="auto"
                                        onValue$={(temperature) => {
                                          const existing =
                                            store.settings.perFeature[feature];
                                          setFeatureOverride(feature, {
                                            providerId:
                                              existing?.providerId ??
                                              store.settings
                                                .defaultProviderId ??
                                              "",
                                            model: existing?.model,
                                            temperature:
                                              temperature !== null &&
                                              temperature >= 0 &&
                                              temperature <= 1
                                                ? temperature
                                                : undefined,
                                            maxTokens: existing?.maxTokens,
                                          });
                                        }}
                                      />
                                    </div>
                                    <div>
                                      <label
                                        class="block text-[0.6rem] tracking-[0.2em] uppercase text-[var(--color-ink-light)] mb-1"
                                        style={{
                                          fontFamily: "var(--font-typewriter)",
                                        }}
                                      >
                                        Max tokens
                                      </label>
                                      <NumericStepper
                                        ariaLabel={`${FEATURE_LABELS[feature]} maximum tokens`}
                                        min={50}
                                        max={4000}
                                        step={10}
                                        suffix="tok"
                                        value={
                                          store.settings.perFeature[feature]
                                            ?.maxTokens ?? ""
                                        }
                                        placeholder="auto"
                                        onValue$={(tokens) => {
                                          const existing =
                                            store.settings.perFeature[feature];
                                          setFeatureOverride(feature, {
                                            providerId:
                                              existing?.providerId ??
                                              store.settings
                                                .defaultProviderId ??
                                              "",
                                            model: existing?.model,
                                            temperature: existing?.temperature,
                                            maxTokens:
                                              tokens !== null && tokens > 0
                                                ? tokens
                                                : undefined,
                                          });
                                        }}
                                      />
                                    </div>
                                  </div>

                                  {feature === "voice-narration" && (
                                    <div class="grid gap-3 border-t border-dashed border-[var(--color-paper-3)] pt-3 sm:grid-cols-3">
                                      <div>
                                        <label
                                          class="block text-[0.6rem] tracking-[0.2em] uppercase text-[var(--color-ink-light)] mb-1"
                                          style={{
                                            fontFamily:
                                              "var(--font-typewriter)",
                                          }}
                                        >
                                          Voice
                                        </label>
                                        <input
                                          value={
                                            store.settings.perFeature[feature]
                                              ?.voice ?? ""
                                          }
                                          onInput$={(e) => {
                                            const voice = (
                                              e.target as HTMLInputElement
                                            ).value;
                                            const existing =
                                              store.settings.perFeature[
                                                feature
                                              ];
                                            setFeatureOverride(feature, {
                                              providerId:
                                                existing?.providerId ??
                                                store.settings
                                                  .defaultProviderId ??
                                                "",
                                              model: existing?.model,
                                              temperature:
                                                existing?.temperature,
                                              maxTokens: existing?.maxTokens,
                                              voice: voice || undefined,
                                              speed: existing?.speed,
                                              responseFormat:
                                                existing?.responseFormat,
                                              instructions:
                                                existing?.instructions,
                                            });
                                          }}
                                          placeholder="alloy"
                                          class="w-full text-sm px-2 py-1.5 border border-[var(--color-paper-3)] bg-[var(--color-paper)] focus:border-[var(--color-vermilion)] focus:outline-none"
                                          style={{
                                            fontFamily:
                                              "var(--font-typewriter)",
                                            borderRadius: "2px",
                                          }}
                                        />
                                        {resolveFeatureConfig(
                                          store.settings,
                                          "voice-narration",
                                        )?.provider.type === "fishaudio" && (
                                          <p class="text-[0.65rem] text-[var(--color-ink-muted)] mt-1">
                                            Fish Audio needs the 32-character
                                            reference voice id from its voice
                                            page. Persona notes already carry
                                            their own Fish voice ids.
                                          </p>
                                        )}
                                      </div>
                                      <div>
                                        <label
                                          class="block text-[0.6rem] tracking-[0.2em] uppercase text-[var(--color-ink-light)] mb-1"
                                          style={{
                                            fontFamily:
                                              "var(--font-typewriter)",
                                          }}
                                        >
                                          Format
                                        </label>
                                        <SiteSelect
                                          value={
                                            store.settings.perFeature[feature]
                                              ?.responseFormat ?? "mp3"
                                          }
                                          ariaLabel={`Audio format for ${FEATURE_LABELS[feature]}`}
                                          options={[
                                            "mp3",
                                            "opus",
                                            "aac",
                                            "flac",
                                            "wav",
                                            "pcm",
                                          ].map((format) => ({
                                            value: format,
                                            label: format.toUpperCase(),
                                          }))}
                                          onChange$={(value) => {
                                            const responseFormat =
                                              value as AiFeatureOverride["responseFormat"];
                                            const existing =
                                              store.settings.perFeature[
                                                feature
                                              ];
                                            setFeatureOverride(feature, {
                                              providerId:
                                                existing?.providerId ??
                                                store.settings
                                                  .defaultProviderId ??
                                                "",
                                              model: existing?.model,
                                              temperature:
                                                existing?.temperature,
                                              maxTokens: existing?.maxTokens,
                                              voice: existing?.voice,
                                              speed: existing?.speed,
                                              responseFormat,
                                              instructions:
                                                existing?.instructions,
                                            });
                                          }}
                                        />
                                      </div>
                                      <div>
                                        <label
                                          class="block text-[0.6rem] tracking-[0.2em] uppercase text-[var(--color-ink-light)] mb-1"
                                          style={{
                                            fontFamily:
                                              "var(--font-typewriter)",
                                          }}
                                        >
                                          Speed
                                        </label>
                                        <NumericStepper
                                          ariaLabel={`${FEATURE_LABELS[feature]} speed`}
                                          min={0.25}
                                          max={4}
                                          step={0.05}
                                          emptyValue={1}
                                          suffix="×"
                                          value={
                                            store.settings.perFeature[feature]
                                              ?.speed ?? ""
                                          }
                                          placeholder="1"
                                          onValue$={(speed) => {
                                            const existing =
                                              store.settings.perFeature[
                                                feature
                                              ];
                                            setFeatureOverride(feature, {
                                              providerId:
                                                existing?.providerId ??
                                                store.settings
                                                  .defaultProviderId ??
                                                "",
                                              model: existing?.model,
                                              temperature:
                                                existing?.temperature,
                                              maxTokens: existing?.maxTokens,
                                              voice: existing?.voice,
                                              speed:
                                                speed !== null &&
                                                speed >= 0.25 &&
                                                speed <= 4
                                                  ? speed
                                                  : undefined,
                                              responseFormat:
                                                existing?.responseFormat,
                                              instructions:
                                                existing?.instructions,
                                            });
                                          }}
                                        />
                                      </div>
                                      <div class="sm:col-span-3">
                                        <label
                                          class="block text-[0.6rem] tracking-[0.2em] uppercase text-[var(--color-ink-light)] mb-1"
                                          style={{
                                            fontFamily:
                                              "var(--font-typewriter)",
                                          }}
                                        >
                                          Voice direction
                                        </label>
                                        <textarea
                                          value={
                                            store.settings.perFeature[feature]
                                              ?.instructions ?? ""
                                          }
                                          onInput$={(e) => {
                                            const instructions = (
                                              e.target as HTMLTextAreaElement
                                            ).value;
                                            const existing =
                                              store.settings.perFeature[
                                                feature
                                              ];
                                            setFeatureOverride(feature, {
                                              providerId:
                                                existing?.providerId ??
                                                store.settings
                                                  .defaultProviderId ??
                                                "",
                                              model: existing?.model,
                                              temperature:
                                                existing?.temperature,
                                              maxTokens: existing?.maxTokens,
                                              voice: existing?.voice,
                                              speed: existing?.speed,
                                              responseFormat:
                                                existing?.responseFormat,
                                              instructions:
                                                instructions || undefined,
                                            });
                                          }}
                                          placeholder="A calm literary-radio read, precise but not theatrical."
                                          class="w-full min-h-20 text-sm px-2 py-1.5 border border-[var(--color-paper-3)] bg-[var(--color-paper)] focus:border-[var(--color-vermilion)] focus:outline-none"
                                          style={{
                                            fontFamily: "var(--font-serif)",
                                            borderRadius: "2px",
                                          }}
                                        />
                                        <p
                                          class="mt-1 text-[0.6rem] text-[var(--color-ink-muted)]"
                                          style={{
                                            fontFamily:
                                              "var(--font-typewriter)",
                                          }}
                                        >
                                          Built-in voices include alloy, ash,
                                          ballad, coral, echo, fable, onyx,
                                          nova, sage, shimmer, verse, marin, and
                                          cedar. Voice direction works with
                                          modern speech models, not older tts-1
                                          models.
                                        </p>
                                      </div>
                                    </div>
                                  )}

                                  <button
                                    onClick$={() => {
                                      setFeatureOverride(feature, undefined);
                                      store.openFeature = null;
                                    }}
                                    class="text-[0.65rem] tracking-[0.15em] uppercase text-[var(--color-ink-muted)] hover:text-[var(--color-vermilion)]"
                                    style={{
                                      fontFamily: "var(--font-typewriter)",
                                    }}
                                  >
                                    Reset to defaults
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      },
                    )}
                  </div>
                </section>
              )}

            {/* ── Judgement model ── */}
            <JudgementModelSettings
              value={store.settings.judgement}
              onChange$={setJudgement}
            />

            <section class="folio p-5">
              <h2 class="mb-2 text-base font-semibold">
                Manuscript extraction
              </h2>
              <SiteSelect
                value={
                  store.settings.localExtraction === undefined
                    ? "automatic"
                    : store.settings.localExtraction
                      ? "local"
                      : "hosted"
                }
                ariaLabel="Quote extraction model"
                options={[
                  { value: "automatic", label: "Prefer on-device models" },
                  { value: "local", label: "On-device only" },
                  { value: "hosted", label: "Hosted extraction" },
                ]}
                onChange$={(mode) => {
                  store.settings = {
                    ...store.settings,
                    localExtraction:
                      mode === "automatic" ? undefined : mode === "local",
                  };
                  void persist();
                }}
              />
              <p class="mt-2 text-sm text-[var(--color-ink-muted)]">
                For on-device extraction, Twyne uses a configured LFM3 model
                first, then Gemma 4 E4B or E2B. Automatic can use hosted
                extraction when no supported local model is configured.
              </p>
            </section>

            {/* ── Scene pictures ── */}
            <SceneMediaSettingsPanel
              value={store.settings.sceneMedia}
              onChange$={setSceneMedia}
            />

            {/* ── Apparatus ── */}
            <section id="research" class="folio p-5">
              <h2
                class="text-base font-semibold mb-4"
                style={{ fontFamily: "var(--font-display)" }}
              >
                The Apparatus
              </h2>
              <div class="space-y-4">
                <div>
                  <label
                    class="block text-[0.6rem] tracking-[0.2em] uppercase text-[var(--color-ink-light)] mb-2"
                    style={{ fontFamily: "var(--font-typewriter)" }}
                  >
                    Default citation style
                  </label>
                  <div class="flex gap-1">
                    {(["mla", "apa", "chicago"] as const).map((s) => (
                      <button
                        key={s}
                        onClick$={() => {
                          void persistApparatusSettings({
                            ...buildApparatusSettings(store),
                            defaultCitationStyle: s,
                          });
                        }}
                        class={`flex-1 text-sm py-1.5 border ${
                          store.defaultCitationStyle === s
                            ? "border-[var(--color-vermilion)] text-[var(--color-vermilion)]"
                            : "border-[var(--color-paper-3)] text-[var(--color-ink-light)]"
                        }`}
                        style={{
                          fontFamily: "var(--font-typewriter)",
                          borderRadius: "2px",
                          textTransform: "uppercase",
                          letterSpacing: "0.1em",
                        }}
                        aria-pressed={store.defaultCitationStyle === s}
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                </div>

                <label class="flex items-center justify-between cursor-pointer">
                  <span
                    class="text-sm text-[var(--color-ink)]"
                    style={{ fontFamily: "var(--font-display)" }}
                  >
                    AI-enhance detected citations
                  </span>
                  <input
                    type="checkbox"
                    checked={store.aiEnhanceCitations}
                    onChange$={(e) => {
                      void persistApparatusSettings({
                        ...buildApparatusSettings(store),
                        aiEnhanceCitations: (e.target as HTMLInputElement)
                          .checked,
                      });
                    }}
                    class="sr-only"
                  />
                  <span
                    class={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                      store.aiEnhanceCitations
                        ? "bg-[var(--color-vermilion)]"
                        : "bg-[var(--color-paper-3)]"
                    }`}
                  >
                    <span
                      class={`inline-block h-3.5 w-3.5 transform rounded-full bg-[var(--color-paper)] transition-transform ${
                        store.aiEnhanceCitations
                          ? "translate-x-5"
                          : "translate-x-1"
                      }`}
                    />
                  </span>
                </label>

                <label class="flex items-center justify-between cursor-pointer">
                  <span
                    class="text-sm text-[var(--color-ink)]"
                    style={{ fontFamily: "var(--font-display)" }}
                  >
                    Flag missing sources
                  </span>
                  <input
                    type="checkbox"
                    checked={store.flagMissingSources}
                    onChange$={(e) => {
                      void persistApparatusSettings({
                        ...buildApparatusSettings(store),
                        flagMissingSources: (e.target as HTMLInputElement)
                          .checked,
                      });
                    }}
                    class="sr-only"
                  />
                  <span
                    class={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                      store.flagMissingSources
                        ? "bg-[var(--color-vermilion)]"
                        : "bg-[var(--color-paper-3)]"
                    }`}
                  >
                    <span
                      class={`inline-block h-3.5 w-3.5 transform rounded-full bg-[var(--color-paper)] transition-transform ${
                        store.flagMissingSources
                          ? "translate-x-5"
                          : "translate-x-1"
                      }`}
                    />
                  </span>
                </label>

                <label class="flex items-center justify-between gap-4 cursor-pointer">
                  <span>
                    <span
                      class="block text-sm text-[var(--color-ink)]"
                      style={{ fontFamily: "var(--font-display)" }}
                    >
                      Auto-insert researched footnotes
                    </span>
                    <span
                      class="mt-0.5 block text-[0.65rem] text-[var(--color-ink-muted)]"
                      style={{ fontFamily: "var(--font-typewriter)" }}
                    >
                      Place each new source beside the claim it was found for.
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    checked={store.autoInsertFootnotes}
                    onChange$={(e) => {
                      void persistApparatusSettings({
                        ...buildApparatusSettings(store),
                        autoInsertFootnotes: (e.target as HTMLInputElement)
                          .checked,
                      });
                    }}
                    class="sr-only"
                  />
                  <span
                    class={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                      store.autoInsertFootnotes
                        ? "bg-[var(--color-vermilion)]"
                        : "bg-[var(--color-paper-3)]"
                    }`}
                  >
                    <span
                      class={`inline-block h-3.5 w-3.5 transform rounded-full bg-[var(--color-paper)] transition-transform ${
                        store.autoInsertFootnotes
                          ? "translate-x-5"
                          : "translate-x-1"
                      }`}
                    />
                  </span>
                </label>

                <div class="pt-4 border-t border-dashed border-[var(--color-paper-3)] space-y-3">
                  <div>
                    <label
                      class="block text-[0.6rem] tracking-[0.2em] uppercase text-[var(--color-ink-light)] mb-1"
                      style={{ fontFamily: "var(--font-typewriter)" }}
                    >
                      Research provider
                    </label>
                    <SiteSelect
                      value={store.researchProvider}
                      ariaLabel="Research provider"
                      options={[
                        {
                          value: "hosted",
                          label: "Automatic",
                        },
                        {
                          value: "search-api",
                          label: "Search API key in this browser",
                        },
                        {
                          value: "model-web-search",
                          label: "Model endpoint web search",
                        },
                        { value: "web-mcp", label: "Your MCP servers" },
                      ]}
                      onChange$={(value) => {
                        void persistApparatusSettings({
                          ...buildApparatusSettings(store),
                          researchProvider:
                            value as ApparatusSettings["researchProvider"],
                        });
                      }}
                    />
                    <p
                      class="mt-1 text-[0.6rem] text-[var(--color-ink-muted)]"
                      style={{ fontFamily: "var(--font-typewriter)" }}
                    >
                      Automatic searches through your Twyne account when you are
                      signed in. Signed out, it uses your search key, then web
                      search from an OpenAI, Anthropic or Google model.
                    </p>
                  </div>

                  <div>
                    <label
                      class="block text-[0.6rem] tracking-[0.2em] uppercase text-[var(--color-ink-light)] mb-1"
                      style={{ fontFamily: "var(--font-typewriter)" }}
                    >
                      Max sources per search
                    </label>
                    <NumericStepper
                      density="compact"
                      ariaLabel="maximum sources per search"
                      min={1}
                      max={20}
                      value={store.maxResults}
                      onValue$={(value) => {
                        store.maxResults = Math.max(
                          1,
                          Math.min(20, value ?? 8),
                        );
                      }}
                      onCommit$={() => {
                        void persistApparatusSettings(
                          buildApparatusSettings(store),
                        );
                      }}
                    />
                  </div>

                  {store.researchProvider === "search-api" && (
                    <div class="space-y-3">
                      <div>
                        <label
                          class="block text-[0.6rem] tracking-[0.2em] uppercase text-[var(--color-ink-light)] mb-1"
                          style={{ fontFamily: "var(--font-typewriter)" }}
                        >
                          Search service
                        </label>
                        <SiteSelect
                          value={store.searchBackend.id}
                          ariaLabel="Search service"
                          options={SEARCH_BACKEND_IDS.map((id) => ({
                            value: id,
                            label: SEARCH_BACKENDS[id].label,
                          }))}
                          onChange$={(value) => {
                            store.searchBackend = {
                              ...store.searchBackend,
                              id: value as SearchBackendId,
                            };
                            void persistApparatusSettings(
                              buildApparatusSettings(store),
                            );
                          }}
                        />
                      </div>
                      <div>
                        <label
                          class="block text-[0.6rem] tracking-[0.2em] uppercase text-[var(--color-ink-light)] mb-1"
                          style={{ fontFamily: "var(--font-typewriter)" }}
                        >
                          API key
                        </label>
                        <input
                          type="password"
                          value={store.searchBackend.apiKey}
                          onInput$={(e) => {
                            store.searchBackend = {
                              ...store.searchBackend,
                              apiKey: (e.target as HTMLInputElement).value,
                            };
                          }}
                          onBlur$={() => {
                            void persistApparatusSettings(
                              buildApparatusSettings(store),
                            );
                          }}
                          class="w-full text-sm px-2 py-1.5 border border-[var(--color-paper-3)] bg-[var(--color-paper)] focus:border-[var(--color-vermilion)] focus:outline-none"
                          style={{
                            fontFamily: "var(--font-typewriter)",
                            borderRadius: "2px",
                          }}
                        />
                        <p
                          class="mt-1 text-[0.6rem] text-[var(--color-ink-muted)]"
                          style={{ fontFamily: "var(--font-typewriter)" }}
                        >
                          Stored in this browser and sent directly to{" "}
                          {SEARCH_BACKENDS[store.searchBackend.id].keyHint}.
                        </p>
                      </div>
                      <div>
                        <label
                          class="block text-[0.6rem] tracking-[0.2em] uppercase text-[var(--color-ink-light)] mb-1"
                          style={{ fontFamily: "var(--font-typewriter)" }}
                        >
                          Endpoint URL
                          {store.searchBackend.id === "custom"
                            ? ""
                            : " (optional)"}
                        </label>
                        <input
                          value={store.searchBackend.baseUrl}
                          onInput$={(e) => {
                            store.searchBackend = {
                              ...store.searchBackend,
                              baseUrl: (e.target as HTMLInputElement).value,
                            };
                          }}
                          onBlur$={() => {
                            void persistApparatusSettings(
                              buildApparatusSettings(store),
                            );
                          }}
                          placeholder={
                            SEARCH_BACKENDS[store.searchBackend.id]
                              .defaultUrl || "https://example.com/search"
                          }
                          class="w-full text-sm px-2 py-1.5 border border-[var(--color-paper-3)] bg-[var(--color-paper)] focus:border-[var(--color-vermilion)] focus:outline-none"
                          style={{
                            fontFamily: "var(--font-typewriter)",
                            borderRadius: "2px",
                          }}
                        />
                      </div>
                      {store.searchBackend.id === "custom" && (
                        <div>
                          <label
                            class="block text-[0.6rem] tracking-[0.2em] uppercase text-[var(--color-ink-light)] mb-1"
                            style={{ fontFamily: "var(--font-typewriter)" }}
                          >
                            Results path (optional)
                          </label>
                          <input
                            value={store.searchBackend.resultsPath}
                            onInput$={(e) => {
                              store.searchBackend = {
                                ...store.searchBackend,
                                resultsPath: (e.target as HTMLInputElement)
                                  .value,
                              };
                            }}
                            onBlur$={() => {
                              void persistApparatusSettings(
                                buildApparatusSettings(store),
                              );
                            }}
                            placeholder="data.results"
                            class="w-full text-sm px-2 py-1.5 border border-[var(--color-paper-3)] bg-[var(--color-paper)] focus:border-[var(--color-vermilion)] focus:outline-none"
                            style={{
                              fontFamily: "var(--font-typewriter)",
                              borderRadius: "2px",
                            }}
                          />
                          <p
                            class="mt-1 text-[0.6rem] text-[var(--color-ink-muted)]"
                            style={{ fontFamily: "var(--font-typewriter)" }}
                          >
                            Where the result array sits in the response. Left
                            blank, Twyne looks for the first array of objects
                            with a url.
                          </p>
                        </div>
                      )}
                    </div>
                  )}

                  {store.researchProvider === "model-web-search" && (
                    <p
                      class="text-[0.65rem] text-[var(--color-ink-muted)] leading-relaxed"
                      style={{ fontFamily: "var(--font-typewriter)" }}
                    >
                      Uses the Apparatus Web Search feature routing above.
                      OpenAI, Anthropic and Google models search the web
                      themselves, and only pages the search returned are kept.
                      Other providers are asked for sources without a live
                      search.
                    </p>
                  )}
                </div>
              </div>
            </section>

            <section class="folio p-5">
              <AccountKnowledge />
            </section>

            {/* ── MCP servers ── */}
            <section class="folio p-5">
              <h2
                class="text-base font-semibold mb-1"
                style={{ fontFamily: "var(--font-display)" }}
              >
                Knowledge bases
              </h2>
              <p
                class="text-[0.65rem] text-[var(--color-ink-muted)] leading-relaxed mb-4"
                style={{ fontFamily: "var(--font-typewriter)" }}
              >
                Connect MCP servers — a documentation search, a notes vault, a
                company wiki. Their tools answer claim checks when the research
                provider above is set to your MCP servers, and their documents
                are readable as sources either way.
              </p>

              <div class="space-y-4">
                {store.mcpServers.map((server, index) => (
                  <div
                    key={server.id}
                    class="border border-[var(--color-paper-3)] p-3 space-y-2"
                    style={{ borderRadius: "2px" }}
                  >
                    <div class="flex items-center gap-2">
                      <input
                        value={server.label}
                        onInput$={(e) => {
                          store.mcpServers[index] = {
                            ...server,
                            label: (e.target as HTMLInputElement).value,
                          };
                        }}
                        onBlur$={() => {
                          void persistApparatusSettings(
                            buildApparatusSettings(store),
                          );
                        }}
                        placeholder="Name"
                        class="flex-1 text-sm px-2 py-1.5 border border-[var(--color-paper-3)] bg-[var(--color-paper)] focus:border-[var(--color-vermilion)] focus:outline-none"
                        style={{
                          fontFamily: "var(--font-typewriter)",
                          borderRadius: "2px",
                        }}
                      />
                      <label
                        class="flex items-center gap-1 text-[0.6rem] uppercase tracking-[0.15em] text-[var(--color-ink-light)]"
                        style={{ fontFamily: "var(--font-typewriter)" }}
                      >
                        <input
                          type="checkbox"
                          checked={server.enabled}
                          onChange$={(e) => {
                            store.mcpServers[index] = {
                              ...server,
                              enabled: (e.target as HTMLInputElement).checked,
                            };
                            void persistApparatusSettings(
                              buildApparatusSettings(store),
                            );
                          }}
                        />
                        On
                      </label>
                      <button
                        type="button"
                        onClick$={() => {
                          store.mcpServers = store.mcpServers.filter(
                            (s) => s.id !== server.id,
                          );
                          void persistApparatusSettings(
                            buildApparatusSettings(store),
                          );
                        }}
                        class="text-[0.6rem] uppercase tracking-[0.15em] text-[var(--color-ink-light)] hover:text-[var(--color-vermilion)]"
                        style={{ fontFamily: "var(--font-typewriter)" }}
                      >
                        Remove
                      </button>
                    </div>

                    <input
                      value={server.url}
                      onInput$={(e) => {
                        store.mcpServers[index] = {
                          ...server,
                          url: (e.target as HTMLInputElement).value,
                        };
                      }}
                      onBlur$={() => {
                        void persistApparatusSettings(
                          buildApparatusSettings(store),
                        );
                      }}
                      placeholder="https://example.com/mcp"
                      class="w-full text-sm px-2 py-1.5 border border-[var(--color-paper-3)] bg-[var(--color-paper)] focus:border-[var(--color-vermilion)] focus:outline-none"
                      style={{
                        fontFamily: "var(--font-typewriter)",
                        borderRadius: "2px",
                      }}
                    />

                    <input
                      type="password"
                      value={server.bearerToken}
                      onInput$={(e) => {
                        store.mcpServers[index] = {
                          ...server,
                          bearerToken: (e.target as HTMLInputElement).value,
                        };
                      }}
                      onBlur$={() => {
                        void persistApparatusSettings(
                          buildApparatusSettings(store),
                        );
                      }}
                      placeholder="Bearer token (optional)"
                      class="w-full text-sm px-2 py-1.5 border border-[var(--color-paper-3)] bg-[var(--color-paper)] focus:border-[var(--color-vermilion)] focus:outline-none"
                      style={{
                        fontFamily: "var(--font-typewriter)",
                        borderRadius: "2px",
                      }}
                    />

                    <div class="flex flex-wrap items-center gap-3">
                      <SiteSelect
                        value={server.connection}
                        ariaLabel={`Connection mode for ${server.label || "MCP server"}`}
                        class="mcp-connection-select"
                        options={[
                          { value: "auto", label: "Direct, then relay" },
                          { value: "direct", label: "Direct only" },
                          {
                            value: "proxy",
                            label: "Relay through Twyne",
                          },
                        ]}
                        onChange$={(value) => {
                          store.mcpServers[index] = {
                            ...server,
                            connection: value as McpServerConfig["connection"],
                          };
                          void persistApparatusSettings(
                            buildApparatusSettings(store),
                          );
                        }}
                      />

                      <input
                        value={server.searchToolName}
                        onInput$={(e) => {
                          store.mcpServers[index] = {
                            ...server,
                            searchToolName: (e.target as HTMLInputElement)
                              .value,
                          };
                        }}
                        onBlur$={() => {
                          void persistApparatusSettings(
                            buildApparatusSettings(store),
                          );
                        }}
                        placeholder="Search tool (auto)"
                        class="text-xs px-2 py-1 border border-[var(--color-paper-3)] bg-[var(--color-paper)] focus:border-[var(--color-vermilion)] focus:outline-none"
                        style={{
                          fontFamily: "var(--font-typewriter)",
                          borderRadius: "2px",
                        }}
                      />

                      <label
                        class="flex items-center gap-1 text-[0.6rem] uppercase tracking-[0.15em] text-[var(--color-ink-light)]"
                        style={{ fontFamily: "var(--font-typewriter)" }}
                      >
                        <input
                          type="checkbox"
                          checked={server.exposeToModel}
                          onChange$={(e) => {
                            store.mcpServers[index] = {
                              ...server,
                              exposeToModel: (e.target as HTMLInputElement)
                                .checked,
                            };
                            void persistApparatusSettings(
                              buildApparatusSettings(store),
                            );
                          }}
                        />
                        Offer tools while writing
                      </label>

                      <button
                        type="button"
                        disabled={store.mcpProbeBusy === server.id}
                        onClick$={async () => {
                          store.mcpProbeBusy = server.id;
                          store.mcpProbes = {
                            ...store.mcpProbes,
                            [server.id]: "Connecting…",
                          };
                          const report = await probeMcpServer(
                            store.mcpServers[index],
                            convexClientSig.value ?? null,
                          );
                          store.mcpProbes = {
                            ...store.mcpProbes,
                            [server.id]: report,
                          };
                          store.mcpProbeBusy = null;
                        }}
                        class="text-[0.6rem] uppercase tracking-[0.15em] px-2 py-1 border border-[var(--color-paper-3)] hover:border-[var(--color-vermilion)] disabled:opacity-50"
                        style={{
                          fontFamily: "var(--font-typewriter)",
                          borderRadius: "2px",
                        }}
                      >
                        {store.mcpProbeBusy === server.id ? "…" : "Test"}
                      </button>
                    </div>

                    {store.mcpProbes[server.id] && (
                      <p
                        class="text-[0.6rem] text-[var(--color-ink-muted)] leading-relaxed whitespace-pre-line"
                        style={{ fontFamily: "var(--font-typewriter)" }}
                      >
                        {store.mcpProbes[server.id]}
                      </p>
                    )}
                  </div>
                ))}

                <button
                  type="button"
                  onClick$={() => {
                    store.mcpServers = [
                      ...store.mcpServers,
                      {
                        ...DEFAULT_MCP_SERVER,
                        id: `mcp-${crypto.randomUUID().slice(0, 8)}`,
                      },
                    ];
                  }}
                  class="text-[0.65rem] uppercase tracking-[0.15em] px-3 py-1.5 border border-[var(--color-paper-3)] hover:border-[var(--color-vermilion)]"
                  style={{
                    fontFamily: "var(--font-typewriter)",
                    borderRadius: "2px",
                  }}
                >
                  Add server
                </button>
              </div>
            </section>

            {/* ── Advanced ── */}
            <section class="folio p-5">
              <h2
                class="text-base font-semibold mb-4"
                style={{ fontFamily: "var(--font-display)" }}
              >
                Advanced
              </h2>
              <div class="space-y-4">
                <label class="flex items-center justify-between cursor-pointer">
                  <div>
                    <span
                      class="text-sm text-[var(--color-ink)] block"
                      style={{ fontFamily: "var(--font-display)" }}
                    >
                      Show provider tags
                    </span>
                    <span
                      class="text-[0.65rem] text-[var(--color-ink-muted)]"
                      style={{ fontFamily: "var(--font-typewriter)" }}
                    >
                      Display which AI served each response
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={store.settings.showProviderTags}
                    onChange$={(e) => {
                      store.settings = {
                        ...store.settings,
                        showProviderTags: (e.target as HTMLInputElement)
                          .checked,
                      };
                      void persist();
                    }}
                    class="sr-only"
                  />
                  <span
                    class={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                      store.settings.showProviderTags
                        ? "bg-[var(--color-vermilion)]"
                        : "bg-[var(--color-paper-3)]"
                    }`}
                  >
                    <span
                      class={`inline-block h-3.5 w-3.5 transform rounded-full bg-[var(--color-paper)] transition-transform ${
                        store.settings.showProviderTags
                          ? "translate-x-5"
                          : "translate-x-1"
                      }`}
                    />
                  </span>
                </label>

                <div class="pt-3 border-t border-dashed border-[var(--color-paper-3)]">
                  <button
                    onClick$={() => {
                      store.showResetDialog = true;
                    }}
                    class="text-[0.65rem] tracking-[0.15em] uppercase text-[var(--color-vermilion)] hover:text-[var(--color-vermilion-2)]"
                    style={{ fontFamily: "var(--font-typewriter)" }}
                  >
                    Reset all AI settings
                  </button>
                </div>

                <div class="p-3 bg-[var(--color-paper-soft)] border border-[var(--color-paper-3)]">
                  <p
                    class="text-[0.65rem] text-[var(--color-ink-muted)] leading-relaxed"
                    style={{ fontFamily: "var(--font-typewriter)" }}
                  >
                    <strong
                      class="text-[var(--color-ink-light)]"
                      style={{ fontFamily: "var(--font-display)" }}
                    >
                      Privacy note
                    </strong>
                    <br />
                    Your API keys are stored only in your browser&apos;s
                    IndexedDB. Remote requests, including your key and the text
                    you send, pass through Twyne to your chosen provider. The
                    relay does not store or log them. Local models connect
                    directly from your device.
                  </p>
                </div>
              </div>
            </section>
          </div>
        )}
      </div>

      {/* Toast */}
      {store.toast && (
        <div
          class="fixed bottom-6 right-6 z-50 px-4 py-2.5 bg-[var(--color-ink)] text-[var(--color-paper)]"
          style={{
            fontFamily: "var(--font-typewriter)",
            fontSize: "0.75rem",
            letterSpacing: "0.15em",
            textTransform: "uppercase",
            borderRadius: "2px",
          }}
        >
          {store.toast}
        </div>
      )}

      <ThemedDialog
        open={store.showResetDialog}
        title="Reset all AI settings?"
        message="This removes saved providers, models, and keys from the current browser and restores Twyne's defaults."
        confirmLabel="Reset settings"
        tone="danger"
        onCancel$={() => {
          store.showResetDialog = false;
        }}
        onConfirm$={resetAll}
      />
    </div>
  );
});

export const head: DocumentHead = {
  title: "Preferences · Twyne",
  meta: [
    {
      name: "description",
      content:
        "Configure language, appearance, AI providers, models, and research settings for Twyne.",
    },
  ],
};
