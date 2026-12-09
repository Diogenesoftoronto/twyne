import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  mock,
  test,
} from "bun:test";
import { getFunctionName } from "convex/server";
import { api } from "../../convex/_generated/api";
import {
  DEFAULT_APPARATUS_SETTINGS,
  DEFAULT_WRITER_SETTINGS,
  type AiSettings,
  type ApparatusSettings,
  type PersonaFeedback,
  type ProjectBrief,
  type RubricResult,
  type WriterSettings,
} from "../types";
import type { BibEntry } from "./bibliography";
import { lockBrowserGlobalsForTestFile } from "./test-browser-globals-lock";
import { folioContentHash } from "./folio-sync-state";

/**
 * A minimal event bus standing in for `window`. Another suite may swap the
 * global `CustomEvent` for a jsdom one, which a native EventTarget rejects;
 * this accepts any event-shaped object, so the suite is order-independent.
 */
function createEventBus() {
  const listeners = new Map<string, Set<(event: Event) => void>>();
  return {
    addEventListener: (type: string, fn: (event: Event) => void) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    },
    removeEventListener: (type: string, fn: (event: Event) => void) => {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent: (event: Event) => {
      for (const fn of [...(listeners.get(event.type) ?? [])]) fn(event);
      return true;
    },
  };
}

/**
 * These tests exercise the folio sync path — "gracefully sending information
 * through the folio" — without a real browser or Convex backend. We give the
 * module a minimal `window`, mock the IndexedDB + Lix layers it reads from, and
 * inject a fake Convex client to observe (or fail) the outgoing mutation.
 */

const originalWindow = globalThis.window;
const originalLocalStorage = globalThis.localStorage;
const syncRefreshes: Array<{ html: string; detail?: unknown }> = [];
const windowEvents = createEventBus();
const releaseBrowserGlobalsLock = await lockBrowserGlobalsForTestFile();
const localStorageShim = (() => {
  const store: Record<string, string> = {};
  return {
    getItem: (k: string) => (k in store ? store[k] : null),
    setItem: (k: string, v: string) => {
      store[k] = v;
    },
    removeItem: (k: string) => {
      delete store[k];
    },
    clear: () => {
      for (const k of Object.keys(store)) delete store[k];
    },
  };
})();

// Minimal browser global so the local-first guard (`typeof window`) passes.
Object.defineProperty(globalThis, "window", {
  configurable: true,
  value: {
    localStorage: localStorageShim,
    addEventListener: windowEvents.addEventListener,
    removeEventListener: windowEvents.removeEventListener,
    dispatchEvent: (event: Event) => {
      if (event.type === "twyne:remote-sync")
        syncRefreshes.push({
          html: folioHtml,
          detail: (event as CustomEvent).detail,
        });
      return windowEvents.dispatchEvent(event);
    },
  },
});
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: localStorageShim,
});

const SAMPLE_FOLIOS = [
  { id: "f1", name: "Draft", type: "draft", createdAt: 1, updatedAt: 2 },
];
/** Mutable view of the folio store — tests shrink it to model a deletion. */
let foliosStore = [...SAMPLE_FOLIOS];
/** Mutable view of the active-folio pointer — cleared when its folio leaves. */
let activeFolioIdForTest: string | null = "f1";
const SAMPLE_HTML = "<p>hello from the folio</p>";
let contentWrites = 0;
let lixPersists = 0;
/** Folio ids whose manuscript was written to IndexedDB, in order. */
const contentWrittenIds: string[] = [];
/** Manuscripts of folios other than f1, for tests with several pieces. */
const otherContent = new Map<string, string>();
/** The draft as it currently stands locally. Tests move it to model typing. */
let folioHtml = SAMPLE_HTML;
let folioTypstSource: string | undefined;
/** This device's edit clock for the local record. */
let folioUpdatedAt = 2;
/** Per-folio server base each local record carries (revision + hash). */
const folioBase = new Map<
  string,
  { baseRevision?: number | null; baseHash?: string }
>();
function localHash(id: string): string {
  return folioContentHash({
    html: id === "f1" ? folioHtml : (otherContent.get(id) ?? ""),
    typstSource: id === "f1" ? folioTypstSource : undefined,
  });
}
/** Model a device whose local copy matches server revision `revision`. */
function markClean(id: string, revision: number): void {
  folioBase.set(id, { baseRevision: revision, baseHash: localHash(id) });
}
const SAMPLE_BIBLIOGRAPHY: BibEntry[] = [
  {
    id: "bib-1",
    folioId: "f1",
    title: "A Source Worth Keeping",
    url: "https://example.com/source",
    accessedAt: 10,
    createdAt: 10,
  },
];
const AI_SETTINGS_STORAGE_KEY = "twyne.ai-settings.current";
const WRITER_SETTINGS_STORAGE_KEY = "twyne.writer-settings.current";
const APPARATUS_SETTINGS_STORAGE_KEY = "twyne.apparatus-settings.current";
const BIBLIOGRAPHY_PATH = "/bibliography.json";
const WRITING_ACTIVITY_FN = getFunctionName(api.writingActivity.recordActivity);
const lixFiles = new Map<string, unknown>();
const metaStore = new Map<string, unknown>();
const writtenLixFiles: Array<{ path: string; value: unknown }> = [];
let lixBlobFromIdb: Blob | null = null;

