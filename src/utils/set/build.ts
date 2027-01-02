/**
 * The set, built: a plan and a moment turned into upright blocks.
 *
 * Walls are cut where their doors and windows are, corners are mitred, door
 * leaves stand the way they were left, and people take up room. Every answer
 * about the scene is read off these blocks.
 */
import {
  add,
  bearing,
  boundsOf,
  crossing,
  cross,
  distance,
  dot,
  ellipse,
  heading,
  length,
  meet,
  mix,
  nearestOn,
  rectangle,
  rightOf,
  rotate,
  scale,
  sub,
  unit,
  type Box,
} from "./geometry";
import type {
  Leaf,
  Point,
  SetMark,
  SetOpening,
  SetPerson,
  SetPiece,
  SetPlan,
  SetWall,
} from "./model";
import { PERSON_HEIGHT } from "./model";
import { footprint, KINDS, partsOf } from "./pieces";

export interface Solid {
  /** What it belongs to: a wall, an opening, a piece or a person. */
  id: string;
  of: "wall" | "leaf" | "piece" | "person";
  outline: Point[];
  low: number;
  high: number;
  cloth?: boolean;
  box: Box;
}

/** How everything stands at one moment. */
export interface Staging {
  marks: Record<string, SetMark>;
  leaves: Record<string, Leaf>;
  lamps: Record<string, boolean>;
  clock: number;
}

export interface WallFoot {
  wall: SetWall;
  along: Point;
  long: number;
  /** Corners seen from `a` to `b`, mitred where walls meet. */
  aLeft: Point;
  aRight: Point;
  bLeft: Point;
  bRight: Point;
  /** Nothing joins this end. */
  aFree: boolean;
  bFree: boolean;
}

export interface Body {
  id: string;
  at: Point;
  facing: number;
  eye: { x: number; y: number; z: number };
  /** The floor, seat or bed under them. */
  floor: number;
  height: number;
  outline: Point[];
  parts: { name: BodyPart; at: Point; z: number }[];
}
export type BodyPart = "head" | "chest" | "hands" | "legs";

export interface BuiltSet {
  plan: SetPlan;
  staging: Staging;
  solids: Solid[];
  feet: Map<string, WallFoot>;
  bodies: Map<string, Body>;
  indoors: (point: Point) => boolean;
}

const NEAR = 0.06;

/** Mitre every wall against the ones it meets. */
export function wallFeet(walls: readonly SetWall[]): Map<string, WallFoot> {
  const feet = new Map<string, WallFoot>();
  const end = (wall: SetWall, node: Point, away: Point) => {
    const u = unit(sub(away, node));
    const half = wall.thick / 2;
    const square = {
      right: add(node, scale(rightOf(u), half)),
      left: add(node, scale(rightOf(u), -half)),
    };
    const joined = walls.flatMap((other) => {
      if (other === wall) return [];
      const far =
        distance(other.a, node) < NEAR
          ? other.b
          : distance(other.b, node) < NEAR
            ? other.a
            : null;
      if (!far) return [];
      const v = unit(sub(far, node));
      const turn = Math.atan2(cross(u, v), dot(u, v));
      return [
        {
          v,
          half: other.thick / 2,
          turn: turn < 0 ? turn + 2 * Math.PI : turn,
        },
      ];
    });
    const reach = wall.thick * 3 + 0.2;
    if (joined.length) {
      const by = [...joined].sort((p, q) => p.turn - q.turn);
      const [next, last] = [by[0], by[by.length - 1]];
      const right = meet(
        square.right,
        u,
        add(node, scale(rightOf(next.v), -next.half)),
        next.v,
      );
      const left = meet(
        square.left,
        u,
        add(node, scale(rightOf(last.v), last.half)),
        last.v,
      );
      return {
        free: false,
        right: right && distance(right, node) < reach ? right : square.right,
        left: left && distance(left, node) < reach ? left : square.left,
      };
    }
    // Stopping against the middle of another wall: end on its face.
    for (const other of walls) {
      if (other === wall) continue;
      const touch = nearestOn(node, other.a, other.b);
      if (touch.distance > other.thick / 2 + NEAR) continue;
      const v = unit(sub(other.b, other.a));
      const toward = cross(v, u) >= 0 ? 1 : -1;
      const face = add(other.a, scale(rightOf(v), (toward * other.thick) / 2));
      const right = meet(square.right, u, face, v);
      const left = meet(square.left, u, face, v);
      if (
        right &&
        left &&
        distance(right, node) < reach &&
        distance(left, node) < reach
      )
        return { free: false, right, left };
    }
    return { free: true, ...square };
  };
  for (const wall of walls) {
    const a = end(wall, wall.a, wall.b);
    const b = end(wall, wall.b, wall.a);
    feet.set(wall.id, {
      wall,
      along: unit(sub(wall.b, wall.a)),
      long: distance(wall.a, wall.b),
      // Seen from `b`, left and right change places.
      aRight: a.right,
      aLeft: a.left,
      bRight: b.left,
      bLeft: b.right,
      aFree: a.free,
      bFree: b.free,
    });
  }
  return feet;
}

