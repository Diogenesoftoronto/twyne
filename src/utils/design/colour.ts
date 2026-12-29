/**
 * Colour by measurement.
 *
 * A design names one accent. The rest (the set of colours for diagrams and
 * charts, the inks for code, the same accent on a dark desk) is worked out
 * from it here and checked: contrast against the paper, and distance between
 * neighbours as seen with full colour vision and with the two common kinds of
 * colour blindness. Distances are Euclidean in OKLab times 100; colour
 * blindness is simulated after Machado, Oliveira and Fernandes (2009), which
 * is the model the limits below are set for.
 */
import { contrastRatio, parseHex, relativeLuminance } from "../palette";

type Triple = [number, number, number];
export type Vision = "protan" | "deutan" | "tritan";

const SIMULATION: Record<Vision, readonly Triple[]> = {
  protan: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  deutan: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
  tritan: [
    [1.255528, -0.076749, -0.178779],
    [-0.078411, 0.930809, 0.147602],
    [0.004733, 0.691367, 0.3039],
  ],
};

const toLinear = (c: number) =>
  c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
const toEncoded = (c: number) =>
  c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
const hold = (c: number) => Math.min(1, Math.max(0, c));

function linear(hex: string): Triple {
  const rgb = parseHex(hex) ?? { r: 0, g: 0, b: 0 };
  return [toLinear(rgb.r / 255), toLinear(rgb.g / 255), toLinear(rgb.b / 255)];
}

