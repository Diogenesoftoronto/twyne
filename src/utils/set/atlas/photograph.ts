/**
 * A photograph is made smaller on this device before anything else is done
 * with it. What the camera wrote into it, such as where it was, is left out.
 */
import { MOST_BYTES } from "./contract";

const LONGEST = 1920;

export interface Reduced {
  blob: Blob;
  width: number;
  height: number;
}

/** Null when the browser cannot read it as a picture. */
export async function reduced(file: Blob): Promise<Reduced | null> {
  let picture: ImageBitmap;
  try {
    picture = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    return null;
  }
  try {
    for (let longest = LONGEST; longest > 400; longest *= 0.7) {
      const by = Math.min(
        1,
        longest / Math.max(picture.width, picture.height, 1),
      );
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(picture.width * by));
      canvas.height = Math.max(1, Math.round(picture.height * by));
      canvas
        .getContext("2d")
        ?.drawImage(picture, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((done) =>
        canvas.toBlob(done, "image/jpeg", 0.9),
      );
      if (blob && blob.size <= MOST_BYTES)
        return { blob, width: canvas.width, height: canvas.height };
    }
    return null;
  } finally {
    picture.close();
  }
}
