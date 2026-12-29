/**
 * The type case: every typeface a design may name.
 *
 * A face is offered only when its real files travel with Twyne (or were added
 * by the House), because the same files set the proof, the PDF, the exported
 * page and the screen. Measurements are read from those files by
 * `readFontFile`; `faces.test.ts` checks them against the files on disk.
 */
export type FaceKind = "serif" | "sans" | "mono" | "typewriter" | "display";

export interface FaceFile {
  /** File name in `src/assets/typst`, or the key of a House font. */
  file: string;
  weight: number;
  italic: boolean;
}

export interface Face {
  id: string;
  label: string;
  /** Family name in a stylesheet. */
  family: string;
  /** Family and width as Typst files them, when they differ. */
  typst?: { family: string; stretch: number };
  kind: FaceKind;
  /** What it is good for, in the words of someone choosing. */
  note: string;
  files: FaceFile[];
  /** Capital height and average letter width, as shares of the type size. */
  cap: number;
  width: number;
  smallCaps: boolean;
  /** Generic and local fallbacks for a stylesheet. */
  fallback: string;
  /** Query for the public web-font service; readers of a published page use it. */
  web?: string;
  /** Added by the House; its files live on this device only. */
  own?: boolean;
}

/** A House font with the bytes of its files, as this device keeps it. */
export interface OwnFace extends Face {
  own: true;
  data: Record<string, Uint8Array>;
}

const SERIF = 'Georgia, "Times New Roman", serif';
const SANS = "system-ui, sans-serif";
const MONO = 'ui-monospace, "SFMono-Regular", Consolas, monospace';

const set = (
  stem: string,
  bold: number,
  names: [string, string, string?, string?],
): FaceFile[] =>
  names
    .map((name, index) =>
      name
        ? {
            file: `${stem}-${name}`,
            weight: index < 2 ? 400 : bold,
            italic: index % 2 === 1,
          }
        : null,
    )
    .filter((file): file is FaceFile => file !== null);