function readLocalStorageJson<T>(key: string): T | null {
  try {
    const raw = localStorageShim.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeLocalStorageJson(key: string, value: unknown): void {
  localStorageShim.setItem(key, JSON.stringify(value));
}

function normalizeWriterSettings(value: unknown): WriterSettings {
  if (!value || typeof value !== "object")
    return { ...DEFAULT_WRITER_SETTINGS };
  const v = value as Partial<WriterSettings>;
  return {
    interviewStyle:
      v.interviewStyle === "conversational" ? "conversational" : "form",
    profile: {
      displayName:
        typeof v.profile?.displayName === "string"
          ? v.profile.displayName
          : DEFAULT_WRITER_SETTINGS.profile.displayName,
      personalFacts:
        typeof v.profile?.personalFacts === "string"
          ? v.profile.personalFacts
          : DEFAULT_WRITER_SETTINGS.profile.personalFacts,
      feedbackStyle:
        v.profile?.feedbackStyle === "direct" ||
        v.profile?.feedbackStyle === "gentle"
          ? v.profile.feedbackStyle
          : DEFAULT_WRITER_SETTINGS.profile.feedbackStyle,
      feedbackNotes:
        typeof v.profile?.feedbackNotes === "string"
          ? v.profile.feedbackNotes
          : DEFAULT_WRITER_SETTINGS.profile.feedbackNotes,
    },
  };
}

function normalizeApparatusSettings(value: unknown): ApparatusSettings {
  if (!value || typeof value !== "object") {
    return { ...DEFAULT_APPARATUS_SETTINGS };
  }
  const v = value as Partial<ApparatusSettings>;
  const rawMax =
    typeof v.maxResults === "number"
      ? v.maxResults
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
    researchProvider:
      v.researchProvider === "search-api" ||
      v.researchProvider === "model-web-search" ||
      v.researchProvider === "web-mcp"
        ? v.researchProvider
        : DEFAULT_APPARATUS_SETTINGS.researchProvider,
    searchBackend: v.searchBackend
      ? { ...v.searchBackend }
      : { ...DEFAULT_APPARATUS_SETTINGS.searchBackend },
    maxResults: Math.max(1, Math.min(20, maxResults)),
    mcpServers: Array.isArray(v.mcpServers) ? [...v.mcpServers] : [],
  };
}

// Stub the local storage layers buildLocalSnapshot() reads from.
mock.module("./idb", () => ({
  FOLIO_CONTENT_SAVED: "twyne:folio-content-saved",
  saveFolioTypstToIdb: async () => {},
  // Read paths used by buildLocalSnapshot()
  loadFoliosFromIdb: async () => foliosStore,
  loadAllBriefsFromIdb: async () => [],
  loadActiveFolioIdFromIdb: async () => activeFolioIdForTest,
  loadFolioContentFromIdb: async () => folioHtml,
  loadFolioContentSnapshotFromIdb: async (id = "f1") => ({
    folioId: id,
    html: id === "f1" ? folioHtml : (otherContent.get(id) ?? ""),
    ...(folioTypstSource !== undefined && id === "f1"
      ? { format: "typst", typstSource: folioTypstSource }
      : {}),
    updatedAt: folioUpdatedAt,
    ...(folioBase.get(id) ?? {}),
  }),
  acknowledgeFolioContentInIdb: async (
    id: string,
    revision: number,
    hash: string,
  ) => {
    const base = folioBase.get(id);
    if (typeof base?.baseRevision === "number" && base.baseRevision > revision)
      return;
    folioBase.set(id, { baseRevision: revision, baseHash: hash });
  },
  clearFolioBaseInIdb: async (id: string) => {
    folioBase.set(id, { baseRevision: null });
  },
  loadPersonasFromIdb: async () => [],
  loadDraftHtmlFromIdb: async () => "",
  loadLixBlobFromIdb: async () => lixBlobFromIdb,
  // Write paths convex-sync imports but our tests never hit — safe no-ops.
  saveFoliosToIdb: async (folios: typeof SAMPLE_FOLIOS) => {
    foliosStore = [...folios];
  },
  deleteFolioFromIdb: async (id: string) => {
    foliosStore = foliosStore.filter((folio) => folio.id !== id);
  },
  saveBriefToIdb: async () => {},
  deleteBriefFromIdb: async () => {},
  saveFolioContentSnapshotToIdb: async (snapshot: {
    folioId?: string;
    html: string;
    baseRevision?: number | null;
  }) => {
    contentWrites++;
    const id = snapshot.folioId ?? "f1";
    contentWrittenIds.push(id);
    if (id === "f1") folioHtml = snapshot.html;
    else otherContent.set(id, snapshot.html);
    if ("baseRevision" in snapshot)
      folioBase.set(id, {
        baseRevision: snapshot.baseRevision,
        baseHash: localHash(id),
      });
  },
  deleteFolioContentFromIdb: async () => {
    folioHtml = "";
  },
  savePersonasToIdb: async () => {},
  saveDraftHtmlToIdb: async () => {},
  loadRubricResultFromIdb: async () => null,
  saveRubricResultToIdb: async () => {},
  deleteRubricResultFromIdb: async () => {},
  saveActiveFolioIdToIdb: async (id: string) => {
    activeFolioIdForTest = id;
  },
  clearActiveFolioIdFromIdb: async () => {
    activeFolioIdForTest = null;
  },
  clearIdbStore: async () => {},
  loadMetaFromIdb: async <T>(key: string) =>
    (metaStore.get(key) as T | undefined) ?? null,
  saveMetaToIdb: async (key: string, value: unknown) => {
    metaStore.set(key, value);
  },
  loadAiSettingsFromIdb: async () =>
    readLocalStorageJson<AiSettings>(AI_SETTINGS_STORAGE_KEY),
  saveAiSettingsToIdb: async (settings: AiSettings) => {
    writeLocalStorageJson(AI_SETTINGS_STORAGE_KEY, settings);
  },
  loadWriterSettingsFromIdb: async () =>
    normalizeWriterSettings(
      readLocalStorageJson<WriterSettings>(WRITER_SETTINGS_STORAGE_KEY),
    ),
  saveWriterSettingsToIdb: async (settings: WriterSettings) => {
    writeLocalStorageJson(WRITER_SETTINGS_STORAGE_KEY, settings);
  },
  loadApparatusSettingsFromIdb: async () =>
    normalizeApparatusSettings(
      readLocalStorageJson<ApparatusSettings>(APPARATUS_SETTINGS_STORAGE_KEY),
    ),
  saveApparatusSettingsToIdb: async (settings: ApparatusSettings) => {
    writeLocalStorageJson(APPARATUS_SETTINGS_STORAGE_KEY, settings);
  },
}));

mock.module("./lix", () => ({
  BRIEF_PATH: "/brief.json",
  readFileAsJson: async (path: string) => lixFiles.get(path) ?? null,
  writeFileAsJson: async (path: string, value: unknown) => {
    lixFiles.set(path, value);
    writtenLixFiles.push({ path, value });
  },
  persistToIdb: async () => {
    lixPersists++;
  },
}));

const {
  setConvexSyncContext,
  clearConvexSyncContext,
  flushNow,
  markDirty,
  syncToConvex,
  loadFromConvex,
  mergeBibliographyEntries,
  pauseConvexSyncContext,
  getPendingSyncConflicts,
} = await import("./convex-sync");

interface RecordingClient {
  mutationCalls: Array<Record<string, unknown>>;
  queryCalls: Array<Record<string, unknown>>;
  query: (...args: unknown[]) => Promise<unknown>;
  mutation: (
    ref: Parameters<typeof getFunctionName>[0],
    args: Record<string, unknown>,
  ) => Promise<unknown>;
}

function emptyRemoteSnapshot(): SyncedSnapshot {
  return {
    syncRevision: 0,
    briefs: [],
    legacyBrief: null,
    legacyBriefUpdatedAt: 0,
    folios: [],
    foliosUpdatedAt: 0,
    folioContent: [],
    customPersonas: null,
    customPersonasUpdatedAt: 0,
    personaNotes: [],
    personaReplies: [],
    rubricResults: [],
    bibliography: [],
    bibliographyUpdatedAt: 0,
  };
}

interface SyncedSnapshot {
  syncRevision: number;
  briefs: Array<{
    folioId: string;
    brief: ProjectBrief;
    updatedAt: number;
  }>;
  legacyBrief: ProjectBrief | null;
  legacyBriefUpdatedAt: number;
  folios: typeof SAMPLE_FOLIOS;
  foliosUpdatedAt: number;
  folioContent: Array<{
    folioId: string;
    html: string;
    updatedAt: number;
    revision?: number;
  }>;
  customPersonas: unknown[] | null;
  customPersonasUpdatedAt: number;
  personaNotes: unknown[];
  personaReplies: unknown[];
  rubricResults: Array<{
    folioId?: string;
    result: RubricResult;
    updatedAt: number;
  }>;
  bibliography: BibEntry[];
  bibliographyUpdatedAt: number;
}

function makeClient(
  opts: {
    fail?: boolean;
    queryResult?: unknown;
    queryResults?: unknown[];
  } = {},
): RecordingClient {
  const mutationCalls: Array<Record<string, unknown>> = [];
  const queryCalls: Array<Record<string, unknown>> = [];
  const queryResults = [...(opts.queryResults ?? [])];
  return {
    mutationCalls,
    queryCalls,
    query: async (_ref, args) => {
      queryCalls.push((args ?? {}) as Record<string, unknown>);
      return queryResults.length > 0
        ? queryResults.shift()
        : (opts.queryResult ?? null);
    },
    mutation: async (ref, args) => {
      // `recordWritingActivity` fires an unrelated telemetry ping through the
      // same client. It is throttled to once every two minutes, so whether it
      // lands inside a given test depends on which test ran first — recording
      // it here made the sync assertions order-dependent. Only sync mutations
      // are interesting to these tests.
      //
      // Compared by name because `api` is a Proxy that mints a fresh object on
      // every property access, so `ref === api.x.y` is never true.
      if (getFunctionName(ref) !== WRITING_ACTIVITY_FN) {
        mutationCalls.push(args);
      }
      if (opts.fail) throw new Error("network down");
      return { folioRevisions: acknowledged(args) };
    },
  };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

/** What `pushAll` acknowledges for each pushed manuscript. */
function acknowledged(args: Record<string, unknown>) {
  const rows = (args.folioContent ?? []) as Array<{
    folioId: string;
    baseRevision?: number | null;
  }>;
  return rows.map((row) => ({
    folioId: row.folioId,
    revision: (row.baseRevision ?? 0) + 1,
  }));
}

/** Pushed manuscripts without the sync metadata (base revision, edit time). */
function manuscripts(rows: unknown): unknown {
  if (!Array.isArray(rows)) return rows;
  return rows.map((row: Record<string, unknown>) => {
    const { baseRevision, clientUpdatedAt, ...rest } = row;
    void baseRevision;
    void clientUpdatedAt;
    return rest;
  });
}

afterEach(() => {
  clearConvexSyncContext();
  syncRefreshes.length = 0;
  lixFiles.clear();
  metaStore.clear();
  writtenLixFiles.length = 0;
  localStorageShim.clear();
  lixBlobFromIdb = null;
  folioHtml = SAMPLE_HTML;
  folioTypstSource = undefined;
  foliosStore = [...SAMPLE_FOLIOS];
  activeFolioIdForTest = "f1";
  contentWrittenIds.length = 0;
  otherContent.clear();
  folioBase.clear();
  folioUpdatedAt = 2;
});

afterAll(() => {
  mock.restore();
  if (originalWindow === undefined) {
    Reflect.deleteProperty(globalThis, "window");
  } else {
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: originalWindow,
    });
  }
  if (originalLocalStorage === undefined) {
    Reflect.deleteProperty(globalThis, "localStorage");
  } else {
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: originalLocalStorage,
    });
  }
  releaseBrowserGlobalsLock();
});

