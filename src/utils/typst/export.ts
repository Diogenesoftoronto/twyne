import type { ExportPayload } from "../exchange";
import { serializeTypst, typstString } from "./serialize";
import { compileRequest, loadAssets, applyTypstPageSetup } from "./client";
import { prepareTypstAssets } from "./render-assets";
import { typstDecorations } from "./decorative-assets";
import { stripTypstAnnotationMetadata } from "./document";
import { prefetchTypstPackages } from "./packages";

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
        ? {
            source: applyTypstPageSetup(
              stripTypstAnnotationMetadata(payload.typstSource),
              payload,
            ),
            assets: typstDecorations(payload, payload.typstSource).assets,
          }
        : serializeTypst(payload);
    document.source = await prepareTypstAssets(
      document.source,
      controller.signal,
    );
    if (document.assets.length) options.onProgress?.("Preparing images…");
    const assets = await loadAssets(document, controller.signal);
    controller.signal.throwIfAborted();
    if (format === "source") {
      // A standalone .typ file: image bytes travel inside it, with no broken local paths.
      let source = document.source;
      const definitions = assets.map((asset, index) => {
        const name = `twyne-image-${index + 1}`;
        source = source.replaceAll(
          `image(${typstString(asset.path)},`,
          `image(${name},`,
        );
        return `#let ${name} = bytes((${asset.bytes.join(",")},))\n`;
      });
      return new Blob([...definitions, source], {
        type: "text/plain;charset=utf-8",
      });
    }
    const packages = await prefetchTypstPackages(
      document.source,
      options.onProgress,
    );
    controller.signal.throwIfAborted();
    const compiled = await compileRequest(
      { source: document.source, assets, packages: [...packages] },
      { ...options, signal: controller.signal },
    );
    if (
      payload.paperback &&
      compiled.pageSizes?.some(
        (page) =>
          Math.abs(page.width - 396) > 0.5 || Math.abs(page.height - 612) > 0.5,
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
