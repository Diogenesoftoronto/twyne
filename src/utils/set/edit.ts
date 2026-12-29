/**
 * Drawing on the plan: what a push of a wall or a drop of a table does.
 *
 * Every function takes a plan and gives back another, so a change can be shown
 * before it is made and undone after.
 */
import {
  add,
  bearing,
  boundsOf,
  clash,
  contains,
  cross,
  distance,
  dot,
  grow,
  heading,
  mix,
  nearestOn,
  rectangle,
  rightOf,
  scale,
  sub,
  turnBetween,
  unit,
} from "./geometry";
import { buildSet, wallLength } from "./build";
import {
  newId,
  newOpening,
  newRoom,
  newWall,
  WINDOW,
  type OpeningKind,
  type PageWords,
  type PieceKind,
  type Point,
  type SetOpening,
  type SetPiece,
  type SetPlan,
  type SetWall,
} from "./model";
import { footprint, kindOfNoun, KINDS, sizeOf, surfaceAt } from "./pieces";
import type { Hint } from "./hints";
import { headOf, type TrayItem } from "./tray";

const JOINED = 0.06;
const round = (value: number, to = 0.05): number =>
  Math.round(Math.round(value / to) * to * 1000) / 1000 || 0;
export const tidyPoint = (p: Point, to = 0.05): Point => ({
  x: round(p.x, to),
  y: round(p.y, to),
});

const joints = (plan: SetPlan): Point[] =>
  plan.walls.flatMap((wall) => [wall.a, wall.b]);

/**
 * Where a wall being drawn would end: on another wall's end, on its face, or
 * straight across or down from where it started, to the nearest 10 cm.
 */
export function snapEnd(
  plan: SetPlan,
  point: Point,
  from: Point | null,
  reach: number,
): Point {
  const joint = joints(plan)
    .filter((p) => !from || distance(p, from) > JOINED)
    .sort((p, q) => distance(p, point) - distance(q, point))[0];
  if (joint && distance(joint, point) <= reach) return { ...joint };
  if (!from) {
    const wall = nearestWall(plan, point, reach);
    return wall ? tidyPoint(wall.on, 0.001) : tidyPoint(point, 0.1);
  }
  let to = point;
  const long = distance(from, point);
  const way = bearing(from, point);
  const square = Math.round(way / 45) * 45;
  if (long > 0.05 && Math.abs(turnBetween(way, square)) < 7)
    to = add(from, scale(heading(square), round(long, 0.1)));
  else to = add(from, scale(unit(sub(point, from)), round(long, 0.1)));
  // Lined up with a corner across the room, or ending on another wall.
  for (const other of joints(plan)) {
    if (
      Math.abs(other.x - to.x) < reach * 0.6 &&
      Math.abs(from.x - to.x) > 0.2 &&
      Math.abs(from.y - to.y) < 1e-6
    )
      to = { ...to, x: other.x };
    if (
      Math.abs(other.y - to.y) < reach * 0.6 &&
      Math.abs(from.y - to.y) > 0.2 &&
      Math.abs(from.x - to.x) < 1e-6
    )
      to = { ...to, y: other.y };
  }
  const wall = nearestWall(plan, to, reach * 0.7);
  return tidyPoint(wall && distance(wall.on, from) > 0.3 ? wall.on : to, 0.001);
}

export function addWall(
  plan: SetPlan,
  a: Point,
  b: Point,
): { plan: SetPlan; id: string } | null {
  if (distance(a, b) < 0.2) return null;
  const wall = newWall(a, b, plan.roof ? { height: plan.roof } : {});
  return { plan: { ...plan, walls: [...plan.walls, wall] }, id: wall.id };
}

export function addRoom(plan: SetPlan, from: Point, to: Point): SetPlan | null {
  if (Math.abs(from.x - to.x) < 0.6 || Math.abs(from.y - to.y) < 0.6)
    return null;
  const walls = newRoom(from, to)
    .map((wall) => (plan.roof ? { ...wall, height: plan.roof } : wall))
    // A side that is already there serves both rooms.
    .filter(
      (wall) =>
        !plan.walls.some(
          (other) =>
            nearestOn(wall.a, other.a, other.b).distance < JOINED &&
            nearestOn(wall.b, other.a, other.b).distance < JOINED,
        ),
    );
  return { ...plan, walls: [...plan.walls, ...walls] };
}

