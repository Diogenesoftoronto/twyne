/**
 * The set: a place a scene happens in, drawn to scale.
 *
 * Everything the room, the slip and the read API say about a scene is worked
 * out from these few records, so they are kept small and in plain units:
 * metres on the sheet (x runs right, y runs down), degrees clockwise, and
 * minutes after midnight.
 *
 *   place   walls, doors, furniture, which way is north, where on the earth.
 *           Kept once per piece and used again by every scene set there.
 *   state   the same place at another time: after the fire, with the bed gone.
 *           Only what differs is kept, and each state builds on the one before.
 *   scene   a stretch of the manuscript played in one place at one hour.
 *   moment  a sentence from which something is different: somebody moves, a
 *           door is shut, a lamp goes out. It holds until a later moment.
 */

export interface Point {
  x: number;
  y: number;
}

/** Words on the page, with enough around them to find them again after edits. */
export interface PageWords {
  folioId: string;
  quote: string;
  before?: string;
  after?: string;
}

export type Leaf = "open" | "ajar" | "shut";

export interface SetWall {
  id: string;
  a: Point;
  b: Point;
  thick: number;
  height: number;
  words: PageWords[];
}

export type OpeningKind = "door" | "window" | "gap";

export interface SetOpening {
  id: string;
  wall: string;
  kind: OpeningKind;
  name: string;
  /** Metres along the wall from `a` to the middle of the opening. */
  at: number;
  width: number;
  /** Its bottom and top, above the floor. */
  sill: number;
  head: number;
  leaf: Leaf;
  /** Which end of the opening carries the hinges, seen from `a` to `b`. */
  hinge: "a" | "b";
  /** Which side of the wall it swings to: 1 is the right hand, from `a` to `b`. */
  side: 1 | -1;
  words: PageWords[];
}

export type PieceKind =
  | "table"
  | "desk"
  | "counter"
  | "chair"
  | "stool"
  | "sofa"
  | "bench"
  | "bed"
  | "shelf"
  | "chest"
  | "hearth"
  | "lamp"
  | "pillar"
  | "stairs"
  | "platform"
  | "screen"
  | "mirror"
  | "sink"
  | "bath"
  | "piano"
  | "statue"
  | "well"
  | "tree"
  | "hedge"
  | "water"
  | "rug"
  | "car"
  | "boat"
  | "thing";

export interface SetPiece {
  id: string;
  kind: PieceKind;
  name: string;
  /** The middle of its footprint. */
  at: Point;
  turn: number;
  w: number;
  d: number;
  h: number;
  /** How far off the floor it stands: a lamp on a table. */
  base: number;
  /** Lamps and fires only. */
  lit?: boolean;
  words: PageWords[];
}

export interface SetPlan {
  walls: SetWall[];
  openings: SetOpening[];
  pieces: SetPiece[];
  /** The ceiling, in metres, or null when the place is open to the sky. */
  roof: number | null;
}

/** What differs in one state from the state before it. */
export interface PlanChange {
  gone: string[];
  walls: SetWall[];
  openings: SetOpening[];
  pieces: SetPiece[];
  roof?: number | null;
}

export interface SetPlaceState {
  id: string;
  name: string;
  change: PlanChange;
}

export interface SetSky {
  latitude: number;
  /** With a longitude and a time zone the hour is the clock's, not the sun's. */
  longitude?: number;
  zone?: string;
  town?: string;
}

export interface SetPlace {
  id: string;
  /** The place's entry in the shared list of names, when it has one. */
  nameId?: string;
  name: string;
  base: SetPlan;
  states: SetPlaceState[];
  /** Degrees clockwise from the top of the sheet to north. */
  north: number;
  sky: SetSky;
  /** Where it stands among the piece's other places, in metres. */
  ground?: Point;
  updatedAt: number;
}

/** A way between two places, when the writer or the page says how long it is. */
export interface SetWay {
  id: string;
  from: string;
  to: string;
  metres?: number;
  minutes?: number;
  words: PageWords[];
}

export type Pronoun = "she" | "he" | "they" | "it" | "I";

export interface SetPerson {
  /** The person's entry in the shared list of names. */
  id: string;
  height: number;
  says?: Pronoun;
}

export type Pose = "standing" | "sitting" | "kneeling" | "lying";

