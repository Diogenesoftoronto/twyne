/** One look at the set, ready to be painted. The people are left out of it. */
import type { BuiltSet } from "../build";
import { logDepth, type LogDepth } from "../depth-png";
import { CEILING, GROUND, rasterise, type Camera } from "../view";
import { FRAME } from "./contract";

export interface Shot {
  camera: Camera;
  depth: LogDepth;
  /** What can be made out in it, by how much of it each takes up. */
  seen: string[];
  /** To tell later whether the plan has changed in this view. */
  shape: string;
}

export const framed = (camera: Camera): Camera => ({ ...camera, ...FRAME });

const CELLS = { width: 48, height: 27 };
const LEVELS = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
const [NEAREST, FURTHEST] = [0.1, 100];

/** The depths of a view, very small: a letter for each part of the frame. */
export function shapeOf(set: BuiltSet, camera: Camera): string {
  const { depth } = rasterise(set, { ...camera, ...CELLS }, { people: false });
  const span = Math.log(FURTHEST / NEAREST);
  return Array.from(depth, (z) =>
    z
      ? LEVELS[
          Math.max(
            0,
            Math.min(
              LEVELS.length - 1,
              Math.round((Math.log(z / NEAREST) / span) * (LEVELS.length - 1)),
            ),
          )
        ]
      : "-",
  ).join("");
}

/** Whether what is in a view now is not what was in it then. */
export function moved(then: string, now: string): boolean {
  if (then.length !== now.length) return true;
  let off = 0;
  for (let i = 0; i < then.length; i++)
    if (Math.abs(LEVELS.indexOf(then[i]) - LEVELS.indexOf(now[i])) > 1) off++;
  return off > then.length / 100;
}

export function shotOf(set: BuiltSet, from: Camera): Shot | null {
  const camera = framed(from);
  const raster = rasterise(set, camera, { people: false });
  const depth = logDepth(raster);
  if (!depth) return null;
  const share = new Map<string, number>();
  for (const face of raster.face) {
    const id = raster.faces[face]?.id;
    if (id && id !== GROUND && id !== CEILING)
      share.set(id, (share.get(id) ?? 0) + 1);
  }
  const least = raster.face.length / 1500;
  return {
    camera,
    depth,
    seen: [...share]
      .filter(([, area]) => area >= least)
      .sort((a, b) => b[1] - a[1])
      .map(([id]) => id),
    shape: shapeOf(set, camera),
  };
}
