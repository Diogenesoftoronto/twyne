/** What can be seen from where, and what is in the way. */
import {
  add,
  bearing,
  centre,
  cross,
  distance,
  dot,
  heading,
  mix,
  rightOf,
  rotate,
  scale,
  sub,
  turnBetween,
  unit,
} from "./geometry";
import {
  firstStop,
  outlineOf,
  type BodyPart,
  type BuiltSet,
  type Place3,
  type Stop,
} from "./build";
import type { Point, SetPiece } from "./model";
import { flameOf } from "./pieces";

/** Without moving the head; past `edge` they would have to turn round. */
export const FIELD = { ahead: 60, edge: 100 };

export type Field = "ahead" | "edge" | "behind";
export type Side = "ahead" | "left" | "right" | "behind";

export interface Look {
  viewer: string;
  target: string;
  /** Straight from the eyes, wherever the head is turned. */
  clear: "all" | "part" | "none";
  /** People only: which of their parts show. */
  shows: BodyPart[];
  /** What stops the line, when something does. */
  stop: Stop | null;
  from: Place3;
  to: Place3;
  metres: number;
  /**
   * How far they would turn from where they face, to the mirror when it is only
   * seen there: right is positive.
   */
  turn: number;
  field: Field;
  side: Side;
  /** Seen only by way of this mirror, and the spot on the glass. */
  mirror?: { id: string; at: Place3 };
}

export function sideOf(turn: number): Side {
  const off = Math.abs(turn);
  return off <= 35
    ? "ahead"
    : off >= 145
      ? "behind"
      : turn > 0
        ? "right"
        : "left";
}

export function fieldOf(turn: number): Field {
  const off = Math.abs(turn);
  return off <= FIELD.ahead ? "ahead" : off <= FIELD.edge ? "edge" : "behind";
}

interface Sample extends Place3 {
  part?: BodyPart;
}

/** The points looked for: a person's parts, or the corners of a thing. */
function samplesOf(set: BuiltSet, id: string, from: Point): Sample[] {
  const body = set.bodies.get(id);
  if (body) {
    const across = scale(rightOf(unit(sub(body.at, from))), 0.17);
    return body.parts.flatMap(({ name, at, z }): Sample[] =>
      name === "chest"
        ? [
            { ...at, z, part: name },
            { ...add(at, across), z, part: name },
            { ...sub(at, across), z, part: name },
          ]
        : [{ ...at, z, part: name }],
    );
  }
  const piece = set.plan.pieces.find((item) => item.id === id);
  const outline = outlineOf(set, id);
  if (!outline) return [];
  const middle = piece?.at ?? centre(outline);
  if (piece) {
    if (piece.kind === "thing" || Math.max(piece.w, piece.d) < 0.4)
      return [{ ...middle, z: piece.base + piece.h * 0.7 }];
    const heights =
      piece.h < 0.05
        ? [0.02]
        : [piece.base + piece.h * 0.92, piece.base + piece.h * 0.4];
    return heights.flatMap((z) => [
      { ...middle, z },
      ...outline
        .filter((_, i) => i % Math.max(1, Math.round(outline.length / 4)) === 0)
        .map((corner) => ({ ...mix(corner, middle, 0.12), z })),
    ]);
  }
  const opening = set.plan.openings.find((item) => item.id === id);
  const foot = set.feet.get(opening?.wall ?? id);
  if (!foot) return [];
  // In front of the wall, on the side the eyes are.
  const out = cross(foot.along, sub(from, foot.wall.a)) >= 0 ? 1 : -1;
  const off = scale(rightOf(foot.along), out * (foot.wall.thick / 2 + 0.03));
  const [low, high] = opening
    ? [opening.sill + 0.1, Math.min(opening.head, foot.wall.height) - 0.1]
    : [0.2, foot.wall.height - 0.2];
  const at = opening ? opening.at : foot.long / 2;
  const half = (opening ? opening.width : foot.long) * 0.42;
  return [0, -half, half].flatMap((along) => {
    const on = add(add(foot.wall.a, scale(foot.along, at + along)), off);
    return [(low + high) / 2, low, high].map((z) => ({ ...on, z }));
  });
}

/** Where a line of sight touches a mirror on its way to somebody. */
function inMirror(
  set: BuiltSet,
  mirror: SetPiece,
  eye: Place3,
  target: Place3,
  ignore: Set<string>,
): Place3 | null {
  const front = rotate({ x: 0, y: 1 }, mirror.turn);
  const face = add(mirror.at, scale(front, mirror.d / 2 + 0.005));
  const eyeOff = dot(sub(eye, face), front);
  const targetOff = dot(sub(target, face), front);
  if (eyeOff <= 0.02 || targetOff <= 0.02) return null;
  const t = eyeOff / (eyeOff + targetOff);
  const image = sub(target, scale(front, 2 * targetOff));
  const on = mix(eye, image, t);
  const z = eye.z + (target.z - eye.z) * t;
  const across = dot(sub(on, mirror.at), rightOf(front));
  if (
    Math.abs(across) > mirror.w / 2 ||
    z < mirror.base + Math.min(0.1, mirror.h * 0.1) ||
    z > mirror.base + mirror.h
  )
    return null;
  const glass = { ...on, z };
  const past = new Set(ignore).add(mirror.id);
  return firstStop(set.solids, eye, glass, past) ||
    firstStop(set.solids, glass, target, past)
    ? null
    : glass;
}

export interface Eyes {
  id: string;
  eye: Place3;
  facing: number;
}