function reopen(plan: SetPlan): SetPlan {
  const walls = new Map(plan.walls.map((wall) => [wall.id, wall]));
  return {
    ...plan,
    openings: plan.openings.map((opening) => {
      const wall = walls.get(opening.wall);
      if (!wall) return opening;
      const width = Math.min(
        opening.width,
        Math.max(0.2, wallLength(wall) - 0.1),
      );
      const at = Math.max(
        width / 2,
        Math.min(wallLength(wall) - width / 2, opening.at),
      );
      return at === opening.at && width === opening.width
        ? opening
        : { ...opening, at, width };
    }),
  };
}

/** Move a corner. Every wall that meets there comes with it. */
export function moveJoint(plan: SetPlan, from: Point, to: Point): SetPlan {
  const at = (p: Point) => (distance(p, from) < JOINED ? to : p);
  return reopen({
    ...plan,
    walls: plan.walls.map((wall) => {
      const [a, b] = [at(wall.a), at(wall.b)];
      return a === wall.a && b === wall.b ? wall : { ...wall, a, b };
    }),
  });
}

/**
 * Push a wall sideways, to its right hand from `a` to `b`. What meets it
 * stretches, and what stands with its back to it goes along.
 */
export function moveWall(plan: SetPlan, id: string, by: number): SetPlan {
  const wall = plan.walls.find((item) => item.id === id);
  if (!wall || !by) return plan;
  const push = scale(rightOf(unit(sub(wall.b, wall.a))), by);
  const moved = (p: Point): Point =>
    nearestOn(p, wall.a, wall.b).distance < wall.thick / 2 + JOINED
      ? add(p, push)
      : p;
  const against = (piece: SetPiece): boolean =>
    !!KINDS[piece.kind].wall &&
    nearestOn(piece.at, wall.a, wall.b).distance <
      wall.thick / 2 + piece.d / 2 + 0.1;
  const carried = plan.pieces.filter(against).map((piece) => footprint(piece));
  const rides = (piece: SetPiece): boolean =>
    against(piece) ||
    (piece.base > 0 && carried.some((outline) => contains(outline, piece.at)));
  return reopen({
    ...plan,
    pieces: plan.pieces.map((piece) =>
      rides(piece)
        ? { ...piece, at: tidyPoint(add(piece.at, push), 0.01) }
        : piece,
    ),
    walls: plan.walls.map((other) =>
      other.id === id
        ? { ...other, a: add(other.a, push), b: add(other.b, push) }
        : { ...other, a: moved(other.a), b: moved(other.b) },
    ),
  });
}

export function nearestWall(
  plan: SetPlan,
  point: Point,
  reach = Infinity,
): {
  wall: SetWall;
  at: number;
  on: Point;
  side: 1 | -1;
  distance: number;
} | null {
  let best: {
    wall: SetWall;
    at: number;
    on: Point;
    side: 1 | -1;
    distance: number;
  } | null = null;
  for (const wall of plan.walls) {
    const near = nearestOn(point, wall.a, wall.b);
    if (near.distance > reach || (best && near.distance >= best.distance))
      continue;
    best = {
      wall,
      at: near.t * wallLength(wall),
      on: near.at,
      side: cross(sub(wall.b, wall.a), sub(point, wall.a)) >= 0 ? 1 : -1,
      distance: near.distance,
    };
  }
  return best;
}

