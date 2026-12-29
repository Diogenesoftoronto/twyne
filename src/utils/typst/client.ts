import type { ExportPayload } from "../exchange";
import { loadAssets, redrawPicture } from "./assets";
import { sourceErrors, TypstCompileError } from "./errors";
import { drawTypstAtoms, linkImages, markMissing } from "./render-assets";
import type {
  PageSize,
  TypstCompileRequest,
  TypstCompileResponse,
} from "./protocol";
import { prefetchTypstPackages } from "./packages";
import { dressTypst, type DressOptions } from "./program";
import { printDesign } from "../design/payload";

export { loadAssets } from "./assets";
export { applyTypstPageSetup } from "./program";
export {
  sourceErrors,
  TYPST_SOURCE_MARKER,
  TypstCompileError,
  type TypstSourceError,
} from "./errors";

export interface TypstCompileOptions {
  payload?: ExportPayload;
  signal?: AbortSignal;
  onProgress?: (message: string) => void;
  assets?: { path: string; url: string }[];
  /** Pictures already fetched, by path. New ones are added to it. */
  files?: Map<string, Uint8Array>;
  /**
   * Why a picture in the text is not there, by path. When this is given, its
   * place is marked on the page. Otherwise a missing picture is an error.
   */
  missing?: Map<string, string>;
}
type TypstExportOptions = TypstCompileOptions;

export interface TypstCompilation {
  pdf: Blob;
  pages: string[];
  pageCount: number;
  pageSizes?: PageSize[];
}

/** The renderer returns one SVG with independent page groups and shared glyph definitions. */
export function splitProofPages(
  svg?: string,
  sizes?: PageSize[],
): string[] {
  if (!svg || !sizes?.length) return [];
  const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
  const root = doc.documentElement;
  const groups = Array.from(root.querySelectorAll(".typst-page"));
  // Serialize shared definitions once. Deep-cloning the complete document for
  // every page makes proof construction quadratic in manuscript length.
  const separate =
    groups.length === sizes.length &&
    groups.every((group) => group.parentElement === root);
  const shell = root.cloneNode(false) as Element;
  let shared = "";
  if (separate) {
    for (const child of Array.from(root.childNodes)) {
      if (
        child.nodeType === 1 &&
        (child as Element).classList.contains("typst-page")
      )
        continue;
      const holder = root.cloneNode(false) as Element;
      holder.appendChild(child.cloneNode(true));
      const markup = holder.outerHTML;
      shared += markup.slice(markup.indexOf(">") + 1, markup.lastIndexOf("</"));
    }
  }
  let top = 0;
  return sizes.map((size, index) => {
    const page = shell.cloneNode(false) as Element;
    page.setAttribute(
      "viewBox",
      separate
        ? `0 0 ${size.width} ${size.height}`
        : `0 ${top} ${size.width} ${size.height}`,
    );
    top += size.height;
    page.setAttribute("width", String(size.width));
    page.setAttribute("height", String(size.height));
    page.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    if (!separate) {
      // Preserve compatibility with renderer layouts that nest page groups.
      for (const child of Array.from(root.childNodes))
        page.appendChild(child.cloneNode(true));
      if (groups.length === sizes.length) {
        Array.from(page.querySelectorAll(".typst-page")).forEach((group, i) => {
          if (i !== index) group.remove();
          else group.removeAttribute("transform");
        });
        page.setAttribute("viewBox", `0 0 ${size.width} ${size.height}`);
      }
      return page.outerHTML;
    }
    const group = groups[index].cloneNode(true) as Element;
    group.removeAttribute("transform");
    page.appendChild(group);
    const markup = page.outerHTML;
    const boundary = markup.indexOf(">") + 1;
    return markup.slice(0, boundary) + shared + markup.slice(boundary);
  });
}
/** Exports are cancellable even while Rust is synchronously compiling in WASM. */
export async function compileRequest(
  request: TypstCompileRequest,
  options: TypstExportOptions,
): Promise<TypstCompilation> {
  try {
    return await compileOnce(request, options);
  } catch (error) {
    const damaged = error instanceof TypstCompileError ? error.damaged : [];
    if (!damaged.length) throw error;
    const assets = await Promise.all(
      request.assets.map(async (asset) => {
        if (!damaged.includes(asset.path)) return asset;
        const bytes = await redrawPicture(asset.bytes);
        if (!bytes)
          throw new Error(
            "A picture in this piece is damaged and cannot be printed. Replace it, then try again.",
          );
        return { ...asset, bytes };
      }),
    );
    return compileOnce({ ...request, assets }, options);
  }
}

