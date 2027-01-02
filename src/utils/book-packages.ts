import { zipSync, strToU8, type Zippable } from "fflate";
import { exportDocx, type ExportPayload } from "./exchange";
import { DEFAULT_LAYOUT, DEFAULT_OPENING_INITIAL } from "../types";
import {
  BLEED,
  boundPages,
  readIsbn,
  SHOP_PICTURE,
  STOCKS,
} from "./design/cover";
import { buildEbook } from "./design/ebook";
import { printDesign } from "./design/payload";
import { drawJpeg, readyPicture } from "./design/pictures";
import { findTemplate } from "./design/templates";
import { gatherCover } from "./typst/cover";
import { exportTypst } from "./typst/export";
import { Press } from "./typst/press";

export interface BookDetails {
  author: string;
  language: string;
  synopsis: string;
  queryLetter: string;
  keywords: string;
  isbn?: string;
  prices?: string;
}
function archive(files: Zippable) {
  const bytes = zipSync(files);
  return new Blob([new Uint8Array(bytes)], { type: "application/zip" });
}
export async function buildBookPackage(
  kind: "agent" | "kdp",
  payload: ExportPayload,
  details: BookDetails,
) {
  if (!details.author.trim() || !details.synopsis.trim())
    throw new Error("Enter an author and synopsis.");
  if (
    !new DOMParser()
      .parseFromString(payload.html, "text/html")
      .body.textContent?.trim()
  )
    throw new Error("Choose a manuscript with text.");
  const metadata = `${payload.title}\n${details.author}\n\n${details.synopsis}\n`;
  if (kind === "agent") {
    if (!details.queryLetter.trim())
      throw new Error("Add the query letter for your agent.");
    const print = printDesign(payload);
    const manuscript = await exportDocx({
      ...payload,
      brief: null,
      marginalia: [],
      marginaliaReplies: [],
      // Agents ask for the standard format, however the book will look.
      design: {
        ...print,
        design: findTemplate("manuscript")!.design,
        words: { ...print.words, author: print.words.author || details.author },
        asked: true,
      },
    });
    return archive({
      "manuscript.docx": new Uint8Array(await manuscript.arrayBuffer()),
      "query-letter.txt": strToU8(details.queryLetter),
      "synopsis.txt": strToU8(metadata),
    });
  }
  if (details.keywords.split(/[,\n]/).filter((term) => term.trim()).length > 7)
    throw new Error("Enter up to seven KDP keywords or phrases.");
  if (!Intl.getCanonicalLocales(details.language).length)
    throw new Error("Enter a language tag such as en or fr.");
  const isbn = readIsbn(details.isbn || payload.design?.cover?.isbn || "");
  if (isbn && "fault" in isbn) throw new Error(`ISBN: ${isbn.fault}`);
  payload = {
    ...payload,
    layout: {
      ...DEFAULT_LAYOUT,
      ...payload.layout,
      openingInitial: { ...DEFAULT_OPENING_INITIAL, mode: "off" },
      pageBorder: "none",
    },
  };
  const paperback: ExportPayload = {
    ...payload,
    brief: null,
    paperback: true,
    marginalia: [],
    marginaliaReplies: [],
  };
  // What the form says stands on the cover where the piece says nothing.
  const print = printDesign(paperback);
  const design = {
    ...print,
    words: { ...print.words, author: print.words.author || details.author },
    cover: {
      ...print.cover,
      blurb: print.cover?.blurb || details.synopsis,
      isbn: isbn?.text,
    },
  };
  let pages = 0;
  const interior = await exportTypst(paperback, "pdf", {
    onPageCount: (count) => (pages = count),
  });
  const stock =
    STOCKS.find(({ id }) => id === design.cover.stock) ?? STOCKS[0];
  const sheets = boundPages(pages);
  const most = stock.id === "cream" ? 776 : 828;
  if (sheets < 24 || sheets > most)
    throw new Error(
      `The interior is ${pages} pages. KDP binds 24 to ${most} pages on this paper (${stock.label.toLowerCase()}), counted to an even number.`,
    );
  const picture = await readyPicture(design.cover.picture);
  // Already cut to a book's page above, so it is not cut again.
  const book = { ...paperback, paperback: false, design };
  const [wrap, shop] = await Promise.all(
    (["wrap", "shop"] as const).map((part) =>
      gatherCover(book, { pages, part }, picture),
    ),
  );
  const press = new Press();
  const [cover, front] = await Promise.all([
    press.pdf(wrap.request),
    press.specimen(shop.request),
  ]).finally(() => press.stop());
  const image = await drawJpeg(front, SHOP_PICTURE);
  const bytes = async (file: Blob) => new Uint8Array(await file.arrayBuffer());
  const ebook = await buildEbook(payload, details, await bytes(image));
  const inches = (points: number) => Number((points / 72).toFixed(3));
  const { width, height, spine } = wrap.sheet;
  return archive({
    "interior.pdf": await bytes(interior),
    "cover.pdf": await bytes(cover),
    "book.epub": ebook,
    "ebook-cover.jpg": await bytes(image),
    "publication-details.txt": strToU8(
      metadata +
        `\nLanguage: ${details.language}\nKeywords: ${details.keywords}\nISBN: ${isbn?.text || "Choose in KDP"}\nList prices: ${details.prices || "Choose in KDP"}\nPaper: ${stock.label}. The pages have no bleed; the cover has ${inches(BLEED)} in.\nTrim: ${inches(width)} × ${inches(height)} in. Pages: ${pages}. Cover spine: ${inches(spine)} in.\nUpload interior.pdf and cover.pdf for the paperback, book.epub and ebook-cover.jpg for the e-book, and read the proof KDP makes of each.\n`,
    ),
  });
}
