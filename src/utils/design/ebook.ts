/**
 * A piece as an e-book: a file for each chapter, the design as a stylesheet,
 * its typefaces and pictures beside them.
 *
 * The reader chooses size, ground and light, so the stylesheet speaks in
 * shares of their text size and leaves the colour of the text alone. What a
 * browser counts by itself, such as chapter numbers, stands here as words,
 * because many readers cannot count.
 */
import { strToU8, zipSync, type Zippable } from "fflate";
import { exportHtml, type ExportPayload } from "../exchange";
import { loadAssets } from "../typst/assets";
import { legible } from "./colour";
import { chapterNumber, cssRule, designCss } from "./css";
import { cssStack, findFace, type OwnFace } from "./faces";
import { withChanges, type Design } from "./model";
import { headingNumbers } from "./page";
import { drawFigures, fontRule, pageFonts } from "./page-files";
import { printDesign } from "./payload";

const xml = (words: string) =>
  words.replace(
    /[&<>"]/g,
    (sign) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[sign]!,
  );

/* ── Style ─────────────────────────────────────────────────────────────── */

/**
 * Readers know classes better than attributes. What the manuscript says in
 * attributes is said here in classes, in the text and the stylesheet alike.
 */
const CLASSES: Record<string, (value: string) => string> = {
  "data-role": (role) => `twyne-role-${role}`,
  "data-style": (style) => `is-${style}`,
  "data-table-style": (style) => `is-table-${style}`,
  "data-figures": () => "is-figures",
  "data-math-display": (display) => `is-math-${display}`,
};
const asClasses = (css: string) =>
  css.replace(
    /\[(data-[\w-]+)(?:="([^"]*)")?\]/g,
    (selector, name: string, value = "") =>
      CLASSES[name] ? `.${CLASSES[name](value)}` : selector,
  );

function stylesheet(design: Design, own: readonly OwnFace[]): string {
  const { colour, opening, type } = design;
  const accent = legible(colour.accent, "#ffffff", 4.5);
  const face = findFace(type[opening.initialFace], own);
  const letter = opening.initialSize
    ? opening.initialSize / type.size
    : ((opening.initialLines - 1) * (type.leading / type.size) + 0.65) /
      face.cap;
  return asClasses(
    [
      "body { margin: 0; padding: 0; }",
      designCss(design, {
        scope: "body",
        size: "1em",
        family: cssStack,
        own,
        chapters: 1,
        numbersInText: true,
        inks: {
          ink: "inherit",
          secondary: "inherit",
          accent,
          link: legible(colour.link, "#ffffff", 4.5),
          rule: "#999999",
          tint: "rgba(128, 128, 128, 0.18)",
        },
      }),
      opening.initial !== "none" &&
        cssRule("body .twyne-opening::first-letter", {
          float: "left",
          margin: "0.06em 0.08em 0 0",
          "font-family": cssStack(face),
          "font-size": `${letter.toFixed(2)}em`,
          "line-height": 0.75,
          color: opening.initialInk === "accent" && accent,
        }),
      "body > :first-child { margin-top: 1.5em; }",
      "img, svg { max-width: 100%; height: auto; }",
      "ul, ol { margin: 0 0 1em; padding-left: 1.6em; }",
      "li p { margin: 0; text-align: left; }",
      ".twyne-drawing { margin: 1.4em 0; text-align: center; }",
      ".is-math-block { margin: 1em 0; text-align: center; }",
      ".endnotes ol, .footnotes ol { padding: 0; list-style: none; }",
    ]
      .filter(Boolean)
      .join("\n"),
  );
}

/* ── Text ──────────────────────────────────────────────────────────────── */

const TAGS = new Set(
  "p div span h1 h2 h3 h4 h5 h6 strong b em i u s del mark sup sub blockquote ol ul li br hr pre code a section table caption colgroup col thead tbody tfoot tr td th figure figcaption img header footer".split(
    " ",
  ),
);
/** Attributes a reader understands, besides classes, links and names. */
const KEPT = ["colspan", "rowspan", "start", "data-attribution"];

function markup(node: Node, link: (id: string) => string): string {
  if (node.nodeType === 3) return xml(node.textContent ?? "");
  if (node.nodeType !== 1) return "";
  const element = node as Element;
  const tag = element.localName;
  if (["script", "style", "iframe", "object"].includes(tag)) return "";
  if (tag === "svg") return new XMLSerializer().serializeToString(element);
  const inside = Array.from(element.childNodes, (child) =>
    markup(child, link),
  ).join("");
  if (!TAGS.has(tag)) return inside;
  const said = Object.entries(CLASSES).flatMap(([name, write]) => {
    const value = element.getAttribute(name);
    return value === null ? [] : [write(value)];
  });
  const classes = new Set([
    ...(element.getAttribute("class") ?? "")
      .split(/\s+/)
      .filter((name) => /^(twyne-|endnote|footnote)/.test(name)),
    ...said,
    ...(element.getAttribute("data-type") === "mermaid-diagram"
      ? ["twyne-drawing"]
      : []),
  ]);
  const align = /text-align:\s*(left|right|center|justify)/.exec(
    element.getAttribute("style") ?? "",
  )?.[1];
  const href = element.getAttribute("href") ?? "";
  const note = /^(foot|end)note-\d+$/.exec(element.id)?.[1];
  const values: [string, string | false | null][] = [
    ["class", [...classes].join(" ")],
    ["id", element.id],
    [
      "href",
      tag === "a" &&
        (href.startsWith("#")
          ? link(href.slice(1))
          : /^(https?:|mailto:)/i.test(href) && href),
    ],
    ["style", !!align && `text-align: ${align}`],
    // Readers show a note over the page when they are told what it is.
    [
      "epub:type",
      note
        ? `${note}note`
        : tag === "a" && /^#(foot|end)note-\d+$/.test(href) && "noteref",
    ],
    ...KEPT.map((name): [string, string | null] => [
      name,
      element.getAttribute(name),
    ]),
    ...(tag === "img"
      ? ([
          ["src", element.getAttribute("src")],
          ["alt", null],
        ] as [string, string | null][])
      : []),
  ];
  const attributes =
    values
      .filter(([, value]) => value)
      .map(([name, value]) => ` ${name}="${xml(value as string)}"`)
      .join("") +
    (tag === "img" ? ` alt="${xml(element.getAttribute("alt") ?? "")}"` : "");
  return ["br", "hr", "img", "col"].includes(tag)
    ? `<${tag}${attributes}/>`
    : `<${tag}${attributes}>${inside}</${tag}>`;
}

/** Say the numbers a browser would count. */
function sayNumbers(root: Element, design: Design): void {
  const add = (to: Element, name: string, words: string) => {
    const span = root.ownerDocument.createElement("span");
    span.className = name;
    span.textContent = words;
    to.prepend(span);
  };
  for (const [heading, number] of headingNumbers(root, design))
    add(heading, "twyne-count", `${number}\u2002`);
  const titles = root.querySelectorAll("h1");
  if (design.opening.number && titles.length > 1)
    titles.forEach((title, at) =>
      add(title, "twyne-number", chapterNumber(design.opening.number, at + 1)),
    );
  if (design.figure.numbered)
    for (const [selector, name] of [
      ["caption", "Table"],
      ["figcaption", "Figure"],
    ])
      root.querySelectorAll(selector).forEach((caption, at) => {
        const number = root.ownerDocument.createElement("strong");
        number.textContent = `${name} ${at + 1}\u2002`;
        caption.prepend(number);
      });
}

/* ── Pictures ──────────────────────────────────────────────────────────── */

const LARGEST = 16_777_216;

/** Photographs stay photographs; whatever else a browser reads becomes PNG. */
async function picture(
  bytes: Uint8Array,
): Promise<{ bytes: Uint8Array; kind: "jpeg" | "png" }> {
  const kind = bytes[0] === 0xff && bytes[1] === 0xd8 ? "jpeg" : "png";
  const address = URL.createObjectURL(
    new Blob([bytes.slice()], {
      type: /<svg[\s>]/.test(new TextDecoder().decode(bytes.subarray(0, 600)))
        ? "image/svg+xml"
        : "",
    }),
  );
  try {
    const image = new Image();
    image.src = address;
    await image.decode();
    const width = image.naturalWidth || 1200;
    const height = image.naturalHeight || 1200;
    if (width * height > LARGEST)
      throw new Error(
        "Reduce this image to 16 megapixels or less before ebook export.",
      );
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("This browser cannot prepare ebook images.");
    context.drawImage(image, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, `image/${kind}`, 0.9),
    );
    if (!blob) throw new Error("Ebook image conversion failed.");
    return { bytes: new Uint8Array(await blob.arrayBuffer()), kind };
  } finally {
    URL.revokeObjectURL(address);
  }
}

