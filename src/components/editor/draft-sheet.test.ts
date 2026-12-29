import { afterEach, describe, expect, test } from "bun:test";
// @ts-expect-error — jsdom ships JS only; no @types/jsdom is installed.
import { JSDOM } from "jsdom";
import {
  discardDraftSheet,
  draftSheetScript,
  positionAtTextOffset,
  takeDraftSheet,
  takeEarlyEditor,
} from "./draft-sheet";
import { withEditor } from "./test-harness";

type Stores = Record<string, Record<string, unknown>>;

/** Just enough IndexedDB for the inline script: open, get and getAll. */
function fakeIndexedDb(stores: Stores | null) {
  const request = <T>(result: () => T) => {
    const req: { result?: T; onsuccess?: () => void } = {};
    setTimeout(() => {
      req.result = result();
      req.onsuccess?.();
    });
    return req;
  };
  return {
    open() {
      const req: Record<string, unknown> = {};
      setTimeout(() => {
        if (!stores) {
          (req.onupgradeneeded as () => void)?.();
          (req.onerror as () => void)?.();
          return;
        }
        req.result = {
          objectStoreNames: { contains: (name: string) => name in stores },
          close() {},
          transaction: () => ({
            objectStore: (name: string) => ({
              get: (key: string) => request(() => stores[name][key]),
              getAll: () => request(() => Object.values(stores[name])),
            }),
          }),
        };
        (req.onsuccess as () => void)?.();
      });
      req.transaction = { abort() {} };
      return req;
    },
  };
}

let dom: JSDOM | null = null;
const previous: Record<string, PropertyDescriptor | undefined> = {};
function createDom(url = "https://twyne.test/editor/") {
  dom = new JSDOM("<!doctype html><html><body><main></main></body></html>", {
    url,
    runScripts: "outside-only",
  });
  for (const key of ["window", "document", "localStorage"] as const) {
    // One test may put up several; only the first replaces the real thing.
    if (!(key in previous))
      previous[key] = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value: key === "window" ? dom.window : dom.window[key],
    });
  }
  return dom.window;
}
afterEach(() => {
  for (const [key, descriptor] of Object.entries(previous)) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else delete (globalThis as Record<string, unknown>)[key];
    delete previous[key];
  }
  dom?.window.close();
  dom = null;
});

async function runScript(win: any, stores: Stores | null) {
  win.indexedDB = fakeIndexedDb(stores);
  win.eval(draftSheetScript({ "--doc-width": "40rem" }));
  await new Promise((resolve) => setTimeout(resolve, 20));
  return win.document.getElementById("twyne-draft-sheet") as HTMLElement | null;
}

const library = (overrides: Partial<Stores> = {}): Stores => ({
  meta: { "active-folio-id": { key: "active-folio-id", value: "b" } },
  folios: { a: { id: "a" }, b: { id: "b" } },
  "folio-content": {
    a: { folioId: "a", html: "<p>Folio A</p>", updatedAt: 10 },
    b: {
      folioId: "b",
      html: '<p>Folio B<img src="x" onerror="alert(1)"></p><script>bad()</script>',
      updatedAt: 10,
    },
  },
  ...overrides,
});

describe("draft sheet script", () => {
  test("lays out the active folio as an editable, sanitised sheet", async () => {
    const win = createDom();
    const sheet = await runScript(win, library());
    expect(sheet?.getAttribute("contenteditable")).toBe("true");
    expect(sheet?.textContent).toBe("Folio B");
    expect(sheet?.innerHTML).not.toContain("onerror");
    expect(sheet?.innerHTML).not.toContain("script");
    expect(win.__twyneDraftSheet.folioId).toBe("b");
    expect(win.__twyneDraftSheet.dirty).toBe(false);
    // Outside Qwik's tree, sized like the manuscript canvas.
    expect(sheet?.closest("main")).toBeNull();
    expect(sheet?.parentElement?.style.getPropertyValue("--doc-width")).toBe(
      "40rem",
    );
  });

  test("a newer crash-mirror copy wins, as when the editor opens", async () => {
    const win = createDom();
    win.localStorage.setItem(
      "twyne:draft-crash-mirror",
      JSON.stringify({ folioId: "b", html: "<p>Rescued</p>", savedAt: 20 }),
    );
    const sheet = await runScript(win, library());
    expect(sheet?.textContent).toBe("Rescued");
  });

  test("falls back to the first folio when the active one is gone", async () => {
    const win = createDom();
    const sheet = await runScript(
      win,
      library({ meta: { "active-folio-id": { value: "missing" } } }),
    );
    expect(sheet?.textContent).toBe("Folio A");
  });

  test("stays out of the way for shared links, empty drawers and new devices", async () => {
    expect(
      await runScript(
        createDom("https://twyne.test/editor/?shared=x"),
        library(),
      ),
    ).toBeNull();
    afterEachReset();
    expect(await runScript(createDom(), library({ folios: {} }))).toBeNull();
    afterEachReset();
    expect(await runScript(createDom(), null)).toBeNull();
  });

  test("typing marks the sheet dirty and leaves a crash-mirror copy on the way out", async () => {
    const win = createDom();
    const sheet = (await runScript(win, library()))!;
    sheet.innerHTML = "<p>Folio B, revised</p>";
    sheet.dispatchEvent(new win.Event("input"));
    win.dispatchEvent(new win.Event("pagehide"));
    expect(win.__twyneDraftSheet.dirty).toBe(true);
    expect(
      JSON.parse(win.localStorage.getItem("twyne:draft-crash-mirror")),
    ).toMatchObject({ folioId: "b", html: "<p>Folio B, revised</p>" });
  });
});

