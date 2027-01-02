import { FolioBinder } from "../../components/house/folio-binder";
import { loadModelBriefForFolio } from "../../utils/model-context";
import { HOUSE_CHANGED_EVENT } from "../../utils/house-store";
import {
  OPEN_FULL_THREAD_EVENT,
  type OpenFullThreadDetail,
} from "../../components/editor/card-parts";
import { Icon } from "../../components/ui/icon";
import type { Editor } from "@tiptap/core";
import { WritingToolsPanel } from "../../components/writing-tools/writing-tools-panel";
import { WorkingRooms } from "../../components/rooms/working-rooms";
import { StoryBeside } from "../../components/story/story-beside";
import { SetBeside } from "../../components/set/set-beside";
import { IN_FLOW_OPEN_EVENT } from "../../utils/in-flow-events";
import {
  component$,
  $,
  useSignal,
  type NoSerialize,
  useStore,
  useStyles$,
  useVisibleTask$,
} from "@qwik.dev/core";
import type { DocumentHead } from "@qwik.dev/router";
import editorCriticalPreloads, {
  boot as manuscriptBootBundle,
  bootDeps as manuscriptBootDeps,
} from "virtual:editor-critical-preloads";
import { Link, useLocation, useNavigate } from "@qwik.dev/router";
import { ProjectBriefCard } from "../../components/brief/project-brief-card";
import { AccountMenu } from "../../components/auth/account-menu";
import { FolioDrawer } from "../../components/folio/folio-drawer";
import { FolioMenu } from "../../components/folio/folio-menu";
import type { ProjectBrief, Folio, DraftContentDetail } from "../../types";
import { DEFAULT_LAYOUT } from "../../types";
import {
  loadBriefEditions,
  type BriefEdition,
} from "../../utils/brief-history";
import {
  clearCrashMirror,
  loadLegacyDraftHtml,
  loadProjectBrief,
  loadProjectBriefForFolio,
  saveProjectBriefForFolio,
  UNTITLED_FOLIO_NAME,
  FOLIO_RENAMED_EVENT,
  briefTitleFromFolioName,
  isPlaceholderFolioName,
  renameFolioEverywhere,
  writeCrashMirror,
} from "../../utils/anti-tabula-rasa";
import {
  loadFoliosFromIdb,
  loadActiveFolioIdFromIdb,
  loadAllBriefsFromIdb,
  loadFolioContentFromIdb,
  readFolioContentForEditing,
  recoverFolioContentFromCrashMirror,
  rememberEditorFolioRevision,
  startFolioContentChannel,
  StaleFolioWriteError,
  FOLIO_CONTENT_EXTERNAL,
  FOLIO_CONTENT_SAVED,
  type FolioContentExternalDetail,
  type FolioContentSavedDetail,
  saveFoliosToIdb,
  createFolioWithContent,
  saveActiveFolioIdToIdb,
  saveFolioContentToIdb,
  loadMetaFromIdb,
  saveMetaToIdb,
  loadPersonasFromIdb,
} from "../../utils/idb";
import {
  hasAuthenticatedConvexIdentity,
  useAuth,
} from "../../utils/auth-context";
import { TwyneEditor } from "../../components/editor/twyne-editor";
import {
  ManuscriptOpening,
  WorkspaceLoading,
} from "../../components/editor/manuscript-opening";
import { loadEditorRuntime } from "../../utils/editor-runtime";
import {
  discardDraftSheet,
  draftSheetScript,
  peekWorkspaceBoot,
  takeWorkspaceBoot,
} from "../../components/editor/draft-sheet";
import { readCrashMirror } from "../../utils/crash-mirror";
import { pageGeometryVars } from "../../components/editor/page-geometry-vars";
import { ShareDialog } from "../../components/collaboration/share-dialog";
import { PersonasPanel } from "../../components/personas/personas-panel";
import { RubricPanel } from "../../components/rubric/rubric-panel";
import { CommentsPanel } from "../../components/comments/comments-panel";
import {
  SHOW_APPARATUS_NOTE,
  type ManuscriptNote,
} from "../../components/editor/note-editing";
import { CitationsPanel } from "../../components/citations/citations-panel";
import {
  EditorialBoardOverlay,
  type EditorialBoardTab,
} from "../../components/editorial-board/editorial-board-overlay";
import {
  BOARD_TABS,
  SET_TAB,
  STORY_TAB,
} from "../../components/editorial-board/board-tabs";
import { folioNumeral } from "../../utils/editorial-format";
import {
  DEFAULT_EDITOR_VIEW_PREFERENCES,
  EDITOR_VIEW_PREFERENCES_KEY,
  loadEditorViewPreferences,
} from "../../utils/editor-view-preferences";
import { startHouseSync } from "../../utils/house-sync";
import { useConvexClient } from "../../utils/convex-context";
import { api } from "../../../convex/_generated/api";
import {
  markDirty,
  loadPersonaNotesLocally,
  loadRoomSettingsLocally,
} from "../../utils/convex-sync";
import {
  backgroundDraftChanged,
  loadBackgroundWork,
  roomReadKey,
  setBackgroundResearchSignedIn,
  stopBackgroundWork,
} from "../../utils/background-work";
import { paragraphTextFromHtml } from "../../utils/draft-trajectory";
import {
  panelActivity,
  setVisiblePanel,
  startPanelActivity,
  type ActivityCounts,
  type PanelId,
} from "../../utils/panel-activity";
import { PERSONAS as DEFAULT_PERSONAS } from "../../utils/personas";
import type { AppError } from "../../types/application-errors";
import { ApplicationNotice } from "../../components/ui/application-notice";
import { VersionHistoryPanel } from "../../components/revisions/version-history-panel";
import {
  createAppError,
  normalizeApplicationError,
} from "../../utils/application-errors";
import {
  reportApplicationDiagnostic,
  reportApplicationError,
} from "../../utils/application-diagnostics";
import {
  canClaimLegacyEditorialArtifacts,
  migrateLegacyEditorialArtifacts,
} from "../../utils/folio-workspace";
import { createRevisionSnapshot } from "../../utils/revision-history";
import {
  captureProductEvent,
  countDraftWords,
  crossedDraftMilestones,
  wordCountBucket,
} from "../../utils/product-analytics";
import { usageLedger } from "../../utils/usage-ledger";
import { startLiveReview } from "../../utils/live-review";
import { LiveReviewStatus } from "../../components/writing-tools/live-review-status";
import { WorkflowStamp } from "../../components/ui/workflow-stamp";
import {
  takeDossierFiledForDesk,
  warmDossierCreate,
} from "../../utils/dossier-warm";
import { DOSSIER_FILED_FEEDBACK_MS } from "../../utils/dossier-filing";

type RightPanel = PanelId;

/** Widest the right panel may be while keeping the manuscript usable. */
const MIN_EDITOR_WIDTH = 360;
const LEFT_SIDEBAR_WIDTH = 288;

/**
 * Below this the rails stop being furniture and start being the whole screen,
 * so they are undocked rather than squeezed. Matches Tailwind's `sm`, which is
 * where the toolbar also switches to a single scrolling row.
 */
const NARROW_VIEWPORT = 640;

function maxRightPanelWidth(leftSidebarOpen: boolean): number {
  const reserved =
    (leftSidebarOpen ? LEFT_SIDEBAR_WIDTH : 0) + MIN_EDITOR_WIDTH;
  // The 260px floor is a minimum *useful* panel, not a promise there is room
  // for one: on a 390px phone it left the manuscript 122px wide. Callers must
  // check `fitsDockedPanel` before docking rather than trusting this number.
  return Math.max(260, Math.min(560, window.innerWidth - reserved));
}

/** Is there room to dock a rail without crushing the manuscript? */
function fitsDockedPanel(leftSidebarOpen: boolean): boolean {
  if (window.innerWidth < NARROW_VIEWPORT) return false;
  const reserved =
    (leftSidebarOpen ? LEFT_SIDEBAR_WIDTH : 0) + MIN_EDITOR_WIDTH;
  return window.innerWidth - reserved >= 260;
}

interface LayoutStore {
  rightPanel: RightPanel;
  leftSidebarOpen: boolean;
  rightPanelOpen: boolean;
  /** Panel state to restore when zen mode is turned back off. Null when not in zen mode. */
  panelsBeforeZen: { left: boolean; right: boolean } | null;
  /** True while zen mode is active; drives masthead/toolbar hiding. */
  zenActive: boolean;
  /** The dossier was just filed on the way here; its stamp finishes on the desk. */
  filedOnArrival: "filed" | "revised" | null;
  hydrated: boolean;
  brief: ProjectBrief | null;
  dossierFolioId: string | null;
  dossierError: boolean;
  modelBrief: ProjectBrief | null;
  modelBriefFolioId: string | null;
  briefEditions: BriefEdition[];
  editorSeed: string;
  folios: Folio[];
  activeFolioId: string | null;
  folioKey: number;
  rightPanelWidth: number;
  // Inline form states (replace native prompts/confirms)
  newFolioFormOpen: boolean;
  confirmNukeOpen: boolean;
  /** Whether the "you're working locally" sign-in nudge has been dismissed. */
  signInToastDismissed: boolean;
  /** When set, the editor joins a multiplayer session. */
  sharedLixId: string | null;
  /** Server-authoritative role for the active shared document. */
  sharedRole: "owner" | "editor" | "commenter" | null;
  /** True while joining a shared document is in progress. */
  joiningShared: boolean;
  /** Structured error if joining failed. */
  joinError: AppError | null;
  /** Structured error if the local workspace could not be opened. */
  workspaceError: AppError | null;
  /** Unread counts per board tab, so passive work is never silent. */
  activity: ActivityCounts;
}

/* ────────────────────────────────────────────────────────────────
 *  Editorial dateline lives in utils/editorial-format.ts so the landing
 *  preview renders the same masthead line. Folio numerals too.
 * ──────────────────────────────────────────────────────────────── */

/**
 * The writer's room, the full editorial desk: the Drawer of folios on
 * the left, the manuscript in the centre, and the Editorial Board (Cast,
 * Rubric, Marginalia, Apparatus, Versions) on the right. The Apparatus runs research
 * agents in the background, debounced on the draft.
 *
 * First-run onboarding lives at /dossier/create; dossier refinement at
 * /dossier/refine. This route owns the workspace and migrates the legacy
 * single-draft key into Folio I on first load.
 */
