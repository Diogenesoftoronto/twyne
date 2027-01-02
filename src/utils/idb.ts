import type { recordPreferenceChange } from "./preference-outbox";

/**
 * Journal a synced preference change. The outbox validates against the
 * account-preference contract (and its schemas), so it loads on first save
 * rather than with every module that touches local storage.
 */
async function recordPreference(
  ...args: Parameters<typeof recordPreferenceChange>
): Promise<void> {
  (await import("./preference-outbox")).recordPreferenceChange(...args);
}
/**
 * IndexedDB layer for Twyne. Browser-only: every public function
 * returns safe defaults (empty array / null) when `window` is undefined.
 *
 * Schema lives in a single `twyne` database. Object stores:
 *   - `folios`            : keyPath "id"
 *   - `folio-content`     : keyPath "folioId"  (html body of each folio)
 *   - `brief`             : keyPath "folioId"  (the project brief, per folio)
 *   - `comments`          : keyPath "id"       (user inline comments)
 *   - `personas`          : keyPath "id"       (writer's saved persona set)
 *   - `meta`              : keyPath "key"      (active folio id, etc.)
 *   - `ai-settings`       : keyPath "key"      (single "current" key)
 *   - `lix-blob`          : keyPath "key"      ("current" + isolated shares)
 *   - `ai-usage-events`   : keyPath "eventKey" (content-free local ledger)
 *   - `writing-activity-detail`: keyPath "activityKey" (UTC day/folio counts)
 *
 * The DB version is bumped in `openDb()` when a migration is required;
 * see the `migrate` callback for the upgrade body.
 */

import type {
  Folio,
  AiSettings,
  WriterSettings,
  WriterProfile,
  ApparatusResearchProvider,
  ApparatusSettings,
  McpServerConfig,
  Persona,
  RubricResult,
  RoomAnalysis,
  ProjectBrief,
  SearchBackendConfig,
  SearchBackendId,
} from "../types";
import {
  DEFAULT_APPARATUS_SETTINGS,
  DEFAULT_MCP_SERVER,
  DEFAULT_SEARCH_BACKEND,
  DEFAULT_WRITER_PROFILE,
  DEFAULT_WRITER_SETTINGS,
} from "../types";
import { SEARCH_BACKEND_IDS } from "./research-backends";
import type { UsageEvent, WritingActivityDetail } from "./usage-domain";

import {
  htmlToTypst,
  typstToHtml,
  reconcileTypstSource,
} from "./typst/document";
import { clearCrashMirror, readCrashMirror } from "./crash-mirror";
import type { KitId } from "./typst/kits";
import { withResidentHallmarks } from "./personas";
import { folioContentHash } from "./folio-sync-state";

const DB_NAME = "twyne";
/**
 * Bumped to 2 to add the `voice-notes` store; bumped to 3 to add the
 * `models` store that holds downloaded on-device model files (the Supertonic
 * voice pack now, any future local model); bumped to 4 for content-free usage
 * and writing-activity ledgers. The upgrade handler creates every store
 * conditionally, so this is purely additive for existing writers.
 */
const DB_VERSION = 4;
export const IDB_USAGE_EVENT_STORE = "ai-usage-events" as const;
export const IDB_WRITING_ACTIVITY_STORE = "writing-activity-detail" as const;
export const IDB_USAGE_OCCURRED_AT_INDEX = "by-occurred-at" as const;
export const IDB_WRITING_DAY_INDEX = "by-day" as const;
const AI_SETTINGS_STORAGE_KEY = "twyne.ai-settings.current";
const WRITER_SETTINGS_STORAGE_KEY = "twyne.writer-settings.current";
const APPARATUS_SETTINGS_STORAGE_KEY = "twyne.apparatus-settings.current";
const WRITER_SETTINGS_META_KEY = "writer-settings";
const APPARATUS_SETTINGS_META_KEY = "apparatus-settings";

export interface FolioContentSnapshot {
  folioId: string;
  html: string;
  format?: "html" | "typst";
  typstSource?: string;
  /** Piece type; undefined means "essay". */
  kit?: KitId;
  /** This device's edit time. Never compared with another device's clock. */
  updatedAt: number;
  /**
   * The server folio revision this text derives from: set when a remote copy
   * is installed or a push is acknowledged. `null` means "never saw a server
   * copy"; `undefined` is a record written before revisions existed.
   */
  baseRevision?: number | null;
  /** `manuscriptHash` of the local text as of `baseRevision`. Local text whose
   * hash differs has edits the server has not acknowledged. */
  baseHash?: string;
  /** Bumped on every write to this record, by any tab. Editors compare it
   * before saving so a stale tab cannot write over a newer copy. */
  localRevision?: number;
}

export { folioContentHash, hasUnacknowledgedEdits } from "./folio-sync-state";

interface BriefRecord {
  folioId: string;
  brief: unknown;
  updatedAt: number;
}

interface MetaRecord {
  key: string;
  value: unknown;
  updatedAt: number;
}

export interface StoredUsageEventRecord {
  eventKey: string;
  occurredAt: number;
  event: UsageEvent;
  synchronizedAccountId?: string;
  excludedFromSync?: boolean;
}

/** Add every store/index without mutating records in existing stores. */
export function upgradeTwyneDatabase(db: IDBDatabase): void {
  const ensureStore = (name: string, keyPath: string): IDBObjectStore | null =>
    db.objectStoreNames.contains(name)
      ? null
      : db.createObjectStore(name, { keyPath });

  ensureStore("folios", "id");
  ensureStore("folio-content", "folioId");
  ensureStore("brief", "folioId");
  ensureStore("comments", "id");
  ensureStore("personas", "id");
  ensureStore("meta", "key");
  ensureStore("ai-settings", "key");
  ensureStore("lix-blob", "key");
  ensureStore("voice-notes", "id");
  ensureStore("models", "id");
  const usage = ensureStore(IDB_USAGE_EVENT_STORE, "eventKey");
  usage?.createIndex(IDB_USAGE_OCCURRED_AT_INDEX, "occurredAt", {
    unique: false,
  });
  const writing = ensureStore(IDB_WRITING_ACTIVITY_STORE, "activityKey");
  writing?.createIndex(IDB_WRITING_DAY_INDEX, "day", { unique: false });
}

/* ── Database lifecycle ─────────────────────────────────────────── */

let _dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("IndexedDB unavailable"));
  }
  if (_dbPromise) return _dbPromise;

  _dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      upgradeTwyneDatabase(req.result);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error("IndexedDB open blocked"));
  });

  // Reset the cached promise on failure so the next call can retry.
  _dbPromise.catch(() => {
    _dbPromise = null;
  });

  return _dbPromise;
}

function isBrowser(): boolean {
  return hasWindow() && hasIndexedDb();
}

function hasWindow(): boolean {
  return typeof window !== "undefined";
}

function getLocalStorage(): {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
} | null {
  // Accessing the property itself can throw in a blocked browser context.
  try {
    if (typeof globalThis.localStorage !== "undefined") {
      return globalThis.localStorage;
    }
    if (hasWindow() && typeof window.localStorage !== "undefined") {
      return window.localStorage;
    }
  } catch {
    /* IndexedDB may still be available. */
  }
  return null;
}

function hasIndexedDb(): boolean {
  return typeof indexedDB !== "undefined";
}

