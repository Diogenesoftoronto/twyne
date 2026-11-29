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
  ProjectInterviewAnswers,
} from "../../types";
import { isAnswered, upsertProbe } from "../../utils/dossier-probes";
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
import type { Span } from "../../utils/brief-facets";
import { useConvexClient } from "../../utils/convex-context";
import { api } from "../../../convex/_generated/api";
import { loadAiSettingsFromIdb } from "../../utils/idb";
import {
  hasConfiguredAiProvider,
  runClientInterviewTurn,
  type InterviewMessage,
} from "../../utils/ai-client";
import { useBriefVoice } from "./use-brief-voice";
import { reportApplicationDiagnostic } from "../../utils/application-diagnostics";
import { DEFAULT_INTERVIEW_ANSWERS } from "../../utils/anti-tabula-rasa";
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

import {
  clearBriefFormDraft,
  FLUSH_BRIEF_DRAFT,
  loadBriefFormDraft,
  saveBriefFormDraft,
  type BriefFormSelection,
} from "../../utils/brief-form-draft";

type InterviewMode = "first-run" | "refine";

type StepKind = "input" | "textarea" | "import" | "attachments" | "probes";

interface InterviewStep {
  /** Only set for answer-bearing steps (input/textarea). */
  field?: keyof ProjectInterviewAnswers;
  /** Roman numeral for the masthead — I, II, III… */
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
    placeholder: "A working title — anything you can carry across a desk",
    kind: "input",
  },
  {
    field: "format",
    numeral: "II",
    department: "Dept. of Form",
    question: "What kind of piece is this?",
    hint: "Essay, memo, chapter, dispatch, proposal, profile, polemic — or something stranger.",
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
    question: "A few specifics, drawn from what you just told us.",
    hint: "The room reads your answers and asks the follow-ups that would sharpen them. Skip any that don't fit — they're questions, not a quiz.",
    placeholder: "",
    kind: "probes",
  },
  {
    numeral: "IX",
    department: "Dept. of Prior Material",
    question: "Already have a draft, notes, or sources to bring in?",
    hint: "Paste or upload existing prose so the editor's room reads from your work instead of an empty page. Skip if you're starting from scratch.",
    placeholder:
      "Paste an outline, a stalled draft, research notes, source quotes — whatever the room should hold while you write.",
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

/**
 * Particulars are drafted from the landing question onward, so the
 * questions are waiting when the writer turns the page instead of loading
 * while they watch.
 */
function draftsParticulars(index: number): boolean {
  return index >= PARTICULARS_STEP - 1;
}

/**
 * Word count of the pasted starting material.
 *
 * Deliberately a free function called from JSX rather than a value computed at
 * the top of the component: Qwik memoises each prop expression against the
 * reactive values that expression reads. A prop wired to a plain local
 * computed once per mount never re-subscribes, so it silently freezes at its
 * first value while everything around it updates.
 */
function countWords(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

interface AntiTabulaRasaProps {
  /**
   * The route chrome, filed into the folio's top edge. It arrives as plain
   * props rather than projected content because the bar lives two components
   * deep — inside the folio the form renders — and re-projecting a slot that
   * far is more fragile than handing down five serialisable values.
   */
  chromeBackHref: string;
  chromeBackLabel: string;
  chromeShowStartOver?: boolean;
  onSwitchSurface$: PropFunction<() => void>;
  onStartOver$?: PropFunction<() => void>;
  onReviewVoice$?: PropFunction<(draft: {
    answers: Partial<ProjectInterviewAnswers>;
    attachments: DossierAttachment[];
    probes: DossierProbe[];
    material: string;
    filename: string;
    messages: InterviewMessage[];
  }) => void>;
  filingState?: DossierFilingState;
  draftScope?: string;
  draftBase?: string;
  initialAnswers?: ProjectInterviewAnswers | null;
  initialAttachments?: DossierAttachment[];
  initialProbes?: DossierProbe[];
  /** The filed brief's constraint reading; kinds set by hand carry over. */
  initialConstraintTriage?: ConstraintTriage | null;
  briefEditions?: BriefEdition[];
  /**
   * Existing manuscript text to seed the "starting material" field with. Set
   * by `Start over` so a writer who wipes the dossier does not lose what
   * they already wrote — it travels with them into the next interview.
   */
  initialMaterial?: string;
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
      existingMaterial?: string,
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
    chromeBackHref,
    chromeBackLabel,
    chromeShowStartOver,
    onSwitchSurface$,
    onStartOver$,
    onReviewVoice$,
    filingState = "idle",
    draftScope,
    draftBase = "",
    initialAnswers,
    initialAttachments,
    initialProbes,
    initialConstraintTriage,
    briefEditions,
    initialMaterial,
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
      probesSource: "local" | "provider" | null;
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
        ...DEFAULT_INTERVIEW_ANSWERS,
        ...initialAnswers,
      } as ProjectInterviewAnswers,
      attachments: initialAttachments ?? [],
      existingMaterial: initialMaterial ?? "",
      importedFilename: "",
      submitting: false,
      submitError: "",
      probes: initialProbes ?? [],
      probesLoading: false,
      probesError: null,
      probesSource: null,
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
    const voiceAnswers = useComputed$(() =>
      mode === "refine" ? store.answers : Object.fromEntries(
        (Object.keys(store.answers) as Array<keyof ProjectInterviewAnswers>)
          .filter((field) => store.answers[field] !== DEFAULT_INTERVIEW_ANSWERS[field])
          .map((field) => [field, store.answers[field]]),
      ) as Partial<ProjectInterviewAnswers>,
    );
    const talkLive = useBriefVoice($((messages: InterviewMessage[]) => {
      if (store.submitting) return;
      const answers = voiceAnswers.value;
      const draft = Object.entries(answers).map(([field, value]) => `${field}: ${value}`).join("\n");
      return onReviewVoice$?.({
        answers,
        attachments: store.attachments,
        probes: store.probes,
        material: store.existingMaterial,
        filename: store.importedFilename,
        messages: draft ? [{ author: "writer", text: `My current brief notes:\n${draft}` }, ...messages] : messages,
      });
    }));

    const fieldRef = useSignal<HTMLInputElement | HTMLTextAreaElement>();
    const restoredSelection = useSignal<
      (BriefFormSelection & { step: number }) | undefined
    >();
    const draftReady = useSignal(!draftScope);
    const draftOwner = useSignal<string | null>(null);
    const draftIdentityScope = useSignal("");
    const draftIdentityInitialized = useSignal(false);
    const draftStorageError = useSignal("");
    const persistDraft = $(() => {
      if (!draftScope || !draftReady.value) return;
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
          draftOwner.value = owner;
          draftIdentityScope.value = draftScope;
          const saved = loadBriefFormDraft(
            sessionStorage,
            draftScope,
            owner,
            draftBase,
          );
          const initial = !draftIdentityInitialized.value;
          store.answers = saved?.answers ?? {
            ...DEFAULT_INTERVIEW_ANSWERS,
            ...(initial ? initialAnswers : {}),
          };
          store.attachments =
            saved?.attachments ?? (initial ? initialAttachments : []) ?? [];
          store.probes = saved?.probes ?? (initial ? initialProbes : []) ?? [];
          store.existingMaterial =
            saved?.existingMaterial ?? (initial ? initialMaterial : "") ?? "";
          store.importedFilename = saved?.importedFilename ?? "";
          store.step = saved?.step ?? 0;
          restoredSelection.value = saved?.selection
            ? { ...saved.selection, step: saved.step }
            : undefined;
          store.probesRequested = store.probes.length > 0;
          store.probesAnswersKey = probeDraftKey(store.answers);
          store.submitting = false;
          draftIdentityInitialized.value = true;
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
            });
          } catch {
            draftStorageError.value =
              "This browser could not keep a recovery copy. Keep this form open until the dossier is filed.";
          }
        };
        const flush = () => saveRecovery();
        const onPageHide = () => {
          const field = fieldRef.value;
          if (
            field &&
            document.activeElement === field &&
            field.dataset.dossierStep === String(store.step) &&
            field.selectionStart !== null &&
            field.selectionEnd !== null &&
            field.selectionDirection !== null
          ) {
            const key = STEPS[store.step]?.field;
            if (key) store.answers[key] = field.value;
            else if (STEPS[store.step]?.kind === "import") {
              store.existingMaterial = field.value;
            }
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

    // Qwik beta.42 assigns escapeHTML(value) to textarea.value when mounting
    // a client-rendered leaf. Recovery must preserve literal punctuation and
    // source text, so reconcile the native value after the leaf is mounted.
    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(
      ({ track }) => {
        const input = track(fieldRef);
        const index = track(() => store.step);
        const selection = track(restoredSelection);
        const field = STEPS[index]?.field;
        const value = field
          ? track(() => store.answers[field])
          : track(() => store.existingMaterial);
        if (!input || input.dataset.dossierStep !== String(index)) return;
        if (input instanceof HTMLTextAreaElement && input.value !== value)
          input.value = value;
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
      const localFallback = buildLocalFormProbes(store.answers);
      const visibleQuestionLimit = Math.max(FORM_PROBE_COUNT, answered.length);
      const splits = pendingSplits();
      store.probes = mergeFormProbesWithLimit(
        visibleQuestionLimit + splits.length,
        answered,
        splits,
        localFallback,
      );
      store.probesRequested = true;
      store.probesAnswersKey = answersKey;
      const generation = ++store.probesGeneration;
      const current = () => generation === store.probesGeneration;
      const draftAnswers = { ...store.answers };
      // Aim the questions at what the grading found soft, weakest first,
      // rather than leaving the interviewer to guess.
      const focus = softSpots(
        draftAnswers,
        briefStrengthViews(draftAnswers, strength),
        strength.firstQuestionOdds,
      );
      store.probesLoading = true;
      store.probesError = null;
      store.probesSource = "local";

      try {
        const collected: DossierProbe[] = [];
        const settings = await loadAiSettingsFromIdb();
        const useByok = hasConfiguredAiProvider(settings) ? settings : null;
        const useHosted = !useByok && auth.value.user && clientSig.value;

        // Local-only writers already have useful questions. Do not call an
        // authenticated hosted action merely because a Convex client exists.
        if (!useByok && !useHosted) return;

        // Three sequential turns, each seeing the ones before, so the
        // interviewer doesn't ask the same question three ways.
        for (let i = 0; i < FORM_PROBE_COUNT; i++) {
          if (!current()) return;
          const messages = buildFormProbeMessages(
            draftAnswers,
            collected,
            focus,
          );
          if (useByok) {
            const client = await runClientInterviewTurn(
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
              localFallback,
            ),
          ];
          store.probesSource = "provider";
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
    if (!step) return null;
    const progress = Math.round(((store.step + 1) / STEPS.length) * 100);

    const goNext = $(async () => {
      // Read step from the reactive store at CALL time, not captured value
      await persistDraft();
      const currentStep = store.step;
      const lastStep = currentStep === STEPS.length - 1;

      store.submitError = "";
      if (lastStep) {
        store.submitting = true;

        if (onSubmit$) {
          try {
            await onSubmit$(
              store.answers,
              store.existingMaterial,
              store.importedFilename,
              store.attachments,
              store.probes.filter((p) => p.answer !== undefined),
              constraintTriageFor(store.answers, strength),
            );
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
              probes: store.probes.filter((p) => p.answer !== undefined),
              constraintTriage: constraintTriageFor(store.answers, strength),
            },
          }),
        );
        return;
      }
      const next = currentStep + 1;
      store.step = next;
      strength.leave++;
      void persistDraft();
      // Draft the follow-ups a step early, not on mount — they are derived
      // from answers that don't exist until the brief is nearly filed, and
      // starting on the landing question means they're ready on arrival.
      if (draftsParticulars(next)) {
        void loadProbes(false);
      }
    });

    const handleFile = $(async (event: Event) => {
      const input = event.target as HTMLInputElement | null;
      const file = input?.files?.[0];
      if (!file) return;
      const raw = await file.text();
      store.existingMaterial = raw;
      store.importedFilename = file.name;
      void persistDraft();
      if (input) input.value = "";
    });

    const clearMaterial = $(() => {
      store.existingMaterial = "";
      store.importedFilename = "";
      void persistDraft();
    });

    const goBack = $(() => {
      if (store.step > 0) {
        store.step -= 1;
        strength.leave++;
        void persistDraft();
      }
    });

    /**
     * Jump straight to a department. The folio's bottom rail and every card in
     * the live dossier are jump targets, which is what makes a ten-step form
     * bearable on one screen: a writer who spots a weak line in the preview
     * fixes it where they saw it instead of walking the form back to it.
     */
    const goToStep = $((index: number) => {
      if (index < 0 || index >= STEPS.length || index === store.step) return;
      store.step = index;
      strength.leave++;
      void persistDraft();
      if (draftsParticulars(index)) {
        void loadProbes(false);
      }
    });

    const jumpToField = $((field: keyof ProjectInterviewAnswers) => {
      const index = STEPS.findIndex((entry) => entry.field === field);
      if (index >= 0) {
        store.step = index;
        strength.leave++;
        void persistDraft();
      }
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

    const retryProbes = $(async () => {
      await loadProbes(true);
    });

    const answerFormProbe = $((answered: DossierProbe) => {
      store.probes = upsertProbe(store.probes, answered);
      store.recentProbeId = answered.id;
      store.recentProbeRevision++;
      void persistDraft();
      // The working copy scrolls on its own; bring the stamped row into view
      // there without moving the leaf the writer is answering in.
      requestAnimationFrame(() => {
        const row = document.querySelector<HTMLElement>(
          `[data-probe-row="${CSS.escape(answered.id)}"]`,
        );
        const column = row?.closest<HTMLElement>(".folio-column");
        if (!row || !column) return;
        const rowBox = row.getBoundingClientRect();
        const columnBox = column.getBoundingClientRect();
        if (rowBox.top >= columnBox.top && rowBox.bottom <= columnBox.bottom)
          return;
        column.scrollTo({
          top:
            column.scrollTop +
            rowBox.top -
            columnBox.top -
            columnBox.height / 2 +
            rowBox.height / 2,
          behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
            ? "auto"
            : "smooth",
        });
      });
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
      void persistDraft();
      store.submitError = "";
      try {
        await onApplyDraftObservation$?.(index, next);
      } catch (error) {
        store.answers = previous;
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
          backHref={chromeBackHref}
          backLabel={chromeBackLabel}
          mode="form"
          switchHref=""
          showStartOver={chromeShowStartOver ?? false}
          variant="inset"
          onSwitch$={onSwitchSurface$}
          onStartOver$={onStartOver$ ?? $(() => {})}
          liveDisabled={store.submitting}
          onTalkLive$={onReviewVoice$ ? $(() => talkLive({
            mode,
            question: STEPS[store.step]?.question ?? "What are you writing?",
            answers: voiceAnswers.value,
            material: store.existingMaterial,
          })) : undefined}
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
            existingMaterialWords={countWords(store.existingMaterial)}
            mode={mode}
            reviewedFieldCount={mode === "refine" ? 7 : Math.min(store.step, 7)}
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
            <div class="flex items-baseline justify-between gap-3">
              <p class="dept-label truncate">{step.department}</p>
              <p class="dept-label shrink-0">
                Folio {store.step + 1} of {STEPS.length}
              </p>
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
              key={store.step}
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
                  {step.hint}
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
                      onCommit$={goNext}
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
                          if (e.key === "Enter") goNext();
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
                        value={store.answers[step.field!]}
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
                            goNext();
                          }
                        }}
                        placeholder={step.placeholder}
                        rows={step.rows || 4}
                        class="w-full border border-[var(--color-paper-3)] px-4 py-3 text-base leading-7 text-[var(--color-ink)] placeholder:text-[var(--color-ink-muted)] placeholder:italic focus:border-[var(--color-vermilion)] focus:outline-none"
                        style="font-family: var(--font-serif); border-radius: 2px;"
                      />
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
                  {step.kind === "import" && (
                    <div>
                      <textarea
                        ref={fieldRef}
                        data-dossier-step={store.step}
                        value={store.existingMaterial}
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
                      />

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
                            .txt, .md, .html accepted — optional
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
                          The room is sharpening the questions. Local questions
                          are ready while it reads.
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
                            store.probesSource = "local";
                          })}
                          showReference={false}
                        />
                      )}
                      {!store.probesLoading &&
                        !store.probesError &&
                        store.probesSource === "local" && (
                          <p
                            class="text-sm text-[var(--color-ink-muted)]"
                            style="font-family: var(--font-serif);"
                            role="status"
                          >
                            These questions were prepared on this device from
                            the brief above. They work without an account or
                            provider.
                          </p>
                        )}
                      {store.probes.map((probe) => (
                        <div key={probe.id}>
                          <p
                            class="text-sm text-[var(--color-ink)]"
                            style="font-family: var(--font-serif);"
                          >
                            {probe.prompt}
                          </p>
                          <ProbeInput
                            probe={probe}
                            onAnswer$={answerFormProbe}
                          />
                        </div>
                      ))}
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
                onClick$={goBack}
                disabled={store.step === 0}
                class="btn-paper shrink-0 disabled:opacity-30 disabled:cursor-not-allowed"
              >
                ← Back
              </button>

              <nav
                class="flex min-w-0 items-center justify-center gap-0.5 overflow-x-auto"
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

              <button
                onClick$={goNext}
                class="btn-press shrink-0"
                disabled={store.submitting}
              >
                {store.submitting
                  ? "Sending…"
                  : store.step === STEPS.length - 1
                    ? "Send to press"
                    : "Next"}
              </button>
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
 * context — and the stack reads as paper moving through a machine, which is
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
  // No neighbour on the first and last sheets — hold the space anyway so the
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
          {" — "}
          <span class="text-[var(--color-ink)]">{value.trim()}</span>
        </span>
      )}
    </button>
  );
}
