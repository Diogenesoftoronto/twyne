import { zipSync, strToU8, type Zippable } from "fflate";
import { exportDocx, exportHtml, type ExportPayload } from "./exchange";
import { DEFAULT_LAYOUT, DEFAULT_OPENING_INITIAL } from "../types";
import { loadAssets } from "./typst/assets";
import { exportTypst } from "./typst/export";

export interface BookDetails {
  author: string;
  language: string;
  synopsis: string;
  queryLetter: string;
  keywords: string;
  isbn?: string;
  prices?: string;
}
const xml = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
function archive(files: Zippable) {
  const bytes = zipSync(files);
  return new Blob([new Uint8Array(bytes)], { type: "application/zip" });
}
async function epub(payload: ExportPayload, details: BookDetails) {
  const id = "urn:uuid:" + crypto.randomUUID(),
    title = xml(payload.title),
    language = xml(details.language);
  const parsed = new DOMParser().parseFromString(
    exportHtml({
      ...payload,
      brief: null,
      marginalia: [],
      marginaliaReplies: [],
    }),
    "text/html",
  );
  const article = parsed.querySelector("article")!;
  const allowed = new Set(
    "p div span h1 h2 h3 h4 h5 h6 strong b em i u s sup sub blockquote ol ul li br hr pre code a section table thead tbody tr td th figure figcaption img header footer".split(
      " ",
    ),
  );
  const files: Zippable = {
    mimetype: [strToU8("application/epub+zip"), { level: 0 }],
  };
  const images: string[] = [];
  const references = Array.from(article.querySelectorAll("img"));
  const assets = await loadAssets(
    {
      source: "",
      assets: references.map((image, index) => ({
        path: "image-" + index,
        url: image.getAttribute("src") || "",
      })),
    },
    AbortSignal.timeout(60000),
  );
  for (const [index, asset] of assets.entries()) {
    // Decode into a standard EPUB raster format, including WebP and AVIF artwork.
    const bitmap = await createImageBitmap(
      new Blob([new Uint8Array(asset.bytes)]),
    );
    try {
      if (bitmap.width * bitmap.height > 16777216)
        throw new Error(
          "Reduce this image to 16 megapixels or less before ebook export.",
        );
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const context = canvas.getContext("2d");
      if (!context)
        throw new Error("This browser cannot prepare ebook images.");
      context.drawImage(bitmap, 0, 0);
      const png = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(
          (blob) =>
            blob
              ? resolve(blob)
              : reject(new Error("Ebook image conversion failed.")),
          "image/png",
        ),
      );
      const path = asset.path + ".png";
      files["book/" + path] = new Uint8Array(await png.arrayBuffer());
      references[index].setAttribute("src", path);
      images.push(
        `<item id="img${index}" href="${path}" media-type="image/png"/>`,
      );
    } finally {
      bitmap.close();
    }
  }
  function convert(node: Node): string {
    if (node.nodeType === 3) return xml(node.textContent ?? "");
    if (!(node instanceof Element)) return "";
    const tag = node.localName;
    if (["script", "style", "iframe", "object"].includes(tag)) return "";
    if (tag === "img")
      return `<img src="${xml(node.getAttribute("src")!)}" alt="${xml(node.getAttribute("alt") ?? "")}"/>`;
    const children = Array.from(node.childNodes, convert).join("");
    if (!allowed.has(tag)) return children;
    const href = node.getAttribute("href");
    const attrs =
      (tag === "a" && href && /^(https?:|mailto:|#)/i.test(href)
        ? ` href="${xml(href)}"`
        : "") + (node.id ? ` id="${xml(node.id)}"` : "");
    return tag === "br" || tag === "hr"
      ? `<${tag}/>`
      : `<${tag}${attrs}>${children}</${tag}>`;
  }
  const chapters = Array.from(article.querySelectorAll("h1,h2")).map(
    (heading, index) => {
      if (!heading.id) heading.id = "section-" + (index + 1);
      return `<li><a href="text.xhtml#${xml(encodeURIComponent(heading.id))}">${xml(heading.textContent || payload.title)}</a></li>`;
    },
  );
  const body = Array.from(article.childNodes, convert).join("");
  const xhtml = (body: string) =>
    `<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="${language}"><head><title>${title}</title></head><body>${body}</body></html>`;
  files["META-INF/container.xml"] = strToU8(
    '<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="book/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
  );
  files["book/text.xhtml"] = strToU8(xhtml(body));
  files["book/nav.xhtml"] = strToU8(
    xhtml(
      `<nav xmlns:epub="http://www.idpf.org/2007/ops" epub:type="toc"><h1>Contents</h1><ol>${chapters.join("") || `<li><a href="text.xhtml">${title}</a></li>`}</ol></nav>`,
    ),
  );
  files["book/book.opf"] = strToU8(
    `<package xmlns="http://www.idpf.org/2007/opf" unique-identifier="uid" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="uid">${id}</dc:identifier><dc:title>${title}</dc:title><dc:language>${language}</dc:language><dc:creator>${xml(details.author)}</dc:creator><meta property="dcterms:modified">${new Date().toISOString().replace(/\.\d{3}Z$/, "Z")}</meta></metadata><manifest><item id="text" href="text.xhtml" media-type="application/xhtml+xml"/><item id="toc" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>${images.join("")}</manifest><spine><itemref idref="text"/></spine></package>`,
  );
  return zipSync(files);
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
    const manuscript = await exportDocx({
      ...payload,
      brief: null,
      marginalia: [],
      marginaliaReplies: [],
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
  payload = {
    ...payload,
    layout: {
      ...DEFAULT_LAYOUT,
      ...payload.layout,
      openingInitial: { ...DEFAULT_OPENING_INITIAL, mode: "off" },
      pageBorder: "none",
    },
  };
  const ebook = await epub(payload, details);
  let pages = 0;
  const interior = await exportTypst(
    {
      ...payload,
      brief: null,
      paperback: true,
      marginalia: [],
      marginaliaReplies: [],
    },
    "pdf",
    { onPageCount: (count) => (pages = count) },
  );
  const sheets = Math.ceil(pages / 2) * 2;
  if (sheets < 24 || sheets > 776)
    throw new Error(
      `The interior is ${pages} pages. This cream-paper format requires 24–776 pages after rounding to an even count.`,
    );
  const spine = sheets * 0.0025,
    width = 11.25 + spine;
  const cover = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}in" height="8.75in" viewBox="0 0 ${width * 1000} 8750"><title>Cover template · 5.5 × 8.5 inches · cream paper</title><rect width="100%" height="100%" fill="white"/><g fill="none" stroke="black" stroke-width="2" stroke-dasharray="20 12"><rect x="125" y="125" width="${(11 + spine) * 1000}" height="8500"/><rect x="5625" y="125" width="${spine * 1000}" height="8500"/></g></svg>`;
  return archive({
    "interior.pdf": new Uint8Array(await interior.arrayBuffer()),
    "book.epub": ebook,
    "cover-template.svg": strToU8(cover),
    "publication-details.txt": strToU8(
      metadata +
        `\nLanguage: ${details.language}\nKeywords: ${details.keywords}\nISBN: ${details.isbn || "Choose in KDP"}\nList prices: ${details.prices || "Choose in KDP"}\nBlack ink, cream paper, no bleed. Trim: 5.5 × 8.5 in. Pages: ${pages}. Cover spine: ${spine} in.\nDesign the cover over the template and remove the guides before exporting the full wrap as PDF. Upload and proof the files in KDP.\n`,
    ),
  });
}
