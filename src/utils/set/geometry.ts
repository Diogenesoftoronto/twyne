/** Plane geometry on the sheet: x right, y down, angles clockwise from the top. */
import type { Point } from "./model";

export const RAD = Math.PI / 180;
export const EPS = 1e-9;

export const add = (a: Point, b: Point): Point => ({
  x: a.x + b.x,
  y: a.y + b.y,
});
export const sub = (a: Point, b: Point): Point => ({
  x: a.x - b.x,
  y: a.y - b.y,
});
export const scale = (a: Point, k: number): Point => ({
  x: a.x * k,
  y: a.y * k,
});
export const dot = (a: Point, b: Point): number => a.x * b.x + a.y * b.y;
/** Positive when `b` is clockwise of `a` on the sheet, to its right. */
export const cross = (a: Point, b: Point): number => a.x * b.y - a.y * b.x;
export const length = (a: Point): number => Math.hypot(a.x, a.y);
export const distance = (a: Point, b: Point): number =>
  Math.hypot(a.x - b.x, a.y - b.y);
export const mix = (a: Point, b: Point, t: number): Point => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});

export function unit(a: Point): Point {
  const size = length(a);
  return size < EPS ? { x: 0, y: 0 } : { x: a.x / size, y: a.y / size };
}

/** A quarter turn clockwise on the sheet: the right hand of a direction. */
export const rightOf = (a: Point): Point => ({ x: -a.y, y: a.x });

/** 0 is up the sheet, 90 to the right. */
export const heading = (degrees: number): Point => ({
  x: Math.sin(degrees * RAD),
  y: -Math.cos(degrees * RAD),
});

export function bearing(from: Point, to: Point): number {
  return turned(Math.atan2(to.x - from.x, from.y - to.y) / RAD);
}

/** Into 0–360. */
export const turned = (degrees: number): number =>
  ((degrees % 360) + 360) % 360;

/** The shorter turn from one heading to another: −180 to 180, clockwise positive. */
export function turnBetween(from: number, to: number): number {
  const turn = turned(to - from);
  return turn > 180 ? turn - 360 : turn;
}

export function rotate(point: Point, degrees: number): Point {
  const [sin, cos] = [Math.sin(degrees * RAD), Math.cos(degrees * RAD)];
  return { x: point.x * cos - point.y * sin, y: point.x * sin + point.y * cos };
}

/** A rectangle's corners, clockwise from its back left. */
export function rectangle(at: Point, w: number, d: number, turn = 0): Point[] {
  return [
    { x: -w / 2, y: -d / 2 },
    { x: w / 2, y: -d / 2 },
    { x: w / 2, y: d / 2 },
    { x: -w / 2, y: d / 2 },
  ].map((corner) => add(at, rotate(corner, turn)));
}

export function ellipse(
  at: Point,
  w: number,
  d: number,
  turn = 0,
  sides = 16,
): Point[] {
  return Array.from({ length: sides }, (_, i) => {
    const angle = (i * 360) / sides + 180 / sides;
    const on = heading(angle);
    return add(at, rotate({ x: (on.x * w) / 2, y: (on.y * d) / 2 }, turn));
  });
}

/** Where two infinite lines meet, each given by a point and a direction. */
export function meet(p: Point, u: Point, q: Point, v: Point): Point | null {
  const across = cross(u, v);
  if (Math.abs(across) < 1e-7) return null;
  return add(p, scale(u, cross(sub(q, p), v) / across));
}

export function area(polygon: Point[]): number {
  return (
    polygon.reduce(
      (sum, p, i) => sum + cross(p, polygon[(i + 1) % polygon.length]),
      0,
    ) / 2
  );
}

export function centre(points: Point[]): Point {
  return scale(
    points.reduce((sum, p) => add(sum, p), { x: 0, y: 0 }),
    1 / Math.max(1, points.length),
  );
}

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export function boundsOf(points: Point[]): Box | null {
  if (!points.length) return null;
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const { x, y } of points) {
    box.x0 = Math.min(box.x0, x);
    box.y0 = Math.min(box.y0, y);
    box.x1 = Math.max(box.x1, x);
    box.y1 = Math.max(box.y1, y);
  }
  return box;
}

export function contains(polygon: Point[], point: Point, slack = 0): boolean {
  let sign = 0;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i];
    const edge = sub(polygon[(i + 1) % polygon.length], a);
    const side = cross(edge, sub(point, a)) / (length(edge) || 1);
    if (Math.abs(side) <= slack) continue;
    if (sign && Math.sign(side) !== sign) return false;
    sign = Math.sign(side);
  }
  return true;
}

/**
 * The part of the line a→b inside a convex polygon, as fractions of the line,
 * or null when it misses. Touching an edge is a miss.
 */
export function crossing(
  a: Point,
  b: Point,
  polygon: Point[],
): [number, number] | null {
  const along = sub(b, a);
  const clockwise = area(polygon) >= 0 ? 1 : -1;
  let enter = 0;
  let leave = 1;
  for (let i = 0; i < polygon.length; i++) {
    const p = polygon[i];
    const edge = sub(polygon[(i + 1) % polygon.length], p);
    // Positive inside for a clockwise polygon on a sheet whose y runs down.
    const from = cross(edge, sub(a, p)) * clockwise;
    const change = cross(edge, along) * clockwise;
    if (Math.abs(change) < EPS) {
      if (from <= EPS) return null;
      continue;
    }
    const t = -from / change;
    if (change > 0) enter = Math.max(enter, t);
    else leave = Math.min(leave, t);
    if (enter >= leave - EPS) return null;
  }
  return [enter, leave];
}

/** Do two convex polygons overlap by more than `slack`? */
export function clash(p: Point[], q: Point[], slack = 0.01): boolean {
  for (const polygon of [p, q])
    for (let i = 0; i < polygon.length; i++) {
      const axis = rightOf(
        unit(sub(polygon[(i + 1) % polygon.length], polygon[i])),
      );
      const span = (points: Point[]) => {
        const along = points.map((point) => dot(point, axis));
        return [Math.min(...along), Math.max(...along)];
      };
      const [a, b] = [span(p), span(q)];
      if (a[1] - slack <= b[0] || b[1] - slack <= a[0]) return false;
    }
  return true;
}

/** Push a convex polygon's sides outward, keeping its corners sharp. */
export function grow(polygon: Point[], by: number): Point[] {
  const out = area(polygon) >= 0 ? -1 : 1;
  const sides = polygon.map((p, i) => {
    const along = unit(sub(polygon[(i + 1) % polygon.length], p));
    return { p: add(p, scale(rightOf(along), out * by)), along };
  });
  return sides.map((side, i) => {
    const before = sides[(i + sides.length - 1) % sides.length];
    return meet(before.p, before.along, side.p, side.along) ?? side.p;
  });
}

/** The nearest point on a segment, and how far along it lies. */
export function nearestOn(
  point: Point,
  a: Point,
  b: Point,
): { at: Point; t: number; distance: number } {
  const along = sub(b, a);
  const size = dot(along, along);
  const t =
    size < EPS ? 0 : Math.max(0, Math.min(1, dot(sub(point, a), along) / size));
  const at = mix(a, b, t);
  return { at, t, distance: distance(point, at) };
}

/** From a point to a polygon's edge; 0 inside it. */
export function gapTo(point: Point, polygon: Point[]): number {
  if (contains(polygon, point)) return 0;
  return Math.min(
    ...polygon.map(
      (p, i) => nearestOn(point, p, polygon[(i + 1) % polygon.length]).distance,
    ),
  );
}