const DESK_HEADER_CSS = `
.desk-header { container: desk-header / inline-size; }
.desk-masthead-row {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  grid-template-areas: "drawer wordmark tools" "binder binder binder";
  align-items: center;
}
.desk-masthead-row > .desk-drawer-toggle {
  grid-area: drawer;
  margin-inline-start: .5rem;
}
.desk-letterhead {
  grid-area: wordmark;
  justify-self: center;
  padding-block: .3rem;
}
.desk-letterhead .desk-wordmark {
  display: block;
  font: 700 1.5rem/1 var(--font-display);
  letter-spacing: .06em;
  color: var(--color-ink);
  text-decoration: none;
}
.desk-masthead-tools {
  grid-area: tools;
  margin-inline-end: .5rem;
  padding-block: .25rem;
}
.desk-binder { grid-area: binder; min-width: 0; }
.desk-binder--unfiled [data-tab="brief"] { color: var(--color-vermilion); }
.desk-masthead-row[data-layout="compact"]:has(.desk-binder) {
  grid-template-columns: auto auto minmax(0, 1fr) auto;
  grid-template-areas: "drawer wordmark binder tools";
  column-gap: .5rem;
}
.desk-masthead-row[data-layout="compact"]:has(.desk-binder) .desk-letterhead {
  padding: 0;
}
.desk-masthead-row[data-layout="compact"]:has(.desk-binder) .desk-wordmark {
  font-size: 1rem;
}
.desk-masthead-row[data-layout="compact"]:has(.desk-binder) .desk-binder {
  align-self: stretch;
  display: grid;
}
.desk-masthead-row[data-layout="compact"]:has(.desk-binder) .folio-binder {
  border-block: 0;
  border-inline: 1px solid var(--color-paper-3);
}
@container desk-header (max-width: 40rem) {
  .desk-masthead-row[data-layout="compact"]:has(.desk-binder) {
    grid-template-columns: auto minmax(0, 1fr) auto;
    grid-template-areas: "drawer binder tools";
    column-gap: .125rem;
  }
  .desk-masthead-row[data-layout="compact"]:has(.desk-binder) .desk-letterhead {
    display: none;
  }
  .desk-masthead-row .desk-masthead-tools {
    margin-inline-end: .25rem;
    gap: .25rem;
    padding-block: 0;
  }
  .desk-masthead-row > .desk-drawer-toggle { margin-inline-start: .25rem; }
}
@container desk-header (max-width: 25rem) {
  .desk-masthead-row .desk-letterhead { display: none; }
  .desk-masthead-row[data-layout="compact"] .folio-binder__tab {
    padding-inline: .125rem;
    font-size: .75rem;
  }
  .desk-masthead-row .desk-drawer-toggle,
  .desk-masthead-row .desk-masthead-tools > .icon-btn {
    min-height: 2.75rem;
  }
}
@container desk-header (max-width: 19rem) {
  .desk-masthead-row[data-layout="compact"]:has(.desk-binder) {
    grid-template-areas: "drawer . tools" "binder binder binder";
  }
}
`;

