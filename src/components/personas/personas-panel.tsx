import { DestinationTag } from "../ui/destination-tag";
import { HoldToConfirm } from "../ui/hold-to-confirm";
import { aiConsequenceFor } from "../../utils/consequence";
import { runRoomAnalysis } from "../../utils/room-analysis";
import { timeAgo as formatTimeAgo } from "../../utils/time-ago";
import { PREFERENCES_APPLIED } from "../../utils/preference-outbox";
import {
  CardBust,
  CardNotice,
  CheckIcon,
  CloseIcon,
  DownIcon,
  ExpandIcon,
  FileIcon,
  FixIcon,
  LaterIcon,
  MicIcon,
  OPEN_FULL_THREAD_EVENT,
  ReplyIcon,
  SendIcon,
  SpeakerFace,
  takeFullThread,
  UpIcon,
  type OpenFullThreadDetail,
} from "../editor/card-parts";
import { GroundedNote } from "./grounded-note";
import { NoteEvidenceList } from "./note-evidence-list";
import { evidenceFields, noteEvidence } from "../../utils/note-evidence";
import type { PersonaExtractionReading } from "../../utils/persona-research";
import { currentModelLocale } from "../../i18n/model-language";
import { askJudgement } from "../../utils/judgement-client";
import {
  component$,
  useStore,
  $,
  useSignal,
  useStylesScoped$,
  useVisibleTask$,
  noSerialize,
  type NoSerialize,
  sync$,
} from "@qwik.dev/core";
import { Link } from "@qwik.dev/router";
import { useConvexClient } from "../../utils/convex-context";
import { renderMarkdown } from "../../utils/markdown";
import {
  clearNoteDecision,
  decisionsDigest,
  loadNoteDecisions,
  saveNoteDecision,
  withoutSettled,
  type NoteDecision,
  type NoteDecisionKind,
} from "../../utils/note-decisions";
import {
  downloadBlob,
  exportRoomAnalysisMarkdown,
  safeFilename,
} from "../../utils/exchange";
import { api } from "../../../convex/_generated/api";
import type {
  PersonaFeedback,
  Persona,
  PersonaNotePayload,
  ProjectBrief,
  PersonaReply,
  RoomSettings,
  AssistanceLevel,
  SuggestionKind,
  RoomAnalysis,
} from "../../types";
import { DEFAULT_ROOM_SETTINGS } from "../../types";
import { loadDraftText } from "../../utils/anti-tabula-rasa";
import { PERSONAS as DEFAULT_PERSONAS } from "../../utils/personas";
import { PersonaMasthead, PersonaPortrait } from "./persona-portrait";
import { openLiveVoice } from "../../utils/live-voice-workspace";
import { toAgentPersona } from "../../../convex/agentPrompts";
import { loadPersonasFromIdb } from "../../utils/idb";
import {
  savePersonaNoteLocally,
  loadPersonaNotesLocally,
  addPersonaReplyLocally,
  loadPersonaRepliesLocally,
  strikeRoomLocally,
  loadRoomSettingsLocally,
  saveRoomSettingsLocally,
} from "../../utils/convex-sync";
import {
  snapshotFromRecord,
  textSnapshot,
  type GenerationStreamSnapshot,
} from "../../utils/generation-stream";
import {
  runClientAgent,
  runClientRewrite,
  normalizeAiSettings,
  hasConfiguredAiProvider,
} from "../../utils/ai-client";
import {
  createEditorialNoteReviewer,
  reviewEditorialNote,
} from "../../utils/editorial-note-review";
import type { AiSettings } from "../../types";
import {
  loadAiSettingsFromIdb,
  loadWriterSettingsFromIdb,
  loadRoomAnalysisFromIdb,
  saveRoomAnalysisToIdb,
} from "../../utils/idb";
import { useAuth } from "../../utils/auth-context";
import {
  draftReadiness,
  MIN_EDITOR_WORDS,
  MIN_MARKUP_WORDS,
} from "../../utils/draft-thresholds";
import { ApplicationNotice } from "../ui/application-notice";
import { Icon } from "../ui/icon";
import { RoomTalk } from "./room-talk";
import { SpeakButton } from "../ui/speak-button";
import { SpeechTransport } from "../ui/speech-transport";
import { EditorialLoader } from "../ui/editorial-loader";
import { EditorialActivity } from "../ui/editorial-activity";
import { NumericStepper } from "../ui/numeric-stepper";
import { ANALYSIS_READING_ID, speakQueue } from "../../utils/speech";
import type { AppError } from "../../types/application-errors";
import {
  createAppError,
  isAppError,
  normalizeApplicationError,
} from "../../utils/application-errors";
import { reportApplicationDiagnostic } from "../../utils/application-diagnostics";
import {
  capturePostHogEvent,
  getPostHogIdentityContext,
} from "../../utils/posthog-context";
import {
  currentTrajectoryDigest,
  noteExplicitConvene,
  setBackgroundRoomEnabled,
  WORD_DELTA_THRESHOLD,
  type BackgroundRoomSnapshot,
} from "../../utils/background-room";

/* ── Types ──────────────────────────────────────────────────────── */

interface PersonasStore {
  feedback: PersonaFeedback[];
  /** Latest manuscript text, so quotations in notes link to live passages. */
  manuscript: string;
  /** What the writer decided about notes: meant as written, or for later. */
  decisions: NoteDecision[];
  aiFeedback: Record<
    string,
    { sentiment: "positive" | "negative"; reason?: string }
  >;
  isGenerating: boolean;
  expandedFeedback: Set<string>;
  /** The note open in the full-note sheet, by its card key. */
  openNoteKey: string | null;
  /** When true, note bodies are clamped to a few lines until clicked open. */
  compactView: boolean;
  personas: Persona[];
  /** Open the reply box for a given note. */
  replyingTo: string | null;
  /** Whether a per-persona reply is in flight. */
  isReplying: boolean;
  /** Persona ids the user has pinned in the active convene. */
  pinnedPersonas: Set<string>;
  /** Last room action error, if any. */
  conveneError: AppError | null;
  /** Replies keyed by noteId. */
  repliesByNote: Record<string, PersonaReply[]>;
  replyFailures: Record<
    string,
    { replyId: string; message: string; authorHint?: string }
  >;
  /**
   * Notes still being written, keyed by persona id, and the reply still being
   * written, keyed by note id. Both hold the stream snapshot so far, text,
   * reasoning, and which of the two is currently arriving.
   *
   * Kept apart from `feedback` and `repliesByNote` on purpose: those are the
   * record, persisted and synced, and a half-finished sentence does not
   * belong in a record. They are rendered beside it and cleared the moment
   * the real thing lands.
   */
  streamingNotes: Record<string, GenerationStreamSnapshot>;
  freshNoteIds: string[];
  streamingReplies: Record<string, GenerationStreamSnapshot>;
  /** The room's verdict as it is being written, during a full analysis. */
  streamingSynthesis: string;
  /** When true, group feedback by persona (latest + count). */
  groupByPersona: boolean;
  /** Expanded persona ids (for the per-persona "see older" toggle). */
  expandedPersonas: Set<string>;
  /** Draft text the writer is composing in the reply box. */
  replyDraft: string;
  /** Active note id being replied to. */
  replyNoteId: string | null;
  /** Provider that served the last successful model-dependent action. */
  lastProvider: string | null;
  /** Whether sync has completed since sign-in. */
  hydrated: boolean;
  /** Cached Convex client ref (noSerialize so Qwik doesn't try to ship it). */
  clientRef: NoSerialize<ReturnType<typeof useConvexClient>["value"]> | null;
  /** Brief snapshot captured at convene time (for the running notes). */
  convenedBriefTitle: string | null;
  /** Tunable assistance settings for the room. */
  roomSettings: RoomSettings;
  /** Whether the room-settings disclosure is open. */
  settingsOpen: boolean;
  /** Whether the cast + controls header is collapsed to give the notes room. */
  controlsCollapsed: boolean;
  /** Whether a proactive markup pass is running. */
  isMarkingUp: boolean;
  /** Note id whose "ask for a fix" request is in flight. */
  fixingNoteId: string | null;
  /** Large-edit budget spent in the current session (paragraph-class). */
  largeEditsUsed: number;
  /** Total proposals made in the current session. */
  proposalsUsed: number;
  /** Loaded BYOK settings (null until hydrated). */
  aiSettings: AiSettings | null;
  /** Private writer context used to address the writer directly. */
  writerProfile: import("../../types").WriterProfile;
  /** The expanded full-page cast analysis, when generated. */
  analysis: RoomAnalysis | null;
  /** Whether the full-analysis pass is in flight. */
  isAnalyzing: boolean;
  /** Whether the full-screen analysis modal is open. */
  analysisOpen: boolean;
  /** Persona ids whose memo is collapsed in the full-analysis modal. */
  analysisCollapsed: Record<string, boolean>;
  /** Persona id (or "synthesis") most recently copied, for a brief confirmation. */
  analysisCopiedId: string | null;
  /** Live status of the background room, for the footer indicator. */
  backgroundRoom: BackgroundRoomSnapshot | null;
  /** What the stream shows: everything, the notes, or the talk around them. */
  stream: RoomStream;
}

/**
 * A note is a room message pinned to a passage; talk is everything else said
 * between the writer and the editors. One stream holds both.
 */
type RoomStream = "all" | "notes" | "talk";

const ROOM_STREAMS: ReadonlyArray<{
  id: RoomStream;
  icon: "list" | "quote" | "chat";
  label: string;
  title: string;
}> = [
  {
    id: "all",
    icon: "list",
    label: "Everything",
    title: "Notes and talk together",
  },
  {
    id: "notes",
    icon: "quote",
    label: "Notes",
    title: "Only the notes pinned to passages",
  },
  {
    id: "talk",
    icon: "chat",
    label: "Talk",
    title: "Only what you and the editors have said to each other",
  },
];

interface PersonasPanelProps {
  brief: ProjectBrief | null;
  activeFolioId: string;
}

/** Effective assistance level for a persona (per-persona override wins). */
function effectiveLevel(
  settings: RoomSettings,
  personaId: string,
): AssistanceLevel {
  return settings.perPersona?.[personaId] ?? settings.level;
}

function localDraftValidationError(
  operation: string,
  validationKey: "draft_too_short" | "required" = "draft_too_short",
): AppError {
  return createAppError("VALIDATION_FAILED", {
    source: "validation",
    validationKey,
    metadata: { feature: "personas", operation, kind: "local-readiness" },
  });
}

function providerUnavailableError(operation: string): AppError {
  return createAppError("PROVIDER_ERROR", {
    source: "provider",
    recovery: { action: "retry", canRetry: true },
    metadata: { feature: "personas", operation },
  });
}

function providerConfigurationError(operation: string): AppError {
  return createAppError("CONFIGURATION_ERROR", {
    source: "application",
    recovery: { action: "choose-provider", canRetry: false },
    metadata: { feature: "personas", operation },
  });
}

function malformedProviderResponseError(operation: string): AppError {
  return createAppError("MALFORMED_RESPONSE", {
    source: "provider",
    metadata: { feature: "personas", operation },
  });
}

function normalizePersonaError(
  scope: string,
  thrown: unknown,
  source: "application" | "convex" | "provider",
  operation: string,
): AppError {
  const metadata = { feature: "personas", operation };
  reportApplicationDiagnostic(scope, thrown, metadata);
  return normalizeApplicationError(thrown, { source, metadata });
}

/* ── Rewrite anchor selection (deterministic edit targets) ─────── */

function pickAnchorSentences(
  text: string,
  personaIds: string[],
): Record<string, string> {
  const sentences: string[] = [];
  for (const paragraph of text.split(/\n+/)) {
    const matches = paragraph.match(/[^.!?]+[.!?]+(?=\s|$)/g) ?? [];
    for (const raw of matches) {
      const sentence = raw.trim();
      if (sentence.split(/\s+/).length >= 6) sentences.push(sentence);
    }
  }
  if (sentences.length === 0) return {};

  const used = new Set<number>();
  const take = (start: number): string | undefined => {
    for (let step = 0; step < sentences.length; step++) {
      const i = (start + step) % sentences.length;
      if (!used.has(i)) {
        used.add(i);
        return sentences[i];
      }
    }
    return undefined;
  };

  const longest = sentences.reduce(
    (best, s, i) => (s.length > sentences[best].length ? i : best),
    0,
  );
  const evidence = sentences.findIndex((s) =>
    /\d|percent|study|studies|research|according to|evidence/i.test(s),
  );
  const claim = sentences.findIndex((s) =>
    /\b(must|should|clearly|obviously|always|never|every|all of|no one|undeniabl)/i.test(
      s,
    ),
  );

  const preferred: Record<string, number> = {
    reader: 0,
    editor: longest,
    devil: claim >= 0 ? claim : Math.floor(sentences.length / 2),
    scholar: evidence >= 0 ? evidence : Math.floor((sentences.length * 2) / 3),
    angel: Math.floor(sentences.length / 3),
  };

  const result: Record<string, string> = {};
  for (const id of personaIds) {
    if (id in preferred) {
      const s = take(preferred[id]);
      if (s) result[id] = s;
    }
  }
  let cursor = 0;
  for (const id of personaIds) {
    if (result[id] !== undefined || id in preferred) continue;
    const s = take(cursor++ % sentences.length);
    if (s) result[id] = s;
  }
  return result;
}

/* ── Component ──────────────────────────────────────────────────── */

