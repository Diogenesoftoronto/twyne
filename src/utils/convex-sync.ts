import type { NoteFact } from "./note-evidence";
import { api } from "../../convex/_generated/api";
import type { ConvexClient } from "convex/browser";
import type {
  Folio,
  Persona,
  PersonaFeedback,
  RubricResult,
  ProjectBrief,
  PersonaReply,
  Suggestion,
  RoomSettings,
} from "../types";
import { DEFAULT_ROOM_SETTINGS } from "../types";
import type { BibEntry } from "./bibliography";
import {
  loadDraftHtmlFromIdb,
  loadFoliosFromIdb,
  loadPersonasFromIdb,
  loadFolioContentSnapshotFromIdb,
  loadActiveFolioIdFromIdb,
  loadAllBriefsFromIdb,
  saveFoliosToIdb,
  deleteFolioFromIdb,
  saveBriefToIdb,
  deleteBriefFromIdb,
  saveFolioContentSnapshotToIdb,
  type FolioContentSnapshot,
  deleteFolioContentFromIdb,
  savePersonasToIdb,
  saveDraftHtmlToIdb,
  loadRubricResultFromIdb,
  saveRubricResultToIdb,
  deleteRubricResultFromIdb,
  saveActiveFolioIdToIdb,
  clearActiveFolioIdFromIdb,
  clearIdbStore,
  acknowledgeFolioContentInIdb,
  clearFolioBaseInIdb,
  loadMetaFromIdb,
  saveMetaToIdb,
  saveFolioTypstToIdb,
  FOLIO_CONTENT_SAVED,
  type FolioContentSavedDetail,
} from "./idb";
import {
  folioContentHash,
  hasUnacknowledgedEdits,
  isBlankManuscript,
} from "./folio-sync-state";
import { persistToIdb, readFileAsJson, writeFileAsJson } from "./lix";
import { normalizeApplicationError } from "./application-errors";
import { reportApplicationDiagnostic } from "./application-diagnostics";
import { createRevisionSnapshot, createRevisionTask } from "./revision-history";

/**
 * Browser ↔ Convex sync for the per-user data. The local IndexedDB
 * remains the source of truth for the current session; the server is
 * the source of truth across sessions and devices.
 *
 * The orchestrator tracks the current `userId` and runs the right
 * migration when it changes:
 *
 *   userId  null →  X  (sign-up)   : push everything local to the server
 *   userId  X  →  null (sign-out)  : keep local state, clear server ctx
 *   userId  X  →  Y  (account swap): if Y has remote data, pull it; else
 *                                    push X's local data to Y
 *   userId  same (re-auth)         : keep every acknowledgement and resume;
 *                                    an auth blip is not a new user
 *
 * Continuous sync is debounced — every time the local state changes,
 * `markDirty()` is called and a single `pushAll` fires at most every
 * 4 seconds. A final flush runs on `pagehide`.
 */

type ConvexSyncClient = Pick<ConvexClient, "query" | "mutation" | "onUpdate">;

interface SyncedSnapshot {
  syncRevision: number;
  briefs: Array<{
    folioId: string;
    brief: ProjectBrief;
    updatedAt: number;
  }>;
  /** One-row-per-user dossier written before briefs became folio-scoped. */
  legacyBrief: ProjectBrief | null;
  legacyBriefUpdatedAt: number;
  folios: Folio[];
  foliosUpdatedAt: number;
  folioContent: RemoteFolioContent[];
  customPersonas: Persona[] | null;
  customPersonasUpdatedAt: number;
  personaNotes: Array<{
    folioId?: string;
    noteId: string;
    personaId: string;
    personaName: string;
    personaColor: string;
    type: "encouragement" | "suggestion" | "critique" | "perspective";
    feedback: string;
    traceId?: string;
    anchor?: string;
    anchors?: string[];
    facts?: NoteFact[];
    briefTitle?: string;
    createdAt: number;
  }>;
  personaReplies: Array<{
    folioId?: string;
    replyId: string;
    noteId: string;
    author: string;
    authorKind: "user" | "persona";
    personaId?: string;
    text: string;
    createdAt: number;
  }>;
  rubricResults: Array<{
    folioId?: string;
    result: RubricResult;
    updatedAt: number;
  }>;
  bibliography: BibEntry[];
  bibliographyUpdatedAt: number;
}

/** A manuscript as the server holds it. `updatedAt` is server time. */
interface RemoteFolioContent {
  folioId: string;
  html: string;
  format?: "html" | "typst";
  typstSource?: string;
  kit?: FolioContentSnapshot["kit"];
  updatedAt: number;
  /** Per-folio server revision; absent on servers that predate it. */
  revision?: number;
  contentHash?: string;
}

/**
 * A folio whose local text and the server's both changed since they last
 * agreed. Its manuscript is held back from pushes until the writer chooses.
 */
export interface FolioSyncConflict {
  folioId: string;
  detectedAt: number;
  remote: {
    html: string;
    typstSource?: string;
    kit?: FolioContentSnapshot["kit"];
    revision: number;
  };
}

interface SyncState {
  client: ConvexSyncClient | null;
  userId: string | null;
  /**
   * The user whose acknowledgements survive a paused connection. An auth
   * token blip pauses sync; when the same user comes back, nothing is reset
   * and nothing is re-hydrated.
   */
  pausedUserId: string | null;
  /**
   * The payload the server is known to hold, as last acknowledged.
   *
   * Every push is diffed against this, so a keystroke in one folio does not
   * rewrite the drafts of the others. It is set only after `pushAll` returns:
   * a push that threw left the server behind, and the next one has to carry
   * everything since the last success rather than only what changed after it.
   * Null means "assume the server has nothing", which is the honest starting
   * position on sign-in and the one that seeds an empty account.
   */
  lastPushed: PushPayload | null;
  /** Optimistic-concurrency revision returned by the last pull or push. */
  remoteRevision: number | null;
  /** Whether the active user has any remote state to merge from. */
  hydratedFromRemote: boolean;
  /** Last push that succeeded, epoch ms. Drives the "synced Xs ago" line. */
  lastSyncedAt: number | null;
  /** Last push that threw, epoch ms. Stays surfaced until the next success. */
  lastErrorAt: number | null;
  /** Last error message, paired with `lastErrorAt`. */
  lastErrorMessage: string | null;
  /** True while a push is in flight. */
  pushing: boolean;
  /** The locally-known snapshot, recency-per-section. Sections are only
   * rebuilt when they go dirty, so a keystroke in one folio never re-reads
   * the manuscript of every other folio. Null until the first build. */
  lastSnapshot: LocalSnapshot | null;
  /**
   * Winner set of sections that changed since the last push. `markDirty`
   * without arguments marks every section (the safe default); callers that
   * know exactly what moved — the editor's content flush, say — mark only
   * the section they touched.
   */
  dirtySections: Set<PushSection>;
}

interface LocalSnapshot {
  briefs: Array<{ folioId: string; brief: ProjectBrief }>;
  folios: Folio[];
  folioContent: FolioContentSnapshot[];
  customPersonas: Persona[] | null;
  personaNotes: PersonaFeedback[];
  personaReplies: PersonaReply[];
  rubricResults: Array<{ folioId: string; result: RubricResult }>;
  bibliography: BibEntry[];
}

/** A top-level slice of the snapshot that can go dirty and be rebuilt alone. */
type PushSection = keyof LocalSnapshot;

const ALL_PUSH_SECTIONS: readonly PushSection[] = [
  "briefs",
  "folios",
  "folioContent",
  "customPersonas",
  "personaNotes",
  "personaReplies",
  "rubricResults",
  "bibliography",
];

/**
 * A local snapshot in the shape `sync.pushAll` accepts.
 *
 * Kept separate from {@link LocalSnapshot} because this is the thing worth
 * remembering between pushes: comparing what we are about to send against what
 * we last sent is only meaningful if both are in the same shape. Fields the
 * mapping drops — a folio's local `updatedAt`, say — would otherwise report a
 * change on every save that the server never sees.
 */
type PushPayload = ReturnType<typeof buildPushPayload>;

/**
 * The subset of a payload actually worth sending. Every section is optional
 * because `pushAll` leaves a missing argument alone — which is what makes a
 * partial push safe rather than a partial overwrite.
 *
 * The row-upserted sections also carry a removal list: rows the server was
 * last told about but the snapshot no longer contains. `pushAll` deletes
 * exactly those, which is the channel by which a deleted note, reply, brief
 * or manuscript stops pinging back as a ghost on the next sign-in.
 */
type PushChanges = {
  [K in keyof PushPayload]?: NonNullable<PushPayload[K]>;
} & {
  expectedRevision?: number;
  removedBriefFolioIds?: string[];
  removedFolioContentIds?: string[];
  removedPersonaNoteIds?: string[];
  removedPersonaReplyIds?: string[];
  removedRubricFolioIds?: string[];
};

const state: SyncState = {
  client: null,
  userId: null,
  pausedUserId: null,
  lastPushed: null,
  remoteRevision: null,
  hydratedFromRemote: false,
  lastSyncedAt: null,
  lastErrorAt: null,
  lastErrorMessage: null,
  pushing: false,
  lastSnapshot: null,
  dirtySections: new Set<PushSection>(ALL_PUSH_SECTIONS),
};

let pushTimer: ReturnType<typeof setTimeout> | null = null;
/** Set when a push is requested while one is already in flight. */
let pushAgainWhenDone = false;
let remoteUnsubscribe: (() => void) | null = null;
let remoteApplyChain: Promise<void> = Promise.resolve();
const PUSH_DEBOUNCE_MS = 4_000;
/** Folios held back from pushes until the writer reviews them. */
const pendingConflicts = new Map<string, FolioSyncConflict>();
let conflictsLoaded = false;
const CONFLICTS_META_KEY = "sync-conflicts";
/** Conflicts in a row without a successful push; past this, stop retrying. */
let consecutiveConflicts = 0;
const MAX_CONSECUTIVE_CONFLICTS = 4;
const SIGN_UP_PUSH_FLAG = "twyne:signed-up-once";
const BIBLIOGRAPHY_PATH = "/bibliography.json";

function folioArtifactPath(folioId: string, filename: string): string {
  return `/folios/${folioId}/${filename}`;
}

/* ── Status surface (Phase 4) ──────────────────────────────────────── */