function readLocalStorageJson<T>(key: string): T | null {
  const storage = getLocalStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeLocalStorageJson(key: string, value: unknown): boolean {
  const storage = getLocalStorage();
  if (!storage) return false;
  try {
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function normalizeWriterSettings(value: unknown): WriterSettings {
  if (!value || typeof value !== "object") {
    return { ...DEFAULT_WRITER_SETTINGS };
  }
  const v = value as Partial<WriterSettings>;
  const profile =
    v.profile && typeof v.profile === "object"
      ? (v.profile as Partial<WriterSettings["profile"]>)
      : {};
  const normalizedProfile: WriterProfile = {
    displayName:
      typeof profile.displayName === "string"
        ? profile.displayName.slice(0, 120)
        : DEFAULT_WRITER_PROFILE.displayName,
    personalFacts:
      typeof profile.personalFacts === "string"
        ? profile.personalFacts.slice(0, 4000)
        : DEFAULT_WRITER_PROFILE.personalFacts,
    feedbackStyle:
      profile.feedbackStyle === "direct" || profile.feedbackStyle === "gentle"
        ? profile.feedbackStyle
        : DEFAULT_WRITER_PROFILE.feedbackStyle,
    feedbackNotes:
      typeof profile.feedbackNotes === "string"
        ? profile.feedbackNotes.slice(0, 2000)
        : DEFAULT_WRITER_PROFILE.feedbackNotes,
  };

  if (typeof profile.primaryGenre === "string") {
    normalizedProfile.primaryGenre = profile.primaryGenre.slice(0, 80);
  }
  if (
    profile.experienceLevel === "emerging" ||
    profile.experienceLevel === "practicing" ||
    profile.experienceLevel === "published" ||
    profile.experienceLevel === "expert"
  ) {
    normalizedProfile.experienceLevel = profile.experienceLevel;
  }
  if (Array.isArray(profile.feedbackFocus)) {
    normalizedProfile.feedbackFocus = profile.feedbackFocus
      .filter((f): f is string => typeof f === "string")
      .slice(0, 10);
  }
  if (
    profile.praisePreference === "minimal" ||
    profile.praisePreference === "balanced" ||
    profile.praisePreference === "encouraging"
  ) {
    normalizedProfile.praisePreference = profile.praisePreference;
  }
  if (
    profile.critiqueTone === "direct" ||
    profile.critiqueTone === "socratic" ||
    profile.critiqueTone === "analytical"
  ) {
    normalizedProfile.critiqueTone = profile.critiqueTone;
  }
  if (
    profile.factChecking === "strict" ||
    profile.factChecking === "flexible" ||
    profile.factChecking === "creative"
  ) {
    normalizedProfile.factChecking = profile.factChecking;
  }
  if (typeof profile.feedbackAvoid === "string") {
    normalizedProfile.feedbackAvoid = profile.feedbackAvoid.slice(0, 2000);
  }

  return {
    interviewStyle:
      v.interviewStyle === "conversational" ? "conversational" : "form",
    profile: normalizedProfile,
  };
}

function normalizeApparatusSettings(value: unknown): ApparatusSettings {
  if (!value || typeof value !== "object") {
    return { ...DEFAULT_APPARATUS_SETTINGS };
  }
  const v = value as Partial<ApparatusSettings>;
  const legacy = value as Record<string, unknown>;
  // `tinyFishMaxResults` was always the generic per-claim cap, despite the name.
  const rawMax =
    typeof v.maxResults === "number"
      ? v.maxResults
      : typeof legacy.tinyFishMaxResults === "number"
        ? legacy.tinyFishMaxResults
        : DEFAULT_APPARATUS_SETTINGS.maxResults;
  const maxResults = Number.isFinite(rawMax)
    ? Math.round(rawMax)
    : DEFAULT_APPARATUS_SETTINGS.maxResults;
  return {
    defaultCitationStyle:
      v.defaultCitationStyle === "apa" ||
      v.defaultCitationStyle === "chicago" ||
      v.defaultCitationStyle === "mla"
        ? v.defaultCitationStyle
        : DEFAULT_APPARATUS_SETTINGS.defaultCitationStyle,
    aiEnhanceCitations: v.aiEnhanceCitations === true,
    flagMissingSources: v.flagMissingSources === true,
    autoInsertFootnotes: v.autoInsertFootnotes === true,
    researchProvider: normalizeResearchProvider(v.researchProvider),
    searchBackend: normalizeSearchBackend(value),
    maxResults: Math.max(1, Math.min(20, maxResults)),
    mcpServers: normalizeMcpServers(value),
  };
}

function normalizeResearchProvider(value: unknown): ApparatusResearchProvider {
  // "tinyfish" was the old name for the browser-side search path, back when
  // TinyFish was the only backend it could speak to.
  if (value === "tinyfish") return "search-api";
  if (
    value === "search-api" ||
    value === "model-web-search" ||
    value === "web-mcp" ||
    value === "hosted"
  ) {
    return value;
  }
  return DEFAULT_APPARATUS_SETTINGS.researchProvider;
}

function normalizeSearchBackend(value: unknown): SearchBackendConfig {
  const rec = value as Record<string, unknown>;
  const raw = rec.searchBackend;
  if (raw && typeof raw === "object") {
    const b = raw as Partial<SearchBackendConfig>;
    return {
      id: SEARCH_BACKEND_IDS.includes(b.id as SearchBackendId)
        ? (b.id as SearchBackendId)
        : DEFAULT_SEARCH_BACKEND.id,
      apiKey: typeof b.apiKey === "string" ? b.apiKey : "",
      baseUrl: typeof b.baseUrl === "string" ? b.baseUrl.trim() : "",
      resultsPath:
        typeof b.resultsPath === "string" ? b.resultsPath.trim() : "",
    };
  }
  return {
    ...DEFAULT_SEARCH_BACKEND,
    apiKey: typeof rec.tinyFishApiKey === "string" ? rec.tinyFishApiKey : "",
  };
}

function normalizeMcpServer(
  value: unknown,
  index: number,
): McpServerConfig | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Partial<McpServerConfig>;
  const url = typeof v.url === "string" ? v.url.trim() : "";
  if (!/^https?:\/\//i.test(url)) return null;
  const id =
    typeof v.id === "string" && v.id.trim() ? v.id.trim() : `mcp-${index + 1}`;
  return {
    id,
    label:
      typeof v.label === "string" && v.label.trim()
        ? v.label.trim().slice(0, 80)
        : hostLabel(url),
    url,
    transport: v.transport === "sse" ? "sse" : "http",
    bearerToken: typeof v.bearerToken === "string" ? v.bearerToken : "",
    // Absent means enabled: a server someone bothered to add is on by default.
    enabled: v.enabled !== false,
    connection:
      v.connection === "direct" || v.connection === "proxy"
        ? v.connection
        : "auto",
    searchToolName:
      typeof v.searchToolName === "string" ? v.searchToolName.trim() : "",
    exposeToModel: v.exposeToModel === true,
    useResources: v.useResources !== false,
  };
}

function hostLabel(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "MCP server";
  }
}

/**
 * Reads the server list, migrating the old single-endpoint shape
 * (mcpEndpointUrl / mcpToolName / mcpBearerToken) into the first entry.
 */
function normalizeMcpServers(value: unknown): McpServerConfig[] {
  const rec = value as Record<string, unknown>;
  const raw = rec.mcpServers;
  if (Array.isArray(raw)) {
    const servers: McpServerConfig[] = [];
    const seen = new Set<string>();
    raw.forEach((entry, index) => {
      const server = normalizeMcpServer(entry, index);
      if (!server || seen.has(server.id)) return;
      seen.add(server.id);
      servers.push(server);
    });
    if (servers.length) return servers;
  }
  const legacyUrl =
    typeof rec.mcpEndpointUrl === "string" ? rec.mcpEndpointUrl.trim() : "";
  if (!/^https?:\/\//i.test(legacyUrl)) return [];
  const legacyTool =
    typeof rec.mcpToolName === "string" ? rec.mcpToolName.trim() : "";
  return [
    {
      ...DEFAULT_MCP_SERVER,
      id: "mcp-1",
      label: hostLabel(legacyUrl),
      url: legacyUrl,
      bearerToken:
        typeof rec.mcpBearerToken === "string" ? rec.mcpBearerToken : "",
      searchToolName: legacyTool === "search" ? "" : legacyTool,
    },
  ];
}

async function tx<T>(
  store: string | string[],
  mode: IDBTransactionMode,
  body: (t: IDBTransaction) => Promise<T> | T,
): Promise<T> {
  const db = await openDb();
  return new Promise<T>((resolve, reject) => {
    const t = db.transaction(store, mode);
    let result: T;
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
    Promise.resolve(body(t)).then((r) => {
      result = r;
    }, reject);
  });
}

/**
 * Detach a value from Qwik's reactive store before it reaches IndexedDB.
 *
 * Anything read out of a `useStore` (including nested arrays and objects)
 * is a Proxy, and structured clone rejects Proxies with DataCloneError. The
 * write helpers here swallow errors, so the write would silently vanish.
 * Plain values clone as-is; only a clone failure falls back to a JSON copy.
 */
export function toStorable<T>(value: T): T {
  try {
    return structuredClone(value);
  } catch {
    return JSON.parse(JSON.stringify(value)) as T;
  }
}

function reqAsPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/* ── Folios ─────────────────────────────────────────────────────── */

export async function loadFoliosFromIdb(): Promise<Folio[]> {
  if (!isBrowser()) return [];
  try {
    const db = await openDb();
    return reqAsPromise<Folio[]>(
      db.transaction("folios").objectStore("folios").getAll(),
    ).then(sortFolios);
  } catch {
    return [];
  }
}

/**
 * Drawer order. The store is keyed by id, so order lives on the folio:
 * dragged folios carry `order`; ones never dragged follow by creation time.
 */
export function sortFolios(folios: Folio[]): Folio[] {
  return [...folios].sort(
    (a, b) =>
      (a.order ?? Number.POSITIVE_INFINITY) -
        (b.order ?? Number.POSITIVE_INFINITY) || a.createdAt - b.createdAt,
  );
}

export async function saveFoliosToIdb(folios: Folio[]): Promise<void> {
  if (!isBrowser()) return;
  try {
    await tx("folios", "readwrite", async (t) => {
      const store = t.objectStore("folios");
      for (const f of folios) store.put(toStorable(f));
    });
  } catch {
    /* swallow: write failure shouldn't crash the writer */
  }
}

/** Commit a working folio and its initial manuscript together. */
export async function createFolioWithContent(
  folio: Folio,
  html: string,
): Promise<void> {
  const content: FolioContentSnapshot = {
    folioId: folio.id,
    html,
    format: "typst",
    typstSource: htmlToTypst(html),
    updatedAt: folio.updatedAt,
  };
  await tx(["folios", "folio-content"], "readwrite", (t) => {
    t.objectStore("folios").add(folio);
    t.objectStore("folio-content").add(content);
  });
  window.dispatchEvent(
    new CustomEvent<FolioContentSavedDetail>(FOLIO_CONTENT_SAVED, {
      detail: { ...content, origin: "local" },
    }),
  );
}

export async function deleteFolioFromIdb(id: string): Promise<void> {
  if (!isBrowser()) return;
  try {
    await tx(["folios", "folio-content"], "readwrite", async (t) => {
      t.objectStore("folios").delete(id);
      t.objectStore("folio-content").delete(id);
    });
  } catch {
    /* ignore */
  }
}

/** User-requested removal. Unlike sync's low-level helper, failures propagate. */
export async function removeFolioWorkspaceFromIdb(id: string): Promise<void> {
  if (!isBrowser()) throw new Error("Local storage is unavailable.");
  await tx(
    ["folios", "folio-content", "brief", "meta", "comments", "voice-notes"],
    "readwrite",
    async (t) => {
      t.objectStore("folios").delete(id);
      t.objectStore("folio-content").delete(id);
      t.objectStore("brief").delete(id);
      const meta = t.objectStore("meta");
      const active = await reqAsPromise<MetaRecord | undefined>(
        meta.get("active-folio-id"),
      );
      if (active?.value === id) meta.delete("active-folio-id");
      for (const key of [
        "brief-editions",
        "rubric-result",
        "rubric-criteria",
        "rubric-history",
        "room-analysis",
        "room-log",
        "set-scenes:v1",
        "set:v1:folio",
        "set-prints:v1:folio",
        "story-wall:v1:folio",
        "story-names:v1:folio",
        "copy-desk-standing:v1:folio",
      ]) {
        meta.delete(`${key}:${id}`);
      }
      meta.delete(
        IDBKeyRange.bound(`set-file:folio:${id}:`, `set-file:folio:${id}:\uffff`),
      );
      for (const name of ["comments", "voice-notes"]) {
        const request = t.objectStore(name).openCursor();
        request.onsuccess = () => {
          const cursor = request.result;
          if (!cursor) return;
          if (cursor.value.folioId === id) cursor.delete();
          cursor.continue();
        };
      }
    },
  );
  clearCrashMirror(id);
}

/* ── Folio content (the HTML body) ──────────────────────────────── */

export async function loadFolioContentFromIdb(
  folioId: string,
): Promise<string> {
  return (await readFolioContentForEditing(folioId).catch(() => null)) ?? "";
}

async function readFolioContentRecord(
  folioId: string,
): Promise<FolioContentSnapshot | undefined> {
  return tx("folio-content", "readonly", (t) =>
    reqAsPromise<FolioContentSnapshot | undefined>(
      t.objectStore("folio-content").get(folioId),
    ),
  );
}

/**
 * Read the manuscript an editor is about to show, and remember which local
 * revision it is. Only editor seeding should use this: the remembered
 * revision is what a later guarded save is checked against.
 */
export async function readFolioContentForEditing(
  folioId: string,
): Promise<string> {
  const record = await readFolioContentRecord(folioId);
  editorRevisions.set(folioId, record?.localRevision ?? 0);
  return record?.html ?? "";
}

/**
 * An editor seeded from somewhere other than {@link readFolioContentForEditing}
 * (a boot cache, say) registers what it is showing. If the stored copy has
 * already moved on, the editor is recorded as one revision behind, so its first
 * save is refused and it reloads instead of writing stale text back.
 */
export async function rememberEditorFolioRevision(
  folioId: string,
  html: string,
): Promise<void> {
  if (!isBrowser()) return;
  const record = await readFolioContentRecord(folioId).catch(() => undefined);
  const revision = record?.localRevision ?? 0;
  editorRevisions.set(
    folioId,
    !record || record.html === html ? revision : revision - 1,
  );
}

/* ── Cross-tab coordination ─────────────────────────────────────── */

/**
 * Fired on `window` in *other* tabs after a tab writes a folio's manuscript.
 * Detail: {@link FolioContentExternalDetail}.
 */
export const FOLIO_CONTENT_EXTERNAL = "twyne:folio-content-external";
export interface FolioContentExternalDetail {
  folioId: string;
  localRevision: number;
  origin: "local" | "remote";
}

/** Raised by a guarded save when another tab or sync wrote a newer copy. */
export class StaleFolioWriteError extends Error {
  readonly folioId: string;
  readonly storedRevision: number;
  constructor(folioId: string, storedRevision: number) {
    super(
      "This manuscript changed in another tab or device. Reload it before saving.",
    );
    this.name = "StaleFolioWriteError";
    this.folioId = folioId;
    this.storedRevision = storedRevision;
  }
}

/** The local revision each folio's editor in this tab is showing. */
const editorRevisions = new Map<string, number>();
const TAB_ID =
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `tab-${Math.random().toString(36).slice(2)}`;
const FOLIO_CHANNEL = "twyne:folio-content";
const FOLIO_STORAGE_KEY = "twyne:folio-content-broadcast";
let folioChannel: BroadcastChannel | null | undefined;

function receiveFolioBroadcast(message: unknown): void {
  if (!message || typeof message !== "object") return;
  const data = message as Partial<FolioContentExternalDetail> & {
    tab?: string;
  };
  if (data.tab === TAB_ID || typeof data.folioId !== "string") return;
  window.dispatchEvent(
    new CustomEvent<FolioContentExternalDetail>(FOLIO_CONTENT_EXTERNAL, {
      detail: {
        folioId: data.folioId,
        localRevision: Number(data.localRevision ?? 0),
        origin: data.origin === "remote" ? "remote" : "local",
      },
    }),
  );
}

function ensureFolioChannel(): BroadcastChannel | null {
  if (folioChannel !== undefined) return folioChannel;
  folioChannel = null;
  if (!isBrowser()) return null;
  try {
    if (typeof BroadcastChannel === "function") {
      folioChannel = new BroadcastChannel(FOLIO_CHANNEL);
      folioChannel.onmessage = (event) => receiveFolioBroadcast(event.data);
      return folioChannel;
    }
  } catch {
    folioChannel = null;
  }
  // Fallback: a `storage` event fires in every other tab of this origin.
  try {
    window.addEventListener("storage", (event) => {
      if (event.key !== FOLIO_STORAGE_KEY || !event.newValue) return;
      try {
        receiveFolioBroadcast(JSON.parse(event.newValue));
      } catch {
        /* ignore malformed */
      }
    });
  } catch {
    /* no storage events either */
  }
  return null;
}

/** Start listening for other tabs' writes. Idempotent. */
export function startFolioContentChannel(): void {
  ensureFolioChannel();
}

function broadcastFolioWrite(detail: FolioContentExternalDetail): void {
  if (!isBrowser()) return;
  const message = { ...detail, tab: TAB_ID };
  const channel = ensureFolioChannel();
  if (channel) {
    try {
      channel.postMessage(message);
      return;
    } catch {
      /* fall through to storage */
    }
  }
  try {
    window.localStorage?.setItem(
      FOLIO_STORAGE_KEY,
      JSON.stringify({ ...message, nonce: Math.random() }),
    );
  } catch {
    /* storage unavailable: the guarded save still protects the text */
  }
}

/** Read both the manuscript and its local revision stamp for sync conflicts. */
export async function loadFolioContentSnapshotFromIdb(
  folioId: string,
): Promise<FolioContentSnapshot | null> {
  if (!isBrowser()) return null;
  try {
    return await tx("folio-content", "readwrite", async (t) => {
      const store = t.objectStore("folio-content");
      const rec = await reqAsPromise<FolioContentSnapshot | undefined>(
        store.get(folioId),
      );
      if (!rec) return null;
      if (rec.typstSource === undefined) {
        rec.typstSource = htmlToTypst(rec.html);
        rec.format = "typst";
        await reqAsPromise(store.put(rec));
      }
      return rec;
    });
  } catch {
    return null;
  }
}

export const FOLIO_CONTENT_SAVED = "twyne:folio-content-saved";
export interface FolioContentSavedDetail extends FolioContentSnapshot {
  origin: "local" | "remote";
}

async function updateFolioContent(
  folioId: string,
  update: (previous: FolioContentSnapshot | undefined) => FolioContentSnapshot,
  origin: FolioContentSavedDetail["origin"] = "local",
  options: { guard?: boolean } = {},
): Promise<FolioContentSnapshot | undefined> {
  if (!isBrowser()) return;
  const known = editorRevisions.get(folioId);
  const rec = await tx("folio-content", "readwrite", async (t) => {
    const store = t.objectStore("folio-content");
    const previous = await reqAsPromise<FolioContentSnapshot | undefined>(
      store.get(folioId),
    );
    const storedRevision = previous?.localRevision ?? 0;
    // An editor may only save over the copy it was showing. Anything newer
    // was written by another tab or by sync, and must be reloaded first.
    if (options.guard && known !== undefined && storedRevision > known)
      throw new StaleFolioWriteError(folioId, storedRevision);
    const updated = update(previous);
    // Local edits keep the server base they were made against; only a
    // remote install or an acknowledgement moves it.
    const next: FolioContentSnapshot = {
      ...updated,
      ...("baseRevision" in updated
        ? {}
        : previous && "baseRevision" in previous
          ? { baseRevision: previous.baseRevision }
          : {}),
      ...("baseHash" in updated
        ? {}
        : previous?.baseHash !== undefined
          ? { baseHash: previous.baseHash }
          : {}),
      localRevision: storedRevision + 1,
    };
    await reqAsPromise(store.put(next));
    return next;
  });
  // This tab's own local writes are what its editor shows; remote installs
  // are not until the editor reloads them.
  if (origin === "local") editorRevisions.set(folioId, rec.localRevision ?? 0);
  broadcastFolioWrite({
    folioId,
    localRevision: rec.localRevision ?? 0,
    origin,
  });
  // A remote restoration may carry a historical timestamp. Invalidate its
  // obsolete emergency copy explicitly instead of relying on wall clocks.
  if (origin === "remote") clearCrashMirror(folioId);
  window.dispatchEvent(
    new CustomEvent<FolioContentSavedDetail>(FOLIO_CONTENT_SAVED, {
      detail: { ...rec, origin },
    }),
  );
  return rec;
}

export async function saveFolioContentToIdb(
  folioId: string,
  html: string,
  options: { guard?: boolean } = {},
): Promise<void> {
  // Stamp when the snapshot is queued, not when an asynchronous read finishes.
  // An older in-flight save must not look newer than a departure mirror.
  const updatedAt = Date.now();
  await updateFolioContent(
    folioId,
    (previous) => ({
      folioId,
      html,
      format: "typst",
      ...(previous?.kit ? { kit: previous.kit } : {}),
      typstSource:
        previous?.typstSource !== undefined
          ? previous.html === html
            ? previous.typstSource
            : reconcileTypstSource(previous.typstSource, html)
          : htmlToTypst(html),
      updatedAt: previous?.html === html ? previous.updatedAt : updatedAt,
    }),
    "local",
    options,
  );
}

/**
 * Forget which server revision a folio's text was based on: the server no
 * longer has the row, so the next push inserts this text as a new one.
 */
export async function clearFolioBaseInIdb(folioId: string): Promise<void> {
  if (!isBrowser()) return;
  await tx("folio-content", "readwrite", async (t) => {
    const store = t.objectStore("folio-content");
    const previous = await reqAsPromise<FolioContentSnapshot | undefined>(
      store.get(folioId),
    );
    if (!previous) return;
    const { baseHash, ...rest } = previous;
    void baseHash;
    await reqAsPromise(store.put({ ...rest, baseRevision: null }));
  }).catch(() => undefined);
}

/**
 * Record that the server acknowledged `pushedHash` as folio `revision`.
 *
 * Does not touch the text and does not count as a write: other tabs need not
 * reload. A record whose base has already moved past `revision` (a newer
 * remote copy installed meanwhile) is left alone.
 */
export async function acknowledgeFolioContentInIdb(
  folioId: string,
  revision: number,
  pushedHash: string,
): Promise<void> {
  if (!isBrowser()) return;
  await tx("folio-content", "readwrite", async (t) => {
    const store = t.objectStore("folio-content");
    const previous = await reqAsPromise<FolioContentSnapshot | undefined>(
      store.get(folioId),
    );
    if (!previous) return;
    if (typeof previous.baseRevision === "number" && previous.baseRevision > revision)
      return;
    await reqAsPromise(
      store.put({ ...previous, baseRevision: revision, baseHash: pushedHash }),
    );
  }).catch(() => undefined);
}

/** Recover under the same transaction that checks the canonical revision. */
export async function recoverFolioContentFromCrashMirror(
  folioId: string,
): Promise<boolean> {
  if (!isBrowser() || readCrashMirror(folioId) === null) return false;
  const result = await tx("folio-content", "readwrite", async (t) => {
    const store = t.objectStore("folio-content");
    const previous = await reqAsPromise<FolioContentSnapshot | undefined>(
      store.get(folioId),
    );
    const html = readCrashMirror(folioId, previous);
    if (html === null) return null;
    if (previous?.html === html)
      return { html, recovered: false, snapshot: previous };
    const snapshot: FolioContentSnapshot = {
      folioId,
      html,
      format: "typst",
      ...(previous?.kit ? { kit: previous.kit } : {}),
      typstSource:
        previous?.typstSource !== undefined
          ? reconcileTypstSource(previous.typstSource, html)
          : htmlToTypst(html),
      updatedAt: Date.now(),
      ...(previous && "baseRevision" in previous
        ? { baseRevision: previous.baseRevision }
        : {}),
      ...(previous?.baseHash !== undefined
        ? { baseHash: previous.baseHash }
        : {}),
      localRevision: (previous?.localRevision ?? 0) + 1,
    };
    await reqAsPromise(store.put(snapshot));
    return { html, recovered: true, snapshot };
  });
  if (!result) return false;
  clearCrashMirror(folioId, result.html);
  if (result.recovered)
    broadcastFolioWrite({
      folioId,
      localRevision: result.snapshot.localRevision ?? 0,
      origin: "local",
    });
  if (result.recovered)
    window.dispatchEvent(
      new CustomEvent<FolioContentSavedDetail>(FOLIO_CONTENT_SAVED, {
        detail: { ...result.snapshot, origin: "local" },
      }),
    );
  return result.recovered;
}

/** Save source and its visual projection as one recoverable document. */
export async function saveFolioTypstToIdb(
  folioId: string,
  source: string,
  html?: string,
  expectedSource?: string | null,
  origin: FolioContentSavedDetail["origin"] = "local",
): Promise<void> {
  await updateFolioContent(
    folioId,
    (previous) => {
      if (
        expectedSource !== undefined &&
        (previous?.typstSource ?? null) !== expectedSource
      )
        throw new Error(
          "The manuscript changed while this source was being edited. Review the latest source before applying.",
        );
      return {
        folioId,
        html: html ?? typstToHtml(source),
        format: "typst",
        ...(previous?.kit ? { kit: previous.kit } : {}),
        typstSource: source,
        updatedAt:
          previous?.typstSource === source ? previous.updatedAt : Date.now(),
      };
    },
    origin,
  );
  // An explicitly applied source supersedes the pending visual fallback.
  clearCrashMirror(folioId);
}

/** Sync installs the remote revision stamp instead of inventing a local edit. */
export async function saveFolioContentSnapshotToIdb(
  snapshot: FolioContentSnapshot,
): Promise<void> {
  const saved = await updateFolioContent(
    snapshot.folioId,
    (previous) => {
      const record: FolioContentSnapshot = {
        ...snapshot,
        format: "typst",
        typstSource:
          snapshot.typstSource ??
          (previous?.typstSource !== undefined
            ? reconcileTypstSource(previous.typstSource, snapshot.html)
            : htmlToTypst(snapshot.html)),
      };
      // The installed text is, by definition, what the server holds at this
      // revision: hash it as installed (a derived Typst source included) so
      // it does not read back as an unacknowledged edit.
      return "baseRevision" in snapshot
        ? { ...record, baseHash: folioContentHash(record) }
        : record;
    },
    "remote",
  );
  if (saved)
    window.dispatchEvent(
      new CustomEvent("twyne:typst-remote-change", {
        detail: {
          folioId: saved.folioId,
          source: saved.typstSource,
          html: saved.html,
        },
      }),
    );
}

/** Choose the piece type. "essay" is stored as absence, like a fresh folio. */
export async function saveFolioKitToIdb(
  folioId: string,
  kit: KitId,
): Promise<void> {
  await updateFolioContent(folioId, (previous) => {
    const { kit: oldKit, ...rest } = previous ?? {
      folioId,
      html: "",
      format: "typst" as const,
      typstSource: htmlToTypst(""),
      updatedAt: 0,
    };
    void oldKit;
    return {
      ...rest,
      ...(kit === "essay" ? {} : { kit }),
      updatedAt: Date.now(),
    };
  });
}

export async function deleteFolioContentFromIdb(
  folioId: string,
): Promise<void> {
  if (!isBrowser()) return;
  try {
    await reqAsPromise(
      (await openDb())
        .transaction("folio-content", "readwrite")
        .objectStore("folio-content")
        .delete(folioId),
    );
  } catch {
    /* ignore */
  }
}

export async function loadDraftHtmlFromIdb(folioId: string): Promise<string> {
  return loadFolioContentFromIdb(folioId);
}

export async function saveDraftHtmlToIdb(
  folioId: string,
  html: string,
): Promise<void> {
  return saveFolioContentToIdb(folioId, html);
}

/* ── Briefs (per folio) ─────────────────────────────────────────── */

export async function loadBriefFromIdb(
  folioId: string,
): Promise<ProjectBrief | null> {
  if (!isBrowser()) return null;
  try {
    const db = await openDb();
    const rec =
      (await reqAsPromise<BriefRecord | undefined>(
        db.transaction("brief").objectStore("brief").get(folioId),
      )) ?? null;
    return (rec?.brief as ProjectBrief | undefined) ?? null;
  } catch {
    return null;
  }
}

export async function saveBriefToIdb(
  folioId: string,
  brief: ProjectBrief,
): Promise<void> {
  if (!isBrowser()) return;
  try {
    // Briefs arrive from Qwik stores (attachments, probes); see toStorable.
    const rec: BriefRecord = {
      folioId,
      brief: toStorable(brief),
      updatedAt: Date.now(),
    };
    await reqAsPromise(
      (await openDb())
        .transaction("brief", "readwrite")
        .objectStore("brief")
        .put(rec),
    );
  } catch {
    /* ignore */
  }
}

export async function loadAllBriefsFromIdb(): Promise<
  Array<{ folioId: string; brief: ProjectBrief; updatedAt: number }>
> {
  if (!isBrowser()) return [];
  try {
    const db = await openDb();
    const records = await reqAsPromise<BriefRecord[]>(
      db.transaction("brief").objectStore("brief").getAll(),
    );
    return records
      .filter((record): record is BriefRecord & { brief: ProjectBrief } =>
        Boolean(record.folioId && record.brief),
      )
      .map((record) => ({
        folioId: record.folioId,
        brief: record.brief,
        updatedAt: record.updatedAt,
      }));
  } catch {
    return [];
  }
}

export async function deleteBriefFromIdb(folioId: string): Promise<void> {
  if (!isBrowser()) return;
  try {
    await reqAsPromise(
      (await openDb())
        .transaction("brief", "readwrite")
        .objectStore("brief")
        .delete(folioId),
    );
  } catch {
    /* ignore */
  }
}

/* ── Active folio id (single record) ────────────────────────────── */

export async function loadActiveFolioIdFromIdb(): Promise<string | null> {
  if (!isBrowser()) return null;
  try {
    const db = await openDb();
    const rec =
      (await reqAsPromise<MetaRecord | undefined>(
        db.transaction("meta").objectStore("meta").get("active-folio-id"),
      )) ?? null;
    return typeof rec?.value === "string" ? rec.value : null;
  } catch {
    return null;
  }
}

export async function saveActiveFolioIdToIdb(id: string): Promise<void> {
  if (!isBrowser()) return;
  try {
    const rec: MetaRecord = {
      key: "active-folio-id",
      value: id,
      updatedAt: Date.now(),
    };
    await reqAsPromise(
      (await openDb())
        .transaction("meta", "readwrite")
        .objectStore("meta")
        .put(rec),
    );
  } catch {
    /* ignore */
  }
}

export async function clearActiveFolioIdFromIdb(): Promise<void> {
  if (!isBrowser()) return;
  try {
    await reqAsPromise(
      (await openDb())
        .transaction("meta", "readwrite")
        .objectStore("meta")
        .delete("active-folio-id"),
    );
  } catch {
    /* ignore */
  }
}

/* ── Personas ───────────────────────────────────────────────────── */

export async function loadPersonasFromIdb(): Promise<Persona[]> {
  if (!isBrowser()) return [];
  try {
    const db = await openDb();
    return withResidentHallmarks(
      await reqAsPromise<Persona[]>(
        db.transaction("personas").objectStore("personas").getAll(),
      ),
    );
  } catch {
    return [];
  }
}

export async function savePersonasToIdb(personas: Persona[]): Promise<void> {
  if (!isBrowser()) return;
  try {
    await tx("personas", "readwrite", async (t) => {
      const store = t.objectStore("personas");
      store.clear();
      for (const p of personas) store.put(toStorable(p));
    });
  } catch {
    /* ignore */
  }
}

/* ── AI settings (single record, key="current") ─────────────────── */

/* ── Writer settings (single record, key="current") ───────────── */

export async function loadWriterSettingsFromIdb(): Promise<WriterSettings> {
  if (!getLocalStorage() && !hasIndexedDb())
    return { ...DEFAULT_WRITER_SETTINGS };
  const local = readLocalStorageJson<unknown>(WRITER_SETTINGS_STORAGE_KEY);
  if (local) return normalizeWriterSettings(local);
  if (hasIndexedDb()) {
    try {
      const db = await openDb();
      const rec =
        (await reqAsPromise<MetaRecord | undefined>(
          db
            .transaction("meta")
            .objectStore("meta")
            .get(WRITER_SETTINGS_META_KEY),
        )) ?? null;
      if (rec?.value) {
        return normalizeWriterSettings(rec.value);
      }
    } catch {
      /* fall through to localStorage */
    }
  }
  return { ...DEFAULT_WRITER_SETTINGS };
}

export async function saveWriterSettingsToIdb(
  settings: WriterSettings,
  sync = true,
): Promise<void> {
  if (!getLocalStorage() && !hasIndexedDb()) return;
  const normalized = normalizeWriterSettings(settings);
  writeLocalStorageJson(WRITER_SETTINGS_STORAGE_KEY, normalized);
  if (sync) await recordPreference("writer", normalized);
  if (!hasIndexedDb()) return;
  try {
    const rec: MetaRecord = {
      key: WRITER_SETTINGS_META_KEY,
      value: toStorable(normalized),
      updatedAt: Date.now(),
    };
    await reqAsPromise(
      (await openDb())
        .transaction("meta", "readwrite")
        .objectStore("meta")
        .put(rec),
    );
  } catch {
    /* ignore */
  }
}

export async function loadApparatusSettingsFromIdb(): Promise<ApparatusSettings> {
  if (!getLocalStorage() && !hasIndexedDb()) {
    return { ...DEFAULT_APPARATUS_SETTINGS };
  }
  const local = readLocalStorageJson<unknown>(APPARATUS_SETTINGS_STORAGE_KEY);
  if (local) return normalizeApparatusSettings(local);
  if (hasIndexedDb()) {
    try {
      const db = await openDb();
      const rec =
        (await reqAsPromise<MetaRecord | undefined>(
          db
            .transaction("meta")
            .objectStore("meta")
            .get(APPARATUS_SETTINGS_META_KEY),
        )) ?? null;
      if (rec?.value) {
        return normalizeApparatusSettings(rec.value);
      }
    } catch {
      /* fall through to localStorage */
    }
  }
  return { ...DEFAULT_APPARATUS_SETTINGS };
}

export async function saveApparatusSettingsToIdb(
  settings: ApparatusSettings,
  sync = true,
): Promise<void> {
  if (!getLocalStorage() && !hasIndexedDb()) return;
  const normalized = normalizeApparatusSettings(settings);
  writeLocalStorageJson(APPARATUS_SETTINGS_STORAGE_KEY, normalized);
  if (sync) await recordPreference("apparatus", normalized);
  if (!hasIndexedDb()) return;
  try {
    const rec: MetaRecord = {
      key: APPARATUS_SETTINGS_META_KEY,
      value: toStorable(normalized),
      updatedAt: Date.now(),
    };
    await reqAsPromise(
      (await openDb())
        .transaction("meta", "readwrite")
        .objectStore("meta")
        .put(rec),
    );
  } catch {
    /* ignore */
  }
}

function folioMetaKey(base: string, folioId?: string | null): string {
  return folioId ? `${base}:${folioId}` : base;
}

export async function loadRubricResultFromIdb(
  folioId?: string | null,
): Promise<RubricResult | null> {
  if (!isBrowser()) return null;
  try {
    const db = await openDb();
    const rec =
      (await reqAsPromise<MetaRecord | undefined>(
        db
          .transaction("meta")
          .objectStore("meta")
          .get(folioMetaKey("rubric-result", folioId)),
      )) ?? null;
    if (!rec?.value || typeof rec.value !== "object") return null;
    return rec.value as RubricResult;
  } catch {
    return null;
  }
}

export async function saveRubricResultToIdb(
  result: RubricResult,
  folioId?: string | null,
): Promise<void> {
  if (!isBrowser()) return;
  try {
    const rec: MetaRecord = {
      key: folioMetaKey("rubric-result", folioId),
      value: toStorable({ ...result, ...(folioId ? { folioId } : {}) }),
      updatedAt: Date.now(),
    };
    await reqAsPromise(
      (await openDb())
        .transaction("meta", "readwrite")
        .objectStore("meta")
        .put(rec),
    );
  } catch {
    /* ignore */
  }
}

export async function deleteRubricResultFromIdb(
  folioId?: string | null,
): Promise<void> {
  if (!isBrowser()) return;
  try {
    await reqAsPromise(
      (await openDb())
        .transaction("meta", "readwrite")
        .objectStore("meta")
        .delete(folioMetaKey("rubric-result", folioId)),
    );
  } catch {
    /* ignore */
  }
}

export async function loadRoomAnalysisFromIdb(
  folioId?: string | null,
): Promise<RoomAnalysis | null> {
  if (!isBrowser()) return null;
  try {
    const db = await openDb();
    const rec =
      (await reqAsPromise<MetaRecord | undefined>(
        db
          .transaction("meta")
          .objectStore("meta")
          .get(folioMetaKey("room-analysis", folioId)),
      )) ?? null;
    if (!rec?.value || typeof rec.value !== "object") return null;
    return rec.value as RoomAnalysis;
  } catch {
    return null;
  }
}

export async function saveRoomAnalysisToIdb(
  analysis: RoomAnalysis,
  folioId?: string | null,
): Promise<void> {
  if (!isBrowser()) return;
  try {
    const rec: MetaRecord = {
      key: folioMetaKey("room-analysis", folioId),
      value: toStorable({ ...analysis, ...(folioId ? { folioId } : {}) }),
      updatedAt: Date.now(),
    };
    await reqAsPromise(
      (await openDb())
        .transaction("meta", "readwrite")
        .objectStore("meta")
        .put(rec),
    );
  } catch {
    /* ignore */
  }
}

/* ── Generic meta access (arbitrary key/value in `meta`) ──────── */

/** Read any value previously stored in the `meta` store, or null. */
export async function loadMetaFromIdb<T = unknown>(
  key: string,
): Promise<T | null> {
  if (!isBrowser()) return null;
  try {
    const db = await openDb();
    const rec =
      (await reqAsPromise<MetaRecord | undefined>(
        db.transaction("meta").objectStore("meta").get(key),
      )) ?? null;
    if (rec?.value === undefined || rec?.value === null) return null;
    return rec.value as T;
  } catch {
    return null;
  }
}

/** Write any JSON-serialisable value into the `meta` store under `key`. */
export async function saveMetaToIdb(
  key: string,
  value: unknown,
): Promise<void> {
  if (!isBrowser()) return;
  try {
    const rec: MetaRecord = {
      key,
      value: toStorable(value),
      updatedAt: Date.now(),
    };
    await reqAsPromise(
      (await openDb())
        .transaction("meta", "readwrite")
        .objectStore("meta")
        .put(rec),
    );
  } catch {
    /* ignore */
  }
}

/**
 * Read, change and write one `meta` value in a single step, so what another
 * tab saved in between is not lost. Null removes it. Unlike `saveMetaToIdb`
 * this reports a write that failed, for work the writer would want to know
 * about.
 */
export async function updateMetaInIdb<T>(
  key: string,
  change: (before: T | null) => T | null,
): Promise<void> {
  if (!isBrowser()) return;
  await tx("meta", "readwrite", async (t) => {
    const store = t.objectStore("meta");
    const rec = await reqAsPromise<MetaRecord | undefined>(store.get(key));
    const value = change((rec?.value as T | undefined) ?? null);
    if (value === null) store.delete(key);
    else store.put({ key, value: toStorable(value), updatedAt: Date.now() });
  });
}

/**
 * The same for `meta` values that only make sense together: `change` gets them
 * in the order of `keys`, and all of what it returns is written, or none of it.
 * Null in place of a value removes it; null alone leaves everything as it was.
 */
export async function updateMetasInIdb(
  keys: readonly string[],
  change: (before: unknown[]) => unknown[] | null,
): Promise<void> {
  if (!isBrowser()) return;
  await tx("meta", "readwrite", async (t) => {
    const store = t.objectStore("meta");
    const before = await Promise.all(
      keys.map((key) =>
        reqAsPromise<MetaRecord | undefined>(store.get(key)).then(
          (rec) => rec?.value ?? null,
        ),
      ),
    );
    const after = change(before);
    if (!after) return;
    keys.forEach((key, i) => {
      if (after[i] === before[i]) return;
      if (after[i] === null) store.delete(key);
      else
        store.put({ key, value: toStorable(after[i]), updatedAt: Date.now() });
    });
  });
}

/** Every `meta` value whose key starts with `prefix`. */
export async function listMetaFromIdb<T = unknown>(
  prefix: string,
): Promise<{ key: string; value: T }[]> {
  if (!isBrowser()) return [];
  try {
    const records = await reqAsPromise<MetaRecord[]>(
      (await openDb())
        .transaction("meta")
        .objectStore("meta")
        .getAll(IDBKeyRange.bound(prefix, `${prefix}\uffff`)),
    );
    return records.map(({ key, value }) => ({ key, value: value as T }));
  } catch {
    return [];
  }
}

/* ── Content-free local usage ledgers ─────────────────────────── */

export interface StoredUsageCursor {
  occurredAt: number;
  eventKey: string;
}

export interface StoredUsagePageInput {
  from: number | null;
  to: number;
  after?: StoredUsageCursor;
  limit: number;
}

function timestampRange(from: number | null, to: number): IDBKeyRange {
  return from === null
    ? IDBKeyRange.upperBound(to, true)
    : IDBKeyRange.bound(from, to, false, true);
}

/** Insert once by eventKey. Existing attempts are successful no-ops. */
export async function addUsageEventRecordToIdb(
  record: StoredUsageEventRecord,
): Promise<boolean> {
  if (!isBrowser()) return false;
  try {
    return await tx(IDB_USAGE_EVENT_STORE, "readwrite", async (t) => {
      const store = t.objectStore(IDB_USAGE_EVENT_STORE);
      const existing = await reqAsPromise<StoredUsageEventRecord | undefined>(
        store.get(record.eventKey),
      );
      if (existing) return false;
      await reqAsPromise(store.add(record));
      return true;
    });
  } catch {
    return false;
  }
}

/** Bounded chronological page; equal timestamps are ordered by eventKey. */
export async function listUsageEventRecordsFromIdb(
  input: StoredUsagePageInput,
): Promise<StoredUsageEventRecord[]> {
  if (!isBrowser()) return [];
  const limit = Math.max(1, Math.min(200, Math.floor(input.limit)));
  try {
    return await tx(
      IDB_USAGE_EVENT_STORE,
      "readonly",
      (t) =>
        new Promise<StoredUsageEventRecord[]>((resolve, reject) => {
          const rows: StoredUsageEventRecord[] = [];
          const request = t
            .objectStore(IDB_USAGE_EVENT_STORE)
            .index(IDB_USAGE_OCCURRED_AT_INDEX)
            .openCursor(timestampRange(input.from, input.to));
          request.onerror = () => reject(request.error);
          request.onsuccess = () => {
            const cursor = request.result;
            if (!cursor || rows.length >= limit) {
              resolve(rows);
              return;
            }
            const row = cursor.value as StoredUsageEventRecord;
            const after = input.after;
            const isAfter =
              !after ||
              row.occurredAt > after.occurredAt ||
              (row.occurredAt === after.occurredAt &&
                row.eventKey.localeCompare(after.eventKey) > 0);
            if (isAfter) rows.push(row);
            cursor.continue();
          };
        }),
    );
  } catch {
    return [];
  }
}

export async function markUsageEventsSynchronizedToIdb(
  eventKeys: readonly string[],
  accountId: string,
): Promise<void> {
  if (!isBrowser() || eventKeys.length === 0) return;
  try {
    await tx(IDB_USAGE_EVENT_STORE, "readwrite", async (t) => {
      const store = t.objectStore(IDB_USAGE_EVENT_STORE);
      for (const eventKey of eventKeys) {
        const row = await reqAsPromise<StoredUsageEventRecord | undefined>(
          store.get(eventKey),
        );
        if (!row || row.synchronizedAccountId) continue;
        await reqAsPromise(
          store.put({
            ...row,
            synchronizedAccountId: accountId,
            excludedFromSync: undefined,
          }),
        );
      }
    });
  } catch {
    /* sync acknowledgement can retry safely */
  }
}

/** Freeze currently-unassigned rows on this device before switching account. */
export async function excludeUnsynchronizedUsageEventsFromIdb(): Promise<void> {
  if (!isBrowser()) return;
  try {
    await tx(
      IDB_USAGE_EVENT_STORE,
      "readwrite",
      (t) =>
        new Promise<void>((resolve, reject) => {
          const store = t.objectStore(IDB_USAGE_EVENT_STORE);
          const request = store.openCursor();
          request.onerror = () => reject(request.error);
          request.onsuccess = () => {
            const cursor = request.result;
            if (!cursor) {
              resolve();
              return;
            }
            const row = cursor.value as StoredUsageEventRecord;
            if (!row.synchronizedAccountId && !row.excludedFromSync) {
              cursor.update({ ...row, excludedFromSync: true });
            }
            cursor.continue();
          };
        }),
    );
  } catch {
    /* preserve rows; unresolved switches remain safe by default */
  }
}

export async function loadWritingActivityDetailFromIdb(
  activityKey: string,
): Promise<WritingActivityDetail | null> {
  if (!isBrowser()) return null;
  try {
    return (
      (await reqAsPromise<WritingActivityDetail | undefined>(
        (await openDb())
          .transaction(IDB_WRITING_ACTIVITY_STORE)
          .objectStore(IDB_WRITING_ACTIVITY_STORE)
          .get(activityKey),
      )) ?? null
    );
  } catch {
    return null;
  }
}

export async function putWritingActivityDetailToIdb(
  detail: WritingActivityDetail,
): Promise<void> {
  if (!isBrowser()) return;
  try {
    await reqAsPromise(
      (await openDb())
        .transaction(IDB_WRITING_ACTIVITY_STORE, "readwrite")
        .objectStore(IDB_WRITING_ACTIVITY_STORE)
        .put(toStorable(detail)),
    );
  } catch {
    /* writing remains available if activity telemetry storage fails */
  }
}

export async function listWritingActivityDetailsFromIdb(input: {
  fromDay: string;
  toDay: string;
  limit: number;
}): Promise<WritingActivityDetail[]> {
  if (!isBrowser()) return [];
  const limit = Math.max(1, Math.min(2_000, Math.floor(input.limit)));
  try {
    return await tx(
      IDB_WRITING_ACTIVITY_STORE,
      "readonly",
      (t) =>
        new Promise<WritingActivityDetail[]>((resolve, reject) => {
          const rows: WritingActivityDetail[] = [];
          const request = t
            .objectStore(IDB_WRITING_ACTIVITY_STORE)
            .index(IDB_WRITING_DAY_INDEX)
            .openCursor(
              IDBKeyRange.bound(input.fromDay, input.toDay, false, true),
            );
          request.onerror = () => reject(request.error);
          request.onsuccess = () => {
            const cursor = request.result;
            if (!cursor || rows.length >= limit) {
              resolve(rows);
              return;
            }
            rows.push(cursor.value as WritingActivityDetail);
            cursor.continue();
          };
        }),
    );
  } catch {
    return [];
  }
}

export async function deleteLocalUsageHistoryFromIdb(
  input: {
    includeWritingActivity?: boolean;
  } = {},
): Promise<void> {
  if (!isBrowser()) return;
  const stores = [
    IDB_USAGE_EVENT_STORE,
    ...(input.includeWritingActivity ? [IDB_WRITING_ACTIVITY_STORE] : []),
  ];
  try {
    await tx(stores, "readwrite", (t) => {
      for (const store of stores) t.objectStore(store).clear();
    });
  } catch {
    /* explicit UI surfaces report their own retry state */
  }
}

/* ── AI settings (single record, key="current") ──────────────── */

// Serialize writes so a slow earlier transaction cannot restore an old mode.
let aiSettingsSaveQueue: Promise<void> = Promise.resolve();
let aiSettingsRevision = 0;

export async function loadAiSettingsFromIdb(): Promise<AiSettings | null> {
  let pending: Promise<void>;
  do {
    pending = aiSettingsSaveQueue;
    await pending;
  } while (pending !== aiSettingsSaveQueue);
  const revision = aiSettingsRevision;
  if (!getLocalStorage() && !hasIndexedDb()) return null;
  const local = readLocalStorageJson<AiSettings>(AI_SETTINGS_STORAGE_KEY);
  if (local) return local;
  if (hasIndexedDb()) {
    try {
      const db = await openDb();
      const rec =
        (await reqAsPromise<MetaRecord | undefined>(
          db
            .transaction("ai-settings")
            .objectStore("ai-settings")
            .get("current"),
        )) ?? null;
      // A save may have started while this older IndexedDB read was pending.
      if (revision !== aiSettingsRevision) return loadAiSettingsFromIdb();
      const value = (rec?.value as AiSettings | undefined) ?? null;
      if (value) return value;
    } catch {
      // Fall through to localStorage.
    }
  }
  return null;
}

/**
 * Announce that the AI settings changed.
 *
 * The orchestrator memoises the settings for the life of the page, so a key
 * added on the Settings route was invisible to every feature until a reload.
 * which is how a writer with a perfectly good OpenAI key ended up on the
 * hosted path being told they were not signed in. An event rather than a
 * direct call because `ai-orchestrator` already imports this module.
 */
function announceAiSettingsSaved(): void {
  if (typeof window === "undefined") return;
  if (typeof window.dispatchEvent !== "function") return;
  window.dispatchEvent(new CustomEvent("twyne:ai-settings-saved"));
}

export async function saveAiSettingsToIdb(
  settings: AiSettings,
  sync = true,
): Promise<void> {
  // Capture before yielding: callers often pass mutable Qwik store proxies.
  const snapshot = toStorable(settings);
  aiSettingsRevision += 1;
  const save = aiSettingsSaveQueue.then(async () => {
    const localSaved = writeLocalStorageJson(AI_SETTINGS_STORAGE_KEY, snapshot);
    let indexedDbSaved = false;
    if (hasIndexedDb()) {
      try {
        // A successful put request is not a committed transaction: quota or
        // storage failures can still abort it afterwards.
        await tx("ai-settings", "readwrite", (transaction) => {
          transaction.objectStore("ai-settings").put({
            key: "current",
            value: snapshot,
            updatedAt: Date.now(),
          } satisfies MetaRecord);
        });
        indexedDbSaved = true;
      } catch {
        // localStorage is a valid durable fallback when IndexedDB fails.
      }
    }
    if (!localSaved) {
      if (!indexedDbSaved) {
        throw new Error(
          "AI settings could not be saved in this browser. Try again.",
        );
      }
      // Reads prefer localStorage. After the IDB commit, remove a stale copy
      // left by a failed localStorage write so it cannot re-enable BYOK later.
      const storage = getLocalStorage();
      if (storage) {
        try {
          storage.removeItem(AI_SETTINGS_STORAGE_KEY);
        } catch {
          throw new Error(
            "AI settings could not be saved in this browser. Try again.",
          );
        }
      }
    }
    if (sync) await recordPreference("ai", snapshot);
    announceAiSettingsSaved();
  });
  // Failed saves must reject to the caller without poisoning later retries.
  aiSettingsSaveQueue = save.catch(() => {});
  return save;
}

/* ── Lix blob (the versioned draft store) ───────────────────────── */

/* ── Downloaded on-device model files ───────────────────────────── */

export interface ModelFileRecord {
  id: string;
  blob: Blob;
  bytes: number;
  updatedAt: number;
}

/** Save a downloaded model file under its remote URL as the key. */
export async function saveModelFileToIdb(
  id: string,
  blob: Blob,
): Promise<void> {
  if (!hasIndexedDb()) throw new Error("IndexedDB unavailable");
  const rec: ModelFileRecord = {
    id,
    blob,
    bytes: blob.size,
    updatedAt: Date.now(),
  };
  await tx("models", "readwrite", (transaction) => {
    transaction.objectStore("models").put(rec);
  });
}

export async function loadModelFileFromIdb(id: string): Promise<Blob | null> {
  if (!hasIndexedDb()) return null;
  try {
    const db = await openDb();
    const rec = await reqAsPromise<ModelFileRecord | undefined>(
      db.transaction("models").objectStore("models").get(id),
    );
    return rec?.blob instanceof Blob ? rec.blob : null;
  } catch {
    return null;
  }
}

export async function listModelFilesFromIdb(
  prefix: string,
): Promise<ModelFileRecord[]> {
  if (!hasIndexedDb()) return [];
  try {
    const db = await openDb();
    const all = await reqAsPromise<ModelFileRecord[]>(
      db.transaction("models").objectStore("models").getAll(),
    );
    return all.filter((rec) => rec.id.startsWith(prefix));
  } catch {
    return [];
  }
}

export async function deleteModelFileFromIdb(id: string): Promise<void> {
  if (!hasIndexedDb()) return;
  try {
    await reqAsPromise(
      (await openDb())
        .transaction("models", "readwrite")
        .objectStore("models")
        .delete(id),
    );
  } catch {
    /* ignore */
  }
}

/* ── Voice notes (recorded audio, kept beside its transcript) ───── */

interface VoiceNoteRecord {
  id: string;
  blob: Blob;
  updatedAt: number;
}

export async function saveVoiceNoteBlob(id: string, blob: Blob): Promise<void> {
  if (!isBrowser()) return;
  const rec: VoiceNoteRecord = { id, blob, updatedAt: Date.now() };
  await tx("voice-notes", "readwrite", (t) => {
    t.objectStore("voice-notes").put(rec);
  });
}

export async function loadVoiceNoteBlob(id: string): Promise<Blob | null> {
  if (!isBrowser()) return null;
  try {
    const db = await openDb();
    const rec = await reqAsPromise<VoiceNoteRecord | undefined>(
      db.transaction("voice-notes").objectStore("voice-notes").get(id),
    );
    return rec?.blob instanceof Blob ? rec.blob : null;
  } catch {
    return null;
  }
}

export async function deleteVoiceNoteBlob(id: string): Promise<void> {
  if (!isBrowser()) return;
  try {
    await tx("voice-notes", "readwrite", (t) => {
      t.objectStore("voice-notes").delete(id);
    });
  } catch {
    // The transcript is the record of consequence; a stranded blob is not
    // worth failing a delete over.
  }
}

export async function loadLixBlobFromIdb(): Promise<Blob | null> {
  if (!isBrowser()) return null;
  try {
    const db = await openDb();
    const rec =
      (await reqAsPromise<MetaRecord | undefined>(
        db.transaction("lix-blob").objectStore("lix-blob").get("current"),
      )) ?? null;
    const v = rec?.value;
    if (v instanceof Blob) return v;
    if (v instanceof ArrayBuffer) return new Blob([v]);
    if (v instanceof Uint8Array) return new Blob([v]);
    return null;
  } catch {
    return null;
  }
}

export async function saveLixBlobToIdb(blob: Blob): Promise<void> {
  if (!isBrowser()) return;
  try {
    const rec: MetaRecord = {
      key: "current",
      value: blob,
      updatedAt: Date.now(),
    };
    await reqAsPromise(
      (await openDb())
        .transaction("lix-blob", "readwrite")
        .objectStore("lix-blob")
        .put(rec),
    );
  } catch {
    /* ignore */
  }
}

/** Kept separate from "current", which is the writer's private Lix store. */
export interface SharedLixSnapshot {
  folioId: string;
  blob: Blob;
  /** The local manuscript observed at the checkpoint, for recovering later edits. */
  draft: Pick<FolioContentSnapshot, "html" | "typstSource"> | null;
}

export async function loadSharedLixSnapshotFromIdb(
  lixId: string,
): Promise<SharedLixSnapshot | null> {
  if (!isBrowser()) return null;
  const db = await openDb();
  const rec = await reqAsPromise<MetaRecord | undefined>(
    db.transaction("lix-blob").objectStore("lix-blob").get(`shared:${lixId}`),
  );
  return (rec?.value as SharedLixSnapshot | undefined) ?? null;
}

export async function saveSharedLixSnapshotToIdb(
  lixId: string,
  snapshot: SharedLixSnapshot,
): Promise<void> {
  if (!isBrowser()) return;
  // Unlike the optional private-store cache, unsent shared edits must report
  // persistence failures. Resolve only once the transaction commits.
  await tx("lix-blob", "readwrite", (t) => {
    t.objectStore("lix-blob").put({
      key: `shared:${lixId}`,
      value: snapshot,
      updatedAt: Date.now(),
    } satisfies MetaRecord);
  });
}

/** Recovery copies are device-local and never part of account content sync. */
export async function saveSharedRecoveryToIdb(
  recovery: import("./shared-reconciliation").SharedRecovery,
): Promise<void> {
  if (!isBrowser()) throw new Error("Local recovery storage is unavailable.");
  await tx("lix-blob", "readwrite", (t) => {
    t.objectStore("lix-blob").put({
      key: `recovery:${recovery.lixId}`,
      value: recovery,
      updatedAt: Date.now(),
    } satisfies MetaRecord);
  });
}

export async function loadSharedRecoveryFromIdb(
  lixId: string,
): Promise<import("./shared-reconciliation").SharedRecovery | null> {
  if (!isBrowser()) return null;
  const db = await openDb();
  const rec = await reqAsPromise<MetaRecord | undefined>(
    db.transaction("lix-blob").objectStore("lix-blob").get(`recovery:${lixId}`),
  );
  return (
    (rec?.value as
      | import("./shared-reconciliation").SharedRecovery
      | undefined) ?? null
  );
}

/* ── Comments (inline user comments) ─────────────────────────────── */

export async function loadCommentsFromIdb(): Promise<unknown[]> {
  if (!isBrowser()) return [];
  try {
    const db = await openDb();
    return reqAsPromise<unknown[]>(
      db.transaction("comments").objectStore("comments").getAll(),
    );
  } catch {
    return [];
  }
}

export async function saveCommentsToIdb(comments: unknown[]): Promise<void> {
  if (!isBrowser()) return;
  try {
    await tx("comments", "readwrite", async (t) => {
      const store = t.objectStore("comments");
      store.clear();
      for (const c of comments) store.put(toStorable(c));
    });
  } catch {
    /* ignore */
  }
}

/* ── Wipe (debug + privacy) ─────────────────────────────────────── */

export async function clearIdbStore(): Promise<void> {
  if (!isBrowser()) return;
  try {
    const db = await openDb();
    const stores = Array.from(db.objectStoreNames);
    await tx(stores, "readwrite", async (t) => {
      for (const name of stores) t.objectStore(name).clear();
    });
  } catch {
    /* ignore */
  }
}