export const FACES: readonly Face[] = [
  {
    id: "eb-garamond",
    label: "EB Garamond",
    family: "EB Garamond",
    kind: "serif",
    note: "Old-style book face. Novels, poetry, anything read for hours.",
    files: set("ebgaramond-EBGaramond", 600, [
      "Regular.otf",
      "Italic.otf",
      "SemiBold.otf",
      "SemiBoldItalic.otf",
    ]),
    cap: 0.65,
    width: 0.376,
    smallCaps: true,
    fallback: `Garamond, ${SERIF}`,
    web: "EB+Garamond:ital,wght@0,400;0,600;1,400;1,600",
  },
  {
    id: "source-serif",
    label: "Source Serif",
    family: "Source Serif 4",
    kind: "serif",
    note: "Sturdy and even. Essays, magazines, letters, small sizes.",
    files: set("sourceserif4-SourceSerif4", 600, [
      "Regular.otf",
      "It.otf",
      "Semibold.otf",
      "SemiboldIt.otf",
    ]),
    cap: 0.67,
    width: 0.445,
    smallCaps: true,
    fallback: SERIF,
    web: "Source+Serif+4:ital,wght@0,400;0,600;1,400;1,600",
  },
  {
    id: "libertinus",
    label: "Libertinus Serif",
    family: "Libertinus Serif",
    kind: "serif",
    note: "Scholarly and compact. Papers, notes, mathematics.",
    files: set("LibertinusSerif", 700, [
      "Regular.otf",
      "Italic.otf",
      "Bold.otf",
      "BoldItalic.otf",
    ]),
    cap: 0.658,
    width: 0.41,
    smallCaps: true,
    fallback: SERIF,
    web: "Libertinus+Serif:ital,wght@0,400;0,700;1,400;1,700",
  },
  {
    id: "lora",
    label: "Lora",
    family: "Lora",
    kind: "serif",
    note: "Brushed and warm. Twyne's own manuscript face.",
    files: set("lora-Lora", 700, [
      "Regular.ttf",
      "Italic.ttf",
      "Bold.ttf",
      "BoldItalic.ttf",
    ]),
    cap: 0.7,
    width: 0.465,
    smallCaps: false,
    fallback: SERIF,
    web: "Lora:ital,wght@0,400;0,700;1,400;1,700",
  },
  {
    id: "libre-baskerville",
    label: "Libre Baskerville",
    family: "Libre Baskerville",
    kind: "serif",
    note: "Wide and stately. Short texts and headings.",
    files: set("librebaskerville-LibreBaskerville", 700, [
      "Regular.ttf",
      "Italic.ttf",
      "Bold.ttf",
      "BoldItalic.ttf",
    ]),
    cap: 0.77,
    width: 0.511,
    smallCaps: false,
    fallback: SERIF,
    web: "Libre+Baskerville:ital,wght@0,400;0,700;1,400",
  },
  {
    id: "plex-sans",
    label: "IBM Plex Sans",
    family: "IBM Plex Sans",
    kind: "sans",
    note: "Plain and engineered. Reports and white papers.",
    files: set("ibmplexsans-IBMPlexSans", 700, [
      "Regular.otf",
      "Italic.otf",
      "Bold.otf",
      "BoldItalic.otf",
    ]),
    cap: 0.698,
    width: 0.445,
    smallCaps: false,
    fallback: SANS,
    web: "IBM+Plex+Sans:ital,wght@0,400;0,700;1,400;1,700",
  },
  {
    id: "dm-sans",
    label: "DM Sans",
    family: "DM Sans",
    kind: "sans",
    note: "Round and friendly. Captions, labels, tables.",
    files: set("dmsans-DMSans", 700, [
      "Regular.ttf",
      "Italic.ttf",
      "Bold.ttf",
      "BoldItalic.ttf",
    ]),
    cap: 0.7,
    width: 0.465,
    smallCaps: false,
    fallback: SANS,
    web: "DM+Sans:ital,wght@0,400;0,700;1,400;1,700",
  },
  {
    id: "atkinson",
    label: "Atkinson Hyperlegible",
    family: "Atkinson Hyperlegible",
    kind: "sans",
    note: "Drawn for low vision: no two letters look alike.",
    files: set("atkinson-AtkinsonHyperlegible", 700, [
      "Regular.ttf",
      "Italic.ttf",
      "Bold.ttf",
      "BoldItalic.ttf",
    ]),
    cap: 0.668,
    width: 0.439,
    smallCaps: false,
    fallback: SANS,
    web: "Atkinson+Hyperlegible:ital,wght@0,400;0,700;1,400;1,700",
  },
  {
    id: "courier-prime",
    label: "Courier Prime",
    family: "Courier Prime",
    kind: "typewriter",
    note: "The submission face: twelve point, ten to the inch.",
    files: set("courierprime-CourierPrime", 700, [
      "Regular.ttf",
      "Italic.ttf",
      "Bold.ttf",
      "BoldItalic.ttf",
    ]),
    cap: 0.58,
    width: 0.6,
    smallCaps: false,
    fallback: '"Courier New", Courier, monospace',
    web: "Courier+Prime:ital,wght@0,400;0,700;1,400;1,700",
  },
  {
    id: "special-elite",
    label: "Special Elite",
    family: "Special Elite",
    kind: "typewriter",
    note: "A worn ribbon. One weight, for headings and heads.",
    files: [
      {
        file: "specialelite-SpecialElite-Regular.ttf",
        weight: 400,
        italic: false,
      },
    ],
    cap: 0.348,
    width: 0.521,
    smallCaps: false,
    fallback: "Courier, monospace",
    web: "Special+Elite",
  },
  {
    id: "plex-mono",
    label: "IBM Plex Mono",
    family: "IBM Plex Mono",
    kind: "mono",
    note: "Code beside Plex Sans or a serif.",
    files: set("ibmplexmono-IBMPlexMono", 700, [
      "Regular.otf",
      "Italic.otf",
      "Bold.otf",
    ]),
    cap: 0.698,
    width: 0.6,
    smallCaps: false,
    fallback: MONO,
    web: "IBM+Plex+Mono:ital,wght@0,400;0,700;1,400",
  },
  {
    id: "dejavu-mono",
    label: "DejaVu Sans Mono",
    family: "DejaVu Sans Mono",
    kind: "mono",
    note: "Code with signs from nearly every script.",
    files: [{ file: "DejaVuSansMono.ttf", weight: 400, italic: false }],
    cap: 0.76,
    width: 0.602,
    smallCaps: false,
    fallback: MONO,
  },
  {
    id: "caslon-display",
    label: "Libre Caslon Display",
    family: "Libre Caslon Display",
    kind: "display",
    note: "Fine and tall. Headlines above twenty point.",
    files: [
      {
        file: "librecaslon-LibreCaslonDisplay-Regular.ttf",
        weight: 400,
        italic: false,
      },
    ],
    cap: 0.69,
    width: 0.364,
    smallCaps: false,
    fallback: SERIF,
    web: "Libre+Caslon+Display",
  },
  {
    id: "abril",
    label: "Abril Fatface",
    family: "Abril Fatface",
    kind: "display",
    note: "Heavy and sharp. Posters and covers.",
    files: [
      {
        file: "abrilfatface-AbrilFatface-Regular.ttf",
        weight: 400,
        italic: false,
      },
    ],
    cap: 0.7,
    width: 0.454,
    smallCaps: false,
    fallback: SERIF,
    web: "Abril+Fatface",
  },
  {
    id: "barlow-condensed",
    label: "Barlow Condensed",
    family: "Barlow Condensed",
    typst: { family: "Barlow", stretch: 75 },
    kind: "display",
    note: "Narrow and loud. Long titles set large.",
    files: [
      {
        file: "barlowcondensed-BarlowCondensed-Medium.ttf",
        weight: 500,
        italic: false,
      },
      {
        file: "barlowcondensed-BarlowCondensed-ExtraBold.ttf",
        weight: 800,
        italic: false,
      },
    ],
    cap: 0.7,
    width: 0.348,
    smallCaps: true,
    fallback: `"Arial Narrow", ${SANS}`,
    web: "Barlow+Condensed:wght@500;800",
  },
  {
    id: "fraunces",
    label: "Fraunces Black",
    family: "Fraunces",
    kind: "display",
    note: "Soft and heavy, with an old-fashioned italic.",
    files: [
      {
        file: "fraunces-Fraunces-SOFT-WONK-opsz-wght.ttf",
        weight: 900,
        italic: false,
      },
      {
        file: "fraunces-Fraunces-Italic-SOFT-WONK-opsz-wght.ttf",
        weight: 900,
        italic: true,
      },
    ],
    cap: 0.7,
    width: 0.509,
    smallCaps: false,
    fallback: SERIF,
    web: "Fraunces:ital,opsz,wght@0,144,900;1,144,900",
  },
];

