import type { ExportPayload } from "../exchange";
import { serializeTypst } from "./serialize";
import { compileRequest, loadAssets } from "./client";
import { drawTypstAtoms, linkImages } from "./render-assets";
import { stripTypstAnnotationMetadata } from "./document";
import { prefetchTypstPackages } from "./packages";
import { dressTypst, embedFiles } from "./program";
import { printDesign } from "../design/payload";

export interface TypstExportOptions {
  signal?: AbortSignal;
  onPageCount?: (pages: number) => void;
  onProgress?: (message: string) => void;
}

export async function exportTypst(
  payload: ExportPayload,
  format: "pdf" | "source",
  options: TypstExportOptions = {},
): Promise<Blob> {
  const controller = new AbortController();
  const abort = () => controller.abort(options.signal?.reason);
  options.signal?.addEventListener("abort", abort, { once: true });
  if (options.signal?.aborted) abort();
  const timeout = setTimeout(
    () =>
      controller.abort(
        new Error(
          "Typesetting took too long. Try a smaller folio or use PDF….",
        ),
      ),
    120_000,
  );
  try {
    controller.signal.throwIfAborted();
    options.onProgress?.("Preparing your manuscript…");
    const document =
      payload.typstSource !== undefined
        ? dressTypst(payload, stripTypstAnnotationMetadata(payload.typstSource))
        : serializeTypst(payload);
    const drawn = await drawTypstAtoms(
      document.source,
      document.design,
      controller.signal,
      printDesign(payload).own,
    );
    const linked = linkImages(drawn.source);
    const pictures = [...linked.assets, ...document.assets];
    if (pictures.length) options.onProgress?.("Preparing images…");
    const assets = [
      ...drawn.files,
      ...(await loadAssets({ assets: pictures }, controller.signal)),
    ];
    controller.signal.throwIfAborted();
    // A standalone .typ file: image bytes travel inside it, with no broken local paths.
    if (format === "source")
      return new Blob(
        [
          "// Exported from Twyne. Editing this file does not change your saved folio.\n",
          embedFiles(linked.source, assets),
        ],
        { type: "text/plain;charset=utf-8" },
      );
    const packages = await prefetchTypstPackages(
      linked.source,
      options.onProgress,
    );
    controller.signal.throwIfAborted();
    const compiled = await compileRequest(
      {
        source: linked.source,
        assets,
        fonts: document.fonts,
        ownFonts: document.ownFonts,
        packages: [...packages],
      },
      { ...options, signal: controller.signal },
    );
    const { page } = document.design;
    if (
      payload.paperback &&
      compiled.pageSizes?.some(
        (sheet) =>
          Math.abs(sheet.width - page.width) > 0.5 ||
          Math.abs(sheet.height - page.height) > 0.5,
      )
    ) {
      throw new Error(
        "The manuscript overrides the paperback trim size. Remove the custom page dimensions and export again.",
      );
    }
    options.onPageCount?.(compiled.pageCount);
    return compiled.pdf;
  } finally {
    clearTimeout(timeout);
    options.signal?.removeEventListener("abort", abort);
  }
}
