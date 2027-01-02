import { draftHref } from "../../../components/house/folio-binder";
import {
  component$,
  $,
  useSignal,
  useStore,
  useTask$,
  useVisibleTask$,
} from "@qwik.dev/core";
import { useLocation, useNavigate } from "@qwik.dev/router";
import type { DocumentHead } from "@qwik.dev/router";
import { AntiTabulaRasa } from "../../../components/onboarding/anti-tabula-rasa";
import {
  ConversationalInterview,
  type InterviewResume,
} from "../../../components/onboarding/conversational-interview";
import { dossierProse } from "../../../utils/dossier-prose";
import { AuthPanel } from "../../../components/auth/auth-panel";
import { useAuth } from "../../../utils/auth-context";
import type {
  ConstraintTriage,
  DossierAttachment,
  DossierProbe,
  Folio,
  InterviewStyle,
  ProjectInterviewAnswers,
} from "../../../types";
import {
  buildImportedMaterialDocument,
  buildStarterDocument,
  clearStartingMaterial,
  createProjectBrief,
  briefTitleFromFolioName,
  loadStartingMaterial,
  saveProjectBriefForFolio,
  UNTITLED_FOLIO_NAME,
  withFolioTitle,
} from "../../../utils/anti-tabula-rasa";
import {
  loadFolioContentFromIdb,
  loadFoliosFromIdb,
  saveActiveFolioIdToIdb,
  saveFolioContentToIdb,
  saveFoliosToIdb,
} from "../../../utils/idb";
import { markDirty } from "../../../utils/convex-sync";
import { captureProductEvent } from "../../../utils/product-analytics";
import { DOSSIER_ROUTE_CLASS } from "../../../utils/conversation-layout";
import {
  waitForDossierFiledFeedback,
  type DossierFilingState,
} from "../../../utils/dossier-filing";

import { DossierFolioSkeleton } from "../../../components/onboarding/dossier-folio-skeleton";
import { DossierPreloads } from "../../../components/onboarding/dossier-preloads";
import {
  interviewStyleHint,
  markDossierFiledForDesk,
  rememberInterviewStyle,
  takeDossierCreate,
} from "../../../utils/dossier-warm";
import {
  clearBriefFormDraft,
  moveBriefFormDraft,
} from "../../../utils/brief-form-draft";
import { sessionStore, takeBriefOpening } from "../../../utils/brief-opening";
import type { InterviewMessage } from "../../../utils/ai-client";

interface OnboardingStore {
  hydrated: boolean;
  style: InterviewStyle;
  formAnswers: Partial<ProjectInterviewAnswers> | null;
  formAttachments: DossierAttachment[];
  formProbes: DossierProbe[];
  voiceMessages: InterviewMessage[];
  resume: InterviewResume | null;
  formTriage: ConstraintTriage | null;
  voiceMaterialFilename: string;
  draftScope: string;
  draftBase: string;
  folioId: string | null;
  folioName: string;
  initialMaterial: string;
  /** The answer to the first question, given on the landing page. */
  openingAnswer: string;
}

/**
 * The first-run interview. Renders the AntiTabulaRasa component in `first-run`
 * mode, saves the resulting brief to IndexedDB, seeds a starter document if the
 * writer has nothing yet, and then sends the writer to /editor.
 *
 * The "make an account, or just check things out?" choice and the quick
 * settings live one step earlier in /onboarding; this route is the interview
 * itself. Guests still get a (never forced) sign-up offer once the brief lands.
 */