function hexOf(rgb: Triple): string {
  return `#${rgb
    .map((c) =>
      Math.round(hold(toEncoded(hold(c))) * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

function oklab([r, g, b]: Triple): Triple {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

export interface Oklch {
  /** Lightness, 0 to 1. */
  l: number;
  /** Chroma: 0 is grey. */
  c: number;
  /** Hue in degrees. */
  h: number;
}

export function oklch(hex: string): Oklch {
  const [l, a, b] = oklab(linear(hex));
  return {
    l,
    c: Math.hypot(a, b),
    h: ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360,
  };
}

/** The nearest printable colour: hue and lightness stay, chroma gives way. */
export function fromOklch({ l, c, h }: Oklch): string {
  const angle = (h * Math.PI) / 180;
  for (let chroma = c; ; chroma -= 0.004) {
    const held = Math.max(0, chroma);
    const a = Math.cos(angle) * held;
    const b = Math.sin(angle) * held;
    const lms: Triple = [
      (l + 0.3963377774 * a + 0.2158037573 * b) ** 3,
      (l - 0.1055613458 * a - 0.0638541728 * b) ** 3,
      (l - 0.0894841775 * a - 1.291485548 * b) ** 3,
    ];
    const rgb: Triple = [
      4.0767416621 * lms[0] - 3.3077115913 * lms[1] + 0.2309699292 * lms[2],
      -1.2684380046 * lms[0] + 2.6097574011 * lms[1] - 0.3413193965 * lms[2],
      -0.0041960863 * lms[0] - 0.7034186147 * lms[1] + 1.707614701 * lms[2],
    ];
    if (held === 0 || rgb.every((v) => v >= -0.0005 && v <= 1.0005))
      return hexOf(rgb);
  }
}

/** How far apart two colours look, optionally to a colour-blind reader. */
export function apart(a: string, b: string, vision?: Vision): number {
  const seen = (hex: string): Triple => {
    const rgb = linear(hex);
    if (!vision) return oklab(rgb);
    return oklab(
      SIMULATION[vision].map((row) =>
        hold(row[0] * rgb[0] + row[1] * rgb[1] + row[2] * rgb[2]),
      ) as Triple,
    );
  };
  const [x, y] = [seen(a), seen(b)];
  return 100 * Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
}

export const isDark = (hex: string) => relativeLuminance(hex) < 0.18;

/** `share` of `b` mixed into `a`. */
export function mix(a: string, b: string, share: number): string {
  const x = parseHex(a) ?? { r: 0, g: 0, b: 0 };
  const y = parseHex(b) ?? { r: 0, g: 0, b: 0 };
  return `#${(["r", "g", "b"] as const)
    .map((key) =>
      Math.round(x[key] + (y[key] - x[key]) * share)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

/**
 * The same hue, moved light or dark only as far as `ratio` asks. Used for
 * words in a colour, and to carry a design's accent onto a dark desk.
 */
export function legible(colour: string, ground: string, ratio = 4.5): string {
  if (contrastRatio(colour, ground) >= ratio) return colour;
  const from = oklch(colour);
  const step = isDark(ground) ? 0.01 : -0.01;
  for (let l = from.l + step; l > 0 && l < 1; l += step) {
    const moved = fromOklch({ ...from, l });
    if (contrastRatio(moved, ground) >= ratio) return moved;
  }
  return isDark(ground) ? "#ffffff" : "#000000";
}

/* ── Colours for figures ───────────────────────────────────────────────── */

/** Limits for a set of colours that tell things apart. */
export const FIGURE_LIMITS = {
  light: [0.43, 0.78],
  dark: [0.48, 0.7],
  chroma: 0.1,
  /** Neighbours, to a reader with red-green colour blindness. */
  colourBlind: 8,
  /** Neighbours, to everyone else. */
  sighted: 15,
  /** Against the paper. */
  contrast: 3,
  /** Between two steps of a one-ink scale. */
  step: 0.06,
} as const;

/** Below this an accent is a grey, and the piece prints in one ink. */
const GREY = 0.04;
export const isGrey = (hex: string) => oklch(hex).c < GREY;

export interface PaletteFault {
  kind: "contrast" | "colour-blind" | "alike" | "grey" | "band";
  colours: string[];
  value: number;
}

/** What is wrong with a set of figure colours on this paper; empty is good. */
export function paletteFaults(
  colours: readonly string[],
  paper: string,
): PaletteFault[] {
  const faults: PaletteFault[] = [];
  const oneInk = colours.every(isGrey);
  const [low, high] = isDark(paper) ? FIGURE_LIMITS.dark : FIGURE_LIMITS.light;
  colours.forEach((colour, index) => {
    const { l, c } = oklch(colour);
    const onPaper = contrastRatio(colour, paper);
    if (onPaper < (oneInk ? 2 : FIGURE_LIMITS.contrast))
      faults.push({ kind: "contrast", colours: [colour], value: onPaper });
    if (!oneInk && c < FIGURE_LIMITS.chroma - 0.002)
      faults.push({ kind: "grey", colours: [colour], value: c });
    if (!oneInk && (l < low - 0.005 || l > high + 0.005))
      faults.push({ kind: "band", colours: [colour], value: l });
    const next = colours[index + 1];
    if (!next) return;
    if (oneInk) {
      const step = Math.abs(oklch(next).l - l);
      if (step < FIGURE_LIMITS.step)
        faults.push({ kind: "alike", colours: [colour, next], value: step });
      return;
    }
    const blind = Math.min(
      apart(colour, next, "protan"),
      apart(colour, next, "deutan"),
    );
    if (blind < FIGURE_LIMITS.colourBlind)
      faults.push({
        kind: "colour-blind",
        colours: [colour, next],
        value: blind,
      });
    const sighted = apart(colour, next);
    if (sighted < FIGURE_LIMITS.sighted)
      faults.push({ kind: "alike", colours: [colour, next], value: sighted });
  });
  return faults;
}

/** Hue families, so a set never spends two places on one of them. */
const HUES = [25, 55, 85, 145, 195, 250, 300, 350];

/**
 * Six colours for diagrams and charts, led by the design's accent. Each next
 * colour is the one that stands furthest from those before it under every
 * kind of vision measured. With a grey accent the piece prints in one ink and
 * the set is a scale of it.
 */
export function figurePalette(
  accent: string,
  paper: string,
  count = 6,
): string[] {
  const dark = isDark(paper);
  if (isGrey(accent)) {
    const { h, c } = oklch(accent);
    // From full ink to the lightest step that still shows on this paper.
    const [from, to] = dark ? [0.9, 0.45] : [0.27, 0.72];
    return Array.from({ length: count }, (_, index) =>
      fromOklch({ l: from + ((to - from) * index) / (count - 1), c, h }),
    );
  }
  const [low, high] = dark ? FIGURE_LIMITS.dark : FIGURE_LIMITS.light;
  const own = oklch(accent);
  const chroma = Math.min(0.15, Math.max(0.105, own.c));
  const fits = (hex: string) => {
    const { l, c } = oklch(hex);
    return (
      l >= low &&
      l <= high &&
      c >= FIGURE_LIMITS.chroma &&
      contrastRatio(hex, paper) >= FIGURE_LIMITS.contrast
    );
  };
  const lead = fits(accent)
    ? accent
    : [...steps(low + 0.01, high - 0.01, 0.01)]
        .map((l) => fromOklch({ l, c: Math.max(0.11, own.c), h: own.h }))
        .filter(fits)
        .sort((a, b) => apart(a, accent) - apart(b, accent))[0];
  const chosen = [lead ?? accent];
  const near = (a: number, b: number) =>
    Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
  const open = HUES.filter((hue) => near(hue, own.h) > 18);
  const candidates = open.flatMap((hue) =>
    [...steps(low + 0.02, high - 0.02, 0.05)].flatMap((l) =>
      [chroma, 0.105]
        .map((c) => fromOklch({ l, c, h: hue }))
        .filter(fits)
        .map((hex) => ({ hex, hue })),
    ),
  );
  const distance = (a: string, b: string) =>
    Math.min(
      apart(a, b, "protan") / FIGURE_LIMITS.colourBlind,
      apart(a, b, "deutan") / FIGURE_LIMITS.colourBlind,
      apart(a, b) / FIGURE_LIMITS.sighted,
    );
  const used = new Set<number>();
  while (chosen.length < count) {
    let best: { hex: string; hue: number } | undefined;
    let score = -Infinity;
    for (const candidate of candidates) {
      if (used.has(candidate.hue)) continue;
      const beside = distance(candidate.hex, chosen[chosen.length - 1]);
      const others = Math.min(
        ...chosen.map((hex) => distance(candidate.hex, hex)),
      );
      // Neighbours must part; the rest should. Past twice the limit more
      // distance buys nothing, so the closest pair decides.
      const value = Math.min(beside, 2) + 2 * Math.min(others, 1.6);
      if (value > score) [best, score] = [candidate, value];
    }
    if (!best) break;
    used.add(best.hue);
    chosen.push(best.hex);
  }
  return chosen;
}

function* steps(from: number, to: number, by: number) {
  for (let value = from; value <= to + 1e-9; value += by) yield value;
}

/* ── Inks for code ─────────────────────────────────────────────────────── */

export interface CodeInks {
  ground: string;
  ink: string;
  comment: string;
  keyword: string;
  string: string;
  number: string;
  name: string;
  /** Behind a line the writer marked. */
  marked: string;
  /** One ink only: words are told apart by weight instead of colour. */
  plain: boolean;
}

export function codeInks(
  colour: {
    paper: string;
    ink: string;
    secondary: string;
    accent: string;
    tint: string;
    figures: readonly string[];
  },
  kind: "dark" | "tint" | "none",
): CodeInks {
  const ground =
    kind === "dark"
      ? isDark(colour.ink)
        ? colour.ink
        : "#1f1b16"
      : kind === "tint"
        ? mix(colour.paper, colour.tint, 0.42)
        : colour.paper;
  const ink =
    kind === "dark" ? mix(colour.paper, colour.ink, 0.04) : colour.ink;
  const [, strings = colour.accent, numbers = strings, names = numbers] =
    colour.figures;
  const plain = colour.figures.every(isGrey);
  const comment = legible(
    kind === "dark" ? mix(ground, ink, 0.55) : colour.secondary,
    ground,
  );
  const of = (hex: string) => (plain ? ink : legible(hex, ground));
  return {
    ground,
    ink,
    comment,
    keyword: of(colour.accent),
    string: of(strings),
    number: of(numbers),
    name: of(names),
    marked: mix(ground, plain ? ink : "#e8c547", plain ? 0.12 : 0.35),
    plain,
  };
}
