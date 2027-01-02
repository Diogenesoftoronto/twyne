import { afterEach, beforeEach, describe, expect, test } from "bun:test";
// @ts-expect-error jsdom is intentionally untyped in this project's test harness.
import { JSDOM } from "jsdom";
import { exportTypst } from "./export";
import type { TypstCompileResponse } from "./protocol";
import { DEFAULT_LAYOUT } from "../../types";
import {
  htmlToTypst,
  TYPST_PARAGRAPH_PREFIX,
  prepareNativeParagraphs,
} from "./document";
import { sourceErrors, TYPST_SOURCE_MARKER } from "./client";

const payload = {
  title: "Draft",
  html: "<p>Current manuscript.</p>",
  layout: {
    ...DEFAULT_LAYOUT,
    openingInitial: {
      mode: "off" as const,
      collection: "botanical" as const,
      size: "medium" as const,
    },
  },
};
const dom = new JSDOM("", { url: "https://twyne.test/editor/" });
const originals = new Map<string, PropertyDescriptor | undefined>();

class FakeWorker {
  static instances: FakeWorker[] = [];
  static onPost: ((worker: FakeWorker) => void) | undefined;
  terminated = false;
  onmessage?: (event: { data: TypstCompileResponse }) => void;
  onerror?: () => void;
  onmessageerror?: () => void;
  constructor() {
    FakeWorker.instances.push(this);
  }
  postMessage() {
    FakeWorker.onPost?.(this);
  }
  terminate() {
    this.terminated = true;
  }
  reply(data: TypstCompileResponse) {
    this.onmessage?.({ data });
  }
}

function replaceGlobal(name: string, value: unknown) {
  if (!originals.has(name))
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  Object.defineProperty(globalThis, name, {
    configurable: true,
    writable: true,
    value,
  });
}

beforeEach(() => {
  replaceGlobal("DOMParser", dom.window.DOMParser);
  replaceGlobal("window", dom.window);
  replaceGlobal("Worker", FakeWorker);
  FakeWorker.instances = [];
  FakeWorker.onPost = undefined;
});