/**
 * The state the editor's sync indicator and the "last saved"
 * line both read. Pure data — derived from the live `state`
 * plus a `navigator.onLine` check on every call. The orchestrator
 * fires `twyne:sync-status` on the window whenever any of the
 * underlying inputs change; consumers can either poll
 * `getSyncStatus()` or subscribe via `subscribeSyncStatus()`.
 */
export type SyncStatus =
  | { kind: "local-only" } // no userId — never signed in
  | { kind: "offline" } // navigator says we're offline
  | { kind: "pending"; queuedAt: number } // a push is scheduled
  | { kind: "syncing" } // a push is in flight
  | { kind: "synced"; lastSyncedAt: number }
  | { kind: "error"; lastErrorAt: number; message: string };

export function getSyncStatus(): SyncStatus {
  if (!state.userId) return { kind: "local-only" };
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return { kind: "offline" };
  }
  if (state.pushing) return { kind: "syncing" };
  if (pushTimer) return { kind: "pending", queuedAt: Date.now() };
  if (
    state.lastErrorAt &&
    (!state.lastSyncedAt || state.lastErrorAt > state.lastSyncedAt)
  ) {
    return {
      kind: "error",
      lastErrorAt: state.lastErrorAt,
      message:
        state.lastErrorMessage ??
        "Sync failed. Your local work remains safe on this device.",
    };
  }
  if (state.lastSyncedAt) {
    return { kind: "synced", lastSyncedAt: state.lastSyncedAt };
  }
  // Signed in but no push has happened yet — the next markDirty
  // will move us to "pending" or "syncing".
  return { kind: "local-only" };
}

/** Fire the custom event the indicators listen for. */
function notifyStatusChange(): void {
  if (typeof window === "undefined") return;
  const status = getSyncStatus();
  window.dispatchEvent(
    new CustomEvent("twyne:sync-status", { detail: status }),
  );
}

/**
 * Subscribe to sync status changes. Returns an unsubscribe
 * function. The callback is invoked once immediately with the
 * current status, then again on every change.
 */
export function subscribeSyncStatus(
  cb: (status: SyncStatus) => void,
): () => void {
  if (typeof window === "undefined") return () => undefined;
  const handler = (e: Event) => cb((e as CustomEvent).detail);
  window.addEventListener("twyne:sync-status", handler);
  // Fire once with the current snapshot so consumers don't have
  // to re-read state on mount.
  cb(getSyncStatus());
  return () => window.removeEventListener("twyne:sync-status", handler);
}

/* ── Public surface ─────────────────────────────────────────────── */

let localFolioSavesBound = false;
/**
 * The editor marks a folio dirty when the words change, but stores them a
 * moment later. A push that starts in that gap reads the old stored copy,
 * takes the dirty flag with it, and the tail of the writing sat unpushed
 * (while the status read "synced") until the next keystroke. Re-mark the
 * folio when its local write actually commits.
 */
function bindLocalFolioSaves(): void {
  if (localFolioSavesBound || typeof window === "undefined") return;
  localFolioSavesBound = true;
  window.addEventListener(FOLIO_CONTENT_SAVED, (event) => {
    const detail = (event as CustomEvent<FolioContentSavedDetail>).detail;
    if (detail?.origin !== "local") return;
    scheduleDirty(["folioContent"]);
  });
}

export function setConvexSyncContext(client: ConvexSyncClient, userId: string) {
  bindLocalFolioSaves();
  remoteUnsubscribe?.();
  remoteUnsubscribe = null;
  const previousUserId = state.userId ?? state.pausedUserId;
  state.client = client;
  state.userId = userId;
  state.pausedUserId = null;
  if (previousUserId === userId) {
    // The same writer, back from a token refresh or a dropped connection.
    // What the server acknowledged is still acknowledged: keep `lastPushed`
    // and `remoteRevision`, re-read local state, and push only real changes.
    for (const section of ALL_PUSH_SECTIONS) state.dirtySections.add(section);
    startRemoteSubscription(client, userId);
    if (state.hydratedFromRemote) {
      if (!pushTimer) void pushLocalSnapshot();
      return;
    }
    // Hydration never finished for this user; finish it now.
    void handleUserChanged(previousUserId, userId)
      .then(() => {
        if (state.client === client && state.userId === userId)
          startRemoteSubscription(client, userId);
      })
      .catch((err) => {
        setSyncFailure(err, "hydrate");
        notifyStatusChange();
      });
    return;
  }
  state.hydratedFromRemote = false;
  state.lastSyncedAt = null;
  state.lastErrorAt = null;
  state.lastErrorMessage = null;
  // A different user's local state may be sitting in IndexedDB still (account
  // swap); never reuse their cached snapshot or ratify their dirty sections,
  // and never diff against a payload that was acknowledged for someone else.
  state.lastSnapshot = null;
  state.lastPushed = null;
  state.remoteRevision = null;
  for (const section of ALL_PUSH_SECTIONS) state.dirtySections.add(section);

  pendingConflicts.clear();
  conflictsLoaded = false;
  consecutiveConflicts = 0;

  // Fire and forget — we don't want the auth path to await the hydration.
  void handleUserChanged(previousUserId, userId)
    .then(() => {
      if (state.client === client && state.userId === userId) {
        startRemoteSubscription(client, userId);
      }
    })
    .catch((err) => {
      setSyncFailure(err, "hydrate");
      notifyStatusChange();
    });
}

/**
 * The connection lost its credentials but the account did not change: an
 * expired token, an aborted refresh, a network drop. Stop talking to the
 * server and keep every acknowledgement, so the same user resumes without a
 * full pull and re-push of the workspace.
 */
export function pauseConvexSyncContext(): void {
  if (!state.userId && !state.pausedUserId) return;
  remoteUnsubscribe?.();
  remoteUnsubscribe = null;
  if (state.userId) state.pausedUserId = state.userId;
  state.client = null;
  state.userId = null;
  if (pushTimer) {
    clearTimeout(pushTimer);
    pushTimer = null;
  }
  // Whatever was waiting is re-read on resume.
  for (const section of ALL_PUSH_SECTIONS) state.dirtySections.add(section);
  notifyStatusChange();
}

export function clearConvexSyncContext() {
  remoteUnsubscribe?.();
  remoteUnsubscribe = null;
  state.client = null;
  state.userId = null;
  state.pausedUserId = null;
  pendingConflicts.clear();
  conflictsLoaded = false;
  consecutiveConflicts = 0;
  state.lastPushed = null;
  state.remoteRevision = null;
  state.hydratedFromRemote = false;
  state.lastSyncedAt = null;
  state.lastErrorAt = null;
  state.lastErrorMessage = null;
  state.pushing = false;
  pushAgainWhenDone = false;
  state.lastSnapshot = null;
  for (const section of ALL_PUSH_SECTIONS) state.dirtySections.add(section);
  if (pushTimer) {
    clearTimeout(pushTimer);
    pushTimer = null;
  }
  notifyStatusChange();
}

/**
 * Mark local state as dirty. A debounced push will fire shortly after.
 * Safe to call frequently.
 *
 * Passing one or more {@link PushSection}s limits the next rebuild to those
 * slices of IndexedDB; omitting them marks every section (the safe default —
 * callers that can't say exactly what moved should keep using it).
 */
export function markDirty(
  sections?: Iterable<PushSection>,
  writingFolioId?: string,
): void {
  if (!state.userId || !state.client) return;
  recordWritingActivity(writingFolioId);
  scheduleDirty(sections);
}

function scheduleDirty(sections?: Iterable<PushSection>): void {
  if (!state.userId || !state.client) return;
  if (sections) {
    for (const section of sections) state.dirtySections.add(section);
  } else {
    for (const section of ALL_PUSH_SECTIONS) state.dirtySections.add(section);
  }
  if (pushTimer) return; // already scheduled
  pushTimer = setTimeout(() => {
    pushTimer = null;
    void pushLocalSnapshot();
  }, PUSH_DEBOUNCE_MS);
  notifyStatusChange();
}

/** Client-side throttle so a writing session sends a handful of activity
 * pings rather than one per keystroke-debounce tick. */
const WRITING_ACTIVITY_THROTTLE_MS = 2 * 60 * 1000;
let lastWritingActivityAt = 0;

function recordWritingActivity(folioId?: string): void {
  if (!state.client) return;
  const now = Date.now();
  if (now - lastWritingActivityAt < WRITING_ACTIVITY_THROTTLE_MS) return;
  lastWritingActivityAt = now;
  void state.client
    .mutation(api.writingActivity.recordActivity, folioId ? { folioId } : {})
    .catch((err) => {
      reportApplicationDiagnostic("twyne:sync:record-writing-activity", err, {
        operation: "record-writing-activity",
      });
    });
}

/** Force an immediate push, e.g. on pagehide. */
export async function flushNow(): Promise<void> {
  if (pushTimer) {
    clearTimeout(pushTimer);
    pushTimer = null;
  }
  // A flush signals the tab is going away — never trust the dirty cache to
  // cover it. Rebuild every section so a change whose `markDirty` raced the
  // teardown is still reconciled against the server.
  for (const section of ALL_PUSH_SECTIONS) state.dirtySections.add(section);
  await pushLocalSnapshot();
}

/* ── Lix (existing) sync — kept for the change-tracking workflow ── */

export async function syncToConvex(): Promise<void> {
  if (!state.client || !state.userId) return;
  try {
    await persistToIdb();
    const { loadLixBlobFromIdb } = await import("./idb");
    const blob = await loadLixBlobFromIdb();
    if (!blob) return;
    const buffer = await blob.arrayBuffer();
    await state.client.mutation(api.lixBlobs.upsert, {
      blob: buffer,
    });
  } catch (err) {
    reportApplicationDiagnostic("twyne:sync:lix-push", err, {
      operation: "lix-push",
    });
    throw normalizeApplicationError(err, {
      source: "convex",
      metadata: { operation: "lix-push" },
    });
  }
}

export async function loadFromConvex(): Promise<Blob | null> {
  if (!state.client || !state.userId) return null;
  try {
    const entry = await state.client.query(api.lixBlobs.get, {});
    if (!entry?.blob) return null;
    return new Blob([entry.blob]);
  } catch (err) {
    reportApplicationDiagnostic("twyne:sync:lix-pull", err, {
      operation: "lix-pull",
    });
    throw normalizeApplicationError(err, {
      source: "convex",
      metadata: { operation: "lix-pull" },
    });
  }
}