/** Always loaded: they stand in for any character the chosen faces lack. */
export const BASE_FILES: readonly string[] = [
  "LibertinusSerif-Regular.otf",
  "LibertinusSerif-Bold.otf",
  "LibertinusSerif-Italic.otf",
  "LibertinusSerif-BoldItalic.otf",
  "LibertinusMath-Regular.otf",
  "DejaVuSansMono.ttf",
];

/** Families that finish the list when a face lacks a character. */
export const TYPST_FALLBACK = ["Libertinus Serif", "DejaVu Sans Mono"];

const byId = new Map(FACES.map((face) => [face.id, face]));

/** The face a design names; a missing House font falls back to its stand-in. */
export function findFace(id: string, own: readonly Face[] = []): Face {
  return (
    byId.get(id) ??
    own.find((face) => face.id === id) ??
    byId.get("libertinus")!
  );
}

/** The nearest shipped face, where a House font may not go along. */
const NEAREST: Record<FaceKind, string> = {
  serif: "source-serif",
  sans: "plex-sans",
  mono: "plex-mono",
  typewriter: "courier-prime",
  display: "caslon-display",
};
export const shippedFace = (face: Face): Face =>
  face.own ? findFace(NEAREST[face.kind]) : face;

export function isKnownFace(id: string, own: readonly Face[] = []): boolean {
  return byId.has(id) || own.some((face) => face.id === id);
}

/** Word shows a typeface from inside a document if its outlines are TrueType. */
export const opensInWord = (face: Face): boolean =>
  Boolean(face.own) || face.files.some(({ file }) => /\.ttf$/i.test(file));

/** Our own copy of a face, whatever else the reader's machine calls by its name. */
export const screenFamily = (face: Face) => `Twyne ${face.label}`;

export function cssStack(face: Face): string {
  return `"${face.family}", ${face.fallback}`;
}

/** Faces that make sense for a role, best first. */
export function facesFor(
  role: "text" | "display" | "label" | "mono" | "furniture",
  own: readonly Face[] = [],
): Face[] {
  const kinds: Record<typeof role, readonly FaceKind[]> = {
    text: ["serif", "sans", "typewriter"],
    display: ["display", "serif", "sans", "typewriter"],
    label: ["sans", "serif", "display", "typewriter"],
    mono: ["mono", "typewriter"],
    furniture: ["serif", "sans", "typewriter", "display"],
  };
  const order = kinds[role];
  return [...own, ...FACES]
    .filter(
      (face) =>
        face.own ||
        (order.includes(face.kind) &&
          // A typewriter with letters of many widths cannot line code up.
          !(role === "mono" && face.id === "special-elite")),
    )
    .sort((a, b) =>
      a.own === b.own
        ? order.indexOf(a.kind) - order.indexOf(b.kind)
        : a.own
          ? -1
          : 1,
    );
}
