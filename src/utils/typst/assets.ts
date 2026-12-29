import type { TypstCompileRequest } from "./protocol";
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_TOTAL_IMAGE_BYTES = 24 * 1024 * 1024;

/** The picture drawn again as PNG, which the typesetter always reads. */
async function drawPng(
  picture: CanvasImageSource,
  { width, height }: { width: number; height: number },
): Promise<Uint8Array> {
  if (width * height > 16_777_216)
    throw new Error("An image is too large to decode for Typst export.");
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context)
    throw new Error("This browser cannot prepare images for PDF export.");
  context.drawImage(picture, 0, 0);
  const png = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (blob) =>
        blob
          ? resolve(blob)
          : reject(new Error("An image could not be prepared for PDF export.")),
      "image/png",
    ),
  );
  return new Uint8Array(await png.arrayBuffer());
}

/** AVIF stays compact on the network; Typst's decoder needs PNG bytes. */
async function decodeAvif(bytes: Uint8Array, signal: AbortSignal) {
  const header = new TextDecoder().decode(bytes.subarray(0, 64));
  if (!header.includes("ftyp") || !/avif|avis/.test(header)) return bytes;
  signal.throwIfAborted();
  const bitmap = await createImageBitmap(
    new Blob([bytes as BlobPart], { type: "image/avif" }),
  );
  try {
    signal.throwIfAborted();
    const png = await drawPng(bitmap, bitmap);
    signal.throwIfAborted();
    return png;
  } finally {
    bitmap.close();
  }
}

/**
 * A browser forgives more in a picture than the typesetter does. Null when it
 * cannot read this one either.
 */
export async function redrawPicture(
  bytes: Uint8Array,
): Promise<Uint8Array | null> {
  const svg = /^\s*<(?:\?xml|!--|!DOCTYPE|svg)/i.test(
    new TextDecoder().decode(bytes.subarray(0, 64)),
  );
  const url = URL.createObjectURL(
    new Blob([bytes as BlobPart], svg ? { type: "image/svg+xml" } : {}),
  );
  try {
    const picture = new Image();
    picture.src = url;
    await picture.decode();
    const { naturalWidth: width, naturalHeight: height } = picture;
    // A drawing has no pixels of its own; give it enough for a printed page.
    const by = svg ? 2000 / Math.max(width, height) : 1;
    return await drawPng(picture, {
      width: Math.round(width * by),
      height: Math.round(height * by),
    });
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

const NOT_LOADED =
  "An image could not be loaded. Check your connection and try again.";

async function loadBytes(
  url: URL,
  room: number,
  signal: AbortSignal,
): Promise<Uint8Array> {
  if (!["https:", "http:", "blob:", "data:"].includes(url.protocol)) {
    throw new Error(
      "An image uses a source that cannot be exported. Save it in the folio first.",
    );
  }
  const response = await fetch(url, {
    signal,
    credentials: "same-origin",
  }).catch((error) => {
    throw signal.aborted ? error : new Error(NOT_LOADED);
  });
  if (!response.ok || !response.body) throw new Error(NOT_LOADED);
  if (Number(response.headers.get("content-length")) > MAX_IMAGE_BYTES) {
    await response.body.cancel();
    throw new Error(
      "An image is larger than 8 MB. Use a smaller image for Typst export.",
    );
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > MAX_IMAGE_BYTES || length > room) {
        await reader.cancel();
        throw new Error(
          "This folio has too much image data for Typst export. Use PDF… or reduce the image sizes.",
        );
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  if (!length) throw new Error("An image is empty. Replace it before exporting.");
  const loaded = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    loaded.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const bytes = await decodeAvif(loaded, signal);
  if (bytes.byteLength > MAX_IMAGE_BYTES || bytes.byteLength > room)
    throw new Error(
      "Decoded images exceed the Typst export size limit. Use smaller images.",
    );
  return bytes;
}

export async function loadAssets(
  document: { assets: readonly { path: string; url: string }[] },
  signal: AbortSignal,
  /** Takes the reason a picture is not there. Without it, that is an error. */
  missing?: Map<string, string>,
): Promise<TypstCompileRequest["assets"]> {
  const assets: TypstCompileRequest["assets"] = [];
  const cache = new Map<string, Uint8Array>();
  let total = 0;
  for (const asset of document.assets) {
    signal.throwIfAborted();
    const url = new URL(asset.url, window.location.href);
    try {
      let bytes = cache.get(url.href);
      if (!bytes) {
        bytes = await loadBytes(url, MAX_TOTAL_IMAGE_BYTES - total, signal);
        cache.set(url.href, bytes);
        total += bytes.byteLength;
      }
      assets.push({ path: asset.path, bytes });
    } catch (error) {
      if (!missing || signal.aborted) throw error;
      missing.set(
        asset.path,
        error instanceof Error ? error.message : String(error),
      );
    }
  }
  return assets;
}