/* ── Internal: build local snapshot, decide push vs pull ─────────── */

/**
 * Load one section of the local snapshot from IndexedDB/Lix. Sections are
 * rebuilt independently so a keystroke in one folio never re-reads the
 * manuscripts (or notes, replies, rubric results) of every other folio.
 */
async function loadSnapshotSection(
  section: PushSection,
  folioIds: Set<string>,
): Promise<LocalSnapshot[PushSection]> {
  switch (section) {
    case "briefs":
      return (await loadAllBriefsFromIdb()).map(({ folioId, brief }) => ({
        folioId,
        brief,
      }));
    case "folios":
      return loadFoliosFromIdb();
    case "folioContent": {
      const rows: LocalSnapshot["folioContent"] = [];
      for (const id of folioIds) {
        if (!id) continue;
        const content = await loadFolioContentSnapshotFromIdb(id);
        rows.push({
          folioId: id,
          html: content?.html ?? "",
          format: content?.format,
          typstSource: content?.typstSource,
          ...(content?.kit ? { kit: content.kit } : {}),
          updatedAt: content?.updatedAt ?? 0,
          ...(content && "baseRevision" in content
            ? { baseRevision: content.baseRevision }
            : {}),
          ...(content?.baseHash !== undefined
            ? { baseHash: content.baseHash }
            : {}),
        });
      }
      return rows;
    }
    case "customPersonas":
      return (await loadPersonasFromIdb()) as Persona[];
    case "personaNotes": {
      const notes: PersonaFeedback[] = [];
      for (const id of folioIds) {
        if (!id) continue;
        notes.push(...(await loadPersonaNotesLocally(id)));
      }
      return notes;
    }
    case "personaReplies": {
      const replies: PersonaReply[] = [];
      for (const id of folioIds) {
        if (!id) continue;
        replies.push(...(await loadPersonaRepliesLocally(id)));
      }
      return replies;
    }
    case "rubricResults": {
      const rubricResults: LocalSnapshot["rubricResults"] = [];
      for (const id of folioIds) {
        if (!id) continue;
        const rubric = await loadRubricResultFromIdb(id);
        if (rubric) rubricResults.push({ folioId: id, result: rubric });
      }
      return rubricResults;
    }
    case "bibliography": {
      const bibliography =
        (await readFileAsJson<BibEntry[]>(BIBLIOGRAPHY_PATH)) ?? [];
      return Array.isArray(bibliography) ? bibliography : [];
    }
  }
}

/** Load the folio ids that scope the per-folio sections. */
async function loadFolioIds(): Promise<Set<string>> {
  const folios = await loadFoliosFromIdb();
  const activeFolioId = await loadActiveFolioIdFromIdb();
  const ids = new Set<string>(folios.map((f) => f.id));
  if (activeFolioId) ids.add(activeFolioId);
  return ids;
}

/**
 * Build a snapshot from IndexedDB/Lix.
 *
 * `sections` selects which slices are freshly read; every other slice is
 * carried over from `state.lastSnapshot`. A null cache forces a full build
 * (the honest starting position on sign-in).
 */
async function buildLocalSnapshot(
  sections?: Iterable<PushSection>,
): Promise<LocalSnapshot> {
  const wanted = new Set(sections ?? ALL_PUSH_SECTIONS);
  const previous = state.lastSnapshot;
  const cached = previous ?? {
    briefs: [],
    folios: [],
    folioContent: [],
    customPersonas: null,
    personaNotes: [],
    personaReplies: [],
    rubricResults: [],
    bibliography: [],
  };

  const next: LocalSnapshot = { ...cached };
  const folioIds = await loadFolioIds();
  // A carried-over section may reference folios that no longer exist (the
  // cache is only invalidated for the sections that moved). Orphaned rows must
  // not ride along: they are exactly the ghosts a later pull would resurrect.
  // Rows with no folio at all are legacy/global and stay.
  next.briefs = next.briefs.filter((b) => {
    const folioId = b.folioId ?? "";
    return folioId === "" || folioIds.has(folioId);
  });
  next.folioContent = next.folioContent.filter((c) => {
    const folioId = c.folioId ?? "";
    return folioId === "" || folioIds.has(folioId);
  });
  next.personaNotes = next.personaNotes.filter((n) => {
    const folioId = n.folioId ?? "";
    return folioId === "" || folioIds.has(folioId);
  });
  next.personaReplies = next.personaReplies.filter((r) => {
    const folioId = r.folioId ?? "";
    return folioId === "" || folioIds.has(folioId);
  });
  next.rubricResults = next.rubricResults.filter((r) => {
    const folioId = r.folioId ?? "";
    return folioId === "" || folioIds.has(folioId);
  });
  for (const section of wanted) {
    const value = await loadSnapshotSection(section, folioIds);
    switch (section) {
      case "briefs":
        next.briefs = value as LocalSnapshot["briefs"];
        break;
      case "folios":
        next.folios = value as LocalSnapshot["folios"];
        break;
      case "folioContent":
        next.folioContent = value as LocalSnapshot["folioContent"];
        break;
      case "customPersonas":
        next.customPersonas = value as LocalSnapshot["customPersonas"];
        break;
      case "personaNotes":
        next.personaNotes = value as LocalSnapshot["personaNotes"];
        break;
      case "personaReplies":
        next.personaReplies = value as LocalSnapshot["personaReplies"];
        break;
      case "rubricResults":
        next.rubricResults = value as LocalSnapshot["rubricResults"];
        break;
      case "bibliography":
        next.bibliography = value as LocalSnapshot["bibliography"];
        break;
    }
  }
  return next;
}

/** Fields that identify a persona note's content, as pushed and stored. */
const PERSONA_NOTE_FIELDS = [
  "noteId",
  "personaId",
  "personaName",
  "personaColor",
  "type",
  "feedback",
  "traceId",
  "anchor",
  "anchors",
  "facts",
  "briefTitle",
  "createdAt",
] as const;

const PERSONA_REPLY_FIELDS = [
  "replyId",
  "noteId",
  "author",
  "authorKind",
  "personaId",
  "text",
  "createdAt",
] as const;

/** Everything the server could be told, in the shape it accepts. */
function buildPushPayload(snap: LocalSnapshot) {
  return {
    briefs: snap.briefs,
    folios: snap.folios,
    folioContent: snap.folioContent.map(
      ({ folioId, html, format, typstSource, kit }) => ({
        folioId,
        html,
        ...(format !== undefined ? { format } : {}),
        ...(typstSource !== undefined ? { typstSource } : {}),
        ...(kit !== undefined ? { kit } : {}),
      }),
    ),
    customPersonas: snap.customPersonas,
    personaNotes: snap.personaNotes.map((n) => ({
      folioId: n.folioId ?? "",
      noteId: n.noteId ?? `pn-${n.personaId}-${n.timestamp}`,
      personaId: n.personaId,
      personaName: n.personaName,
      personaColor: n.personaColor,
      type: n.type,
      feedback: n.feedback,
      traceId: n.traceId,
      anchor: n.anchor,
      anchors: n.anchors,
      facts: n.facts,
      briefTitle: n.briefTitle,
      createdAt: n.timestamp,
    })),
    personaReplies: snap.personaReplies.map((r) => ({
      folioId: r.folioId ?? "",
      replyId: r.id,
      noteId: r.noteId,
      author: r.author,
      authorKind: r.authorKind,
      personaId: r.personaId,
      text: r.text,
      createdAt: r.timestamp,
    })),
    rubricResults: snap.rubricResults,
    bibliography: snap.bibliography,
  };
}

/**
 * Compared by serialization rather than by reference or by `updatedAt`.
 *
 * The rows come from IndexedDB and are rebuilt the same way every time, so
 * key order is stable and this is reliable in the direction that matters: two
 * different values never compare equal. The worst a false difference can do is
 * send a row that did not need sending, which is what the old code did to
 * every row on every push.
 */
function serialize(value: unknown): string {
  return JSON.stringify(value ?? null);
}

/** Rows whose content differs from the last acknowledged push. */
function changedRows<T>(
  next: T[],
  previous: T[] | undefined,
  identify: (row: T) => string,
): T[] {
  if (!previous) return next;
  const before = new Map(
    previous.map((row) => [identify(row), serialize(row)]),
  );
  return next.filter((row) => before.get(identify(row)) !== serialize(row));
}

/**
 * Rows present in the last acknowledged push but missing from the next
 * snapshot. These were deleted locally and have to be told to leave the server
 * too — a section that only ever upserts would otherwise keep them forever.
 */
function removedRows<T>(
  next: T[],
  previous: T[] | undefined,
  identify: (row: T) => string,
): string[] {
  if (!previous) return [];
  const keys = new Set(next.map(identify));
  return previous
    .filter((row) => !keys.has(identify(row)))
    .map((row) => identify(row));
}

/**
 * Sections the server replaces wholesale go up entire or not at all; sections
 * it upserts row by row go up as only the rows that moved. `undefined` means
 * "leave this alone", which is how `pushAll` reads a missing argument.
 *
 * Returns null when there is nothing to say.
 */