describe("folio sync (convex-sync)", () => {
  test("a fresh local draft cannot hide older cloud folios on sign-in", async () => {
    foliosStore = [{ ...SAMPLE_FOLIOS[0], updatedAt: 1000 }];
    const cloudFolio = { ...SAMPLE_FOLIOS[0], id: "cloud-folio", updatedAt: 3 };
    const client = makeClient({
      queryResult: {
        ...emptyRemoteSnapshot(),
        syncRevision: 1,
        folios: [cloudFolio],
        foliosUpdatedAt: 3,
      },
    });
    setConvexSyncContext(client as never, "fresh-device");
    await tick();
    expect(foliosStore.map((folio) => folio.id)).toEqual(["cloud-folio", "f1"]);
  });
  test("initial cloud hydration refreshes the mounted workspace after storage is updated", async () => {
    const remoteHtml = "<p>draft from another device</p>";
    // This device last agreed with revision 1 and has not edited since.
    markClean("f1", 1);
    const client = makeClient({
      queryResult: {
        ...emptyRemoteSnapshot(),
        syncRevision: 7,
        folios: SAMPLE_FOLIOS,
        foliosUpdatedAt: 3,
        folioContent: [
          { folioId: "f1", html: remoteHtml, updatedAt: 3, revision: 2 },
        ],
      },
    });
    setConvexSyncContext(client as never, "returning-writer");
    await tick();
    await tick();
    expect(folioHtml).toBe(remoteHtml);
    expect(syncRefreshes.map((r) => r.html)).toEqual([remoteHtml]);
  });

  test("sends canonical native source alongside its HTML projection", async () => {
    folioTypstSource = "#let native = 42\nHello";
    const client = makeClient();
    setConvexSyncContext(client as never, "typst-writer");
    await tick();
    expect(manuscripts(client.mutationCalls[0].folioContent)).toEqual([
      {
        folioId: "f1",
        html: SAMPLE_HTML,
        format: "typst",
        typstSource: folioTypstSource,
      },
    ]);
  });

  test("sends folios and their content through to the backend", async () => {
    const client = makeClient();
    setConvexSyncContext(client as never, "user-1");
    await tick(); // the sign-in push is the one that carries everything

    expect(client.mutationCalls.length).toBe(1);
    const payload = client.mutationCalls[0];
    expect(payload.folios).toEqual(SAMPLE_FOLIOS);
    expect(manuscripts(payload.folioContent)).toEqual([
      { folioId: "f1", html: SAMPLE_HTML },
    ]);
  });

  test("a flush with nothing changed never reaches the server", async () => {
    const client = makeClient();
    setConvexSyncContext(client as never, "user-unchanged");
    await tick();
    expect(client.mutationCalls.length).toBe(1);

    // The old behaviour: every four seconds of typing rewrote every folio,
    // every note and every reply, whether or not any of them had moved.
    await flushNow();
    await flushNow();

    expect(client.mutationCalls.length).toBe(1);
  });

  test("a changed draft is sent without the folios that did not change", async () => {
    const client = makeClient();
    setConvexSyncContext(client as never, "user-typing");
    await tick();

    folioHtml = "<p>hello from the folio, revised</p>";
    await flushNow();

    expect(client.mutationCalls.length).toBe(2);
    const payload = client.mutationCalls[1];
    expect(manuscripts(payload.folioContent)).toEqual([
      { folioId: "f1", html: "<p>hello from the folio, revised</p>" },
    ]);
    // Untouched sections are absent rather than empty: `pushAll` leaves a
    // missing argument alone, and that is what makes a partial push safe.
    expect(payload.folios).toBeUndefined();
    expect(payload.bibliography).toBeUndefined();
    expect(payload.personaNotes).toBeUndefined();
  });

  test("a push that failed is carried by the next one, not forgotten", async () => {
    const calls: Array<Record<string, unknown>> = [];
    let failing = true;
    const client = {
      query: async () => null,
      mutation: async (_ref: unknown, args: Record<string, unknown>) => {
        calls.push(args);
        if (failing) throw new Error("network down");
        return null;
      },
    };

    setConvexSyncContext(client as never, "user-offline");
    await tick();
    expect(calls.length).toBe(1);

    // The server never acknowledged that payload, so the next push has to
    // assume it holds nothing — diffing against an unlanded push is how a
    // draft goes missing.
    failing = false;
    folioHtml = "<p>written while the network was down</p>";
    await flushNow();

    expect(calls.length).toBe(2);
    expect(calls[1].folios).toEqual(SAMPLE_FOLIOS);
    expect(manuscripts(calls[1].folioContent)).toEqual([
      { folioId: "f1", html: "<p>written while the network was down</p>" },
    ]);
  });

  test("a stale device pulls, merges, and retries against the latest revision", async () => {
    const mutationCalls: Array<Record<string, unknown>> = [];
    const queryResults = [
      {
        ...emptyRemoteSnapshot(),
        syncRevision: 1,
        folios: SAMPLE_FOLIOS,
        foliosUpdatedAt: 2,
        folioContent: [{ folioId: "f1", html: SAMPLE_HTML, updatedAt: 2 }],
      },
      {
        ...emptyRemoteSnapshot(),
        syncRevision: 3,
        folios: SAMPLE_FOLIOS,
        foliosUpdatedAt: 2,
        folioContent: [{ folioId: "f1", html: SAMPLE_HTML, updatedAt: 2 }],
      },
    ];
    let syncMutation = 0;
    const client = {
      query: async () => queryResults.shift() ?? emptyRemoteSnapshot(),
      mutation: async (
        ref: Parameters<typeof getFunctionName>[0],
        args: Record<string, unknown>,
      ) => {
        if (getFunctionName(ref) === WRITING_ACTIVITY_FN) return null;
        mutationCalls.push(args);
        syncMutation += 1;
        if (syncMutation === 1) return { revision: 2 };
        if (syncMutation === 2) {
          throw { data: { code: "SYNC_CONFLICT" } };
        }
        return { revision: 4 };
      },
    };

    setConvexSyncContext(client as never, "user-stale-device");
    await tick();
    await tick();
    expect(mutationCalls[0].expectedRevision).toBe(1);

    folioHtml = "<p>the local revision survives reconciliation</p>";
    markDirty(["folioContent"]);
    await flushNow();
    await tick();
    await tick();

    expect(mutationCalls[1].expectedRevision).toBe(2);
    expect(mutationCalls[2].expectedRevision).toBe(3);
    expect(manuscripts(mutationCalls[2].folioContent)).toEqual([
      {
        folioId: "f1",
        html: "<p>the local revision survives reconciliation</p>",
      },
    ]);
  });

  test("a clean device applies reactive remote edits without echoing them back", async () => {
    const subscription: {
      onRevision: ((revision: number) => void) | null;
    } = { onRevision: null };
    const mutationCalls: Array<Record<string, unknown>> = [];
    let remote: SyncedSnapshot = {
      ...emptyRemoteSnapshot(),
      syncRevision: 1,
      folios: SAMPLE_FOLIOS,
      foliosUpdatedAt: 2,
      folioContent: [{ folioId: "f1", html: SAMPLE_HTML, updatedAt: 2 }],
    };
    let pulls = 0;
    const client = {
      query: async () => {
        pulls++;
        return remote;
      },
      mutation: async (
        ref: Parameters<typeof getFunctionName>[0],
        args: Record<string, unknown>,
      ) => {
        if (getFunctionName(ref) === WRITING_ACTIVITY_FN) return null;
        mutationCalls.push(args);
        return { revision: 2 };
      },
      onUpdate: (
        ref: Parameters<typeof getFunctionName>[0],
        _args: unknown,
        callback: (revision: number) => void,
      ) => {
        // Only the revision is live; the snapshot is fetched on demand.
        expect(getFunctionName(ref)).toBe("sync:syncRevision");
        subscription.onRevision = callback;
        return () => {
          subscription.onRevision = null;
        };
      },
    };

    setConvexSyncContext(client as never, "user-reactive");
    await tick();
    await tick();
    expect(subscription.onRevision).not.toBeNull();
    const callsBeforeRemote = mutationCalls.length;

    // Our own push echoes back as a revision we already hold: no pull.
    const pullsBefore = pulls;
    subscription.onRevision?.(2);
    await tick();
    expect(pulls).toBe(pullsBefore);

    const remoteHtml = "<p>edited on the other device</p>";
    remote = {
      ...remote,
      syncRevision: 3,
      folioContent: [{ folioId: "f1", html: remoteHtml, updatedAt: 3 }],
    };
    subscription.onRevision?.(3);
    await tick();
    await tick();
    await tick();

    expect(folioHtml).toBe(remoteHtml);
    await flushNow();
    expect(mutationCalls).toHaveLength(callsBeforeRemote);

    // A change elsewhere in the account rewrites no manuscript and no Lix.
    const writesBefore = contentWrites;
    const persistsBefore = lixPersists;
    const refreshesBefore = syncRefreshes.length;
    remote = { ...remote, syncRevision: 4, customPersonas: [] };
    subscription.onRevision?.(4);
    await tick();
    await tick();
    await tick();
    expect(contentWrites).toBe(writesBefore);
    expect(lixPersists).toBe(persistsBefore);
    expect(syncRefreshes.length).toBe(refreshesBefore);

    remote = { ...emptyRemoteSnapshot(), syncRevision: 5 };
    subscription.onRevision?.(5);
    await tick();
    await tick();
    await tick();
    expect(foliosStore).toEqual([]);
    expect(activeFolioIdForTest).toBeNull();
    expect(folioHtml).toBe("");
    await flushNow();
    expect(mutationCalls).toHaveLength(callsBeforeRemote);
  });

  /**
   * A live sync subscription and a fetch counter, shared by the regression
   * tests below. `remote` is what the server would return from pullAll.
   */
  function liveClient(initial: SyncedSnapshot) {
    const live = {
      remote: initial,
      pulls: 0,
      revisionPushes: 0,
      subscribed: [] as string[],
      onRevision: null as ((revision: number) => void) | null,
      mutationCalls: [] as Array<Record<string, unknown>>,
    };
    const client = {
      query: async () => {
        live.pulls++;
        return live.remote;
      },
      mutation: async (
        ref: Parameters<typeof getFunctionName>[0],
        args: Record<string, unknown>,
      ) => {
        if (getFunctionName(ref) === WRITING_ACTIVITY_FN) return null;
        live.mutationCalls.push(args);
        live.remote = {
          ...live.remote,
          syncRevision: live.remote.syncRevision + 1,
        };
        return {
        revision: live.remote.syncRevision,
        folioRevisions: acknowledged(args),
      };
      },
      onUpdate: (
        ref: Parameters<typeof getFunctionName>[0],
        _args: unknown,
        callback: (revision: number) => void,
      ) => {
        live.subscribed.push(getFunctionName(ref));
        live.onRevision = (revision) => {
          live.revisionPushes++;
          callback(revision);
        };
        return () => {
          live.onRevision = null;
        };
      },
    };
    return { live, client };
  }
  const settle = async () => {
    for (let i = 0; i < 6; i++) await tick();
  };

  test("a tab never subscribes live to the whole account snapshot", async () => {
    // Regression: subscribing to pullAll re-sent every manuscript to every
    // open tab on each push, and each tab rewrote them all.
    const { live, client } = liveClient({
      ...emptyRemoteSnapshot(),
      syncRevision: 1,
      folios: SAMPLE_FOLIOS,
    });
    setConvexSyncContext(client as never, "user-live-shape");
    await settle();
    expect(live.subscribed).toEqual(["sync:syncRevision"]);
  });

  test("a remote revision waits for pending local edits without starving browser tasks", async () => {
    const { live, client } = liveClient({
      ...emptyRemoteSnapshot(),
      syncRevision: 1,
      folios: SAMPLE_FOLIOS,
    });
    setConvexSyncContext(client as never, "user-pending-catch-up");
    await settle();
    const pullsBefore = live.pulls;
    const query = client.query;
    // Bound the broken implementation so the regression fails instead of
    // hanging the test runner in the same microtask loop as the browser.
    client.query = async () => {
      const result = await query();
      if (live.pulls - pullsBefore >= 20) clearConvexSyncContext();
      return result;
    };

    folioHtml = "<p>my unsent edit</p>";
    markDirty(["folioContent"], "f1");
    live.remote = { ...live.remote, syncRevision: 3 };
    live.onRevision?.(3);
    await settle();

    expect(live.pulls).toBe(pullsBefore);
    expect(folioHtml).toBe("<p>my unsent edit</p>");
    await flushNow();
    expect(manuscripts(live.mutationCalls.at(-1)?.folioContent)).toEqual([
      { folioId: "f1", html: "<p>my unsent edit</p>" },
    ]);
  });

  test("a cached snapshot behind the announced revision does not spin", async () => {
    const { live, client } = liveClient({
      ...emptyRemoteSnapshot(),
      syncRevision: 1,
      folios: SAMPLE_FOLIOS,
    });
    setConvexSyncContext(client as never, "user-stale-catch-up");
    await settle();
    const pullsBefore = live.pulls;
    const query = client.query;
    client.query = async () => {
      const result = await query();
      if (live.pulls - pullsBefore >= 20) clearConvexSyncContext();
      return result;
    };

    live.onRevision?.(30);
    await settle();
    expect(live.pulls - pullsBefore).toBe(1);
  });

  test("catch-up resumes after an in-flight local push settles", async () => {
    const { live, client } = liveClient({
      ...emptyRemoteSnapshot(),
      syncRevision: 1,
      folios: SAMPLE_FOLIOS,
    });
    setConvexSyncContext(client as never, "user-pushing-catch-up");
    await settle();
    const pullsBefore = live.pulls;
    let finishPush!: (result: { revision: number }) => void;
    client.mutation = async () =>
      new Promise((resolve) => {
        finishPush = (result) => resolve({ folioRevisions: [], ...result });
      });
    folioHtml = "<p>my saved edit</p>";
    markDirty(["folioContent"], "f1");
    const push = flushNow();
    await settle();
    live.remote = {
      ...live.remote,
      syncRevision: 4,
      folioContent: [{ folioId: "f1", html: folioHtml, updatedAt: 4 }],
    };
    live.onRevision?.(4);
    await settle();
    expect(live.pulls).toBe(pullsBefore);

    finishPush({ revision: 3 });
    await push;
    await settle();
    expect(live.pulls).toBe(pullsBefore + 1);
    expect(folioHtml).toBe("<p>my saved edit</p>");
  });

  test("failed catch-up yields before retrying and recovers", async () => {
    const { live, client } = liveClient({
      ...emptyRemoteSnapshot(),
      syncRevision: 1,
      folios: SAMPLE_FOLIOS,
    });
    setConvexSyncContext(client as never, "user-retry-catch-up");
    await settle();
    const query = client.query;
    let attempts = 0;
    client.query = async () => {
      attempts++;
      if (attempts === 1) throw new Error("temporarily offline");
      // Stop a regression from hanging the test process indefinitely.
      if (attempts >= 20) clearConvexSyncContext();
      return query();
    };
    live.onRevision?.(30);
    await settle();
    expect(attempts).toBe(1);
    live.remote = {
      ...live.remote,
      syncRevision: 30,
      folioContent: [
        { folioId: "f1", html: "<p>caught up</p>", updatedAt: 30 },
      ],
    };
    await new Promise((resolve) => setTimeout(resolve, 1100));
    expect(attempts).toBe(2);
    expect(folioHtml).toBe("<p>caught up</p>");
  });

  test("sign-out cancels a pending catch-up retry", async () => {
    const { live, client } = liveClient({
      ...emptyRemoteSnapshot(),
      syncRevision: 1,
      folios: SAMPLE_FOLIOS,
    });
    setConvexSyncContext(client as never, "user-cancel-catch-up");
    await settle();
    const query = client.query;
    const pullsBefore = live.pulls;
    client.query = async () => {
      const result = await query();
      if (live.pulls - pullsBefore >= 20) clearConvexSyncContext();
      return result;
    };
    live.onRevision?.(30);
    await settle();
    expect(live.pulls - pullsBefore).toBe(1);
    clearConvexSyncContext();
    const pullsAtSignOut = live.pulls;
    await new Promise((resolve) => setTimeout(resolve, 1100));
    expect(live.pulls).toBe(pullsAtSignOut);
  });

  test("typing for a minute pulls nothing back and rewrites nothing locally", async () => {
    const { live, client } = liveClient({
      ...emptyRemoteSnapshot(),
      syncRevision: 1,
      folios: SAMPLE_FOLIOS,
      folioContent: [{ folioId: "f1", html: SAMPLE_HTML, updatedAt: 2 }],
    });
    setConvexSyncContext(client as never, "user-typing");
    await settle();
    const pullsBefore = live.pulls;
    const writesBefore = contentWrites;
    const persistsBefore = lixPersists;
    const refreshesBefore = syncRefreshes.length;

    // Fifteen pushes, as fifteen 4-second debounces of steady typing would
    // send, each echoed back by the live revision as Convex does.
    for (let i = 0; i < 15; i++) {
      folioHtml = `<p>draft revision ${i}</p>`;
      markDirty(["folioContent"], "f1");
      await flushNow();
      live.onRevision?.(live.remote.syncRevision);
      await settle();
    }

    expect(live.mutationCalls.length).toBeGreaterThanOrEqual(15);
    // Our own pushes come back as revisions we already hold.
    expect(live.pulls).toBe(pullsBefore);
    expect(contentWrites).toBe(writesBefore);
    expect(lixPersists).toBe(persistsBefore);
    expect(syncRefreshes.length).toBe(refreshesBefore);
  });

  test("another device's edit to one piece rewrites only that piece", async () => {
    const pieces = Array.from({ length: 20 }, (_, i) => ({
      ...SAMPLE_FOLIOS[0],
      id: i === 0 ? "f1" : `f${i + 1}`,
      name: `Piece ${i + 1}`,
    }));
    foliosStore = pieces;
    for (const piece of pieces.slice(1))
      otherContent.set(piece.id, `<p>${piece.name}</p>`);
    const content = pieces.map((piece) => ({
      folioId: piece.id,
      html: piece.id === "f1" ? SAMPLE_HTML : `<p>${piece.name}</p>`,
      updatedAt: 2,
    }));
    const { live, client } = liveClient({
      ...emptyRemoteSnapshot(),
      syncRevision: 1,
      folios: pieces,
      foliosUpdatedAt: 2,
      folioContent: content,
    });
    setConvexSyncContext(client as never, "user-many-pieces");
    await settle();
    contentWrittenIds.length = 0;
    const persistsBefore = lixPersists;
    const refreshesBefore = syncRefreshes.length;

    live.remote = {
      ...live.remote,
      syncRevision: live.remote.syncRevision + 1,
      folioContent: content.map((row) =>
        row.folioId === "f7"
          ? { ...row, html: "<p>edited elsewhere</p>", updatedAt: 9 }
          : row,
      ),
    };
    live.onRevision?.(live.remote.syncRevision);
    await settle();

    expect(contentWrittenIds).toEqual(["f7"]);
    expect(otherContent.get("f7")).toBe("<p>edited elsewhere</p>");
    // A manuscript is not a Lix file; the Lix workspace is left alone.
    expect(lixPersists).toBe(persistsBefore);
    // The open editor is told which piece moved, so it can stay mounted.
    expect(syncRefreshes.slice(refreshesBefore).map((r) => r.detail)).toEqual([
      expect.objectContaining({ folioContent: ["f7"] }),
    ]);
  });

  test("a hidden tab waits, then catches up once when it is looked at", async () => {
    const listeners = new Map<string, () => void>();
    let hidden = true;
    const originalDocument = globalThis.document;
    Object.defineProperty(globalThis, "document", {
      configurable: true,
      value: {
        get hidden() {
          return hidden;
        },
        addEventListener: (type: string, fn: () => void) =>
          listeners.set(type, fn),
        removeEventListener: (type: string) => listeners.delete(type),
      },
    });
    try {
      const { live, client } = liveClient({
        ...emptyRemoteSnapshot(),
        syncRevision: 1,
        folios: SAMPLE_FOLIOS,
        folioContent: [{ folioId: "f1", html: SAMPLE_HTML, updatedAt: 2 }],
      });
      setConvexSyncContext(client as never, "user-hidden");
      await settle();
      const pullsBefore = live.pulls;
      for (let revision = 2; revision <= 11; revision++) {
        live.remote = {
          ...live.remote,
          syncRevision: revision,
          folioContent: [
            {
              folioId: "f1",
              html: `<p>remote ${revision}</p>`,
              updatedAt: revision,
            },
          ],
        };
        live.onRevision?.(revision);
        await settle();
      }
      expect(live.pulls).toBe(pullsBefore);

      hidden = false;
      listeners.get("visibilitychange")?.();
      await settle();
      expect(live.pulls).toBe(pullsBefore + 1);
      expect(folioHtml).toBe("<p>remote 11</p>");
    } finally {
      Object.defineProperty(globalThis, "document", {
        configurable: true,
        value: originalDocument,
      });
    }
  });

  test("revisions that arrive mid-fetch collapse into one more catch-up", async () => {
    const { live, client } = liveClient({
      ...emptyRemoteSnapshot(),
      syncRevision: 1,
      folios: SAMPLE_FOLIOS,
      folioContent: [{ folioId: "f1", html: SAMPLE_HTML, updatedAt: 2 }],
    });
    setConvexSyncContext(client as never, "user-burst");
    await settle();
    const pullsBefore = live.pulls;
    live.remote = {
      ...live.remote,
      syncRevision: 30,
      folioContent: [{ folioId: "f1", html: "<p>latest</p>", updatedAt: 30 }],
    };
    // Twenty revisions land back to back, faster than one fetch completes.
    for (let revision = 11; revision <= 30; revision++)
      live.onRevision?.(revision);
    await settle();
    expect(live.pulls - pullsBefore).toBeLessThanOrEqual(2);
    expect(folioHtml).toBe("<p>latest</p>");
  });

  test("swallows a failing backend without throwing", async () => {
    const client = makeClient({ fail: true });
    setConvexSyncContext(client as never, "user-2");
    await tick();

    // The mutation throws, but the folio send must degrade gracefully.
    await expect(flushNow()).resolves.toBeUndefined();
  });

  test("is a safe no-op when signed out", async () => {
    clearConvexSyncContext();
    const client = makeClient();

    await flushNow();

    expect(client.mutationCalls.length).toBe(0);
  });

  test("sends bibliography entries in the normal pushAll payload", async () => {
    lixFiles.set(BIBLIOGRAPHY_PATH, SAMPLE_BIBLIOGRAPHY);
    const client = makeClient();
    setConvexSyncContext(client as never, "user-3");
    await tick();

    expect(client.mutationCalls[0].bibliography).toEqual(SAMPLE_BIBLIOGRAPHY);
  });

  test("merges pulled bibliography entries into local Lix state", async () => {
    const local: BibEntry = {
      ...SAMPLE_BIBLIOGRAPHY[0],
      id: "local-only",
      title: "Local source",
    };
    const remote: BibEntry = {
      ...SAMPLE_BIBLIOGRAPHY[0],
      id: "remote-only",
      title: "Remote source",
    };
    lixFiles.set(BIBLIOGRAPHY_PATH, [local]);
    const client = makeClient({
      queryResult: {
        ...emptyRemoteSnapshot(),
        bibliography: [remote],
        bibliographyUpdatedAt: 20,
      },
    });

    setConvexSyncContext(client as never, "user-4");
    await tick();

    expect(lixFiles.get(BIBLIOGRAPHY_PATH)).toEqual([local, remote]);
    expect(writtenLixFiles).toContainEqual({
      path: BIBLIOGRAPHY_PATH,
      value: [local, remote],
    });
  });

  test("uses remote bibliography entries when they are newer for the same id", () => {
    const older = { ...SAMPLE_BIBLIOGRAPHY[0], title: "Older", createdAt: 1 };
    const newer = { ...SAMPLE_BIBLIOGRAPHY[0], title: "Newer", createdAt: 2 };

    expect(mergeBibliographyEntries([older], [newer])).toEqual([newer]);
  });

  test("does not send caller-supplied user ids to lix blob functions", async () => {
    const blob = new Blob(["lix"]);
    lixBlobFromIdb = blob;
    const client = makeClient({
      queryResults: [emptyRemoteSnapshot(), { blob: await blob.arrayBuffer() }],
    });
    setConvexSyncContext(client as never, "user-5");
    await tick();
    client.mutationCalls.length = 0;
    client.queryCalls.length = 0;

    await syncToConvex();
    await loadFromConvex();

    expect(client.mutationCalls.at(-1)).toEqual({
      blob: expect.any(ArrayBuffer),
    });
    expect(client.queryCalls.at(-1)).toEqual({});
  });

  test("a locally deleted persona note is removed on the server, not re-sent", async () => {
    // Seed a persona note through the lix layer so the first push carries it.
    const note: PersonaFeedback = {
      folioId: "f1",
      noteId: "pn-f1",
      personaId: "p1",
      personaName: "Reader",
      personaColor: "blue",
      type: "critique",
      feedback: "This passage needs a source.",
      timestamp: 1,
    };
    lixFiles.set("/folios/f1/persona-notes.json", [note]);

    const client = makeClient();
    setConvexSyncContext(client as never, "user-delete");
    await tick();
    expect(client.mutationCalls.length).toBe(1);
    expect(client.mutationCalls[0].personaNotes).toContainEqual(
      expect.objectContaining({ noteId: "pn-f1" }),
    );
    expect(client.mutationCalls[0].removedPersonaNoteIds).toBeUndefined();

    // The writer clears the note. The next push must tell the server the note
    // is gone — otherwise pullAll would resurrect it as a ghost.
    lixFiles.set("/folios/f1/persona-notes.json", []);
    markDirty(["personaNotes"]);
    await flushNow();

    expect(client.mutationCalls.length).toBe(2);
    const payload = client.mutationCalls[1];
    expect(payload.personaNotes).toBeUndefined();
    expect(payload.removedPersonaNoteIds).toEqual(["pn-f1"]);
  });

  test("notes and replies filed by an old pull still go up with their draft", async () => {
    // Before July a pull filed rows exactly as the server returned them, so
    // a device that signed in then holds `createdAt` and `replyId` where the
    // app now keeps `timestamp` and `id`.
    lixFiles.set("/folios/f1/persona-notes.json", [
      {
        folioId: "f1",
        noteId: "pn-devil-1",
        personaId: "devil",
        personaName: "Devil's Advocate",
        personaColor: "red",
        type: "critique",
        feedback: "Who says the road forgot the sea?",
        briefTitle: "Salt Roads",
        createdAt: 1782789626697,
      },
    ]);
    lixFiles.set("/folios/f1/persona-replies.json", [
      {
        folioId: "f1",
        noteId: "pn-devil-1",
        replyId: "r-1",
        author: "You",
        authorKind: "user",
        text: "The narrator does.",
        createdAt: 1782789700000,
      },
    ]);

    const client = makeClient();
    setConvexSyncContext(client as never, "user-filed-early");
    await tick();

    const payload = client.mutationCalls[0];
    expect(manuscripts(payload.folioContent)).toEqual([
      { folioId: "f1", html: SAMPLE_HTML },
    ]);
    expect(payload.personaNotes).toEqual([
      expect.objectContaining({
        noteId: "pn-devil-1",
        createdAt: 1782789626697,
      }),
    ]);
    expect(payload.personaReplies).toEqual([
      expect.objectContaining({ replyId: "r-1", createdAt: 1782789700000 }),
    ]);
  });

  test("a folio removed from the archive drops its scoped rows, not the whole cache", async () => {
    const client = makeClient();
    setConvexSyncContext(client as never, "user-folio-delete");
    await tick();
    // First push establishes the acknowledged baseline: folio f1 with content.
    expect(client.mutationCalls[0].folios).toEqual(SAMPLE_FOLIOS);
    expect(manuscripts(client.mutationCalls[0].folioContent)).toEqual([
      { folioId: "f1", html: SAMPLE_HTML },
    ]);

    // The folio leaves the archive. Only folios is marked dirty — a ruthless
    // deletion UI wouldn't bother pointing at each folio-scoped section.
    foliosStore = [];
    activeFolioIdForTest = null;
    markDirty(["folios"]);
    await flushNow();

    // The folio's own row went up whole (the folios section is whole when it
    // is sent at all), and its scoped rows were dropped as removed. The f1
    // manuscript must not ride along as if it still belonged to a folio.
    expect(client.mutationCalls[1].folios).toEqual([]);
    expect(client.mutationCalls[1].folioContent).toBeUndefined();
    expect(client.mutationCalls[1].removedFolioContentIds).toEqual(["f1"]);
  });
});

