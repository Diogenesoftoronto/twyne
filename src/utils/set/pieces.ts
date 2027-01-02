/**
 * The property store: what each kind of thing measures, what it is made of,
 * and the words a page uses for it.
 *
 * A thing's parts are plain upright blocks. The same blocks stop a line of
 * sight, throw a shadow, are drawn in the view from somebody's eyes and make
 * the depth a painted view follows, so the four can never disagree.
 */
import { add, ellipse, rectangle, rotate } from "./geometry";
import type { PieceKind, Point, SetPiece } from "./model";

export interface Part {
  outline: Point[];
  low: number;
  high: number;
  /** Cloth stops sight and sun but hardly any sound. */
  cloth?: boolean;
}

interface Kind {
  w: number;
  d: number;
  h: number;
  /** Heads of the noun phrases that mean this. */
  nouns: string[];
  round?: boolean;
  /** Height to sit at, or to lie at. */
  seat?: number;
  bed?: number;
  /** Gives light, from this height when lit. */
  flame?: number;
  /** People stand on it instead of walking round it. */
  floor?: boolean;
  /** Lies flat: nothing to bump into. */
  flat?: boolean;
  /** Blocks a walker although nothing rises from it. */
  wet?: boolean;
  /** Small enough to be put on a table. */
  small?: boolean;
  /** Stands with its back to a wall when there is one near. */
  wall?: boolean;
}

export const KINDS: Record<PieceKind, Kind> = {
  table: { w: 1.6, d: 0.9, h: 0.75, nouns: ["table", "trestle"] },
  desk: {
    w: 1.4,
    d: 0.7,
    h: 0.75,
    nouns: ["desk", "bureau", "workbench", "secretaire"],
    wall: true,
  },
  counter: {
    w: 2.4,
    d: 0.6,
    h: 0.95,
    nouns: ["counter", "bar", "sideboard", "worktop", "dresser", "altar"],
    wall: true,
  },
  chair: {
    w: 0.46,
    d: 0.48,
    h: 0.9,
    seat: 0.45,
    nouns: ["chair", "armchair", "rocker", "throne", "seat"],
  },
  stool: {
    w: 0.36,
    d: 0.36,
    h: 0.48,
    seat: 0.48,
    round: true,
    nouns: ["stool"],
  },
  sofa: {
    w: 1.9,
    d: 0.85,
    h: 0.8,
    seat: 0.42,
    wall: true,
    nouns: ["sofa", "couch", "settee", "chaise", "divan"],
  },
  bench: {
    w: 1.5,
    d: 0.42,
    h: 0.46,
    seat: 0.46,
    nouns: ["bench", "pew", "settle"],
  },
  bed: {
    w: 1.4,
    d: 2,
    h: 0.5,
    seat: 0.5,
    bed: 0.5,
    wall: true,
    nouns: ["bed", "cot", "bunk", "mattress", "pallet", "bedstead", "cradle"],
  },
  shelf: {
    w: 1,
    d: 0.38,
    h: 1.9,
    wall: true,
    nouns: [
      "shelf",
      "shelves",
      "bookcase",
      "bookshelf",
      "bookshelves",
      "cupboard",
      "wardrobe",
      "cabinet",
      "armoire",
      "locker",
      "larder",
    ],
  },
  chest: {
    w: 0.9,
    d: 0.45,
    h: 0.5,
    seat: 0.5,
    nouns: ["chest", "trunk", "crate", "box", "barrel", "cask", "coffin"],
  },
  hearth: {
    w: 1.4,
    d: 0.5,
    h: 1.2,
    flame: 0.35,
    wall: true,
    nouns: [
      "fireplace",
      "hearth",
      "fire",
      "stove",
      "range",
      "grate",
      "furnace",
    ],
  },
  lamp: {
    w: 0.32,
    d: 0.32,
    h: 0.5,
    flame: 0.4,
    round: true,
    small: true,
    nouns: [
      "lamp",
      "lantern",
      "candle",
      "candlestick",
      "streetlight",
      "lamppost",
    ],
  },
  pillar: {
    w: 0.5,
    d: 0.5,
    h: 3,
    round: true,
    nouns: ["pillar", "column", "post", "pole", "mast"],
  },
  stairs: {
    w: 1,
    d: 2.6,
    h: 2.7,
    floor: true,
    nouns: ["stairs", "staircase", "stairway", "steps", "ladder"],
  },
  platform: {
    w: 3,
    d: 2,
    h: 0.3,
    floor: true,
    nouns: [
      "stage",
      "dais",
      "platform",
      "scaffold",
      "deck",
      "porch",
      "balcony",
    ],
  },
  screen: {
    w: 1.6,
    d: 0.05,
    h: 1.9,
    nouns: [
      "screen",
      "curtain",
      "curtains",
      "drape",
      "drapes",
      "partition",
      "tapestry",
    ],
  },
  mirror: {
    w: 0.7,
    d: 0.05,
    h: 1.8,
    wall: true,
    nouns: ["mirror", "looking-glass"],
  },
  sink: {
    w: 0.55,
    d: 0.45,
    h: 0.88,
    wall: true,
    nouns: ["sink", "basin", "washstand", "washbasin"],
  },
  bath: {
    w: 0.75,
    d: 1.7,
    h: 0.58,
    nouns: ["bath", "bathtub", "tub"],
    wall: true,
  },
  piano: { w: 1.5, d: 0.65, h: 1.25, nouns: ["piano", "organ"], wall: true },
  statue: {
    w: 0.7,
    d: 0.7,
    h: 2.1,
    nouns: [
      "statue",
      "monument",
      "gravestone",
      "headstone",
      "tombstone",
      "tomb",
    ],
  },
  well: { w: 1.3, d: 1.3, h: 0.8, round: true, nouns: ["well", "fountain"] },
  tree: {
    w: 4,
    d: 4,
    h: 6,
    round: true,
    nouns: ["tree", "oak", "elm", "willow", "pine", "yew", "birch", "chestnut"],
  },
  hedge: {
    w: 3,
    d: 0.6,
    h: 1.5,
    nouns: ["hedge", "bush", "shrub", "thicket", "bushes"],
  },
  water: {
    w: 6,
    d: 3,
    h: 0,
    wet: true,
    nouns: ["river", "pool", "pond", "canal", "stream", "lake", "water"],
  },
  rug: { w: 2.2, d: 1.5, h: 0, flat: true, nouns: ["rug", "carpet", "mat"] },
  car: {
    w: 1.8,
    d: 4.3,
    h: 1.45,
    nouns: [
      "car",
      "van",
      "taxi",
      "cab",
      "truck",
      "lorry",
      "cart",
      "carriage",
      "wagon",
    ],
  },
  boat: { w: 1.7, d: 4.6, h: 0.7, nouns: ["boat", "dinghy", "skiff", "punt"] },
  thing: {
    w: 0.3,
    d: 0.22,
    h: 0.08,
    small: true,
    nouns: [
      "ledger",
      "letter",
      "book",
      "knife",
      "gun",
      "revolver",
      "pistol",
      "telephone",
      "phone",
      "suitcase",
      "bag",
      "satchel",
      "bottle",
      "key",
      "keys",
      "map",
      "clock",
      "radio",
      "envelope",
      "photograph",
      "body",
    ],
  },
};

