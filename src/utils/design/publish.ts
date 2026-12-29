/**
 * A piece as it goes online, in its own design. A published text is cleaned of
 * stylesheets and drawings, so diagrams and equations go as pictures and the
 * design as data; `published.ts` turns that data back into a page.
 */
import { exportHtml, type ExportPayload } from "../exchange";
import { removePrintedOrnaments } from "../print-ornaments";
import { redrawPicture } from "../typst/assets";
import { drawingWords, findDrawings, pictureOf } from "./drawings";
import { findFace, shippedFace } from "./faces";
import { ROLES, settled, withChanges } from "./model";
import { linkNotes } from "./page";
import { dataAddress, drawFigures, embedPicture } from "./page-files";
import { printDesign } from "./payload";
import { carryDesign } from "./published";

/** Pixels for every em: sharp on a good screen, and still when drawn larger. */
const SHARP = 44;
/** The kinds of picture a published text may hold inside it. */
const WEB = /^data:image\/(?:png|jpeg|gif|webp);base64,/i;

export async function publishedBody(payload: ExportPayload): Promise<string> {
  const print = printDesign(payload);
  const { asked = false, own = [] } = print;
  const online = withChanges(print.design, {
    ...Object.fromEntries(
      ROLES.map((role) => [
        `type.${role}`,
        shippedFace(findFace(print.design.type[role], own)).id,
      ]),
    ),
    // An address belongs on a submission, not on a page anyone can open.
    "opening.contact": false,
    "opening.named": true,
    "page.border": "none",
  });
  const page = new DOMParser().parseFromString(
    exportHtml({
      ...payload,
      brief: null,
      header: "",
      footer: "",
      // What a writer read for a piece is their own business until they say so.
      bibliography: [],
      marginalia: [],
      marginaliaReplies: [],
      design: {
        ...print,
        design: online,
        words: { ...print.words, lines: [] },
      },
    }),
    "text/html",
  );
  const article = page.querySelector("article")!;
  article.querySelector(".twyne-title-page")?.remove();
  for (const told of article.querySelectorAll(".twyne-told"))
    told.classList.remove("twyne-told");
  linkNotes(article);

  const design = settled(asked ? print.design : online);
  await drawFigures(article, design, own);
  for (const drawing of findDrawings(article, design)) {
    const { holder, svg, width, height } = drawing;
    const file = await pictureOf(
      "image/webp",
      drawing,
      { width: Math.ceil(width * SHARP), height: Math.ceil(height * SHARP) },
      { design, own, ink: asked ? design.colour.ink : "#000000" },
    ).catch(() => null);
    if (!file) {
      // Its source is still something to read.
      holder.textContent =
        drawing.latex ?? holder.getAttribute("data-mermaid-source");
      continue;
    }
    const image = page.createElement("img");
    image.alt = drawingWords(drawing);
    image.src = dataAddress(
      file.type,
      new Uint8Array(await file.arrayBuffer()),
    );
    // An equation measures itself by the small letters around it.
    image.style.cssText =
      drawing.latex === null
        ? `width: ${width.toFixed(3)}em`
        : `width: ${svg.getAttribute("width")}; vertical-align: ${svg.style.verticalAlign || "0"}`;
    holder.replaceChildren(image);
    holder.removeAttribute("data-latex");
    holder.removeAttribute("data-mermaid-source");
  }
  for (const image of article.querySelectorAll("img")) {
    if (image.classList.contains("export-initial-artwork"))
      await embedPicture(image).catch(() => {});
    if (/^data:/i.test(image.src) && !WEB.test(image.src)) {
      const bytes = await fetch(image.src).then((file) => file.arrayBuffer());
      const redrawn = await redrawPicture(new Uint8Array(bytes));
      if (redrawn) image.src = dataAddress("image/png", redrawn);
    }
  }
  if (!asked) {
    removePrintedOrnaments(article);
    return article.innerHTML;
  }
  const holder = page.createElement("div");
  holder.setAttribute(...carryDesign(settled(online)));
  if (online.paragraph.language) holder.lang = online.paragraph.language;
  holder.append(...article.childNodes);
  return holder.outerHTML;
}
