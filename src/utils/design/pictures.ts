/**
 * The writer's own picture for a cover. It is read once, made fit for print
 * and kept on this device under the name of its content.
 */
import {
  listMetaFromIdb,
  loadFoliosFromIdb,
  loadMetaFromIdb,
  updateMetaInIdb,
} from "../idb";
import { pieceDesign } from "./livery";

export interface KeptPicture {
  file: Blob;
  /** What the writer's file was called. */
  name: string;
  /** Pixels. */
  width: number;
  height: number;
  savedAt: number;
}

const PICTURE = "cover-picture:";
/** Enough for a large cover at 300 to the inch, and what a browser can hold. */
const MOST_PIXELS = 16_000_000;
/** A lossless file larger than this is a photograph after all. */
const MOST_LOSSLESS = 8 * 1024 * 1024;
/** A picture no piece names any more is kept this long. */
const GRACE = 30 * 24 * 60 * 60 * 1000;

const encode = (canvas: HTMLCanvasElement, type: string) =>
  new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (file) =>
        file ? resolve(file) : reject(new Error("This picture is too large.")),
      type,
      0.94,
    ),
  );

/**
 * Drawing it again turns it the right way up, brings its colours into the
 * space the PDF is in, and leaves out what a camera notes about the place.
 */
async function printable(file: File): Promise<Omit<KeptPicture, "savedAt">> {
  const picture = await createImageBitmap(file).catch(() => {
    throw new Error(
      `${file.name} is not a picture this browser can read. Use JPEG or PNG.`,
    );
  });
  const by = Math.min(
    1,
    Math.sqrt(MOST_PIXELS / (picture.width * picture.height)),
  );
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(picture.width * by);
  canvas.height = Math.round(picture.height * by);
  const pen = canvas.getContext("2d")!;
  pen.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();
  const lossless =
    file.type === "image/png" ? await encode(canvas, "image/png") : null;
  if (!lossless || lossless.size > MOST_LOSSLESS) {
    pen.globalCompositeOperation = "destination-over";
    pen.fillStyle = "#ffffff";
    pen.fillRect(0, 0, canvas.width, canvas.height);
  }
  return {
    file:
      lossless && lossless.size <= MOST_LOSSLESS
        ? lossless
        : await encode(canvas, "image/jpeg"),
    name: file.name,
    width: canvas.width,
    height: canvas.height,
  };
}

const loadPicture = (id: string) => loadMetaFromIdb<KeptPicture>(PICTURE + id);

/** A kept picture as the typesetter takes it; null when it is not here. */
export async function readyPicture(id: string | undefined) {
  const kept = id ? await loadPicture(id) : null;
  return (
    kept && {
      bytes: new Uint8Array(await kept.file.arrayBuffer()),
      width: kept.width,
      height: kept.height,
      name: kept.name,
      id: `${id}.${kept.file.type === "image/png" ? "png" : "jpg"}`,
    }
  );
}

/** Keep a picture and answer with the name it is kept under. */
export async function keepPicture(file: File): Promise<string> {
  const picture = await printable(file);
  const digest = await crypto.subtle.digest(
    "SHA-256",
    await picture.file.arrayBuffer(),
  );
  const id = [...new Uint8Array(digest).slice(0, 12)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
  await updateMetaInIdb<KeptPicture>(PICTURE + id, () => ({
    ...picture,
    savedAt: Date.now(),
  }));
  void clearPictures(id).catch(() => {});
  return id;
}

/** Let go of old pictures that no piece on this device names. */
async function clearPictures(fresh: string): Promise<void> {
  const named = new Set([
    fresh,
    ...(await loadFoliosFromIdb()).map(
      (folio) => pieceDesign(folio.layout?.design)?.cover?.picture,
    ),
  ]);
  for (const { key, value } of await listMetaFromIdb<KeptPicture>(PICTURE))
    if (
      !named.has(key.slice(PICTURE.length)) &&
      Date.now() - value.savedAt > GRACE
    )
      await updateMetaInIdb(key, () => null);
}

export interface PixelBox {
  width: number;
  height: number;
}

/** A picture no more than `side` pixels long, for a place that needs no more. */
export async function shrunk(file: Blob, side: number): Promise<Blob> {
  const picture = await createImageBitmap(file);
  const by = side / Math.max(picture.width, picture.height);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(picture.width * by);
  canvas.height = Math.round(picture.height * by);
  const pen = canvas.getContext("2d")!;
  pen.imageSmoothingQuality = "high";
  pen.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();
  const small = by < 1 ? await encode(canvas, "image/webp") : file;
  return small.size < file.size ? small : file;
}

/** Draw a page from the typesetter as a JPEG of exactly this many pixels. */
export const drawJpeg = (svg: string, size: PixelBox): Promise<Blob> =>
  drawAs("image/jpeg", svg, size);

/**
 * PNG and WebP keep the ground clear. A line drawing is half the size in WebP;
 * a browser that cannot write it answers with a PNG.
 */
export async function drawAs(
  type: "image/jpeg" | "image/png" | "image/webp",
  svg: string,
  { width, height }: PixelBox,
): Promise<Blob> {
  const address = URL.createObjectURL(
    new Blob([svg], { type: "image/svg+xml" }),
  );
  try {
    const image = new Image(width, height);
    image.src = address;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const pen = canvas.getContext("2d")!;
    if (type === "image/jpeg") {
      pen.fillStyle = "#ffffff";
      pen.fillRect(0, 0, width, height);
    }
    pen.drawImage(image, 0, 0, width, height);
    return await encode(canvas, type);
  } finally {
    URL.revokeObjectURL(address);
  }
}