/** A few nouns are far from their kind's usual size. */
const SIZES: Record<string, Partial<Pick<Kind, "w" | "d" | "h">>> = {
  armchair: { w: 0.85, d: 0.85, h: 0.95 },
  throne: { w: 0.8, d: 0.8, h: 1.6 },
  barrel: { w: 0.6, d: 0.6, h: 0.9 },
  box: { w: 0.5, d: 0.4, h: 0.4 },
  coffin: { w: 0.6, d: 1.9, h: 0.45 },
  cot: { w: 0.7, d: 1.3, h: 0.5 },
  cradle: { w: 0.45, d: 0.85, h: 0.6 },
  bunk: { w: 0.8, d: 1.9, h: 0.9 },
  streetlight: { w: 0.35, d: 0.35, h: 4 },
  lamppost: { w: 0.35, d: 0.35, h: 3.4 },
  ladder: { w: 0.45, d: 0.7, h: 2.6 },
  steps: { w: 1.4, d: 0.9, h: 0.54 },
  balcony: { w: 3, d: 1.4, h: 3 },
  porch: { w: 2.6, d: 1.6, h: 0.18 },
  post: { w: 0.18, d: 0.18, h: 2 },
  pole: { w: 0.14, d: 0.14, h: 3 },
  dresser: { w: 1.4, d: 0.5, h: 1.9 },
  gravestone: { w: 0.6, d: 0.16, h: 0.95 },
  headstone: { w: 0.6, d: 0.16, h: 0.95 },
  tombstone: { w: 0.6, d: 0.16, h: 0.95 },
  bush: { w: 1.1, d: 1.1, h: 1.2 },
  shrub: { w: 1, d: 1, h: 1.1 },
  lorry: { w: 2.4, d: 7, h: 3 },
  truck: { w: 2.2, d: 5.6, h: 2.2 },
  cart: { w: 1.5, d: 2.6, h: 1.2 },
  body: { w: 0.5, d: 1.7, h: 0.28 },
  suitcase: { w: 0.65, d: 0.22, h: 0.45 },
};