function diffPushPayload(
  next: PushPayload,
  previous: PushPayload | null,
): PushChanges | null {
  const briefs = changedRows(next.briefs, previous?.briefs, (b) => b.folioId);
  const folioContent = changedRows(
    next.folioContent,
    previous?.folioContent,
    (c) => c.folioId,
  );
  const personaNotes = changedRows(
    next.personaNotes,
    previous?.personaNotes,
    (n) => n.noteId,
  );
  const personaReplies = changedRows(
    next.personaReplies,
    previous?.personaReplies,
    (r) => r.replyId,
  );
  const rubricResults = changedRows(
    next.rubricResults,
    previous?.rubricResults,
    (r) => r.folioId,
  );
  const removedBriefFolioIds = removedRows(
    next.briefs,
    previous?.briefs,
    (b) => b.folioId,
  );
  const removedFolioContentIds = removedRows(
    next.folioContent,
    previous?.folioContent,
    (c) => c.folioId,
  );
  const removedPersonaNoteIds = removedRows(
    next.personaNotes,
    previous?.personaNotes,
    (n) => n.noteId,
  );
  const removedPersonaReplyIds = removedRows(
    next.personaReplies,
    previous?.personaReplies,
    (r) => r.replyId,
  );
  const removedRubricFolioIds = removedRows(
    next.rubricResults,
    previous?.rubricResults,
    (r) => r.folioId,
  );
  const foliosMoved = serialize(next.folios) !== serialize(previous?.folios);
  const personasMoved =
    serialize(next.customPersonas) !== serialize(previous?.customPersonas);
  const bibliographyMoved =
    serialize(next.bibliography) !== serialize(previous?.bibliography);

  const nothingMoved =
    briefs.length === 0 &&
    folioContent.length === 0 &&
    personaNotes.length === 0 &&
    personaReplies.length === 0 &&
    rubricResults.length === 0 &&
    removedBriefFolioIds.length === 0 &&
    removedFolioContentIds.length === 0 &&
    removedPersonaNoteIds.length === 0 &&
    removedPersonaReplyIds.length === 0 &&
    removedRubricFolioIds.length === 0 &&
    !foliosMoved &&
    !personasMoved &&
    !bibliographyMoved;
  if (nothingMoved) return null;

  return {
    briefs: briefs.length ? briefs : undefined,
    folios: foliosMoved ? next.folios : undefined,
    folioContent: folioContent.length ? folioContent : undefined,
    customPersonas:
      personasMoved && next.customPersonas ? next.customPersonas : undefined,
    personaNotes: personaNotes.length ? personaNotes : undefined,
    personaReplies: personaReplies.length ? personaReplies : undefined,
    rubricResults: rubricResults.length ? rubricResults : undefined,
    bibliography: bibliographyMoved ? next.bibliography : undefined,
    removedBriefFolioIds: removedBriefFolioIds.length
      ? removedBriefFolioIds
      : undefined,
    removedFolioContentIds: removedFolioContentIds.length
      ? removedFolioContentIds
      : undefined,
    removedPersonaNoteIds: removedPersonaNoteIds.length
      ? removedPersonaNoteIds
      : undefined,
    removedPersonaReplyIds: removedPersonaReplyIds.length
      ? removedPersonaReplyIds
      : undefined,
    removedRubricFolioIds: removedRubricFolioIds.length
      ? removedRubricFolioIds
      : undefined,
  };
}

/**
 * Swap the manuscripts of held (conflicted) folios for what the server was
 * last told, so the diff neither sends nor deletes them.
 */
function holdConflictedFolios(
  payload: PushPayload,
  previous: PushPayload | null,
): PushPayload {
  if (pendingConflicts.size === 0) return payload;
  const before = new Map(
    (previous?.folioContent ?? []).map((row) => [row.folioId, row]),
  );
  return {
    ...payload,
    folioContent: payload.folioContent.flatMap((row) => {
      if (!pendingConflicts.has(row.folioId)) return [row];
      const sent = before.get(row.folioId);
      return sent ? [sent] : [];
    }),
  };
}

async function loadPendingConflicts(): Promise<void> {
  if (conflictsLoaded) return;
  conflictsLoaded = true;
  try {
    const stored =
      await loadMetaFromIdb<FolioSyncConflict[]>(CONFLICTS_META_KEY);
    if (Array.isArray(stored))
      for (const conflict of stored)
        if (conflict?.folioId && !pendingConflicts.has(conflict.folioId))
          pendingConflicts.set(conflict.folioId, conflict);
    // A conflict left unresolved before a reload asks again.
    for (const folioId of pendingConflicts.keys())
      void presentConflictReview(folioId);
  } catch {
    /* an unreadable record holds nothing back; the server still guards */
  }
}

async function persistPendingConflicts(): Promise<void> {
  try {
    await saveMetaToIdb(CONFLICTS_META_KEY, [...pendingConflicts.values()]);
  } catch (err) {
    reportApplicationDiagnostic("twyne:sync:persist-conflicts", err, {
      operation: "persist-conflicts",
    });
  }
}

/** Conflicts waiting for the writer, for the editor's review surface. */
export function getPendingSyncConflicts(): FolioSyncConflict[] {
  return [...pendingConflicts.values()];
}

async function pushLocalSnapshot(): Promise<void> {
  if (!state.client || !state.userId) return;
  if (typeof window === "undefined") return;
  // Never run two pushes concurrently. `pushTimer` is cleared before the async
  // body runs, so a `markDirty` mid-push can arm a second one — and both would
  // diff against the same `state.lastPushed`, with whichever mutation resolved
  // last winning the write-back. A slow earlier push could then re-ratify a
  // payload a later push had already superseded, and every subsequent diff
  // would consider the difference already sent. Queue instead.
  if (state.pushing) {
    pushAgainWhenDone = true;
    return;
  }
  state.pushing = true;
  notifyStatusChange();
  const dirty = state.dirtySections;
  state.dirtySections = new Set<PushSection>();
  try {
    // Rebuild only the sections that moved since the last push. The diff
    // against `lastPushed` is still against the full payload, so a clean
    // section reports "unchanged" and gets skipped on the wire.
    await loadPendingConflicts();
    const snapshot = await buildLocalSnapshot(dirty);
    const payload = holdConflictedFolios(
      buildPushPayload(snapshot),
      state.lastPushed,
    );
    const changes = diffPushPayload(payload, state.lastPushed);
    if (changes) {
      // Each manuscript carries the server revision its text was based on.
      // The server refuses a stale base instead of overwriting newer text.
      const bySnapshot = new Map(
        snapshot.folioContent.map((row) => [row.folioId, row]),
      );
      const sentHashes = new Map<string, string>();
      const folioContent = changes.folioContent?.map((row) => {
        const local = bySnapshot.get(row.folioId);
        sentHashes.set(row.folioId, folioContentHash(row));
        return {
          ...row,
          baseRevision:
            typeof local?.baseRevision === "number" ? local.baseRevision : null,
          ...(local?.updatedAt ? { clientUpdatedAt: local.updatedAt } : {}),
        };
      });
      const result = await state.client.mutation(api.sync.pushAll, {
        ...changes,
        ...(folioContent ? { folioContent } : {}),
        expectedRevision: state.remoteRevision ?? undefined,
      });
      // Only now is the server known to hold this. A push that threw leaves
      // `lastPushed` where it was, so the next one carries the whole gap.
      state.lastPushed = payload;
      if (result && typeof result.revision === "number") {
        state.remoteRevision = result.revision;
      }
      for (const ack of result?.folioRevisions ?? []) {
        const hash = sentHashes.get(ack.folioId);
        if (!hash) continue;
        await acknowledgeFolioContentInIdb(ack.folioId, ack.revision, hash);
        const row = bySnapshot.get(ack.folioId);
        if (row) {
          row.baseRevision = ack.revision;
          row.baseHash = hash;
        }
      }
    }
    state.lastSnapshot = snapshot;
    consecutiveConflicts = 0;
    // Success: clear the error and stamp the synced time.
    state.lastSyncedAt = Date.now();
    state.lastErrorAt = null;
    state.lastErrorMessage = null;
  } catch (err) {
    if (isSyncConflict(err)) {
      consecutiveConflicts += 1;
      for (const section of dirty) state.dirtySections.add(section);
      if (consecutiveConflicts > MAX_CONSECUTIVE_CONFLICTS) {
        // Something keeps disagreeing. Stop the loop; local work is intact.
        setSyncFailure(
          new Error("Sync kept conflicting with another device."),
          "conflict-loop",
        );
        return;
      }
      try {
        await reconcileSyncConflict();
        pushAgainWhenDone = true;
      } catch (reconcileError) {
        setSyncFailure(reconcileError, "reconcile");
      }
      return;
    }
    // The snapshots may not have reached the server — keep those sections
    // dirty so the next push rebuilds rather than skips exactly them.
    if (dirty) {
      for (const section of dirty) state.dirtySections.add(section);
    }
    setSyncFailure(err, "push-all");
  } finally {
    state.pushing = false;
    notifyStatusChange();
    if (pushAgainWhenDone) {
      pushAgainWhenDone = false;
      void pushLocalSnapshot();
    }
  }
}

/**
 * Wire the navigator's online/offline events to the sync
 * indicator. Idempotent — calling this twice has the same
 * effect as calling it once.
 */
let _networkListenersBound = false;
export function bindNetworkStatusEvents(): void {
  if (_networkListenersBound) return;
  if (typeof window === "undefined") return;
  _networkListenersBound = true;
  window.addEventListener("online", notifyStatusChange);
  window.addEventListener("offline", notifyStatusChange);
}

async function handleUserChanged(
  previousUserId: string | null,
  newUserId: string,
): Promise<void> {
  if (typeof window === "undefined") return;
  if (!state.client) return;

  // Always start by building a fresh local snapshot — that's what we'll
  // push if the server is empty.
  //
  // Deliberately does not prime `lastPushed`: nothing here has reached the
  // server yet, and claiming otherwise would let the diff conclude there is
  // nothing to send on exactly the path that seeds an empty account.
  const local = await buildLocalSnapshot();

  // Read the flag before we do anything else. The flag is set on first
  // push of local data, so subsequent sign-ins know not to push again.
  const didSignUpHere =
    window.localStorage.getItem(SIGN_UP_PUSH_FLAG) === newUserId;

  let remote: SyncedSnapshot | null = null;
  try {
    remote = (await state.client.query(api.sync.pullAll, {})) as SyncedSnapshot;
  } catch (err) {
    setSyncFailure(err, "pull-all");
    notifyStatusChange();
    return;
  }

  if (!remote) {
    // Push whatever we have locally; this is the sign-up path.
    await pushLocalSnapshot();
    window.localStorage.setItem(SIGN_UP_PUSH_FLAG, newUserId);
    state.hydratedFromRemote = true;
    return;
  }
  state.remoteRevision = remote.syncRevision;

  // Merge. Manuscripts reconcile by server revision and content hash (see
  // `reconcileFolioContent`); the other slices keep their older policies.
  const hasRemoteData =
    remote.briefs.length > 0 ||
    remote.legacyBrief !== null ||
    remote.folios.length > 0 ||
    remote.folioContent.length > 0 ||
    remote.customPersonas !== null ||
    remote.personaNotes.length > 0 ||
    remote.personaReplies.length > 0 ||
    remote.rubricResults.length > 0 ||
    (remote.bibliography?.length ?? 0) > 0;

  if (!hasRemoteData && !didSignUpHere) {
    // Empty account — push what we have to seed it.
    await pushLocalSnapshot();
    window.localStorage.setItem(SIGN_UP_PUSH_FLAG, newUserId);
    state.hydratedFromRemote = true;
    return;
  }

  if (hasRemoteData) {
    await mergeFromRemote(local, remote);
    // The workspace may have mounted before authentication finished. Updating
    // IndexedDB alone leaves that view showing its pre-sign-in local draft.
    window.dispatchEvent(
      new CustomEvent("twyne:remote-sync", {
        detail: { revision: remote.syncRevision, reason: "hydration" },
      }),
    );
  }

  state.hydratedFromRemote = true;
  // After hydration, push any local deltas back up.
  void pushLocalSnapshot();
}

