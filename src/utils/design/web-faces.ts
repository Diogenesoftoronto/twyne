/**
 * The typefaces of a design in the browser, from the very files that set the
 * PDF, so the screen and the paper agree. The browser fetches a file when a
 * word on the page first needs it.
 */
import { SIGN_FAMILY } from "./css";
import { screenFamily, type Face, type OwnFace } from "./faces";
import { FONT_URLS } from "./font-files";

const added = new Map<string, FontFace[]>();

/** Files another page load can fetch again; a House's own live only in storage. */
export const sources = (face: Face) =>
  face.files.flatMap(({ file, weight, italic }) => {
    const url = FONT_URLS.get(file);
    return url
      ? [
          {
            family: screenFamily(face),
            source: `url("${url}")`,
            weight: String(weight),
            style: italic ? "italic" : "normal",
          },
        ]
      : [];
  });

/** Ornaments no reader's machine is sure to have, from the files that print them. */
export const SIGN_SOURCES = [
  ["DejaVuSansMono.ttf", "U+23, U+2A, U+B7, U+25A0, U+2726, U+2766"],
  ["LibertinusSerif-Regular.otf", "U+2042"],
].flatMap(([file, unicodeRange]) => {
  const url = FONT_URLS.get(file);
  return url
    ? [
        {
          family: SIGN_FAMILY,
          source: `url("${url}")`,
          weight: "400",
          style: "normal",
          unicodeRange,
        },
      ]
    : [];
});

let signed = false;
export function showSigns(): void {
  if (signed) return;
  signed = true;
  for (const { family, source, ...how } of SIGN_SOURCES)
    document.fonts.add(new FontFace(family, source, how));
}

export function showFace(face: Face): void {
  if (added.has(face.id)) return;
  const made = face.files.flatMap(({ file, weight, italic }) => {
    const bytes = face.own ? (face as OwnFace).data[file] : null;
    const url = FONT_URLS.get(file);
    if (!bytes && !url) return [];
    return [
      new FontFace(
        screenFamily(face),
        bytes ? (bytes.slice().buffer as ArrayBuffer) : `url("${url}")`,
        {
          weight: String(weight),
          style: italic ? "italic" : "normal",
          display: "swap",
        },
      ),
    ];
  });
  for (const font of made) document.fonts.add(font);
  added.set(face.id, made);
}

/** Take a face back out, so a changed file is read again. */
export function dropShown(id: string): void {
  for (const font of added.get(id) ?? []) document.fonts.delete(font);
  added.delete(id);
}