const MEASURES: ReadonlyArray<
  [RegExp, Partial<Record<"w" | "d" | "h", number>>]
> = [
  [/\b(?:long|great|vast|refectory)\b/, { w: 1.6 }],
  [/\b(?:huge|enormous|massive)\b/, { w: 1.5, d: 1.35, h: 1.15 }],
  [/\b(?:large|big|broad|wide)\b/, { w: 1.3, d: 1.2 }],
  [/\b(?:small|little|tiny|narrow)\b/, { w: 0.68, d: 0.8 }],
  [/\b(?:low|squat)\b/, { h: 0.6 }],
  [/\b(?:tall|high|towering)\b/, { h: 1.3 }],
  [/\bdouble\b/, { w: 1.08 }],
  [/\b(?:single|iron|camp)\b/, { w: 0.66 }],
];

const NOUNS = new Map<string, PieceKind>(
  (Object.keys(KINDS) as PieceKind[]).flatMap((kind) =>
    KINDS[kind].nouns.map((noun): [string, PieceKind] => [noun, kind]),
  ),
);

const singular = (word: string): string[] => [
  word,
  word.replace(/ies$/, "y"),
  word.replace(/(?:es|s)$/, ""),
  word.replace(/s$/, ""),
];

export const DOOR_NOUNS = [
  "door",
  "doors",
  "doorway",
  "gate",
  "gateway",
  "hatch",
];
export const WINDOW_NOUNS = [
  "window",
  "windows",
  "skylight",
  "casement",
  "porthole",
];

export type Nouned = PieceKind | "door" | "window" | "gap";

/** What a noun stands for on a set, or null when it is nothing to put down. */
export function kindOfNoun(noun: string): Nouned | null {
  const word = noun.toLocaleLowerCase();
  if (WINDOW_NOUNS.includes(word)) return "window";
  if (word === "archway" || word === "arch") return "gap";
  if (DOOR_NOUNS.includes(word)) return "door";
  for (const form of singular(word)) {
    const kind = NOUNS.get(form);
    if (kind) return kind;
  }
  return null;
}

/** All the nouns there are, for finding them on a page. */
export const SET_NOUNS: readonly string[] = [
  ...NOUNS.keys(),
  ...DOOR_NOUNS,
  ...WINDOW_NOUNS,
  "archway",
  "arch",
];

/** How big the thing in these words is, before anybody has measured it. */
export function sizeOf(
  kind: PieceKind,
  phrase: string,
): { w: number; d: number; h: number } {
  const text = phrase.toLocaleLowerCase();
  const noun =
    text
      .split(/[^\p{L}-]+/u)
      .filter(Boolean)
      .pop() ?? "";
  const special = singular(noun)
    .map((form) => SIZES[form])
    .find(Boolean);
  const size = {
    w: KINDS[kind].w,
    d: KINDS[kind].d,
    h: KINDS[kind].h,
    ...special,
  };
  if (/\bround\b/.test(text) && kind === "table") size.d = size.w = 1.2;
  for (const [adjective, by] of MEASURES) {
    if (!adjective.test(text)) continue;
    size.w *= by.w ?? 1;
    size.d *= by.d ?? 1;
    size.h *= by.h ?? 1;
  }
  if (KINDS[kind].round) size.w = size.d = Math.min(size.w, size.d);
  const tidy = (metres: number) => Math.round(metres * 100) / 100;
  return { w: tidy(size.w), d: tidy(size.d), h: tidy(size.h) };
}

export const isRound = (piece: Pick<SetPiece, "kind" | "name">): boolean =>
  !!KINDS[piece.kind].round || /\bround\b|\bbarrel\b/i.test(piece.name);

/** A thing's footprint on the sheet. */
export function footprint(piece: SetPiece): Point[] {
  return isRound(piece)
    ? ellipse(piece.at, piece.w, piece.d, piece.turn)
    : rectangle(piece.at, piece.w, piece.d, piece.turn);
}

