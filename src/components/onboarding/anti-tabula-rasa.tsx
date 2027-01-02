import { currentModelLocale } from "../../i18n/model-language";
import {
  useComputed$,
  component$,
  Fragment,
  $,
  useStore,
  useSignal,
  useVisibleTask$,
  type PropFunction,
} from "@qwik.dev/core";
import type {
  ConstraintTriage,
  DossierAttachment,
  DossierCheckResult,
  DossierProbe,
  Persona,
  ProjectBrief,
  ProjectInterviewAnswers,
} from "../../types";
import {
  isAnswered,
  probeAnswerText,
  upsertProbe,
} from "../../utils/dossier-probes";
import { ProbeInput } from "./probe-input";
import { AnswerStrength } from "../brief/answer-strength";
import {
  briefStrengthViews,
  briefWhole,
  constraintTriageFor,
  overrideConstraintLine,
  useBriefStrength,
} from "../brief/use-brief-strength";
import {
  SPLIT_PROBE_PREFIX,
  softSpots,
  splitProbe,
  syncSplitProbes,
  type BriefField,
} from "../../utils/brief-strength";
import { FIELD_DEPARTMENTS, type Span } from "../../utils/brief-facets";
import { useConvexClient } from "../../utils/convex-context";
import { api } from "../../../convex/_generated/api";
import {
  loadActiveFolioIdFromIdb,
  loadAiSettingsFromIdb,
} from "../../utils/idb";
import type { InterviewMessage } from "../../utils/ai-client";
import { useBriefVoice } from "./use-brief-voice";
import { reportApplicationDiagnostic } from "../../utils/application-diagnostics";
import {
  DEFAULT_INTERVIEW_ANSWERS,
  EMPTY_INTERVIEW_ANSWERS,
} from "../../utils/anti-tabula-rasa";
import { DossierAttachmentsEditor } from "./dossier-attachments-editor";
import {
  buildFormProbeMessages,
  buildLocalFormProbes,
  FORM_PROBE_COUNT,
  mergeFormProbesWithLimit,
  mergeProviderFormProbes,
  probeDraftKey,
  requireFormProbe,
} from "../../utils/form-probes";
import type { AppError } from "../../types/application-errors";
import { normalizeApplicationError } from "../../utils/application-errors";
import { ApplicationNotice } from "../ui/application-notice";
import { useAuth } from "../../utils/auth-context";
import { DossierPreview } from "../brief/dossier-preview";
import { DossierFolio } from "./dossier-folio";
import { DossierFolioSkeleton } from "./dossier-folio-skeleton";
import { DossierTopBar } from "./dossier-top-bar";
import { WritingFormatInput } from "./writing-format-input";
import type { DossierFilingState } from "../../utils/dossier-filing";
import type { BriefEdition } from "../../utils/brief-history";
import { DOSSIER_FIELD_LABELS } from "../../utils/house-model";
import { RoomThread } from "../brief/room-thread";
import { LineVoice } from "../brief/line-voice";
import {
  joinSpoken,
  spokenAddress,
  type LineOutcome,
  type VoiceCommand,
  type VoiceEntry,
  type VoicePlace,
} from "../../utils/line-voice";
import { InsertMaterial } from "../ui/insert-material";
import {
  briefRoomCanSpeak,
  loadBriefCast,
  readFloor,
  speakInBriefRoom,
  type BriefRoomLine,
} from "../../utils/brief-room";
import { withoutMentions, yieldsTo } from "../../utils/room-floor";
import {
  appendRoomLog,
  loadRoomLog,
  logFromThreads,
  readBriefRoomDraft,
} from "../../utils/room-log";
import { referenceNoteForInterview } from "../../utils/reference-intake";

import {
  clearBriefFormDraft,
  FLUSH_BRIEF_DRAFT,
  hasBriefFormDraft,
  loadBriefFormDraft,
  saveBriefFormDraft,
  type BriefFormDraft,
  type BriefFormSelection,
} from "../../utils/brief-form-draft";

type InterviewMode = "first-run" | "refine";

/** What committing a line came to, however the line arrived. */
export type CommitOutcome = LineOutcome;

type StepKind = "input" | "textarea" | "import" | "attachments" | "probes";

interface InterviewStep {
  /** Only set for answer-bearing steps (input/textarea). */
  field?: keyof ProjectInterviewAnswers;
  /** Roman numeral for the masthead; I, II, III… */
  numeral: string;
  /** Department name, like a magazine section header */
  department: string;
  question: string;
  hint: string;
  placeholder: string;
  rows?: number;
  kind: StepKind;
}

const STEPS: InterviewStep[] = [
  {
    field: "workingTitle",
    numeral: "I",
    department: "Dept. of the Working Title",
    question: "What are we calling it, for now?",
    hint: "Give the piece a working name so the room has something to hold onto.",
    placeholder: "A working title, anything you can carry across a desk",
    kind: "input",
  },
  {
    field: "format",
    numeral: "II",
    department: "Dept. of Form",
    question: "What kind of piece is this?",
    hint: "Essay, memo, chapter, dispatch, proposal, profile, polemic, or something stranger.",
    placeholder: "Essay",
    kind: "input",
  },
  {
    field: "audience",
    numeral: "III",
    department: "Dept. of the Reader",
    question: "Who is this for?",
    hint: "Name the actual reader, not just a demographic label. Picture one face.",
    placeholder:
      "A skeptical, smart reader who needs the argument made plainly",
    rows: 4,
    kind: "textarea",
  },
  {
    field: "goal",
    numeral: "IV",
    department: "Dept. of Intent",
    question: "What should the piece accomplish?",
    hint: "This becomes the north star for the draft and the editorial board.",
    placeholder:
      "Convince them, inform them, move them, or change how they think.",
    rows: 4,
    kind: "textarea",
  },
  {
    field: "tone",
    numeral: "V",
    department: "Dept. of Voice",
    question: "What tone should the room protect?",
    hint: "Say how the draft should feel, not just how it should sound.",
    placeholder: "Calm, exact, and a little sharp where it matters",
    kind: "input",
  },
  {
    field: "constraints",
    numeral: "VI",
    department: "Dept. of Non-Negotiables",
    question: "What constraints or non-negotiables matter?",
    hint: "Sources, boundaries, forbidden moves, or must-keep material.",
    placeholder:
      "Keep claims tied to evidence, avoid jargon, preserve the anecdote in the second paragraph.",
    rows: 4,
    kind: "textarea",
  },
  {
    field: "successSignal",
    numeral: "VII",
    department: "Dept. of the Landing",
    question: "How will we know the draft has landed?",
    hint: "Describe the signal of success from the reader's side.",
    placeholder:
      "A reader can state the thesis back to us and knows why it matters.",
    rows: 4,
    kind: "textarea",
  },
  {
    numeral: "VIII",
    department: "Dept. of Particulars",
    question: "The particulars",
    hint: "Answer the questions that would help someone write this piece.",
    placeholder: "",
    kind: "probes",
  },
  {
    numeral: "IX",
    department: "Dept. of Prior Material",
    question: "Which notes or draft should this brief carry?",
    hint: "Paste or upload prose. It also becomes the opening of an empty manuscript.",
    placeholder:
      "Paste an outline, a stalled draft, research notes, source quotes. Whatever the room should hold while you write.",
    rows: 12,
    kind: "import",
  },
  {
    numeral: "X",
    department: "Dept. of References",
    question: "Anything else the room should know about, and why?",
    hint: "Add as many documents or links as you like, each with a one-line note on why it matters. Skip if there's nothing yet.",
    placeholder: "",
    kind: "attachments",
  },
];

const PARTICULARS_STEP = STEPS.findIndex((entry) => entry.kind === "probes");

/** What the working copy beside the form calls each question. */
const SPOKEN_NAMES: Record<BriefField, string> = {
  workingTitle: "Title",
  format: "Format",
  audience: "Audience",
  goal: "Goal",
  tone: "Tone",
  constraints: "Non-negotiables",
  successSignal: "Success signal",
};

/**
 * Every name a writer might call a question out loud: the department on the
 * sheet, the label in the working copy, the entry in the filed brief.
 */
const VOICE_ENTRIES: VoiceEntry[] = STEPS.map((entry, index) => ({
  index,
  names: [
    entry.department.replace(/^Dept\. of (?:the )?/, ""),
    ...(entry.field
      ? [DOSSIER_FIELD_LABELS[entry.field], SPOKEN_NAMES[entry.field]]
      : []),
  ],
}));