/** A point on a wall's middle line, `at` metres from its start. */
export const onWall = (foot: WallFoot, at: number): Point =>
  add(foot.wall.a, scale(foot.along, at));

/** The openings of one wall in order, kept inside it and off each other. */
export function openingsOn(
  foot: WallFoot,
  openings: readonly SetOpening[],
): { opening: SetOpening; from: number; to: number }[] {
  let clear = 0;
  return openings
    .filter((opening) => opening.wall === foot.wall.id)
    .sort((p, q) => p.at - q.at)
    .flatMap((opening) => {
      const from = Math.max(clear, opening.at - opening.width / 2);
      const to = Math.min(foot.long, opening.at + opening.width / 2);
      if (to - from < 0.05) return [];
      clear = to;
      return [{ opening, from, to }];
    });
}

export const LEAF_ANGLE: Record<Leaf, number> = { shut: 0, ajar: 28, open: 96 };

/** Where a door's leaf stands: its hinge and the way it points. */
export function leafOf(
  foot: WallFoot,
  opening: SetOpening,
  leaf: Leaf,
): { hinge: Point; along: Point; width: number } {
  const fromA = opening.hinge === "a";
  const hinge = add(
    onWall(foot, opening.at + (fromA ? -1 : 1) * (opening.width / 2)),
    scale(
      rightOf(foot.along),
      leaf === "shut" ? 0 : (opening.side * foot.wall.thick) / 2,
    ),
  );
  const shut = fromA ? foot.along : scale(foot.along, -1);
  const way = opening.side * (fromA ? 1 : -1);
  return {
    hinge,
    along: rotate(shut, way * LEAF_ANGLE[leaf]),
    width: opening.width,
  };
}

const solid = (
  id: string,
  of: Solid["of"],
  outline: Point[],
  low: number,
  high: number,
  cloth?: boolean,
): Solid => ({
  id,
  of,
  outline,
  low,
  high,
  box: boundsOf(outline)!,
  ...(cloth ? { cloth } : {}),
});

function wallSolids(
  foot: WallFoot,
  openings: readonly SetOpening[],
  leaves: Record<string, Leaf>,
): Solid[] {
  const { wall } = foot;
  if (foot.long < 0.02) return [];
  const half = scale(rightOf(foot.along), wall.thick / 2);
  const edge = (at: number): [Point, Point] => {
    const on = onWall(foot, at);
    return [sub(on, half), add(on, half)];
  };
  const run = (from: number, to: number): Point[] => {
    const [startLeft, startRight] =
      from <= 0 ? [foot.aLeft, foot.aRight] : edge(from);
    const [endLeft, endRight] =
      to >= foot.long ? [foot.bLeft, foot.bRight] : edge(to);
    return [startLeft, endLeft, endRight, startRight];
  };
  const out: Solid[] = [];
  let clear = 0;
  for (const { opening, from, to } of openingsOn(foot, openings)) {
    if (from > clear + 1e-4)
      out.push(solid(wall.id, "wall", run(clear, from), 0, wall.height));
    const head = Math.min(opening.head, wall.height);
    if (opening.sill > 0.01)
      out.push(solid(wall.id, "wall", run(from, to), 0, opening.sill));
    if (head < wall.height - 0.01)
      out.push(solid(wall.id, "wall", run(from, to), head, wall.height));
    if (opening.kind === "door") {
      const leaf = leafOf(foot, opening, leaves[opening.id] ?? opening.leaf);
      out.push(
        solid(
          opening.id,
          "leaf",
          rectangle(
            add(leaf.hinge, scale(leaf.along, leaf.width / 2)),
            leaf.width,
            0.045,
            bearing({ x: 0, y: 0 }, leaf.along) - 90,
          ),
          opening.sill + 0.005,
          head,
        ),
      );
    }
    clear = to;
  }
  if (foot.long > clear + 1e-4)
    out.push(solid(wall.id, "wall", run(clear, foot.long), 0, wall.height));
  return out;
}