function startRemoteSubscription(
  client: ConvexSyncClient,
  userId: string,
): void {
  if (typeof client.onUpdate !== "function") return;
  remoteUnsubscribe?.();
  let disposed = false;
  const current = () =>
    !disposed && state.client === client && state.userId === userId;
  // Only the revision is live. A push re-sends one number to every open tab;
  // a tab that is behind then fetches the snapshot once, and a hidden tab
  // waits until it is looked at instead of rewriting its cache meanwhile.
  let latest = -1;
  let fetching = false;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let retryDelay = 1000;
  const cancelRetry = () => {
    if (retryTimer !== null) clearTimeout(retryTimer);
    retryTimer = null;
  };
  const catchUp = async () => {
    if (fetching || !current()) return;
    if (latest <= (state.remoteRevision ?? -1)) return;
    if (typeof document !== "undefined" && document.hidden) return;
    // A pending push owns reconciliation with the server. Re-reading the
    // cached pullAll result here cannot advance the revision, and can keep
    // the microtask queue busy forever before the save timer gets to run.
    // The sync-status event wakes catch-up when the push has finished.
    if (state.pushing || state.dirtySections.size > 0) return;
    cancelRetry();
    const revisionBefore = state.remoteRevision;
    fetching = true;
    try {
      const snapshot = (await client.query(
        api.sync.pullAll,
        {},
      )) as SyncedSnapshot;
      if (!snapshot || !current()) return;
      const apply = remoteApplyChain.then(() => {
        if (current()) return handleRemoteSnapshot(snapshot);
      });
      // A failed local apply must not poison all future catch-up attempts.
      remoteApplyChain = apply.catch(() => {});
      await apply;
    } catch (err) {
      if (!current()) return;
      setSyncFailure(err, "remote-update");
      notifyStatusChange();
    } finally {
      fetching = false;
    }
    // Cached/stale replies, failed requests, and deferred applies may leave
    // us behind. Always yield to browser tasks; back off if no progress was
    // made instead of recursively draining cached promises on the main thread.
    if (current() && latest > (state.remoteRevision ?? -1)) {
      const progressed = state.remoteRevision !== revisionBefore;
      const delay = progressed ? 0 : retryDelay;
      retryDelay = progressed ? 1000 : Math.min(retryDelay * 2, 30_000);
      retryTimer = setTimeout(() => {
        retryTimer = null;
        void catchUp();
      }, delay);
    } else {
      retryDelay = 1000;
    }
  };
  const wake = () => {
    if (retryTimer === null) void catchUp();
  };
  if (typeof document !== "undefined")
    document.addEventListener("visibilitychange", wake);
  window.addEventListener("twyne:sync-status", wake);
  window.addEventListener("online", wake);
  const unsubscribe = client.onUpdate(
    api.sync.syncRevision,
    {},
    (revision) => {
      if (typeof revision !== "number" || !current()) return;
      latest = revision;
      void catchUp();
    },
    (err) => {
      if (!current()) return;
      setSyncFailure(err, "remote-subscription");
      notifyStatusChange();
    },
  );
  remoteUnsubscribe = () => {
    disposed = true;
    cancelRetry();
    unsubscribe();
    window.removeEventListener("twyne:sync-status", wake);
    window.removeEventListener("online", wake);
    if (typeof document !== "undefined")
      document.removeEventListener("visibilitychange", wake);
  };
}

async function handleRemoteSnapshot(remote: SyncedSnapshot): Promise<void> {
  if (remote.syncRevision <= (state.remoteRevision ?? -1)) return;

  // Unsent local work is not replaced here. Keeping the older revision makes
  // the pending push conflict, and that path reconciles folio by folio
  // (`reconcileFolioContent`): edited local text is never overwritten, and a
  // true two-sided change is snapshotted and put to the writer.
  if (state.pushing || state.dirtySections.size > 0) return;

  const local = await buildLocalSnapshot();
  const changes = await replaceFromRemote(local, remote);
  // Re-read only what was rewritten; everything else is already `local`.
  state.lastSnapshot = local;
  const replaced = await buildLocalSnapshot(changes.sections);
  state.remoteRevision = remote.syncRevision;
  state.lastSnapshot = replaced;
  // For a folio whose local edits were kept, the server holds the remote
  // copy, not this device's: record that, so the next push still sends them.
  const replacedPayload = buildPushPayload(replaced);
  const serverRows = new Map(
    remote.folioContent.map((row) => [row.folioId, row]),
  );
  state.lastPushed = {
    ...replacedPayload,
    folioContent: replacedPayload.folioContent.flatMap((row) => {
      if (!changes.keptLocal.has(row.folioId)) return [row];
      const server = serverRows.get(row.folioId);
      return server ? [serverContentAsPushed(server)] : [];
    }),
  };
  state.lastSyncedAt = Date.now();
  state.lastErrorAt = null;
  state.lastErrorMessage = null;
  if (changes.sections.size > 0)
    window.dispatchEvent(
      new CustomEvent("twyne:remote-sync", {
        detail: {
          revision: remote.syncRevision,
          reason: "subscription",
          sections: [...changes.sections],
          folioContent: [...changes.folioContent],
          briefs: [...changes.briefs],
        },
      }),
    );
  notifyStatusChange();
}

/** What a remote snapshot actually changed locally. */
interface RemoteChanges {
  sections: Set<PushSection>;
  /** Folios whose manuscript was rewritten or removed. */
  folioContent: Set<string>;
  /** Folios whose brief was rewritten or removed. */
  briefs: Set<string>;
  /** Folios whose local text was kept over the remote copy. */
  keptLocal: Set<string>;
}

/** Replace a clean local cache with the authoritative remote snapshot. Unlike
 * sign-in conflict merging, this path mirrors deletions as well as additions.
 * Rows that already match are left alone, so another tab's edit to one folio
 * does not rewrite every manuscript, note and file on this device. */
async function replaceFromRemote(
  local: LocalSnapshot,
  remote: SyncedSnapshot,
): Promise<RemoteChanges> {
  const changes: RemoteChanges = {
    sections: new Set(),
    folioContent: new Set(),
    briefs: new Set(),
    keptLocal: new Set(),
  };
  let lixChanged = false;

  const remoteFolioIds = new Set(remote.folios.map((folio) => folio.id));
  if (!sameJson(local.folios, remote.folios)) {
    for (const folio of local.folios) {
      if (!remoteFolioIds.has(folio.id)) await deleteFolioFromIdb(folio.id);
    }
    await saveFoliosToIdb(remote.folios);
    changes.sections.add("folios");
  }

  const localBriefs = new Map(local.briefs.map((e) => [e.folioId, e.brief]));
  const remoteBriefIds = new Set(remote.briefs.map((entry) => entry.folioId));
  for (const entry of local.briefs) {
    if (!remoteBriefIds.has(entry.folioId)) {
      await deleteBriefFromIdb(entry.folioId);
      changes.briefs.add(entry.folioId);
    }
  }
  for (const entry of remote.briefs) {
    if (sameJson(localBriefs.get(entry.folioId), entry.brief)) continue;
    await saveBriefToIdb(entry.folioId, entry.brief);
    await writeFileAsJson(`/folios/${entry.folioId}/brief.json`, entry.brief);
    changes.briefs.add(entry.folioId);
    lixChanged = true;
  }
  if (changes.briefs.size) changes.sections.add("briefs");

  const remoteContentIds = new Set(
    remote.folioContent.map((entry) => entry.folioId),
  );
  for (const entry of local.folioContent) {
    // A folio with no stored manuscript reads back as empty; it is not a row.
    if (
      !remoteContentIds.has(entry.folioId) &&
      (entry.html || entry.typstSource)
    ) {
      if (await removeLocalFolioIfClean(entry.folioId))
        changes.folioContent.add(entry.folioId);
      else changes.keptLocal.add(entry.folioId);
    }
  }
  for (const entry of remote.folioContent) {
    const decision = await reconcileFolioContent(entry);
    if (decision === "installed") changes.folioContent.add(entry.folioId);
    else if (decision !== "same") changes.keptLocal.add(entry.folioId);
  }
  if (changes.folioContent.size) changes.sections.add("folioContent");

  if (!sameJson(local.customPersonas ?? [], remote.customPersonas ?? [])) {
    await savePersonasToIdb(remote.customPersonas ?? []);
    changes.sections.add("customPersonas");
  }

  // Notes and replies are compared in the shape they are pushed in, which is
  // the shape the server stores; anything that differs is rewritten.
  const pushed = buildPushPayload(local);
  const byFolio = <T extends { folioId?: string }>(
    rows: readonly T[],
    folios: readonly Folio[],
  ) => {
    const grouped = new Map<string, T[]>();
    for (const folio of folios) grouped.set(folio.id, []);
    for (const row of rows) {
      if (!row.folioId) continue;
      grouped.set(row.folioId, [...(grouped.get(row.folioId) ?? []), row]);
    }
    return grouped;
  };
  const noteFields = (n: Record<string, unknown>) =>
    serialize(PERSONA_NOTE_FIELDS.map((key) => [key, n[key] ?? null] as const));
  const localNotes = byFolio(pushed.personaNotes, local.folios);
  const remoteNotes = byFolio(remote.personaNotes, local.folios);
  for (const [folioId, notes] of remoteNotes) {
    const before = (localNotes.get(folioId) ?? []).map(noteFields).sort();
    const after = notes.map((n) => noteFields(n)).sort();
    if (sameJson(before, after)) continue;
    await writeFileAsJson(
      folioArtifactPath(folioId, "persona-notes.json"),
      notes.map((note) => ({ ...note, folioId, timestamp: note.createdAt })),
    );
    changes.sections.add("personaNotes");
    lixChanged = true;
  }

  const replyFields = (r: Record<string, unknown>) =>
    serialize(
      PERSONA_REPLY_FIELDS.map((key) => [key, r[key] ?? null] as const),
    );
  const localReplies = byFolio(pushed.personaReplies, local.folios);
  const remoteReplies = byFolio(remote.personaReplies, local.folios);
  for (const [folioId, replies] of remoteReplies) {
    const before = (localReplies.get(folioId) ?? []).map(replyFields).sort();
    const after = replies.map((r) => replyFields(r)).sort();
    if (sameJson(before, after)) continue;
    await writeFileAsJson(
      folioArtifactPath(folioId, "persona-replies.json"),
      replies.map((reply) => ({
        id: reply.replyId,
        folioId,
        noteId: reply.noteId,
        author: reply.author,
        authorKind: reply.authorKind,
        personaId: reply.personaId,
        text: reply.text,
        timestamp: reply.createdAt,
      })),
    );
    changes.sections.add("personaReplies");
    lixChanged = true;
  }

  const localRubrics = new Map(
    local.rubricResults.map((entry) => [entry.folioId, entry.result]),
  );
  const remoteRubricIds = new Set(
    remote.rubricResults.flatMap((entry) =>
      entry.folioId ? [entry.folioId] : [],
    ),
  );
  for (const entry of local.rubricResults) {
    if (!remoteRubricIds.has(entry.folioId)) {
      await deleteRubricResultFromIdb(entry.folioId);
      await writeFileAsJson(
        folioArtifactPath(entry.folioId, "rubric-result.json"),
        null,
      );
      changes.sections.add("rubricResults");
      lixChanged = true;
    }
  }
  for (const entry of remote.rubricResults) {
    if (!entry.folioId) continue;
    const result = { ...entry.result, folioId: entry.folioId };
    if (sameJson(localRubrics.get(entry.folioId), result)) continue;
    await saveRubricResultToIdb(result, entry.folioId);
    await writeFileAsJson(
      folioArtifactPath(entry.folioId, "rubric-result.json"),
      result,
    );
    changes.sections.add("rubricResults");
    lixChanged = true;
  }

  if (!sameJson(local.bibliography, remote.bibliography ?? [])) {
    await writeFileAsJson(BIBLIOGRAPHY_PATH, remote.bibliography ?? []);
    changes.sections.add("bibliography");
    lixChanged = true;
  }

  const activeFolioId = await loadActiveFolioIdFromIdb();
  if (!activeFolioId || !remoteFolioIds.has(activeFolioId)) {
    if (remote.folios[0]) {
      await saveActiveFolioIdToIdb(remote.folios[0].id);
    } else {
      await clearActiveFolioIdFromIdb();
    }
    changes.sections.add("folios");
  }
  // Serialising the whole Lix workspace is the expensive step; skip it when
  // nothing in Lix moved.
  if (lixChanged) await persistToIdb();
  return changes;
}