/** The nearest free stretch of this wall to `at`, or null when it is full. */
function roomInWall(
  plan: SetPlan,
  wall: SetWall,
  at: number,
  width: number,
  not?: string,
): number | null {
  const long = wallLength(wall);
  if (width > long - 0.1) return null;
  const others = plan.openings.filter(
    (opening) => opening.wall === wall.id && opening.id !== not,
  );
  const free = (middle: number) =>
    middle >= width / 2 + 0.05 &&
    middle <= long - width / 2 - 0.05 &&
    others.every(
      (other) =>
        Math.abs(other.at - middle) >= (other.width + width) / 2 + 0.04,
    );
  const from = Math.max(
    width / 2 + 0.05,
    Math.min(long - width / 2 - 0.05, at),
  );
  for (let off = 0; off <= long; off += 0.05)
    for (const middle of [from + off, from - off])
      if (free(middle)) return round(middle, 0.01);
  return null;
}

export function putOpening(
  plan: SetPlan,
  kind: OpeningKind,
  wallId: string,
  at: number,
  over: Partial<SetOpening> = {},
): { plan: SetPlan; id: string } | null {
  const wall = plan.walls.find((item) => item.id === wallId);
  if (!wall) return null;
  const opening = newOpening(kind, wall, at, over);
  const spot = roomInWall(plan, wall, at, opening.width);
  if (spot === null) return null;
  return {
    plan: { ...plan, openings: [...plan.openings, { ...opening, at: spot }] },
    id: opening.id,
  };
}

/** Slide a door or a window along its wall, or over to another. */
export function moveOpening(plan: SetPlan, id: string, to: Point): SetPlan {
  const opening = plan.openings.find((item) => item.id === id);
  if (!opening) return plan;
  const own = plan.walls.find((wall) => wall.id === opening.wall);
  const near = nearestWall(plan, to);
  if (!near || !own) return plan;
  // It leaves its wall only when it is clearly being taken to another.
  const stays = nearestOn(to, own.a, own.b);
  const [wall, at] =
    near.wall.id !== own.id && stays.distance - near.distance > 0.35
      ? [near.wall, near.at]
      : [own, stays.t * wallLength(own)];
  const spot = roomInWall(plan, wall, at, opening.width, id);
  if (spot === null) return plan;
  return {
    ...plan,
    openings: plan.openings.map((item) =>
      item.id === id ? { ...item, wall: wall.id, at: spot } : item,
    ),
  };
}

/** Back to a wall when it stands near one, and small things on what is under them. */
export function settle(plan: SetPlan, piece: SetPiece, reach = 0.4): SetPiece {
  const kind = KINDS[piece.kind];
  const others = plan.pieces.filter((other) => other.id !== piece.id);
  if (kind.small) return { ...piece, base: surfaceAt(others, piece.at) };
  if (!kind.wall) return piece;
  const near = nearestWall(plan, piece.at, piece.d / 2 + reach);
  if (!near) return piece;
  const out = scale(rightOf(unit(sub(near.wall.b, near.wall.a))), near.side);
  return {
    ...piece,
    at: tidyTo(
      add(near.on, scale(out, near.wall.thick / 2 + piece.d / 2 + 0.02)),
    ),
    turn: Math.round(bearing({ x: 0, y: 0 }, scale(out, -1))) % 360,
  };
}
const tidyTo = (p: Point): Point => tidyPoint(p, 0.01);

export function newPiece(
  kind: PieceKind,
  name: string,
  at: Point,
  words: PageWords[] = [],
): SetPiece {
  const lit = KINDS[kind].flame !== undefined;
  return {
    id: newId(kind),
    kind,
    name,
    at,
    turn: 0,
    ...sizeOf(kind, name),
    base: 0,
    ...(lit ? { lit: false } : {}),
    words,
  };
}

export function changePiece(
  plan: SetPlan,
  id: string,
  over: Partial<SetPiece>,
): SetPlan {
  return {
    ...plan,
    pieces: plan.pieces.map((piece) =>
      piece.id === id ? { ...piece, ...over } : piece,
    ),
  };
}

export function changeOpening(
  plan: SetPlan,
  id: string,
  over: Partial<SetOpening>,
): SetPlan {
  return reopen({
    ...plan,
    openings: plan.openings.map((opening) =>
      opening.id === id ? { ...opening, ...over } : opening,
    ),
  });
}

