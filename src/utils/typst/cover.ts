/** Everything the compiler needs for a cover. */
import { legible, mix } from "../design/colour";
import {
  coverInks,
  coverSheet,
  coverTitle,
  ean13,
  readIsbn,
  type CoverPart,
  type CoverSheet,
} from "../design/cover";
import type { Design } from "../design/model";
import { pieceFacts, printDesign, type PrintDesign } from "../design/payload";
import { faceSettings, facesUsed, filesUsed } from "../design/setting";
import type { ExportPayload } from "../exchange";
import { loadAssets } from "./assets";
import { readManuscript } from "./program";
import type { TypstAssetBytes, TypstCompileRequest } from "./protocol";
import { manuscriptSource } from "./serialize";
import { typstString } from "./string";
import TEMPLATE from "./template/cover";

export interface CoverPicture {
  bytes: Uint8Array;
  /** Pixels. */
  width: number;
  height: number;
  /** Changes when the picture does. */
  id: string;
}

export interface CoverOptions {
  /** Pages of the finished book. */
  pages: number;
  part: CoverPart;
  marks?: boolean;
  picture?: CoverPicture | null;
  /** The House's mark. */
  logo?: TypstAssetBytes | null;
}

const SIGNS = ["star", "asterism", "fleuron", "square", "dots"];
/** The bars' own figures, and the signs no text face is sure to have. */
const COVER_FILES = [
  "ibmplexmono-IBMPlexMono-Regular.otf",
  "ebgaramond-EBGaramond-Regular.otf",
];

function look({ cover, styles, opening, breaks }: Design) {
  return {
    ...cover,
    weight: { display: styles.title.weight, text: 400, label: 700 }[cover.face],
    sign:
      [breaks.ornament, opening.ornament].find((name) =>
        SIGNS.includes(name),
      ) ?? "star",
  };
}

const inches = (points: number) => `${(points / 72).toFixed(3)} in`;

export function dressCover(
  payload: ExportPayload,
  print: PrintDesign,
  { pages, part, marks, picture, logo }: CoverOptions,
): { request: TypstCompileRequest; sheet: CoverSheet } {
  const { design, own = [], cover } = print;
  const facts = pieceFacts(
    payload,
    print,
    readManuscript(manuscriptSource(payload)).text,
  );
  const sheet = coverSheet(design, pages, cover?.stock, part, marks);
  const isbn = readIsbn(cover?.isbn ?? "");
  const inks = coverInks(design);
  const files: TypstAssetBytes[] = [];
  const add = (path: string, bytes: Uint8Array) => {
    files.push({ path, bytes });
    return path;
  };
  const setting = {
    design: look(design),
    faces: faceSettings(design, own),
    lang: design.paragraph.language || "en",
    inks: {
      ...inks,
      mark: legible(inks.accent, inks.ground, 4.5),
      quiet: legible(mix(inks.ink, inks.ground, 0.3), inks.ground, 4.5),
    },
    words: {
      title: coverTitle(cover, facts.title),
      subtitle: facts.subtitle,
      author: facts.author,
      series: facts.series,
      house: facts.house,
      blurb: cover?.blurb?.trim() ?? "",
    },
    sheet,
    picture:
      picture && design.cover.picture !== "none"
        ? {
            path: add(`/twyne-cover/${picture.id}`, picture.bytes),
            width: picture.width,
            height: picture.height,
          }
        : null,
    logo: logo ? { path: add(logo.path, logo.bytes) } : null,
    isbn:
      isbn && !("fault" in isbn) ? { ...isbn, bars: ean13(isbn.digits) } : null,
    note: `${facts.title}. ${inches(sheet.width)} by ${inches(sheet.height)}, spine ${inches(sheet.spine)} for ${sheet.pages} pages.`,
  };
  const faces = facesUsed(design, "", own);
  return {
    sheet,
    request: {
      source: `#let twyne-cover = json(bytes(${typstString(JSON.stringify(setting))}))\n${TEMPLATE}`,
      assets: files,
      fonts: [
        ...new Set([
          ...filesUsed(faces.filter((face) => !face.own)),
          ...COVER_FILES,
        ]),
      ],
      ownFonts: own.flatMap((face) =>
        faces.includes(face)
          ? face.files.map(({ file }) => ({
              path: file,
              bytes: face.data[file],
            }))
          : [],
      ),
      packages: [],
    },
  };
}

/** The same with the writer's picture and the House's mark read first. */
export async function gatherCover(
  payload: ExportPayload,
  options: Omit<CoverOptions, "picture" | "logo">,
  picture: CoverPicture | null,
): Promise<{ request: TypstCompileRequest; sheet: CoverSheet }> {
  const print = printDesign(payload);
  const [logo = null] = print.logo
    ? await loadAssets(
        {
          assets: [
            {
              // Named by its content, since the typesetter keeps its files.
              path: `/twyne-cover/mark-${print.logo.length}-${print.logo.slice(-24).replace(/\W/g, "")}`,
              url: print.logo,
            },
          ],
        },
        AbortSignal.timeout(30_000),
      )
    : [];
  return dressCover(payload, print, { ...options, picture, logo });
}