/** A server row in the shape `pushAll` accepts, for `lastPushed`. */
function serverContentAsPushed(
  row: RemoteFolioContent,
): PushPayload["folioContent"][number] {
  return {
    folioId: row.folioId,
    html: row.html,
    ...(row.format !== undefined ? { format: row.format } : {}),
    ...(row.typstSource !== undefined ? { typstSource: row.typstSource } : {}),
    ...(row.kit !== undefined ? { kit: row.kit } : {}),
  };
}

function sameManuscript(
  local: Pick<FolioContentSnapshot, "html" | "typstSource" | "kit">,
  remote: Pick<RemoteFolioContent, "html" | "typstSource" | "kit">,
): boolean {
  return (
    local.html === remote.html &&
    // A legacy server row without native source matches on its HTML.
    (remote.typstSource === undefined ||
      remote.typstSource === local.typstSource) &&
    (local.kit ?? undefined) === (remote.kit ?? undefined)
  );
}

type FolioDecision = "same" | "installed" | "kept-local" | "conflict";

/**
 * Bring one folio's local manuscript in line with the server copy without
 * ever losing either side.
 *
 *   same        — the texts already agree; only the base is recorded.
 *   installed   — local had nothing the server lacked; it was snapshotted
 *                 into revision history, then replaced.
 *   kept-local  — local edits sit on top of exactly this server revision;
 *                 they stay and the next push carries them.
 *   conflict    — both sides changed. Local stays in the editor, both copies
 *                 go into revision history, and the writer is asked.
 */
async function reconcileFolioContent(
  remote: RemoteFolioContent,
): Promise<FolioDecision> {
  const revision = remote.revision ?? 0;
  // Re-read: the section cache may predate another tab's write.
  const local = await loadFolioContentSnapshotFromIdb(remote.folioId);
  if (local && sameManuscript(local, remote)) {
    if (local.baseRevision !== revision || local.baseHash === undefined)
      await acknowledgeFolioContentInIdb(
        remote.folioId,
        revision,
        folioContentHash(local),
      );
    if (pendingConflicts.delete(remote.folioId))
      await persistPendingConflicts();
    return "same";
  }
  const edited =
    !!local && !isBlankManuscript(local) && hasUnacknowledgedEdits(local);
  if (!edited) {
    if (local && !isBlankManuscript(local))
      await snapshotLocalText(
        remote.folioId,
        local,
        "Before a synced copy replaced it",
      );
    await saveFolioContentSnapshotToIdb({
      folioId: remote.folioId,
      html: remote.html,
      ...(remote.format !== undefined ? { format: remote.format } : {}),
      ...(remote.typstSource !== undefined
        ? { typstSource: remote.typstSource }
        : {}),
      ...(remote.kit !== undefined ? { kit: remote.kit } : {}),
      // Keep this device's edit clock; the server's is not comparable.
      updatedAt: local?.updatedAt ?? 0,
      baseRevision: revision,
    });
    return "installed";
  }
  if (typeof local.baseRevision === "number" && local.baseRevision === revision)
    return "kept-local";
  await recordFolioConflict(local, remote, revision);
  return "conflict";
}

async function snapshotLocalText(
  folioId: string,
  content: Pick<FolioContentSnapshot, "html" | "typstSource">,
  label: string,
): Promise<void> {
  try {
    await createRevisionSnapshot({
      folioId,
      html: content.html,
      typstSource: content.typstSource,
      label,
      source: "sync",
      force: true,
    });
  } catch (err) {
    // A snapshot that cannot be written must stop the replacement: losing the
    // safety copy is exactly what this path exists to prevent.
    reportApplicationDiagnostic("twyne:sync:snapshot-before-replace", err, {
      operation: "snapshot-before-replace",
    });
    throw err;
  }
}

async function recordFolioConflict(
  local: FolioContentSnapshot,
  remote: RemoteFolioContent,
  revision: number,
): Promise<void> {
  const existing = pendingConflicts.get(remote.folioId);
  if (existing?.remote.revision === revision) return;
  await snapshotLocalText(
    remote.folioId,
    local,
    "This device’s copy, kept during a sync conflict",
  );
  await snapshotLocalText(
    remote.folioId,
    { html: remote.html, typstSource: remote.typstSource },
    "Copy from another device, saved during a sync conflict",
  );
  const conflict: FolioSyncConflict = {
    folioId: remote.folioId,
    detectedAt: Date.now(),
    remote: {
      html: remote.html,
      ...(remote.typstSource !== undefined
        ? { typstSource: remote.typstSource }
        : {}),
      ...(remote.kit !== undefined ? { kit: remote.kit } : {}),
      revision,
    },
  };
  pendingConflicts.set(remote.folioId, conflict);
  await persistPendingConflicts();
  if (typeof window !== "undefined")
    window.dispatchEvent(
      new CustomEvent("twyne:sync-conflict", { detail: conflict }),
    );
  void presentConflictReview(remote.folioId);
}

/** The server removed this folio's manuscript. Follow only if nothing local
 * would be lost; edited text stays and goes back up as a new row. */
async function removeLocalFolioIfClean(folioId: string): Promise<boolean> {
  const local = await loadFolioContentSnapshotFromIdb(folioId);
  if (local && !isBlankManuscript(local) && hasUnacknowledgedEdits(local)) {
    await acknowledgeLocalAsNew(folioId);
    return false;
  }
  if (local && !isBlankManuscript(local))
    await snapshotLocalText(folioId, local, "Before a synced removal");
  await deleteFolioContentFromIdb(folioId);
  return true;
}

/** Mark local text as never seen by the server, so it is inserted fresh. */
async function acknowledgeLocalAsNew(folioId: string): Promise<void> {
  await clearFolioBaseInIdb(folioId);
  const row = state.lastSnapshot?.folioContent.find(
    (entry) => entry.folioId === folioId,
  );
  if (row) {
    row.baseRevision = null;
    delete row.baseHash;
  }
}

let reviewing: string | null = null;

/** Ask the writer how to settle a conflict, reusing the shared-review sheet. */
async function presentConflictReview(folioId: string): Promise<void> {
  if (typeof document === "undefined" || reviewing === folioId) return;
  const conflict = pendingConflicts.get(folioId);
  if (!conflict) return;
  reviewing = folioId;
  try {
    const local = await loadFolioContentSnapshotFromIdb(folioId);
    if (!local) return;
    const { requestSharedReview } = await import(
      "../components/collaboration/shared-reconciliation-dialog"
    );
    const choice = await requestSharedReview({
      local: { html: local.html, typstSource: local.typstSource },
      shared: {
        html: conflict.remote.html,
        typstSource: conflict.remote.typstSource,
      },
      role: "owner",
      context: "sync",
      isCurrent: () =>
        pendingConflicts.get(folioId)?.remote.revision ===
        conflict.remote.revision,
    });
    if (choice && choice !== "retry")
      await resolveFolioConflict(folioId, choice);
  } catch (err) {
    reportApplicationDiagnostic("twyne:sync:conflict-review", err, {
      operation: "conflict-review",
    });
  } finally {
    if (reviewing === folioId) reviewing = null;
  }
}