/** Room to stand in front of every door. */
const doorways = (plan: SetPlan): Point[][] =>
  plan.openings.flatMap((opening) => {
    const wall = plan.walls.find((item) => item.id === opening.wall);
    if (!wall || opening.kind === "window") return [];
    const along = unit(sub(wall.b, wall.a));
    return [
      rectangle(
        add(wall.a, scale(along, opening.at)),
        opening.width + 0.1,
        1.7,
        bearing({ x: 0, y: 0 }, along) - 90,
      ),
    ];
  });

/** What the words say of where it stands, once they are found on the plan. */
export interface Spot {
  near?: Point;
  corner?: boolean;
  middle?: boolean;
  /** The piece it lies on. */
  on?: string;
  /** How far out from the wall, for somebody to be behind it. */
  out?: number;
}

const OUTDOORS = new Set(["water", "tree", "hedge", "car", "boat", "well"]);

/** Beyond the wall with a window in it: what they look out at. */
function outsideSpot(plan: SetPlan, piece: SetPiece): SetPiece | null {
  const set = buildSet(plan);
  const [view] = [...plan.openings].sort(
    (p, q) => Number(q.kind === "window") - Number(p.kind === "window"),
  );
  const foot = view && set.feet.get(view.wall);
  if (!foot) return null;
  const middle = add(foot.wall.a, scale(foot.along, view.at));
  const out = [1, -1]
    .map((side) => scale(rightOf(foot.along), side))
    .find((way) => !set.indoors(add(middle, scale(way, 0.6))));
  if (!out) return null;
  return {
    ...piece,
    at: tidyTo(
      add(middle, scale(out, foot.wall.thick / 2 + 1.4 + piece.d / 2)),
    ),
    turn: (Math.round(bearing({ x: 0, y: 0 }, out)) + 180) % 360,
  };
}

