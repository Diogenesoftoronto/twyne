/**
 * The hand the set is drawn in: strokes that run a little long, bow slightly
 * and never shake, and that come out the same every time they are drawn.
 */
import {
  add,
  distance,
  length,
  mix,
  rightOf,
  scale,
  sub,
  unit,
} from "./geometry";
import type { Point } from "./model";

export function seeded(seed: string): () => number {
  let state = 2166136261;
  for (let i = 0; i < seed.length; i++)
    state = Math.imul(state ^ seed.charCodeAt(i), 16777619);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Pen {
  private readonly random: () => number;
  /** `grain` is one screen pixel in the units being drawn in. */
  constructor(
    seed: string,
    private readonly grain: number,
    private readonly places = 1,
  ) {
    this.random = seeded(seed);
  }

  private off = (by: number): number =>
    (this.random() * 2 - 1) * by * this.grain;
  private put = ({ x, y }: Point): string =>
    `${Number(x.toFixed(this.places))} ${Number(y.toFixed(this.places))}`;

  /** One pull of the pen. `past` lets it run on beyond both ends. */
  line(a: Point, b: Point, past = 0): string {
    const long = distance(a, b);
    if (long < this.grain * 0.4) return "";
    const along = unit(sub(b, a));
    const over = (share: number) =>
      past * this.grain * (0.4 + this.random() * 0.6) * share;
    const from = add(a, scale(along, -over(1)));
    const to = add(b, scale(along, over(1)));
    const px = long / this.grain;
    if (px < 14) return `M${this.put(from)}L${this.put(to)}`;
    // A long line bows once; a very long one wanders.
    const bow = Math.min(1.5, 0.35 + px / 260);
    const side = rightOf(along);
    const at = (t: number, by: number) =>
      add(mix(from, to, t), scale(side, by));
    if (px < 170)
      return `M${this.put(from)}Q${this.put(at(0.35 + this.random() * 0.3, this.off(bow * 1.6)))} ${this.put(to)}`;
    const pieces = Math.min(9, Math.max(2, Math.round(px / 130)));
    let path = `M${this.put(from)}`;
    for (let i = 0; i < pieces; i++) {
      const [start, end] = [i / pieces, (i + 1) / pieces];
      const stop = i === pieces - 1 ? to : at(end, this.off(bow * 0.7));
      path += `Q${this.put(at((start + end) / 2, this.off(bow)))} ${this.put(stop)}`;
    }
    return path;
  }

  /** Straight sides, each its own stroke, crossing a little at the corners. */
  shape(points: readonly Point[], past = 1.6): string {
    return points
      .map((p, i) => this.line(p, points[(i + 1) % points.length], past))
      .join("");
  }

  /** A closed soft outline through these points. */
  round(points: readonly Point[], loose = 0.5): string {
    const soft = points.map((p) => ({
      x: p.x + this.off(loose),
      y: p.y + this.off(loose),
    }));
    const half = (i: number) =>
      mix(
        soft[(i + soft.length) % soft.length],
        soft[(i + 1) % soft.length],
        0.5,
      );
    let path = `M${this.put(half(-1))}`;
    soft.forEach((p, i) => (path += `Q${this.put(p)} ${this.put(half(i))}`));
    return path;
  }

  /** An open soft line through these points. */
  curve(points: readonly Point[], loose = 0.4): string {
    if (points.length < 3)
      return points.length === 2 ? this.line(points[0], points[1]) : "";
    const soft = points.map((p) => ({
      x: p.x + this.off(loose),
      y: p.y + this.off(loose),
    }));
    let path = `M${this.put(soft[0])}`;
    for (let i = 1; i < soft.length - 1; i++)
      path += `Q${this.put(soft[i])} ${this.put(i === soft.length - 2 ? soft[i + 1] : mix(soft[i], soft[i + 1], 0.5))}`;
    return path;
  }

  /** Exact, for filling: walls have to meet. */
  solid(points: readonly Point[]): string {
    return points.length ? `M${points.map(this.put).join("L")}Z` : "";
  }

  /** A pencil stroke, that starts and stops where the hand lifts. */
  hatch([a, b]: readonly [Point, Point]): string {
    const long = length(sub(b, a));
    if (long < this.grain * 2) return "";
    const lift = Math.min(0.12, (3 * this.grain) / long);
    return this.line(
      mix(a, b, this.random() * lift),
      mix(b, a, this.random() * lift),
    );
  }
}
