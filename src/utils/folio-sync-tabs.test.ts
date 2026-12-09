import { afterAll, describe, expect, test } from "bun:test";
// @ts-expect-error — jsdom ships JS only; no @types/jsdom is installed.
import { JSDOM } from "jsdom";
import { lockBrowserGlobalsForTestFile } from "./test-browser-globals-lock";

/**
 * Two "tabs" share one IndexedDB but keep separate module state, exactly as
 * two browser tabs do. Each tab is a cache-busted import of the real `./idb`
 * (another suite mocks the module process-wide), wired to a small in-memory
 * IndexedDB and BroadcastChannel.
 */

const releaseBrowserGlobalsLock = await lockBrowserGlobalsForTestFile();
const saved = {
  window: globalThis.window,
  localStorage: globalThis.localStorage,
  indexedDB: (globalThis as { indexedDB?: unknown }).indexedDB,
  BroadcastChannel: (globalThis as { BroadcastChannel?: unknown })
    .BroadcastChannel,
  DOMParser: (globalThis as { DOMParser?: unknown }).DOMParser,
  Node: (globalThis as { Node?: unknown }).Node,
};
// Saving converts HTML to Typst, which parses HTML.
const dom = new JSDOM("");

/* ── In-memory IndexedDB: just what idb.ts uses ─────────────────── */

type Rec = Record<string, unknown>;
class FakeRequest<T = unknown> {
  result: T | undefined;
  error: unknown = null;
  onsuccess: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onupgradeneeded: (() => void) | null = null;
  onblocked: (() => void) | null = null;
}

class FakeTransaction {
  oncomplete: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;
  error: unknown = null;
  private pending = 0;
  private done = false;
  constructor(private readonly db: FakeDb) {
    this.settleSoon();
  }
  private settleSoon() {
    setTimeout(() => {
      if (this.done || this.pending > 0) return;
      this.done = true;
      this.oncomplete?.();
    }, 0);
  }
  request<T>(work: () => T): FakeRequest<T> {
    const req = new FakeRequest<T>();
    this.pending++;
    setTimeout(() => {
      req.result = work();
      this.pending--;
      req.onsuccess?.();
      this.settleSoon();
    }, 0);
    return req;
  }
  objectStore(name: string) {
    const store = this.db.stores.get(name)!;
    return {
      get: (key: string) =>
        this.request(() => structuredClone(store.rows.get(key))),
      getAll: () =>
        this.request(() => [...store.rows.values()].map((r) => structuredClone(r))),
      put: (value: Rec) =>
        this.request(() => {
          store.rows.set(String(value[store.keyPath]), structuredClone(value));
          return value[store.keyPath];
        }),
      delete: (key: string) => this.request(() => store.rows.delete(key)),
      createIndex: () => ({}),
    };
  }
}

class FakeDb {
  stores = new Map<string, { keyPath: string; rows: Map<string, Rec> }>();
  objectStoreNames = { contains: (name: string) => this.stores.has(name) };
  createObjectStore(name: string, options: { keyPath: string }) {
    this.stores.set(name, { keyPath: options.keyPath, rows: new Map() });
    return { createIndex: () => ({}) };
  }
  transaction() {
    return new FakeTransaction(this);
  }
}

const sharedDb = new FakeDb();
let upgraded = false;
const fakeIndexedDb = {
  open: () => {
    const req = new FakeRequest<FakeDb>();
    setTimeout(() => {
      req.result = sharedDb;
      if (!upgraded) {
        upgraded = true;
        req.onupgradeneeded?.();
      }
      req.onsuccess?.();
    }, 0);
    return req;
  },
};

/* ── BroadcastChannel between module instances ──────────────────── */