/** A place for something nobody has placed yet: against a wall if it belongs there. */
export function spotFor(
  plan: SetPlan,
  piece: SetPiece,
  spot: Spot = {},
): SetPiece {
  const kind = KINDS[piece.kind];
  const set = buildSet(plan);
  const inside = plan.walls.length > 2;
  if (inside && OUTDOORS.has(piece.kind) && !spot.near) {
    const beyond = outsideSpot(plan, piece);
    if (beyond) return beyond;
  }
  const taken = plan.pieces
    .filter((other) => !KINDS[other.kind].flat)
    .map((other) => footprint(other));
  const doors = doorways(plan);
  const fits = (candidate: SetPiece, gap: number): boolean => {
    const outline = footprint(candidate);
    const wide = gap ? grow(outline, gap) : outline;
    return (
      (!inside || outline.every((corner) => set.indoors(corner))) &&
      !taken.some((other) => clash(wide, other)) &&
      !doors.some((other) => clash(outline, other)) &&
      ![...set.feet.values()].some((foot) =>
        clash(
          outline,
          [foot.aLeft, foot.bLeft, foot.bRight, foot.aRight],
          0.02,
        ),
      )
    );
  };
  if (kind.small) {
    const table =
      plan.pieces.find((other) => other.id === spot.on) ??
      plan.pieces.find(
        (other) =>
          ["table", "desk", "counter"].includes(other.kind) && other.h < 1.2,
      );
    if (table) {
      const along = rightOf(heading(table.turn));
      const step = Math.min(0.5, table.w / 3.2);
      const lying = plan.pieces.filter(
        (other) =>
          KINDS[other.kind].small && contains(footprint(table), other.at),
      );
      const spots = [-1, 0, 1, -0.5, 0.5].map((n) =>
        tidyTo(add(table.at, scale(along, n * step))),
      );
      const free = (at: Point) =>
        Math.min(9, ...lying.map((other) => distance(other.at, at)));
      const at =
        spots.find((one) => free(one) > (piece.w + 0.32) / 2) ??
        [...spots].sort((p, q) => free(q) - free(p))[0];
      return settle(plan, { ...piece, at, turn: table.turn });
    }
  }
  if (piece.kind === "chair" || piece.kind === "stool")
    for (const table of plan.pieces) {
      if (table.kind !== "table" && table.kind !== "desk") continue;
      const edge = grow(footprint(table), piece.d / 2 + 0.02);
      const sides =
        table.kind === "desk" && edge.length === 4 ? [2] : [2, 0, 1, 3];
      for (const side of sides) {
        const at = mix(
          edge[side % edge.length],
          edge[(side + 1) % edge.length],
          0.5,
        );
        const candidate = {
          ...piece,
          at: tidyTo(at),
          turn: Math.round(bearing(table.at, at)) % 360,
        };
        if (fits(candidate, 0)) return candidate;
      }
    }
  const corners = joints(plan);
  const middle = centreOf(plan);
  if (kind.wall && inside && !spot.middle) {
    const walls = [...set.feet.values()].sort((p, q) => q.long - p.long);
    let best: { candidate: SetPiece; far: number } | null = null;
    for (const foot of walls)
      for (let off = 0; off < foot.long / 2; off += 0.2)
        for (const at of [foot.long / 2 + off, foot.long / 2 - off])
          for (const side of [1, -1]) {
            const out = scale(rightOf(foot.along), side);
            const candidate = {
              ...piece,
              at: tidyTo(
                add(
                  add(foot.wall.a, scale(foot.along, at)),
                  scale(
                    out,
                    foot.wall.thick / 2 + piece.d / 2 + 0.03 + (spot.out ?? 0),
                  ),
                ),
              ),
              turn: Math.round(bearing({ x: 0, y: 0 }, scale(out, -1))) % 360,
            };
            const far = spot.near
              ? distance(spot.near, candidate.at)
              : spot.corner
                ? Math.min(...corners.map((c) => distance(c, candidate.at)))
                : 0;
            if (best && far >= best.far) continue;
            const window = plan.openings.some(
              (opening) =>
                opening.wall === foot.wall.id &&
                opening.kind === "window" &&
                piece.h > opening.sill &&
                Math.abs(opening.at - at) < (opening.width + piece.w) / 2,
            );
            if (window || !fits(candidate, 0.1)) continue;
            // Room for somebody behind it, and no door opening on them there.
            if (spot.out) {
              const strip = rectangle(
                sub(candidate.at, scale(out, piece.d / 2 + spot.out / 2)),
                piece.w,
                spot.out,
                candidate.turn,
              );
              if ([...taken, ...doors].some((other) => clash(strip, other)))
                continue;
            }
            if (!spot.near && !spot.corner) return candidate;
            best = { candidate, far };
          }
    if (best) return best.candidate;
  }
  const starts = spot.near
    ? [spot.near]
    : spot.corner && inside
      ? corners.map((c) => {
          const into = sub(middle, c);
          const reach = Math.hypot(piece.w, piece.d) / 2 + 0.35;
          return add(
            c,
            scale(unit(into), Math.min(reach, distance(c, middle))),
          );
        })
      : [middle];
  // The first ring that has room, whichever start it is round.
  for (let ring = 0; ring < 14; ring++)
    for (const start of starts)
      for (let k = 0; k < Math.max(1, ring * 6); k++) {
        const at = add(
          start,
          scale(heading((k * 360) / Math.max(1, ring * 6)), ring * 0.45),
        );
        const candidate = { ...piece, at: tidyPoint(at) };
        if (fits(candidate, kind.flat ? 0 : spot.near ? 0.08 : 0.35))
          return candidate;
      }
  return { ...piece, at: tidyPoint(middle) };
}

function centreOf(plan: SetPlan): Point {
  const points = plan.walls.length
    ? joints(plan)
    : plan.pieces.map((piece) => piece.at);
  if (!points.length) return { x: 0, y: 0 };
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  return {
    x: (Math.min(...xs) + Math.max(...xs)) / 2,
    y: (Math.min(...ys) + Math.max(...ys)) / 2,
  };
}

/**
 * A free stretch of wall for a door or a window nobody has placed: the middle
 * of a wall with room before it, or else as near to one as can be. Nothing
 * stands in the way of a door, and nothing tall before a window.
 */