function afterEachReset() {
  dom?.window.close();
  dom = null;
}

describe("handing the sheet to the editor", () => {
  test("a sheet whose read finishes after the editor mounted never appears", async () => {
    const win = createDom();
    win.indexedDB = fakeIndexedDb(library());
    win.eval(draftSheetScript({}));
    expect(takeDraftSheet("b")).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(win.document.getElementById("twyne-draft-sheet")).toBeNull();
  });

  test("an untouched sheet hands over no content, only its removal", async () => {
    const win = createDom();
    await runScript(win, library());
    const adopted = takeDraftSheet("b")!;
    expect(adopted.html).toBeNull();
    expect(adopted.caret).toBeNull();
    adopted.remove();
    expect(win.document.getElementById("twyne-draft-sheet")).toBeNull();
    expect(win.__twyneDraftSheet).toBeUndefined();
  });

  test("edits and the caret's text offset carry over", async () => {
    const win = createDom();
    const sheet = (await runScript(win, library()))!;
    sheet.innerHTML = "<p>Folio B and more</p>";
    sheet.dispatchEvent(new win.Event("input"));
    sheet.focus();
    const text = sheet.querySelector("p")!.firstChild!;
    win.getSelection()!.collapse(text, 9);
    const adopted = takeDraftSheet("b")!;
    expect(adopted.html).toBe("<p>Folio B and more</p>");
    expect(adopted.caret).toBe(9);
  });

  test("a sheet for another folio is discarded, its edits kept for recovery", async () => {
    const win = createDom();
    const sheet = (await runScript(win, library()))!;
    sheet.innerHTML = "<p>Typed into B</p>";
    sheet.dispatchEvent(new win.Event("input"));
    expect(takeDraftSheet("a")).toBeNull();
    expect(win.document.getElementById("twyne-draft-sheet")).toBeNull();
    expect(
      JSON.parse(win.localStorage.getItem("twyne:draft-crash-mirror")),
    ).toMatchObject({ folioId: "b", html: "<p>Typed into B</p>" });
  });

  test("discarding without an editor keeps edits recoverable", async () => {
    const win = createDom();
    const sheet = (await runScript(win, library()))!;
    sheet.dispatchEvent(new win.Event("input"));
    discardDraftSheet();
    expect(win.document.getElementById("twyne-draft-sheet")).toBeNull();
    expect(win.localStorage.getItem("twyne:draft-crash-mirror")).toContain(
      '"folioId":"b"',
    );
  });
});

describe("adopting the early editor", () => {
  const early = (win: any, folioId: string) => {
    const wrap = win.document.createElement("div");
    win.document.body.appendChild(wrap);
    const calls: string[] = [];
    win.__twyneEarlyEditor = {
      folioId,
      wrap,
      dirty: true,
      bind: () => calls.push("bind"),
      editor: {
        getHTML: () => "<p>Typed early</p>",
        destroy: () => calls.push("destroy"),
      },
    };
    return { wrap, calls };
  };

  test("hands the instance to the editor opening the same folio", () => {
    const win = createDom();
    const { wrap, calls } = early(win, "b");
    const adopted = takeEarlyEditor("b");
    expect(adopted?.folioId).toBe("b");
    expect(adopted?.wrap).toBe(wrap);
    expect(calls).toEqual([]);
    expect(win.__twyneEarlyEditor).toBeUndefined();
    expect(win.__twyneEditorMounted).toBe(true);
  });

  test("closes one for another folio and keeps its edits for recovery", () => {
    const win = createDom();
    const { wrap, calls } = early(win, "b");
    expect(takeEarlyEditor("a")).toBeNull();
    expect(calls).toEqual(["destroy"]);
    expect(wrap.isConnected).toBe(false);
    expect(
      JSON.parse(win.localStorage.getItem("twyne:draft-crash-mirror")),
    ).toMatchObject({ folioId: "b", html: "<p>Typed early</p>" });
  });
});

describe("positionAtTextOffset", () => {
  test("maps a text offset across blocks to the matching document position", async () => {
    await withEditor(
      { content: "<h1>Title</h1><p>One two</p><p>Three</p>" },
      ({ editor }) => {
        const doc = editor.state.doc;
        const at = (offset: number) => {
          const pos = positionAtTextOffset(doc, offset);
          return doc.textBetween(0, pos, "", "");
        };
        expect(at(0)).toBe("");
        expect(at(5)).toBe("Title");
        expect(at(8)).toBe("TitleOne");
        expect(at(12)).toBe("TitleOne two");
        expect(at(14)).toBe("TitleOne twoTh");
        // Past the end: the last position inside the document.
        expect(positionAtTextOffset(doc, 999)).toBe(doc.content.size - 1);
      },
    );
  });
});