const channels = new Set<FakeChannel>();
class FakeChannel {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  constructor(readonly name: string) {
    channels.add(this);
  }
  postMessage(data: unknown) {
    for (const other of channels)
      if (other !== this && other.name === this.name)
        setTimeout(() => other.onmessage?.({ data: structuredClone(data) }), 0);
  }
  close() {
    channels.delete(this);
  }
}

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
const events = createEventBus();
const store: Record<string, string> = {};
const localStorageShim = {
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
for (const [key, value] of Object.entries({
  window: {
    localStorage: localStorageShim,
    addEventListener: events.addEventListener,
    removeEventListener: events.removeEventListener,
    dispatchEvent: events.dispatchEvent,
  },
  localStorage: localStorageShim,
  indexedDB: fakeIndexedDb,
  BroadcastChannel: FakeChannel,
  DOMParser: dom.window.DOMParser,
  Node: dom.window.Node,
}))
  Object.defineProperty(globalThis, key, {
    configurable: true,
    writable: true,
    value,
  });

const tabA = await import(`./idb?tab=a-${Date.now()}`);
const tabB = await import(`./idb?tab=b-${Date.now()}`);
const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

afterAll(() => {
  for (const [key, value] of Object.entries(saved))
    if (value === undefined) Reflect.deleteProperty(globalThis, key);
    else
      Object.defineProperty(globalThis, key, {
        configurable: true,
        writable: true,
        value,
      });
  releaseBrowserGlobalsLock();
});

describe("tabs sharing one manuscript store", () => {
  test("a stale tab cannot save its old copy over a newer one", async () => {
    tabA.startFolioContentChannel();
    tabB.startFolioContentChannel();
    const external: string[] = [];
    const onExternal = (event: Event) =>
      external.push((event as CustomEvent<{ folioId: string }>).detail.folioId);
    events.addEventListener(tabA.FOLIO_CONTENT_EXTERNAL, onExternal);

    await tabA.saveFolioContentToIdb("stale", "<p>Monday's draft</p>");
    // Tab B opens the piece and is then left in the background for days.
    expect(await tabB.readFolioContentForEditing("stale")).toBe(
      "<p>Monday's draft</p>",
    );
    await settle();
    external.length = 0;

    // Tab A keeps writing.
    await tabA.readFolioContentForEditing("stale");
    await tabA.saveFolioContentToIdb("stale", "<p>Thursday's draft</p>", {
      guard: true,
    });
    await settle();
    // Tab B was told, so its editor can reload or lock.
    expect(external).toEqual(["stale"]);

    // Tab B's first keystroke tries to save Monday's text plus one letter.
    let refused: unknown;
    try {
      await tabB.saveFolioContentToIdb("stale", "<p>Monday's draftx</p>", {
        guard: true,
      });
    } catch (error) {
      refused = error;
    }
    expect((refused as Error)?.name).toBe("StaleFolioWriteError");
    expect(await tabA.readFolioContentForEditing("stale")).toBe(
      "<p>Thursday's draft</p>",
    );

    // After reloading, tab B saves normally.
    expect(await tabB.readFolioContentForEditing("stale")).toBe(
      "<p>Thursday's draft</p>",
    );
    await tabB.saveFolioContentToIdb("stale", "<p>Thursday's draft, more</p>", {
      guard: true,
    });
    expect(await tabA.readFolioContentForEditing("stale")).toBe(
      "<p>Thursday's draft, more</p>",
    );
    events.removeEventListener(tabA.FOLIO_CONTENT_EXTERNAL, onExternal);
  });

  test("a boot-cache seed older than storage is refused on its first save", async () => {
    await tabA.saveFolioContentToIdb("boot", "<p>stored, newer</p>");
    await tabB.rememberEditorFolioRevision("boot", "<p>cached, older</p>");
    await expect(
      tabB.saveFolioContentToIdb("boot", "<p>cached, older!</p>", {
        guard: true,
      }),
    ).rejects.toThrow("changed in another tab");
  });

  test("local edits keep their server base; installs and acknowledgements move it", async () => {
    await tabA.saveFolioContentSnapshotToIdb({
      folioId: "based",
      html: "<p>server revision three</p>",
      updatedAt: 1,
      baseRevision: 3,
    });
    let record = await tabA.loadFolioContentSnapshotFromIdb("based");
    expect(record?.baseRevision).toBe(3);
    expect(tabA.hasUnacknowledgedEdits(record)).toBe(false);

    await tabA.readFolioContentForEditing("based");
    await tabA.saveFolioContentToIdb("based", "<p>edited locally</p>", {
      guard: true,
    });
    record = await tabA.loadFolioContentSnapshotFromIdb("based");
    expect(record?.baseRevision).toBe(3);
    expect(tabA.hasUnacknowledgedEdits(record)).toBe(true);

    await tabA.acknowledgeFolioContentInIdb(
      "based",
      4,
      tabA.folioContentHash(record!),
    );
    record = await tabA.loadFolioContentSnapshotFromIdb("based");
    expect(record?.baseRevision).toBe(4);
    expect(tabA.hasUnacknowledgedEdits(record)).toBe(false);
    // An older acknowledgement arriving late does not move it backwards.
    await tabA.acknowledgeFolioContentInIdb("based", 2, "stale-hash");
    record = await tabA.loadFolioContentSnapshotFromIdb("based");
    expect(record?.baseRevision).toBe(4);
  });
});