export function wallFor(
  plan: SetPlan,
  kind: OpeningKind,
): { wall: string; at: number } | null {
  const width = kind === "window" ? 1.1 : 0.85;
  const used = (wall: SetWall) =>
    plan.openings.filter((opening) => opening.wall === wall.id).length;
  const walls = [...plan.walls].sort(
    (p, q) => used(p) - used(q) || wallLength(q) - wallLength(p),
  );
  const things = plan.pieces
    .filter(
      (piece) =>
        !KINDS[piece.kind].flat &&
        (kind !== "window" || piece.base + piece.h > WINDOW.sill),
    )
    .map((piece) => footprint(piece));
  const open = (wall: SetWall, at: number, deep: number) => {
    const along = unit(sub(wall.b, wall.a));
    const before = rectangle(
      add(wall.a, scale(along, at)),
      width + 0.1,
      deep * 2,
      bearing({ x: 0, y: 0 }, along) - 90,
    );
    return !things.some((thing) => clash(before, thing));
  };
  const deep = kind === "window" ? 0.6 : 0.85;
  for (const [far, room] of [
    [0.6, deep * 1.8],
    [Infinity, deep],
    [0, 0],
  ])
    for (const wall of walls) {
      const long = wallLength(wall);
      for (let off = 0; off <= Math.min(far, long / 2); off += 0.2)
        for (const from of [long / 2 + off, long / 2 - off]) {
          const at = roomInWall(plan, wall, from, width);
          if (at !== null && (!room || open(wall, at, room)))
            return { wall: wall.id, at };
        }
    }
  return null;
}

/** Put one thing the page mentions on the plan, where the writer says or somewhere likely. */
export function setDown(
  plan: SetPlan,
  item: Pick<TrayItem, "kind" | "name" | "count">,
  words: PageWords[],
  at?: Point,
  spot?: Spot,
): { plan: SetPlan; id: string } | null {
  if (item.kind === "person" || item.kind === "place") return null;
  if (item.kind === "door" || item.kind === "window" || item.kind === "gap") {
    const spot = at ? nearestWall(plan, at) : null;
    const where = spot
      ? { wall: spot.wall.id, at: spot.at }
      : wallFor(plan, item.kind);
    return (
      where &&
      putOpening(plan, item.kind, where.wall, where.at, {
        name: item.name,
        words,
      })
    );
  }
  let next = plan;
  let first = "";
  for (let i = 0; i < Math.min(6, item.count); i++) {
    const fresh = newPiece(item.kind, item.name, at ?? { x: 0, y: 0 }, words);
    const piece =
      at && !i
        ? settle(next, { ...fresh, at: tidyPoint(at) })
        : spotFor(next, fresh, spot);
    next = { ...next, pieces: [...next.pieces, piece] };
    first ||= piece.id;
  }
  return first ? { plan: next, id: first } : null;
}

const FIRST = (kind: TrayItem["kind"]): number => {
  if (kind === "door" || kind === "window" || kind === "gap") return 0;
  if (kind === "person" || kind === "place") return 9;
  const { small, wall, flat, seat } = KINDS[kind];
  return small ? 5 : flat ? 4 : seat && !wall ? 3 : wall ? 1 : 2;
};

const placeOf = (plan: SetPlan, id: string | undefined): Point | null => {
  const piece = plan.pieces.find((item) => item.id === id);
  if (piece) return piece.at;
  const opening = plan.openings.find((item) => item.id === id);
  const wall = opening && plan.walls.find((item) => item.id === opening.wall);
  return opening && wall
    ? add(wall.a, scale(unit(sub(wall.b, wall.a)), opening.at))
    : null;
};