afterEach(() => {
  for (const [name, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
  originals.clear();
});

describe("Typst export lifecycle", () => {
  test("standalone source embeds only the selected initial and border", async () => {
    const requests: string[] = [];
    replaceGlobal("fetch", async (url: URL) => {
      requests.push(url.pathname);
      return new Response(new Uint8Array([1, 2, 3]));
    });
    const source = await (
      await exportTypst(
        { ...payload, layout: { ...DEFAULT_LAYOUT, pageBorder: "botanical" } },
        "source",
      )
    ).text();
    expect(requests).toEqual([
      "/assets/illuminated-initials/c.avif",
      ...["nw", "n", "ne", "w", "e", "sw", "s", "se"].map(
        (part) => `/assets/page-borders/slices/botanical-${part}.avif`,
      ),
    ]);
    // Each file is in the program under the path the design names.
    const files = source.split("\n").find((line) => line.includes("twyne-files ="))!;
    for (const name of ["initial-c", "frame-botanical-nw", "frame-botanical-se"])
      expect(files).toContain(`"/twyne-decoration/${name}.png": bytes((1,2,3,))`);
    expect(FakeWorker.instances).toHaveLength(0);
  });
  test("source export does not start a compiler and embeds a repeated image once", async () => {
    let requests = 0;
    replaceGlobal("fetch", async () => {
      requests++;
      return new Response(new Uint8Array([1, 2, 3]));
    });
    const blob = await exportTypst(
      {
        ...payload,
        html: '<p><img src="/photo.png"><img src="/photo.png"></p>',
      },
      "source",
    );
    const source = await blob.text();
    expect(requests).toBe(1);
    expect(FakeWorker.instances).toHaveLength(0);
    const [path] = /"\/twyne-asset\/\w+"(?=: bytes\(\(1,2,3,\)\))/.exec(source)!;
    // Once as a file, twice on the page.
    expect(source.split(path)).toHaveLength(4);
    expect(source).not.toContain('image("/photo.png"');
  });

  test("canonical Typst source remains authoritative over the HTML projection", async () => {
    const source = await (
      await exportTypst(
        {
          ...payload,
          html: "<p>STALE HTML</p>",
          typstSource: "= Authoritative\nNative source.",
        },
        "source",
      )
    ).text();
    expect(source).toContain("= Authoritative\nNative source.");
    expect(source).not.toContain("STALE HTML");
    expect(FakeWorker.instances).toHaveLength(0);
  });

  test("native source exports strip private annotations without changing saved source or authored code", async () => {
    const typstSource =
      htmlToTypst(
        '<p data-indent="2">A <span class="twyne-persona-note" data-persona-note-author="PRIVATE_AUTHOR" data-persona-note-note="PRIVATE_FEEDBACK" data-persona-note-brief="PRIVATE_BRIEF">public passage</span> and <span data-suggestion-versionId="PRIVATE_BRANCH" data-suggestion-replacement="PRIVATE_REWRITE" data-suggestion-rationale="PRIVATE_REASON">original prose</span><span data-comment-id="PRIVATE_ID" data-comment-author="PRIVATE_WRITER"> remain.</span></p>',
      ) +
      "\n// Authored code stays in place\n#let my-heading = [A heading]\n#my-heading";
    const nativePayload = {
      ...payload,
      typstSource,
      includePersonaComments: false,
    };
    const source = await (await exportTypst(nativePayload, "source")).text();
    expect(source).not.toContain("PRIVATE_");
    expect(source).not.toContain("data-persona-note-");
    expect(source).not.toContain("data-suggestion-");
    expect(source).not.toContain("data-comment-");
    expect(source).toContain("data-indent");
    expect(source).toContain("[public passage]");
    expect(source).toContain("[original prose]");
    expect(source).toContain(
      "// Authored code stays in place\n#let my-heading = [A heading]\n#my-heading",
    );
    expect(nativePayload.typstSource).toBe(typstSource);
    expect(nativePayload.typstSource).toContain("PRIVATE_FEEDBACK");
  });

  test("canonical image helpers embed fetched images into standalone source", async () => {
    replaceGlobal("fetch", async () => new Response(new Uint8Array([1, 2, 3])));
    const source = await (
      await exportTypst(
        {
          ...payload,
          typstSource:
            '#twyne-image("https://twyne.test/photo.png", width: 50%, alt: "Photo")',
        },
        "source",
      )
    ).text();
    expect(source).toMatch(
      /#twyne-image\("\/twyne-asset\/\w+", width: 50%, alt: "Photo"\)/,
    );
    expect(source).toMatch(/"\/twyne-asset\/\w+": bytes\(\(1,2,3,\)\)/);
    expect(source).not.toContain("https://twyne.test/photo.png");
  });

  test("returns a PDF and terminates the worker after completion", async () => {
    const progress: string[] = [];
    FakeWorker.onPost = (worker) => {
      worker.reply({ type: "progress", message: "Typesetting…" });
      worker.reply({
        type: "pdf",
        bytes: new TextEncoder().encode("%PDF-fixture"),
      });
    };
    const blob = await exportTypst(payload, "pdf", {
      onProgress: (message) => progress.push(message),
    });
    expect(blob.type).toBe("application/pdf");
    expect(await blob.text()).toBe("%PDF-fixture");
    expect(progress).toContain("Typesetting…");
    expect(FakeWorker.instances[0].terminated).toBe(true);
  });

  test("cancelling during compilation terminates the worker and rejects", async () => {
    const controller = new AbortController();
    FakeWorker.onPost = () => controller.abort();
    await expect(
      exportTypst(payload, "pdf", { signal: controller.signal }),
    ).rejects.toThrow();
    expect(FakeWorker.instances[0].terminated).toBe(true);
  });

  test("an already cancelled export starts neither fetch nor worker", async () => {
    let fetched = false;
    replaceGlobal("fetch", async () => {
      fetched = true;
      return new Response("image");
    });
    const controller = new AbortController();
    controller.abort();
    await expect(
      exportTypst({ ...payload, html: '<img src="/image.png">' }, "pdf", {
        signal: controller.signal,
      }),
    ).rejects.toThrow();
    expect(fetched).toBe(false);
    expect(FakeWorker.instances).toHaveLength(0);
  });

  test("compiler errors and worker crashes release the worker", async () => {
    FakeWorker.onPost = (worker) =>
      worker.reply({ type: "error", message: "Unsupported image" });
    await expect(exportTypst(payload, "pdf")).rejects.toThrow(
      "Unsupported image",
    );
    expect(FakeWorker.instances[0].terminated).toBe(true);
    FakeWorker.onPost = (worker) => worker.onerror?.();
    await expect(exportTypst(payload, "pdf")).rejects.toThrow("could not load");
    expect(FakeWorker.instances[1].terminated).toBe(true);
  });

  test("rejects oversized, empty, unavailable, and unsafe image sources", async () => {
    for (const response of [
      new Response("large", {
        headers: { "content-length": String(9 * 1024 * 1024) },
      }),
      new Response(new Uint8Array()),
      new Response("missing", { status: 404 }),
    ]) {
      replaceGlobal("fetch", async () => response);
      await expect(
        exportTypst({ ...payload, html: '<img src="/image.png">' }, "source"),
      ).rejects.toThrow();
    }
    await expect(
      exportTypst(
        { ...payload, html: '<img src="file:///private.png">' },
        "source",
      ),
    ).rejects.toThrow("cannot be exported");
    expect(FakeWorker.instances).toHaveLength(0);
  });

  test("streaming image limits apply even without a Content-Length header", async () => {
    let cancelled = false;
    replaceGlobal(
      "fetch",
      async () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(new Uint8Array(8 * 1024 * 1024 + 1));
            },
            cancel() {
              cancelled = true;
            },
          }),
        ),
    );
    await expect(
      exportTypst({ ...payload, html: '<img src="/large.png">' }, "source"),
    ).rejects.toThrow("too much image data");
    expect(cancelled).toBe(true);
  });
});

test("typesetting preserves source lines and maps paragraph diagnostics to authored columns", () => {
  const source =
    '= Heading\n\nA *bold* sentence.\nSecond line.\n\n#import "@preview/cetz:0.5.2": canvas';
  const prepared = prepareNativeParagraphs(source);
  expect(prepared.split("\n").length).toBe(source.split("\n").length);
  expect(prepared).toContain(TYPST_PARAGRAPH_PREFIX + "A *bold* sentence.");
  expect(prepared).toContain('#import "@preview/cetz:0.5.2": canvas');
  const compiled = "#let helper = 1\n" + TYPST_SOURCE_MARKER + "\n" + prepared;
  const column = TYPST_PARAGRAPH_PREFIX.length + 2;
  expect(
    sourceErrors(compiled, [
      {
        package: "",
        path: "/main.typ",
        range: `4:${column}-4:${column + 4}`,
        message: "Test diagnostic",
      },
    ]),
  ).toEqual([
    {
      message: "Test diagnostic",
      line: 3,
      column: 3,
      endLine: 3,
      endColumn: 7,
    },
  ]);
});