export const PersonasPanel = component$(
  ({ brief, activeFolioId }: PersonasPanelProps) => {
    const clientSig = useConvexClient();
    const auth = useAuth();
    const store = useStore<PersonasStore>({
      feedback: [],
      manuscript: "",
      decisions: [],
      aiFeedback: {},
      isGenerating: false,
      expandedFeedback: new Set(),
      openNoteKey: null,
      compactView: false,
      personas: DEFAULT_PERSONAS,
      replyingTo: null,
      isReplying: false,
      pinnedPersonas: new Set(),
      conveneError: null,
      repliesByNote: {},
      replyFailures: {},
      streamingNotes: {},
      freshNoteIds: [],
      streamingReplies: {},
      streamingSynthesis: "",
      groupByPersona: true,
      expandedPersonas: new Set(),
      replyDraft: "",
      replyNoteId: null,
      lastProvider: null,
      hydrated: false,
      clientRef: null,
      convenedBriefTitle: null,
      roomSettings: DEFAULT_ROOM_SETTINGS,
      settingsOpen: false,
      controlsCollapsed: false,
      isMarkingUp: false,
      fixingNoteId: null,
      largeEditsUsed: 0,
      proposalsUsed: 0,
      aiSettings: null,
      writerProfile: {
        displayName: "",
        personalFacts: "",
        feedbackStyle: "balanced",
        feedbackNotes: "",
      },
      analysis: null,
      isAnalyzing: false,
      analysisOpen: false,
      analysisCollapsed: {},
      analysisCopiedId: null,
      backgroundRoom: null,
      stream: "all",
    });

    // A margin card's expand button opens the same full-note sheet as the
    // card's own button here, so a note has one expanded view wherever it
    // was read.
    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(({ track, cleanup }) => {
      // Re-run as notes load, so a request made before they arrived lands.
      track(() => store.feedback.length);
      const open = (event?: Event) => {
        const request = takeFullThread(
          "note",
          (event as CustomEvent<OpenFullThreadDetail> | undefined)?.detail,
          (id) => store.feedback.some((f) => f.noteId === id),
        );
        if (request) store.openNoteKey = request.id;
      };
      window.addEventListener(OPEN_FULL_THREAD_EVENT, open);
      open();
      cleanup(() => window.removeEventListener(OPEN_FULL_THREAD_EVENT, open));
    });

    /* The full-note sheet follows `openNoteKey`: showModal when a card opens
       it, close when the key clears or its note is gone (a cleared room). */
    const noteSheet = useSignal<HTMLDialogElement>();
    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(({ track }) => {
      const key = track(() => store.openNoteKey);
      const present = track(() =>
        store.feedback.some(
          (f) => (f.noteId ?? `${f.personaId}-${f.timestamp}`) === key,
        ),
      );
      const el = track(() => noteSheet.value);
      if (!el) return;
      if (key && present && !el.open) el.showModal();
      else if ((!key || !present) && el.open) el.close();
    });
    // `autoFocus` only fires as a modal opens, so a reply box added to an
    // already-open sheet is focused by hand.
    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(({ track }) => {
      const replying = track(() => store.replyingTo);
      track(() => store.openNoteKey);
      const el = noteSheet.value;
      if (!replying || !el?.open) return;
      requestAnimationFrame(() =>
        el.querySelector<HTMLTextAreaElement>(".board-compose__input")?.focus(),
      );
    });
    // Escape closes the sheet and stops there. Marked handled before Qwik's
    // document-level listeners run, so the board behind it stays open.
    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(({ track, cleanup }) => {
      // Tracked: the dialog can be re-created when the feed first fills.
      const el = track(() => noteSheet.value);
      if (!el) return;
      const onKey = (event: KeyboardEvent) => {
        if (event.key !== "Escape" || !el.open) return;
        const target = event.target as Element | null;
        // Leave an open menu or picker inside the sheet its own Escape.
        if (target?.closest('[aria-expanded="true"], select')) return;
        event.preventDefault();
        el.close();
      };
      el.addEventListener("keydown", onKey);
      cleanup(() => el.removeEventListener("keydown", onKey));
    });

    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(async () => {
      // Custom personas from IDB / Convex.
      const custom = await loadPersonasFromIdb();
      if (custom && custom.length > 0) store.personas = custom;

      // Hydrate previously-saved notes & replies + room settings.
      const [notes, replies, settings] = await Promise.all([
        loadPersonaNotesLocally(activeFolioId),
        loadPersonaRepliesLocally(activeFolioId),
        loadRoomSettingsLocally(),
      ]);
      if (notes.length > 0) store.feedback = notes;
      store.decisions = await loadNoteDecisions(activeFolioId);
      store.roomSettings = settings;
      const grouped: Record<string, PersonaReply[]> = {};
      for (const r of replies) {
        (grouped[r.noteId] ??= []).push(r);
      }
      store.repliesByNote = grouped;

      // Load BYOK settings (client-side only, keys never touch the server).
      const [aiRaw, writerSettings] = await Promise.all([
        loadAiSettingsFromIdb(),
        loadWriterSettingsFromIdb(),
      ]);
      store.aiSettings = normalizeAiSettings(aiRaw);
      store.writerProfile = writerSettings.profile;
      const savedAnalysis = await loadRoomAnalysisFromIdb(activeFolioId);
      if (savedAnalysis && !store.analysis) store.analysis = savedAnalysis;

      // Capture the live Convex client (noSerialize keeps Qwik happy).
      if (clientSig.value) {
        store.clientRef = noSerialize(clientSig.value);
      }

      store.hydrated = true;
    });

    useStylesScoped$(`
    .portrait-icon {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 1.6rem;
      height: 1.6rem;
      border-radius: 999px;
      color: var(--frame-color, var(--color-ink));
      background: var(--color-paper-soft);
      border: 1px solid var(--frame-color, var(--color-paper-3));
      font-size: 0.85rem;
      flex-shrink: 0;
    }

    .clipping {
      background: var(--color-paper);
      border: 1px solid
        color-mix(in srgb, var(--clip-color, var(--color-paper-3)) 38%, var(--color-paper-3));
      box-shadow:
        0 1px 0 rgba(255,255,255,0.7) inset,
        0 8px 16px -14px rgba(31,27,22,0.35);
      border-radius: 2px;
    }
    .clipping.is-pinned { cursor: pointer; }
    .clipping.is-pinned:hover {
      box-shadow:
        0 1px 0 rgba(255,255,255,0.7) inset,
        0 10px 20px -12px rgba(31,27,22,0.45);
    }

    /* The cast as a row of faces, overlapping like a table seen side-on;
       each lifts forward when pointed at, and opens a conversation. */
    .cast-faces {
      display: flex;
      align-items: center;
      padding-left: 0.3rem;
    }
    .cast-faces > li + li { margin-left: -0.45rem; }
    .cast-face {
      display: block;
      border-radius: 50%;
      transition: transform 180ms cubic-bezier(0.2, 0.7, 0.2, 1);
    }
    .cast-face:hover,
    .cast-face:focus-visible {
      position: relative;
      z-index: 1;
      transform: translateY(-2px) scale(1.18);
    }
    .cast-face:focus-visible { outline: 2px solid var(--color-vermilion); outline-offset: 2px; }

    .convene-btn {
      width: 100%;
      font-family: var(--font-typewriter);
      letter-spacing: 0.18em;
      text-transform: uppercase;
      font-size: 0.6875rem;
      padding: 0.55rem 0.75rem;
      background: var(--color-ink);
      color: var(--color-paper);
      border: 1px solid var(--color-ink);
      border-radius: 2px;
      transition: background 0.2s ease;
      cursor: pointer;
    }
    .convene-btn:hover:not(:disabled) {
      background: var(--color-vermilion-2);
      border-color: var(--color-vermilion-2);
    }
    .convene-btn:disabled { opacity: 0.5; cursor: not-allowed; }

    .room-btn-title {
      display: block;
      font-family: var(--font-typewriter);
      letter-spacing: 0.12em;
      text-transform: uppercase;
      font-size: 0.6875rem;
    }

    .markup-btn {
      width: 100%;
      padding: 0.55rem 0.75rem;
      background: var(--color-paper);
      color: var(--color-ink);
      border: 1px solid var(--color-ink-light);
      border-radius: 2px;
      cursor: pointer;
      transition: border-color 0.2s ease, background 0.2s ease;
    }
    .markup-btn:hover:not(:disabled) {
      border-color: var(--color-vermilion);
      background: var(--color-paper-soft);
    }
    .markup-btn:disabled { opacity: 0.5; cursor: not-allowed; }

    .room-btn-link {
      display: block;
      width: 100%;
      padding: 0.2rem 0;
      text-align: center;
      font-family: var(--font-typewriter);
      font-size: 0.6875rem;
      letter-spacing: 0.15em;
      text-transform: uppercase;
      color: var(--color-ink-muted);
      cursor: pointer;
    }
    .room-btn-link:hover:not(:disabled) { color: var(--color-vermilion); }
    .room-btn-link:disabled { opacity: 0.6; cursor: not-allowed; }

    .provider-pill {
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
      padding: 0.15rem 0.55rem;
      border: 1px solid var(--color-paper-3);
      border-radius: 999px;
      font-family: var(--font-typewriter);
      font-size: 0.6rem;
      letter-spacing: 0.18em;
      text-transform: uppercase;
      color: var(--color-ink-muted);
      background: var(--color-paper-soft);
    }
    .provider-pill[data-provider="local"] { color: var(--color-vermilion); border-color: var(--color-vermilion); }
    .provider-pill[data-provider="anthropic"],
    .provider-pill[data-provider="openai"],
    .provider-pill[data-provider="rivet"],
    .provider-pill[data-provider="portkey"] { color: var(--color-accent-green); border-color: var(--color-accent-green); }

  `);

    /* ── Convene the room ──────────────────────────────────────── */

    const requestFeedback = $(async () => {
      store.isGenerating = true;
      store.conveneError = null;
      store.convenedBriefTitle = brief?.answers.workingTitle ?? null;
      try {
        const draftText = await readCurrentDraftText();
        const readiness = draftReadiness(draftText, MIN_EDITOR_WORDS);
        if (!readiness.ok) {
          store.conveneError = localDraftValidationError("convene-room");
          store.lastProvider = null;
          return;
        }
        const client =
          auth.value.provider === "convex" && auth.value.user
            ? clientSig.value
            : null;
        // What the writer has been doing since the room last read. Costs
        // nothing to fetch and lets the editors respond to a direction rather
        // than to a cold snapshot.
        const decisions = await loadNoteDecisions(activeFolioId);
        const trajectory = [
          await currentTrajectoryDigest(),
          decisionsDigest(decisions, draftText),
        ]
          .filter(Boolean)
          .join("\n\n");
        const posthogIdentity = await getPostHogIdentityContext();
        let responses: Array<{
          personaId: string;
          text: string;
          type: PersonaFeedback["type"];
          provider: string;
          anchor?: string;
          anchors?: string[];
          extractions?: PersonaExtractionReading[];
          traceId?: string;
        }> = [];

        // ── Try client-side AI first (BYOK) ─────────────────────────
        // Read at the action boundary: another tab or the Settings route may
        // have switched BYOK off since this panel was hydrated.
        const settings = normalizeAiSettings(await loadAiSettingsFromIdb());
        store.aiSettings = settings;
        const hasByok = hasConfiguredAiProvider(settings);
        if (hasByok && settings) {
          try {
            const clientResults = await Promise.all(
              store.personas.map(async (p) => {
                const req = {
                  persona: toAgentPersona(p),
                  brief: brief ?? null,
                  draftText,
                  writerProfile: store.writerProfile,
                  trajectory,
                  instruction: "feedback" as const,
                };
                const reviewer = client
                  ? createEditorialNoteReviewer(
                      (request) =>
                        askJudgement(client, {
                          ...request,
                          state: Object.fromEntries(
                            Object.entries(request.state).map(
                              ([key, value]) => [
                                key,
                                typeof value === "string"
                                  ? value
                                  : JSON.stringify(value),
                              ],
                            ),
                          ),
                        }),
                      {
                        draft: draftText,
                        brief: brief ?? null,
                        persona: p,
                        profile: store.writerProfile,
                        operation: "feedback",
                      },
                    )
                  : undefined;
                const res = await runClientAgent(
                  "persona-feedback",
                  req,
                  settings,
                  // Each editor writes into their own slot, so five of them
                  // filling in at once reads as five people at a table rather
                  // than one queue.
                  (snapshot) => {
                    store.streamingNotes = {
                      ...store.streamingNotes,
                      [p.id]: snapshot,
                    };
                  },
                  reviewer
                    ? {
                        review: reviewer,
                      }
                    : undefined,
                  client,
                );
                // The finished text is deliberately left on screen: the filed
                // cards are only built once all five editors are in, so
                // clearing here would blank an editor who finished early and
                // leave a hole until the slowest one lands.
                return res
                  ? {
                      personaId: p.id,
                      text: res.text,
                      type: res.type,
                      provider:
                        res.provider as (typeof responses)[0]["provider"],
                      anchor: res.anchor,
                      anchors: res.anchors,
                      extractions: res.extractions,
                      traceId: res.traceId,
                    }
                  : null;
              }),
            );
            if (clientResults.every(Boolean)) {
              responses = clientResults as typeof responses;
              if (
                responses.some(
                  (response) =>
                    !response.text.trim() || response.provider === "local",
                )
              ) {
                store.lastProvider = null;
                store.conveneError =
                  malformedProviderResponseError("convene-room");
                return;
              }
              store.lastProvider = `client-${responses[0]!.provider}`;
            } else {
              store.lastProvider = null;
              store.conveneError = providerUnavailableError("convene-room");
              return;
            }
          } catch (err) {
            store.lastProvider = null;
            store.conveneError = normalizePersonaError(
              "twyne:personas:convene-client",
              err,
              "provider",
              "convene-room",
            );
            return;
          }
        }

        // ── Hosted action when BYOK is off or unconfigured ──────────
        if (responses.length === 0 && !hasByok && client) {
          try {
            const personasForServer = store.personas.map(toAgentPersona);
            // Watch the hosted notes being written. Same cards, same store as
            // the BYOK path fills. The panel cannot tell which one ran.
            const streamId = crypto.randomUUID();
            const unsubscribe = client.onUpdate(
              api.personaNoteStreams.list,
              { streamId },
              (rows) => {
                if (!rows) return;
                const next = { ...store.streamingNotes };
                for (const row of rows) {
                  next[row.personaId] = snapshotFromRecord(row);
                }
                store.streamingNotes = next;
              },
              () => undefined,
            );
            let result: Array<{
              personaId: string;
              text: string;
              type: PersonaFeedback["type"];
              provider: string;
              anchor?: string;
              anchors?: string[];
              extractions?: PersonaExtractionReading[];
              traceId?: string;
            }>;
            try {
              result = (await client.action(api.agents.conveneRoom, {
                responseLocale: currentModelLocale(),
                personas: personasForServer,
                brief: brief ?? null,
                draftText,
                writerProfile: store.writerProfile,
                trajectory,
                streamId,
                observability: {
                  anonymousId: posthogIdentity.anonymousId,
                  sessionId: posthogIdentity.sessionId,
                  folioId: activeFolioId,
                  editorialActionId: "convene-room",
                },
              })) as typeof result;
            } finally {
              unsubscribe();
              void client
                .mutation(api.personaNoteStreams.clear, { streamId })
                .catch(() => undefined);
            }
            if (
              result.some(
                (response) =>
                  !response.text.trim() || response.provider === "local",
              )
            ) {
              store.conveneError = providerUnavailableError("convene-room");
              store.lastProvider = null;
              return;
            }
            responses = result;
            store.lastProvider = result[0]?.provider ?? null;
          } catch (err) {
            store.conveneError = normalizePersonaError(
              "twyne:personas:convene-server",
              err,
              "convex",
              "convene-room",
            );
            store.lastProvider = null;
            return;
          }
        }

        if (responses.length === 0) {
          store.lastProvider = null;
          store.conveneError = hasByok
            ? providerUnavailableError("convene-room")
            : providerConfigurationError("convene-room");
          return;
        }

        if (responses.some((response) => !response.text.trim())) {
          store.lastProvider = null;
          store.conveneError = malformedProviderResponseError("convene-room");
          return;
        }

        // The room's visible notes use the same Jev policy gate as quiet and
        // live review. A missing judgement transport degrades to the already
        // generated note; a definite protocol/grounding violation is withheld.
        if (client) {
          const reviewed = await Promise.all(
            responses.map(async (response) => {
              const persona = store.personas.find(
                (candidate) => candidate.id === response.personaId,
              );
              if (!persona) return response;
              const verdict = await reviewEditorialNote(
                (request) =>
                  askJudgement(client, {
                    ...request,
                    state: Object.fromEntries(
                      Object.entries(request.state).map(([key, value]) => [
                        key,
                        typeof value === "string"
                          ? value
                          : JSON.stringify(value),
                      ]),
                    ),
                  }),
                {
                  note: response.text,
                  quote: response.anchor,
                  draft: draftText,
                  brief,
                  persona,
                  profile: store.writerProfile,
                  operation: "feedback",
                },
              );
              return verdict?.vetoed ? null : response;
            }),
          );
          responses = reviewed.filter(
            (response): response is (typeof responses)[number] =>
              response !== null,
          );
        }

        // A passage the writer already settled stays settled until it changes.
        responses = withoutSettled(responses, decisions, draftText);

        // Build PersonaFeedback[] from the responses, persisting each as we go.
        const timestamp = Date.now();
        const feedbackList: PersonaFeedback[] = [];
        for (const r of responses) {
          const persona = store.personas.find((p) => p.id === r.personaId);
          if (!persona) continue;
          const anchor = r.anchor;
          const noteId = `pn-${r.personaId}-${timestamp}`;
          const fb: PersonaFeedback = {
            folioId: activeFolioId,
            personaId: r.personaId,
            personaName: persona.name,
            personaColor: persona.color,
            feedback: r.text,
            traceId: r.traceId,
            timestamp,
            type: r.type,
            anchor: anchor,
            ...evidenceFields(r),
            noteId,
          };
          feedbackList.push(fb);
          await savePersonaNoteLocally(fb, brief, activeFolioId);
        }

        store.freshNoteIds = feedbackList.flatMap((note) => note.noteId ? [note.noteId] : []);
        store.feedback = feedbackList;

        // The room has now read everything. Reset the background watcher's
        // baseline so it doesn't immediately re-read the same prose, and
        // restart its interval from here.
        noteExplicitConvene();

        // Pin the notes inline in the manuscript.
        window.dispatchEvent(new CustomEvent("twyne:clear-persona-notes"));
        const notes: PersonaNotePayload[] = feedbackList
          .filter((f) => f.anchor && f.noteId)
          .map((f) => ({
            id: f.noteId!,
            author: f.personaName,
            color: f.personaColor,
            label: typeLabel(f.type),
            note: f.feedback,
            quote: f.anchor!,
          }));
        if (notes.length > 0) {
          window.dispatchEvent(
            new CustomEvent("twyne:persona-notes", { detail: notes }),
          );
        }
      } catch (err) {
        store.lastProvider = null;
        store.conveneError = normalizePersonaError(
          "twyne:personas:convene",
          err,
          "application",
          "convene-room",
        );
      } finally {
        store.isGenerating = false;
        // Whatever happened: filed, failed, or refused; nothing is still
        // being written, and a half-sentence left on screen would say otherwise.
        store.streamingNotes = {};
      }
    });

    /** The writer settles a note: meant as written, or for later. */
    const decideNote = $(
      async (feedback: PersonaFeedback, kind: NoteDecisionKind | null) => {
        if (!activeFolioId || !feedback.noteId) return;
        store.decisions =
          kind === null
            ? await clearNoteDecision(activeFolioId, feedback.noteId)
            : await saveNoteDecision(activeFolioId, {
                noteId: feedback.noteId,
                personaId: feedback.personaId,
                anchor: feedback.anchor ?? "",
                kind,
                summary: feedback.feedback.replace(/\s+/g, " ").slice(0, 140),
                at: Date.now(),
              });
      },
    );

    const submitAiFeedback = $(
      async (
        feedback: PersonaFeedback,
        sentiment: "positive" | "negative",
        reason?:
          | "grounding"
          | "usefulness"
          | "tone"
          | "incorrect"
          | "too_long"
          | "other",
      ) => {
        if (!feedback.traceId) return;
        store.aiFeedback = {
          ...store.aiFeedback,
          [feedback.traceId]: { sentiment, reason },
        };

        const identity = await getPostHogIdentityContext();
        await capturePostHogEvent("survey sent", {
          $ai_trace_id: feedback.traceId,
          $ai_feedback: sentiment === "positive" ? 1 : 0,
          twyne_feedback_sentiment: sentiment,
          twyne_feedback_reason: reason,
          twyne_feature: "persona-feedback",
          twyne_folio_id: activeFolioId,
        });

        const client =
          auth.value.provider === "convex" && auth.value.user
            ? clientSig.value
            : null;
        if (!client) return;
        try {
          await client.mutation(api.aiFeedback.submit, {
            traceId: feedback.traceId,
            feature: "persona-feedback",
            sentiment,
            reason,
            folioId: activeFolioId,
            sessionId: identity.sessionId,
            editorialActionId: "convene-room",
          });
        } catch (err) {
          reportApplicationDiagnostic("twyne:personas:feedback", err, {
            feature: "personas",
            operation: "submit-ai-feedback",
          });
        }
      },
    );

    /* ── Full-page cast analysis (per-persona memos + synthesis) ── */

    const expandAnalysis = $(async () => {
      if (store.isAnalyzing) return;
      store.isAnalyzing = true;
      store.conveneError = null;
      try {
        const draftText = await loadDraftText();
        const readiness = draftReadiness(draftText, MIN_EDITOR_WORDS);
        if (!readiness.ok) {
          store.conveneError = localDraftValidationError("full-analysis");
          return;
        }
        const client = store.clientRef ?? clientSig.value;
        // Read at the action boundary: another tab or the Settings route may
        // have switched BYOK off since this panel was hydrated.
        const settings = normalizeAiSettings(await loadAiSettingsFromIdb());
        store.aiSettings = settings;
        const analysis = await runRoomAnalysis({
          activeFolioId,
          draftText,
          brief: brief ?? null,
          personas: store.personas,
          writerProfile: store.writerProfile,
          settings,
          client: client ?? null,
          onMemo: (personaId, snapshot) => {
            store.streamingNotes = {
              ...store.streamingNotes,
              [personaId]: snapshot,
            };
          },
          onSynthesis: (text) => {
            store.streamingSynthesis = text;
          },
        });
        store.analysis = analysis;
        store.analysisOpen = true;
        store.analysisCollapsed = {};
        store.analysisCopiedId = null;
        void saveRoomAnalysisToIdb(analysis, activeFolioId);
      } catch (err) {
        store.conveneError = isAppError(err)
          ? err
          : normalizePersonaError(
              "twyne:personas:full-analysis",
              err,
              hasConfiguredAiProvider(store.aiSettings) ? "provider" : "convex",
              "full-analysis",
            );
      } finally {
        store.isAnalyzing = false;
        store.streamingNotes = {};
        store.streamingSynthesis = "";
      }
    });

    /* ── Full-analysis modal: download, copy, collapse ───────────── */

    const downloadAnalysis = $(() => {
      if (!store.analysis) return;
      const md = exportRoomAnalysisMarkdown(store.analysis);
      const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
      const namePart = store.analysis.briefTitle
        ? `${store.analysis.briefTitle} full analysis`
        : "full-analysis";
      downloadBlob(blob, safeFilename(namePart, "md"));
    });

    const copyAnalysisText = $(async (id: string, text: string) => {
      try {
        await navigator.clipboard?.writeText(text);
        store.analysisCopiedId = id;
        setTimeout(() => {
          if (store.analysisCopiedId === id) store.analysisCopiedId = null;
        }, 1500);
      } catch {
        // Clipboard may be unavailable (permissions, insecure context), no-op.
      }
    });

    const toggleMemoCollapsed = $((personaId: string) => {
      store.analysisCollapsed = {
        ...store.analysisCollapsed,
        [personaId]: !store.analysisCollapsed[personaId],
      };
    });

    const scrollToMemo = $((personaId: string) => {
      document
        .getElementById(`analysis-memo-${personaId}`)
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    });

    /**
     * Read the whole room aloud, each editor in their own voice, the verdict
     * last. Individual memos already have their own speak buttons; this exists
     * for the writer who wants to hear the analysis rather than read it, and
     * who should not have to hunt for the next speaker icon five times.
     *
     * Each memo keeps its own id, so the memo's own button lights up as the
     * queue reaches it. The two controls stay in agreement.
     */
    const readRoomAloud = $(async () => {
      const analysis = store.analysis;
      if (!analysis) return;

      const items = analysis.memos.map((memo) => {
        const persona = store.personas.find((p) => p.id === memo.personaId);
        return {
          id: `analysis-memo-${memo.personaId}`,
          text: memo.text,
          voice: persona?.speechVoice,
          voices: persona?.speechVoices,
          instructions: persona?.voice,
          label: memo.personaName,
          client: clientSig.value ?? null,
          signedIn: Boolean(auth.value.user),
        };
      });

      // The verdict is what the room settled on, so it reads last.
      if (analysis.synthesis) {
        items.push({
          id: "analysis-synthesis",
          text: analysis.synthesis,
          voice: undefined,
          voices: undefined,
          instructions: undefined,
          label: "The Room's Verdict",
          client: clientSig.value ?? null,
          signedIn: Boolean(auth.value.user),
        });
      }

      await speakQueue(items, { ownerId: ANALYSIS_READING_ID });
    });

    /* ── Reply flow ────────────────────────────────────────────── */

    // Enter sends and Shift+Enter breaks the line, as on the margin cards.
    const holdEnter = sync$((event: KeyboardEvent) => {
      if (event.key === "Enter" && !event.shiftKey && !event.isComposing)
        event.preventDefault();
    });

    const openReply = $((noteId: string) => {
      store.replyNoteId = noteId;
      store.replyingTo = noteId;
      store.replyDraft = "";
    });

    const cancelReply = $(() => {
      store.replyNoteId = null;
      store.replyingTo = null;
      store.replyDraft = "";
    });

    const emitReplyThread = $((noteId: string, filedWriterText?: string) => {
      window.dispatchEvent(
        new CustomEvent("twyne:persona-reply-thread", {
          detail: {
            noteId,
            replies: store.repliesByNote[noteId] ?? [],
            replyFailure: store.replyFailures[noteId] ?? null,
            replying: store.streamingReplies[noteId] !== undefined,
            filedWriterText,
            evidence: (() => {
              const note = store.feedback.find((f) => f.noteId === noteId);
              return note ? noteEvidence(note) : undefined;
            })(),
          },
        }),
      );
    });

    const submitReply = $(
      async (
        noteId: string,
        askPersona: boolean,
        options?: {
          authorHint?: string;
          retryReplyId?: string;
          inlineText?: string;
        },
      ) => {
        if (store.isReplying) return;
        const { authorHint, retryReplyId, inlineText } = options ?? {};
        const failure = store.replyFailures[noteId];
        const thread = store.repliesByNote[noteId] ?? [];
        const savedReply = retryReplyId
          ? thread.find(
              (reply) =>
                reply.id === retryReplyId && reply.authorKind === "user",
            )
          : undefined;
        if (retryReplyId && (!savedReply || failure?.replyId !== retryReplyId))
          return;
        const text =
          savedReply?.text ?? (inlineText ?? store.replyDraft).trim();
        if (!text) return;
        const userReply: PersonaReply = savedReply ?? {
          id: `preply-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          folioId: activeFolioId,
          noteId,
          author: "You",
          authorKind: "user",
          text,
          timestamp: Date.now(),
        };

        const personaName = savedReply ? failure?.authorHint : authorHint;
        let filed = !!savedReply;
        const failReply = (error: AppError) => {
          const message = error.message;
          const replyId = filed ? userReply.id : undefined;
          if (replyId) {
            store.replyFailures[noteId] = {
              replyId,
              message,
              authorHint: personaName,
            };
          } else {
            store.conveneError = error;
          }
          window.dispatchEvent(
            new CustomEvent("twyne:persona-reply-error", {
              detail: { noteId, message, replyId },
            }),
          );
        };
        store.isReplying = true;
        try {
          const draftText = askPersona ? await readCurrentDraftText() : "";
          if (store.groupByPersona) {
            const note = store.feedback.find((f) => f.noteId === noteId);
            const latestForPersona = note
              ? store.feedback
                  .filter((f) => f.personaId === note.personaId)
                  .sort((a, b) => b.timestamp - a.timestamp)[0]
              : null;
            if (note && latestForPersona?.noteId !== noteId) {
              store.groupByPersona = false;
            }
          }
          if (!savedReply) {
            await addPersonaReplyLocally(userReply, activeFolioId);
            filed = true;
            store.repliesByNote = {
              ...store.repliesByNote,
              [noteId]: [...thread, userReply],
            };
            if (
              inlineText === undefined &&
              store.replyNoteId === noteId &&
              store.replyDraft.trim() === text
            ) {
              store.replyDraft = "";
              store.replyNoteId = null;
              store.replyingTo = null;
            }
          }
          delete store.replyFailures[noteId];
          if (!askPersona) {
            await emitReplyThread(noteId);
            return;
          }
          store.streamingReplies[noteId] = textSnapshot("", "running");
          await emitReplyThread(noteId, savedReply ? undefined : inlineText);

          const note = store.feedback.find((f) => f.noteId === noteId);
          // The note may not be in this session's feedback list (e.g. it was
          // restored from a saved draft before the room re-convened). Fall
          // back to matching the persona by the name shown on the popover so
          // replying still works instead of silently doing nothing.
          const persona =
            (note && store.personas.find((p) => p.id === note.personaId)) ||
            (personaName
              ? store.personas.find((p) => p.name === personaName)
              : undefined);
          if (!persona) {
            const error = createAppError("NOT_FOUND", {
              source: "application",
              metadata: { feature: "personas", operation: "persona-reply" },
            });
            failReply(error);
            return;
          }
          window.dispatchEvent(
            new CustomEvent("twyne:persona-replying", {
              detail: { noteId, replying: true },
            }),
          );
          const priorMessages = thread
            .slice(
              0,
              savedReply
                ? thread.findIndex((reply) => reply.id === savedReply.id)
                : thread.length,
            )
            .map((reply) => ({ author: reply.authorKind, text: reply.text }));

          let responseText: string | null = null;

          // ── Try client-side AI first (BYOK) ─────────────────────────
          const settings2 = normalizeAiSettings(await loadAiSettingsFromIdb());
          store.aiSettings = settings2;
          const hasByok = hasConfiguredAiProvider(settings2);
          if (hasByok && settings2) {
            try {
              const reviewer = clientSig.value
                ? createEditorialNoteReviewer(
                    (request) =>
                      askJudgement(clientSig.value, {
                        ...request,
                        state: Object.fromEntries(
                          Object.entries(request.state).map(([key, value]) => [
                            key,
                            typeof value === "string"
                              ? value
                              : JSON.stringify(value),
                          ]),
                        ),
                      }),
                    {
                      draft: draftText,
                      brief: brief ?? null,
                      persona,
                      profile: store.writerProfile,
                      operation: "elaborate",
                      userMessage: userReply.text,
                    },
                  )
                : undefined;
              const res = await runClientAgent(
                "persona-reply",
                {
                  persona: toAgentPersona(persona),
                  brief: brief ?? null,
                  draftText,
                  writerProfile: store.writerProfile,
                  anchor: note?.anchor,
                  priorMessages,
                  userMessage: userReply.text,
                  instruction: "elaborate",
                },
                settings2,
                // The reply lands in two places at once; the panel's thread
                // and the inline card in the manuscript, so the partial goes
                // out on the same event bus the finished one uses.
                (snapshot) => {
                  store.streamingReplies = {
                    ...store.streamingReplies,
                    [noteId]: snapshot,
                  };
                  window.dispatchEvent(
                    new CustomEvent("twyne:persona-reply-stream", {
                      detail: {
                        noteId,
                        text: snapshot.text,
                        author: persona.name,
                      },
                    }),
                  );
                },
                reviewer
                  ? {
                      review: reviewer,
                    }
                  : undefined,
                clientSig.value,
              );
              if (res && res.text.trim() && res.provider !== "local") {
                responseText = res.text;
                store.lastProvider = `client-${res.provider}`;
              } else {
                const error = providerUnavailableError("persona-reply");
                failReply(error);
                return;
              }
            } catch (err) {
              const error = normalizePersonaError(
                "twyne:personas:reply-client",
                err,
                "provider",
                "persona-reply",
              );
              failReply(error);
              return;
            }
          }

          const c =
            auth.value.provider === "convex" && auth.value.user
              ? clientSig.value
              : null;
          const replyPosthogIdentity = await getPostHogIdentityContext();
          if (!responseText && !hasByok && c) {
            try {
              const result = (await c.action(api.agents.runPersona, {
                responseLocale: currentModelLocale(),
                persona: toAgentPersona(persona),
                brief: brief ?? null,
                draftText,
                writerProfile: store.writerProfile,
                anchor: note?.anchor,
                priorMessages,
                userMessage: userReply.text,
                instruction: "elaborate",
                observability: {
                  anonymousId: replyPosthogIdentity.anonymousId,
                  sessionId: replyPosthogIdentity.sessionId,
                  folioId: activeFolioId,
                  editorialActionId: "persona-reply",
                },
              })) as {
                text: string;
                type: PersonaFeedback["type"];
                provider: string;
              };
              if (
                !result.text.trim() ||
                !result.provider ||
                result.provider === "local"
              ) {
                const error = providerUnavailableError("persona-reply");
                failReply(error);
                return;
              }
              responseText = result.text;
              store.lastProvider = result.provider;
            } catch (err) {
              const error = normalizePersonaError(
                "twyne:personas:reply-server",
                err,
                "convex",
                "persona-reply",
              );
              failReply(error);
              return;
            }
          }
          if (!responseText) {
            const error = hasByok
              ? providerUnavailableError("persona-reply")
              : providerConfigurationError("persona-reply");
            failReply(error);
            return;
          }

          const personaReply: PersonaReply = {
            id: `preply-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            folioId: activeFolioId,
            noteId,
            author: persona.name,
            authorKind: "persona",
            personaId: persona.id,
            text: responseText,
            timestamp: Date.now(),
          };
          const nextReplies = [
            ...(store.repliesByNote[noteId] ?? []),
            personaReply,
          ];
          await addPersonaReplyLocally(personaReply, activeFolioId);
          store.repliesByNote = {
            ...store.repliesByNote,
            [noteId]: nextReplies,
          };
          void emitReplyThread(noteId);
        } catch (error) {
          failReply(
            normalizePersonaError(
              "twyne:personas:reply",
              error,
              "application",
              "persona-reply",
            ),
          );
        } finally {
          store.isReplying = false;
          if (store.streamingReplies[noteId] !== undefined) {
            // Clear the in-flight text before announcing the end of the reply:
            // the filed version is already in the thread, and leaving the
            // partial up would briefly show the answer twice.
            delete store.streamingReplies[noteId];
            store.streamingReplies = { ...store.streamingReplies };
            window.dispatchEvent(
              new CustomEvent("twyne:persona-reply-stream", {
                detail: { noteId, text: "" },
              }),
            );
            window.dispatchEvent(
              new CustomEvent("twyne:persona-replying", {
                detail: { noteId, replying: false },
              }),
            );
          }
        }
      },
    );

    // Replies filed from the editor's inline-note modal arrive as a window
    // event (the modal lives in the editor component, the thread lives here).
    // Mirror the panel's own reply box: record the writer's reply and pull the
    // editor back into the thread.
    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(({ cleanup }) => {
      const onReply = (e: Event) => {
        const detail = (e as CustomEvent).detail as {
          noteId?: string;
          text?: string;
          author?: string;
        };
        if (!detail?.noteId || !detail.text?.trim()) return;
        void submitReply(detail.noteId, true, {
          authorHint: detail.author,
          inlineText: detail.text,
        });
      };
      window.addEventListener("twyne:persona-reply", onReply);
      const onRetryReply = (e: Event) => {
        const detail = (e as CustomEvent<{ noteId?: string; replyId?: string }>)
          .detail;
        if (!detail?.noteId || !detail.replyId) return;
        void submitReply(detail.noteId, true, { retryReplyId: detail.replyId });
      };
      window.addEventListener("twyne:persona-reply-retry", onRetryReply);
      const onRequestThread = (e: Event) => {
        const detail = (e as CustomEvent).detail as { noteId?: string };
        if (!detail?.noteId) return;
        void emitReplyThread(detail.noteId);
      };
      window.addEventListener("twyne:request-persona-thread", onRequestThread);

      // Notes the room left on its own while the writer was working. They join
      // the same feed as convened notes, `origin: "background"` is what makes
      // them render quietly, and pin inline like any other note.
      const onBackgroundNotes = (e: Event) => {
        const notes = (e as CustomEvent).detail as PersonaFeedback[];
        if (!Array.isArray(notes) || notes.length === 0) return;
        const known = new Set(store.feedback.map((f) => f.noteId));
        const fresh = notes.filter((n) => !known.has(n.noteId));
        if (fresh.length === 0) return;
        store.feedback = [...fresh, ...store.feedback];

        const pinned: PersonaNotePayload[] = fresh
          .filter((f) => f.anchor && f.noteId)
          .map((f) => ({
            id: f.noteId!,
            author: f.personaName,
            color: f.personaColor,
            label: typeLabel(f.type),
            note: f.feedback,
            quote: f.anchor!,
          }));
        if (pinned.length > 0) {
          window.dispatchEvent(
            new CustomEvent("twyne:persona-notes", { detail: pinned }),
          );
        }
      };
      window.addEventListener("twyne:background-room-notes", onBackgroundNotes);

      const onBackgroundStatus = (e: Event) => {
        store.backgroundRoom = (e as CustomEvent)
          .detail as BackgroundRoomSnapshot;
      };
      window.addEventListener("twyne:background-room", onBackgroundStatus);

      // Quotations are re-resolved whenever the draft changes, so a link
      // never points at a passage that has since been rewritten.
      const onContent = (e: Event) => {
        const text = (e as CustomEvent<{ text?: string }>).detail?.text;
        if (typeof text === "string") store.manuscript = text;
      };
      window.addEventListener("twyne:content", onContent);
      void readCurrentDraftText().then((text) => {
        if (!store.manuscript) store.manuscript = text;
      });

      cleanup(() => {
        window.removeEventListener("twyne:content", onContent);
        window.removeEventListener("twyne:persona-reply", onReply);
        window.removeEventListener("twyne:persona-reply-retry", onRetryReply);
        window.removeEventListener(
          "twyne:request-persona-thread",
          onRequestThread,
        );
        window.removeEventListener(
          "twyne:background-room-notes",
          onBackgroundNotes,
        );
        window.removeEventListener("twyne:background-room", onBackgroundStatus);
      });
    });

    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(({ cleanup }) => {
      const refresh = async () => {
        const [room, writer, ai] = await Promise.all([
          loadRoomSettingsLocally(),
          loadWriterSettingsFromIdb(),
          loadAiSettingsFromIdb(),
        ]);
        store.roomSettings = room;
        store.writerProfile = writer.profile;
        store.aiSettings = normalizeAiSettings(ai);
        setBackgroundRoomEnabled(room.backgroundRoom !== false);
      };
      window.addEventListener(PREFERENCES_APPLIED, refresh);
      cleanup(() => window.removeEventListener(PREFERENCES_APPLIED, refresh));
    });

    /* ── Tunable assistance: settings + propose edits ──────────── */

    const persistSettings = $(async (next: RoomSettings) => {
      store.roomSettings = next;
      // Apply the background-room switch immediately rather than on next mount:
      // a writer who turns it off wants silence now, not after a reload.
      setBackgroundRoomEnabled(next.backgroundRoom !== false);
      await saveRoomSettingsLocally(next);
    });

    /**
     * Ask a single editor to propose a fix for a passage, then hand the
     * rewrite to the editor (which owns the doc + Lix branch). Returns true
     * if a proposal was made.
     */
    const proposeFix = $(
      async (
        persona: Persona,
        anchor: string,
        kind: SuggestionKind,
      ): Promise<boolean> => {
        const client =
          auth.value.provider === "convex" && auth.value.user
            ? clientSig.value
            : null;
        const draftText = await readCurrentDraftText();
        const readiness = draftReadiness(draftText, MIN_MARKUP_WORDS);
        if (!readiness.ok) {
          store.conveneError = localDraftValidationError("propose-fix");
          return false;
        }
        if (!anchor.trim()) return false;

        let replacement = anchor;
        let rationale = "";

        // ── Try client-side AI first (BYOK) ─────────────────────────
        // Read at the action boundary: another tab or the Settings route may
        // have switched BYOK off since this panel was hydrated.
        const settings = normalizeAiSettings(await loadAiSettingsFromIdb());
        store.aiSettings = settings;
        const hasByok = hasConfiguredAiProvider(settings);
        if (hasByok && settings) {
          try {
            const res = await runClientRewrite(
              {
                persona: toAgentPersona(persona),
                brief: brief ?? null,
                draftText,
                writerProfile: store.writerProfile,
                original: anchor,
                level: kind,
              },
              settings,
            );
            if (
              res &&
              res.replacement.trim() &&
              res.replacement.trim() !== anchor.trim()
            ) {
              replacement = res.replacement || anchor;
              rationale = res.rationale ?? "";
            } else {
              store.conveneError = providerUnavailableError("propose-fix");
              return false;
            }
          } catch (err) {
            store.conveneError = normalizePersonaError(
              "twyne:personas:rewrite-client",
              err,
              "provider",
              "propose-fix",
            );
            return false;
          }
        }

        // ── Hosted action when BYOK is off or unconfigured ──────────
        if (replacement.trim() === anchor.trim() && !hasByok && client) {
          try {
            const r = (await client.action(api.agents.suggestRewrite, {
              responseLocale: currentModelLocale(),
              persona: toAgentPersona(persona),
              brief: brief ?? null,
              draftText,
              writerProfile: store.writerProfile,
              original: anchor,
              level: kind,
            })) as {
              replacement: string;
              rationale: string;
              provider?: string;
            };
            if (r.provider === "local") {
              store.conveneError = providerUnavailableError("propose-fix");
              return false;
            }
            replacement = r.replacement || anchor;
            rationale = r.rationale ?? "";
          } catch (err) {
            store.conveneError = normalizePersonaError(
              "twyne:personas:rewrite-server",
              err,
              "convex",
              "propose-fix",
            );
            return false;
          }
        }
        if (replacement.trim() === anchor.trim() && !hasByok && !client) {
          store.conveneError = providerConfigurationError("propose-fix");
          return false;
        }
        if (replacement.trim() === anchor.trim()) {
          store.conveneError = malformedProviderResponseError("propose-fix");
          return false;
        }

        window.dispatchEvent(
          new CustomEvent("twyne:propose-edit", {
            detail: {
              id: `sg-${persona.id}-${Date.now()}`,
              personaId: persona.id,
              personaName: persona.name,
              color: persona.color,
              original: anchor,
              replacement,
              rationale,
              kind,
            },
          }),
        );
        store.proposalsUsed += 1;
        if (kind === "paragraph") store.largeEditsUsed += 1;
        return true;
      },
    );

    /** Per-note "ask for a fix", uses the note's anchor sentence. */
    const askForFix = $(async (note: PersonaFeedback) => {
      const persona = store.personas.find((p) => p.id === note.personaId);
      if (!persona || !note.anchor) return;
      const level = effectiveLevel(store.roomSettings, persona.id);
      if (level === "comments") return;
      store.fixingNoteId = note.noteId ?? null;
      try {
        await proposeFix(
          persona,
          note.anchor,
          level === "paragraph" ? "paragraph" : "sentence",
        );
      } finally {
        store.fixingNoteId = null;
      }
    });

    /** Proactive "mark up my draft": a budget-bounded pass over the room. */
    const markUpDraft = $(async () => {
      store.isMarkingUp = true;
      store.proposalsUsed = 0;
      store.largeEditsUsed = 0;
      try {
        const draftText = await readCurrentDraftText();
        const readiness = draftReadiness(draftText, MIN_MARKUP_WORDS);
        if (!readiness.ok) {
          store.conveneError = localDraftValidationError("mark-up-draft");
          return;
        }
        const scope = store.roomSettings.personaScope;
        const inScope = store.personas.filter(
          (p) =>
            effectiveLevel(store.roomSettings, p.id) !== "comments" &&
            (scope.length === 0 || scope.includes(p.id)),
        );
        const anchors = pickAnchorSentences(
          draftText,
          inScope.map((p) => p.id),
        );
        for (const persona of inScope) {
          if (store.proposalsUsed >= store.roomSettings.maxProposals) break;
          const level = effectiveLevel(store.roomSettings, persona.id);
          const kind: SuggestionKind =
            level === "paragraph" ? "paragraph" : "sentence";
          if (
            kind === "paragraph" &&
            store.largeEditsUsed >= store.roomSettings.maxLargeEdits
          ) {
            continue;
          }
          const anchor = anchors[persona.id];
          if (!anchor) continue;
          await proposeFix(persona, anchor, kind);
        }
      } finally {
        store.isMarkingUp = false;
      }
    });

    /* ── Strike the room ───────────────────────────────────────── */

    const clearRoom = $(async () => {
      store.feedback = [];
      store.expandedFeedback = new Set();
      store.openNoteKey = null;
      store.repliesByNote = {};
      store.replyFailures = {};
      store.replyNoteId = null;
      store.replyingTo = null;
      window.dispatchEvent(new CustomEvent("twyne:clear-persona-notes"));
      if (activeFolioId) await strikeRoomLocally(activeFolioId);
    });

    return (
      <>
        <div class="flex h-full min-h-0 flex-col overflow-y-auto bg-[var(--color-paper-2)]">
          {/* ── Header ─────────────────────────────────────────── */}
          <div class="sticky top-0 z-10 border-b border-[var(--color-paper-3)] bg-[var(--color-paper-soft)] px-4 py-3">
            <div class="flex min-w-0 items-center justify-between gap-3">
              <div class="min-w-0">
                <h2
                  class="truncate text-lg text-[var(--color-ink)]"
                  style="font-family: var(--font-display); font-weight: 600;"
                >
                  The Room
                </h2>
                <p
                  class="mt-0.5 truncate text-[0.7rem] text-[var(--color-ink-light)]"
                  style="font-family: var(--font-serif); font-style: italic;"
                >
                  {brief?.answers.workingTitle || "Untitled project"}
                  {brief?.answers.format ? ` · ${brief.answers.format}` : ""}
                </p>
              </div>
              <button
                type="button"
                class="room-fold focus-ring"
                aria-expanded={!store.controlsCollapsed}
                aria-label={
                  store.controlsCollapsed ? "Show controls" : "Hide controls"
                }
                title={
                  store.controlsCollapsed
                    ? "Show the cast and controls"
                    : "Fold the cast and controls away for more room"
                }
                onClick$={() => {
                  store.controlsCollapsed = !store.controlsCollapsed;
                }}
              >
                <Icon name="chevron-down" size={15} />
              </button>
              <div
                class="room-stream"
                role="group"
                aria-label="Show in the room"
              >
                {ROOM_STREAMS.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    class="room-stream__key focus-ring"
                    aria-pressed={store.stream === option.id}
                    aria-label={option.label}
                    title={option.title}
                    onClick$={() => {
                      store.stream = option.id;
                    }}
                  >
                    <Icon name={option.icon} size={15} />
                  </button>
                ))}
              </div>
              {store.lastProvider && (
                <span
                  class="provider-pill"
                  data-provider={store.lastProvider}
                  title={
                    store.lastProvider === "local"
                      ? "No LLM provider configured, using the local fallback. Set RIVET_ENDPOINT, ANTHROPIC_API_KEY, or OPENAI_API_KEY to upgrade."
                      : `Served by ${store.lastProvider}.`
                  }
                >
                  {store.lastProvider === "local"
                    ? "fallback"
                    : store.lastProvider}
                </span>
              )}
            </div>
          </div>


          {/* ── Cast and room controls ───────────────────────────── */}
          {!store.controlsCollapsed && (
            <div class="room-controls border-b border-[var(--color-paper-3)] px-4 py-3">
              <div class="flex items-center justify-between gap-2">
                <div class="flex min-w-0 items-center gap-2">
                  <span class="dept-label shrink-0" style="margin: 0;">
                    Cast
                  </span>
                  <ul
                    class="cast-faces"
                    aria-label={`Current cast, ${store.personas.length} editors`}
                  >
                    {store.personas.map((persona) => (
                      <li key={persona.id}>
                        <button
                          type="button"
                          class="cast-face room-reading-face"
                          data-reading={store.streamingNotes[persona.id] ? "" : undefined}
                          style={{ "--reading-progress": readingProgress(store.streamingNotes[persona.id]) }}
                          aria-label={`Talk with ${persona.name}, ${persona.role}`}
                          title={`${persona.name} · ${persona.role}: talk it through`}
                          onClick$={() => openLiveVoice(persona.name)}
                        >
                          {store.streamingNotes[persona.id] && <ReadingRing />}
                          {!store.streamingNotes[persona.id] && store.backgroundRoom?.status === "reading" && <span class="room-reading-ambient" data-ambient aria-hidden="true" />}
                          <PersonaPortrait
                            personaId={persona.id}
                            name={persona.name}
                            color={persona.color}
                            imageUrl={persona.imageUrl}
                            size={30}
                          />
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
                <a
                  href="/personas"
                  class="focus-ring shrink-0 text-[0.65rem] uppercase tracking-[0.12em] text-[var(--color-ink-light)] hover:text-[var(--color-vermilion)]"
                  style="font-family: var(--font-typewriter);"
                >
                  Edit cast →
                </a>
              </div>

              <div class="mt-3 grid grid-cols-2 gap-2" data-consequence={aiConsequenceFor(store.aiSettings)}>
                <button
                  onClick$={requestFeedback}
                  disabled={store.isGenerating}
                  class="convene-btn"
                  title="Every editor reads the draft and leaves a short note."
                >
                  {store.isGenerating ? (
                    <span class="flex items-center justify-center gap-2">
                      <span aria-hidden="true">✦</span>
                      The room is reading…
                    </span>
                  ) : (
                    <span class="room-btn-title">✦ Get notes</span>
                  )}
                </button>

                {store.roomSettings.level !== "comments" && (
                  <button
                    onClick$={markUpDraft}
                    disabled={store.isMarkingUp || store.isGenerating}
                    class="markup-btn"
                    title="Editors propose rewrites of specific sentences for you to accept or reject."
                  >
                    {store.isMarkingUp ? (
                      <span class="room-btn-title">Proposing…</span>
                    ) : (
                      <span class="room-btn-title">✎ Propose edits</span>
                    )}
                  </button>
                )}
              </div>

              <div class="room-controls__notes mt-2" data-consequence={aiConsequenceFor(store.aiSettings)}>
                <button
                  onClick$={() => {
                    if (store.analysis && !store.isAnalyzing) {
                      store.analysisOpen = true;
                      return;
                    }
                    void expandAnalysis();
                  }}
                  disabled={store.isAnalyzing}
                  class="room-btn-link"
                  title="The same five editors, at length: a full-page memo each, then the room's synthesis. Opens full screen."
                >
                  {store.isAnalyzing
                    ? "✦ Writing analysis…"
                    : store.analysis
                      ? "❡ Open full analysis ↗"
                      : "❡ Run full analysis ↗"}
                </button>
                {/* One docket for the three actions above: they all send
                    the draft the same way. */}
                <p class="room-route mt-1">
                  <span>The draft goes to</span>
                  <DestinationTag to={aiConsequenceFor(store.aiSettings)} />
                </p>
              </div>

              {/* ── The room reading in the background ──
                A quiet line of status, not a control. The writer should be
                able to tell at a glance whether anyone is listening, and how
                close the next passing note is, without having to ask. */}
              {store.backgroundRoom &&
                store.backgroundRoom.status !== "off" && (
                  <p
                    class="mt-1 flex items-center gap-1.5 text-[10px] uppercase tracking-[0.1em] text-[var(--color-ink-muted)]"
                    style="font-family: var(--font-typewriter);"
                    role="status"
                    title="The room also reads on its own as you write, and leaves passing notes."
                  >
                    <span
                      aria-hidden="true"
                      class={
                        store.backgroundRoom.status === "reading"
                          ? "animate-pulse"
                          : ""
                      }
                      style={{
                        color:
                          store.backgroundRoom.status === "error"
                            ? "var(--color-accent-red)"
                            : store.backgroundRoom.status === "reading"
                              ? "var(--color-vermilion)"
                              : "var(--color-ink-muted)",
                      }}
                    >
                      ✦
                    </span>
                    {backgroundRoomLabel(store.backgroundRoom)}
                  </p>
                )}

              <div class="mt-1.5 flex items-center justify-between">
                <button
                  onClick$={() => {
                    store.settingsOpen = !store.settingsOpen;
                  }}
                  class="focus-ring text-[11px] text-[var(--color-ink-light)] hover:text-[var(--color-ink)]"
                  style="font-family: var(--font-typewriter);"
                  aria-expanded={store.settingsOpen}
                >
                  {store.settingsOpen ? "▾" : "▸"} Room settings
                </button>
                {store.roomSettings.level === "paragraph" && (
                  <span
                    class="text-[10px] text-[var(--color-ink-muted)]"
                    style="font-family: var(--font-typewriter);"
                    title="Large (paragraph) edits remaining this pass"
                  >
                    Large edits:{" "}
                    {Math.max(
                      0,
                      store.roomSettings.maxLargeEdits - store.largeEditsUsed,
                    )}{" "}
                    of {store.roomSettings.maxLargeEdits} left
                  </span>
                )}
              </div>

              {store.settingsOpen && (
                <div class="mt-1.5 space-y-2 rounded-sm border border-[var(--color-paper-3)] bg-[var(--color-paper-soft)] p-2.5">
                  <div>
                    <p
                      class="text-[10px] uppercase tracking-[0.14em] text-[var(--color-ink-light)] mb-1"
                      style="font-family: var(--font-typewriter);"
                    >
                      Edit scope
                    </p>
                    <div class="flex gap-1">
                      {(
                        [
                          "comments",
                          "sentence",
                          "paragraph",
                        ] as AssistanceLevel[]
                      ).map((lvl) => (
                        <button
                          key={lvl}
                          onClick$={() =>
                            persistSettings({
                              ...store.roomSettings,
                              level: lvl,
                            })
                          }
                          class={`flex-1 rounded-sm border px-1 py-1 text-[11px] capitalize ${
                            store.roomSettings.level === lvl
                              ? "border-[var(--color-vermilion)] text-[var(--color-vermilion)]"
                              : "border-[var(--color-paper-3)] text-[var(--color-ink-light)]"
                          }`}
                          style="font-family: var(--font-typewriter);"
                        >
                          {lvl === "comments" ? "Notes only" : lvl}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label class="flex items-center justify-between text-[11px] text-[var(--color-ink)]">
                      <span style="font-family: var(--font-typewriter);">
                        Read as I write
                      </span>
                      <input
                        type="checkbox"
                        checked={store.roomSettings.backgroundRoom !== false}
                        onChange$={(_, el) =>
                          persistSettings({
                            ...store.roomSettings,
                            backgroundRoom: el.checked,
                          })
                        }
                        class="h-3.5 w-3.5 accent-[var(--color-vermilion)]"
                      />
                    </label>
                    <p
                      class="mt-0.5 text-[10px] leading-4 text-[var(--color-ink-muted)]"
                      style="font-family: var(--font-serif);"
                    >
                      Reads on its own after {WORD_DELTA_THRESHOLD} new or
                      rewritten words, once you pause.
                    </p>
                  </div>
                  <div class="flex items-center justify-between gap-3 text-[11px] text-[var(--color-ink)]">
                    <span style="font-family: var(--font-typewriter);">
                      Edits per pass
                    </span>
                    <NumericStepper
                      density="compact"
                      ariaLabel="edits per pass"
                      min={1}
                      max={20}
                      value={store.roomSettings.maxProposals}
                      onValue$={(value) =>
                        persistSettings({
                          ...store.roomSettings,
                          maxProposals: Math.max(1, Math.min(20, value ?? 1)),
                        })
                      }
                    />
                  </div>
                  <div class="flex items-center justify-between gap-3 text-[11px] text-[var(--color-ink)]">
                    <span style="font-family: var(--font-typewriter);">
                      Paragraph edits
                    </span>
                    <NumericStepper
                      density="compact"
                      ariaLabel="paragraph edits per pass"
                      min={0}
                      max={10}
                      value={store.roomSettings.maxLargeEdits}
                      onValue$={(value) =>
                        persistSettings({
                          ...store.roomSettings,
                          maxLargeEdits: Math.max(0, Math.min(10, value ?? 0)),
                        })
                      }
                    />
                  </div>
                </div>
              )}

              {store.conveneError && (
                <div class="mt-2">
                  <ApplicationNotice
                    error={store.conveneError}
                    compact
                    title={
                      store.conveneError.source === "validation"
                        ? "Draft too short"
                        : undefined
                    }
                    showReference={store.conveneError.source !== "validation"}
                    recoveryLabel={
                      store.conveneError.source === "validation"
                        ? undefined
                        : "Open AI settings"
                    }
                    recoveryHref={
                      store.conveneError.source === "validation"
                        ? undefined
                        : "/settings/"
                    }
                    onDismiss$={() => {
                      store.conveneError = null;
                    }}
                  />
                </div>
              )}
            </div>
          )}

          {/* ── The feed's own header. Striking the room is a delete, not a
            third way to ask the editors for something, so it sits with the
            notes it clears rather than under the buttons that make them. ── */}
          {store.stream !== "talk" && store.feedback.length > 0 && !store.isGenerating && (
            <div class="flex items-center gap-3 border-b border-[var(--color-paper-3)] px-4 py-1.5">
              <span
                class="panel-meta uppercase text-[var(--color-ink-muted)]"
                style="font-family: var(--font-typewriter);"
              >
                {store.feedback.length} note
                {store.feedback.length === 1 ? "" : "s"}
              </span>
              <span class="flex-1" />
              <button
                onClick$={() => {
                  store.groupByPersona = !store.groupByPersona;
                }}
                class="panel-meta uppercase text-[var(--color-ink-muted)] hover:text-[var(--color-accent)] focus-ring"
                style="font-family: var(--font-typewriter);"
                aria-pressed={store.groupByPersona}
                title={
                  store.groupByPersona
                    ? "Showing latest note per editor, click to show all"
                    : "Showing every note, click to group by editor"
                }
              >
                {store.groupByPersona ? "▾ grouped" : "▸ all notes"}
              </button>
              <button
                onClick$={() => {
                  store.compactView = !store.compactView;
                }}
                class="panel-meta uppercase text-[var(--color-ink-muted)] hover:text-[var(--color-accent)] focus-ring"
                style="font-family: var(--font-typewriter);"
                aria-pressed={store.compactView}
                title={
                  store.compactView
                    ? "Notes clamped: click to read in full"
                    : "Showing full notes, click to clamp them"
                }
              >
                {store.compactView ? "▸ compact" : "▾ full"}
              </button>
              <HoldToConfirm onConfirm$={clearRoom} consequence="erase" label="Strike the room: clears every note and pin" hint="hold to erase" class="panel-meta focus-ring">clear ✕</HoldToConfirm>
            </div>
          )}

          {/* ── Marginalia: feedback feed ──────────────────────── */}
          <div
            class={[
              "space-y-3 px-4 py-3",
              store.stream === "talk" ? "hidden" : "flex-1",
            ]}
          >
            {/* Notes being written, above the filed ones. Each editor fills
              their own card as they go, so the wait is spent reading rather
              than watching a spinner. These are not notes yet: no reply box,
              no strike, nothing to act on until they are filed. */}
            {store.isGenerating &&
              !Object.values(store.streamingNotes).some(
                (stream) =>
                  stream.status === "running" ||
                  !!stream.text.trim() ||
                  !!stream.reasoning.trim(),
              ) && (
                <EditorialLoader
                  personas={store.personas}
                  label="The room is reading"
                  compact
                />
              )}
            {(() => {
              const streamingCards = store.personas
                .filter((p) => {
                  // Anything arriving counts, including reasoning. A model that
                  // thinks before it writes has an empty `text` for its first
                  // several seconds; keying the card on text alone left the
                  // panel blank for exactly as long as the model was working.
                  const s = store.streamingNotes[p.id];
                  if (!s) return false;
                  return (
                    s.status === "running" ||
                    !!s.text.trim() ||
                    !!s.reasoning.trim()
                  );
                })
                .map((persona) => (
                  <div
                    key={`streaming-${persona.id}`}
                    class="desk-card border-l-2 bg-[var(--color-paper-soft)]"
                    style={{
                      borderColor: persona.color,
                      ["--card-accent" as never]: persona.color,
                    }}
                    aria-live="polite"
                  >
                    {/* The same masthead the filed note will get, so the card
                    does not rearrange itself the moment it lands. */}
                  <div class="desk-card__head persona-critique-head room-stream-head" style={{ "--reading-progress": readingProgress(store.streamingNotes[persona.id]) }}>
                    <ReadingRing />
                    <PersonaMasthead
                      personaId={persona.id}
                      color={persona.color}
                      imageUrl={persona.imageUrl}
                      name={persona.name}
                      role={persona.role}
                      size={56}
                      activity={store.streamingNotes[persona.id].status === "running" ? store.streamingNotes[persona.id].activePart === "reasoning" ? "thinking" : "writing" : undefined}
                    />
                    <span class="desk-card__stamp">
                      {store.streamingNotes[persona.id].status === "running" ? (
                        <EditorialActivity kind={store.streamingNotes[persona.id].activePart === "reasoning" ? "reading" : "writing"} label={store.streamingNotes[persona.id].activePart === "reasoning" ? "Thinking…" : "Writing…"} />
                      ) : store.streamingNotes[persona.id].status === "complete" ? "Written" : "Interrupted"}
                    </span>
                    {/* The model's scratch work, folded away. Offered rather
                      than shown: it is how the note was arrived at, not the
                      note, and the room speaks in finished sentences. */}
                      {store.streamingNotes[persona.id].reasoning.trim() && (
                        <details class="desk-card__aside">
                          <summary class="cursor-pointer">
                            {store.streamingNotes[persona.id].activePart ===
                            "reasoning"
                              ? "thinking"
                              : "thought"}
                          </summary>
                          <p
                            class="mt-1 whitespace-pre-wrap border-l pl-2 text-[0.7rem] leading-4 text-[var(--color-ink-muted)]"
                            style="font-family: var(--font-typewriter); border-color: var(--color-rule);"
                          >
                            {store.streamingNotes[persona.id].reasoning}
                          </p>
                        </details>
                      )}
                    </div>
                    <div
                      class="desk-card__body comment-markdown"
                      dangerouslySetInnerHTML={renderMarkdown(
                        store.streamingNotes[persona.id].text,
                      )}
                    />
                  </div>
                ));
              // An empty nested JSX array makes Qwik recreate later siblings,
              // including the focused reply textarea, on every draft update.
              return streamingCards.length > 0 ? streamingCards : null;
            })()}

            {store.streamingSynthesis.trim() && (
              <div
                class="desk-card border border-[var(--color-paper-3)] bg-[var(--color-paper-soft)]"
                aria-live="polite"
              >
                <div class="desk-card__head">
                  <p class="desk-card__name">The Room's Verdict</p>
                  <span class="desk-card__stamp desk-card__stamp--quiet">
                    writing…
                  </span>
                </div>
                <div
                  class="desk-card__body comment-markdown"
                  dangerouslySetInnerHTML={renderMarkdown(
                    store.streamingSynthesis,
                  )}
                />
              </div>
            )}

            {store.feedback.length === 0 && !store.isGenerating && (
              <div class="room-empty px-4 py-2 text-center">
                <p
                  class="text-xl"
                  style="font-family: var(--font-display); color: var(--color-vermilion);"
                >
                  ❦
                </p>
                <p
                  class="mt-2 text-sm text-[var(--color-ink-light)]"
                  style="font-family: var(--font-serif); font-style: italic;"
                >
                  {store.roomSettings.backgroundRoom === false
                    ? "No notes yet. Reading on its own is off; get notes when you want them."
                    : store.backgroundRoom?.status === "reading"
                      ? "The editors are reading the draft now."
                      : `No notes yet. The editors read the draft on their own once it reaches ${MIN_EDITOR_WORDS} words and you pause.`}
                </p>
              </div>
            )}

            {(() => {
              const filtered = store.feedback;
              // When grouped, reduce to one entry per persona (the latest).
              const items: PersonaFeedback[] = store.groupByPersona
                ? Array.from(
                    filtered
                      .reduce((map, f) => {
                        const cur = map.get(f.personaId);
                        if (!cur || cur.timestamp < f.timestamp) {
                          map.set(f.personaId, f);
                        }
                        return map;
                      }, new Map<string, PersonaFeedback>())
                      .values(),
                  )
                : filtered;
              const keyOf = (f: PersonaFeedback) =>
                f.noteId ?? `${f.personaId}-${f.timestamp}`;
              const sheetNote = store.openNoteKey
                ? (filtered.find((f) => keyOf(f) === store.openNoteKey) ?? null)
                : null;

              /* The thread under a note, shared by the card and the sheet. */
              const renderThread = (feedback: PersonaFeedback) => {
                const noteId = feedback.noteId;
                const replies = noteId
                  ? (store.repliesByNote[noteId] ?? [])
                  : [];
                const replyFailure = noteId
                  ? store.replyFailures[noteId]
                  : undefined;
                const personaColor = feedback.personaColor;
                if (replies.length === 0) return null;
                const streaming =
                  feedback.noteId &&
                  store.isReplying &&
                  store.streamingReplies[feedback.noteId] !== undefined
                    ? (store.streamingReplies[feedback.noteId]?.text ?? "")
                    : null;
                return (
                  <div
                    class="board-thread"
                    style={{ ["--comment-color" as never]: personaColor }}
                  >
                    {replies.map((r) =>
                      r.authorKind === "persona" ? (
                        <div
                          key={r.id}
                          class="persona-note__reply"
                          data-author-kind="persona"
                        >
                          {r.personaId &&
                            r.personaId !== feedback.personaId && (
                              <span class="persona-note__guest">
                                <SpeakerFace
                                  personaId={r.personaId}
                                  name={r.author}
                                  size={22}
                                />
                              </span>
                            )}
                          <GroundedNote
                            class="comment-markdown"
                            text={r.text}
                            manuscript={store.manuscript}
                          />
                          <span class="board-thread__when">
                            {timeAgo(r.timestamp)}
                          </span>
                        </div>
                      ) : (
                        <div
                          key={r.id}
                          class="persona-note__reply persona-note__reply--writer"
                          data-author-kind="user"
                        >
                          <GroundedNote
                            class="comment-markdown"
                            text={r.text}
                            manuscript={store.manuscript}
                          />
                          <span class="board-thread__when">
                            {timeAgo(r.timestamp)}
                          </span>
                        </div>
                      ),
                    )}
                    {streaming !== null &&
                      (streaming.trim() ? (
                        <div
                          class="persona-note__reply is-streaming"
                          data-author-kind="persona"
                        >
                          <div
                            class="comment-markdown"
                            dangerouslySetInnerHTML={renderMarkdown(streaming)}
                          />
                        </div>
                      ) : (
                        <div class="persona-note__thinking" role="status">
                          <span aria-hidden="true" />
                          <span aria-hidden="true" />
                          <span aria-hidden="true" />
                          <span class="sr-only">{`${feedback.personaName} is replying`}</span>
                        </div>
                      ))}
                    {noteId && replyFailure && !store.isReplying && (
                      <CardNotice
                        tone="error"
                        message={replyFailure.message}
                        actionLabel="Retry reply"
                        showActionLabel
                        onAction$={() =>
                          submitReply(noteId, true, {
                            retryReplyId: replyFailure.replyId,
                          })
                        }
                      />
                    )}
                  </div>
                );
              };

              const renderReplyBox = (feedback: PersonaFeedback) => (
                <form
                  class="persona-note__compose board-compose"
                  style={{
                    ["--comment-color" as never]: feedback.personaColor,
                  }}
                  preventdefault:submit
                  onSubmit$={() => {
                    if (feedback.noteId) submitReply(feedback.noteId, true);
                  }}
                >
                  <textarea
                    class="board-compose__input persona-note__input"
                    autoFocus
                    rows={1}
                    aria-label={`Reply to ${feedback.personaName}`}
                    placeholder="Write back…"
                    value={store.replyDraft}
                    onInput$={(e) => {
                      store.replyDraft = (
                        e.target as HTMLTextAreaElement
                      ).value;
                    }}
                    onKeyDown$={[
                      holdEnter,
                      $((e: KeyboardEvent) => {
                        if (e.key === "Escape") {
                          cancelReply();
                          return;
                        }
                        if (
                          e.key !== "Enter" ||
                          e.shiftKey ||
                          e.isComposing ||
                          !feedback.noteId
                        )
                          return;
                        submitReply(feedback.noteId, true);
                      }),
                    ]}
                  />
                  <div class="board-compose__actions">
                    <button
                      type="button"
                      class="persona-note__tool focus-ring"
                      aria-label="File without asking for an answer"
                      title="File only: no answer"
                      disabled={!store.replyDraft.trim() || store.isReplying}
                      onClick$={() => {
                        if (feedback.noteId) submitReply(feedback.noteId, false);
                      }}
                    >
                      <FileIcon />
                    </button>
                    <button
                      type="button"
                      class="persona-note__tool focus-ring"
                      aria-label="Cancel reply"
                      title="Cancel (Esc)"
                      disabled={store.isReplying}
                      onClick$={cancelReply}
                    >
                      <CloseIcon />
                    </button>
                    <button
                      type="submit"
                      class="persona-note__send persona-note__send--tagged focus-ring"
                      aria-label={`Send reply to ${feedback.personaName} and ask for an answer`}
                      title="Send and ask the editor to answer (Enter)"
                      disabled={!store.replyDraft.trim() || store.isReplying}
                      aria-busy={store.isReplying}
                    >
                      <SendIcon />
                      <span>Send</span>
                      <DestinationTag to={aiConsequenceFor(store.aiSettings)} />
                    </button>
                  </div>
                </form>
              );

              /* What the writer does with a note: reply, settle it, ask for
                 a fix. The same keys on the card and in the open sheet. */
              const renderNoteKeys = (feedback: PersonaFeedback) => {
                const decision = store.decisions.find(
                  (d) => d.noteId === feedback.noteId,
                );
                return (
                  <>
                    <button
                      type="button"
                      class="board-key"
                      onClick$={() => {
                        if (feedback.noteId) openReply(feedback.noteId);
                      }}
                      title="Reply to this editor, or ask them to come back"
                    >
                      <ReplyIcon />
                      <span>Reply</span>
                    </button>
                    {feedback.noteId &&
                      (decision ? (
                        <button
                          type="button"
                          class="board-key is-on"
                          onClick$={() => decideNote(feedback, null)}
                          title="Undo. The editors may raise this passage again."
                        >
                          {decision.kind === "intentional" ? (
                            <CheckIcon />
                          ) : (
                            <LaterIcon />
                          )}
                          <span>
                            {decision.kind === "intentional"
                              ? "Meant as written"
                              : "For later"}
                          </span>
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            class="board-key board-key--icon board-key--keep"
                            aria-label="Intentional"
                            onClick$={() => decideNote(feedback, "intentional")}
                            title="Intentional: the editors won't raise it again unless the passage changes"
                          >
                            <CheckIcon />
                          </button>
                          <button
                            type="button"
                            class="board-key board-key--icon"
                            aria-label="Later"
                            onClick$={() => decideNote(feedback, "later")}
                            title="Later: come back after the draft; the editors won't repeat it meanwhile"
                          >
                            <LaterIcon />
                          </button>
                        </>
                      ))}
                    {feedback.anchor &&
                      effectiveLevel(store.roomSettings, feedback.personaId) !==
                        "comments" && (
                        <button
                          type="button"
                          class="board-key board-key--ask focus-ring"
                          aria-label={
                            store.fixingNoteId === feedback.noteId
                              ? "Drafting a fix"
                              : "Ask for a fix"
                          }
                          aria-busy={store.fixingNoteId === feedback.noteId}
                          disabled={store.fixingNoteId === feedback.noteId}
                          onClick$={() => askForFix(feedback)}
                          title="Ask this editor to propose an edit to the passage"
                        >
                          <FixIcon />
                          <span>Ask for a fix</span>
                          <DestinationTag to={aiConsequenceFor(store.aiSettings)} />
                        </button>
                      )}
                  </>
                );
              };

              const renderVerdictKeys = (feedback: PersonaFeedback) =>
                feedback.traceId ? (
                  <>
                    <button
                      type="button"
                      class={[
                        "board-key board-key--icon board-key--good",
                        {
                          "is-on":
                            store.aiFeedback[feedback.traceId]?.sentiment ===
                            "positive",
                        },
                      ]}
                      aria-label="Mark this note helpful"
                      title="This note was useful"
                      onClick$={() => submitAiFeedback(feedback, "positive")}
                    >
                      <UpIcon />
                    </button>
                    <button
                      type="button"
                      class={[
                        "board-key board-key--icon board-key--bad",
                        {
                          "is-on":
                            store.aiFeedback[feedback.traceId]?.sentiment ===
                            "negative",
                        },
                      ]}
                      aria-label="Mark this note as needing work"
                      title="This note needs work"
                      onClick$={() => submitAiFeedback(feedback, "negative")}
                    >
                      <DownIcon />
                    </button>
                  </>
                ) : null;

              const cards = items.map((feedback, cardIndex) => {
                const persona = store.personas.find(
                  (p) => p.id === feedback.personaId,
                );
                const isExpanded = store.expandedPersonas.has(
                  feedback.personaId,
                );
                const groupCount = store.groupByPersona
                  ? filtered.filter((f) => f.personaId === feedback.personaId)
                      .length
                  : 0;
                const noteKey = keyOf(feedback);
                // While the note is open in the sheet, its reply box lives
                // there; one textarea bound to the draft, not two.
                const replyOpen =
                  store.replyingTo === feedback.noteId &&
                  store.openNoteKey !== noteKey;
                const personaColor = feedback.personaColor;
                const bodyClamped =
                  store.compactView && !store.expandedFeedback.has(noteKey);
                // A note the room left unasked is a remark over the shoulder,
                // not a filed report, so it gets lighter chrome and says where
                // it came from, and never looks like work the writer requested.
                const isPassing = feedback.origin === "background";
                const decision = store.decisions.find(
                  (d) => d.noteId === feedback.noteId,
                );
                const kind = isPassing
                  ? "in passing"
                  : typeLabel(feedback.type);
                return (
                  <article
                    key={noteKey}
                    aria-label={`${kind}, from ${feedback.personaName}`}
                    class={[
                      "desk-card note-card board-card",
                      { "feedback-enter": !!feedback.noteId && store.freshNoteIds.includes(feedback.noteId) },
                      isPassing ? "note-card--passing" : "note-card--filed",
                      { "is-settled": !!decision },
                    ]}
                    style={{
                      ["--clip-color" as never]: personaColor,
                      ["--flash-ink" as never]: personaColor,
                      ["--slip-delay" as never]: `${Math.min(cardIndex, 5) * 50}ms`,
                      ["--card-accent" as never]: personaColor,
                      ["--comment-color" as never]: personaColor,
                    }}
                  >
                    {/* The face names its speaker on hover; the card keeps
                      its line for what kind of note this is and when. */}
                    <header class={["note-card__head board-card__head", { "room-filed-impression": !!feedback.noteId && store.freshNoteIds.includes(feedback.noteId) }]}>
                      <SpeakerFace
                        personaId={feedback.personaId}
                        name={feedback.personaName}
                        size={isPassing ? 30 : 34}
                      />
                      <p class="board-card__kind">
                        <span class="board-card__kind-label">{kind}</span>
                        <span class="note-card__when">
                          {timeAgo(feedback.timestamp)}
                        </span>
                      </p>
                      <div class="note-card__tools board-card__tools">
                        <button
                          type="button"
                          class="persona-note__tool persona-note__tool--talk focus-ring"
                          aria-label={`Talk with ${feedback.personaName} about this note`}
                          title={`Talk with ${feedback.personaName}`}
                          onClick$={() =>
                            openLiveVoice(
                              feedback.personaName,
                              feedback.feedback,
                            )
                          }
                        >
                          <MicIcon />
                        </button>
                        <span class="persona-note__tool">
                          <SpeakButton
                            inheritColor
                            id={noteKey}
                            text={feedback.feedback}
                            voice={persona?.speechVoice}
                            voices={persona?.speechVoices}
                            instructions={persona?.voice}
                            label={feedback.personaName}
                          />
                        </span>
                        <button
                          type="button"
                          class="persona-note__tool note-card__open focus-ring"
                          data-note-open={noteKey}
                          aria-haspopup="dialog"
                          aria-label={`Open the full note from ${feedback.personaName}`}
                          title="Open the full note"
                          onClick$={() => {
                            store.openNoteKey = noteKey;
                          }}
                        >
                          <ExpandIcon />
                        </button>
                      </div>
                    </header>

                    {feedback.anchor && (
                      <blockquote
                        class="desk-card__quote desk-card__quote--action"
                        onClick$={() => {
                          if (feedback.noteId) {
                            window.dispatchEvent(
                              new CustomEvent("twyne:scroll-to-persona-note", {
                                detail: feedback.noteId,
                              }),
                            );
                          }
                        }}
                        title="Show this note in the manuscript"
                      >
                        « {truncate(feedback.anchor, 160)} »
                      </blockquote>
                    )}

                    <GroundedNote
                      data-speech-id={noteKey}
                      class={`desk-card__body comment-markdown${
                        bodyClamped ? " desk-card__body--clamped" : ""
                      }`}
                      title={
                        bodyClamped ? "Click to read the full note" : undefined
                      }
                      onClick$={
                        store.compactView
                          ? $(() => {
                              const cur = new Set(store.expandedFeedback);
                              if (cur.has(noteKey)) cur.delete(noteKey);
                              else cur.add(noteKey);
                              store.expandedFeedback = cur;
                            })
                          : undefined
                      }
                      text={feedback.feedback}
                      manuscript={store.manuscript}
                    />

                    {!bodyClamped && (
                      <NoteEvidenceList
                        evidence={noteEvidence(feedback)}
                        context={feedback.feedback}
                      />
                    )}

                    {/* Why the note was wrong, once the writer has said it
                      was. Its own row rather than a sixth item in the foot,
                      which is a two-cluster row and stays one. */}
                    {feedback.traceId &&
                      store.aiFeedback[feedback.traceId]?.sentiment ===
                        "negative" && (
                        <div class="flex flex-wrap items-center gap-1.5">
                          <span
                            class="text-[0.6rem] tracking-[0.14em] uppercase text-[var(--color-ink-muted)]"
                            style="font-family: var(--font-typewriter);"
                          >
                            what missed?
                          </span>
                          {(
                            [
                              ["grounding", "not grounded"],
                              ["usefulness", "not useful"],
                              ["tone", "wrong tone"],
                              ["incorrect", "incorrect"],
                              ["too_long", "too long"],
                              ["other", "other"],
                            ] as const
                          ).map(([reason, label]) => (
                            <button
                              key={reason}
                              class="rounded border border-[var(--color-paper-3)] px-1.5 py-0.5 text-[0.6rem] text-[var(--color-ink-muted)] hover:border-[var(--color-vermilion)] hover:text-[var(--color-vermilion)]"
                              onClick$={() =>
                                submitAiFeedback(feedback, "negative", reason)
                              }
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      )}

                    {/* Threaded replies */}
                    {renderThread(feedback)}

                    {replyOpen ? (
                      renderReplyBox(feedback)
                    ) : (
                      // The foot. What the writer does with the note on the
                      // left; what they say about the note on the right.
                      <div class="desk-card__foot">
                        <div class="desk-card__foot-start">
                          {renderNoteKeys(feedback)}
                          {store.groupByPersona && groupCount > 1 && (
                            <button
                              type="button"
                              class={["board-key", { "is-on": isExpanded }]}
                              onClick$={() => {
                                const cur = new Set(store.expandedPersonas);
                                if (cur.has(feedback.personaId))
                                  cur.delete(feedback.personaId);
                                else cur.add(feedback.personaId);
                                store.expandedPersonas = cur;
                              }}
                              title={`Earlier notes from ${feedback.personaName}`}
                            >
                              <span>
                                {isExpanded
                                  ? "Hide older"
                                  : `${groupCount - 1} older`}
                              </span>
                            </button>
                          )}
                        </div>
                        {feedback.traceId && (
                          <div class="desk-card__foot-end desk-card__reveal">
                            {renderVerdictKeys(feedback)}
                          </div>
                        )}
                      </div>
                    )}
                  </article>
                );
              });

              /* The note opened out: the whole of it at a reading measure,
                 who wrote it and why it is here, and the same keys as the
                 card. A native modal dialog, so Escape, the focus trap and
                 focus return are the browser's. */
              const sheetPersona = sheetNote
                ? store.personas.find((p) => p.id === sheetNote.personaId)
                : undefined;
              const sheetPassing = sheetNote?.origin === "background";
              const sheetKey = sheetNote ? keyOf(sheetNote) : "";
              const sheet = (
                <dialog
                  key="note-sheet"
                  ref={noteSheet}
                  class={[
                    "note-sheet twyne-sheet",
                    sheetPassing ? "note-sheet--passing" : "note-sheet--filed",
                  ]}
                  aria-labelledby="note-sheet-title"
                  style={
                    sheetNote
                      ? {
                          ["--card-accent" as never]: sheetNote.personaColor,
                          ["--comment-color" as never]: sheetNote.personaColor,
                        }
                      : undefined
                  }
                  onClose$={() => {
                    const key = store.openNoteKey;
                    store.openNoteKey = null;
                    // The browser hands focus back to the opener; if the card
                    // re-rendered in the meantime, find its open key again.
                    requestAnimationFrame(() => {
                      if (!key || document.activeElement !== document.body)
                        return;
                      document
                        .querySelector<HTMLElement>(
                          `[data-note-open="${CSS.escape(key)}"]`,
                        )
                        ?.focus();
                    });
                  }}
                  onClick$={(event, el) => {
                    // A click on the backdrop lands on the dialog itself.
                    if (event.target === el) el.close();
                  }}
                >
                  {sheetNote && (
                    <div class="note-sheet__page">
                      <header class="note-sheet__head">
                        <CardBust
                          personaId={sheetNote.personaId}
                          name={sheetNote.personaName}
                        />
                        <p id="note-sheet-title" class="note-sheet__kind">
                          <span class="sr-only">
                            {`${sheetNote.personaName}: `}
                          </span>
                          {sheetPassing
                            ? "In passing · left while you wrote"
                            : typeLabel(sheetNote.type)}
                          <span class="note-sheet__when">
                            {timeAgo(sheetNote.timestamp)}
                          </span>
                        </p>
                        <div class="note-sheet__tools persona-note__tools">
                          <button
                            type="button"
                            class="persona-note__tool persona-note__tool--talk focus-ring"
                            aria-label={`Talk with ${sheetNote.personaName} about this note`}
                            title={`Talk with ${sheetNote.personaName}`}
                            onClick$={() => {
                              noteSheet.value?.close();
                              openLiveVoice(
                                sheetNote.personaName,
                                sheetNote.feedback,
                              );
                            }}
                          >
                            <MicIcon />
                          </button>
                          <span class="persona-note__tool">
                            <SpeakButton
                              inheritColor
                              id={`${sheetKey}-sheet`}
                              text={sheetNote.feedback}
                              voice={sheetPersona?.speechVoice}
                              voices={sheetPersona?.speechVoices}
                              instructions={sheetPersona?.voice}
                              label={sheetNote.personaName}
                            />
                          </span>
                          <button
                            type="button"
                            class="persona-note__tool note-sheet__close focus-ring"
                            autoFocus
                            aria-label="Close the note"
                            title="Close (Esc)"
                            onClick$={() => noteSheet.value?.close()}
                          >
                            <CloseIcon />
                          </button>
                        </div>
                      </header>

                      <div class="note-sheet__scroll">
                        {sheetNote.anchor && (
                          <button
                            type="button"
                            class="note-sheet__quote"
                            title="Close and show this passage in the manuscript"
                            onClick$={() => {
                              const id = sheetNote.noteId;
                              noteSheet.value?.close();
                              if (id)
                                window.dispatchEvent(
                                  new CustomEvent(
                                    "twyne:scroll-to-persona-note",
                                    { detail: id },
                                  ),
                                );
                            }}
                          >
                            <span class="note-sheet__quote-text">
                              « {sheetNote.anchor} »
                            </span>
                            <span class="note-sheet__quote-go">
                              show in the manuscript ↗
                            </span>
                          </button>
                        )}
                        <GroundedNote
                          data-speech-id={`${sheetKey}-sheet`}
                          class="note-sheet__body comment-markdown"
                          text={sheetNote.feedback}
                          manuscript={store.manuscript}
                        />
                        {renderThread(sheetNote)}
                      </div>

                      {store.replyingTo === sheetNote.noteId &&
                      sheetNote.noteId ? (
                        <div class="note-sheet__reply">
                          {renderReplyBox(sheetNote)}
                        </div>
                      ) : (
                        <footer class="desk-card__foot note-sheet__foot">
                          <div class="desk-card__foot-start">
                            {renderNoteKeys(sheetNote)}
                          </div>
                          {sheetNote.traceId && (
                            <div class="desk-card__foot-end">
                              {renderVerdictKeys(sheetNote)}
                            </div>
                          )}
                        </footer>
                      )}
                    </div>
                  )}
                </dialog>
              );
              return [...cards, sheet];
            })()}
          </div>

          {/* ── The talk around the notes, and the line to speak on ── */}
          <RoomTalk
            folioId={activeFolioId}
            cast={store.personas}
            brief={brief}
            manuscript={store.manuscript}
            showThread={store.stream !== "notes"}
            onSaid$={$(() => {
              if (store.stream === "notes") store.stream = "all";
            })}
          />
        </div>

        {/* ── Full-page cast analysis: a real expanded view, not a sidebar inset ── */}
        {store.analysis && store.analysisOpen && (
          <div
            class="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 px-4 py-8"
            onClick$={() => {
              store.analysisOpen = false;
            }}
          >
            <div
              class="w-full max-w-3xl bg-[var(--color-paper)] border border-[var(--color-paper-3)] rounded shadow-xl"
              onClick$={(e) => e.stopPropagation()}
            >
              <div class="sticky top-0 flex items-center justify-between border-b border-[var(--color-paper-3)] bg-[var(--color-paper)] px-6 py-4 rounded-t">
                <div>
                  <p class="dept-label">The Full Analysis</p>
                  {store.analysis.briefTitle && (
                    <p
                      class="mt-0.5 text-[13px] text-[var(--color-ink-light)]"
                      style="font-family: var(--font-serif);"
                    >
                      {store.analysis.briefTitle}
                    </p>
                  )}
                </div>
                <div class="flex items-center gap-4">
                  <SpeechTransport
                    id={ANALYSIS_READING_ID}
                    onPlay$={readRoomAloud}
                    playLabel="Read the whole room aloud, each editor in turn"
                  />
                  <Link
                    href="/analysis/"
                    class="text-[10px] tracking-[0.15em] uppercase text-[var(--color-ink-muted)] hover:text-[var(--color-vermilion)]"
                    style="font-family: var(--font-typewriter);"
                    title="Open as a full page"
                  >
                    ↗ full page
                  </Link>
                  <button
                    onClick$={downloadAnalysis}
                    class="text-[10px] tracking-[0.15em] uppercase text-[var(--color-ink-muted)] hover:text-[var(--color-vermilion)]"
                    style="font-family: var(--font-typewriter);"
                    title="Download as Markdown"
                  >
                    ⇩ download
                  </button>
                  <button
                    onClick$={() => {
                      store.analysis = null;
                      store.analysisOpen = false;
                    }}
                    class="text-[10px] tracking-[0.15em] uppercase text-[var(--color-ink-muted)] hover:text-[var(--color-vermilion)]"
                    style="font-family: var(--font-typewriter);"
                    title="Clear the full analysis"
                  >
                    ✕ clear
                  </button>
                  <button
                    onClick$={() => {
                      store.analysisOpen = false;
                    }}
                    class="icon-btn text-sm"
                    aria-label="Close full analysis"
                    title="Close"
                  >
                    ✕
                  </button>
                </div>
              </div>

              {store.analysis.memos.length > 1 && (
                <div class="flex flex-wrap items-center gap-2 border-b border-[var(--color-paper-3)] px-6 py-2.5">
                  <span
                    class="text-[10px] tracking-[0.15em] uppercase text-[var(--color-ink-muted)]"
                    style="font-family: var(--font-typewriter);"
                  >
                    Jump to
                  </span>
                  {store.analysis.memos.map((memo) => (
                    <button
                      key={memo.personaId}
                      onClick$={() => scrollToMemo(memo.personaId)}
                      class="rounded-full border px-2.5 py-0.5 text-[10px] tracking-[0.1em] uppercase transition-colors hover:bg-[var(--color-paper-soft)]"
                      style={{
                        fontFamily: "var(--font-typewriter)",
                        borderColor: memo.personaColor,
                        color: memo.personaColor,
                      }}
                    >
                      {memo.personaName}
                    </button>
                  ))}
                </div>
              )}

              <div class="px-6 py-5">
                {store.analysis.synthesis && (
                  <div class="mb-5 p-3 bg-[var(--color-paper-soft)] border border-[var(--color-paper-3)] rounded">
                    <div class="flex items-center justify-between">
                      <p class="dept-label">The Room's Verdict</p>
                      <div class="flex items-center gap-2">
                        <SpeakButton
                          compact
                          id="analysis-synthesis"
                          text={store.analysis.synthesis}
                          label="the room"
                        />
                        <button
                          onClick$={() =>
                            copyAnalysisText(
                              "synthesis",
                              store.analysis!.synthesis,
                            )
                          }
                          class="text-[10px] tracking-[0.1em] uppercase text-[var(--color-ink-muted)] hover:text-[var(--color-vermilion)]"
                          style="font-family: var(--font-typewriter);"
                        >
                          {store.analysisCopiedId === "synthesis"
                            ? "✓ copied"
                            : "copy"}
                        </button>
                      </div>
                    </div>
                    <div
                      data-speech-id="analysis-synthesis"
                      class="comment-markdown mt-2 text-[13px] leading-6 text-[var(--color-ink)]"
                      style="font-family: var(--font-serif);"
                      dangerouslySetInnerHTML={renderMarkdown(
                        store.analysis.synthesis,
                      )}
                    />
                  </div>
                )}

                <div class="space-y-5">
                  {store.analysis.memos.map((memo) => {
                    const collapsed = !!store.analysisCollapsed[memo.personaId];
                    return (
                      <article
                        key={memo.personaId}
                        id={`analysis-memo-${memo.personaId}`}
                        class="scroll-mt-24 pl-3"
                        style={{ borderLeft: `3px solid ${memo.personaColor}` }}
                      >
                        <div class="persona-critique-head">
                          <PersonaMasthead
                            personaId={memo.personaId}
                            name={memo.personaName}
                            role={
                              store.personas.find(
                                (p) => p.id === memo.personaId,
                              )?.role
                            }
                          />
                          <div class="flex items-center gap-2">
                            <button
                              onClick$={() =>
                                toggleMemoCollapsed(memo.personaId)
                              }
                              class="flex items-center gap-1.5 text-[11px] tracking-[0.1em] uppercase text-[var(--color-ink-muted)]"
                              style="font-family: var(--font-typewriter);"
                              aria-expanded={!collapsed}
                              aria-label={`${collapsed ? "Expand" : "Collapse"} ${memo.personaName}'s analysis`}
                            >
                              <span aria-hidden="true">
                                {collapsed ? "▸" : "▾"}
                              </span>
                              {collapsed ? "Show" : "Hide"}
                            </button>
                            <SpeakButton
                              compact
                              id={`analysis-memo-${memo.personaId}`}
                              text={memo.text}
                              voice={
                                store.personas.find(
                                  (p) => p.id === memo.personaId,
                                )?.speechVoice
                              }
                              voices={
                                store.personas.find(
                                  (p) => p.id === memo.personaId,
                                )?.speechVoices
                              }
                              instructions={
                                store.personas.find(
                                  (p) => p.id === memo.personaId,
                                )?.voice
                              }
                              label={memo.personaName}
                            />
                            <button
                              onClick$={() =>
                                copyAnalysisText(memo.personaId, memo.text)
                              }
                              class="text-[10px] tracking-[0.1em] uppercase text-[var(--color-ink-muted)] hover:text-[var(--color-vermilion)]"
                              style="font-family: var(--font-typewriter);"
                            >
                              {store.analysisCopiedId === memo.personaId
                                ? "✓ copied"
                                : "copy"}
                            </button>
                          </div>
                        </div>
                        {!collapsed && (
                          <div
                            data-speech-id={`analysis-memo-${memo.personaId}`}
                            class="comment-markdown mt-1 text-[13px] leading-6 text-[var(--color-ink)]"
                            style="font-family: var(--font-serif);"
                            dangerouslySetInnerHTML={renderMarkdown(memo.text)}
                          />
                        )}
                      </article>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}
      </>
    );
  },
);

/* ── Draft text helpers ──────────────────────────────────────── */

async function readCurrentDraftText(): Promise<string> {
  let draftText = "";
  const receive = (e: Event) => {
    draftText = (e as CustomEvent).detail as string;
  };
  window.addEventListener("twyne:draft-text", receive);
  window.dispatchEvent(new CustomEvent("twyne:request-draft"));
  window.removeEventListener("twyne:draft-text", receive);
  return draftText || (await loadDraftText());
}

/* ── Display helpers ────────────────────────────────────────── */

/**
 * One line describing what the background room is doing. Deliberately states
 * how much more writing it is waiting for, so the cadence never feels
 * arbitrary: a writer who can see "180 more words" understands the room, and
 * a writer watching a silent panel does not.
 */
function backgroundRoomLabel(s: BackgroundRoomSnapshot): string {
  switch (s.status) {
    case "reading":
      return "The room is reading your new pages…";
    case "error":
      return "The room stopped reading. It will try again";
    case "armed": {
      return "The room will read when you pause";
    }
    case "idle":
    default: {
      if (s.passesThisSession >= 1 && s.lastPassAt > 0) {
        return `The room last read ${timeAgo(s.lastPassAt)}`;
      }
      const remaining = Math.max(
        0,
        WORD_DELTA_THRESHOLD - Math.max(0, s.pendingWords),
      );
      return remaining > 0
        ? `The room reads again after ${remaining} more new or rewritten words`
        : "The room is listening";
    }
  }
}

function typeLabel(type: PersonaFeedback["type"]): string {
  switch (type) {
    case "encouragement":
      return "in defense of";
    case "suggestion":
      return "a small suggestion";
    case "critique":
      return "a counter-reading";
    case "perspective":
      return "from the audience";
  }
}

function truncate(text: string, n: number): string {
  if (text.length <= n) return text;
  return text.slice(0, n - 1).trimEnd() + "…";
}

/** "5m", "3h": the panel's rows are too narrow for " ago". */
function timeAgo(timestamp: number): string {
  return formatTimeAgo(timestamp, { compact: true });
}

/** Progress is intentionally capped until the stream actually completes. */
function readingProgress(stream: GenerationStreamSnapshot | undefined): number {
  if (!stream) return 0;
  if (stream.status === "complete") return 1;
  if (stream.status === "error") return 0;
  if (stream.activePart === "reasoning" || stream.reasoningStatus === "running")
    return Math.min(0.35, 0.12 + stream.reasoning.length / 5000);
  if (stream.activePart === "text" || stream.textStatus !== "pending")
    return Math.min(0.92, 0.35 + stream.text.length / 5000);
  return 0.1;
}
const ReadingRing = component$(() => (
  <svg class="room-reading-ring" viewBox="0 0 40 40" aria-hidden="true">
    <circle cx="20" cy="20" r="18" pathLength="1" />
  </svg>
));
