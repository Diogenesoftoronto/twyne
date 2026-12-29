/** The shortest way round the furniture, and how long it takes. */
import {
  add,
  bearing,
  contains,
  crossing,
  distance,
  ellipse,
  grow,
  mix,
  nearestOn,
  rightOf,
  scale,
  sub,
  unit,
} from "./geometry";
import { middleOf, onWall, outlineOf, type BuiltSet } from "./build";
import type { Point } from "./model";
import { footprint, isRound, KINDS, partsOf } from "./pieces";

/** Metres a second. */
export const PACE = { stroll: 0.9, walk: 1.35, hurry: 1.9, run: 3.6 } as const;
export type Pace = keyof typeof PACE;

/** Opening a shut door and going through it. */
export const DOOR_SECONDS = 1.5;
const BODY = 0.2;

export interface Route {
  points: Point[];
  metres: number;
  /** Shut doors on the way. */
  doors: string[];
}

export const stepLength = (height = 1.7): number => height * 0.43;
export const stepsIn = (metres: number, height = 1.7): number =>
  Math.max(metres < 0.2 ? 0 : 1, Math.round(metres / stepLength(height)));

export const walkSeconds = (route: Route, pace: Pace = "walk"): number =>
  route.metres / PACE[pace] + route.doors.length * DOOR_SECONDS;

const ways = new WeakMap<BuiltSet, { blocks: Point[][]; corners: Point[] }>();

function ground(set: BuiltSet): { blocks: Point[][]; corners: Point[] } {
  const known = ways.get(set);
  if (known) return known;
  const raw: Point[][] = [];
  for (const block of set.solids)
    if (block.of === "wall" && block.low < 1.6 && block.high > 0.25)
      raw.push(block.outline);
  for (const piece of set.plan.pieces) {
    const kind = KINDS[piece.kind];
    if (kind.floor || kind.flat || kind.small || piece.base > 1.6) continue;
    if (piece.kind === "tree") raw.push(partsOf(piece)[0].outline);
    else if (kind.wet || piece.base + piece.h > 0.25)
      raw.push(
        isRound(piece)
          ? ellipse(piece.at, piece.w * 1.08, piece.d * 1.08, piece.turn, 8)
          : footprint(piece),
      );
  }
  const blocks = raw.map((outline) => grow(outline, BODY));
  const corners = raw
    .flatMap((outline) => grow(outline, BODY + 0.01))
    .filter((corner) => !blocks.some((block) => contains(block, corner)));
  const found = { blocks, corners };
  ways.set(set, found);
  return found;
}

/** Off whatever they are leaning on, sitting in or standing against. */
function stepOff(point: Point, blocks: Point[][], corners: Point[]): Point {
  let at = point;
  for (let tries = 0; tries < 6; tries++) {
    const inside = blocks.find((block) => contains(block, at));
    if (!inside) return at;
    const edges = inside.map((p, i) =>
      nearestOn(at, p, inside[(i + 1) % inside.length]),
    );
    const nearest = edges.sort((p, q) => p.distance - q.distance)[0];
    const out = unit(sub(nearest.at, at));
    at = add(nearest.at, scale(out, 0.012));
  }
  return (
    [...corners].sort((p, q) => distance(p, point) - distance(q, point))[0] ??
    point
  );
}

function doorsOn(set: BuiltSet, points: Point[]): string[] {
  return set.plan.openings
    .filter(
      (opening) =>
        opening.kind === "door" &&
        (set.staging.leaves[opening.id] ?? opening.leaf) === "shut",
    )
    .filter((opening) => {
      const outline = outlineOf(set, opening.id);
      return (
        outline &&
        points.some((p, i) => i > 0 && crossing(points[i - 1], p, outline))
      );
    })
    .map((opening) => opening.id);
}