/** How high the ground is here: a stage, a stair, a step. */
export function floorAt(pieces: readonly SetPiece[], point: Point): number {
  let floor = 0;
  for (const piece of pieces) {
    if (!KINDS[piece.kind].floor) continue;
    const local = rotate(sub(point, piece.at), -piece.turn);
    if (Math.abs(local.x) > piece.w / 2 || Math.abs(local.y) > piece.d / 2)
      continue;
    const up =
      piece.kind === "stairs"
        ? piece.h * Math.max(0, Math.min(1, 0.5 - local.y / piece.d))
        : piece.h;
    floor = Math.max(floor, piece.base + up);
  }
  return floor;
}

/** What somebody sitting or lying here is sitting or lying on. */
function seatAt(
  pieces: readonly SetPiece[],
  point: Point,
  lying: boolean,
): number {
  let seat = 0;
  for (const piece of pieces) {
    const kind = KINDS[piece.kind];
    const height = lying
      ? (kind.bed ?? (piece.kind === "sofa" ? kind.seat : undefined))
      : kind.seat;
    if (height === undefined) continue;
    const local = rotate(sub(point, piece.at), -piece.turn);
    if (
      Math.abs(local.x) <= piece.w / 2 + 0.12 &&
      Math.abs(local.y) <= piece.d / 2 + 0.12
    )
      seat = Math.max(seat, piece.base + Math.min(height, piece.h));
  }
  return seat;
}

/** A seat, where the page has somebody sitting and nobody has drawn one. */
export const STOOL = 0.45;

/** Whether there is something drawn on the plan here to sit on. */
export const seatUnder = (
  pieces: readonly SetPiece[],
  mark: SetMark,
): boolean => seatAt(pieces, mark.at, false) > 0;

export function bodyOf(
  id: string,
  mark: SetMark,
  person: Pick<SetPerson, "height"> | undefined,
  pieces: readonly SetPiece[] = [],
  /** Under a roof somebody who sits has a chair, whether it is drawn or not. */
  roofed = true,
): Body {
  const tall = person?.height ?? PERSON_HEIGHT;
  const ground = floorAt(pieces, mark.at);
  const ahead = heading(mark.facing);
  if (mark.pose === "lying") {
    const bed = Math.max(ground, seatAt(pieces, mark.at, true));
    const along = (part: number) => add(mark.at, scale(ahead, tall * part));
    const head = along(0.43);
    return {
      id,
      at: mark.at,
      facing: mark.facing,
      eye: { ...head, z: bed + 0.18 },
      floor: bed,
      height: 0.26,
      outline: rectangle(mark.at, 0.46, tall, mark.facing),
      parts: [
        { name: "head", at: head, z: bed + 0.16 },
        { name: "chest", at: along(0.2), z: bed + 0.18 },
        { name: "hands", at: along(-0.02), z: bed + 0.16 },
        { name: "legs", at: along(-0.34), z: bed + 0.12 },
      ],
    };
  }
  const seat =
    mark.pose === "sitting"
      ? seatAt(pieces, mark.at, false) ||
        ground + (roofed && !mark.low ? STOOL : 0)
      : ground;
  // Shares of a body's height: seated and kneeling, the torso stays the same.
  const sunk =
    mark.pose === "sitting" ? 0.47 : mark.pose === "kneeling" ? 0.24 : 0;
  const z = (share: number) => seat + Math.max(0.04, share - sunk) * tall;
  const reach = add(mark.at, scale(ahead, 0.22));
  return {
    id,
    at: mark.at,
    facing: mark.facing,
    eye: { ...add(mark.at, scale(ahead, 0.08)), z: z(0.935) },
    floor: seat,
    height: (1 - sunk) * tall,
    outline: ellipse(mark.at, 0.46, 0.28, mark.facing, 10),
    parts: [
      { name: "head", at: mark.at, z: z(0.92) },
      { name: "chest", at: mark.at, z: z(0.74) },
      { name: "hands", at: reach, z: z(0.58) },
      {
        name: "legs",
        at: mark.pose === "standing" ? mark.at : reach,
        z:
          mark.pose === "standing"
            ? z(0.24)
            : seat - (seat - ground) * 0.45 + 0.05,
      },
    ],
  };
}

