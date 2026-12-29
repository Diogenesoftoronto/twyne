/**
 * Who is in earshot, by a rule a writer can check.
 *
 * A voice has a loudness at one metre and loses 6 decibels each time the
 * distance doubles. Walls, doors, windows and curtains take off more. Sound
 * also goes round, through whatever stands open, and the louder way counts.
 * Then it is weighed against the noise of the place. It is an estimate: it
 * says what is likely, never that a sentence is wrong by a decibel.
 */
import { cross, distance, sub, turnBetween, bearing } from "./geometry";
import {
  firstStop,
  onWall,
  openingsOn,
  type BuiltSet,
  type WallFoot,
} from "./build";
import type { Leaf, Noise, Point, SetOpening } from "./model";

/** Decibels at one metre. */
export const VOICE = {
  whisper: 34,
  murmur: 46,
  talk: 60,
  raised: 70,
  shout: 86,
  step: 42,
} as const;
export type Voice = keyof typeof VOICE;

export const NOISE: Record<Noise, number> = {
  still: 22,
  room: 34,
  busy: 58,
  street: 64,
  storm: 72,
};

const WALL_LOSS = 42;
const DOOR_LOSS: Record<Leaf, number> = { shut: 22, ajar: 8, open: 0 };
const WINDOW_LOSS: Record<Leaf, number> = { shut: 26, ajar: 10, open: 2 };
const CLOTH_LOSS = 4;
const CORNER_LOSS = 5;

export type Heard = "words" | "voice" | "nothing";

export interface Earshot {
  heard: Heard;
  /** At the listener's ear, and above the noise of the place. */
  level: number;
  above: number;
  /** Openings the sound came round by; empty when it came straight. */
  by: string[];
  /** Walls, doors and windows it had to come through. */
  through: string[];
}

export const heardAt = (above: number): Heard =>
  above >= 3 ? "words" : above >= -8 ? "voice" : "nothing";

const openingLoss = (set: BuiltSet, opening: SetOpening): number => {
  const leaf = set.staging.leaves[opening.id] ?? opening.leaf;
  return opening.kind === "gap"
    ? 0
    : (opening.kind === "door" ? DOOR_LOSS : WINDOW_LOSS)[leaf];
};

/** Where a line on the sheet goes through a wall, metres from its start. */
function through(foot: WallFoot, from: Point, to: Point): number | null {
  const along = sub(to, from);
  const turn = cross(along, foot.along);
  if (Math.abs(turn) < 1e-9) return null;
  const t = cross(sub(foot.wall.a, from), foot.along) / turn;
  const at = cross(sub(foot.wall.a, from), along) / turn;
  return t > 1e-6 && t < 1 - 1e-6 && at >= -0.05 && at <= foot.long + 0.05
    ? at
    : null;
}

function straight(
  set: BuiltSet,
  from: Point,
  to: Point,
): { loss: number; through: string[] } {
  let loss = 0;
  const past: string[] = [];
  for (const foot of set.feet.values()) {
    const at = through(foot, from, to);
    if (at === null) continue;
    const hole = openingsOn(foot, set.plan.openings).find(
      (item) => at >= item.from && at <= item.to,
    );
    const taken = hole ? openingLoss(set, hole.opening) : WALL_LOSS;
    loss += taken;
    if (taken) past.push(hole ? hole.opening.id : foot.wall.id);
  }
  const ear = (point: Point) => ({ ...point, z: 1.3 });
  const curtains = set.solids.filter((block) => block.cloth);
  if (curtains.length && firstStop(curtains, ear(from), ear(to)))
    loss += CLOTH_LOSS;
  return { loss, through: past };
}

const spread = (metres: number): number =>
  20 * Math.log10(Math.max(0.3, metres));

export function hears(
  set: BuiltSet,
  from: Point,
  to: Point,
  voice: Voice,
  noise: Noise,
): Earshot {
  const direct = straight(set, from, to);
  let best = {
    level: VOICE[voice] - spread(distance(from, to)) - direct.loss,
    by: [] as string[],
    through: direct.through,
  };
  if (direct.loss > 0) {
    const holes = set.plan.openings
      .flatMap((opening) => {
        const foot = set.feet.get(opening.wall);
        return foot
          ? [{ opening, at: onWall(foot, opening.at), wall: foot }]
          : [];
      })
      .sort(
        (p, q) =>
          distance(p.at, from) +
          distance(p.at, to) -
          distance(q.at, from) -
          distance(q.at, to),
      )
      .slice(0, 9);
    // Clear air between two spots, but for the walls the spots themselves are in.
    const airy = (p: Point, q: Point, own: WallFoot[]) =>
      [...set.feet.values()].every((foot) => {
        if (own.includes(foot)) return true;
        const at = through(foot, p, q);
        return (
          at === null ||
          openingsOn(foot, set.plan.openings).some(
            (item) =>
              at >= item.from &&
              at <= item.to &&
              openingLoss(set, item.opening) === 0,
          )
        );
      });
    const go = (
      at: Point,
      wall: WallFoot | null,
      came: number | null,
      metres: number,
      loss: number,
      by: string[],
    ) => {
      const bend = (next: Point) =>
        came !== null && Math.abs(turnBetween(came, bearing(at, next))) > 30
          ? CORNER_LOSS
          : 0;
      if (by.length && airy(at, to, wall ? [wall] : [])) {
        const level =
          VOICE[voice] - spread(metres + distance(at, to)) - loss - bend(to);
        if (level > best.level)
          best = {
            level,
            by,
            through: by.filter((id) => {
              const hole = holes.find((item) => item.opening.id === id);
              return hole && openingLoss(set, hole.opening) > 0;
            }),
          };
      }
      if (by.length >= 3) return;
      for (const hole of holes) {
        if (by.includes(hole.opening.id)) continue;
        if (!airy(at, hole.at, wall ? [wall, hole.wall] : [hole.wall]))
          continue;
        go(
          hole.at,
          hole.wall,
          bearing(at, hole.at),
          metres + distance(at, hole.at),
          loss + openingLoss(set, hole.opening) + bend(hole.at),
          [...by, hole.opening.id],
        );
      }
    };
    go(from, null, null, 0, 0, []);
  }
  const level = Math.round(best.level * 10) / 10;
  const above = Math.round((best.level - NOISE[noise]) * 10) / 10;
  return { ...best, level, above, heard: heardAt(above) };
}
