/**
 * What the Typst template is given: a settled design and the facts it cannot
 * know, as one JSON value. Everything about how a page looks is decided in
 * `twyne.typ` from this; nothing here writes Typst.
 */
import { codeInks, type CodeInks } from "./colour";
import {
  BASE_FILES,
  FACES,
  TYPST_FALLBACK,
  findFace,
  type Face,
} from "./faces";
import { ROLES, type Design, type Role } from "./model";

/** The words around the text: title pages, running heads, covers. */
export interface PieceFacts {
  title: string;
  author: string;
  house: string;
  series: string;
  subtitle: string;
  date: string;
  /** Address or contact lines, for a letterhead or a submission. */
  lines: string[];
  words: number;
  /** How many chapters open with a first-level heading. */
  chapters: number;
  /** The text begins with a title of its own. */
  titled: boolean;
  /** The last words that belong to the title; the author's name follows them. */
  matter: "" | "subtitle" | "standfirst";
  /** Words the writer typed for the running head and foot. */
  header: string;
  footer: string;
}

export const NO_FACTS: PieceFacts = {
  title: "",
  author: "",
  house: "",
  series: "",
  subtitle: "",
  date: "",
  lines: [],
  words: 0,
  chapters: 0,
  titled: false,
  matter: "",
  header: "",
  footer: "",
};

/** Pictures the design brings along, as paths in the compiler's files. */
export interface DesignArt {
  /** Painted letters by the capital they stand for. */
  initials: Record<string, string>;
  frame: {
    slices: Record<string, string>;
    across: number;
    down: number;
  } | null;
  logo: { path: string } | null;
}

export const NO_ART: DesignArt = { initials: {}, frame: null, logo: null };

/** A small sheet for one specimen: points, margins top right bottom left. */
export interface SpecimenWindow {
  width: number;
  height: number;
  margin: [number, number, number, number];
  columns: number | null;
  /** Print the letterhead above the words. */
  letterhead?: boolean;
}

export interface FaceSetting {
  family: string[];
  /** Percent of the normal width. */
  stretch: number;
  cap: number;
  smallcaps: boolean;
}

export interface TypstSetting {
  design: Design;
  faces: Record<Role, FaceSetting>;
  /** Families a writer may have put on one passage, by stylesheet name. */
  families: Record<string, { font: string[]; stretch: number }>;
  piece: PieceFacts;
  art: DesignArt;
  code: CodeInks;
  window: SpecimenWindow | null;
  marks: boolean;
}

export interface SettingOptions {
  art?: DesignArt;
  own?: readonly Face[];
  window?: SpecimenWindow | null;
  /** Leave notes on the pages for the inspector. */
  marks?: boolean;
}

const typstName = (face: Face) => face.typst?.family ?? face.family;

/** `design` must be settled. */
/** The five faces as Typst asks for them. */
export function faceSettings(
  design: Design,
  own: readonly Face[] = [],
): Record<Role, FaceSetting> {
  const faces = {} as Record<Role, FaceSetting>;
  for (const role of ROLES) {
    const face = findFace(design.type[role], own);
    faces[role] = {
      family: [...new Set([typstName(face), ...TYPST_FALLBACK])],
      stretch: face.typst?.stretch ?? 100,
      cap: face.cap,
      smallcaps: face.smallCaps,
    };
  }
  return faces;
}

export function typstSetting(
  design: Design,
  piece: PieceFacts,
  { art = NO_ART, own = [], window = null, marks = false }: SettingOptions = {},
): TypstSetting {
  return {
    design,
    faces: faceSettings(design, own),
    families: Object.fromEntries(
      [...FACES, ...own].map((face) => [
        face.family,
        {
          font: [...new Set([typstName(face), ...TYPST_FALLBACK])],
          stretch: face.typst?.stretch ?? 100,
        },
      ]),
    ),
    piece,
    art,
    code: codeInks(design.colour, design.code.ground),
    window,
    marks,
  };
}

/** The faces a page needs: the design's five and any used on one passage. */
export function facesUsed(
  design: Design,
  source: string,
  own: readonly Face[] = [],
): Face[] {
  const named = ROLES.map((role) => findFace(design.type[role], own));
  const passages = [...FACES, ...own].filter((face) =>
    source.includes(face.family),
  );
  return [...new Set([...named, ...passages])];
}

/** Font files to load for a page, without repeats. */
export function filesUsed(faces: readonly Face[]): string[] {
  return [
    ...new Set([
      ...BASE_FILES,
      ...faces.flatMap((face) => face.files.map((file) => file.file)),
    ]),
  ];
}