describe("sync never silently overwrites newer local text", () => {
  // Another suite may load revision-history before this file's idb mock, so
  // point its storage at this file's meta store explicitly.
  beforeEach(async () => {
    const { __setRevisionStorageForTests } = await import("./revision-history");
    __setRevisionStorageForTests({
      load: async <T,>(key: string) =>
        (metaStore.get(key) as T | undefined) ?? null,
      save: async (key: string, value: unknown) => {
        metaStore.set(key, value);
      },
    } as never);
  });
  afterAll(async () => {
    (await import("./revision-history")).__setRevisionStorageForTests(null);
  });
  const REVISION_HISTORY = "revision-history:f1";
  const history = () =>
    ((metaStore.get(REVISION_HISTORY) as Array<{
      html: string;
      label: string;
    }>) ?? []);

  test("a device clock running behind cannot let an older server copy win", async () => {
    // This device edited revision 1. Its clock is decades slow, so its edit
    // time is tiny; the server's push time is huge. Newest-timestamp-wins used
    // to replace the edit with the server's older text.
    folioHtml = "<p>original</p>";
    markClean("f1", 1);
    folioHtml = "<p>original, then an hour of new writing</p>";
    folioUpdatedAt = 1;
    const client = makeClient({
      queryResult: {
        ...emptyRemoteSnapshot(),
        syncRevision: 5,
        folios: SAMPLE_FOLIOS,
        folioContent: [
          {
            folioId: "f1",
            html: "<p>original</p>",
            updatedAt: Date.UTC(2999, 0, 1),
            revision: 1,
          },
        ],
      },
    });
    setConvexSyncContext(client as never, "user-slow-clock");
    await tick();
    await tick();
    expect(folioHtml).toBe("<p>original, then an hour of new writing</p>");
    const pushed = client.mutationCalls.at(-1)?.folioContent as Array<{
      html: string;
      baseRevision: number | null;
    }>;
    expect(pushed).toEqual([
      expect.objectContaining({
        html: "<p>original, then an hour of new writing</p>",
        baseRevision: 1,
      }),
    ]);
  });

  test("a device clock running ahead cannot keep a stale copy over a newer server one", async () => {
    // Clean local copy of revision 1, stamped far in the future by a fast
    // clock. The server has revision 2. Revision order installs it.
    folioHtml = "<p>revision one</p>";
    markClean("f1", 1);
    folioUpdatedAt = Date.UTC(3000, 0, 1);
    const client = makeClient({
      queryResult: {
        ...emptyRemoteSnapshot(),
        syncRevision: 5,
        folios: SAMPLE_FOLIOS,
        folioContent: [
          {
            folioId: "f1",
            html: "<p>revision two, from the other device</p>",
            updatedAt: 1000,
            revision: 2,
          },
        ],
      },
    });
    setConvexSyncContext(client as never, "user-fast-clock");
    await tick();
    await tick();
    expect(folioHtml).toBe("<p>revision two, from the other device</p>");
    // The replaced copy was snapshotted first.
    expect(history().map((entry) => entry.html)).toContain(
      "<p>revision one</p>",
    );
  });

  test("both sides changed: both are snapshotted, the server copy is installed, and nothing is held or prompted", async () => {
    folioHtml = "<p>shared ancestor</p>";
    markClean("f1", 1);
    folioHtml = "<p>this device's newer manuscript</p>";
    const client = makeClient({
      queryResult: {
        ...emptyRemoteSnapshot(),
        syncRevision: 9,
        folios: SAMPLE_FOLIOS,
        folioContent: [
          {
            folioId: "f1",
            html: "<p>an older copy pushed by another device</p>",
            updatedAt: Date.now(),
            revision: 2,
          },
        ],
      },
    });
    setConvexSyncContext(client as never, "user-conflict");
    await tick();
    await tick();
    // No blocking review sheet: the server copy is installed and this
    // device's copy is restorable from Version History.
    expect(folioHtml).toBe("<p>an older copy pushed by another device</p>");
    const saved = history().map((entry) => entry.html);
    expect(saved).toContain("<p>this device's newer manuscript</p>");
    expect(saved).toContain("<p>an older copy pushed by another device</p>");
    expect(getPendingSyncConflicts()).toEqual([]);
    expect(
      typeof document === "undefined"
        ? null
        : document.querySelector("dialog[open]"),
    ).toBeNull();
    // Never pushes the conflicted local text over the server copy.
    for (const call of client.mutationCalls)
      for (const row of (call.folioContent ?? []) as { html?: string }[])
        expect(row.html).not.toBe("<p>this device's newer manuscript</p>");
  });

  test("a never-synced local draft is snapshotted before a differing cloud copy is installed", async () => {
    // No base at all: nothing proves the server has these words.
    folioHtml = "<p>written offline before ever signing in</p>";
    const client = makeClient({
      queryResult: {
        ...emptyRemoteSnapshot(),
        syncRevision: 3,
        folios: SAMPLE_FOLIOS,
        folioContent: [
          { folioId: "f1", html: "<p>cloud</p>", updatedAt: 9e12, revision: 4 },
        ],
      },
    });
    setConvexSyncContext(client as never, "user-offline-draft");
    await tick();
    await tick();
    expect(folioHtml).toBe("<p>cloud</p>");
    expect(history().map((entry) => entry.html)).toContain(
      "<p>written offline before ever signing in</p>",
    );
  });

  test("an auth blip for the same user does not re-hydrate or re-push", async () => {
    const remote = {
      ...emptyRemoteSnapshot(),
      syncRevision: 1,
      folios: SAMPLE_FOLIOS,
      folioContent: [{ folioId: "f1", html: SAMPLE_HTML, updatedAt: 2 }],
    };
    markClean("f1", 0);
    const first = makeClient({ queryResult: remote });
    setConvexSyncContext(first as never, "user-blip");
    await tick();
    await tick();
    const pullsBefore = first.queryCalls.length;
    const pushesBefore = first.mutationCalls.length;

    // Token fetch failed, then recovered: same account throughout.
    pauseConvexSyncContext();
    const second = makeClient({ queryResult: remote });
    setConvexSyncContext(second as never, "user-blip");
    await tick();
    await tick();

    expect(second.queryCalls.length).toBe(0); // no full pull
    expect(second.mutationCalls.length).toBe(0); // nothing changed, nothing sent
    expect(first.queryCalls.length).toBe(pullsBefore);
    expect(first.mutationCalls.length).toBe(pushesBefore);

    // A real edit after the blip goes up alone, against the kept revision.
    folioHtml = "<p>typed after the blip</p>";
    await flushNow();
    expect(second.mutationCalls).toHaveLength(1);
    expect(second.mutationCalls[0].folios).toBeUndefined();
    expect(manuscripts(second.mutationCalls[0].folioContent)).toEqual([
      { folioId: "f1", html: "<p>typed after the blip</p>" },
    ]);
  });

  test("a genuinely different user still triggers hydration", async () => {
    const first = makeClient();
    setConvexSyncContext(first as never, "user-a");
    await tick();
    pauseConvexSyncContext();
    const second = makeClient();
    setConvexSyncContext(second as never, "user-b");
    await tick();
    expect(second.queryCalls.length).toBe(1);
  });
});