// A fast paste and page turn can beat the first lazy input handler. Read the
// departing control while it is still mounted, including a deliberate clear.
function captureOpenField(
  draft: BriefFormDraft,
  control: HTMLInputElement | HTMLTextAreaElement | undefined,
) {
  if (
    !control?.isConnected ||
    control.dataset.dossierStep !== String(draft.step)
  )
    return;
  const step = STEPS[draft.step];
  const saved = step?.field
    ? draft.answers[step.field]
    : draft.existingMaterial;
  if (control.value === saved) return;
  // Native fields normalize line endings. Keep the original source and its
  // filename when the displayed text is unchanged.
  const displayed =
    control instanceof HTMLTextAreaElement
      ? saved.replace(/\r\n?/g, "\n")
      : saved.replace(/[\r\n]/g, "");
  if (control.value === displayed) return;
  if (step?.field) draft.answers[step.field] = control.value;
  else if (step?.kind === "import") {
    draft.existingMaterial = control.value;
    draft.importedFilename = "";
  }
}

function conversationAnswers(
  answers: ProjectInterviewAnswers,
  mode: InterviewMode,
): Partial<ProjectInterviewAnswers> {
  return mode === "refine"
    ? { ...answers }
    : Object.fromEntries(
        Object.entries(answers).filter(([, answer]) => answer.trim()),
      );
}

// A textarea keeps its native selection while its text children update the
// default value. Only an explicit replacement should overwrite a live edit.
function replaceOpenTextarea(
  element: HTMLInputElement | HTMLTextAreaElement | undefined,
  field: BriefField | "import",
  text: string,
) {
  if (!(element instanceof HTMLTextAreaElement)) return;
  const entry = STEPS[Number(element.dataset.dossierStep)];
  if ((entry?.field ?? entry?.kind) === field && element.value !== text)
    element.value = text;
}

/**
 * Particulars are drafted from the landing question onward, so the
 * questions are waiting when the writer turns the page instead of loading
 * while they watch.
 */
function draftsParticulars(index: number): boolean {
  return index >= PARTICULARS_STEP - 1;
}

interface AntiTabulaRasaProps {
  /**
   * The route chrome, filed into the folio's top edge. It arrives as plain
   * props rather than projected content because the bar lives two components
   * deep: inside the folio the form renders, and re-projecting a slot that
   * far is more fragile than handing down five serialisable values.
   */
  folioId?: string | null;
  chromeBackHref: string;
  chromeBackLabel: string;
  chromeShowStartOver?: boolean;
  onStartOver$?: PropFunction<() => void>;
  onUseConversation$: PropFunction<
    (draft: {
      answers: Partial<ProjectInterviewAnswers>;
      attachments: DossierAttachment[];
      probes: DossierProbe[];
      material: string;
      filename: string;
      messages?: InterviewMessage[];
      constraintTriage: ConstraintTriage | null;
    }) => void
  >;
  filingState?: DossierFilingState;
  draftScope?: string;
  draftBase?: string;
  filedBrief?: ProjectBrief;
  initialAnswers?: ProjectInterviewAnswers | null;
  initialAttachments?: DossierAttachment[];
  initialProbes?: DossierProbe[];
  /** The filed brief's constraint reading; kinds set by hand carry over. */
  initialConstraintTriage?: ConstraintTriage | null;
  briefEditions?: BriefEdition[];
  /**
   * Existing manuscript text to seed the "starting material" field with. Set
   * by `Start over` so a writer who wipes the dossier does not lose what
   * they already wrote; it travels with them into the next interview.
   */
  initialMaterial?: string;
  initialFilename?: string;
  fromConversation?: boolean;
  mode?: InterviewMode;
  draftReview?: DossierCheckResult | null;
  draftReviewLoading?: boolean;
  draftReviewError?: string | null;
  onReadDraft$?: PropFunction<(answers: ProjectInterviewAnswers) => void>;
  onApplyDraftObservation$?: PropFunction<
    (index: number, answers: ProjectInterviewAnswers) => void
  >;
  onDismissDraftObservation$?: PropFunction<(index: number) => void>;
  /** Preferred submit path. Falls back to the legacy global event if omitted. */
  onSubmit$?: PropFunction<
    (
      answers: ProjectInterviewAnswers,
      existingMaterial: string,
      filename?: string,
      attachments?: DossierAttachment[],
      probes?: DossierProbe[],
      constraintTriage?: ConstraintTriage | null,
    ) => void
  >;
}

/**
 * The answer with its marks, for the layer behind the textarea: the generic
 * stand-in underlined, the phrase doing the most work shaded. Spans are
 * offsets into the trimmed answer, so leading space is added back.
 */
function markedAnswer(
  value: string,
  standIn: Span | null | undefined,
  carries: Span | null | undefined,
) {
  const lead = value.length - value.trimStart().length;
  const marks = [
    standIn && { ...standIn, class: "answer-marks__stand-in" },
    carries && { ...carries, class: "answer-marks__carries" },
  ]
    .filter((m): m is Span & { class: string } => !!m)
    .map((m) => ({ ...m, start: m.start + lead, end: m.end + lead }))
    .filter((m) => m.end <= value.length && m.start < m.end)
    .sort((a, b) => a.start - b.start);
  const parts: Array<string | { text: string; class: string }> = [];
  let at = 0;
  for (const mark of marks) {
    if (mark.start < at) continue;
    parts.push(value.slice(at, mark.start));
    parts.push({ text: value.slice(mark.start, mark.end), class: mark.class });
    at = mark.end;
  }
  // The trailing newline keeps the mirror as tall as the textarea when the
  // answer ends on an empty line.
  parts.push(`${value.slice(at)}\n`);
  return parts.map((part, index) =>
    typeof part === "string" ? (
      part
    ) : (
      <mark key={index} class={part.class}>
        {part.text}
      </mark>
    ),
  );
}