/**
 * Which ground is indoors: everything a flood from outside cannot reach when
 * all the doors and windows are bricked up.
 */
export function indoorsOf(
  walls: readonly SetWall[],
): (point: Point) => boolean {
  const box = boundsOf(walls.flatMap((wall) => [wall.a, wall.b]));
  if (!box) return () => false;
  const cell = Math.max(0.25, Math.max(box.x1 - box.x0, box.y1 - box.y0) / 140);
  // Off the round numbers walls are drawn on, so no cell centre sits on one.
  const x0 = box.x0 - 1.37 * cell;
  const y0 = box.y0 - 1.41 * cell;
  const cols = Math.ceil((box.x1 - x0) / cell) + 2;
  const rows = Math.ceil((box.y1 - y0) / cell) + 2;
  const centre = (c: number, r: number): Point => ({
    x: x0 + (c + 0.5) * cell,
    y: y0 + (r + 0.5) * cell,
  });
  const right = new Uint8Array(cols * rows);
  const down = new Uint8Array(cols * rows);
  const cuts = (p: Point, q: Point, a: Point, b: Point): boolean => {
    const s = sub(b, a);
    const d = sub(q, p);
    const turn = cross(d, s);
    if (Math.abs(turn) < 1e-12) return false;
    const t = cross(sub(a, p), s) / turn;
    const u = cross(sub(a, p), d) / turn;
    return t >= 0 && t <= 1 && u >= 0 && u <= 1;
  };
  for (const wall of walls) {
    const along = unit(sub(wall.b, wall.a));
    const a = add(wall.a, scale(along, -NEAR));
    const b = add(wall.b, scale(along, NEAR));
    const span = boundsOf([a, b])!;
    const c0 = Math.max(0, Math.floor((span.x0 - x0) / cell) - 1);
    const c1 = Math.min(cols - 1, Math.ceil((span.x1 - x0) / cell) + 1);
    const r0 = Math.max(0, Math.floor((span.y0 - y0) / cell) - 1);
    const r1 = Math.min(rows - 1, Math.ceil((span.y1 - y0) / cell) + 1);
    for (let r = r0; r <= r1; r++)
      for (let c = c0; c <= c1; c++) {
        const p = centre(c, r);
        if (cuts(p, centre(c + 1, r), a, b)) right[r * cols + c] = 1;
        if (cuts(p, centre(c, r + 1), a, b)) down[r * cols + c] = 1;
      }
  }
  const outside = new Uint8Array(cols * rows);
  const queue = [0];
  outside[0] = 1;
  while (queue.length) {
    const at = queue.pop()!;
    const c = at % cols;
    const step = (next: number, open: boolean) => {
      if (!open || outside[next]) return;
      outside[next] = 1;
      queue.push(next);
    };
    if (c < cols - 1) step(at + 1, !right[at]);
    if (c > 0) step(at - 1, !right[at - 1]);
    if (at + cols < outside.length) step(at + cols, !down[at]);
    if (at >= cols) step(at - cols, !down[at - cols]);
  }
  return (point) => {
    const c = Math.floor((point.x - x0) / cell);
    const r = Math.floor((point.y - y0) / cell);
    return c >= 0 && r >= 0 && c < cols && r < rows && !outside[r * cols + c];
  };
}

export const emptyStaging = (clock = 12 * 60): Staging => ({
  marks: {},
  leaves: {},
  lamps: {},
  clock,
});