export default component$(() => {
  useStyles$(DESK_HEADER_CSS);
  const deskHeaderLayout = useSignal(
    DEFAULT_EDITOR_VIEW_PREFERENCES.deskHeaderLayout,
  );
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(
    ({ cleanup }) => {
      const refresh = () => {
        deskHeaderLayout.value =
          loadEditorViewPreferences(localStorage).deskHeaderLayout;
      };
      refresh();
      const onStorage = (event: StorageEvent) => {
        if (event.key === EDITOR_VIEW_PREFERENCES_KEY || event.key === null)
          refresh();
      };
      window.addEventListener("storage", onStorage);
      cleanup(() => window.removeEventListener("storage", onStorage));
    },
    { strategy: "document-ready" },
  );
  const nav = useNavigate();
  const location = useLocation();
  const clientSig = useConvexClient();
  const auth = useAuth();
  // House sync uses browser storage and the authenticated client lifecycle.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    track(() => clientSig.value);
    track(() => auth.value);
    if (!hasAuthenticatedConvexIdentity(auth.value)) return;
    cleanup(
      startHouseSync(
        () =>
          hasAuthenticatedConvexIdentity(auth.value)
            ? (clientSig.value ?? null)
            : null,
        auth.value.user!.id,
      ),
    );
  });
  // Research searches through the account when there is one, and through
  // the writer's own keys when there is not.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track }) => {
    setBackgroundResearchSignedIn(
      hasAuthenticatedConvexIdentity(track(() => auth.value)),
    );
  });
  // Controls the shared AccountMenu (Editor's Office); external triggers such
  // as the ?auth=1 deep link and the local-only nudge flip this open.
  const accountOpen = useSignal(false);
  const manuscriptEditor = useSignal<NoSerialize<Editor>>();
  const supportingFolioId = useSignal<string | null>(null);
  const workspaceOpened = useSignal(false);
  const openingFolioId = useSignal<string | null>(null);
  /** The full workspace open (persistence, migration checks) has finished. */
  const workspaceSettled = useSignal(false);
  const briefEditionsFolioId = useSignal<string | null>(null);
  const migratingEditorialFolioId = useSignal<string | null>(null);
  const editorialMigrationStarted = useSignal(false);
  const folioSwitchRequest = useSignal(0);
  const sharedOpenGeneration = useSignal(0);
  const requestedNote = useSignal<ManuscriptNote>();
  const hasStory = useSignal(false);
  const hasSet = useSignal(false);
  const opensApparatus = location.url.searchParams.get("panel") === "citations";
  const opensVersionHistory =
    location.url.searchParams.get("panel") === "history";
  const store = useStore<LayoutStore>({
    rightPanel: opensApparatus
      ? "citations"
      : opensVersionHistory
        ? "history"
        : "personas",
    leftSidebarOpen: false,
    // Begin with the manuscript, not the entire editorial apparatus. The
    // board remains one click away and retains its unread badges.
    rightPanelOpen: opensVersionHistory || opensApparatus,
    panelsBeforeZen: null,
    // Arriving through the folder's Desk divider keeps the folder in view so
    // the leaf turn reads as one motion; a plain visit still opens in Zen.
    zenActive:
      !opensApparatus &&
      !opensVersionHistory &&
      !location.url.searchParams.has("folio"),
    filedOnArrival: null,
    hydrated: false,
    brief: null,
    dossierFolioId: null,
    dossierError: false,
    modelBrief: null,
    modelBriefFolioId: null,
    briefEditions: [],
    editorSeed: "",
    folios: [],
    activeFolioId: null,
    folioKey: 0,
    rightPanelWidth: 340,
    newFolioFormOpen: false,
    confirmNukeOpen: false,
    // Default true to avoid a flash before the meta flag loads.
    signInToastDismissed: true,
    sharedLixId: null,
    sharedRole: null,
    joiningShared: false,
    joinError: null,
    workspaceError: null,
    activity: panelActivity(),
  });
  // Start the dossier route's reads while the pointer is still on the way.
  const warmDossier$ = $(() => {
    warmDossierCreate(store.activeFolioId);
  });

  // Fast open: when the draft sheet's inline script has already read the
  // workspace, start rendering the editor at once. This task carries almost
  // no code, so it runs as soon as Qwik resumes; the full open below loads
  // persistence and migration code and settles the rest. Anything unusual
  // (a crash-mirror copy to recover, a shared link) takes the full path.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(
    () => {
      const boot = peekWorkspaceBoot();
      if (!boot || store.hydrated || boot.folios.length === 0) return;
      const params = new URLSearchParams(window.location.search);
      if (params.has("shared") || params.has("folio")) return;
      const folioId =
        boot.folios.find((folio) => folio.id === boot.activeFolioId)?.id ??
        boot.folios[0].id;
      if (folioId !== boot.folioId || readCrashMirror(folioId) !== null) return;
      performance.mark("twyne:workspace-fast-open");
      store.folios = boot.folios;
      store.activeFolioId = folioId;
      openingFolioId.value = folioId;
      store.editorSeed = boot.html;
      store.hydrated = true;
    },
    { strategy: "document-ready" },
  );

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(
    ({ cleanup }) => {
      const lastWordCounts = new Map<string, number>();
      const editedFolios = new Set<string>();
      let disposed = false;
      cleanup(() => {
        disposed = true;
      });
      // Download the editing engine concurrently with local workspace recovery.
      // The editor reports an import failure when it actually needs the engine.
      performance.mark("twyne:workspace-task-start");
      void loadEditorRuntime().catch(() => undefined);

      (async () => {
        try {
          // The draft sheet's inline script has usually read these already.
          const boot = takeWorkspaceBoot();
          const [folios, activeFolioId] = boot
            ? [boot.folios, boot.activeFolioId]
            : await Promise.all([
                loadFoliosFromIdb(),
                loadActiveFolioIdFromIdb(),
              ]);
          if (disposed) return;
          const requestedSharedId = new URLSearchParams(
            window.location.search,
          ).get("shared");
          const requestedFolio =
            !requestedSharedId &&
            new URLSearchParams(window.location.search).get("folio");
          if (
            requestedFolio &&
            !folios.some((folio) => folio.id === requestedFolio)
          ) {
            await nav("/house/");
            return;
          }
          const legacyBrief = folios.length === 0 ? loadProjectBrief() : null;

          // No dossier yet → the writer belongs in onboarding first.
          if (!legacyBrief && folios.length === 0 && !requestedSharedId) {
            warmDossierCreate(null);
            void nav("/dossier/create/");
            return;
          }

          // Migration: old storage had a single draft. If we have a brief but no
          // folios, create a Folio I from the legacy draft key.
          if (legacyBrief && folios.length === 0) {
            const legacyDraft = loadLegacyDraftHtml();
            const draftFolio: Folio = {
              id: crypto.randomUUID(),
              name: legacyBrief.answers.workingTitle || "Current draft",
              type: "draft",
              createdAt: legacyBrief.completedAt,
              updatedAt: Date.now(),
            };
            await saveFoliosToIdb([draftFolio]);
            await saveFolioContentToIdb(draftFolio.id, legacyDraft);
            await saveActiveFolioIdToIdb(draftFolio.id);
            store.folios = [draftFolio];
            store.activeFolioId = draftFolio.id;
            markDirty();
          } else if (folios.length > 0) {
            store.folios = folios;
            store.activeFolioId =
              (requestedFolio ||
                folios.find((folio) => folio.id === activeFolioId)?.id) ??
              folios[0].id;
          }

          const folioId = store.activeFolioId;
          const recovered =
            !!folioId && (await recoverFolioContentFromCrashMirror(folioId));
          if (recovered) markDirty(["folioContent"], folioId);
          const content = !folioId
            ? ""
            : !recovered && boot?.folioId === folioId
              ? boot.html
              : await readFolioContentForEditing(folioId);
          // A boot-cache seed must still be checked against storage, so a
          // stale cache cannot be saved back over a newer stored copy.
          if (folioId && !recovered && boot?.folioId === folioId)
            void rememberEditorFolioRevision(folioId, boot.html);
          if (disposed) return;
          if (requestedFolio && requestedFolio !== activeFolioId)
            await saveActiveFolioIdToIdb(requestedFolio);
          openingFolioId.value = folioId;
          if (
            folioId &&
            canClaimLegacyEditorialArtifacts(
              store.folios.map((folio) => folio.id),
              folioId,
            )
          ) {
            migratingEditorialFolioId.value = folioId;
          }
          performance.mark("twyne:workspace-read");
          store.editorSeed = content;
          store.hydrated = true;
          store.filedOnArrival = takeDossierFiledForDesk();
          // Folios filed before names and titles were linked: a stand-in
          // name takes its dossier's working title.
          void (async () => {
            const renamed = await Promise.all(
              store.folios.map(async (folio) => {
                if (!isPlaceholderFolioName(folio.name)) return folio;
                const title = briefTitleFromFolioName(
                  (await loadProjectBriefForFolio(folio.id))?.answers
                    .workingTitle,
                );
                return title ? { ...folio, name: title } : folio;
              }),
            );
            if (renamed.some((folio, i) => folio !== store.folios[i])) {
              store.folios = renamed;
              await saveFoliosToIdb(renamed);
              markDirty(["folios"]);
            }
          })();
          if (store.filedOnArrival)
            setTimeout(() => {
              store.filedOnArrival = null;
            }, DOSSIER_FILED_FEEDBACK_MS + 420);

          const openedFolio = store.folios.find(
            (folio) => folio.id === store.activeFolioId,
          );
          if (openedFolio) {
            lastWordCounts.set(openedFolio.id, countDraftWords(content));
            void captureProductEvent("folio_opened", {
              source: "editor",
              folio_type: openedFolio.type,
            });
          }

          // Surface the local-only sign-in nudge unless it was dismissed before.
          const dismissed = await loadMetaFromIdb<boolean>(
            "signin-toast-dismissed",
          ).catch((error) => {
            reportApplicationDiagnostic("twyne:editor:signin-nudge", error);
            return true;
          });
          if (disposed) return;
          store.signInToastDismissed = dismissed === true;

          // Arriving from the landing "Sign in" link → open the auth panel.
          if (new URLSearchParams(window.location.search).get("auth") === "1") {
            accountOpen.value = true;
          }
          workspaceSettled.value = true;
        } catch (err) {
          if (disposed) return;
          workspaceSettled.value = true;
          discardDraftSheet();
          reportApplicationDiagnostic("twyne:editor:open-workspace", err, {
            operation: "open-workspace",
          });
          store.workspaceError = normalizeApplicationError(err, {
            source: "application",
            metadata: { operation: "open-workspace" },
          });
        }
      })();

      // ── Coalesced local persistence ────────────────────────────────────
      // `twyne:content` already arrives coalesced from the editor, so this only
      // needs to absorb bursts from non-typing sources (folio metadata edits)
      // and to force a flush when the tab is hidden so a quick close never
      // drops the tail.
      //
      // Only lifecycle departures write the synchronous crash mirror.
      // Folio-scoped IndexedDB remains the store of record during typing.
      const LOCAL_PERSIST_DEBOUNCE_MS = 400;
      let localPersistTimer: number | null = null;
      let pendingDraftHtml: string | null = null;
      let pendingDraftFolioId: string | null = null;
      let folioArrayDirty = false;
      let pageLeaving = false;
      const unacknowledgedDrafts = new Map<string, string>();

      const flushLocalPersist = (leaving = false) => {
        localPersistTimer = null;
        // A timer may already have started the IDB write and cleared pending.
        // Keep that draft recoverable until its own acknowledgement arrives.
        if (leaving) {
          for (const [folioId, html] of unacknowledgedDrafts) {
            if (folioId === store.activeFolioId) continue;
            writeCrashMirror(folioId, html);
          }
          // The legacy emergency slot contains one folio. A save from a folio
          // opened earlier must never displace the manuscript being left now.
          const activeHtml =
            store.activeFolioId &&
            unacknowledgedDrafts.get(store.activeFolioId);
          if (
            store.activeFolioId &&
            activeHtml !== undefined &&
            activeHtml !== null
          ) {
            writeCrashMirror(store.activeFolioId, activeHtml);
          }
        }
        if (pendingDraftHtml !== null && pendingDraftFolioId !== null) {
          const [html, folioId] = [pendingDraftHtml, pendingDraftFolioId];
          pendingDraftHtml = null;
          pendingDraftFolioId = null;
          // On the way out the IndexedDB write may not get to commit, so leave a
          // synchronous copy behind first. During normal typing this is skipped.
          // Guarded: refused if another tab or sync stored a newer copy than
          // the one this editor is showing.
          void saveFolioContentToIdb(folioId, html, { guard: true })
            .then(() => {
              if (unacknowledgedDrafts.get(folioId) === html) {
                unacknowledgedDrafts.delete(folioId);
              }
              clearCrashMirror(folioId, html);
              void usageLedger
                .recordWritingActivity({ folioId })
                .catch(() => undefined);
              void createRevisionSnapshot({
                folioId,
                html,
                source: "automatic",
              });
              // "Saved Xs ago" means on disk, so stamp it only once IDB commits.
              window.dispatchEvent(
                new CustomEvent("twyne:draft-saved", { detail: { folioId } }),
              );
            })
            .catch((error) => {
              if (error instanceof StaleFolioWriteError) {
                // Keep this tab's words, then reload the newer stored copy
                // instead of writing an old manuscript over it.
                void keepAndReloadStaleDraft(folioId, html);
                return;
              }
              reportApplicationDiagnostic("twyne:editor:save-draft", error, {
                operation: "save-draft",
              });
            });
        }
        if (folioArrayDirty) {
          folioArrayDirty = false;
          void saveFoliosToIdb(store.folios);
        }
      };

      /** Snapshot text this tab is about to drop, then reload from storage. */
      const keepAndReloadStaleDraft = async (folioId: string, html: string) => {
        unacknowledgedDrafts.delete(folioId);
        clearCrashMirror(folioId, html);
        try {
          await createRevisionSnapshot({
            folioId,
            html,
            label: "Unsaved edits from a tab that fell behind",
            source: "sync",
            force: true,
          });
        } catch (error) {
          // Without the snapshot, the words survive only in the crash mirror.
          writeCrashMirror(folioId, html);
          reportApplicationDiagnostic("twyne:editor:stale-draft", error, {
            operation: "stale-draft",
          });
        }
        window.dispatchEvent(
          new CustomEvent("twyne:remote-sync", {
            detail: {
              reason: "other-tab",
              sections: ["folioContent"],
              folioContent: [folioId],
              briefs: [],
            },
          }),
        );
      };

      const scheduleLocalPersist = () => {
        if (localPersistTimer !== null) return;
        localPersistTimer = window.setTimeout(
          flushLocalPersist,
          LOCAL_PERSIST_DEBOUNCE_MS,
        );
      };

      const flushLocalPersistNow = (leaving = false) => {
        if (localPersistTimer !== null) {
          window.clearTimeout(localPersistTimer);
          localPersistTimer = null;
        }
        flushLocalPersist(leaving);
      };
      const flushManuscript = () => queueMicrotask(flushLocalPersistNow);
      window.addEventListener("twyne:flush-manuscript", flushManuscript);
      cleanup(() =>
        window.removeEventListener("twyne:flush-manuscript", flushManuscript),
      );

      const cancelStaleVisualSave = (event: Event) => {
        const { folioId } = (event as CustomEvent<{ folioId: string }>).detail;
        unacknowledgedDrafts.delete(folioId);
        clearCrashMirror(folioId);
        if (pendingDraftFolioId !== folioId) return;
        if (localPersistTimer !== null) window.clearTimeout(localPersistTimer);
        localPersistTimer = null;
        pendingDraftHtml = null;
        pendingDraftFolioId = null;
      };
      const sourceCommitted = (event: Event) => {
        const { folioId } = (event as CustomEvent<{ folioId: string }>).detail;
        markDirty(["folioContent"], folioId);
      };
      window.addEventListener("twyne:typst-applying", cancelStaleVisualSave);
      window.addEventListener("twyne:typst-source-committed", sourceCommitted);
      /** Copy a pending (not yet stored) draft into revision history. */
      const snapshotPendingDraft = (folioId: string, label: string) => {
        if (pendingDraftFolioId !== folioId || pendingDraftHtml === null)
          return;
        void createRevisionSnapshot({
          folioId,
          html: pendingDraftHtml,
          label,
          source: "sync",
          force: true,
        }).catch((error) =>
          reportApplicationDiagnostic("twyne:editor:snapshot-pending", error, {
            operation: "snapshot-pending",
          }),
        );
      };
      const remoteSaved = (event: Event) => {
        const detail = (event as CustomEvent<FolioContentSavedDetail>).detail;
        if (detail.origin === "remote") {
          snapshotPendingDraft(
            detail.folioId,
            "Unsaved edits replaced by a synced copy",
          );
          cancelStaleVisualSave(event);
        }
      };
      window.addEventListener(FOLIO_CONTENT_SAVED, remoteSaved);
      // Another tab wrote a manuscript. If it is the one open here, keep any
      // pending words from this tab and reload, rather than letting this
      // tab's next keystroke save its older copy over the newer one.
      startFolioContentChannel();
      const otherTabSaved = (event: Event) => {
        const { folioId } = (event as CustomEvent<FolioContentExternalDetail>)
          .detail;
        if (folioId !== store.activeFolioId) return;
        snapshotPendingDraft(folioId, "Unsaved edits from this tab");
        cancelStaleVisualSave(
          new CustomEvent("twyne:folio-content-external", {
            detail: { folioId },
          }),
        );
        window.dispatchEvent(
          new CustomEvent("twyne:remote-sync", {
            detail: {
              reason: "other-tab",
              sections: ["folioContent"],
              folioContent: [folioId],
              briefs: [],
            },
          }),
        );
      };
      window.addEventListener(FOLIO_CONTENT_EXTERNAL, otherTabSaved);
      cleanup(() =>
        window.removeEventListener(FOLIO_CONTENT_EXTERNAL, otherTabSaved),
      );
      cleanup(() => {
        window.removeEventListener(
          "twyne:typst-applying",
          cancelStaleVisualSave,
        );
        window.removeEventListener(FOLIO_CONTENT_SAVED, remoteSaved);
        window.removeEventListener(
          "twyne:typst-source-committed",
          sourceCommitted,
        );
      });

      const onLocalPersistPageHide = () => {
        // pagehide can precede visibilitychange during a same-tab navigation.
        // Keep departure explicit so a later editor listener cannot schedule a
        // new debounce after this route listener has already flushed.
        pageLeaving = true;
        flushLocalPersistNow(true);
      };
      const onLocalPersistPageShow = () => {
        pageLeaving = false;
      };
      const onLocalPersistVisibility = () => {
        if (document.visibilityState === "hidden") flushLocalPersistNow(true);
      };

      // ── Save editor content to the active folio ──
      const contentHandler = (e: Event) => {
        const { html, wordCount: currentWordCount } = (
          e as CustomEvent<DraftContentDetail>
        ).detail;
        if (store.activeFolioId) {
          const folioId = store.activeFolioId;
          const previousWordCount =
            lastWordCounts.get(folioId) ?? currentWordCount;

          if (!editedFolios.has(folioId)) {
            editedFolios.add(folioId);
            void captureProductEvent("draft_milestone_reached", {
              milestone: "first_edit",
              word_count_bucket: wordCountBucket(currentWordCount),
            });
          }
          for (const milestone of crossedDraftMilestones(
            previousWordCount,
            currentWordCount,
          )) {
            if (milestone === "first_edit") continue;
            void captureProductEvent("draft_milestone_reached", {
              milestone,
              word_count_bucket: wordCountBucket(currentWordCount),
            });
          }
          lastWordCounts.set(folioId, currentWordCount);

          const idx = store.folios.findIndex((f) => f.id === folioId);
          if (idx >= 0) {
            store.folios[idx].updatedAt = Date.now();
            folioArrayDirty = true;
          }
          pendingDraftHtml = html;
          pendingDraftFolioId = folioId;
          unacknowledgedDrafts.set(folioId, html);
          // When the editor flushes its derive because the page is going away,
          // there is no later tick to coalesce into, so write it out now.
          if (pageLeaving || document.visibilityState === "hidden") {
            flushLocalPersistNow(true);
          } else {
            scheduleLocalPersist();
          }
          markDirty(["folioContent", "folios"], folioId);
        }
      };
      window.addEventListener("twyne:content", contentHandler);
      cleanup(() =>
        window.removeEventListener("twyne:content", contentHandler),
      );

      // A hidden tab is a reliable cue that the writer is leaving. Flush the
      // pending draft synchronously instead of waiting on the coalesce window.
      window.addEventListener("pagehide", onLocalPersistPageHide);
      window.addEventListener("pageshow", onLocalPersistPageShow);
      document.addEventListener("visibilitychange", onLocalPersistVisibility);
      cleanup(() => {
        window.removeEventListener("pagehide", onLocalPersistPageHide);
        window.removeEventListener("pageshow", onLocalPersistPageShow);
        document.removeEventListener(
          "visibilitychange",
          onLocalPersistVisibility,
        );
        if (localPersistTimer !== null) {
          window.clearTimeout(localPersistTimer);
          localPersistTimer = null;
        }
      });

      const loadFolioHandler = (e: Event) => {
        if (!store.activeFolioId) return;
        const html = (e as CustomEvent).detail as string;
        lastWordCounts.set(store.activeFolioId, countDraftWords(html));
      };
      window.addEventListener("twyne:load-folio", loadFolioHandler);
      cleanup(() =>
        window.removeEventListener("twyne:load-folio", loadFolioHandler),
      );

      // ── Persist layout (width, margin, running header, page numbers) ──
      const layoutHandler = (e: Event) => {
        if (store.sharedRole === "commenter") return;
        const next = (e as CustomEvent).detail;
        if (!next || !store.activeFolioId) return;
        const idx = store.folios.findIndex((f) => f.id === store.activeFolioId);
        if (idx < 0) return;
        store.folios[idx] = {
          ...store.folios[idx],
          layout: next,
          updatedAt: Date.now(),
        };
        folioArrayDirty = true;
        scheduleLocalPersist();
        markDirty(["folios"]);
      };
      window.addEventListener("twyne:layout", layoutHandler);
      cleanup(() => window.removeEventListener("twyne:layout", layoutHandler));

      // ── Persist editable running header / footer text ──
      const headerHandler = (e: Event) => {
        if (store.sharedRole === "commenter") return;
        const text = (e as CustomEvent).detail as string;
        if (!store.activeFolioId) return;
        const idx = store.folios.findIndex((f) => f.id === store.activeFolioId);
        if (idx < 0) return;
        store.folios[idx] = {
          ...store.folios[idx],
          header: text,
          updatedAt: Date.now(),
        };
        folioArrayDirty = true;
        scheduleLocalPersist();
        markDirty(["folios"]);
      };
      const footerHandler = (e: Event) => {
        if (store.sharedRole === "commenter") return;
        const text = (e as CustomEvent).detail as string;
        if (!store.activeFolioId) return;
        const idx = store.folios.findIndex((f) => f.id === store.activeFolioId);
        if (idx < 0) return;
        store.folios[idx] = {
          ...store.folios[idx],
          footer: text,
          updatedAt: Date.now(),
        };
        folioArrayDirty = true;
        scheduleLocalPersist();
        markDirty(["folios"]);
      };
      window.addEventListener("twyne:header", headerHandler);
      window.addEventListener("twyne:footer", footerHandler);
      cleanup(() => window.removeEventListener("twyne:header", headerHandler));
      cleanup(() => window.removeEventListener("twyne:footer", footerHandler));

      // A margin tool opened from the board needs the margin the board covers.
      const inFlowOpenHandler = () => {
        store.rightPanelOpen = false;
        setVisiblePanel(null);
      };
      window.addEventListener(IN_FLOW_OPEN_EVENT, inFlowOpenHandler);
      cleanup(() =>
        window.removeEventListener(IN_FLOW_OPEN_EVENT, inFlowOpenHandler),
      );

      // Zen mode: collapse both side panels to give the manuscript the full
      // width, and put them back the way they were on exit.
      const zenModeHandler = (e: Event) => {
        const detail = (e as CustomEvent<{ on?: boolean; source?: string }>)
          .detail;
        const on = !!detail?.on;
        // Manual/device preferences own the layout. Flow never shifts the caret.
        if (detail?.source === "flow") return;
        store.zenActive = on;
        if (on) {
          if (store.panelsBeforeZen) return;
          store.panelsBeforeZen = {
            left: store.leftSidebarOpen,
            right: store.rightPanelOpen,
          };
          store.leftSidebarOpen = false;
          store.rightPanelOpen = false;
        } else if (store.panelsBeforeZen) {
          store.leftSidebarOpen = store.panelsBeforeZen.left;
          store.rightPanelOpen = store.panelsBeforeZen.right;
          store.panelsBeforeZen = null;
        }
      };
      window.addEventListener("twyne:zen-mode", zenModeHandler);
      cleanup(() =>
        window.removeEventListener("twyne:zen-mode", zenModeHandler),
      );

      // A working title filed in the dossier renames its folio.
      const folioRenamed = (e: Event) => {
        const { folioId, name } = (
          e as CustomEvent<{ folioId: string; name: string }>
        ).detail;
        store.folios = store.folios.map((folio) =>
          folio.id === folioId ? { ...folio, name } : folio,
        );
      };
      window.addEventListener(FOLIO_RENAMED_EVENT, folioRenamed);
      cleanup(() =>
        window.removeEventListener(FOLIO_RENAMED_EVENT, folioRenamed),
      );

      // The Drawer still undocks when the viewport is narrow. The Editorial
      // Board is now an overlay with its own mobile layout, so it no longer
      // needs to be closed just to preserve the manuscript measure.
      const onWindowResize = () => {
        const max = maxRightPanelWidth(store.leftSidebarOpen);
        if (store.rightPanelWidth > max) store.rightPanelWidth = max;

        // On a phone there is no room to dock anything: both rails together
        // reserved 548px of a 390px screen, leaving the manuscript 122px. Undock
        // them instead of rendering a column too narrow to write in. This runs
        // on mount too, so the editor opens usable rather than opening wrong and
        // waiting for a resize that never comes.
        if (!fitsDockedPanel(store.leftSidebarOpen)) {
          if (store.leftSidebarOpen) store.leftSidebarOpen = false;
        }
      };
      window.addEventListener("resize", onWindowResize);
      onWindowResize();
      cleanup(() => window.removeEventListener("resize", onWindowResize));

      const onDraftContent = (e: Event) => {
        // `text` arrives with blocks already separated by a blank line, which is
        // exactly what the room's paragraph splitter wants. Research wants it
        // flattened. Both used to be reconstructed from `html` by ~15 chained
        // regexes, each allocating another copy of the whole manuscript.
        const { text } = (e as CustomEvent<DraftContentDetail>).detail;
        backgroundDraftChanged(text);
      };
      window.addEventListener("twyne:content", onDraftContent);
      const onVoicePanel = (event: Event) => {
        const detail = (
          event as CustomEvent<{ target: string; handled: boolean }>
        ).detail;
        const panel = (
          {
            room: "personas",
            comments: "comments",
            research: "citations",
            story: "story",
          } as const
        )[detail.target as "room" | "comments" | "research" | "story"];
        if (panel) {
          store.rightPanel = panel;
          store.rightPanelOpen = true;
          detail.handled = true;
        }
        if (detail.target === "dossier") {
          store.leftSidebarOpen = true;
          detail.handled = true;
        }
      };
      window.addEventListener("twyne:voice-open-panel", onVoicePanel);
      cleanup(() =>
        window.removeEventListener("twyne:voice-open-panel", onVoicePanel),
      );

      // When the writer replies to an editor's note from the inline modal, the
      // Cast panel handles the thread. Reveal it so they see the reply land.
      const onPersonaReply = () => {
        store.rightPanel = "personas";
        store.rightPanelOpen = true;
        setVisiblePanel("personas");
      };
      window.addEventListener("twyne:persona-reply", onPersonaReply);

      const onShowNote = (event: Event) => {
        store.rightPanel = "citations";
        store.rightPanelOpen = true;
        setVisiblePanel("citations");
        requestedNote.value = {
          ...(event as CustomEvent<ManuscriptNote>).detail,
        };
      };
      window.addEventListener(SHOW_APPARATUS_NOTE, onShowNote);
      cleanup(() => window.removeEventListener(SHOW_APPARATUS_NOTE, onShowNote));

      // A margin card's expand button: show its full thread on the board.
      const onOpenFullThread = (event: Event) => {
        const { kind } = (event as CustomEvent<OpenFullThreadDetail>).detail;
        store.rightPanel = kind === "comment" ? "comments" : "personas";
        store.rightPanelOpen = true;
        setVisiblePanel(store.rightPanel);
      };
      window.addEventListener(OPEN_FULL_THREAD_EVENT, onOpenFullThread);

      // ── Unread counts on the board tabs ──
      const stopActivity = startPanelActivity();
      setVisiblePanel(store.rightPanelOpen ? store.rightPanel : null);
      const onActivity = (e: Event) => {
        store.activity = (e as CustomEvent).detail as ActivityCounts;
      };
      window.addEventListener("twyne:panel-activity", onActivity);

      const onRemoteSync = async (event: Event) => {
        const detail = (event as CustomEvent).detail as
          | { folioContent?: string[] }
          | undefined;
        const previousFolioId = store.activeFolioId;
        const folioKey = store.folioKey;
        const isCurrent = () =>
          !disposed &&
          store.activeFolioId === previousFolioId &&
          store.folioKey === folioKey;
        const [folios, storedActive] = await Promise.all([
          loadFoliosFromIdb(),
          loadActiveFolioIdFromIdb(),
        ]);
        if (!isCurrent()) return;
        const activeFolioId = folios.some(
          (folio) => folio.id === store.activeFolioId,
        )
          ? store.activeFolioId
          : storedActive && folios.some((folio) => folio.id === storedActive)
            ? storedActive
            : (folios[0]?.id ?? null);
        // Another tab or device edited something else: keep this editor, its
        // cursor and its undo history, and refresh only the folio list.
        if (
          detail?.folioContent &&
          activeFolioId === store.activeFolioId &&
          activeFolioId &&
          !detail.folioContent.includes(activeFolioId)
        ) {
          store.folios = folios;
          store.activity = panelActivity();
          return;
        }
        // Seed through the editor reader so the revision it shows is known.
        const content = activeFolioId
          ? await readFolioContentForEditing(activeFolioId)
          : "";
        if (!isCurrent()) return;
        store.folios = folios;
        store.activeFolioId = activeFolioId;
        store.editorSeed = content;
        store.folioKey += 1;
        store.activity = panelActivity();
        window.dispatchEvent(
          new CustomEvent("twyne:load-folio", { detail: content }),
        );
      };
      window.addEventListener("twyne:remote-sync", onRemoteSync);

      cleanup(() => {
        stopActivity();
        window.removeEventListener("twyne:panel-activity", onActivity);
        window.removeEventListener("twyne:content", onDraftContent);
        window.removeEventListener("twyne:persona-reply", onPersonaReply);
        window.removeEventListener(OPEN_FULL_THREAD_EVENT, onOpenFullThread);
        window.removeEventListener("twyne:remote-sync", onRemoteSync);
      });
    },
    { strategy: "document-ready" },
  );

  // A shared link must survive both first-use onboarding and the asynchronous
  // auth bootstrap. Tracking the signed-in user resumes the join as soon as
  // authentication completes instead of requiring a reload.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(async ({ track, cleanup }) => {
    const hydrated = track(() => store.hydrated);
    const authenticated = track(() =>
      hasAuthenticatedConvexIdentity(auth.value),
    );
    const client = track(() => clientSig.value);
    const sharedId = new URLSearchParams(window.location.search).get("shared");
    if (
      !hydrated ||
      !sharedId ||
      store.sharedLixId === sharedId ||
      store.joiningShared
    ) {
      return;
    }
    if (!authenticated || !client) {
      accountOpen.value = true;
      return;
    }

    store.joiningShared = true;
    store.joinError = null;
    const folioKey = store.folioKey;
    const initialFolioId = store.activeFolioId;
    let cancelled = false;
    cleanup(() => {
      cancelled = true;
    });
    const isCurrent = () =>
      !cancelled &&
      store.folioKey === folioKey &&
      store.activeFolioId === initialFolioId &&
      clientSig.value === client &&
      hasAuthenticatedConvexIdentity(auth.value);
    try {
      try {
        await client.mutation(api.collaboration.acceptInvitation, {
          lixId: sharedId,
        });
      } catch {
        // Reopening an already-accepted link is valid. The role lookup below
        // distinguishes that case from an invitation the writer cannot use.
      }
      const meta = await client.query(api.collaboration.getSharedLixMeta, {
        lixId: sharedId,
      });
      if (!isCurrent()) return;
      if (!meta) {
        store.joinError = createAppError("PERMISSION_DENIED", {
          source: "convex",
          metadata: { operation: "join-shared-document" },
        });
        return;
      }
      const { joinSharedLix } = await import("../../utils/collaboration");
      const joined = await joinSharedLix(client, sharedId, { isCurrent });
      if (!joined || !isCurrent()) return;
      store.sharedLixId = sharedId;
      store.sharedRole = meta.role;
      store.activeFolioId = meta.folioId;
      store.editorSeed = joined.html;
    } catch (err) {
      reportApplicationDiagnostic("twyne:editor:join-shared-document", err, {
        operation: "join-shared-document",
      });
      store.joinError = normalizeApplicationError(err, {
        source: "convex",
        metadata: { operation: "join-shared-document" },
      });
    } finally {
      store.joiningShared = false;
    }
  });

  // Let the manuscript paint before loading the supporting workspace.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    const editor = track(() => manuscriptEditor.value);
    const folioId = track(() => store.activeFolioId);
    // Migration ownership is decided by the full workspace open.
    const settled = track(() => workspaceSettled.value);
    supportingFolioId.value = null;
    if (!editor || !folioId || !settled) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const frame = requestAnimationFrame(() => {
      timer = setTimeout(() => {
        if (
          cancelled ||
          store.activeFolioId !== folioId ||
          manuscriptEditor.value !== editor
        )
          return;
        supportingFolioId.value = folioId;
        workspaceOpened.value = true;
        const legacyOwner = migratingEditorialFolioId.value;
        if (legacyOwner && !editorialMigrationStarted.value) {
          editorialMigrationStarted.value = true;
          void migrateLegacyEditorialArtifacts(legacyOwner, true)
            .catch((error) =>
              reportApplicationDiagnostic(
                "twyne:editor:migrate-editorial-artifacts",
                error,
              ),
            )
            .finally(() => {
              migratingEditorialFolioId.value = null;
            });
        }
      }, 0);
    });
    cleanup(() => {
      cancelled = true;
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    });
  });

  // The folder belongs to the selected folio even while the writing engine is
  // opening. A slow manuscript must not hold up a return to the brief.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    const folioId = track(() => store.activeFolioId);
    const settled = track(() => workspaceSettled.value);
    // An import into the piece already open brings its own brief.
    track(() => store.folioKey);
    if (!folioId || !settled) return;
    let disposed = false;
    let generation = 0;
    let editionsGeneration = 0;
    const refresh = async () => {
      const token = ++generation;
      const isCurrent = () =>
        !disposed && token === generation && store.activeFolioId === folioId;
      try {
        let brief = await loadProjectBriefForFolio(folioId);
        if (!brief && openingFolioId.value === folioId) {
          const legacyBrief = loadProjectBrief();
          if (
            legacyBrief &&
            (await loadAllBriefsFromIdb()).length === 0 &&
            isCurrent()
          ) {
            await saveProjectBriefForFolio(folioId, legacyBrief);
            brief = legacyBrief;
          }
        }
        if (!isCurrent()) return;
        store.brief = brief;
        store.dossierFolioId = folioId;
        store.dossierError = false;
      } catch (error) {
        reportApplicationDiagnostic("twyne:editor:load-dossier", error);
        if (isCurrent()) {
          if (store.dossierFolioId !== folioId) store.brief = null;
          store.dossierFolioId = folioId;
          store.dossierError = true;
        }
      }
    };
    const refreshEditions = () => {
      const token = ++editionsGeneration;
      void loadBriefEditions(folioId)
        .then((editions) => {
          if (
            !disposed &&
            token === editionsGeneration &&
            store.activeFolioId === folioId
          ) {
            store.briefEditions = editions;
            briefEditionsFolioId.value = folioId;
          }
        })
        .catch((error) =>
          reportApplicationDiagnostic("twyne:editor:load-brief-history", error),
        );
    };
    const refreshDossier = () => {
      void refresh();
      refreshEditions();
    };
    const onRemoteSync = (event: Event) => {
      const detail = (event as CustomEvent<{ briefs?: string[] }>).detail;
      if (!detail?.briefs || detail.briefs.includes(folioId)) refreshDossier();
    };
    refreshDossier();
    window.addEventListener("twyne:dossier-amended", refreshDossier);
    window.addEventListener("twyne:remote-sync", onRemoteSync);
    cleanup(() => {
      disposed = true;
      window.removeEventListener("twyne:dossier-amended", refreshDossier);
      window.removeEventListener("twyne:remote-sync", onRemoteSync);
    });
  }, { strategy: "document-ready" });

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    const folioId = track(() => store.activeFolioId);
    const supporting = track(() => supportingFolioId.value);
    const dossierFolioId = track(() => store.dossierFolioId);
    const brief = track(() => store.brief);
    if (!folioId || supporting !== folioId || dossierFolioId !== folioId)
      return;
    let disposed = false;
    let generation = 0;
    const refresh = async () => {
      const token = ++generation;
      const value = await loadModelBriefForFolio(folioId, brief).catch(
        (error) => {
          reportApplicationDiagnostic("twyne:editor:load-model-brief", error);
          return brief;
        },
      );
      if (
        !disposed &&
        token === generation &&
        store.activeFolioId === folioId
      ) {
        store.modelBrief = value;
        store.modelBriefFolioId = folioId;
      }
    };
    void refresh();
    window.addEventListener(HOUSE_CHANGED_EVENT, refresh);
    cleanup(() => {
      disposed = true;
      window.removeEventListener(HOUSE_CHANGED_EVENT, refresh);
    });
  });

  // Review is owned by the workspace, so closing the board cannot stop it.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(
    ({ track, cleanup }) => {
      const hydrated = track(() => store.hydrated);
      const folioId = track(() => store.activeFolioId);
      const supporting = track(() => supportingFolioId.value);
      const dossierFolioId = track(() => store.dossierFolioId);
      const client = track(() => clientSig.value);
      track(() => auth.value.user);
      track(() => store.brief);
      if (
        hydrated &&
        folioId &&
        supporting === folioId &&
        dossierFolioId === folioId
      )
        cleanup(startLiveReview(client ?? null, folioId));
    },
    // Live review waits for the manuscript's supporting tools; loading its
    // grading code at resume would compete with opening the editor.
    { strategy: "document-idle" },
  );

  // Each folio owns its own research and editorial-room process. Tracking the
  // active id stops the previous room before opening the next one, including
  // ordinary drawer switches that do not navigate away from /editor.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(async ({ track, cleanup }) => {
    const hydrated = track(() => store.hydrated);
    const folioId = track(() => store.activeFolioId);
    const supporting = track(() => supportingFolioId.value);
    const brief = track(() => store.modelBrief);
    const contextFolioId = track(() => store.modelBriefFolioId);
    const migrating = track(() => migratingEditorialFolioId.value);
    if (
      !hydrated ||
      !folioId ||
      supporting !== folioId ||
      contextFolioId !== folioId ||
      migrating === folioId
    )
      return;

    let cancelled = false;
    cleanup(() => {
      cancelled = true;
      stopBackgroundWork();
    });

    const client = clientSig.value;
    const data = await Promise.all([
      loadPersonasFromIdb(),
      loadRoomSettingsLocally(),
      loadFolioContentFromIdb(folioId),
      loadMetaFromIdb<string>(roomReadKey(folioId)),
      loadPersonaNotesLocally(folioId),
      loadBackgroundWork(),
    ]).catch((error) => {
      reportApplicationDiagnostic("twyne:editor:load-editorial-room", error);
      return null;
    });
    if (!data || cancelled || store.activeFolioId !== folioId) return;
    const [custom, roomSettings, seed, roomRead, roomNotes, workers] = data;
    const {
      research: { startBackgroundResearch, kickBackgroundResearch },
      room: { startBackgroundRoom },
    } = workers;
    const savedText = paragraphTextFromHtml(seed);
    const currentText = manuscriptEditor.value?.getText() ?? savedText;

    // Direct BYOK, model-search, and MCP research do not require a hosted
    // Convex client. The watcher is therefore scoped for every folio; only
    // the hosted provider itself depends on `client`.
    startBackgroundResearch({ client: client ?? null, brief, folioId });
    const plain = currentText.replace(/\s+/g, " ").trim();
    if (plain.length > 40) kickBackgroundResearch(plain);
    startBackgroundRoom({
      client,
      brief,
      folioId,
      personas: custom && custom.length > 0 ? custom : DEFAULT_PERSONAS,
      enabled: roomSettings.backgroundRoom !== false,
      // Resume from what the room actually read. A folio it has never read
      // (no record, no notes) starts empty, so the editors read the draft on
      // their own; one with notes from before this record existed counts as
      // read, so reopening it is quiet.
      baselineText: roomRead ?? (roomNotes.length > 0 ? savedText : ""),
      currentText,
    });
  });

  // Leaving shared mode by any route (switching, creating or importing a
  // folio, or unsharing) closes the synced copy so its folio reads from the
  // local store again and the relay stops polling.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    const lixId = track(() => store.sharedLixId);
    if (!lixId) return;
    cleanup(() => {
      void import("../../utils/collaboration")
        .then(({ leaveSharedLix }) => leaveSharedLix(lixId))
        .catch((error) =>
          reportApplicationDiagnostic("twyne:editor:leave-share", error, {
            operation: "leave-shared-document",
          }),
        );
    });
  });

  const activateFolio = $(async (folio: Folio) => {
    const request = ++folioSwitchRequest.value;
    const previousFolioId = store.activeFolioId;
    if (previousFolioId === folio.id) return;
    const previousKey = store.folioKey;
    let content: string;
    try {
      if (await recoverFolioContentFromCrashMirror(folio.id)) {
        markDirty(["folioContent"], folio.id);
      }
      content = await readFolioContentForEditing(folio.id);
    } catch (error) {
      if (request === folioSwitchRequest.value) {
        reportApplicationError("twyne:editor:switch-folio", error, {
          source: "application",
          title: "The selected manuscript could not be opened",
        });
      }
      return;
    }
    if (
      request !== folioSwitchRequest.value ||
      store.activeFolioId !== previousFolioId ||
      previousKey !== store.folioKey
    )
      return;
    window.dispatchEvent(new Event("twyne:flush-manuscript"));
    stopBackgroundWork();
    store.dossierFolioId = null;
    store.editorSeed = content;
    store.sharedLixId = null;
    store.sharedRole = null;
    store.activeFolioId = folio.id;
    store.folioKey += 1;
    store.activity = panelActivity();
    window.dispatchEvent(
      new CustomEvent("twyne:load-folio", { detail: content }),
    );
    await saveActiveFolioIdToIdb(folio.id);
    const url = new URL(window.location.href);
    if (url.searchParams.has("folio")) {
      url.searchParams.set("folio", folio.id);
      window.history.replaceState(window.history.state, "", url);
    }
    void captureProductEvent("folio_opened", {
      source: "editor",
      folio_type: folio.type,
    });
  });

  // The story wall runs through every chapter of a book: it asks for others,
  // and its page on the board is only there once something is filed.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    const onOpenFolio = (event: Event) => {
      const { folioId } = (event as CustomEvent<{ folioId: string }>).detail;
      const folio = store.folios.find((f) => f.id === folioId);
      if (folio) void activateFolio(folio);
    };
    const onStoryDesk = async (event: Event) => {
      if ((event as CustomEvent<string>).detail === "caret") return;
      const { storyDesk } =
        await import("../../components/story/story-desk");
      hasStory.value = !!storyDesk()?.filed();
    };
    window.addEventListener("twyne:open-folio", onOpenFolio);
    window.addEventListener("twyne:story-desk", onStoryDesk);
    cleanup(() => {
      window.removeEventListener("twyne:open-folio", onOpenFolio);
      window.removeEventListener("twyne:story-desk", onStoryDesk);
    });
  });

  // The plan's page on the board is there once a scene has a place.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    const id = track(() => store.activeFolioId);
    if (!track(() => supportingFolioId.value === id) || !id) return;
    let left = false;
    const look = async () => {
      const { hasSet: drawn } = await import("../../utils/set/store");
      const found = await drawn(id);
      if (!left) hasSet.value = found;
    };
    const onSet = () => void look();
    onSet();
    window.addEventListener("twyne:set-changed", onSet);
    cleanup(() => {
      left = true;
      window.removeEventListener("twyne:set-changed", onSet);
    });
  });

  const copyPassagesToFolio = $(
    async (sourceId: string, name: string, passages: string[]) => {
      if (
        store.activeFolioId !== sourceId ||
        store.sharedRole === "commenter" ||
        !name.trim() ||
        passages.length < 2
      )
        throw new Error("Reopen the passages to copy them.");
      const now = Date.now();
      const folio: Folio = {
        id: crypto.randomUUID(),
        name: name.trim(),
        type: "draft",
        createdAt: now,
        updatedAt: now,
      };
      // A working copy carries the wording, without the source folio's comment
      // marks, review state or DOM attributes.
      const html = passages
        .map((text) => {
          const paragraph = document.createElement("p");
          paragraph.textContent = text;
          return paragraph.outerHTML;
        })
        .join("");
      await createFolioWithContent(folio, html);
      store.folios = [...store.folios, folio];
      markDirty(["folios", "folioContent"], folio.id);
      void captureProductEvent("folio_created", {
        source: "editor",
        folio_type: folio.type,
      });
      if (store.activeFolioId !== sourceId) return false;
      try {
        await activateFolio(folio);
        return true;
      } catch (error) {
        reportApplicationDiagnostic(
          "twyne:editor:open-copied-passages",
          error,
          { operation: "open-folio" },
        );
        return false;
      }
    },
  );

  /** One name for the folio and its dossier's working title. */
  const renameFolio = $(async (id: string, name: string) => {
    store.folios = await renameFolioEverywhere(id, name);
    if (id === store.activeFolioId)
      store.brief = await loadProjectBriefForFolio(id);
    markDirty(["folios"]);
  });

  const reorderFolios = $(async (ids: string[]) => {
    const byId = new Map(store.folios.map((folio) => [folio.id, folio]));
    const next = ids
      .map((id) => byId.get(id))
      .filter((folio): folio is Folio => !!folio);
    // Anything the drawer didn't list (shouldn't happen) keeps its place last.
    for (const folio of store.folios)
      if (!ids.includes(folio.id)) next.push(folio);
    store.folios = next.map((folio, order) => ({ ...folio, order }));
    await saveFoliosToIdb(store.folios);
    markDirty(["folios"]);
  });

  /**
   * Create a blank folio and immediately open its own dossier.
   *
   * This is the only creation path used by the drawer, Enter-to-save, and
   * "File a new piece", keeping their persistence and room reset semantics
   * identical.
   */
  const createFolio = $(async (requestedName: string) => {
    window.dispatchEvent(new Event("twyne:flush-manuscript"));
    stopBackgroundWork();
    const now = Date.now();
    const newFolio: Folio = {
      id: crypto.randomUUID(),
      name: requestedName.trim() || UNTITLED_FOLIO_NAME,
      type: "draft",
      createdAt: now,
      updatedAt: now,
    };
    const nextFolios = [...store.folios, newFolio];

    // Publish a complete blank workspace atomically to reactive consumers.
    store.folios = nextFolios;
    store.brief = null;
    store.dossierFolioId = null;
    store.briefEditions = [];
    store.editorSeed = "";
    store.sharedLixId = null;
    store.sharedRole = null;
    store.activeFolioId = newFolio.id;
    store.folioKey += 1;
    store.activity = panelActivity();
    store.newFolioFormOpen = false;
    store.confirmNukeOpen = false;

    await Promise.all([
      saveFoliosToIdb(nextFolios),
      saveFolioContentToIdb(newFolio.id, ""),
      saveActiveFolioIdToIdb(newFolio.id),
    ]);
    void captureProductEvent("folio_created", {
      source: "editor",
      folio_type: newFolio.type,
    });
    markDirty();
    await nav(`/dossier/create/?folio=${encodeURIComponent(newFolio.id)}`);
  });

  // The board's tabs live in board-tabs.ts so the landing preview renders
  // the same contexts. Keep the explicit type so a shape change here is loud.
  const panelTabs: EditorialBoardTab[] = [
    ...BOARD_TABS,
    ...(hasStory.value || store.rightPanel === "story" ? [STORY_TAB] : []),
    ...(hasSet.value || store.rightPanel === "set" ? [SET_TAB] : []),
  ];
  const dossierPending =
    !!store.activeFolioId && store.dossierFolioId !== store.activeFolioId;
  const activeBrief = !dossierPending ? store.brief : null;
  const supportingReady =
    !!manuscriptEditor.value && supportingFolioId.value === store.activeFolioId;
  const editorialLoading =
    !supportingReady || migratingEditorialFolioId.value === store.activeFolioId;
  const activePanel = panelTabs.find((tab) => tab.id === store.rightPanel);
  const activeDrawerIndex = store.folios.findIndex(
    (folio) => folio.id === store.activeFolioId,
  );
  const activeDrawerFolio = store.folios[activeDrawerIndex];
  const drawerTitle =
    activeDrawerFolio?.name ??
    (store.sharedLixId ? "Shared manuscript" : "Your folios");
  const drawerAccess =
    store.sharedRole === "commenter"
      ? "Read and comment only"
      : store.sharedRole === "owner"
        ? "Owner · Can edit"
        : "Can edit";

  const deskBinder =
    store.activeFolioId &&
    !store.sharedLixId &&
    !location.url.searchParams.has("shared") && (
      <div
        class={{
          "desk-binder": true,
          "desk-binder--unfiled":
            store.hydrated &&
            !activeBrief &&
            !dossierPending &&
            !store.dossierError,
        }}
        onPointerEnter$={warmDossier$}
        onFocusIn$={warmDossier$}
      >
        <FolioBinder
          current="draft"
          folioId={store.activeFolioId}
          hasBrief={dossierPending ? null : !!activeBrief || store.dossierError}
        />
      </div>
    );

  return (
    <div class="min-h-screen relative">
      {/* ── Local-only nudge: prompt sign-in so work follows across devices ── */}
      {!store.signInToastDismissed &&
        !auth.value.loading &&
        !auth.value.user && (
          <div
            role="status"
            class="fixed bottom-4 left-1/2 z-[60] w-[min(92vw,30rem)] -translate-x-1/2 border-2 border-[var(--color-ink)] bg-[var(--color-paper)] px-4 py-3 shadow-[0_14px_36px_rgba(0,0,0,0.28)]"
            style="border-radius: 4px;"
          >
            <div class="flex items-start gap-3">
              <span
                class="mt-0.5 text-lg leading-none text-[var(--color-vermilion)]"
                style="font-family: var(--font-display);"
                aria-hidden="true"
              >
                ❦
              </span>
              <div class="flex-1 min-w-0">
                <p
                  class="text-[13px] leading-5 text-[var(--color-ink)]"
                  style="font-family: var(--font-serif);"
                >
                  You're writing locally. This draft won't be available on your
                  other devices until you sign in.
                </p>
                <div class="mt-2 flex items-center gap-3">
                  <button
                    onClick$={$(() => {
                      accountOpen.value = true;
                      store.signInToastDismissed = true;
                      void saveMetaToIdb("signin-toast-dismissed", true);
                    })}
                    class="btn-press"
                  >
                    Sign in
                  </button>
                  <button
                    onClick$={$(() => {
                      store.signInToastDismissed = true;
                      void saveMetaToIdb("signin-toast-dismissed", true);
                    })}
                    class="text-[11px] tracking-[0.16em] uppercase text-[var(--color-ink-light)] hover:text-[var(--color-ink)] focus-ring"
                    style="font-family: var(--font-typewriter);"
                  >
                    Not now
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      {store.filedOnArrival && (
        <div
          class="dossier-filed-confirmation dossier-filed-confirmation--desk"
          role="status"
          aria-live="polite"
        >
          <div class="dossier-filed-confirmation__paper">
            <WorkflowStamp kind={store.filedOnArrival} />
            <span>Dossier saved to this folio</span>
          </div>
        </div>
      )}
      <div class="editor-workspace-shell flex h-screen bg-[var(--color-paper)] overflow-hidden">
        {/* ── The Drawer (left sidebar) ──────────────────────── */}
        <aside
          inert={!store.hydrated}
          class={`sidebar-transition flex-shrink-0 border-r-2 border-double border-[var(--color-paper-3)] bg-[var(--color-paper-2)] ${
            store.leftSidebarOpen ? "w-72" : "w-0"
          } overflow-hidden`}
        >
          <div class="w-72 h-full flex flex-col">
            <div class="px-5 py-4 border-b border-[var(--color-paper-3)]">
              <p class="dept-label flex items-center gap-2">
                <Icon name="folder" />
                {activeDrawerIndex >= 0
                  ? `Drawer No. ${folioNumeral(activeDrawerIndex)}`
                  : store.sharedLixId
                    ? "Shared drawer"
                    : "Folio drawer"}
              </p>
              <h2
                class="mt-1 break-words text-2xl text-[var(--color-ink)]"
                style="font-family: var(--font-display); font-weight: 600; letter-spacing: -0.01em;"
              >
                {drawerTitle}
              </h2>
              <div
                class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs leading-5 text-[var(--color-ink-light)]"
                role="status"
              >
                <span
                  class="inline-flex items-center gap-1.5"
                  title="Folios in your drawer"
                >
                  <Icon name="page" /> {store.folios.length}{" "}
                  {store.folios.length === 1 ? "folio" : "folios"}
                </span>
                <span
                  class="inline-flex items-center gap-1.5"
                  title={
                    store.sharedRole === "commenter"
                      ? "You can read and add comments, but cannot edit the manuscript."
                      : store.sharedRole === "owner"
                        ? "You own this shared manuscript and can edit it."
                        : "You can edit this manuscript."
                  }
                >
                  <Icon
                    name={store.sharedRole === "commenter" ? "eye" : "edit"}
                  />
                  {store.sharedRole === "commenter" && (
                    <Icon name="comment-add" />
                  )}
                  {drawerAccess}
                </span>
              </div>
            </div>

            <div class="flex-1 overflow-y-auto px-4 py-4 space-y-4">
              <div class="space-y-1">
                {store.hydrated &&
                (workspaceOpened.value || store.leftSidebarOpen) ? (
                  <FolioDrawer
                    folios={store.folios}
                    activeFolioId={store.activeFolioId}
                    onOpen$={activateFolio}
                    onRename$={renameFolio}
                    onReorder$={reorderFolios}
                  />
                ) : (
                  store.leftSidebarOpen && (
                    <WorkspaceLoading label="Opening the drawer…" />
                  )
                )}
                {store.newFolioFormOpen ? (
                  <div class="space-y-2">
                    <input
                      id="new-folio-name"
                      autoFocus
                      placeholder="Folio name"
                      class="w-full border border-[var(--color-paper-3)] bg-[var(--color-paper-soft)] px-3 py-2 text-sm text-[var(--color-ink)] placeholder:text-[var(--color-ink-muted)] focus:border-[var(--color-vermilion)] focus:outline-none"
                      style="font-family: var(--font-display); border-radius: 2px;"
                      onKeyDown$={async (e) => {
                        if (e.key === "Enter") {
                          const input = e.target as HTMLInputElement;
                          await createFolio(input.value);
                        }
                        if (e.key === "Escape") {
                          store.newFolioFormOpen = false;
                        }
                      }}
                    />
                    <div class="flex gap-2">
                      <button
                        onClick$={$(async () => {
                          const input = document.getElementById(
                            "new-folio-name",
                          ) as HTMLInputElement | null;
                          await createFolio(input?.value ?? "");
                        })}
                        class="btn-press flex-1 text-xs"
                      >
                        Create
                      </button>
                      <button
                        onClick$={$(() => {
                          store.newFolioFormOpen = false;
                        })}
                        class="btn-paper flex-1 text-xs"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    class="w-full text-left px-3 py-2 border border-dashed border-[var(--color-paper-3)] text-sm text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] hover:bg-[var(--color-paper-soft)] focus-ring"
                    style="font-family: var(--font-serif); border-radius: 2px;"
                    onClick$={$(() => {
                      store.newFolioFormOpen = true;
                    })}
                  >
                    <span class="dept-label block">+</span>
                    New folio
                  </button>
                )}
              </div>

              <div
                class="ornament-divider"
                style="font-family: var(--font-display);"
              >
                ❦
              </div>

              {/* The filed dossier sits below the folios so switching folios
                  never needs a scroll. */}
              <div onPointerEnter$={warmDossier$} onFocusIn$={warmDossier$}>
                {dossierPending ? (
                  <WorkspaceLoading label="Opening the dossier…" />
                ) : store.dossierError ? (
                  <p class="folio p-4 text-sm" role="status">
                    The dossier could not be opened.
                  </p>
                ) : (
                  <ProjectBriefCard
                    key={store.activeFolioId ?? "none"}
                    brief={activeBrief}
                    editions={
                      briefEditionsFolioId.value === store.activeFolioId
                        ? store.briefEditions
                        : undefined
                    }
                    onStartInterview$={$(() => {
                      if (!store.activeFolioId) return;
                      void nav(
                        activeBrief
                          ? `/dossier/refine/?folio=${encodeURIComponent(store.activeFolioId)}`
                          : `/dossier/create/?folio=${encodeURIComponent(store.activeFolioId)}`,
                      );
                    })}
                  />
                )}
              </div>

              <div
                class="ornament-divider"
                style="font-family: var(--font-display);"
              >
                ❦
              </div>

              <Link
                href="/personas/"
                class="w-full text-left px-3 py-2.5 text-sm border border-transparent text-[var(--color-ink-light)] hover:bg-[var(--color-paper-soft)] hover:text-[var(--color-ink)] focus-ring block"
                style="font-family: var(--font-display); border-radius: 2px;"
              >
                <span class="dept-label block">Room of Editors</span>
                Manage editorial staff
              </Link>

              <Link
                href="/library/"
                class="w-full text-left px-3 py-2.5 text-sm border border-transparent text-[var(--color-ink-light)] hover:bg-[var(--color-paper-soft)] hover:text-[var(--color-ink)] focus-ring block"
                style="font-family: var(--font-display); border-radius: 2px;"
              >
                <span class="dept-label block">The Library</span>
                All documents
              </Link>

              <Link
                href="/rubric/"
                class="w-full text-left px-3 py-2.5 text-sm border border-transparent text-[var(--color-ink-light)] hover:bg-[var(--color-paper-soft)] hover:text-[var(--color-ink)] focus-ring block"
                style="font-family: var(--font-display); border-radius: 2px;"
              >
                <span class="dept-label block">Galley Proof</span>
                Full rubric report
              </Link>

              <Link
                href="/analysis/"
                class="w-full text-left px-3 py-2.5 text-sm border border-transparent text-[var(--color-ink-light)] hover:bg-[var(--color-paper-soft)] hover:text-[var(--color-ink)] focus-ring block"
                style="font-family: var(--font-display); border-radius: 2px;"
              >
                <span class="dept-label block">The Full Analysis</span>
                Cast analysis report
              </Link>

              <button
                onClick$={() => {
                  store.rightPanel = "tools";
                  store.rightPanelOpen = true;
                  setVisiblePanel("tools");
                }}
                class="w-full text-left px-3 py-2.5 text-sm border border-transparent text-[var(--color-ink-light)] hover:bg-[var(--color-paper-soft)] hover:text-[var(--color-ink)] focus-ring block"
                style="font-family: var(--font-display); border-radius: 2px;"
              >
                {/* Opens the Board's Tools tab, so it carries the tab's name. */}
                <span class="dept-label block">Tools</span>
                Copy desk, revisions, voice, and evidence
              </button>

              <Link
                href="/apparatus/"
                class="w-full text-left px-3 py-2.5 text-sm border border-transparent text-[var(--color-ink-light)] hover:bg-[var(--color-paper-soft)] hover:text-[var(--color-ink)] focus-ring block"
                style="font-family: var(--font-display); border-radius: 2px;"
              >
                <span class="dept-label block">The Apparatus</span>
                Research + bibliography
              </Link>

              <Link
                href="/pricing/"
                class="w-full text-left px-3 py-2.5 text-sm border border-transparent text-[var(--color-ink-light)] hover:bg-[var(--color-paper-soft)] hover:text-[var(--color-ink)] focus-ring block"
                style="font-family: var(--font-display); border-radius: 2px;"
              >
                <span class="dept-label block">Subscription</span>
                Pricing + Pro checkout
              </Link>

              <Link
                href="/desk/"
                class="w-full text-left px-3 py-2.5 text-sm border border-transparent text-[var(--color-ink-light)] hover:bg-[var(--color-paper-soft)] hover:text-[var(--color-ink)] focus-ring block"
                style="font-family: var(--font-display); border-radius: 2px;"
              >
                <span class="dept-label block">My Desk</span>
                Writing activity + AI usage
              </Link>

              <Link
                href="/settings/"
                class="w-full text-left px-3 py-2.5 text-sm border border-transparent text-[var(--color-ink-light)] hover:bg-[var(--color-paper-soft)] hover:text-[var(--color-ink)] focus-ring block"
                style="font-family: var(--font-display); border-radius: 2px;"
              >
                <span class="dept-label block">The Composing Room</span>
                Preferences + models
              </Link>

              <div
                class="ornament-divider"
                style="font-family: var(--font-display);"
              >
                ❦
              </div>

              {/* The rest of the paper. Without these the editor is a
                  dead end: every other page was reachable only from the
                  landing footer. */}
              <p class="dept-label px-3">Elsewhere in the paper</p>
              <div class="space-y-1">
                {[
                  { href: "/blog/", label: "The Column" },
                  { href: "/docs/", label: "The Manual" },
                  { href: "/faq/", label: "Queries Answered" },
                  { href: "/downloads/", label: "The Press Room" },
                ].map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    class="block px-3 py-1.5 text-sm border border-transparent text-[var(--color-ink-light)] hover:bg-[var(--color-paper-soft)] hover:text-[var(--color-ink)] focus-ring"
                    style="font-family: var(--font-serif); border-radius: 2px;"
                  >
                    {item.label}
                  </Link>
                ))}
              </div>

              <div
                class="flex items-center gap-3 px-3 pt-1 text-[10px] tracking-wider text-[var(--color-ink-muted)]"
                style="font-family: var(--font-typewriter);"
              >
                <Link href="/terms/" class="hover:text-[var(--color-ink)]">
                  Terms
                </Link>
                <span aria-hidden="true">·</span>
                <Link href="/privacy/" class="hover:text-[var(--color-ink)]">
                  Privacy
                </Link>
              </div>

              <div
                class="ornament-divider"
                style="font-family: var(--font-display);"
              >
                ❦
              </div>

              {store.confirmNukeOpen ? (
                <div class="index-card p-3 space-y-2">
                  <p
                    class="text-xs text-[var(--color-ink-light)]"
                    style="font-family: var(--font-serif);"
                  >
                    File a separate piece? Your current folio stays in the
                    drawer. The new folio starts with its own dossier.
                  </p>
                  <div class="flex gap-2">
                    <button
                      onClick$={$(async () => {
                        await createFolio(UNTITLED_FOLIO_NAME);
                      })}
                      class="btn-press flex-1 text-xs"
                    >
                      Create piece
                    </button>
                    <button
                      onClick$={$(() => {
                        store.confirmNukeOpen = false;
                      })}
                      class="btn-paper flex-1 text-xs"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  onClick$={$(() => {
                    store.confirmNukeOpen = true;
                  })}
                  class="btn-press w-full"
                >
                  + File a new piece
                </button>
              )}
            </div>
          </div>
        </aside>

        {/* ── Main area ─────────────────────────────────────── */}
        <div class="editor-workspace-main flex-1 flex flex-col min-w-0">
          {/* Masthead */}
          <header
            inert={!store.hydrated}
            hidden={store.zenActive}
            class={`desk-header border-b border-[var(--color-paper-3)] bg-[var(--color-paper)]${store.zenActive ? " zen-masthead" : ""}`}
          >
            <div class="desk-masthead-row" data-layout={deskHeaderLayout.value}>
              <button
                onClick$={() => {
                  store.leftSidebarOpen = !store.leftSidebarOpen;
                  const max = maxRightPanelWidth(store.leftSidebarOpen);
                  if (store.rightPanelWidth > max) store.rightPanelWidth = max;
                }}
                class="desk-drawer-toggle icon-btn p-1.5 text-[var(--color-ink-light)] hover:text-[var(--color-vermilion)]"
                title="Open the drawer"
                aria-label="Toggle the drawer sidebar"
                aria-expanded={store.leftSidebarOpen}
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.6"
                >
                  <path d="M3 5h18M3 12h18M3 19h18" />
                </svg>
              </button>

              <div class="desk-letterhead">
                <a href="/" class="desk-wordmark ink-bleed">
                  TWYNE
                </a>
              </div>

              {deskHeaderLayout.value === "compact" && deskBinder}

              <div class="desk-masthead-tools flex flex-wrap items-center justify-end gap-2 whitespace-nowrap">
                {workspaceOpened.value && (
                  <FolioMenu
                    brief={activeBrief}
                    activeFolioId={store.activeFolioId}
                    activeFolioName={
                      store.folios.find((f) => f.id === store.activeFolioId)
                        ?.name ?? "Untitled"
                    }
                    authorName={activeBrief?.answers.workingTitle}
                    layout={
                      store.folios.find((f) => f.id === store.activeFolioId)
                        ?.layout
                    }
                    header={
                      store.folios.find((f) => f.id === store.activeFolioId)
                        ?.header
                    }
                    footer={
                      store.folios.find((f) => f.id === store.activeFolioId)
                        ?.footer
                    }
                    onImported$={$(async () => {
                      // FolioMenu has already written the imported piece to
                      // IndexedDB and may have created a folio for it. Without
                      // this the dialog just closed: the editor kept showing the
                      // old manuscript, and its next autosave wrote that back
                      // over the import, so importing appeared to do nothing.
                      stopBackgroundWork();
                      const [folios, activeId] = await Promise.all([
                        loadFoliosFromIdb(),
                        loadActiveFolioIdFromIdb(),
                      ]);
                      const folioId = activeId ?? folios[0]?.id ?? null;
                      if (!folioId) return;
                      const content = await readFolioContentForEditing(folioId);
                      store.folios = folios;
                      store.dossierFolioId = null;
                      store.editorSeed = content;
                      store.sharedLixId = null;
                      store.sharedRole = null;
                      store.activeFolioId = folioId;
                      // Remount the editor so Tiptap re-seeds from the import
                      // rather than diffing against the document it replaced.
                      store.folioKey += 1;
                      store.activity = panelActivity();
                      markDirty();
                      window.dispatchEvent(
                        new CustomEvent("twyne:load-folio", {
                          detail: content,
                        }),
                      );
                    })}
                  />
                )}
                {store.activeFolioId &&
                  !store.joiningShared &&
                  hasAuthenticatedConvexIdentity(auth.value) && (
                    <ShareDialog
                      folioId={store.activeFolioId}
                      folioName={
                        store.folios.find((f) => f.id === store.activeFolioId)
                          ?.name ?? "Untitled"
                      }
                      onShared$={$(
                        async (
                          lixId: string,
                          folioId: string,
                          draftHtml?: string,
                        ) => {
                          const client = clientSig.value;
                          if (!client || store.activeFolioId !== folioId)
                            return false;
                          const generation = ++sharedOpenGeneration.value;
                          const folioKey = store.folioKey;
                          const accountId = auth.value.user?.id;
                          const { openOwnedSharedWorkspace } = await import(
                            "../../utils/shared-workspace"
                          );
                          try {
                            return await openOwnedSharedWorkspace({
                              client,
                              workspace: store,
                              lixId,
                              folioId,
                              useLiveDraft: draftHtml !== undefined,
                              getLiveDraft: () =>
                                manuscriptEditor.value?.getHTML() ??
                                store.editorSeed,
                              isCurrent: () =>
                                generation === sharedOpenGeneration.value &&
                                !store.joiningShared &&
                                store.folioKey === folioKey &&
                                auth.value.user?.id === accountId &&
                                clientSig.value === client &&
                                hasAuthenticatedConvexIdentity(auth.value),
                            });
                          } catch (err) {
                            reportApplicationDiagnostic(
                              "twyne:editor:open-own-share",
                              err,
                              { operation: "open-own-share" },
                            );
                            throw err;
                          }
                        },
                      )}
                      onUnshared$={$(async (folioId: string) => {
                        if (store.activeFolioId !== folioId) return;
                        sharedOpenGeneration.value += 1;
                        const { stopOwnedSharedWorkspace } = await import(
                          "../../utils/shared-workspace"
                        );
                        await stopOwnedSharedWorkspace(
                          store,
                          folioId,
                          () =>
                            manuscriptEditor.value?.getHTML() ??
                            store.editorSeed,
                        );
                      })}
                    />
                  )}
                {/* Off the path to an editable manuscript; zen hides it anyway. */}
                {(workspaceOpened.value || accountOpen.value) && (
                  <AccountMenu open={accountOpen} />
                )}
                <button
                  onClick$={() => {
                    store.rightPanelOpen = !store.rightPanelOpen;
                    setVisiblePanel(
                      store.rightPanelOpen ? store.rightPanel : null,
                    );
                  }}
                  class="icon-btn p-1.5 text-[var(--color-ink-light)] hover:text-[var(--color-vermilion)]"
                  title="Toggle the editorial board"
                  aria-label="Toggle the editorial board panel"
                  aria-expanded={store.rightPanelOpen}
                >
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.6"
                  >
                    <rect x="3" y="3" width="18" height="18" />
                    <path d="M15 3v18" />
                  </svg>
                </button>
              </div>
              {deskHeaderLayout.value === "wordmark" && deskBinder}
            </div>
          </header>

          {(store.workspaceError || store.joinError) && (
            <div class="border-b border-[var(--color-paper-3)] bg-[var(--color-paper)] px-5 py-3">
              <ApplicationNotice
                error={store.workspaceError ?? store.joinError!}
                recoveryLabel={
                  store.joinError?.code === "AUTHENTICATION_REQUIRED"
                    ? "Sign in"
                    : undefined
                }
                recoveryHref={
                  store.joinError?.code === "AUTHENTICATION_REQUIRED"
                    ? "/signin/"
                    : undefined
                }
                onDismiss$={
                  store.workspaceError
                    ? undefined
                    : $(() => {
                        store.joinError = null;
                      })
                }
              />
            </div>
          )}

          {/* The manuscript owns the remaining height beneath the masthead. */}
          {supportingReady && store.activeFolioId && !store.zenActive && (
            <LiveReviewStatus folioId={store.activeFolioId} />
          )}
          <div class="relative flex flex-1 min-h-0 overflow-hidden">
            {/* Editor */}
            <div class="h-full min-w-0 flex-1 overflow-auto scroll-pb-12 bg-[var(--color-paper-soft)]">
              {store.hydrated &&
              !store.workspaceError &&
              (!location.url.searchParams.has("shared") ||
                store.sharedLixId) ? (
                <TwyneEditor
                  editorSignal={manuscriptEditor}
                  onCopyPassages$={copyPassagesToFolio}
                  key={`editor-${store.activeFolioId ?? "none"}-${store.sharedLixId ?? "solo"}-${store.folioKey}`}
                  initialContent={store.editorSeed}
                  activeFolioId={store.activeFolioId ?? undefined}
                  activeFolio={
                    store.folios.find(
                      (folio) => folio.id === store.activeFolioId,
                    ) ?? null
                  }
                  brief={activeBrief}
                  dossierPending={dossierPending}
                  sharedLixId={store.sharedLixId ?? undefined}
                  readOnly={store.sharedRole === "commenter"}
                  onEditorialContext$={(panel) => {
                    store.rightPanel = panel;
                    store.rightPanelOpen = true;
                    setVisiblePanel(panel);
                    if (panel === "history") {
                      window.dispatchEvent(
                        new CustomEvent("twyne:version-history-opened"),
                      );
                    }
                  }}
                  onManuscriptFocus$={() => {
                    // The Board stays open while writing, except where it
                    // covers the manuscript (same breakpoint as global.css).
                    if (!window.matchMedia("(max-width: 720px)").matches)
                      return;
                    if (!manuscriptEditor.value?.isFocused) return;
                    store.rightPanelOpen = false;
                    setVisiblePanel(null);
                  }}
                />
              ) : store.workspaceError ? (
                <div class="p-6 text-[var(--color-ink-light)]">
                  <p>Your manuscript could not be opened.</p>
                  <a
                    href={location.url.pathname + location.url.search}
                    class="underline"
                  >
                    Try opening it again
                  </a>
                </div>
              ) : (
                <>
                  <ManuscriptOpening
                    shell
                    label={
                      store.joiningShared
                        ? "Joining shared manuscript…"
                        : undefined
                    }
                  />
                  {/* Lays the saved draft out as an editable sheet while the
                      editor loads; see components/editor/draft-sheet.ts. */}
                  <script
                    dangerouslySetInnerHTML={draftSheetScript(
                      pageGeometryVars(DEFAULT_LAYOUT, 16).set,
                      editorCriticalPreloads,
                      manuscriptBootBundle,
                      manuscriptBootDeps,
                    )}
                  />
                </>
              )}
            </div>
          </div>
        </div>

        {/* The Board is a viewport-height sibling of the main column, matching
            the drawer rather than inheriting the shorter manuscript row. */}
        {store.hydrated && (supportingReady || store.rightPanelOpen) && (
          <EditorialBoardOverlay
            open={store.rightPanelOpen}
            activeContext={store.rightPanel}
            activity={store.activity}
            tabs={panelTabs}
            onClose$={() => {
              store.rightPanelOpen = false;
              setVisiblePanel(null);
            }}
            onContext$={(panel) => {
              store.rightPanel = panel;
              store.rightPanelOpen = true;
              setVisiblePanel(panel);
              if (panel === "history") {
                window.dispatchEvent(
                  new CustomEvent("twyne:version-history-opened"),
                );
              }
            }}
          >
            {(store.rightPanel === "tools"
              ? !supportingReady
              : editorialLoading) && (
              <WorkspaceLoading
                label={`Opening ${activePanel?.label ?? "the Editorial Board"}…`}
              />
            )}
            {/* All panels stay mounted so their event listeners and in-progress
              state survive tab switches and closure. */}
            <div class={store.rightPanel === "personas" ? "h-full" : "hidden"}>
              {!editorialLoading && store.activeFolioId && (
                <PersonasPanel
                  key={`personas-${store.activeFolioId}`}
                  brief={
                    store.modelBriefFolioId === store.activeFolioId
                      ? store.modelBrief
                      : null
                  }
                  activeFolioId={store.activeFolioId}
                />
              )}
            </div>
            <div class={store.rightPanel === "rubric" ? "h-full" : "hidden"}>
              {!editorialLoading && store.activeFolioId && (
                <RubricPanel
                  key={`rubric-${store.activeFolioId}`}
                  brief={
                    store.modelBriefFolioId === store.activeFolioId
                      ? store.modelBrief
                      : null
                  }
                  activeFolioId={store.activeFolioId}
                />
              )}
            </div>
            <div class={store.rightPanel === "comments" ? "h-full" : "hidden"}>
              {!editorialLoading && (
                <CommentsPanel
                  key={`comments-${store.activeFolioId ?? "none"}`}
                  brief={
                    store.modelBriefFolioId === store.activeFolioId
                      ? store.modelBrief
                      : null
                  }
                  activeFolioId={store.activeFolioId}
                />
              )}
            </div>
            <div class={store.rightPanel === "citations" ? "h-full" : "hidden"}>
              {!editorialLoading && (
                <CitationsPanel
                  editor={manuscriptEditor.value ?? null}
                  requestedNote={requestedNote}
                  onCoverClose$={() => {
                    store.rightPanelOpen = false;
                    setVisiblePanel(null);
                  }}
                  key={`citations-${store.activeFolioId ?? "none"}`}
                  activeFolio={
                    store.folios.find(
                      (folio) => folio.id === store.activeFolioId,
                    ) ?? null
                  }
                />
              )}
            </div>
            <div class={store.rightPanel === "tools" ? "h-full" : "hidden"}>
              {supportingReady && (
                <WritingToolsPanel
                  active={store.rightPanelOpen && store.rightPanel === "tools"}
                  editor={manuscriptEditor.value ?? null}
                  readOnly={store.sharedRole === "commenter"}
                />
              )}
            </div>
            <div class={store.rightPanel === "story" ? "h-full" : "hidden"}>
              {supportingReady && (
                <StoryBeside
                  active={store.rightPanelOpen && store.rightPanel === "story"}
                />
              )}
            </div>
            {store.rightPanel === "set" &&
              supportingReady &&
              store.activeFolioId && (
                <SetBeside
                  key={`set-${store.activeFolioId}`}
                  active={store.rightPanelOpen}
                  folioId={store.activeFolioId}
                  editor={manuscriptEditor.value}
                  readOnly={store.sharedRole === "commenter"}
                  onPassage$={(passage) => {
                    manuscriptEditor.value
                      ?.chain()
                      .setTextSelection(passage)
                      .scrollIntoView()
                      .focus()
                      .run();
                  }}
                />
              )}
            <div class={store.rightPanel === "history" ? "h-full" : "hidden"}>
              {!editorialLoading && store.activeFolioId && (
                <VersionHistoryPanel
                  key={`history-${store.activeFolioId}`}
                  activeFolioId={store.activeFolioId}
                  folioName={
                    store.folios.find(
                      (folio) => folio.id === store.activeFolioId,
                    )?.name ?? UNTITLED_FOLIO_NAME
                  }
                />
              )}
            </div>
          </EditorialBoardOverlay>
        )}
      </div>
      {store.hydrated && supportingReady && store.activeFolioId && (
        <WorkingRooms
          folioId={store.activeFolioId}
          folio={
            store.folios.find((folio) => folio.id === store.activeFolioId) ??
            null
          }
          editor={manuscriptEditor.value}
          brief={activeBrief}
          readOnly={store.sharedRole === "commenter"}
          link={location.url.searchParams.get("room")}
        />
      )}
    </div>
  );
});

export const head: DocumentHead = {
  title: "The Writer's Room · Twyne",
  meta: [
    {
      name: "description",
      content:
        "Twyne's writing workspace: the dossier beside you, a room of editors in residence, and a galley proof that grades the draft as you write.",
    },
  ],
};