export const AntiTabulaRasa = component$(
  ({
    folioId,
    chromeBackHref,
    chromeBackLabel,
    chromeShowStartOver,
    onStartOver$,
    onUseConversation$,
    filingState = "idle",
    draftScope,
    draftBase = "",
    filedBrief,
    initialAnswers,
    initialAttachments,
    initialProbes,
    initialConstraintTriage,
    briefEditions,
    initialMaterial,
    initialFilename,
    fromConversation,
    mode = "first-run",
    draftReview,
    draftReviewLoading,
    draftReviewError,
    onReadDraft$,
    onApplyDraftObservation$,
    onDismissDraftObservation$,
    onSubmit$,
  }: AntiTabulaRasaProps) => {
    const store = useStore<{
      step: number;
      answers: ProjectInterviewAnswers;
      attachments: DossierAttachment[];
      existingMaterial: string;
      importedFilename: string;
      submitting: boolean;
      submitError: string;
      /** Generated follow-ups for the Particulars step. */
      probes: DossierProbe[];
      probesLoading: boolean;
      probesError: AppError | null;
      probesAnswersKey: string;
      /** True once we've tried, so re-entering the step doesn't re-ask. */
      probesRequested: boolean;
      /** Latest draft request; older in-flight drafts drop their results. */
      probesGeneration: number;
      /** The Particular just answered, stamped in the working copy. */
      recentProbeId: string | null;
      recentProbeRevision: number;
    }>({
      step: 0,
      answers: {
        ...EMPTY_INTERVIEW_ANSWERS,
        ...initialAnswers,
      } as ProjectInterviewAnswers,
      attachments: initialAttachments ?? [],
      existingMaterial: initialMaterial ?? "",
      importedFilename: initialFilename ?? "",
      submitting: false,
      submitError: "",
      probes: initialProbes ?? [],
      probesLoading: false,
      probesError: null,
      probesAnswersKey: "",
      probesRequested: false,
      probesGeneration: 0,
      recentProbeId: null,
      recentProbeRevision: 0,
    });
    const clientSig = useConvexClient();
    const auth = useAuth();
    // Spread so a per-field write (`store.answers[field] = …`) still reads as
    // a new brief to the strength meter.
    const liveAnswers = useComputed$(() => ({ ...store.answers }));
    const strength = useBriefStrength(liveAnswers, initialConstraintTriage);
    /**
     * The room on each question. A committed answer goes to the floor, which
     * files it in silence, has an editor press on it, or has one answer what
     * the writer asked. Kept for the session; the brief is what is filed.
     */
    const room = useStore<{
      cast: Persona[];
      threads: Partial<Record<BriefField, BriefRoomLine[]>>;
      /** The text each question was last pressed on. Unchanged, it files. */
      pressed: Partial<Record<BriefField, string>>;
      presses: Partial<Record<BriefField, number>>;
      busy: {
        field: BriefField;
        phase: "reading" | "speaking";
        speakerId?: string;
      } | null;
      lastSpeakerId: string | null;
      /** Bumped to drop a floor read the writer has moved past. */
      generation: number;
    }>({
      cast: [],
      threads: {},
      pressed: {},
      presses: {},
      busy: null,
      lastSpeakerId: null,
      generation: 0,
    });
    /** Each answer as it stood when the writer arrived at its question. */
    const arrival = useSignal<ProjectInterviewAnswers>({
      ...EMPTY_INTERVIEW_ANSWERS,
      ...initialAnswers,
    } as ProjectInterviewAnswers);
    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(
      async () => {
        room.cast = await loadBriefCast();
      },
      { strategy: "document-ready" },
    );
    const hasChanges = useComputed$(() => {
      if (!filedBrief) return false;
      if (
        Object.entries(filedBrief.answers).some(
          ([key, value]) =>
            store.answers[key as BriefField].trim() !== value.trim(),
        )
      )
        return true;
      if (
        store.existingMaterial !== (filedBrief.existingProse?.text ?? "") ||
        store.importedFilename !== (filedBrief.existingProse?.filename ?? "")
      )
        return true;
      if (
        JSON.stringify(store.attachments) !==
        JSON.stringify(filedBrief.attachments)
      )
        return true;
      const answered = store.probes.filter(isAnswered);
      const filed = (filedBrief.probes ?? []).filter(isAnswered);
      if (
        answered.length !== filed.length ||
        answered.some(
          (probe) =>
            !filed.some(
              (previous) =>
                previous.id === probe.id &&
                JSON.stringify(previous.answer) ===
                  JSON.stringify(probe.answer),
            ),
        )
      )
        return true;
      return Object.entries(strength.lines).some(
        ([text, line]) =>
          line.pinned &&
          !filedBrief.constraintTriage?.lines.some(
            (previous) =>
              previous.text === text &&
              previous.kind === line.kind &&
              previous.confidence === line.confidence,
          ),
      );
    });
    const fieldRef = useSignal<HTMLInputElement | HTMLTextAreaElement>();
    const openConversation = $((messages?: InterviewMessage[]) => {
      if (store.submitting) return;
      captureOpenField(store, fieldRef.value);
      return onUseConversation$({
        answers: conversationAnswers(store.answers, mode),
        attachments: store.attachments,
        probes: store.probes,
        material: store.existingMaterial,
        filename: store.importedFilename,
        constraintTriage: constraintTriageFor(store.answers, strength),
        messages,
      });
    });
    const talkLive = useBriefVoice(
      $((messages: InterviewMessage[]) => openConversation(messages)),
    );

    const openedProbe = useSignal<string>();
    const focusParticular = useSignal<string>();
    // Move keyboard focus only after a writer asks for a particular question.
    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(
      ({ track }) => {
        const id = track(focusParticular);
        if (!id) return;
        document.getElementById(`particular-question-${id}`)?.focus();
        focusParticular.value = undefined;
      },
      { strategy: "document-ready" },
    );

    const editingProbes = useSignal<string[]>([]);
    const referenceKind = useSignal<DossierAttachment["kind"]>("document");
    const focusProse = useSignal(false);
    const restoredSelection = useSignal<
      (BriefFormSelection & { step: number }) | undefined
    >();
    const draftReady = useSignal(!draftScope);
    const draftOwner = useSignal<string | null>(null);
    const draftIdentityScope = useSignal("");
    const draftIdentityInitialized = useSignal(false);
    /** The form is open, but the account it belongs to is still unknown. */
    const draftOwnerPending = useSignal(false);
    /** Counts drafts laid on the form, so each one starts on fresh fields. */
    const draftSheet = useSignal(0);
    const draftStorageError = useSignal("");
    // A folio that already has a room keeps what was said under each
    // question, so refining a brief opens on the exchange that produced it.
    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(
      async ({ track }) => {
        const id = track(() => folioId);
        track(() => draftReady.value);
        if (!id || !draftReady.value) return;
        const earlier = (await loadRoomLog(id)).filter((line) => line.field);
        if (earlier.length === 0) return;
        const threads = { ...room.threads };
        for (const line of earlier) {
          const field = line.field!;
          const thread = threads[field] ?? [];
          if (thread.some((existing) => existing.id === line.id)) continue;
          threads[field] = [...thread, line].sort((a, b) => a.at - b.at);
        }
        room.threads = threads;
      },
      { strategy: "document-ready" },
    );
    const persistDraft = $(() => {
      if (!draftScope || !draftReady.value || draftOwnerPending.value) return;
      try {
        saveBriefFormDraft(
          sessionStorage,
          draftScope,
          draftOwner.value,
          draftBase,
          {
            answers: store.answers,
            attachments: store.attachments,
            probes: store.probes,
            existingMaterial: store.existingMaterial,
            importedFilename: store.importedFilename,
            step: store.step,
            room: {
              threads: room.threads,
              pressed: room.pressed,
              presses: room.presses,
            },
          },
        );
        draftStorageError.value = "";
      } catch {
        draftStorageError.value =
          "This browser could not keep a recovery copy. Keep this form open until the dossier is filed.";
      }
    });
    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(
      ({ track, cleanup }) => {
        const loading = track(() => auth.value.loading);
        const owner = track(() => auth.value.user?.id ?? null);
        track(() => draftScope);
        if (!draftScope) return;
        if (
          loading &&
          (draftOwnerPending.value ||
            (!draftIdentityInitialized.value &&
              !hasBriefFormDraft(sessionStorage, draftScope)))
        ) {
          // Recovery copies belong to an account, so a saved one has to wait
          // for the session check. With none saved there is nothing to wait
          // for: open on the filed answers, which the store already holds, and
          // keep no recovery copy until the owner is known.
          if (!draftOwnerPending.value) {
            draftOwnerPending.value = true;
            store.probesRequested = store.probes.length > 0;
            store.probesAnswersKey = probeDraftKey(store.answers);
            draftReady.value = true;
          }
          return;
        }
        const adopting = draftOwnerPending.value;
        if (adopting) {
          draftOwnerPending.value = false;
          draftOwner.value = owner;
          draftIdentityScope.value = draftScope;
          draftIdentityInitialized.value = true;
          // Already filed while the check was running: nothing left to recover.
          if (!draftReady.value) return;
        }
        const sameDraft =
          draftIdentityInitialized.value &&
          draftOwner.value === owner &&
          draftIdentityScope.value === draftScope;
        // A background session check for the same draft should leave the
        // mounted field and its departure handlers in place.
        if (loading && !sameDraft) {
          draftReady.value = false;
          return;
        }
        if (!sameDraft) {
          draftReady.value = false;
          draftSheet.value++;
          draftOwner.value = owner;
          draftIdentityScope.value = draftScope;
          const saved = loadBriefFormDraft(
            sessionStorage,
            draftScope,
            owner,
            draftBase,
          );
          const initial = !draftIdentityInitialized.value;
          // A deliberate return from Conversation has newer content than its
          // departure snapshot. Keep the open section from that snapshot.
          const recovered = initial && fromConversation ? null : saved;
          store.answers = recovered?.answers ?? {
            ...EMPTY_INTERVIEW_ANSWERS,
            ...(initial ? initialAnswers : {}),
          };
          store.attachments =
            recovered?.attachments ?? (initial ? initialAttachments : []) ?? [];
          store.probes =
            recovered?.probes ?? (initial ? initialProbes : []) ?? [];
          store.existingMaterial =
            recovered?.existingMaterial ??
            (initial ? initialMaterial : "") ??
            "";
          store.importedFilename =
            recovered?.importedFilename ??
            (initial ? initialFilename : "") ??
            "";
          store.step = saved?.step ?? 0;
          // The conversation carries no threads, so they come from the copy
          // made on leaving even when its answers are superseded.
          const savedRoom = readBriefRoomDraft(saved?.room);
          room.threads = savedRoom.threads;
          room.pressed = savedRoom.pressed;
          room.presses = savedRoom.presses;
          room.generation++;
          room.busy = null;
          restoredSelection.value = recovered?.selection
            ? { ...recovered.selection, step: recovered.step }
            : undefined;
          editingProbes.value = [];
          openedProbe.value = undefined;
          store.probesRequested = store.probes.length > 0;
          store.probesAnswersKey = probeDraftKey(store.answers);
          store.submitting = false;
          draftIdentityInitialized.value = true;
          arrival.value = { ...store.answers };
        }
        draftReady.value = true;
        // Native departure listeners must write synchronously; QRL invocation
        // can yield while the browser is already replacing this document.
        const saveRecovery = (selection?: BriefFormSelection | null) => {
          if (!draftReady.value) return;
          try {
            saveBriefFormDraft(sessionStorage, draftScope, owner, draftBase, {
              answers: store.answers,
              attachments: store.attachments,
              probes: store.probes,
              existingMaterial: store.existingMaterial,
              importedFilename: store.importedFilename,
              step: store.step,
              selection,
              room: {
                threads: room.threads,
                pressed: room.pressed,
                presses: room.presses,
              },
            });
          } catch {
            draftStorageError.value =
              "This browser could not keep a recovery copy. Keep this form open until the dossier is filed.";
          }
        };
        const flush = () => saveRecovery();
        if (adopting || (!sameDraft && fromConversation)) flush();
        const onPageHide = () => {
          const field = fieldRef.value;
          captureOpenField(store, field);
          if (
            field &&
            document.activeElement === field &&
            field.dataset.dossierStep === String(store.step) &&
            field.selectionStart !== null &&
            field.selectionEnd !== null &&
            field.selectionDirection !== null
          ) {
            saveRecovery({
              start: field.selectionStart,
              end: field.selectionEnd,
              direction: field.selectionDirection,
            });
          } else {
            saveRecovery(null);
          }
        };
        window.addEventListener("pagehide", onPageHide);
        window.addEventListener(FLUSH_BRIEF_DRAFT, flush);
        cleanup(() => {
          flush();
          window.removeEventListener("pagehide", onPageHide);
          window.removeEventListener(FLUSH_BRIEF_DRAFT, flush);
        });
      },
      { strategy: "document-ready" },
    );

    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(
      ({ track }) => {
        const input = track(fieldRef);
        const index = track(() => store.step);
        const selection = track(restoredSelection);
        const pasteRequested = track(focusProse);
        if (!input || input.dataset.dossierStep !== String(index)) return;
        if (pasteRequested && STEPS[index]?.kind === "import") {
          focusProse.value = false;
          input.focus();
          return;
        }
        if (!selection) return;
        restoredSelection.value = undefined;
        if (
          selection.step !== index ||
          !Number.isInteger(selection.start) ||
          !Number.isInteger(selection.end) ||
          selection.start < 0 ||
          selection.end < selection.start ||
          selection.end > input.value.length ||
          !["forward", "backward", "none"].includes(selection.direction) ||
          (document.activeElement !== input &&
            document.activeElement !== document.body)
        ) {
          return;
        }
        input.focus({ preventScroll: true });
        input.setSelectionRange(
          selection.start,
          selection.end,
          selection.direction,
        );
      },
      { strategy: "document-ready" },
    );

    // An answer that fits two readings files its question to Particulars as
    // soon as it is judged, and withdraws it once the answer settles. Driven
    // by the judgements alone, so typing does not churn the list.
    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(({ track }) => {
      const judged = track(() => strength.judged);
      if (!draftReady.value) return;
      const next = syncSplitProbes(store.probes, judged);
      if (JSON.stringify(next) === JSON.stringify(store.probes)) return;
      store.probes = next;
      void persistDraft();
    });

    /**
     * Ask the interviewer for follow-ups based on the answers filled in so far.
     *
     * The interview turn endpoint is reused rather than adding a bespoke one:
     * feeding it the form's answers as a transcript is exactly the situation it
     * already handles, and it means the form and the conversation generate
     * probes by the same rules.
     *
     * The form is local-first, so deterministic questions are installed before
     * any provider request starts. A configured provider may replace the
     * unanswered fallbacks with sharper questions, but failure is visible and
     * retryable rather than leaving the Particulars department empty.
     *
     * Drafting starts a step early (see `draftsParticulars`), so a newer
     * request supersedes an older one still in flight instead of racing it.
     */
    const loadProbes = $(async (force: boolean) => {
      const answersKey = probeDraftKey(store.answers);
      // A restored draft or refined brief can carry fewer than a full set
      // (often just the one Particular it answered); top it up rather than
      // treating the earlier request as the last word.
      if (
        !force &&
        store.probesRequested &&
        store.probesAnswersKey === answersKey &&
        store.probes.length >= FORM_PROBE_COUNT
      ) {
        return;
      }

      const answered = store.probes.filter(isAnswered);
      // Questions filed by a split answer are not drafts to be replaced.
      const pendingSplits = () =>
        store.probes.filter(
          (probe) =>
            probe.id.startsWith(SPLIT_PROBE_PREFIX) && !isAnswered(probe),
        );
      const draftAnswers = { ...store.answers };
      if (mode !== "refine") {
        for (const field of Object.keys(
          draftAnswers,
        ) as (keyof ProjectInterviewAnswers)[]) {
          if (draftAnswers[field] === DEFAULT_INTERVIEW_ANSWERS[field])
            draftAnswers[field] = "";
        }
      }
      const focus = softSpots(
        draftAnswers,
        briefStrengthViews(draftAnswers, strength),
        strength.firstQuestionOdds,
      );
      const localFallback = buildLocalFormProbes(draftAnswers, focus);
      // Keep the control mounted if a late response lands while the writer is typing.
      const pendingEdits = () =>
        store.probes.filter(
          (probe) =>
            editingProbes.value.includes(probe.id) &&
            !isAnswered(probe) &&
            !probe.id.startsWith(SPLIT_PROBE_PREFIX),
        );
      const visibleQuestionLimit = Math.max(FORM_PROBE_COUNT, answered.length);
      const splits = pendingSplits();
      store.probes = mergeFormProbesWithLimit(
        visibleQuestionLimit + splits.length,
        answered,
        splits,
        pendingEdits(),
        localFallback,
      );
      store.probesRequested = true;
      store.probesAnswersKey = answersKey;
      const generation = ++store.probesGeneration;
      const current = () => generation === store.probesGeneration;
      store.probesLoading = false;
      store.probesError = null;

      try {
        const collected: DossierProbe[] = [];
        const settings = await loadAiSettingsFromIdb();
        // The provider SDKs are most of this form's weight. Load them only for
        // writers with their own provider, and only once questions are drafted.
        const ai = settings?.advancedMode
          ? await import("../../utils/ai-client")
          : null;
        const useByok = ai?.hasConfiguredAiProvider(settings) ? settings : null;
        const useHosted = !useByok && auth.value.user && clientSig.value;

        // Local-only writers already have useful questions. Do not call an
        // authenticated hosted action merely because a Convex client exists.
        const availableSlots = FORM_PROBE_COUNT - answered.length;
        if ((!useByok && !useHosted) || availableSlots <= 0 || !current())
          return;
        store.probesLoading = true;

        // Three sequential turns, each seeing the ones before, so the
        // interviewer doesn't ask the same question three ways.
        for (let i = 0; i < availableSlots; i++) {
          if (!current()) return;
          const messages = buildFormProbeMessages(
            draftAnswers,
            [...store.probes.filter(isAnswered), ...collected],
            focus,
          );
          if (ai && useByok) {
            const client = await ai.runClientInterviewTurn(
              { messages, mode: "first-run", currentBrief: null },
              useByok,
            );
            if (!client.ok) {
              if (current()) store.probesError = client.error;
              break;
            }
            const checked = requireFormProbe(client.value);
            if (!checked.ok) {
              if (current()) store.probesError = checked.error;
              break;
            }
            collected.push(checked.value);
          } else if (useHosted) {
            try {
              const result = await useHosted.action(
                api.agents.runInterviewTurn,
                {
                  responseLocale: currentModelLocale(),
                  messages,
                  mode: "first-run",
                  currentBrief: null,
                },
              );
              const checked = requireFormProbe(result);
              if (!checked.ok) {
                if (current()) store.probesError = checked.error;
                break;
              }
              collected.push(checked.value);
            } catch (error) {
              if (!current()) return;
              store.probesError = normalizeApplicationError(error, {
                source: "convex",
                metadata: {
                  feature: "interview",
                  operation: "form-probes",
                },
              });
              break;
            }
          }
        }

        if (!current()) return;
        if (collected.length > 0) {
          const waiting = pendingSplits();
          store.probes = [
            ...waiting,
            ...mergeProviderFormProbes(
              store.probes.filter((probe) => !waiting.includes(probe)),
              collected,
              localFallback.filter(
                (probe) => !waiting.some((w) => w.id === probe.id),
              ),
              editingProbes.value,
            ),
          ];
        }
      } catch (err) {
        if (!current()) return;
        reportApplicationDiagnostic("twyne:form:load-probes", err, {
          feature: "interview",
          operation: "form-probes",
        });
        store.probesError = normalizeApplicationError(err, {
          metadata: {
            feature: "interview",
            operation: "form-probes",
          },
        });
      } finally {
        if (current()) {
          store.probesLoading = false;
          void persistDraft();
        }
      }
    });

    const step = STEPS[store.step];
    const strengths = briefStrengthViews(store.answers, strength);
    const whole = briefWhole(store.answers, strength, strengths);
    const activeProbeId =
      openedProbe.value === "" ||
      store.probes.some((probe) => probe.id === openedProbe.value)
        ? openedProbe.value
        : store.probes.find((probe) => !isAnswered(probe))?.id;
    if (!step) return null;
    const progress = Math.round(((store.step + 1) / STEPS.length) * 100);

    const fileBrief = $(async () => {
      if (store.submitting) return;
      captureOpenField(store, fieldRef.value);
      store.submitError = "";
      store.submitting = true;

      if (onSubmit$) {
        try {
          await onSubmit$(
            store.answers,
            store.existingMaterial,
            store.importedFilename,
            store.attachments,
            store.probes.filter(isAnswered),
            constraintTriageFor(store.answers, strength),
          );
          // Filing is what gives a new brief its folio, so this is the first
          // moment its room has somewhere to be kept.
          const said = logFromThreads(room.threads);
          if (said.length > 0) {
            const target = folioId ?? (await loadActiveFolioIdFromIdb());
            if (target) void appendRoomLog(target, said);
          }
          if (draftScope) {
            draftReady.value = false;
            clearBriefFormDraft(sessionStorage, draftScope, draftOwner.value);
          }
        } catch (err) {
          store.submitError =
            (err as Error).message || "The dossier could not be saved.";
          store.submitting = false;
        }
        return;
      }

      window.dispatchEvent(
        new CustomEvent("twyne:submit-interview", {
          detail: {
            answers: store.answers,
            existingMaterial: store.existingMaterial,
            filename: store.importedFilename,
            attachments: store.attachments,
            probes: store.probes.filter(isAnswered),
            constraintTriage: constraintTriageFor(store.answers, strength),
          },
        }),
      );
    });

    const handleFile = $(async (event: Event) => {
      const input = event.target as HTMLInputElement | null;
      const file = input?.files?.[0];
      if (!file) return;
      const raw = await file.text();
      store.existingMaterial = raw;
      replaceOpenTextarea(fieldRef.value, "import", raw);
      store.importedFilename = file.name;
      void persistDraft();
      if (input) input.value = "";
    });

    const clearMaterial = $(() => {
      store.existingMaterial = "";
      replaceOpenTextarea(fieldRef.value, "import", "");
      store.importedFilename = "";
      void persistDraft();
    });

    /**
     * Jump straight to a department. The folio's bottom rail and every card in
     * the live dossier are jump targets, which is what makes a ten-step form
     * bearable on one screen: a writer who spots a weak line in the preview
     * fixes it where they saw it instead of walking the form back to it.
     */
    const goToStep = $((index: number) => {
      if (index < 0 || index >= STEPS.length || index === store.step) return;
      captureOpenField(store, fieldRef.value);
      store.step = index;
      arrival.value = { ...store.answers };
      strength.leave++;
      void persistDraft();
      if (draftsParticulars(index)) {
        void loadProbes(false);
      }
    });

    const goNext = $(async () => {
      if (store.step < STEPS.length - 1) await goToStep(store.step + 1);
      else if (mode !== "refine" || hasChanges.value) await fileBrief();
    });
    const jumpToField = $((field: keyof ProjectInterviewAnswers) =>
      goToStep(STEPS.findIndex((entry) => entry.field === field)),
    );

    /** File the answer at hand whatever the room made of it. */
    const fileAsIs = $(async () => {
      room.generation++;
      room.busy = null;
      await goNext();
    });

    /** Put a line under its question: on screen, in the recovery copy, in the folio's room. */
    const sayInRoom = $((field: BriefField, line: BriefRoomLine) => {
      room.threads = {
        ...room.threads,
        [field]: [...(room.threads[field] ?? []), line],
      };
      void persistDraft();
      if (folioId) void appendRoomLog(folioId, [{ ...line, field }]);
    });

    /** What the line held before the last words spoken onto it. */
    const spokenOver = useSignal<{ field: BriefField; text: string } | null>(
      null,
    );
    /** Set the line at hand, wherever its text is kept. */
    const setLine = $((field: BriefField, text: string) => {
      store.answers = { ...store.answers, [field]: text };
      replaceOpenTextarea(fieldRef.value, field, text);
      void persistDraft();
    });

    /**
     * Commit the line at hand. The floor decides what follows: a strong
     * answer is filed and the next question comes up, a thin one draws an
     * editor, and a question put to the room is answered in place. Anything
     * that cannot be decided or said files the answer, as the form always did.
     *
     * Words that were spoken rather than typed arrive as `heard`. They are
     * read on their own, so a question for the room never lands in the
     * answer, and otherwise join what the line already holds.
     *
     * Resolves with what happened, so a writer working by voice can be told.
     */
    const commitLine = $(async (heard?: unknown): Promise<CommitOutcome> => {
      const at = store.step;
      const entry = STEPS[at];
      const field = entry?.field;
      captureOpenField(store, fieldRef.value);
      const aloud = typeof heard === "string" ? heard.trim() : "";
      const held = field ? store.answers[field].trim() : "";
      const text = joinSpoken(held, aloud);
      /** What the line holds now: `held` until the spoken words are set on it. */
      let onLine = held;
      const putOnLine = async () => {
        if (!field || onLine === text) return;
        spokenOver.value = { field, text: held };
        onLine = text;
        await setLine(field, text);
      };
      const filed = async (): Promise<CommitOutcome> => {
        await putOnLine();
        await goNext();
        return { kind: "filed" };
      };
      // A second commit while the room is still reading means "just file it".
      if (room.busy) {
        await fileAsIs();
        return { kind: "filed" };
      }
      if (!field || !text || store.submitting) return filed();
      if (room.pressed[field] === text || room.cast.length === 0)
        return filed();
      const signedIn = !!auth.value.user;
      if (!(await briefRoomCanSpeak(clientSig.value, signedIn))) return filed();

      const generation = ++room.generation;
      const current = () => generation === room.generation;
      room.busy = { field, phase: "reading" };
      // Out loud there is no "@": an editor is called by name instead.
      const named = aloud ? spokenAddress(aloud, room.cast) : null;
      /** What the floor reads as the writer's line. */
      const asked = named?.rest || aloud || text;
      const decision = await readFloor(clientSig.value, {
        field,
        question: entry.question,
        text: asked,
        answers: { ...store.answers, [field]: text },
        cast: room.cast.map(({ id, name, role, focus }) => ({
          id,
          name,
          role,
          focus,
        })),
        lastSpeakerId: room.lastSpeakerId,
        presses: room.presses[field] ?? 0,
        addressedId: named?.editor.id,
      });
      if (!current()) return { kind: "idle" };
      const stillHere = () =>
        store.step === at && store.answers[field].trim() === onLine;
      if (decision.kind === "file") {
        room.busy = null;
        // The writer may have moved on or kept typing while it was read.
        return stillHere() ? filed() : { kind: "idle" };
      }

      const speaker = room.cast.find((e) => e.id === decision.speaker.id);
      if (!speaker) {
        room.busy = null;
        return stillHere() ? filed() : { kind: "idle" };
      }
      const nameOf = (id: string) =>
        room.cast.find((e) => e.id === id)?.name ?? "Writer";
      const earlier = (room.threads[field] ?? []).map((line) => ({
        speaker: nameOf(line.speakerId),
        text: line.text,
      }));
      const lineId = () =>
        `${field}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      // An editor presses on the whole answer and answers only what was asked.
      const said =
        decision.kind === "press" ? text : withoutMentions(asked) || asked;
      const reference = referenceNoteForInterview(store.attachments);
      if (decision.kind === "answer") {
        // What was put to the room is said, not filed: it joins the thread.
        await sayInRoom(field, {
          id: lineId(),
          speakerId: "writer",
          text: aloud || text,
          at: Date.now(),
        });
        // Typed over the entry, it gives the entry back what it held before.
        // Spoken, it never touched the line.
        if (!aloud && stillHere()) {
          onLine = arrival.value[field] ?? "";
          await setLine(field, onLine);
        }
      } else if (stillHere()) {
        // The editor is pressing on words the writer should be able to see.
        await putOnLine();
      }
      room.busy = { field, phase: "speaking", speakerId: speaker.id };
      const spoken = await speakInBriefRoom(clientSig.value, signedIn, {
        speaker,
        intent: decision.kind,
        field,
        question: entry.question,
        answer: said,
        gap: decision.gap,
        answers: { ...store.answers },
        thread: earlier,
        reference,
        // Only an answer may be handed on; a press ends on its own question.
        colleagues:
          decision.kind === "answer"
            ? room.cast.filter((e) => e.id !== speaker.id)
            : undefined,
      });
      if (!current()) return { kind: "idle" };
      if (!spoken.ok || !spoken.value.trim()) {
        room.busy = null;
        // An editor who cannot speak must not hold the answer up.
        if (decision.kind === "press" && stillHere()) return filed();
        return { kind: "idle" };
      }
      const first: BriefRoomLine = {
        id: lineId(),
        speakerId: speaker.id,
        text: spoken.value.trim(),
        why: decision.reason,
        at: Date.now(),
      };
      await sayInRoom(field, first);
      room.lastSpeakerId = speaker.id;
      const lines = [first];
      if (decision.kind === "press") {
        room.pressed = { ...room.pressed, [field]: text };
        room.presses = {
          ...room.presses,
          [field]: (room.presses[field] ?? 0) + 1,
        };
        // A pressed answer is what the entry holds, should a question for
        // the room be typed over it next.
        arrival.value = { ...arrival.value, [field]: text };
        void persistDraft();
      }

      // One hand-off a turn: the colleague named at the close adds their part.
      const next =
        decision.kind === "answer"
          ? yieldsTo(first.text, room.cast, speaker.id)
          : null;
      if (next) {
        room.busy = { field, phase: "speaking", speakerId: next.id };
        const followed = await speakInBriefRoom(clientSig.value, signedIn, {
          speaker: next,
          intent: "follow",
          field,
          question: entry.question,
          answer: said,
          answers: { ...store.answers },
          thread: [...earlier, { speaker: speaker.name, text: first.text }],
          reference,
        });
        if (!current()) return { kind: "said", lines };
        if (followed.ok && followed.value.trim()) {
          const second: BriefRoomLine = {
            id: lineId(),
            speakerId: next.id,
            text: followed.value.trim(),
            why: `${speaker.name} handed this on.`,
            at: Date.now(),
          };
          await sayInRoom(field, second);
          room.lastSpeakerId = next.id;
          lines.push(second);
        }
      }
      room.busy = null;
      return { kind: "said", lines };
    });
    // Handlers pass their event along; only `commitSpoken` carries words.
    const commitAnswer = $(() => commitLine());
    const commitSpoken = $((heard: string) => commitLine(heard));

    /** Dictated words join the line and wait there to be read. */
    const addToLine = $(async (heard: string) => {
      const field = STEPS[store.step]?.field;
      if (!field) return;
      captureOpenField(store, fieldRef.value);
      const held = store.answers[field].trim();
      spokenOver.value = { field, text: held };
      await setLine(field, joinSpoken(held, heard));
      fieldRef.value?.focus();
    });

    const voiceCommand = $(async (command: VoiceCommand) => {
      if (command.kind === "next") await fileAsIs();
      else if (command.kind === "back") await goToStep(store.step - 1);
      else if (command.kind === "goto") await goToStep(command.index);
      else if (command.kind === "scratch") {
        const field = STEPS[store.step]?.field;
        if (!field) return;
        // Take back the last words spoken; with none on record, the line.
        const before =
          spokenOver.value?.field === field ? spokenOver.value.text : "";
        spokenOver.value = null;
        await setLine(field, before);
      }
    });

    const voicePlace = $((): VoicePlace => {
      const entry = STEPS[store.step];
      return {
        step: store.step,
        question: entry?.question ?? "",
        scope: entry?.field ? `brief-room-${entry.field}` : null,
        hint: [
          store.answers.workingTitle,
          ...room.cast.map((editor) => editor.name),
        ]
          .filter(Boolean)
          .join(", "),
      };
    });

    /** A department is "filed" once it holds something worth carrying. */
    const isStepFiled = (index: number): boolean => {
      const entry = STEPS[index];
      if (!entry) return false;
      if (entry.field) return store.answers[entry.field].trim().length > 0;
      if (entry.kind === "probes") return store.probes.some(isAnswered);
      if (entry.kind === "import")
        return store.existingMaterial.trim().length > 0;
      if (entry.kind === "attachments") return store.attachments.length > 0;
      return false;
    };

    const openParticular = $(async (id?: string) => {
      await goToStep(PARTICULARS_STEP);
      const target =
        id ??
        store.probes.find((p) => !isAnswered(p))?.id ??
        store.probes[0]?.id;
      openedProbe.value = target;
      focusParticular.value = target;
    });
    const retryProbes = $(async () => {
      await loadProbes(true);
    });

    const answerFormProbe = $((answered: DossierProbe) => {
      openedProbe.value = answered.id;
      editingProbes.value = editingProbes.value.filter(
        (id) => id !== answered.id,
      );
      store.probes = upsertProbe(store.probes, answered);
      store.recentProbeId = answered.id;
      store.recentProbeRevision++;
      void persistDraft();
    });

    /** Answer a split from under the field instead of walking to Particulars. */
    const pickSplit = $((field: BriefField, option: string) => {
      const split = strength.judged[field]?.split;
      const probe =
        store.probes.find(
          (entry) => entry.id === `${SPLIT_PROBE_PREFIX}${field}`,
        ) ?? (split ? splitProbe(split) : null);
      if (probe) void answerFormProbe({ ...probe, answer: option });
    });

    const toggleConstraintLine = $((text: string) => {
      overrideConstraintLine(strength, text);
    });

    const readDraft = $(async () => {
      await onReadDraft$?.(store.answers);
    });

    const applyDraftObservation = $(async (index: number) => {
      const observation = draftReview?.observations[index];
      if (!observation?.suggested) return;
      const previous = store.answers;
      const next: ProjectInterviewAnswers = {
        ...previous,
        [observation.field]: observation.suggested,
      };
      store.answers = next;
      replaceOpenTextarea(
        fieldRef.value,
        observation.field,
        observation.suggested,
      );
      void persistDraft();
      store.submitError = "";
      try {
        await onApplyDraftObservation$?.(index, next);
      } catch (error) {
        store.answers = previous;
        replaceOpenTextarea(
          fieldRef.value,
          observation.field,
          previous[observation.field],
        );
        store.submitError =
          (error as Error).message ||
          "The dossier change could not be saved. Your form is still open.";
      }
    });

    const dismissDraftObservation = $(async (index: number) => {
      await onDismissDraftObservation$?.(index);
    });

    if (!draftReady.value && !store.submitting)
      return DossierFolioSkeleton({
        surface: "form",
        folioId,
        backHref: chromeBackHref,
        backLabel: chromeBackLabel,
      });

    // Call the hook-free layout helper directly. In Qwik beta.42, rendering
    // it as an inline JSX component replaces its root on parent updates.
    // Strength results must reconcile this tree without unmounting the field.
    return DossierFolio({
      surface: "form",
      stampKind: mode === "refine" ? "revised" : "filed",
      filingState:
        filingState === "filed"
          ? "filed"
          : store.submitting
            ? "filing"
            : filingState,
      chrome: (
        <DossierTopBar
          folioId={folioId}
          backHref={chromeBackHref}
          backLabel={chromeBackLabel}
          mode="form"
          showStartOver={chromeShowStartOver ?? false}
          onSwitch$={$(() => openConversation())}
          onStartOver$={onStartOver$ ?? $(() => {})}
          liveDisabled={store.submitting}
          onTalkLive$={$(() => {
            captureOpenField(store, fieldRef.value);
            return talkLive({
              mode,
              question: STEPS[store.step]?.question ?? "What are you writing?",
              answers: conversationAnswers(store.answers, mode),
              material: store.existingMaterial,
            });
          })}
        />
      ),
      overlays: (
        <>
          {store.submitting && (
            <div
              class="fixed top-4 right-4 flex items-center gap-2 rounded-full px-2.5 py-1"
              style="z-index: 60; background: var(--color-paper-2); border: 1px solid var(--color-paper-3);"
            >
              <span
                class="block h-2 w-2 rounded-full"
                style="background: var(--color-vermilion); animation: pulse 1.5s ease-in-out infinite;"
              />
              <span
                class="text-[10px] tracking-wider text-[var(--color-ink-muted)]"
                style="font-family: var(--font-typewriter); text-transform: uppercase;"
              >
                Sending
              </span>
            </div>
          )}

          {draftStorageError.value && (
            <p role="alert" class="error-slip">
              {draftStorageError.value}
            </p>
          )}
          {store.submitError && (
            <div
              class="fixed top-4 left-1/2 -translate-x-1/2 px-4 py-2 rounded"
              style="z-index: 60; background: var(--color-vermilion); color: var(--color-paper-soft); font-family: var(--font-mono); font-size: 0.875rem;"
            >
              ⚠ {store.submitError}
            </div>
          )}
        </>
      ),
      dossier: (
        <div class="flex min-h-full flex-col">
          <DossierPreview
            answers={store.answers}
            probes={store.probes}
            attachments={store.attachments}
            editions={briefEditions}
            strengths={strengths}
            strengthReading={strength.reading}
            briefSufficiency={strength.sufficiency}
            standing={whole.standing}
            firstQuestion={whole.firstQuestion}
            tension={whole.tension}
            recentProbeId={store.recentProbeId}
            recentProbeRevision={store.recentProbeRevision}
            activeField={STEPS[store.step]?.field}
            existingProse={store.existingMaterial}
            mode={mode}
            onReference$={async (kind) => {
              referenceKind.value = kind;
              await goToStep(
                STEPS.findIndex((entry) => entry.kind === "attachments"),
              );
            }}
            onPaste$={async () => {
              focusProse.value = true;
              await goToStep(
                STEPS.findIndex((entry) => entry.kind === "import"),
              );
            }}
            onUpload$={async (event) => {
              await handleFile(event);
              await goToStep(
                STEPS.findIndex((entry) => entry.kind === "import"),
              );
            }}
            onParticulars$={openParticular}
            draftReview={draftReview}
            draftReviewLoading={draftReviewLoading}
            draftReviewError={draftReviewError}
            onJumpToField$={jumpToField}
            onReadDraft$={onReadDraft$ ? readDraft : undefined}
            onApplyObservation$={
              onApplyDraftObservation$ ? applyDraftObservation : undefined
            }
            onDismissObservation$={
              onDismissDraftObservation$ ? dismissDraftObservation : undefined
            }
          />
        </div>
      ),
      leaf: (
        <Fragment key="brief-interview">
          {/* ── RIGHT LEAF: the interview itself ───────────────────────── */}
          <div class="shrink-0 px-5 pt-3">
            <div class="flex items-center justify-between gap-3">
              <p class="dept-label truncate">{step.department}</p>
              <span class="ml-auto flex shrink-0 items-center gap-0.5">
                <LineVoice
                  cast={room.cast}
                  entries={VOICE_ENTRIES}
                  step={store.step}
                  speakable={!!step.field}
                  disabled={store.submitting}
                  where$={voicePlace}
                  onDictated$={addToLine}
                  onSpoken$={commitSpoken}
                  onCommand$={voiceCommand}
                />
                <InsertMaterial
                  placement="below"
                  attachments={store.attachments}
                  folioId={folioId}
                  disabled={store.submitting}
                  acceptDrops
                  onInsert$={$((attachment: DossierAttachment) => {
                    store.attachments = [...store.attachments, attachment];
                    void persistDraft();
                  })}
                />
              </span>
              {mode === "refine" ? (
                <button
                  type="button"
                  class="brief-save"
                  disabled={!hasChanges.value || store.submitting}
                  onClick$={fileBrief}
                >
                  {store.submitting
                    ? "Saving…"
                    : hasChanges.value
                      ? "Save changes"
                      : "Saved"}
                </button>
              ) : (
                <p class="dept-label shrink-0">
                  Folio {store.step + 1} of {STEPS.length}
                </p>
              )}
            </div>
            <div
              class="mt-1.5 h-[3px] w-full overflow-hidden bg-[var(--color-paper-2)]"
              role="progressbar"
              aria-label="Interview progress"
              aria-valuemin={1}
              aria-valuemax={STEPS.length}
              aria-valuenow={store.step + 1}
            >
              <div
                class="h-full transition-[width] duration-300"
                style={{
                  width: `${progress}%`,
                  background:
                    "linear-gradient(90deg, var(--color-vermilion) 0%, var(--color-mustard) 100%)",
                }}
              />
            </div>
          </div>

          {/*
                  The question sits on the vertical centre of its leaf. A short
                  answer used to leave half a column of dead paper below it;
                  centring turns that into margin on both sides, and a long
                  step (Particulars, prior material) simply grows and scrolls
                  inside this frame instead of pushing the page.
                */}
          <div class="folio-column flex-1">
            <div
              key={`${draftSheet.value}:${store.step}`}
              class="folio-shift flex min-h-full flex-col justify-between px-5 py-4"
            >
              {/*
                  The sheet above, curling out of the platen: the answer you
                  just gave, greyed back and clickable. It is what turns the
                  empty half of this column into the rest of the document
                  rather than a hole.
                */}
              <GhostSheet
                position="above"
                step={STEPS[store.step - 1]}
                value={
                  STEPS[store.step - 1]?.field
                    ? store.answers[STEPS[store.step - 1]!.field!]
                    : ""
                }
                onJump$={$(() => goToStep(store.step - 1))}
              />

              {/* The sheet actually in the platen, floated between them. */}
              <div class="my-auto">
                <div class="flex items-baseline gap-3">
                  <span
                    class="leading-none ink-bleed"
                    style="font-family: var(--font-display); font-weight: 700; font-size: 2.5rem; color: var(--color-vermilion); font-style: italic;"
                  >
                    {step.numeral}.
                  </span>
                  <p
                    id="atr-question"
                    class="text-[1.4rem] leading-tight text-[var(--color-ink)]"
                    style="font-family: var(--font-display); font-weight: 600;"
                  >
                    {step.question}
                  </p>
                </div>
                <p
                  id="atr-hint"
                  class="mt-1.5 ml-[3rem] text-[0.85rem] leading-6 text-[var(--color-ink-light)]"
                  style="font-family: var(--font-serif); font-style: italic;"
                >
                  {step.kind === "import" && mode === "refine"
                    ? "These notes stay with this brief. The Desk keeps your manuscript."
                    : step.hint}
                </p>

                <div class="mt-4">
                  {step.kind === "input" && step.field === "format" && (
                    <WritingFormatInput
                      key="format"
                      inputRef={fieldRef}
                      step={store.step}
                      value={store.answers.format}
                      labelledBy="atr-question"
                      describedBy="atr-hint"
                      onValueChange$={$((value: string) => {
                        store.answers = {
                          ...store.answers,
                          format: value,
                        };
                        void persistDraft();
                      })}
                      onCommit$={commitAnswer}
                    />
                  )}
                  {step.kind === "input" &&
                    step.field &&
                    step.field !== "format" && (
                      <input
                        ref={fieldRef}
                        data-dossier-step={store.step}
                        key={step.field}
                        value={store.answers[step.field!]}
                        aria-labelledby="atr-question"
                        aria-describedby="atr-hint"
                        autoFocus
                        onInput$={(e) => {
                          store.answers[step.field!] = (
                            e.target as HTMLInputElement
                          ).value;
                          void persistDraft();
                        }}
                        onBlur$={() => {
                          strength.leave++;
                        }}
                        onKeyDown$={(e) => {
                          if (e.key === "Enter") commitAnswer();
                        }}
                        placeholder={step.placeholder}
                        class="carriage-input w-full border-b-2 border-[var(--color-ink)] bg-transparent px-1 py-2 text-lg text-[var(--color-ink)] placeholder:text-[var(--color-ink-muted)] placeholder:italic focus:outline-none"
                        style="font-family: var(--font-display); font-weight: 500;"
                      />
                    )}
                  {step.kind === "textarea" && step.field && (
                    <div key={step.field} class="answer-marks">
                      {/* The marks sit behind the text the writer is
                          typing; constraints are marked line by line below
                          instead. */}
                      <div
                        class="answer-marks__mirror px-4 py-3 text-base leading-7"
                        style="font-family: var(--font-serif);"
                        aria-hidden="true"
                      >
                        {step.field === "constraints"
                          ? `${store.answers[step.field]}\n`
                          : markedAnswer(
                              store.answers[step.field],
                              strengths[step.field]?.standIn,
                              strengths[step.field]?.carries,
                            )}
                      </div>
                      <textarea
                        ref={fieldRef}
                        data-dossier-step={store.step}
                        key={step.field}
                        aria-labelledby="atr-question"
                        aria-describedby="atr-hint"
                        autoFocus
                        onInput$={(e) => {
                          store.answers[step.field!] = (
                            e.target as HTMLTextAreaElement
                          ).value;
                          void persistDraft();
                        }}
                        onBlur$={() => {
                          strength.leave++;
                        }}
                        onScroll$={(_, el) => {
                          const mirror = el.previousElementSibling;
                          if (mirror) mirror.scrollTop = el.scrollTop;
                        }}
                        onKeyDown$={(e) => {
                          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                            commitAnswer();
                          }
                        }}
                        placeholder={step.placeholder}
                        rows={step.rows || 4}
                        class="w-full border border-[var(--color-paper-3)] px-4 py-3 text-base leading-7 text-[var(--color-ink)] placeholder:text-[var(--color-ink-muted)] placeholder:italic focus:border-[var(--color-vermilion)] focus:outline-none"
                        style="font-family: var(--font-serif); border-radius: 2px;"
                      >
                        {store.answers[step.field!]}
                      </textarea>
                    </div>
                  )}
                  {step.field && strengths[step.field] && (
                    <AnswerStrength
                      strength={strengths[step.field]!}
                      reading={strength.reading[step.field]}
                      quickOnly={strength.unavailable}
                      pickedSplit={
                        store.probes.find(
                          (probe) =>
                            probe.id === `${SPLIT_PROBE_PREFIX}${step.field}`,
                        )?.answer as string | undefined
                      }
                      onPickSplit$={pickSplit}
                      onToggleLine$={toggleConstraintLine}
                    />
                  )}
                  {step.field && (
                    <RoomThread
                      scope={`brief-room-${step.field}`}
                      lines={room.threads[step.field] ?? []}
                      cast={room.cast}
                      busy={room.busy?.field === step.field ? room.busy : null}
                      canFile={
                        !!room.pressed[step.field] &&
                        room.pressed[step.field] ===
                          store.answers[step.field].trim()
                      }
                      onFile$={fileAsIs}
                    />
                  )}
                  {step.kind === "import" && (
                    <div>
                      <textarea
                        ref={fieldRef}
                        data-dossier-step={store.step}
                        aria-labelledby="atr-question"
                        aria-describedby="atr-hint"
                        onInput$={(e) => {
                          store.existingMaterial = (
                            e.target as HTMLTextAreaElement
                          ).value;
                          if (store.importedFilename) {
                            store.importedFilename = "";
                          }
                          void persistDraft();
                        }}
                        placeholder={step.placeholder}
                        rows={8}
                        class="w-full border border-[var(--color-paper-3)] bg-[var(--color-paper-soft)] px-4 py-3 text-base leading-7 text-[var(--color-ink)] placeholder:text-[var(--color-ink-muted)] placeholder:italic focus:border-[var(--color-vermilion)] focus:outline-none"
                        style="font-family: var(--font-serif); border-radius: 2px;"
                      >
                        {store.existingMaterial}
                      </textarea>

                      <div class="mt-3 flex flex-wrap items-center gap-3">
                        <label
                          class="btn-paper cursor-pointer"
                          title="Upload a .txt, .md, or .html file"
                        >
                          ⇪ Upload a file
                          <input
                            type="file"
                            accept=".txt,.md,.markdown,.html,.htm,text/plain,text/markdown,text/html"
                            onChange$={handleFile}
                            class="hidden"
                          />
                        </label>

                        {store.existingMaterial && (
                          <>
                            <span
                              class="text-xs text-[var(--color-ink-muted)]"
                              style="font-family: var(--font-typewriter); letter-spacing: 0.12em;"
                            >
                              {store.importedFilename
                                ? `Filed · ${store.importedFilename}`
                                : "Pasted"}
                              {" · "}
                              {
                                store.existingMaterial.trim().split(/\s+/)
                                  .length
                              }{" "}
                              words
                            </span>
                            <button
                              onClick$={clearMaterial}
                              class="text-xs text-[var(--color-ink-muted)] hover:text-[var(--color-vermilion)] underline"
                              style="font-family: var(--font-typewriter); letter-spacing: 0.12em;"
                            >
                              Clear
                            </button>
                          </>
                        )}

                        {!store.existingMaterial && (
                          <span
                            class="text-xs text-[var(--color-ink-muted)] italic"
                            style="font-family: var(--font-serif);"
                          >
                            .txt, .md, .html accepted, optional
                          </span>
                        )}
                      </div>
                    </div>
                  )}
                  {step.kind === "probes" && (
                    <div class="space-y-3">
                      {store.probesLoading && (
                        <div
                          class="flex items-center gap-2 border border-[var(--color-paper-3)] bg-[var(--color-paper-soft)] px-3 py-2 text-sm text-[var(--color-ink-muted)]"
                          style="font-family: var(--font-typewriter);"
                          role="status"
                        >
                          <span
                            class="h-2 w-2 rounded-full bg-[var(--color-mustard)] interview-stream-pulse"
                            aria-hidden="true"
                          />
                          Preparing follow-ups…
                        </div>
                      )}
                      {store.probesError && (
                        <ApplicationNotice
                          error={store.probesError}
                          variant="warning"
                          compact
                          busy={store.probesLoading}
                          onRetry$={retryProbes}
                          recoveryLabel="Use local questions"
                          onRecovery$={$(() => {
                            store.probesError = null;
                          })}
                          showReference={false}
                        />
                      )}
                      <div class="particulars-list">
                        {store.probes.map((probe) => {
                          const filed = isAnswered(probe);
                          const open = activeProbeId === probe.id;
                          return (
                            <section
                              key={probe.id}
                              class="particular-entry"
                              data-open={open}
                            >
                              <button
                                type="button"
                                class="particular-toggle"
                                id={`particular-question-${probe.id}`}
                                aria-controls={`particular-answer-${probe.id}`}
                                aria-expanded={open}
                                onClick$={() => {
                                  openedProbe.value = open ? "" : probe.id;
                                }}
                              >
                                <span class="particular-meta">
                                  {probe.relatesTo
                                    ? FIELD_DEPARTMENTS[probe.relatesTo].name
                                    : "Particular"}
                                  {filed && " · ✓ Answered"}
                                </span>
                                <strong>{probe.prompt}</strong>
                                {!open && filed && (
                                  <span class="particular-filed">
                                    {probeAnswerText(probe)}
                                  </span>
                                )}
                              </button>
                              <div
                                hidden={!open}
                                id={`particular-answer-${probe.id}`}
                                class="particular-editor"
                                onFocusin$={() => {
                                  if (!editingProbes.value.includes(probe.id))
                                    editingProbes.value = [
                                      ...editingProbes.value,
                                      probe.id,
                                    ];
                                }}
                              >
                                {probe.relatesTo &&
                                  store.answers[probe.relatesTo]?.trim() &&
                                  store.answers[probe.relatesTo] !==
                                    DEFAULT_INTERVIEW_ANSWERS[
                                      probe.relatesTo
                                    ] && (
                                    <details class="particular-context">
                                      <summary>From your brief</summary>
                                      <p>{store.answers[probe.relatesTo]}</p>
                                    </details>
                                  )}
                                <ProbeInput
                                  probe={probe}
                                  onAnswer$={answerFormProbe}
                                  allowCustomChoice={
                                    !probe.id.startsWith(SPLIT_PROBE_PREFIX)
                                  }
                                />
                                {filed &&
                                  store.probes.some((p) => !isAnswered(p)) && (
                                    <button
                                      type="button"
                                      class="particular-answer-link"
                                      onClick$={() => openParticular()}
                                    >
                                      Next question →
                                    </button>
                                  )}
                              </div>
                            </section>
                          );
                        })}
                      </div>
                      {store.probes.length === 0 && (
                        <button
                          type="button"
                          onClick$={retryProbes}
                          class="btn-paper"
                        >
                          Prepare questions
                        </button>
                      )}
                    </div>
                  )}
                  {step.kind === "attachments" && (
                    <DossierAttachmentsEditor
                      kind={referenceKind}
                      attachments={store.attachments}
                      onChange$={(next) => {
                        store.attachments = next;
                        void persistDraft();
                      }}
                    />
                  )}
                </div>
              </div>

              <GhostSheet
                position="below"
                step={STEPS[store.step + 1]}
                value=""
                onJump$={$(() => goToStep(store.step + 1))}
              />
            </div>
          </div>

          {/*
                  The old footer spent its middle on ten anonymous dots. The
                  same width now carries the department index: it shows which
                  sections are filed and jumps to any of them.
                */}
          <div class="shrink-0 border-t border-[var(--color-paper-3)] bg-[var(--color-paper-2)]/50 px-5 py-2.5">
            <div class="flex items-center justify-between gap-3">
              <button
                onClick$={() => goToStep(store.step - 1)}
                disabled={store.step === 0}
                class="btn-paper shrink-0 disabled:opacity-30 disabled:cursor-not-allowed"
              >
                ← Back
              </button>

              <nav
                class="flex min-w-0 items-center justify-start gap-0.5 overflow-x-auto lg:justify-center"
                aria-label="Folio sections"
              >
                {STEPS.map((entry, i) => (
                  <button
                    key={entry.numeral}
                    type="button"
                    class="folio-rail-step shrink-0"
                    data-filled={isStepFiled(i) ? "true" : "false"}
                    aria-current={i === store.step ? "step" : undefined}
                    title={`${entry.numeral} · ${entry.department}`}
                    onClick$={() => goToStep(i)}
                  >
                    {entry.numeral}
                  </button>
                ))}
              </nav>

              {(mode !== "refine" || store.step !== STEPS.length - 1) && (
                <button
                  onClick$={commitAnswer}
                  class={
                    mode === "refine"
                      ? "btn-paper shrink-0"
                      : "btn-press shrink-0"
                  }
                  disabled={store.submitting}
                >
                  {store.submitting
                    ? "Sending…"
                    : store.step === STEPS.length - 1
                      ? "Send to press"
                      : "Next"}
                </button>
              )}
            </div>
          </div>
        </Fragment>
      ),
    });
  },
);

/**
 * The sheet before or after the one in the platen.
 *
 * The interview column used to end at the input, leaving most of its height
 * blank on any step whose answer is one line. Rather than pad that out or
 * shrink the folio, the neighbouring departments show at the edges: the
 * previous question with the answer you gave it, and the next question waiting
 * its turn. Both are jump targets, so the space carries navigation as well as
 * context, and the stack reads as paper moving through a machine, which is
 * the conceit of the whole surface.
 */
function GhostSheet({
  position,
  step,
  value,
  onJump$,
}: {
  position: "above" | "below";
  step: InterviewStep | undefined;
  value: string;
  onJump$: PropFunction<() => void>;
}) {
  // No neighbour on the first and last sheets, hold the space anyway so the
  // question does not jump vertically as the writer walks the folio.
  if (!step) return <div class="h-5" aria-hidden="true" />;

  return (
    <button
      type="button"
      onClick$={onJump$}
      class={`block w-full truncate text-left text-[0.7rem] leading-5 text-[var(--color-ink-muted)] transition-opacity hover:opacity-100 ${
        position === "above" ? "mb-6 opacity-60" : "mt-6 opacity-50"
      }`}
      style="font-family: var(--font-typewriter);"
      title={`${step.numeral} · ${step.department}`}
    >
      <span class="text-[var(--color-vermilion)]">
        {position === "above" ? "↑" : "↓"} {step.numeral}.
      </span>{" "}
      <span
        class="text-[var(--color-ink-light)]"
        style="font-family: var(--font-serif);"
      >
        {step.question}
      </span>
      {value.trim() && (
        <span style="font-family: var(--font-serif);">
          {": "}
          <span class="text-[var(--color-ink)]">{value.trim()}</span>
        </span>
      )}
    </button>
  );
}