/**
 * Settle a conflict with the writer's chosen text. The choice is saved as a
 * local edit on top of the server revision it was compared with, so the next
 * push lands it — or conflicts again if the server moved meanwhile.
 */
export async function resolveFolioConflict(
  folioId: string,
  chosen: { html: string; typstSource?: string },
): Promise<void> {
  const conflict = pendingConflicts.get(folioId);
  if (!conflict) return;
  const current = await loadFolioContentSnapshotFromIdb(folioId);
  if (current)
    await snapshotLocalText(folioId, current, "Before settling a sync conflict");
  const source =
    chosen.typstSource ??
    (await import("./typst/document")).htmlToTypst(chosen.html);
  await saveFolioTypstToIdb(folioId, source, chosen.html);
  // Base the choice on the server copy that was reviewed.
  await acknowledgeFolioContentInIdb(
    folioId,
    conflict.remote.revision,
    folioContentHash({
      html: conflict.remote.html,
      typstSource: conflict.remote.typstSource ?? source,
      kit: conflict.remote.kit,
    }),
  );
  pendingConflicts.delete(folioId);
  await persistPendingConflicts();
  markDirty(["folioContent"], folioId);
  if (typeof window !== "undefined")
    window.dispatchEvent(
      new CustomEvent("twyne:remote-sync", {
        detail: {
          revision: state.remoteRevision,
          reason: "conflict-resolved",
          sections: ["folioContent"],
          folioContent: [folioId],
          briefs: [],
        },
      }),
    );
}

/* ── Server history ───────────────────────────────────────────────── */

export interface ServerHistoryEntry {
  _id: string;
  folioId: string;
  revision: number;
  savedAt: number;
  supersededAt: number;
  reason: "overwrite" | "restore" | "delete";
  wordCount: number;
}

/** The server's saved copies of a folio, newest first. Empty when offline. */
export async function listServerHistory(
  folioId: string,
): Promise<ServerHistoryEntry[] | null> {
  if (!state.client || !state.userId) return null;
  return (await state.client.query(api.sync.listFolioHistory, {
    folioId,
  })) as ServerHistoryEntry[];
}

export async function loadServerHistoryRevision(
  revisionId: string,
): Promise<{ html: string; typstSource?: string } | null> {
  if (!state.client || !state.userId) return null;
  return (await state.client.query(api.sync.getFolioHistoryRevision, {
    revisionId: revisionId as never,
  })) as { html: string; typstSource?: string } | null;
}

/**
 * Restore a server copy. The server files the current text in history first;
 * this device snapshots its own copy too, then installs the restored text at
 * the revision the server assigned.
 */
export async function restoreServerHistoryRevision(
  revisionId: string,
): Promise<{ folioId: string; html: string } | null> {
  if (!state.client || !state.userId) return null;
  const restored = (await state.client.mutation(
    api.sync.restoreFolioRevision,
    { revisionId: revisionId as never },
  )) as {
    folioId: string;
    revision: number;
    html: string;
    typstSource?: string;
    kit?: FolioContentSnapshot["kit"];
  };
  const local = await loadFolioContentSnapshotFromIdb(restored.folioId);
  if (local && !isBlankManuscript(local))
    await snapshotLocalText(
      restored.folioId,
      local,
      "Before restoring a server copy",
    );
  await saveFolioContentSnapshotToIdb({
    folioId: restored.folioId,
    html: restored.html,
    ...(restored.typstSource !== undefined
      ? { typstSource: restored.typstSource }
      : {}),
    ...(restored.kit !== undefined ? { kit: restored.kit } : {}),
    updatedAt: Date.now(),
    baseRevision: restored.revision,
  });
  if (pendingConflicts.delete(restored.folioId))
    await persistPendingConflicts();
  markDirty(["folioContent"], restored.folioId);
  if (typeof window !== "undefined")
    window.dispatchEvent(
      new CustomEvent("twyne:remote-sync", {
        detail: {
          revision: state.remoteRevision,
          reason: "server-restore",
          sections: ["folioContent"],
          folioContent: [restored.folioId],
          briefs: [],
        },
      }),
    );
  return { folioId: restored.folioId, html: restored.html };
}

function isSyncConflict(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as {
    data?: { code?: unknown };
    message?: unknown;
  };
  return (
    candidate.data?.code === "SYNC_CONFLICT" ||
    (typeof candidate.message === "string" &&
      candidate.message.includes("SYNC_CONFLICT"))
  );
}

/**
 * A stale device never retries its rejected payload blindly. Pull the current
 * server snapshot, merge it with the still-authoritative local session, then
 * queue one full optimistic push against the revision just observed.
 */
async function reconcileSyncConflict(): Promise<void> {
  if (!state.client || !state.userId) return;
  const local = await buildLocalSnapshot();
  const remote = (await state.client.query(
    api.sync.pullAll,
    {},
  )) as SyncedSnapshot;
  await mergeFromRemote(local, remote);
  state.remoteRevision = remote.syncRevision;
  state.lastPushed = null;
  state.lastSnapshot = null;
  for (const section of ALL_PUSH_SECTIONS) state.dirtySections.add(section);
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("twyne:remote-sync", {
        detail: { revision: remote.syncRevision, reason: "conflict" },
      }),
    );
  }
}

function setSyncFailure(error: unknown, operation: string): void {
  reportApplicationDiagnostic(`twyne:sync:${operation}`, error, {
    operation,
  });
  const normalized = normalizeApplicationError(error, {
    source: "convex",
    metadata: { operation },
  });
  state.lastErrorAt = Date.now();
  state.lastErrorMessage = `${normalized.message} Your local work remains safe on this device.`;
}

