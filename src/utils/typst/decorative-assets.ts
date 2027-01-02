import type { ExportPayload } from "../exchange";
import { designArt, printDesign, type ArtAsset } from "../design/payload";
import { htmlToTypst } from "./document";
import { readManuscript } from "./program";

export type TypstDecorationAsset = ArtAsset;

/**
 * Painted letters, frames and marks for a piece, read from the authoritative
 * source and never from its possibly stale HTML.
 */
export function typstDecorations(
  payload: ExportPayload,
  source = payload.typstSource,
) {
  const print = printDesign(payload);
  const { text } = readManuscript(source ?? htmlToTypst(payload.html));
  return designArt(print.design, text, print.logo);
}
