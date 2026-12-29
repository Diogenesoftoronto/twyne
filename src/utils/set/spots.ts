/** A sensible mark beside a thing, for "she stood at the window". */
import {
  add,
  bearing,
  contains,
  distance,
  gapTo,
  grow,
  heading,
  mix,
  rightOf,
  rotate,
  scale,
  sub,
} from "./geometry";
import { onWall, outlineOf, type BuiltSet, type Solid } from "./build";
import type { Point, Pose, SetMark, SetPiece } from "./model";
import { footprint, KINDS } from "./pieces";

const tidy = (mark: SetMark): SetMark => ({
  ...mark,
  at: {
    x: Math.round(mark.at.x * 100) / 100,
    y: Math.round(mark.at.y * 100) / 100,
  },
  facing: Math.round(((mark.facing % 360) + 360) % 360),
});

/** How close a body can come to it. None for what is stepped over or under. */
const berth = (block: Solid): number =>
  block.low > 1.4 || (block.of === "piece" && block.high < 0.25)
    ? 0
    : block.of === "person"
      ? 0.3
      : 0.14;

/** Room for one body here: not in a wall, a cupboard or somebody else. */
export function roomAt(
  set: BuiltSet,
  at: Point,
  ignore: ReadonlySet<string>,
): boolean {
  return !set.solids.some(
    (block) => !ignore.has(block.id) && gapTo(at, block.outline) < berth(block),
  );
}

/**
 * Can one's own feet go straight from here to there? Whatever they are already
 * in or against does not hold them, as long as they come no closer to it. A
 * shut door gives way: this is the writer looking, and nobody in the scene.
 */
function clearWay(set: BuiltSet, from: Point, to: Point): boolean {
  const steps = Math.ceil(distance(from, to) / 0.08);
  return set.solids.every((block) => {
    if (block.of === "leaf") return true;
    let last = gapTo(from, block.outline);
    for (let i = 1; i <= steps; i++) {
      const gap = gapTo(mix(from, to, i / steps), block.outline);
      if (gap < berth(block) && gap < last - 1e-9) return false;
      last = gap;
    }
    return true;
  });
}

/** One's own feet: that far that way, or along whatever is in the way. */
export function strolled(set: BuiltSet, at: Point, by: Point): Point {
  for (const step of [by, { x: by.x, y: 0 }, { x: 0, y: by.y }]) {
    const next = add(at, step);
    if (Math.hypot(step.x, step.y) > 0.01 && clearWay(set, at, next))
      return next;
  }
  return at;
}

function seatOn(set: BuiltSet, piece: SetPiece, person: string): SetMark {
  const across = rotate({ x: 1, y: 0 }, piece.turn);
  const places =
    piece.w > 1.1 && piece.kind !== "bed"
      ? [0, 0.55, -0.55, 1.1, -1.1]
      : [0, 0.5, -0.5];
  const taken = [...set.bodies.values()].filter((body) => body.id !== person);
  const at =
    places
      .filter((off) => Math.abs(off) <= piece.w / 2)
      .map((off) => add(piece.at, scale(across, off)))
      .find((spot) => taken.every((body) => distance(body.at, spot) > 0.4)) ??
    piece.at;
  return { at, facing: piece.turn + 180, pose: "sitting" };
}

/** Where somebody would be if the page says they are at this thing. */
export function markBy(
  set: BuiltSet,
  person: string,
  id: string,
  pose: Pose = "standing",
  how: "by" | "in" | "behind" = "by",
): SetMark | null {
  const now = set.bodies.get(person);
  const ignore = new Set([person]);
  const other = set.bodies.get(id);
  if (other) {
    const from = now ? bearing(other.at, now.at) : other.facing;
    for (const turn of [0, 30, -30, 60, -60, 100, -100, 180]) {
      const at = add(other.at, scale(heading(from + turn), 0.85));
      if (roomAt(set, at, ignore))
        return tidy({ at, facing: bearing(at, other.at), pose });
    }
    return null;
  }
  const opening = set.plan.openings.find((item) => item.id === id);
  const foot = opening && set.feet.get(opening.wall);
  if (opening && foot) {
    const on = onWall(foot, opening.at);
    const off = scale(rightOf(foot.along), foot.wall.thick / 2 + 0.34);
    const sides = [add(on, off), sub(on, off)];
    const [here] = [...sides].sort((p, q) =>
      now
        ? distance(p, now.at) - distance(q, now.at)
        : Number(set.indoors(q)) - Number(set.indoors(p)),
    );
    const out = bearing(here, on);
    if (how === "in" && opening.kind !== "window")
      return tidy({ at: on, facing: out + 180, pose });
    return tidy({
      at: here,
      facing: opening.kind === "window" ? out : out + 180,
      pose,
    });
  }
  const piece = set.plan.pieces.find((item) => item.id === id);
  if (!piece) return null;
  const kind = KINDS[piece.kind];
  // Behind a counter is between it and the wall.
  if (how === "behind") {
    const back = add(
      piece.at,
      rotate({ x: 0, y: -piece.d / 2 - 0.4 }, piece.turn),
    );
    if (roomAt(set, back, ignore))
      return tidy({ at: back, facing: piece.turn + 180, pose });
  }
  if (pose === "lying" && (kind.bed || piece.kind === "sofa"))
    return tidy({ at: piece.at, facing: piece.turn, pose });
  if (pose === "sitting") {
    if (kind.seat) return tidy(seatOn(set, piece, person));
    const chair = set.plan.pieces
      .filter((seat) => KINDS[seat.kind].seat && seat.kind !== "bed")
      .map((seat) => ({ seat, gap: gapTo(seat.at, footprint(piece)) }))
      .filter(({ seat, gap }) => {
        const sat = seatOn(set, seat, person);
        return (
          gap < 0.9 &&
          [...set.bodies.values()].every(
            (body) => body.id === person || distance(body.at, sat.at) > 0.4,
          )
        );
      })
      .sort((p, q) => p.gap - q.gap)[0]?.seat;
    if (chair)
      return tidy({
        ...seatOn(set, chair, person),
        facing: bearing(chair.at, piece.at),
      });
  }
  if (kind.floor || kind.flat)
    return tidy({ at: piece.at, facing: piece.turn + 180, pose });
  const edge = grow(footprint(piece), 0.36);
  const front = add(
    piece.at,
    rotate({ x: 0, y: piece.d / 2 + 0.36 }, piece.turn),
  );
  const spots = [
    front,
    ...edge.map((corner, i) => mix(corner, edge[(i + 1) % edge.length], 0.5)),
    ...edge,
  ].filter(
    (spot) => roomAt(set, spot, ignore) && !contains(footprint(piece), spot),
  );
  const at = now
    ? [...spots].sort((p, q) => distance(p, now.at) - distance(q, now.at))[0]
    : spots[0];
  return at ? tidy({ at, facing: bearing(at, piece.at), pose }) : null;
}

/** How far somebody's hands are from a thing: 0 when they are on it. */
export function gapBetween(
  set: BuiltSet,
  person: string,
  id: string,
): number | null {
  const body = set.bodies.get(person);
  if (!body) return null;
  const other = set.bodies.get(id);
  if (other) return distance(body.at, other.at);
  const outline = outlineOf(set, id);
  return outline && gapTo(body.at, outline);
}