/* ── The book ──────────────────────────────────────────────────────────── */

export interface EbookDetails {
  author: string;
  language: string;
}

export async function buildEbook(
  payload: ExportPayload,
  details: EbookDetails,
  cover?: Uint8Array | null,
): Promise<Uint8Array> {
  const print = printDesign(payload);
  const { own = [] } = print;
  // A painted letter is a picture over a letter; few readers can lay that.
  const design = withChanges(print.design, {
    ...(print.design.opening.initial === "illuminated"
      ? { "opening.initial": "plain" }
      : {}),
    "page.border": "none",
  });
  const page = new DOMParser().parseFromString(
    exportHtml({
      ...payload,
      brief: null,
      marginalia: [],
      marginaliaReplies: [],
      design: { ...print, design, asked: true },
    }),
    "text/html",
  );
  const article = page.querySelector("article")!;
  // The reader has a title page and a list of contents of its own.
  for (const extra of article.querySelectorAll(
    ".twyne-title-page, .twyne-contents, .twyne-contact",
  ))
    extra.remove();
  await drawFigures(article, design, own);
  sayNumbers(article, design);

  const files: Zippable = {
    mimetype: [strToU8("application/epub+zip"), { level: 0 }],
  };
  const items: string[] = [];
  const add = (
    name: string,
    bytes: Uint8Array,
    type: string,
    id: string,
    properties = "",
  ) => {
    files[`book/${name}`] = bytes;
    items.push(
      `<item id="${id}" href="${name}" media-type="${type}"${properties && ` properties="${properties}"`}/>`,
    );
  };

  const images = Array.from(article.querySelectorAll("img"));
  const assets = await loadAssets(
    {
      assets: images.map((image, at) => ({
        path: `picture-${at + 1}`,
        url: image.getAttribute("src") ?? "",
      })),
    },
    AbortSignal.timeout(60_000),
  );
  for (const [at, asset] of assets.entries()) {
    const { bytes, kind } = await picture(asset.bytes);
    const name = `${asset.path}.${kind === "jpeg" ? "jpg" : "png"}`;
    add(name, bytes, `image/${kind}`, `img${at + 1}`);
    images[at].setAttribute("src", name);
  }

  const css = stylesheet(design, own);
  const fonts = await pageFonts(
    article,
    design,
    own,
    `${article.textContent}${css}`,
  );
  const rules = fonts.map((font, at) => {
    const kind = /\.otf$/i.test(font.file) ? "otf" : "ttf";
    const name = `face-${at + 1}.${kind}`;
    add(name, font.bytes, `font/${kind}`, `face${at + 1}`);
    return fontRule(font, `url("${name}")`);
  });
  add("style.css", strToU8([...rules, css].join("\n")), "text/css", "style");

  /* A file for each chapter, unless chapters run on from one another. */
  const apart = design.opening.start !== "run";
  const chapters: { name: string; nodes: Node[]; titles: Element[] }[] = [];
  const place = new Map<string, string>();
  // Words that belong above a title open its chapter.
  let ahead: Node[] = [];
  for (const node of Array.from(article.childNodes)) {
    const element = node.nodeType === 1 ? (node as Element) : null;
    const title = element?.tagName === "H1";
    if (!chapters.length || (title && apart && chapters.at(-1)!.titles.length))
      chapters.push({
        name: `text-${chapters.length + 1}.xhtml`,
        nodes: [],
        titles: [],
      });
    if (element?.matches('[data-role="kicker"], [data-role="epigraph"]')) {
      ahead.push(node);
      continue;
    }
    const chapter = chapters.at(-1)!;
    if (title) chapter.titles.push(element!);
    chapter.nodes.push(...ahead, node);
    if (element) ahead = [];
  }
  chapters.at(-1)?.nodes.push(...ahead);
  const headings = Array.from(article.querySelectorAll("h1, h2"));
  headings.forEach((heading, at) => {
    heading.id ||= `section-${at + 1}`;
  });
  for (const { name, nodes } of chapters)
    for (const node of nodes)
      if (node.nodeType === 1)
        for (const named of [
          node as Element,
          ...(node as Element).querySelectorAll("[id]"),
        ])
          if (named.id) place.set(named.id, name);

  const title = xml(payload.title);
  const language = xml(details.language);
  const xhtml = (body: string, head = "") =>
    `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${language}" lang="${language}"><head><title>${title}</title><link rel="stylesheet" type="text/css" href="style.css"/>${head}</head><body>${body}</body></html>`;
  const spine: string[] = [];
  chapters.forEach(({ name, nodes }, at) => {
    const link = (id: string) =>
      place.get(id) === name || !place.has(id)
        ? `#${id}`
        : `${place.get(id)}#${id}`;
    const drawn = nodes.some(
      (node) => node.nodeType === 1 && (node as Element).querySelector("svg"),
    );
    add(
      name,
      strToU8(xhtml(nodes.map((node) => markup(node, link)).join(""))),
      "application/xhtml+xml",
      `text${at + 1}`,
      drawn ? "svg" : "",
    );
    spine.push(`<itemref idref="text${at + 1}"/>`);
  });
  if (cover) {
    add("cover.jpg", cover, "image/jpeg", "cover-image", "cover-image");
    add(
      "cover.xhtml",
      strToU8(
        xhtml(
          `<section epub:type="cover"><img src="cover.jpg" alt="${title}"/></section>`,
          "<style>body { margin: 0; text-align: center; } img { max-width: 100%; max-height: 100vh; }</style>",
        ),
      ),
      "application/xhtml+xml",
      "cover",
    );
    spine.unshift('<itemref idref="cover" linear="no"/>');
  }

  /* Sections of a chapter hang under it. */
  const entries: string[] = [];
  let open = false;
  for (const heading of headings) {
    const words = Array.from(heading.childNodes, (node) =>
      (node.textContent ?? "").trim(),
    )
      .filter(Boolean)
      .join(" ");
    const link = `<a href="${place.get(heading.id) ?? chapters[0].name}#${xml(encodeURIComponent(heading.id))}">${xml(words || payload.title)}</a>`;
    const under = heading.tagName === "H2" && open;
    if (under) {
      const last = entries.pop()!;
      entries.push(
        last.includes("<ol>")
          ? last.replace(/<\/ol><\/li>$/, `<li>${link}</li></ol></li>`)
          : last.replace(/<\/li>$/, `<ol><li>${link}</li></ol></li>`),
      );
    } else entries.push(`<li>${link}</li>`);
    if (heading.tagName === "H1") open = true;
  }
  add(
    "nav.xhtml",
    strToU8(
      xhtml(
        `<nav epub:type="toc"><h1>Contents</h1><ol>${entries.join("") || `<li><a href="${chapters[0]?.name}">${title}</a></li>`}</ol></nav>`,
      ),
    ),
    "application/xhtml+xml",
    "toc",
    "nav",
  );
  files["META-INF/container.xml"] = strToU8(
    '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="book/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
  );
  files["book/book.opf"] = strToU8(
    `<?xml version="1.0" encoding="UTF-8"?><package xmlns="http://www.idpf.org/2007/opf" unique-identifier="uid" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="uid">urn:uuid:${crypto.randomUUID()}</dc:identifier><dc:title>${title}</dc:title><dc:language>${language}</dc:language><dc:creator>${xml(details.author)}</dc:creator><meta property="dcterms:modified">${new Date().toISOString().replace(/\.\d{3}Z$/, "Z")}</meta>${cover ? '<meta name="cover" content="cover-image"/>' : ""}</metadata><manifest>${items.join("")}</manifest><spine>${spine.join("")}</spine></package>`,
  );
  return zipSync(files);
}
