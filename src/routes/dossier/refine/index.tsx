import { FolioBinder, draftHref } from "../../../components/house/folio-binder";
import { currentModelLocale } from "../../../i18n/model-language";
import { component$, useStore, useVisibleTask$, $ } from "@qwik.dev/core";
import { useLocation, useNavigate, Link } from "@qwik.dev/router";
import type { DocumentHead } from "@qwik.dev/router";
import { AntiTabulaRasa } from "../../../components/onboarding/anti-tabula-rasa";
import { DossierFolioSkeleton } from "../../../components/onboarding/dossier-folio-skeleton";
import { DossierPreloads } from "../../../components/onboarding/dossier-preloads";
import {
  interviewStyleHint,
  invalidateWarmDossier,
  markDossierFiledForDesk,
} from "../../../utils/dossier-warm";
import { dossierProse } from "../../../utils/dossier-prose";
import {
  ConversationalInterview,
  type InterviewResume,
} from "../../../components/onboarding/conversational-interview";
import { ThemedDialog } from "../../../components/ui/themed-dialog";
import { useConvexClient } from "../../../utils/convex-context";
import { useAuth } from "../../../utils/auth-context";
import { api } from "../../../../convex/_generated/api";
import type {
  ConstraintTriage,
  DossierAttachment,
  DossierProbe,
  DossierCheckResult,
  InterviewStyle,
  ProjectBrief,
  ProjectInterviewAnswers,
} from "../../../types";
import {
  loadActiveFolioIdFromIdb,
  loadAiSettingsFromIdb,
  loadFolioContentFromIdb,
  loadWriterSettingsFromIdb,
} from "../../../utils/idb";
import {
  createProjectBrief,
  htmlToPlainText,
  loadDraftHtml,
  loadProjectBriefForFolio,
  saveProjectBriefForFolio,
  EMPTY_INTERVIEW_ANSWERS,
} from "../../../utils/anti-tabula-rasa";
import {
  loadBriefEditions,
  type BriefEdition,
} from "../../../utils/brief-history";
import { captureProductEvent } from "../../../utils/product-analytics";
import { dossierRouteClass } from "../../../utils/conversation-layout";
import { normalizeApplicationError } from "../../../utils/application-errors";
import {
  dossierCheckUnavailableMessage,
  runDossierCheckWithHostedFallback,
} from "../../../utils/dossier-check";
import type { DossierFilingState } from "../../../utils/dossier-filing";
import { DOSSIER_ROUTE_CLASS } from "../../../utils/conversation-layout";
import type { InterviewMessage } from "../../../utils/ai-client";

interface RefiningStore {
  brief: ProjectBrief | null;
  briefEditions: BriefEdition[];
  draftText: string;
  hydrated: boolean;
  style: InterviewStyle;
  dossierCheck: DossierCheckResult | null;
  dossierCheckLoading: boolean;
  dossierCheckError: string | null;
  formAnswers: Partial<ProjectInterviewAnswers> | null;
  formAttachments: DossierAttachment[];
  voiceMessages: InterviewMessage[];
  voiceProbes: DossierProbe[] | null;
  material: string;
  filename: string;
  resume: InterviewResume | null;
  formTriage: ConstraintTriage | null;
  folioId: string | null;
  startOverOpen: boolean;
  startOverBusy: boolean;
  filingState: DossierFilingState;
}

/**
 * The brief refinery. Two modes:
 *   - **form** (default) — the existing AntiTabulaRasa with pre-filled answers.
 *   - **conversational** — chat with the AI about which fields have drifted.
 * Draft alignment is part of the live dossier preview: the room compares the
 * current manuscript with all seven fields, and the writer applies or dismisses
 * each proposed change in place.
 */