/** Null when there is no way through. */
export function route(set: BuiltSet, from: Point, to: Point): Route | null {
  const { blocks, corners } = ground(set);
  const start = stepOff(from, blocks, corners);
  const goal = stepOff(to, blocks, corners);
  const clear = (p: Point, q: Point) =>
    !blocks.some((block) => crossing(p, q, block));
  const finish = (middle: Point[]): Route => {
    const points = [from, ...middle, to].filter(
      (p, i, all) => i === 0 || distance(p, all[i - 1]) > 1e-3,
    );
    return {
      points,
      metres: points.reduce(
        (sum, p, i) => (i ? sum + distance(points[i - 1], p) : 0),
        0,
      ),
      doors: doorsOn(set, points),
    };
  };
  if (clear(start, goal)) return finish([start, goal]);
  const nodes = [start, goal, ...corners];
  const cost = nodes.map(() => Infinity);
  const back = nodes.map(() => -1);
  const done = new Uint8Array(nodes.length);
  cost[0] = 0;
  for (;;) {
    let at = -1;
    let best = Infinity;
    for (let i = 0; i < nodes.length; i++) {
      const guess = cost[i] + distance(nodes[i], goal);
      if (!done[i] && guess < best) [at, best] = [i, guess];
    }
    if (at < 0) return null;
    if (at === 1) break;
    done[at] = 1;
    for (let i = 1; i < nodes.length; i++) {
      if (done[i]) continue;
      const total = cost[at] + distance(nodes[at], nodes[i]);
      if (total + 1e-9 < cost[i] && clear(nodes[at], nodes[i])) {
        cost[i] = total;
        back[i] = at;
      }
    }
  }
  const middle: Point[] = [];
  for (let at = 1; at >= 0; at = back[at]) middle.unshift(nodes[at]);
  return finish(middle);
}

/** To within reach of a person, a thing or a door. */
export function routeTo(set: BuiltSet, from: Point, id: string): Route | null {
  const body = set.bodies.get(id);
  if (body) return shorten(set, route(set, from, body.at), 0.6);
  const opening = set.plan.openings.find((item) => item.id === id);
  const foot = opening && set.feet.get(opening.wall);
  const { blocks } = ground(set);
  let spots: Point[];
  if (opening && foot) {
    const off = scale(rightOf(foot.along), foot.wall.thick / 2 + BODY + 0.05);
    const on = onWall(foot, opening.at);
    spots = [add(on, off), sub(on, off)];
  } else {
    const outline = outlineOf(set, id);
    const middle = middleOf(set, id);
    if (!outline || !middle) return null;
    const edge = grow(outline, BODY + 0.03);
    spots = edge.map((p, i) => mix(p, edge[(i + 1) % edge.length], 0.5));
  }
  const near = spots
    .filter((spot) => !blocks.some((block) => contains(block, spot)))
    .sort((p, q) => distance(p, from) - distance(q, from))
    .slice(0, 5);
  return near
    .flatMap((spot) => route(set, from, spot) ?? [])
    .reduce<Route | null>(
      (best, way) => (!best || way.metres < best.metres ? way : best),
      null,
    );
}

function shorten(set: BuiltSet, way: Route | null, by: number): Route | null {
  if (!way) return null;
  const points = [...way.points];
  let left = by;
  while (points.length > 1) {
    const [last, before] = [
      points[points.length - 1],
      points[points.length - 2],
    ];
    const part = distance(last, before);
    if (part > left) {
      points[points.length - 1] = mix(last, before, left / part);
      break;
    }
    left -= part;
    points.pop();
  }
  return {
    points,
    metres: Math.max(0, way.metres - by),
    doors: doorsOn(set, points),
  };
}

/** The way somebody went between two marks, and which way it set off. */
export function moveBetween(
  set: BuiltSet,
  from: Point,
  to: Point,
): (Route & { heading: number }) | null {
  if (distance(from, to) < 0.05) return null;
  const way = route(set, from, to);
  return way && { ...way, heading: bearing(way.points[0], way.points[1]) };
}
