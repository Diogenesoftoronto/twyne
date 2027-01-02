/** Which characters of a piece its typefaces can print. */
import { BASE_FILES, findFace, type Face, type OwnFace } from "./faces";
import { readCharacterMap } from "./font-file";
import type { Design } from "./model";

const CMAP = 0x636d6170;

/** Whether a font has a drawing for a character. */
export function covers(bytes: Uint8Array): (codePoint: number) => boolean {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = 12 + 16 * view.getUint16(4);
  for (let at = 12; at < end; at += 16)
    if (view.getUint32(at) === CMAP) {
      const glyph = readCharacterMap(view, view.getUint32(at + 8));
      return (codePoint) => glyph(codePoint) > 0;
    }
  return () => false;
}

export interface Strangers {
  /** No typeface at hand has them: they print as an empty box. */
  missing: string[];
  /** The text face lacks them, so another one lends them. */
  borrowed: string[];
}

const upright = (face: Face) =>
  face.files.find((file) => file.weight === 400 && !file.italic) ??
  face.files[0];

export async function strangersIn(
  words: string,
  design: Design,
  own: readonly OwnFace[],
  read: (file: string) => Promise<Uint8Array>,
): Promise<Strangers> {
  const signs = [
    ...new Set(
      [...words].filter((sign) => /[\p{L}\p{N}\p{P}\p{S}]/u.test(sign)),
    ),
  ].sort();
  const bytesOf = (face: Face) => {
    const { file } = upright(face);
    return face.own ? (face as OwnFace).data[file] : read(file);
  };
  const { text, display, label, mono, furniture } = design.type;
  const face = covers(await bytesOf(findFace(text, own)));
  const lacking = signs.filter((sign) => !face(sign.codePointAt(0)!));
  if (!lacking.length) return { missing: [], borrowed: [] };
  const others = await Promise.all(
    [
      ...[display, label, mono, furniture].map((id) =>
        bytesOf(findFace(id, own)),
      ),
      ...BASE_FILES.filter((file) => /Regular|Mono/.test(file)).map(read),
    ].map(async (bytes) => covers(await bytes)),
  );
  const missing = lacking.filter(
    (sign) => !others.some((has) => has(sign.codePointAt(0)!)),
  );
  return {
    missing,
    borrowed: lacking.filter((sign) => !missing.includes(sign)),
  };
}