export default component$(() => {
  const nav = useNavigate();
  const route = useLocation();
  const auth = useAuth();
  const clientSig = useConvexClient();
  const store = useStore<RefiningStore>({
    brief: null,
    briefEditions: [],
    draftText: "",
    hydrated: false,
    style: "form",
    dossierCheck: null,
    dossierCheckLoading: false,
    dossierCheckError: null,
    formAnswers: null,
    formAttachments: [],
    voiceMessages: [],
    voiceProbes: null,
    material: "",
    filename: "",
    resume: null,
    formTriage: null,
    folioId: null,
    startOverOpen: false,
    startOverBusy: false,
    filingState: "idle",
  });

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(async () => {
    const activeFolioId = await loadActiveFolioIdFromIdb();
    const requestedFolioId = new URLSearchParams(window.location.search).get(
      "folio",
    );
    store.folioId = requestedFolioId ?? activeFolioId;
    const [brief, editions, draftText, writer] = await Promise.all([
      loadProjectBriefForFolio(store.folioId),
      loadBriefEditions(store.folioId),
      store.folioId ? loadFolioContentFromIdb(store.folioId) : loadDraftHtml(),
      loadWriterSettingsFromIdb(),
    ]);
    store.brief = brief;
    store.material = brief?.existingProse?.text ?? "";
    store.filename = brief?.existingProse?.filename ?? "";
    store.briefEditions = editions;
    store.draftText = draftText;
    store.style = writer.interviewStyle;
    store.hydrated = true;
  });

  const saveRevision = $(
    async (
      answers: ProjectInterviewAnswers,
      material: string,
      filename?: string,
      attachments?: DossierAttachment[],
      probes?: DossierProbe[],
      constraintTriage?: ConstraintTriage | null,
    ) => {
      if (!store.brief || !store.folioId || store.filingState !== "idle")
        return;
      store.filingState = "filing";
      try {
        const next = createProjectBrief(
          answers,
          store.brief,
          attachments,
          probes,
          constraintTriage,
          dossierProse(material, filename) ?? null,
        );
        await saveProjectBriefForFolio(store.folioId, next);
        store.brief = next;
        void captureProductEvent("dossier_completed", { mode: "refine" });
        store.filingState = "filed";
        // Navigate first: the "revised" stamp finishes on the desk.
        markDossierFiledForDesk("revised");
        await nav(draftHref(store.folioId));
      } catch (error) {
        store.filingState = "idle";
        throw error;
      }
    },
  );

  const runDossierCheck = $(async (answers: ProjectInterviewAnswers) => {
    if (!store.brief) return;
    const draftText = htmlToPlainText(store.draftText).trim();
    if (!draftText) {
      store.dossierCheck = null;
      store.dossierCheckError =
        "There is no manuscript text to compare yet. Add some draft material, then try again.";
      return;
    }
    store.dossierCheckLoading = true;
    store.dossierCheckError = null;
    store.dossierCheck = null;
    try {
      const raw = await loadAiSettingsFromIdb();
      const settings = raw ?? {
        advancedMode: false,
        providers: [],
        defaultProviderId: null,
        perFeature: {},
        showProviderTags: false,
      };
      const currentBrief: ProjectBrief = {
        ...store.brief,
        answers,
        updatedAt: Date.now(),
      };
      const ai = settings.advancedMode
        ? await import("../../../utils/ai-client")
        : null;
      const hasConfiguredProvider = !!ai?.hasConfiguredAiProvider(settings);
      const hostedClient = auth.value.user ? clientSig.value : null;
      const result = await runDossierCheckWithHostedFallback({
        runClient:
          ai && hasConfiguredProvider
            ? () =>
                ai.runClientDossierCheck(
                  { brief: currentBrief, draftText },
                  settings,
                )
            : null,
        runHosted: hostedClient
          ? () =>
              hostedClient.action(api.agents.runDossierCheck, {
                responseLocale: currentModelLocale(),
                brief: currentBrief,
                draftText,
              })
          : null,
      });
      if (!result) {
        store.dossierCheckError = dossierCheckUnavailableMessage(
          hasConfiguredProvider,
        );
        return;
      }
      store.dossierCheck = result;
    } catch (err) {
      store.dossierCheckError = normalizeApplicationError(err, {
        metadata: { feature: "dossier-check" },
      }).message;
    } finally {
      store.dossierCheckLoading = false;
    }
  });

  const applyObservation = $(
    async (index: number, answers: ProjectInterviewAnswers) => {
      if (!store.brief || !store.folioId) return;
      const observation = store.dossierCheck?.observations[index];
      if (!observation?.suggested) return;
      const remaining =
        store.dossierCheck?.observations.filter(
          (_, observationIndex) => observationIndex !== index,
        ) ?? [];
      const next: ProjectBrief = {
        ...store.brief,
        answers,
        updatedAt: Date.now(),
      };
      await saveProjectBriefForFolio(store.folioId, next);
      store.brief = next;
      store.briefEditions = await loadBriefEditions(store.folioId);
      store.formAnswers = answers;
      if (store.dossierCheck) {
        store.dossierCheck = {
          ...store.dossierCheck,
          observations: remaining,
        };
      }
    },
  );

  const dismissObservation = $((index: number) => {
    if (!store.dossierCheck) return;
    store.dossierCheck = {
      ...store.dossierCheck,
      observations: store.dossierCheck.observations.filter(
        (_, observationIndex) => observationIndex !== index,
      ),
    };
  });

  // Start a new brief for this folio, using its own manuscript as the seed.
  const confirmStartOver = $(async () => {
    if (!store.brief || !store.folioId || store.startOverBusy) return;
    store.startOverBusy = true;
    try {
      const plain = htmlToPlainText(
        await loadFolioContentFromIdb(store.folioId),
      ).trim();
      const next = createProjectBrief(
        EMPTY_INTERVIEW_ANSWERS,
        null,
        [],
        [],
        null,
        dossierProse(plain),
      );
      await saveProjectBriefForFolio(store.folioId, next);
      invalidateWarmDossier(store.folioId);
      store.brief = next;
      store.formAnswers = null;
      store.formAttachments = [];
      const query = `?folio=${encodeURIComponent(store.folioId)}`;
      void nav(`/dossier/create/${query}`);
    } finally {
      store.startOverBusy = false;
      store.startOverOpen = false;
    }
  });

  if (!store.hydrated) {
    return (
      <div class={DOSSIER_ROUTE_CLASS}>
        {DossierFolioSkeleton({
          folioId: route.url.searchParams.get("folio"),
          surface: interviewStyleHint(),
          backHref: "/editor/",
          backLabel: "Back to desk",
        })}
        {DossierPreloads()}
      </div>
    );
  }

  if (!store.brief) {
    return (
      <div
        class="min-h-screen flex flex-col bg-[var(--color-paper)] text-[var(--color-ink)]"
        style={{ fontFamily: "var(--font-serif)" }}
      >
        <div class="brief-folder-edge">
          <FolioBinder
            current="brief"
            folioId={store.folioId}
            hasBrief={false}
          />
        </div>
        <div class="m-auto max-w-xl w-full px-6 py-16 text-center space-y-6">
          <h1
            class="text-3xl"
            style={{ fontFamily: "var(--font-display)", fontWeight: 600 }}
          >
            No dossier on file.
          </h1>
          <p class="text-[var(--color-ink-light)]">
            File a dossier to define this piece’s audience, purpose and
            constraints.
          </p>
          <Link
            href={
              store.folioId
                ? `/dossier/create/?folio=${encodeURIComponent(store.folioId)}`
                : "/dossier/create/"
            }
            class="inline-flex items-center gap-1.5 rounded-full bg-[var(--color-vermilion)] text-[var(--color-paper)] px-5 py-2.5 text-sm"
            style={{ fontFamily: "var(--font-display)" }}
          >
            File this folio's dossier
          </Link>
        </div>
      </div>
    );
  }

  const openStartOver = $(() => {
    store.startOverOpen = true;
  });

  // Both surfaces are the same folio, so the route hands each of them the
  // same chrome and lets the folio file it into its own top edge. Switching
  // surfaces swaps a leaf, not the page.
  return (
    <div class={dossierRouteClass(store.style)}>
      {store.style === "form" ? (
        <AntiTabulaRasa
          folioId={store.folioId}
          mode="refine"
          draftScope={`refine:${store.folioId}`}
          draftBase={String(store.brief.updatedAt)}
          filedBrief={store.brief}
          filingState={store.filingState}
          chromeBackHref={draftHref(store.folioId)}
          chromeBackLabel="Back to desk"
          chromeShowStartOver
          onStartOver$={openStartOver}
          initialAnswers={
            (store.formAnswers ??
              store.brief.answers) as ProjectInterviewAnswers
          }
          initialAttachments={
            store.voiceProbes !== null || store.formAttachments.length > 0
              ? store.formAttachments
              : store.brief.attachments
          }
          initialProbes={store.voiceProbes ?? store.brief.probes}
          initialMaterial={store.material}
          initialFilename={store.filename}
          fromConversation={!!store.resume}
          onUseConversation$={({
            answers,
            attachments,
            probes,
            material,
            filename,
            messages,
            constraintTriage,
          }) => {
            store.formAnswers = answers;
            store.formAttachments = attachments;
            store.voiceProbes = probes;
            store.material = material;
            store.filename = filename;
            store.formTriage = constraintTriage;
            store.voiceMessages = messages ?? [];
            store.style = "conversational";
          }}
          initialConstraintTriage={
            store.formTriage ?? store.brief.constraintTriage
          }
          briefEditions={store.briefEditions}
          draftReview={store.dossierCheck}
          draftReviewLoading={store.dossierCheckLoading}
          draftReviewError={store.dossierCheckError}
          onReadDraft$={runDossierCheck}
          onApplyDraftObservation$={applyObservation}
          onDismissDraftObservation$={dismissObservation}
          onSubmit$={saveRevision}
        />
      ) : (
        <ConversationalInterview
          folioId={store.folioId}
          mode="refine"
          filingState={store.filingState}
          chromeBackHref={draftHref(store.folioId)}
          chromeBackLabel="Back to desk"
          chromeShowStartOver
          onStartOver$={openStartOver}
          initialBrief={store.brief}
          initialDraftAnswers={store.formAnswers ?? undefined}
          initialAttachments={
            store.voiceProbes ? store.formAttachments : store.brief.attachments
          }
          initialProbes={store.voiceProbes ?? undefined}
          initialMaterial={store.material}
          initialVoiceMessages={store.voiceMessages}
          briefEditions={store.briefEditions}
          resume={store.resume}
          onComplete$={({ answers, attachments, probes }) =>
            saveRevision(
              answers,
              store.material,
              store.filename,
              attachments,
              probes,
              store.formTriage,
            )
          }
          onUseForm$={({ answers, attachments, probes, resume }) => {
            store.resume = resume;
            store.voiceMessages = [];
            store.formAnswers = answers;
            store.formAttachments = attachments;
            store.voiceProbes = probes;
            store.style = "form";
          }}
        />
      )}

      <ThemedDialog
        open={store.startOverOpen}
        title="Start the dossier over?"
        message="The brief, attachments, and probes will be cleared so you can rebuild the dossier from scratch. The manuscript text you've already written is kept — it will be inserted as the starting material when you re-file the dossier."
        confirmLabel="Start over"
        cancelLabel="Keep the dossier"
        tone="danger"
        confirmDisabled={store.startOverBusy}
        busy={store.startOverBusy}
        onCancel$={$(() => {
          store.startOverOpen = false;
        })}
        onConfirm$={confirmStartOver}
      />
    </div>
  );
});

export const head: DocumentHead = {
  title: "Refine the dossier · Twyne",
  meta: [
    {
      name: "description",
      content: "Refine the project brief that anchors the room of editors.",
    },
  ],
};