/** A hint in the words, as a spot on this plan. */
export function spotOf(
  plan: SetPlan,
  hint: Hint | undefined,
  idOf: (key: string) => string | undefined,
): Spot {
  if (!hint) return {};
  const [a, b] = (hint.between ?? []).map((key) => placeOf(plan, idOf(key)));
  const near =
    a && b ? mix(a, b, 0.5) : hint.by ? placeOf(plan, idOf(hint.by)) : null;
  const on = hint.on && idOf(hint.on);
  return {
    ...(near ? { near } : {}),
    ...(hint.corner ? { corner: true } : {}),
    ...(hint.middle ? { middle: true } : {}),
    ...(hint.manned ? { out: 0.85 } : {}),
    ...(on ? { on } : {}),
  };
}

/** Four walls nobody has touched yet, pushed out until everything has room. */
export function roomyFor(plan: SetPlan, items: readonly TrayItem[]): SetPlan {
  if (plan.walls.length !== 4 || plan.pieces.length || plan.openings.length)
    return plan;
  let wanted = 0;
  for (const { kind, name, count } of items) {
    if (!(kind in KINDS) || OUTDOORS.has(kind)) continue;
    const { small, flat } = KINDS[kind as PieceKind];
    if (small || flat) continue;
    const size = sizeOf(kind as PieceKind, name);
    wanted += (size.w + 0.9) * (size.d + 0.9) * Math.min(6, count) * 1.8;
  }
  const { x0, y0, x1, y1 } = boundsOf(joints(plan))!;
  const corner = { x: x0, y: y0 };
  const by = Math.sqrt(wanted / ((x1 - x0) * (y1 - y0)));
  if (!(by > 1) || !Number.isFinite(by)) return plan;
  const out = (p: Point) =>
    tidyPoint(add(corner, scale(sub(p, corner), by)), 0.1);
  return {
    ...plan,
    walls: plan.walls.map((wall) => ({
      ...wall,
      a: out(wall.a),
      b: out(wall.b),
    })),
  };
}

/**
 * Set the whole tray down roughly: doors first, small things last, and each
 * thing after whatever the words put it beside.
 */
export function layOut(
  plan: SetPlan,
  items: readonly TrayItem[],
  wordsOf: (item: TrayItem) => PageWords[],
  hints: ReadonlyMap<string, Hint> = new Map(),
  known: (key: string) => string | undefined = () => undefined,
): SetPlan {
  const ids = new Map<string, string>();
  const idOf = (key: string) => ids.get(key) ?? known(key);
  const queue = [...items].sort((p, q) => FIRST(p.kind) - FIRST(q.kind));
  let next = plan;
  while (queue.length) {
    const ready = queue.findIndex((item) => {
      const hint = hints.get(item.key);
      const after = [...(hint?.between ?? []), hint?.by, hint?.on];
      return !queue.some(
        (other) => other !== item && after.includes(other.key),
      );
    });
    const [item] = queue.splice(Math.max(0, ready), 1);
    const down = setDown(
      next,
      item,
      wordsOf(item),
      undefined,
      spotOf(next, hints.get(item.key), idOf),
    );
    if (!down) continue;
    next = down.plan;
    ids.set(item.key, down.id);
  }
  return next;
}

/** What a new name makes of a thing: "stove" on a table makes it a stove. */
export function renamed(piece: SetPiece, name: string): SetPiece {
  const words = name
    .toLocaleLowerCase()
    .split(/[^\p{L}-]+/u)
    .filter(Boolean);
  const kind = kindOfNoun(headOf(words[words.length - 1] ?? ""));
  if (
    !kind ||
    kind === "door" ||
    kind === "window" ||
    kind === "gap" ||
    kind === piece.kind
  )
    return { ...piece, name };
  return {
    ...piece,
    name,
    kind,
    ...(piece.kind === "thing" ? sizeOf(kind, name) : {}),
    ...(KINDS[kind].flame === undefined
      ? { lit: undefined }
      : { lit: piece.lit ?? false }),
  };
}

/** Turn something so its front, or somebody so their face, is that way. */
export const facingFrom = (at: Point, to: Point): number =>
  Math.round(bearing(at, to)) % 360;

export const alongWall = (wall: SetWall, point: Point): number =>
  dot(sub(point, wall.a), unit(sub(wall.b, wall.a)));