export interface SetMark {
  at: Point;
  facing: number;
  pose: Pose;
  /** Sitting on the floor itself, not on a seat nobody has drawn. */
  low?: boolean;
}

export interface SetMoment {
  id: string;
  words: PageWords;
  /** A person's mark from here on, or null when they leave. */
  marks: Record<string, SetMark | null>;
  leaves?: Record<string, Leaf>;
  lamps?: Record<string, boolean>;
  clock?: number;
}

export type Noise = "still" | "room" | "busy" | "street" | "storm";

export interface SetDay {
  month: number;
  day: number;
  year?: number;
}

export interface SetScene {
  id: string;
  folioId: string;
  placeId: string | null;
  /** Null is the place as first drawn. */
  stateId: string | null;
  /** The words the scene opens on, to find its stretch again. */
  opening: PageWords;
  order: number;
  day: SetDay;
  clock: number;
  noise: Noise;
  moments: SetMoment[];
  /** Readings the writer has looked at and chosen to leave. */
  left: string[];
  ideas: SetIdea[];
  updatedAt: number;
}

export type SetSense =
  | "light"
  | "sound"
  | "smell"
  | "touch"
  | "movement"
  | "place"
  | "time"
  | "tension";

/** The writer's own addition: never on the page, and never shown as if it were. */
export interface SetIdea {
  id: string;
  sense: SetSense;
  text: string;
}

export const DOOR = { width: 0.85, sill: 0, head: 2.05 };
export const WINDOW = { width: 1.1, sill: 0.9, head: 2.1 };
export const WALL = { thick: 0.16, height: 2.7 };
export const PERSON_HEIGHT = 1.7;