export const eyesOf = (set: BuiltSet, person: string): Eyes | null => {
  const body = set.bodies.get(person);
  return body ? { id: person, eye: body.eye, facing: body.facing } : null;
};

/** From these eyes to that person or thing. */
export function lookFrom(
  set: BuiltSet,
  eyes: Eyes,
  target: string,
): Look | null {
  const samples = samplesOf(set, target, eyes.eye);
  if (!samples.length) return null;
  const ignore = new Set([eyes.id, target]);
  const rays = samples.map((to) => ({
    to,
    stop: firstStop(set.solids, eyes.eye, to, ignore),
  }));
  const open = rays.filter((ray) => !ray.stop);
  // What stops most of the lines is what is in the way.
  const tally = new Map<string, number>();
  for (const { stop } of rays)
    if (stop) tally.set(stop.id, (tally.get(stop.id) ?? 0) + 1);
  const worst = [...tally].sort((a, b) => b[1] - a[1])[0]?.[0];
  const main = open[0] ?? rays.find((ray) => ray.stop?.id === worst) ?? rays[0];
  const middle = set.bodies.get(target)?.at ?? centre(samples);
  const toward = (point: Point) => {
    const turn = turnBetween(eyes.facing, bearing(eyes.eye, point));
    return { turn, field: fieldOf(turn), side: sideOf(turn) };
  };
  const look: Look = {
    viewer: eyes.id,
    target,
    clear: open.length === rays.length ? "all" : open.length ? "part" : "none",
    shows: [...new Set(open.flatMap((ray) => ray.to.part ?? []))],
    stop: rays.find((ray) => ray.stop?.id === worst)?.stop ?? null,
    from: eyes.eye,
    to: main.to,
    metres: distance(eyes.eye, middle),
    ...toward(middle),
  };
  if (look.clear !== "none") return look;
  const wanted = samples.find((sample) => sample.part === "head") ?? samples[0];
  for (const mirror of set.plan.pieces) {
    if (mirror.kind !== "mirror" || mirror.id === target) continue;
    const glass = inMirror(set, mirror, eyes.eye, wanted, ignore);
    if (glass)
      return {
        ...look,
        ...toward(glass),
        mirror: { id: mirror.id, at: glass },
      };
  }
  return look;
}

export function look(
  set: BuiltSet,
  viewer: string,
  target: string,
): Look | null {
  const eyes = eyesOf(set, viewer);
  return eyes && lookFrom(set, eyes, target);
}

/** Would somebody standing on this spot be entirely out of these eyes' sight? */
export function hiddenAt(
  set: BuiltSet,
  eyes: Eyes,
  spot: Point,
  tall = 1.7,
): boolean {
  const ignore = new Set([eyes.id]);
  return [0.92, 0.6, 0.15].every(
    (share) =>
      !!firstStop(set.solids, eyes.eye, { ...spot, z: share * tall }, ignore),
  );
}

/**
 * The nearest spot these eyes could move to and see the target from, without
 * walking through anything. Of a person, one part can be asked for.
 */
export function nearestView(
  set: BuiltSet,
  viewer: string,
  target: string,
  part?: BodyPart,
): { at: Point; metres: number } | null {
  const eyes = eyesOf(set, viewer);
  const body = set.bodies.get(viewer);
  const outline = set.bodies.get(target)?.outline ?? outlineOf(set, target);
  if (!eyes || !body || !outline) return null;
  const ignore = new Set([viewer]);
  const goal = centre(outline);
  const ahead = distance(eyes.eye, body.at);
  for (let reach = 0.25; reach <= 5; reach += 0.25) {
    let best: { at: Point; metres: number; turn: number } | null = null;
    for (let angle = 0; angle < 360; angle += 15) {
      const at = add(body.at, scale(heading(angle), reach));
      const waist = (point: Point): Place3 => ({
        ...point,
        z: body.floor + 0.6,
      });
      if (firstStop(set.solids, waist(body.at), waist(at), ignore)) continue;
      // They would look that way once there, so their eyes come round with them.
      const eye = {
        ...add(at, scale(heading(bearing(at, goal)), ahead)),
        z: eyes.eye.z,
      };
      const seen = lookFrom(set, { ...eyes, eye }, target);
      if (!seen || seen.clear === "none") continue;
      if (part && seen.shows.length && !seen.shows.includes(part)) continue;
      const turn = Math.abs(seen.turn);
      if (!best || turn < best.turn) best = { at, metres: reach, turn };
    }
    if (best) return { at: best.at, metres: best.metres };
  }
  return null;
}

/** Lamps and fires that throw light on this person or thing. */
export function lampsOn(set: BuiltSet, target: string, reach = 9): string[] {
  const body = set.bodies.get(target);
  const piece = set.plan.pieces.find((item) => item.id === target);
  const at: Place3 | null = body
    ? { ...body.at, z: body.parts[0].z }
    : piece
      ? { ...piece.at, z: piece.base + piece.h }
      : null;
  if (!at) return [];
  return set.plan.pieces.flatMap((lamp) => {
    const lit = set.staging.lamps[lamp.id] ?? lamp.lit;
    const flame = lit ? flameOf(lamp) : null;
    if (flame === null || lamp.id === target) return [];
    if (distance(lamp.at, at) > reach) return [];
    return firstStop(
      set.solids,
      { ...lamp.at, z: flame },
      at,
      new Set([lamp.id, target]),
    )
      ? []
      : [lamp.id];
  });
}