async function mergeFromRemote(
  local: LocalSnapshot,
  remote: SyncedSnapshot,
): Promise<void> {
  // Dossiers — per-folio, newer-wins by the brief's updatedAt.
  for (const dossier of remote.briefs) {
    const localDossier = local.briefs.find(
      (candidate) => candidate.folioId === dossier.folioId,
    );
    if (
      !localDossier ||
      dossier.updatedAt > (localDossier.brief.updatedAt ?? 0)
    ) {
      await saveBriefToIdb(dossier.folioId, dossier.brief);
      await writeFileAsJson(
        `/folios/${dossier.folioId}/brief.json`,
        dossier.brief,
      );
    }
  }
  if (remote.briefs.length === 0 && remote.legacyBrief) {
    const activeFolioId = await loadActiveFolioIdFromIdb();
    const targetFolioId = activeFolioId ?? local.folios[0]?.id;
    const alreadyFiled = targetFolioId
      ? local.briefs.find((candidate) => candidate.folioId === targetFolioId)
      : null;
    if (
      targetFolioId &&
      (!alreadyFiled ||
        remote.legacyBriefUpdatedAt > (alreadyFiled.brief.updatedAt ?? 0))
    ) {
      await saveBriefToIdb(targetFolioId, remote.legacyBrief);
      await writeFileAsJson(
        `/folios/${targetFolioId}/brief.json`,
        remote.legacyBrief,
      );
    }
  }

  // Merge individual folios. A new device's freshly created empty draft must
  // not hide the entire older cloud library just because its timestamp wins.
  const folios = new Map(remote.folios.map((folio) => [folio.id, folio]));
  for (const folio of local.folios) {
    const remoteFolio = folios.get(folio.id);
    if (!remoteFolio || folio.updatedAt > remoteFolio.updatedAt)
      folios.set(folio.id, folio);
  }
  await saveFoliosToIdb([...folios.values()]);

  // Folio content — by revision and content, never by timestamp. The server's
  // `updatedAt` is its own clock; comparing it with this device's edit time
  // is how a stale copy used to win.
  const remoteIds = new Set(remote.folioContent.map((fc) => fc.folioId));
  for (const fc of remote.folioContent) {
    await reconcileFolioContent(fc);
  }
  // Text the server has no row for stays, and goes up as a new row rather
  // than being refused as an edit of a deleted one.
  for (const entry of local.folioContent) {
    if (remoteIds.has(entry.folioId)) continue;
    if (typeof entry.baseRevision === "number")
      await acknowledgeLocalAsNew(entry.folioId);
  }

  // Custom personas — newer-wins.
  if (
    remote.customPersonas &&
    (local.customPersonas === null ||
      remote.customPersonasUpdatedAt > lastPersonasUpdate(local.customPersonas))
  ) {
    await savePersonasToIdb(remote.customPersonas);
  }

  const activeFolioId = await loadActiveFolioIdFromIdb();
  const legacyTargetFolioId = activeFolioId ?? local.folios[0]?.id;

  // Editorial artifacts are grouped by folio. Legacy remote rows without a
  // folio id attach to the one folio that was active during migration.
  const notesByFolio = new Map<string, PersonaFeedback[]>();
  for (const note of remote.personaNotes) {
    const folioId = note.folioId ?? legacyTargetFolioId;
    if (!folioId) continue;
    const group = notesByFolio.get(folioId) ?? [];
    group.push({
      ...note,
      folioId,
      timestamp: note.createdAt,
    });
    notesByFolio.set(folioId, group);
  }
  for (const [folioId, notes] of notesByFolio) {
    await writeFileAsJson(
      folioArtifactPath(folioId, "persona-notes.json"),
      notes,
    );
  }

  const repliesByFolio = new Map<string, PersonaReply[]>();
  for (const reply of remote.personaReplies) {
    const folioId = reply.folioId ?? legacyTargetFolioId;
    if (!folioId) continue;
    const group = repliesByFolio.get(folioId) ?? [];
    group.push({
      id: reply.replyId,
      folioId,
      noteId: reply.noteId,
      author: reply.author,
      authorKind: reply.authorKind,
      personaId: reply.personaId,
      text: reply.text,
      timestamp: reply.createdAt,
    });
    repliesByFolio.set(folioId, group);
  }
  for (const [folioId, replies] of repliesByFolio) {
    await writeFileAsJson(
      folioArtifactPath(folioId, "persona-replies.json"),
      replies,
    );
  }

  for (const remoteRubric of remote.rubricResults) {
    const folioId = remoteRubric.folioId ?? legacyTargetFolioId;
    if (!folioId) continue;
    const localRubric = local.rubricResults.find(
      (entry) => entry.folioId === folioId,
    )?.result;
    if (!localRubric || remoteRubric.updatedAt > (localRubric.timestamp ?? 0)) {
      await saveRubricLocally({ ...remoteRubric.result, folioId }, folioId);
      await saveRubricResultToIdb({ ...remoteRubric.result, folioId }, folioId);
    }
  }

  if ((remote.bibliography?.length ?? 0) > 0) {
    const merged = mergeBibliographyEntries(
      local.bibliography,
      remote.bibliography,
    );
    if (!sameJson(merged, local.bibliography)) {
      await writeFileAsJson(BIBLIOGRAPHY_PATH, merged);
    }
  }

  // Everything we merged back into IndexedDB/Lix must be re-read on the next
  // push; otherwise the section cache would ratify stale pre-merge rows.
  for (const section of ALL_PUSH_SECTIONS) state.dirtySections.add(section);
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
function lastPersonasUpdate(personas: Persona[]): number {
  // Personas don't have an updatedAt — fall back to file mtime via a fresh read.
  return Date.now();
}

export function mergeBibliographyEntries(
  local: BibEntry[],
  remote: BibEntry[],
): BibEntry[] {
  const byId = new Map<string, BibEntry>();
  for (const entry of local) byId.set(entry.id, entry);
  for (const entry of remote) {
    const existing = byId.get(entry.id);
    if (!existing || bibEntryTimestamp(entry) >= bibEntryTimestamp(existing)) {
      byId.set(entry.id, entry);
    }
  }
  return Array.from(byId.values());
}

function bibEntryTimestamp(entry: BibEntry): number {
  return entry.createdAt ?? entry.accessedAt ?? 0;
}

function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/* ── Public: explicit helpers for panels to use ─────────────────── */

/** Save the custom editorial board locally and queue its single sync path. */
export async function saveCustomPersonasLocally(
  personas: Persona[],
): Promise<void> {
  if (typeof window === "undefined") return;
  await savePersonasToIdb(personas);
  markDirty(["customPersonas"]);
}

/**
 * Save a persona feedback note. Persists locally and queues a push.
 */
export async function savePersonaNoteLocally(
  note: PersonaFeedback,
  brief: ProjectBrief | null,
  folioId = note.folioId ?? "",
): Promise<void> {
  if (typeof window === "undefined" || !folioId) return;
  const path = folioArtifactPath(folioId, "persona-notes.json");
  const current = (await readFileAsJson<PersonaFeedback[]>(path)) ?? [];
  const noteId = note.noteId ?? `pn-${note.personaId}-${note.timestamp}`;
  const filtered = current.filter((n) => (n.noteId ?? "") !== noteId);
  const stored: PersonaFeedback = {
    ...note,
    folioId,
    noteId,
    briefTitle: brief?.answers.workingTitle,
  };
  filtered.push(stored);
  await writeFileAsJson(path, filtered);
  if (stored.type === "critique" || stored.type === "suggestion") {
    await createRevisionTask({
      folioId,
      title: stored.feedback.slice(0, 140),
      detail: stored.anchor,
      source: "feedback",
      sourceId: noteId,
    });
  }
  markDirty(["personaNotes"]);
}

/**
 * Pulls before July filed notes and replies exactly as the server returned
 * them: `createdAt` where the app keeps `timestamp`, and `replyId` where it
 * keeps `id`. Pushed on in that shape they had no `createdAt`, the server
 * refused the push, and every folio and draft in the same push went with it.
 */
type FiledNote = PersonaFeedback & { createdAt?: number };
type FiledReply = PersonaReply & { replyId?: string; createdAt?: number };

function readFiledNote(note: FiledNote): PersonaFeedback {
  if (typeof note.timestamp === "number") return note;
  const { createdAt, ...rest } = note;
  return { ...rest, timestamp: createdAt ?? 0 };
}

function readFiledReply(reply: FiledReply): PersonaReply {
  if (typeof reply.timestamp === "number" && reply.id) return reply;
  const { replyId, createdAt, ...rest } = reply;
  return {
    ...rest,
    id: reply.id ?? replyId ?? "",
    timestamp: reply.timestamp ?? createdAt ?? 0,
  };
}

export async function loadPersonaNotesLocally(
  folioId?: string | null,
): Promise<PersonaFeedback[]> {
  if (typeof window === "undefined" || !folioId) return [];
  const notes = await readFileAsJson<FiledNote[]>(
    folioArtifactPath(folioId, "persona-notes.json"),
  );
  return Array.isArray(notes) ? notes.map(readFiledNote) : [];
}

export async function clearPersonaNotesLocally(
  folioId?: string | null,
): Promise<void> {
  if (typeof window === "undefined" || !folioId) return;
  await writeFileAsJson(folioArtifactPath(folioId, "persona-notes.json"), []);
  markDirty(["personaNotes"]);
}

export async function addPersonaReplyLocally(
  reply: PersonaReply,
  folioId = reply.folioId ?? "",
): Promise<void> {
  if (typeof window === "undefined" || !folioId) return;
  const path = folioArtifactPath(folioId, "persona-replies.json");
  const current = (await readFileAsJson<PersonaReply[]>(path)) ?? [];
  current.push({ ...reply, folioId });
  await writeFileAsJson(path, current);
  markDirty(["personaReplies"]);
}

export async function loadPersonaRepliesLocally(
  folioId?: string | null,
): Promise<PersonaReply[]> {
  if (typeof window === "undefined" || !folioId) return [];
  const replies = await readFileAsJson<FiledReply[]>(
    folioArtifactPath(folioId, "persona-replies.json"),
  );
  return Array.isArray(replies) ? replies.map(readFiledReply) : [];
}

export async function saveRubricLocally(
  result: RubricResult,
  folioId = result.folioId ?? "",
): Promise<void> {
  if (typeof window === "undefined" || !folioId) return;
  await writeFileAsJson(folioArtifactPath(folioId, "rubric-result.json"), {
    ...result,
    folioId,
  });
  markDirty(["rubricResults"]);
}

export async function loadRubricLocally(
  folioId?: string | null,
): Promise<RubricResult | null> {
  if (typeof window === "undefined" || !folioId) return null;
  return (
    (await readFileAsJson<RubricResult>(
      folioArtifactPath(folioId, "rubric-result.json"),
    )) ?? null
  );
}

/* ── Suggestions (editorial change proposals) ── */

export async function saveSuggestionLocally(
  suggestion: Suggestion,
  folioId = suggestion.folioId ?? "",
): Promise<void> {
  if (typeof window === "undefined" || !folioId) return;
  const path = folioArtifactPath(folioId, "suggestions.json");
  const current = (await readFileAsJson<Suggestion[]>(path)) ?? [];
  const filtered = current.filter((s) => s.id !== suggestion.id);
  filtered.push({ ...suggestion, folioId });
  await writeFileAsJson(path, filtered);
  await createRevisionTask({
    folioId,
    title:
      suggestion.rationale ||
      `Review ${suggestion.personaName}'s proposed edit`,
    detail: suggestion.replacement,
    source: "suggestion",
    sourceId: suggestion.id,
  });
  markDirty();
}

export async function loadSuggestionsLocally(
  folioId?: string | null,
): Promise<Suggestion[]> {
  if (typeof window === "undefined" || !folioId) return [];
  return (
    (await readFileAsJson<Suggestion[]>(
      folioArtifactPath(folioId, "suggestions.json"),
    )) ?? []
  );
}

export async function updateSuggestionStatusLocally(
  id: string,
  status: Suggestion["status"],
  folioId?: string | null,
): Promise<void> {
  if (typeof window === "undefined" || !folioId) return;
  const path = folioArtifactPath(folioId, "suggestions.json");
  const current = (await readFileAsJson<Suggestion[]>(path)) ?? [];
  const next = current.map((s) => (s.id === id ? { ...s, status } : s));
  await writeFileAsJson(path, next);
  markDirty();
}

/* ── Room settings (tunable assistance) ── */

const ROOM_SETTINGS_PATH = "/room-settings.json";

export async function saveRoomSettingsLocally(
  settings: RoomSettings,
  sync = true,
): Promise<void> {
  if (typeof window === "undefined") return;
  await writeFileAsJson(ROOM_SETTINGS_PATH, settings);
  // The preference contract carries its validation schemas; load on use.
  if (sync)
    (await import("./preference-outbox")).recordPreferenceChange(
      "room",
      settings,
    );
}

export async function loadRoomSettingsLocally(): Promise<RoomSettings> {
  if (typeof window === "undefined") return DEFAULT_ROOM_SETTINGS;
  return (
    (await readFileAsJson<RoomSettings>(ROOM_SETTINGS_PATH)) ??
    DEFAULT_ROOM_SETTINGS
  );
}

/**
 * Convenience: the persona panel can ask the orchestrator to "strike the
 * room" (clear the notes). Local + queued push.
 */
export async function strikeRoomLocally(folioId: string): Promise<void> {
  if (typeof window === "undefined" || !folioId) return;
  const notesPath = folioArtifactPath(folioId, "persona-notes.json");
  const repliesPath = folioArtifactPath(folioId, "persona-replies.json");

  // Read the note ids *before* clearing. This used to write `[]` first and
  // then read the file it had just emptied, so the removal loop always saw
  // zero notes and every note survived on the server — a strike that struck
  // nothing. Enumerate, then clear, then tell the server.
  const notes = (await readFileAsJson<PersonaFeedback[]>(notesPath)) ?? [];
  const noteIds = notes.map((n) => n.noteId).filter((id): id is string => !!id);

  await writeFileAsJson(notesPath, []);
  await writeFileAsJson(repliesPath, []);

  if (state.client && state.userId) {
    try {
      await Promise.all(
        noteIds.map((noteId) =>
          state.client!.mutation(api.sync.removePersonaNote, { noteId }),
        ),
      );
    } catch (err) {
      // The local clear stands regardless; the section stays dirty below so
      // the next push reconciles the removals through the deletion channel.
      reportApplicationDiagnostic("twyne:sync:strike-room", err, {
        operation: "strike-room",
      });
    }
  }
  markDirty(["personaNotes", "personaReplies"]);
}

/** Reset all local state. Used on sign-out if the user wants a clean slate. */
export async function nukeLocalState(): Promise<void> {
  await clearIdbStore();
  if (typeof window !== "undefined") {
    window.localStorage.clear();
  }
}

/** Re-export for consumers that already imported these. */
export { loadDraftHtmlFromIdb, saveDraftHtmlToIdb };