export function newId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().slice(0, 12)}`;
}

export function emptyPlan(roof: number | null = WALL.height): SetPlan {
  return { walls: [], openings: [], pieces: [], roof };
}

export function newPlace(name: string, now = Date.now()): SetPlace {
  return {
    id: newId("place"),
    name,
    base: emptyPlan(),
    states: [],
    north: 0,
    sky: {
      latitude: 51.5,
      longitude: -0.13,
      zone: "Europe/London",
      town: "London",
    },
    updatedAt: now,
  };
}

export function newWall(
  a: Point,
  b: Point,
  over: Partial<SetWall> = {},
): SetWall {
  return { id: newId("wall"), a, b, ...WALL, words: [], ...over };
}

/** Four walls from two opposite corners, drawn clockwise from the top left. */
export function newRoom(from: Point, to: Point): SetWall[] {
  const [left, right] = [Math.min(from.x, to.x), Math.max(from.x, to.x)];
  const [top, bottom] = [Math.min(from.y, to.y), Math.max(from.y, to.y)];
  const corner = [
    { x: left, y: top },
    { x: right, y: top },
    { x: right, y: bottom },
    { x: left, y: bottom },
  ];
  return corner.map((a, i) => newWall(a, corner[(i + 1) % 4]));
}

export function newOpening(
  kind: OpeningKind,
  wall: SetWall,
  at: number,
  over: Partial<SetOpening> = {},
): SetOpening {
  const size = kind === "window" ? WINDOW : DOOR;
  return {
    id: newId(kind),
    wall: wall.id,
    kind,
    name: kind === "gap" ? "opening" : kind,
    at,
    ...size,
    head: Math.min(kind === "gap" ? wall.height : size.head, wall.height),
    leaf: kind === "gap" ? "open" : "shut",
    hinge: "a",
    side: 1,
    words: [],
    ...over,
  };
}

/* ── States ─────────────────────────────────────────────────────── */

function overlay<T extends { id: string }>(
  items: T[],
  gone: Set<string>,
  changed: T[],
): T[] {
  const next = new Map(changed.map((item) => [item.id, item]));
  const kept = items.flatMap((item) => {
    if (gone.has(item.id)) return [];
    const replacement = next.get(item.id);
    next.delete(item.id);
    return [replacement ?? item];
  });
  return [...kept, ...next.values()];
}

export function applyChange(plan: SetPlan, change: PlanChange): SetPlan {
  const gone = new Set(change.gone);
  const walls = overlay(plan.walls, gone, change.walls);
  const standing = new Set(walls.map((wall) => wall.id));
  return {
    walls,
    // An opening goes with its wall.
    openings: overlay(plan.openings, gone, change.openings).filter((opening) =>
      standing.has(opening.wall),
    ),
    pieces: overlay(plan.pieces, gone, change.pieces),
    roof: change.roof === undefined ? plan.roof : change.roof,
  };
}

function differing<T extends { id: string }>(before: T[], after: T[]): T[] {
  const old = new Map(before.map((item) => [item.id, JSON.stringify(item)]));
  return after.filter((item) => old.get(item.id) !== JSON.stringify(item));
}

export function planChange(before: SetPlan, after: SetPlan): PlanChange {
  const ids = (plan: SetPlan) =>
    [...plan.walls, ...plan.openings, ...plan.pieces].map((item) => item.id);
  const left = new Set(ids(after));
  return {
    gone: ids(before).filter((id) => !left.has(id)),
    walls: differing(before.walls, after.walls),
    openings: differing(before.openings, after.openings),
    pieces: differing(before.pieces, after.pieces),
    ...(before.roof === after.roof ? {} : { roof: after.roof }),
  };
}

/** The plan as it stands in one state; null or an unknown id is the first drawing. */
export function planIn(place: SetPlace, stateId: string | null): SetPlan {
  const upTo = place.states.findIndex((state) => state.id === stateId);
  return place.states
    .slice(0, upTo + 1)
    .reduce((plan, state) => applyChange(plan, state.change), place.base);
}

/** Put an edited plan back. An edit to the first drawing shows in every later state. */
export function withPlan(
  place: SetPlace,
  stateId: string | null,
  plan: SetPlan,
  now = Date.now(),
): SetPlace {
  const at = place.states.findIndex((state) => state.id === stateId);
  if (at < 0) return { ...place, base: plan, updatedAt: now };
  const before = planIn(place, place.states[at - 1]?.id ?? null);
  return {
    ...place,
    states: place.states.map((state, i) =>
      i === at ? { ...state, change: planChange(before, plan) } : state,
    ),
    updatedAt: now,
  };
}

export function removeFromPlan(plan: SetPlan, id: string): SetPlan {
  return {
    ...plan,
    walls: plan.walls.filter((wall) => wall.id !== id),
    openings: plan.openings.filter(
      (opening) => opening.id !== id && opening.wall !== id,
    ),
    pieces: plan.pieces.filter((piece) => piece.id !== id),
  };
}

/* ── Reading saved records ──────────────────────────────────────── */

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const words = (value: unknown, fallback = ""): string =>
  typeof value === "string" ? value : fallback;
const number = (value: unknown, fallback: number, low = -1e6, high = 1e6) =>
  typeof value === "number" && Number.isFinite(value)
    ? Math.max(low, Math.min(high, value))
    : fallback;
const oneOf = <T extends string>(
  value: unknown,
  options: readonly T[],
  fallback: T,
): T => (options.includes(value as T) ? (value as T) : fallback);

function readPoint(value: unknown): Point | null {
  const at = record(value);
  return Number.isFinite(at.x) && Number.isFinite(at.y)
    ? { x: number(at.x, 0, -5e4, 5e4), y: number(at.y, 0, -5e4, 5e4) }
    : null;
}

export function readWords(value: unknown): PageWords | null {
  const from = record(value);
  const quote = words(from.quote).trim();
  if (!quote || typeof from.folioId !== "string") return null;
  return {
    folioId: from.folioId,
    quote,
    ...(from.before ? { before: words(from.before) } : {}),
    ...(from.after ? { after: words(from.after) } : {}),
  };
}

const readAllWords = (value: unknown) =>
  list(value).flatMap((entry) => readWords(entry) ?? []);

const LEAVES = ["open", "ajar", "shut"] as const;
export const PIECE_KINDS: readonly PieceKind[] = [
  "table",
  "desk",
  "counter",
  "chair",
  "stool",
  "sofa",
  "bench",
  "bed",
  "shelf",
  "chest",
  "hearth",
  "lamp",
  "pillar",
  "stairs",
  "platform",
  "screen",
  "mirror",
  "sink",
  "bath",
  "piano",
  "statue",
  "well",
  "tree",
  "hedge",
  "water",
  "rug",
  "car",
  "boat",
  "thing",
];

function readWall(value: unknown): SetWall | null {
  const from = record(value);
  const a = readPoint(from.a);
  const b = readPoint(from.b);
  if (!a || !b || typeof from.id !== "string") return null;
  return {
    id: from.id,
    a,
    b,
    thick: number(from.thick, WALL.thick, 0.02, 3),
    height: number(from.height, WALL.height, 0.1, 60),
    words: readAllWords(from.words),
  };
}

function readOpening(value: unknown): SetOpening | null {
  const from = record(value);
  if (typeof from.id !== "string" || typeof from.wall !== "string") return null;
  const kind = oneOf(from.kind, ["door", "window", "gap"] as const, "door");
  const size = kind === "window" ? WINDOW : DOOR;
  const sill = number(from.sill, size.sill, 0, 50);
  return {
    id: from.id,
    wall: from.wall,
    kind,
    name: words(from.name, kind),
    at: number(from.at, 0),
    width: number(from.width, size.width, 0.1, 40),
    sill,
    head: Math.max(sill + 0.1, number(from.head, size.head, 0.1, 60)),
    leaf: oneOf(from.leaf, LEAVES, "shut"),
    hinge: oneOf(from.hinge, ["a", "b"] as const, "a"),
    side: from.side === -1 ? -1 : 1,
    words: readAllWords(from.words),
  };
}

function readPiece(value: unknown): SetPiece | null {
  const from = record(value);
  const at = readPoint(from.at);
  if (!at || typeof from.id !== "string") return null;
  return {
    id: from.id,
    kind: oneOf(from.kind, PIECE_KINDS, "thing"),
    name: words(from.name, "thing"),
    at,
    turn: number(from.turn, 0),
    w: number(from.w, 0.5, 0.02, 400),
    d: number(from.d, 0.5, 0.02, 400),
    h: number(from.h, 0.5, 0, 100),
    base: number(from.base, 0, 0, 100),
    ...(typeof from.lit === "boolean" ? { lit: from.lit } : {}),
    words: readAllWords(from.words),
  };
}

function readRoof(value: unknown): number | null {
  return value === null ? null : number(value, WALL.height, 0.5, 100);
}

export function readPlan(value: unknown): SetPlan {
  const from = record(value);
  const walls = list(from.walls).flatMap((wall) => readWall(wall) ?? []);
  const standing = new Set(walls.map((wall) => wall.id));
  return {
    walls,
    openings: list(from.openings)
      .flatMap((opening) => readOpening(opening) ?? [])
      .filter((opening) => standing.has(opening.wall)),
    pieces: list(from.pieces).flatMap((piece) => readPiece(piece) ?? []),
    roof: "roof" in from ? readRoof(from.roof) : WALL.height,
  };
}

function readChange(value: unknown): PlanChange {
  const from = record(value);
  return {
    gone: list(from.gone).filter((id): id is string => typeof id === "string"),
    walls: list(from.walls).flatMap((wall) => readWall(wall) ?? []),
    openings: list(from.openings).flatMap((o) => readOpening(o) ?? []),
    pieces: list(from.pieces).flatMap((piece) => readPiece(piece) ?? []),
    ...("roof" in from ? { roof: readRoof(from.roof) } : {}),
  };
}

export function readPlace(value: unknown): SetPlace | null {
  const from = record(value);
  if (typeof from.id !== "string") return null;
  const sky = record(from.sky);
  const ground = readPoint(from.ground);
  return {
    id: from.id,
    ...(typeof from.nameId === "string" ? { nameId: from.nameId } : {}),
    name: words(from.name).trim() || "Unnamed place",
    base: readPlan(from.base),
    states: list(from.states).flatMap((entry) => {
      const state = record(entry);
      return typeof state.id === "string"
        ? [
            {
              id: state.id,
              name: words(state.name, "Later"),
              change: readChange(state.change),
            },
          ]
        : [];
    }),
    north: number(from.north, 0),
    sky: {
      latitude: number(sky.latitude, 51.5, -89.9, 89.9),
      ...(typeof sky.longitude === "number"
        ? { longitude: number(sky.longitude, 0, -180, 180) }
        : {}),
      ...(typeof sky.zone === "string" ? { zone: sky.zone } : {}),
      ...(typeof sky.town === "string" ? { town: sky.town } : {}),
    },
    ...(ground ? { ground } : {}),
    updatedAt: number(from.updatedAt, 0, 0, Number.MAX_SAFE_INTEGER),
  };
}

export function readWay(value: unknown): SetWay | null {
  const from = record(value);
  if (
    typeof from.id !== "string" ||
    typeof from.from !== "string" ||
    typeof from.to !== "string"
  )
    return null;
  return {
    id: from.id,
    from: from.from,
    to: from.to,
    ...(typeof from.metres === "number"
      ? { metres: number(from.metres, 0, 0, 1e8) }
      : {}),
    ...(typeof from.minutes === "number"
      ? { minutes: number(from.minutes, 0, 0, 1e6) }
      : {}),
    words: readAllWords(from.words),
  };
}

export function readPerson(value: unknown): SetPerson | null {
  const from = record(value);
  if (typeof from.id !== "string") return null;
  const says = ["she", "he", "they", "it", "I"] as const;
  return {
    id: from.id,
    height: number(from.height, PERSON_HEIGHT, 0.4, 3),
    ...(says.includes(from.says as Pronoun)
      ? { says: from.says as Pronoun }
      : {}),
  };
}

export function readMark(value: unknown): SetMark | null {
  const from = record(value);
  const at = readPoint(from.at);
  return (
    at && {
      at,
      facing: number(from.facing, 0),
      pose: oneOf(
        from.pose,
        ["standing", "sitting", "kneeling", "lying"] as const,
        "standing",
      ),
      ...(from.low === true ? { low: true } : {}),
    }
  );
}

function readMoment(value: unknown): SetMoment | null {
  const from = record(value);
  const at = readWords(from.words);
  if (!at || typeof from.id !== "string") return null;
  const marks: SetMoment["marks"] = {};
  for (const [id, mark] of Object.entries(record(from.marks))) {
    const read = mark === null ? null : readMark(mark);
    if (mark === null || read) marks[id] = read;
  }
  const leaves = Object.entries(record(from.leaves)).filter(
    (entry): entry is [string, Leaf] => LEAVES.includes(entry[1] as Leaf),
  );
  const lamps = Object.entries(record(from.lamps)).filter(
    (entry): entry is [string, boolean] => typeof entry[1] === "boolean",
  );
  return {
    id: from.id,
    words: at,
    marks,
    ...(leaves.length ? { leaves: Object.fromEntries(leaves) } : {}),
    ...(lamps.length ? { lamps: Object.fromEntries(lamps) } : {}),
    ...(typeof from.clock === "number"
      ? { clock: number(from.clock, 0, 0, 1440) }
      : {}),
  };
}

export const SENSES: readonly SetSense[] = [
  "light",
  "sound",
  "smell",
  "touch",
  "movement",
  "place",
  "time",
  "tension",
];

export function readDay(value: unknown): SetDay {
  const day = record(value);
  return {
    month: Math.round(number(day.month, 6, 1, 12)),
    day: Math.round(number(day.day, 21, 1, 31)),
    ...(typeof day.year === "number"
      ? { year: Math.round(number(day.year, 2000, -4000, 9999)) }
      : {}),
  };
}

export function readScene(value: unknown): SetScene | null {
  const from = record(value);
  const opening = readWords(from.opening);
  if (
    !opening ||
    typeof from.id !== "string" ||
    typeof from.folioId !== "string"
  )
    return null;
  return {
    id: from.id,
    folioId: from.folioId,
    placeId: typeof from.placeId === "string" ? from.placeId : null,
    stateId: typeof from.stateId === "string" ? from.stateId : null,
    opening,
    order: number(from.order, 0, 0, 1e6),
    day: readDay(from.day),
    clock: number(from.clock, 12 * 60, 0, 1440),
    noise: oneOf(
      from.noise,
      ["still", "room", "busy", "street", "storm"] as const,
      "room",
    ),
    moments: list(from.moments).flatMap((m) => readMoment(m) ?? []),
    left: list(from.left).filter(
      (key): key is string => typeof key === "string",
    ),
    ideas: list(from.ideas).flatMap((entry) => {
      const idea = record(entry);
      const text = words(idea.text).trim();
      return text && typeof idea.id === "string"
        ? [{ id: idea.id, sense: oneOf(idea.sense, SENSES, "place"), text }]
        : [];
    }),
    updatedAt: number(from.updatedAt, 0, 0, Number.MAX_SAFE_INTEGER),
  };
}