export default component$(() => {
  const nav = useNavigate();
  const route = useLocation();
  const auth = useAuth();
  // Once the brief is saved we offer (but never force) sign-up.
  const briefDone = useSignal(false);
  const filingState = useSignal<DossierFilingState>("idle");
  // Read synchronously on the client so the skeleton matches the surface.
  const styleHint = useSignal<"form" | "conversational">("form");
  useTask$(() => {
    if (typeof window !== "undefined") styleHint.value = interviewStyleHint();
  });
  const store = useStore<OnboardingStore>({
    hydrated: false,
    style: "form",
    formAnswers: null,
    formAttachments: [],
    formProbes: [],
    voiceMessages: [],
    resume: null,
    formTriage: null,
    voiceMaterialFilename: "",
    draftScope: "create:new",
    draftBase: "0",
    folioId: null,
    folioName: "",
    initialMaterial: "",
    openingAnswer: "",
  });

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(async () => {
    // A title or an answer from the landing page means the conversation has
    // already begun: continue it there, whatever surface the writer usually
    // uses.
    let opening: string | null = null;
    let title: string | null = null;
    try {
      const storage = sessionStore();
      const start = storage ? takeBriefOpening(storage) : null;
      title = start?.title ?? null;
      // The interviewer hears the title in the writer's first turn, so it
      // files the working title itself and does not ask for it again.
      opening = start
        ? [title && `“${title}”`, start.text].filter(Boolean).join("\n\n")
        : null;
    } catch {
      opening = null;
      title = null;
    }
    const requestedFolioId = new URLSearchParams(window.location.search).get(
      "folio",
    );
    // Usually already in flight from hovering "Create dossier".
    const taken = await takeDossierCreate(requestedFolioId);
    const { writer, folio } = taken;
    let savedBrief = taken.brief;
    store.style = writer.interviewStyle;
    if (opening) {
      store.style = "conversational";
      store.openingAnswer = opening;
    }
    store.folioId = folio?.id ?? null;
    store.draftScope = `create:${store.folioId ?? "new"}`;
    store.folioName = folio?.name ?? "";
    // A folio named in the editor already has a title; start the brief there.
    const folioTitle = briefTitleFromFolioName(store.folioName);
    if (folioTitle) store.formAnswers = { workingTitle: folioTitle };
    const filed =
      !!savedBrief &&
      (Object.values(savedBrief.answers).some((value) => value.trim()) ||
        savedBrief.attachments.length > 0 ||
        (savedBrief.probes?.length ?? 0) > 0);
    if (opening && filed) {
      // The active folio already has its brief, so the landing answer is a
      // new piece: interview for a new folio rather than reopening that one.
      store.folioId = null;
      store.folioName = "";
      store.draftScope = "create:new";
      store.formAnswers = null;
      savedBrief = null;
    }
    // The form surface starts from the same title, if the writer switches.
    if (title && !savedBrief)
      store.formAnswers = { ...store.formAnswers, workingTitle: title };
    store.draftBase = String(savedBrief?.updatedAt ?? 0);
    if (savedBrief) {
      store.formAnswers = savedBrief.answers;
      store.formAttachments = savedBrief.attachments;
      store.formProbes = savedBrief.probes ?? [];
      // A cleared brief from Start over intentionally stays in the interview.
      briefDone.value =
        Object.values(savedBrief.answers).some((value) => value.trim()) ||
        savedBrief.attachments.length > 0 ||
        (savedBrief.probes?.length ?? 0) > 0;
    }
    store.initialMaterial = savedBrief?.existingProse?.text ?? "";
    store.voiceMaterialFilename = savedBrief?.existingProse?.filename ?? "";
    // A previous-version reset can still be in flight when the app updates.
    if (
      requestedFolioId &&
      savedBrief &&
      !briefDone.value &&
      !savedBrief.existingProse
    ) {
      store.initialMaterial = loadStartingMaterial();
      clearStartingMaterial();
    }
    store.hydrated = true;
  });

  const completeOnboarding$ = $(
    async (
      answers: ProjectInterviewAnswers,
      existingMaterial?: string,
      filename?: string,
      attachments?: DossierAttachment[],
      probes?: DossierProbe[],
      constraintTriage?: ConstraintTriage | null,
    ) => {
      if (filingState.value !== "idle") return;
      filingState.value = "filing";
      try {
        answers = withFolioTitle(answers, store.folioName);
        const brief = createProjectBrief(
          answers,
          null,
          attachments,
          probes,
          constraintTriage,
          dossierProse(existingMaterial, filename),
        );
        let folioId = store.folioId;
        let folioName = store.folioName;
        if (!folioId) {
          const folio: Folio = {
            id: crypto.randomUUID(),
            name: answers.workingTitle || UNTITLED_FOLIO_NAME,
            type: "draft",
            createdAt: Date.now(),
            updatedAt: Date.now(),
          };
          const folios = await loadFoliosFromIdb();
          await saveFoliosToIdb([...folios, folio]);
          await saveActiveFolioIdToIdb(folio.id);
          void captureProductEvent("folio_created", {
            source: "onboarding",
            folio_type: folio.type,
          });
          folioId = folio.id;
          folioName = folio.name;
          store.folioId = folio.id;
          store.folioName = folio.name;
          const scope = `create:${folio.id}`;
          try {
            moveBriefFormDraft(
              sessionStorage,
              store.draftScope,
              scope,
              auth.value.user?.id ?? null,
            );
            store.draftScope = scope;
          } catch {
            /* the open form still holds the full submission */
          }
        }

        await saveProjectBriefForFolio(folioId, brief);

        const existingDraft = await loadFolioContentFromIdb(folioId);
        if (!existingDraft.trim()) {
          const material = existingMaterial?.trim();
          await saveFolioContentToIdb(
            folioId,
            material
              ? buildImportedMaterialDocument(answers, material, filename)
              : buildStarterDocument(answers),
          );
        }

        await saveActiveFolioIdToIdb(folioId);
        if (folioName && folioName === UNTITLED_FOLIO_NAME) {
          const folios = await loadFoliosFromIdb();
          await saveFoliosToIdb(
            folios.map((folio) =>
              folio.id === folioId
                ? {
                    ...folio,
                    name: answers.workingTitle || folio.name,
                    updatedAt: Date.now(),
                  }
                : folio,
            ),
          );
        }
        markDirty();
        void captureProductEvent("dossier_completed", { mode: "first_run" });
        filingState.value = "filed";
        if (auth.value.user) {
          // Navigate first: the stamp finishes on the desk instead of
          // holding the writer here for it.
          markDossierFiledForDesk("filed");
        } else {
          await waitForDossierFiledFeedback();
        }
        briefDone.value = true;
        try {
          clearBriefFormDraft(
            sessionStorage,
            store.draftScope,
            auth.value.user?.id ?? null,
          );
        } catch {
          /* the saved brief remains authoritative */
        }
      } catch (error) {
        filingState.value = "idle";
        throw error;
      }
    },
  );

  if (!store.hydrated) {
    // Same frame as the form, so nothing moves when the brief arrives.
    return (
      <div class={DOSSIER_ROUTE_CLASS}>
        {DossierFolioSkeleton({
          folioId: route.url.searchParams.get("folio"),
          surface: styleHint.value,
          backHref: "/editor/",
          backLabel: "Back to desk",
        })}
        {DossierPreloads()}
      </div>
    );
  }

  if (briefDone.value) {
    // Already signed in by the time the brief lands → straight to the desk.
    if (auth.value.user) {
      void nav(draftHref(store.folioId));
      return null;
    }
    return (
      <div class="min-h-screen flex items-center justify-center bg-[var(--color-paper)] px-5 py-12">
        <div class="w-full max-w-md">
          <div class="text-center">
            <p
              class="dept-label text-[var(--color-ink-light)]"
              style="font-family: var(--font-typewriter);"
            >
              The dossier is filed
            </p>
            <h1
              class="mt-2 text-[1.6rem] text-[var(--color-ink)]"
              style="font-family: var(--font-display);"
            >
              Keep your work across devices
            </h1>
            <p
              class="mt-2 text-[0.95rem] text-[var(--color-ink-light)]"
              style="font-family: var(--font-serif);"
            >
              Your brief is saved on this device. Sign in to back it up and pick
              up this folio anywhere, or head to the desk and do it later.
            </p>
          </div>

          <div class="mt-6 border-2 border-[var(--color-ink)] bg-[var(--color-paper)]">
            <AuthPanel returnTo={draftHref(store.folioId)} />
          </div>

          <button
            onClick$={$(() => {
              void nav(draftHref(store.folioId));
            })}
            class="mt-5 w-full text-center text-[0.85rem] text-[var(--color-ink-light)] underline decoration-[var(--color-vermilion)] decoration-1 underline-offset-4 hover:text-[var(--color-ink)] focus-ring"
            style="font-family: var(--font-typewriter);"
          >
            Continue to the editor →
          </button>
        </div>
      </div>
    );
  }

  if (store.style === "conversational") {
    return (
      <div class={DOSSIER_ROUTE_CLASS}>
        <ConversationalInterview
          folioId={store.folioId}
          mode="first-run"
          filingState={filingState.value}
          chromeBackHref={store.folioId ? draftHref(store.folioId) : "/"}
          chromeBackLabel={store.folioId ? "Back to desk" : "Back home"}
          initialMaterial={store.initialMaterial}
          initialDraftAnswers={store.formAnswers ?? undefined}
          initialAttachments={store.formAttachments}
          initialProbes={store.formProbes}
          initialVoiceMessages={store.voiceMessages}
          resume={store.resume}
          openingAnswer={store.openingAnswer || undefined}
          onComplete$={({ answers, attachments, probes }) =>
            completeOnboarding$(
              answers,
              store.initialMaterial,
              store.voiceMaterialFilename || undefined,
              attachments,
              probes,
              store.formTriage,
            )
          }
          onUseForm$={({ answers, attachments, probes, resume }) => {
            store.voiceMessages = [];
            store.resume = resume;
            store.formAnswers = answers;
            store.formAttachments = attachments;
            store.formProbes = probes;
            store.style = "form";
            rememberInterviewStyle("form");
          }}
        />
      </div>
    );
  }

  // The form surface owns the viewport, and files its own chrome into the
  // folio's top edge rather than stacking a page-wide bar above it.
  return (
    <div class={DOSSIER_ROUTE_CLASS}>
      <AntiTabulaRasa
        folioId={store.folioId}
        mode="first-run"
        draftScope={store.draftScope}
        draftBase={store.draftBase}
        filingState={filingState.value}
        chromeBackHref={store.folioId ? draftHref(store.folioId) : "/"}
        chromeBackLabel={store.folioId ? "Back to desk" : "Back home"}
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
          store.formProbes = probes;
          store.initialMaterial = material;
          store.voiceMaterialFilename = filename;
          store.formTriage = constraintTriage;
          store.voiceMessages = messages ?? [];
          store.style = "conversational";
          rememberInterviewStyle("conversational");
        }}
        initialAnswers={
          store.formAnswers as ProjectInterviewAnswers | null | undefined
        }
        initialAttachments={store.formAttachments}
        initialProbes={store.formProbes}
        initialMaterial={store.initialMaterial}
        initialFilename={store.voiceMaterialFilename}
        fromConversation={!!store.resume}
        initialConstraintTriage={store.formTriage}
        onSubmit$={completeOnboarding$}
      />
    </div>
  );
});

export const head: DocumentHead = {
  title: "Begin the dossier · Twyne",
  meta: [
    {
      name: "description",
      content:
        "Twyne's onboarding interview: the dossier the room will read from as you write.",
    },
  ],
};