export function buildSet(
  plan: SetPlan,
  staging: Staging = emptyStaging(),
  people: Readonly<Record<string, SetPerson>> = {},
): BuiltSet {
  const feet = wallFeet(plan.walls);
  const solids: Solid[] = [];
  for (const foot of feet.values())
    solids.push(...wallSolids(foot, plan.openings, staging.leaves));
  for (const piece of plan.pieces)
    for (const part of partsOf(piece))
      if (part.high - part.low > 0.001)
        solids.push(
          solid(
            piece.id,
            "piece",
            part.outline,
            part.low,
            part.high,
            part.cloth,
          ),
        );
  const bodies = new Map<string, Body>();
  for (const [id, mark] of Object.entries(staging.marks)) {
    const body = bodyOf(id, mark, people[id], plan.pieces, plan.roof !== null);
    bodies.set(id, body);
    solids.push(
      solid(id, "person", body.outline, body.floor, body.floor + body.height),
    );
  }
  let inside: ((point: Point) => boolean) | undefined;
  return {
    plan,
    staging,
    solids,
    feet,
    bodies,
    indoors: (point) => (inside ??= indoorsOf(plan.walls))(point),
  };
}

export interface Place3 {
  x: number;
  y: number;
  z: number;
}

export interface Stop {
  id: string;
  of: Solid["of"];
  /** How far along the line, 0–1, and where. */
  t: number;
  at: Place3;
}

/**
 * The first solid thing on a straight line, or null when it runs clear.
 * Exact: the line's height is compared with each block where it crosses it.
 */
export function firstStop(
  solids: readonly Solid[],
  from: Place3,
  to: Place3,
  ignore?: ReadonlySet<string>,
): Stop | null {
  const x0 = Math.min(from.x, to.x);
  const x1 = Math.max(from.x, to.x);
  const y0 = Math.min(from.y, to.y);
  const y1 = Math.max(from.y, to.y);
  const rise = to.z - from.z;
  let best: Stop | null = null;
  for (const block of solids) {
    if (
      block.box.x0 > x1 ||
      block.box.x1 < x0 ||
      block.box.y0 > y1 ||
      block.box.y1 < y0 ||
      ignore?.has(block.id)
    )
      continue;
    const within = crossing(from, to, block.outline);
    if (!within) continue;
    let [enter, leave] = within;
    if (Math.abs(rise) < 1e-9) {
      if (from.z <= block.low || from.z >= block.high) continue;
    } else {
      const low = (block.low - from.z) / rise;
      const high = (block.high - from.z) / rise;
      enter = Math.max(enter, Math.min(low, high));
      leave = Math.min(leave, Math.max(low, high));
      if (enter >= leave - 1e-9) continue;
    }
    if (best && enter >= best.t) continue;
    const on = mix(from, to, enter);
    best = {
      id: block.id,
      of: block.of,
      t: enter,
      at: { ...on, z: from.z + rise * enter },
    };
  }
  return best;
}

/** A thing's outline for measuring to: a wall, an opening, a piece or a person. */
export function outlineOf(set: BuiltSet, id: string): Point[] | null {
  const body = set.bodies.get(id);
  if (body) return body.outline;
  const piece = set.plan.pieces.find((item) => item.id === id);
  if (piece) return footprint(piece);
  const foot = set.feet.get(id);
  if (foot) return [foot.aLeft, foot.bLeft, foot.bRight, foot.aRight];
  const opening = set.plan.openings.find((item) => item.id === id);
  const wall = opening && set.feet.get(opening.wall);
  if (!opening || !wall) return null;
  return rectangle(
    onWall(wall, opening.at),
    opening.width,
    wall.wall.thick,
    bearing({ x: 0, y: 0 }, wall.along) - 90,
  );
}

/** The middle of a thing, for a label or a distance. */
export function middleOf(set: BuiltSet, id: string): Point | null {
  const outline = outlineOf(set, id);
  if (!outline) return null;
  const body = set.bodies.get(id);
  if (body) return body.at;
  const piece = set.plan.pieces.find((item) => item.id === id);
  if (piece) return piece.at;
  const box = boundsOf(outline)!;
  return { x: (box.x0 + box.x1) / 2, y: (box.y0 + box.y1) / 2 };
}

export const wallLength = (wall: SetWall): number =>
  length(sub(wall.b, wall.a));