/** The upright blocks a thing is built from. Its back is up its own sheet. */
export function partsOf(piece: SetPiece): Part[] {
  const { w, d, h, base, turn } = piece;
  const at = (x: number, y: number) => add(piece.at, rotate({ x, y }, turn));
  const block = (
    x: number,
    y: number,
    width: number,
    depth: number,
    low: number,
    high: number,
  ): Part => ({
    outline: rectangle(at(x, y), width, depth, turn),
    low: base + low,
    high: base + high,
  });
  const drum = (size: number, low: number, high: number, sides = 16): Part => ({
    outline: ellipse(piece.at, size, size * (d / w), turn, sides),
    low: base + low,
    high: base + high,
  });
  const legs = (width: number, depth: number, top: number, thick = 0.06) =>
    [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].map(([x, y]) =>
      block(
        (x * (width - thick)) / 2,
        (y * (depth - thick)) / 2,
        thick,
        thick,
        0,
        top,
      ),
    );
  switch (piece.kind) {
    case "table":
      return isRound(piece)
        ? [drum(w, h - 0.04, h), drum(0.14, 0, h - 0.04, 8), drum(0.6, 0, 0.05)]
        : [block(0, 0, w, d, h - 0.04, h), ...legs(w - 0.1, d - 0.1, h - 0.04)];
    case "desk":
      return [
        block(0, 0, w, d, h - 0.04, h),
        block(-w / 2 + 0.2, 0, 0.36, d - 0.06, 0, h - 0.04),
        block(w / 2 - 0.2, 0, 0.36, d - 0.06, 0, h - 0.04),
        block(0, -d / 2 + 0.05, w - 0.76, 0.03, 0.25, h - 0.04),
      ];
    case "chair": {
      const seat = Math.min(0.46, h * 0.5);
      return [
        block(0, 0, w, d, seat - 0.05, seat),
        block(0, -d / 2 + 0.025, w, 0.05, seat, h),
        ...(w > 0.7
          ? [
              block(0, 0, w, d, 0.08, seat - 0.05),
              block(-w / 2 + 0.07, 0.04, 0.14, d - 0.1, seat, seat + 0.2),
              block(w / 2 - 0.07, 0.04, 0.14, d - 0.1, seat, seat + 0.2),
            ]
          : legs(w, d, seat - 0.05, 0.04)),
      ];
    }
    case "stool":
      return [
        drum(w, h - 0.04, h),
        drum(0.08, 0, h - 0.04, 8),
        drum(w * 0.8, 0, 0.03),
      ];
    case "bench":
      return [
        block(0, 0, w, d, h - 0.05, h),
        block(-w / 2 + 0.12, 0, 0.08, d - 0.06, 0, h - 0.05),
        block(w / 2 - 0.12, 0, 0.08, d - 0.06, 0, h - 0.05),
      ];
    case "sofa":
      return [
        block(0, 0.06, w, d - 0.12, 0.06, 0.42),
        block(0, -d / 2 + 0.11, w, 0.22, 0.06, h),
        block(-w / 2 + 0.09, 0.05, 0.18, d - 0.1, 0.42, 0.6),
        block(w / 2 - 0.09, 0.05, 0.18, d - 0.1, 0.42, 0.6),
      ];
    case "bed":
      return [
        block(0, 0, w, d, Math.min(0.22, h * 0.45), h),
        block(0, -d / 2 + 0.03, w, 0.06, 0, h + 0.5),
        block(0, -d / 2 + 0.28, w * 0.74, 0.34, h, h + 0.1),
        ...legs(w, d, Math.min(0.22, h * 0.45)),
      ];
    case "shelf": {
      const shelves = Math.max(2, Math.round(h / 0.38));
      return [
        block(0, -d / 2 + 0.02, w, 0.03, 0, h),
        block(-w / 2 + 0.02, 0, 0.04, d, 0, h),
        block(w / 2 - 0.02, 0, 0.04, d, 0, h),
        ...Array.from({ length: shelves + 1 }, (_, i) => {
          const z = (i / shelves) * (h - 0.04);
          return block(0, 0, w - 0.08, d - 0.02, z, z + 0.04);
        }),
      ];
    }
    case "hearth":
      return [
        block(-w / 2 + 0.16, 0, 0.32, d, 0, h),
        block(w / 2 - 0.16, 0, 0.32, d, 0, h),
        block(0, 0, w - 0.64, d, h * 0.68, h),
        block(0, -d / 2 + 0.03, w - 0.64, 0.05, 0, h * 0.68),
        block(0, 0.04, w + 0.12, d + 0.08, h, h + 0.06),
      ];
    case "lamp":
      return [
        drum(w * 0.6, 0, 0.03),
        drum(Math.max(0.03, Math.min(0.09, h * 0.03)), 0.03, h * 0.62, 8),
        drum(w, h * 0.62, h, 12),
      ];
    case "stairs": {
      const count = Math.max(2, Math.round(h / 0.18));
      return Array.from({ length: count }, (_, i) =>
        block(
          0,
          d / 2 - ((i + 0.5) * d) / count,
          w,
          d / count,
          0,
          ((i + 1) * h) / count,
        ),
      );
    }
    case "platform":
      return h > 1.2
        ? [
            block(0, 0, w, d, h - 0.2, h),
            block(0, d / 2 - 0.03, w, 0.05, h, h + 1),
            ...legs(w - 0.1, d - 0.1, h - 0.2, 0.14),
          ]
        : [block(0, 0, w, d, 0, h)];
    case "screen":
      return [{ ...block(0, 0, w, d, 0, h), cloth: true }];
    case "sink":
      return [
        block(0, 0, w, d, h - 0.2, h),
        block(0, -0.05, 0.16, 0.16, 0, h - 0.2),
      ];
    case "bath":
      return [
        block(0, 0, w, d, 0, 0.12),
        block(-w / 2 + 0.03, 0, 0.06, d, 0.12, h),
        block(w / 2 - 0.03, 0, 0.06, d, 0.12, h),
        block(0, -d / 2 + 0.03, w - 0.12, 0.06, 0.12, h),
        block(0, d / 2 - 0.03, w - 0.12, 0.06, 0.12, h),
      ];
    case "piano":
      return [
        block(0, -d / 4, w, d / 2, 0, h),
        block(0, d / 4, w, d / 2, 0.6, 0.74),
        block(-w / 2 + 0.05, d / 4, 0.1, d / 2, 0, 0.6),
        block(w / 2 - 0.05, d / 4, 0.1, d / 2, 0, 0.6),
      ];
    case "statue":
      return h > 1.4
        ? [
            block(0, 0, w, d, 0, h * 0.42),
            block(0, 0, w * 0.55, d * 0.42, h * 0.42, h * 0.86),
            drum(w * 0.32, h * 0.86, h, 10),
          ]
        : [block(0, 0, w, d, 0, h)];
    case "tree":
      return [
        drum(Math.min(0.5, w * 0.11), 0, h * 0.36, 10),
        drum(w * 0.72, h * 0.3, h * 0.46, 12),
        drum(w, h * 0.46, h * 0.8, 12),
        drum(w * 0.62, h * 0.8, h, 12),
      ];
    case "car":
      return [
        block(0, 0, w, d, 0.25, h * 0.6),
        block(0, d * 0.05, w * 0.86, d * 0.5, h * 0.6, h),
        ...legs(w, d * 0.7, 0.5, 0.3),
      ];
    case "water":
    case "rug":
      return [];
    case "pillar":
    case "well":
      return [drum(w, 0, h)];
    default:
      return isRound(piece) ? [drum(w, 0, h)] : [block(0, 0, w, d, 0, h)];
  }
}

/** How high its light is, lit or not. Null for what gives none. */
export function flameOf(piece: SetPiece): number | null {
  const flame = KINDS[piece.kind].flame;
  if (flame === undefined) return null;
  return piece.base + (piece.kind === "lamp" ? piece.h * 0.8 : flame);
}

/** The top of whatever somebody could put a small thing down on here. */
export function surfaceAt(pieces: readonly SetPiece[], point: Point): number {
  return pieces.reduce((top, piece) => {
    const kind = KINDS[piece.kind];
    if (kind.flat || kind.wet || kind.small || kind.floor) return top;
    if (["tree", "pillar", "screen", "mirror", "lamp"].includes(piece.kind))
      return top;
    const reach = Math.hypot(piece.w, piece.d) / 2;
    if (Math.hypot(point.x - piece.at.x, point.y - piece.at.y) > reach)
      return top;
    const local = rotate(
      { x: point.x - piece.at.x, y: point.y - piece.at.y },
      -piece.turn,
    );
    if (Math.abs(local.x) > piece.w / 2 || Math.abs(local.y) > piece.d / 2)
      return top;
    const height = kind.seat && piece.kind !== "chest" ? kind.seat : piece.h;
    return Math.max(top, piece.base + height);
  }, 0);
}