function compileOnce(
  request: TypstCompileRequest,
  options: TypstExportOptions,
): Promise<TypstCompilation> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(
      new URL("./compiler.worker.ts", import.meta.url),
      { type: "module" },
    );
    let settled = false;
    const cleanup = () => {
      settled = true;
      worker.terminate();
      options.signal?.removeEventListener("abort", abort);
    };
    const abort = () => {
      cleanup();
      reject(
        options.signal?.reason ??
          new DOMException("Export cancelled", "AbortError"),
      );
    };
    options.signal?.addEventListener("abort", abort, { once: true });
    if (options.signal?.aborted) {
      abort();
      return;
    }
    worker.onerror = () => {
      cleanup();
      reject(
        new Error(
          "The typesetter could not load. Try again, or use PDF… to print this folio.",
        ),
      );
    };
    worker.onmessageerror = () => {
      cleanup();
      reject(
        new Error(
          "The typesetter returned an unreadable result. Please try again.",
        ),
      );
    };
    worker.onmessage = ({ data }: MessageEvent<TypstCompileResponse>) => {
      if (settled) return;
      if (data.type === "progress") {
        options.onProgress?.(data.message);
        return;
      }
      cleanup();
      if (data.type === "error")
        reject(
          new TypstCompileError(
            data.message,
            sourceErrors(request.source, data.diagnostics ?? []),
            data.damaged,
          ),
        );
      else
        resolve({
          pdf: new Blob([data.bytes], { type: "application/pdf" }),
          pages: splitProofPages(data.svg, data.pageSizes),
          pageCount: data.pageSizes?.length ?? 0,
          pageSizes: data.pageSizes,
        });
    };
    // Repeated images share buffers; clone instead of transferring a buffer twice.
    try {
      worker.postMessage(request);
    } catch (error) {
      cleanup();
      reject(error);
    }
  });
}

/** Everything the compiler needs for one piece, or one specimen of it. */
export async function gatherTypst(
  text: string,
  {
    payload,
    signal = new AbortController().signal,
    onProgress,
    assets = [],
    files = new Map(),
    missing,
    window = null,
    marks = false,
    facts,
  }: TypstCompileOptions & DressOptions,
): Promise<TypstCompileRequest> {
  const dressed = payload
    ? dressTypst(payload, text, { window, marks, facts })
    : null;
  const drawn = await drawTypstAtoms(
    dressed?.source ?? text,
    dressed?.design,
    signal,
    payload && printDesign(payload).own,
  );
  const linked = linkImages(drawn.source);
  const load = async (
    wanted: readonly { path: string; url: string }[],
    gone?: Map<string, string>,
  ) => {
    const fresh = wanted.filter(
      ({ path }) => !files.has(path) && !gone?.has(path),
    );
    for (const file of await loadAssets({ assets: fresh }, signal, gone))
      files.set(file.path, file.bytes);
    return wanted.filter(({ path }) => files.has(path));
  };
  const pictures = [
    ...(await load(linked.assets, missing)),
    ...(await load([...assets, ...(dressed?.assets ?? [])])),
  ];
  const source = missing ? markMissing(linked.source, missing) : linked.source;
  const packages = await prefetchTypstPackages(source, onProgress);
  signal.throwIfAborted();
  return {
    source,
    assets: [
      ...drawn.files,
      ...pictures.map(({ path }) => ({ path, bytes: files.get(path)! })),
    ],
    fonts: dressed?.fonts,
    ownFonts: dressed?.ownFonts,
    packages: [...packages],
  };
}

/** A worker owns each snapshot: aborting it also stops synchronous WASM compilation. */
export async function compileTypstSource(
  source: string,
  options: TypstCompileOptions = {},
): Promise<TypstCompilation> {
  const controller = new AbortController();
  const abort = () => controller.abort(options.signal?.reason);
  options.signal?.addEventListener("abort", abort, { once: true });
  if (options.signal?.aborted) abort();
  const timeout = setTimeout(
    () =>
      controller.abort(
        new Error("Typesetting took too long. Try a smaller folio."),
      ),
    120_000,
  );
  try {
    controller.signal.throwIfAborted();
    const request = await gatherTypst(source, {
      ...options,
      signal: controller.signal,
    });
    return await compileRequest(request, {
      ...options,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeout);
    options.signal?.removeEventListener("abort", abort);
  }
}
