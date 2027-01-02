/** What the sun falls on, and in whose eyes it is. */
import {
  add,
  bearing,
  distance,
  heading,
  RAD,
  scale,
  turnBetween,
  type Box,
} from "./geometry";
import { firstStop, onWall, type BuiltSet, type Place3 } from "./build";
import type { Point, SetPlace } from "./model";
import { skyLight, type Sun } from "./sun";

/** The sun's heading on the sheet, given which way north is. */
export const sunHeading = (place: Pick<SetPlace, "north">, sun: Sun): number =>
  place.north + sun.azimuth;

function towardSun(
  from: Place3,
  toward: number,
  altitude: number,
  metres: number,
): Place3 {
  const flat = Math.cos(altitude * RAD) * metres;
  return {
    ...add(from, scale(heading(toward), flat)),
    z: from.z + Math.sin(altitude * RAD) * metres,
  };
}

/** Does the sun reach this spot, or is there a roof, a wall or a tree in the way? */
export function sunlit(
  set: BuiltSet,
  toward: number,
  altitude: number,
  at: Place3,
  ignore?: ReadonlySet<string>,
): boolean {
  if (altitude <= 0.2) return false;
  const { roof } = set.plan;
  if (roof !== null && at.z < roof && set.indoors(at)) {
    const metres = (roof - at.z) / Math.sin(altitude * RAD);
    // Under a ceiling the light has to have come in before it got that high.
    if (metres < 400 && set.indoors(towardSun(at, toward, altitude, metres)))
      return false;
  }
  return !firstStop(
    set.solids,
    at,
    towardSun(at, toward, altitude, 400),
    ignore,
  );
}

export type SunOnFace =
  | "in their eyes"
  | "on their face"
  | "from the left"
  | "from the right"
  | "behind them";

/** How the sun strikes somebody, or null when it does not reach them. */
export function sunOn(
  set: BuiltSet,
  person: string,
  toward: number,
  altitude: number,
): SunOnFace | null {
  const body = set.bodies.get(person);
  if (!body || !sunlit(set, toward, altitude, body.eye, new Set([person])))
    return null;
  const turn = turnBetween(body.facing, toward);
  const off = Math.abs(turn);
  if (off <= 32 && altitude <= 32) return "in their eyes";
  if (off <= 55) return "on their face";
  if (off >= 125) return "behind them";
  return turn > 0 ? "from the right" : "from the left";
}

/**
 * Seen against the light: the sun or a bright window is behind them, so the
 * other sees a shape and not a face.
 */
export function againstLight(
  set: BuiltSet,
  viewer: string,
  target: string,
  toward: number,
  sun: Sun,
): string | null {
  const from = set.bodies.get(viewer);
  const to = set.bodies.get(target);
  if (!from || !to || skyLight(sun.altitude) === "night") return null;
  const line = bearing(from.at, to.at);
  if (
    sun.altitude < 25 &&
    Math.abs(turnBetween(line, toward)) < 12 &&
    sunlit(set, toward, sun.altitude, to.eye, new Set([target, viewer]))
  )
    return "sun";
  if (sun.altitude < -3 || !set.indoors(from.at) || !set.indoors(to.at))
    return null;
  const beyond = add(to.at, scale(heading(line), 14));
  for (const opening of set.plan.openings) {
    const foot = set.feet.get(opening.wall);
    if (!foot || opening.kind === "gap") continue;
    if (
      opening.kind === "door" &&
      (set.staging.leaves[opening.id] ?? opening.leaf) !== "open"
    )
      continue;
    const at = onWall(foot, opening.at);
    const off = Math.abs(turnBetween(line, bearing(from.at, at)));
    const wide = Math.atan2(opening.width / 2, distance(from.at, at)) / RAD;
    if (off > wide || distance(from.at, at) <= distance(from.at, to.at))
      continue;
    const out = add(at, scale(heading(line), 0.6));
    if (set.indoors(out)) continue;
    if (distance(to.at, at) > distance(to.at, beyond)) continue;
    const eye = {
      ...at,
      z: Math.min(opening.head - 0.2, Math.max(opening.sill + 0.2, 1.5)),
    };
    if (
      !firstStop(set.solids, to.eye, eye, new Set([target, viewer, opening.id]))
    )
      return opening.id;
  }
  return null;
}

/** Pencil strokes over the ground wherever a test holds. */
export function hatch(
  box: Box,
  degrees: number,
  spacing: number,
  step: number,
  test: (at: Point) => boolean,
): [Point, Point][] {
  const along = heading(degrees);
  const across = heading(degrees + 90);
  const middle = { x: (box.x0 + box.x1) / 2, y: (box.y0 + box.y1) / 2 };
  const reach = Math.hypot(box.x1 - box.x0, box.y1 - box.y0) / 2;
  const strokes: [Point, Point][] = [];
  const inside = (p: Point) =>
    p.x >= box.x0 && p.x <= box.x1 && p.y >= box.y0 && p.y <= box.y1;
  for (let off = -reach; off <= reach; off += spacing) {
    const base = add(middle, scale(across, off));
    let start: Point | null = null;
    let last: Point | null = null;
    for (let t = -reach; t <= reach + step; t += step) {
      const at = add(base, scale(along, t));
      const on = t <= reach && inside(at) && test(at);
      if (on) {
        start ??= at;
        last = at;
      } else if (start && last) {
        if (distance(start, last) >= step * 0.9) strokes.push([start, last]);
        start = last = null;
      }
    }
  }
  return strokes;
}
