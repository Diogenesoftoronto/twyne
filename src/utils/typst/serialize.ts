import type { ExportPayload } from "../exchange";
import { htmlToTypst, stripTypstAnnotationMetadata } from "./document";
import { linkImages } from "./render-assets";
import { dressTypst, type DressedPiece } from "./program";

export { typstString } from "./string";

export interface TypstDocument {
  source: string;
  assets: { path: string; url: string }[];
}

const CONTAINERS =
  "body, ul, ol, li, table, thead, tbody, tfoot, tr, blockquote, figure, div, section, article";
const BLOCKS = new Set(
  "P H1 H2 H3 H4 H5 H6 PRE BLOCKQUOTE UL OL LI TABLE THEAD TBODY TFOOT TR TD TH CAPTION FIGURE FIGCAPTION DIV SECTION ARTICLE HR".split(
    " ",
  ),
);

/** HTML from outside the editor is indented; between blocks that is no text. */
function withoutIndentation(html: string): string {
  const { body } = new DOMParser().parseFromString(html, "text/html");
  const boxes = [body, ...Array.from(body.querySelectorAll(CONTAINERS))];
  for (const box of boxes) {
    const children = Array.from(box.childNodes);
    if (!children.some((child) => BLOCKS.has(child.nodeName))) continue;
    for (const child of children)
      if (child.nodeType === 3 && !(child.textContent ?? "").trim())
        child.remove();
  }
  return body.innerHTML;
}

/** The Typst a piece is printed from, made from its HTML if it has none. */
export const manuscriptSource = (payload: ExportPayload): string =>
  stripTypstAnnotationMetadata(
    payload.typstSource ?? htmlToTypst(withoutIndentation(payload.html)),
  );

/**
 * A folio that never had Typst source of its own, typeset from its HTML. It
 * goes through the same bridge and the same template as every other piece.
 */
export function serializeTypst(
  payload: ExportPayload,
): TypstDocument & DressedPiece {
  const source = manuscriptSource({ ...payload, typstSource: undefined });
  // Without a design these exports have always printed the folio's name.
  const dressed = dressTypst(payload, source, {
    named: !payload.layout?.design,
  });
  const linked = linkImages(dressed.source);
  return {
    ...dressed,
    source: linked.source,
    assets: [...linked.assets, ...dressed.assets],
  };
}
