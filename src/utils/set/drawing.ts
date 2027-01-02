/**
 * The plan, drawn: what the store room holds, seen from above, in ink.
 *
 * The sheet is in centimetres. Everything here returns SVG markup that takes
 * its colours from classes, so it is the same drawing in every theme, on the
 * board, in the slip and beside the line.
 */
import {
  add,
  area,
  bearing,
  boundsOf,
  clash,
  distance,
  ellipse,
  grow,
  heading,
  mix,
  rectangle,
  rightOf,
  rotate,
  scale,
  sub,
  unit,
  type Box,
} from "./geometry";
import {
  buildSet,
  LEAF_ANGLE,
  leafOf,
  onWall,
  openingsOn,
  outlineOf,
  type BuiltSet,
  type WallFoot,
} from "./build";
import { hatch, sunlit } from "./light";
import { hiddenAt, type Eyes } from "./sight";
import {
  emptyPlan,
  newOpening,
  newWall,
  type Point,
  type SetPiece,
} from "./model";
import { Pen } from "./pen";
import { footprint, isRound, KINDS, sizeOf, type Nouned } from "./pieces";

export const CM = 100;
const cm = (p: Point): Point => scale(p, CM);
const path = (name: string, d: string): string =>
  d ? `<path class="set-${name}" d="${d}"/>` : "";

interface Marks {
  /** Paper, so nothing underneath shows through. */
  body: string;
  ink: string;
  fine: string;
  /** Fire and lamplight. */
  warm: string;
}

function symbol(
  piece: SetPiece,
  lit: boolean,
  grain: number,
  small: boolean,
): Marks {
  const { w, d, turn, kind } = piece;
  const pen = new Pen(`${piece.id}:${kind}`, grain);
  const at = (x: number, y: number): Point =>
    cm(add(piece.at, rotate({ x, y }, turn)));
  const [L, R, T, B] = [-w / 2, w / 2, -d / 2, d / 2];
  const line = (x0: number, y0: number, x1: number, y1: number, past = 0) =>
    pen.line(at(x0, y0), at(x1, y1), past);
  const rect = (x0: number, y0: number, x1: number, y1: number, past = 1.6) =>
    pen.shape([at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1)], past);
  const oval = (
    x: number,
    y: number,
    across: number,
    deep: number,
    sides = 14,
  ) =>
    pen.round(
      ellipse({ x: 0, y: 0 }, across, deep, 0, sides).map((p) =>
        at(x + p.x, y + p.y),
      ),
    );
  /** A rectangle with its corners eased. */
  const soft = (x0: number, y0: number, x1: number, y1: number, r: number) => {
    const k = Math.min(r, (x1 - x0) / 2, (y1 - y0) / 2);
    return pen.round(
      [
        [x0, y0 + k],
        [x0, y0],
        [x0 + k, y0],
        [x1 - k, y0],
        [x1, y0],
        [x1, y0 + k],
        [x1, y1 - k],
        [x1, y1],
        [x1 - k, y1],
        [x0 + k, y1],
        [x0, y1],
        [x0, y1 - k],
      ].map(([x, y]) => at(x, y)),
      0.3,
    );
  };
  const out: Marks = {
    body:
      KINDS[kind].flat || kind === "tree"
        ? ""
        : pen.solid(footprint(piece).map(cm)),
    ink: "",
    fine: "",
    warm: "",
  };
  const across = (
    from: number,
    to: number,
    count: number,
    draw: (x: number) => string,
  ) =>
    Array.from({ length: count }, (_, i) =>
      draw(from + ((i + 0.5) * (to - from)) / count),
    ).join("");

  switch (kind) {
    case "table":
      if (isRound(piece)) {
        out.ink = oval(0, 0, w, d, 18);
        out.fine = small ? "" : oval(0, 0, w - 0.12, d - 0.12, 16);
      } else {
        out.ink = rect(L, T, R, B);
        if (!small)
          out.fine =
            line(L + 0.06, B - 0.07, R - 0.06, B - 0.07) +
            line(R - 0.07, T + 0.06, R - 0.07, B - 0.07);
      }
      break;
    case "desk":
      out.ink = rect(L, T, R, B);
      if (!small)
        out.fine =
          line(L + 0.36, T + 0.05, L + 0.36, B - 0.05) +
          line(R - 0.36, T + 0.05, R - 0.36, B - 0.05) +
          rect(-0.22, B - 0.4, 0.22, B - 0.08, 0);
      break;
    case "counter":
      out.ink = rect(L, T, R, B);
      out.fine = line(L + 0.03, B - 0.1, R - 0.03, B - 0.1);
      break;
    case "chair":
      out.ink =
        soft(L, T + 0.05, R, B, 0.09) +
        line(L - 0.01, T, R + 0.01, T, 0.6) +
        line(L, T + 0.045, R, T + 0.045);
      if (w > 0.7)
        out.fine =
          line(L + 0.15, T + 0.1, L + 0.15, B - 0.03) +
          line(R - 0.15, T + 0.1, R - 0.15, B - 0.03);
      break;
    case "stool":
      out.ink = oval(0, 0, w, d, 12);
      out.fine = small ? "" : oval(0, 0, w * 0.55, d * 0.55, 10);
      break;
    case "sofa":
      out.ink =
        soft(L, T, R, B, 0.12) + line(L + 0.17, T + 0.24, R - 0.17, T + 0.24);
      out.fine =
        line(L + 0.17, T + 0.22, L + 0.17, B - 0.05) +
        line(R - 0.17, T + 0.22, R - 0.17, B - 0.05) +
        across(L + 0.17, R - 0.17, Math.max(1, Math.round(w / 0.75)) - 1, (x) =>
          line(x, T + 0.27, x, B - 0.04),
        );
      break;
    case "bench":
      out.ink = rect(L, T, R, B);
      out.fine = line(L + 0.03, 0, R - 0.03, 0);
      break;
    case "bed": {
      const pillows = w > 1.15 ? 2 : 1;
      out.ink = soft(L, T, R, B, 0.05) + line(L - 0.02, T, R + 0.02, T, 1);
      out.ink += line(L + 0.02, T + d * 0.33, R - 0.02, T + d * 0.33);
      for (let i = 0; i < pillows; i++) {
        const middle = L + ((i + 0.5) * w) / pillows;
        const half = Math.min(0.3, (w / pillows) * 0.4);
        out.fine += soft(middle - half, T + 0.1, middle + half, T + 0.42, 0.1);
      }
      if (!small)
        out.fine += line(
          R - w * 0.32,
          T + d * 0.33,
          R - 0.03,
          T + d * 0.33 + w * 0.3,
        );
      break;
    }
    case "shelf":
      out.ink = rect(L, T, R, B);
      if (/wardrobe|cupboard|cabinet|armoire|locker|larder/i.test(piece.name))
        out.fine =
          line(0, T + 0.02, 0, B) +
          line(-0.05, B + 0.03, -0.05, B - 0.03) +
          line(0.05, B + 0.03, 0.05, B - 0.03);
      else if (!small)
        out.fine = across(L + 0.04, R - 0.04, Math.round(w / 0.075), (x) =>
          line(
            x,
            T + 0.05,
            x + 0.012,
            B - 0.05 - (Math.abs(Math.sin(x * 91)) * d) / 4,
          ),
        );
      break;
    case "chest":
      out.ink = /barrel|cask/i.test(piece.name)
        ? oval(0, 0, w, d) + oval(0, 0, w * 0.72, d * 0.72)
        : rect(L, T, R, B);
      if (!small && !/barrel|cask/i.test(piece.name))
        out.fine =
          line(L + 0.02, T + d * 0.28, R - 0.02, T + d * 0.28) +
          rect(-0.05, B - 0.06, 0.05, B + 0.02, 0);
      break;
    case "hearth":
      out.ink = rect(L, T, R, B);
      out.fine =
        line(L + 0.16, B, L + 0.26, T + 0.12) +
        line(L + 0.26, T + 0.12, R - 0.26, T + 0.12) +
        line(R - 0.26, T + 0.12, R - 0.16, B);
      if (lit)
        out.warm = [-0.14, 0.02, 0.16]
          .map((x, i) =>
            pen.curve(
              [
                [x - 0.05, B - 0.08],
                [x - 0.09, 0.02],
                [x + 0.02, -0.02],
                [x - 0.01, T + 0.16 - i * 0.01],
                [x + 0.09, 0],
                [x + 0.05, B - 0.08],
              ].map(([px, py]) => at(px * Math.min(1, w), py)),
            ),
          )
          .join("");
      break;
    case "lamp":
      out.ink = oval(0, 0, Math.max(w, 0.2), Math.max(d, 0.2), 10);
      out.fine = oval(0, 0, 0.08, 0.08, 8);
      if (lit)
        out.warm = Array.from({ length: 8 }, (_, i) => {
          const way = heading(i * 45 + 14);
          return line(
            way.x * (w / 2 + 0.06),
            way.y * (w / 2 + 0.06),
            way.x * (w / 2 + 0.2),
            way.y * (w / 2 + 0.2),
          );
        }).join("");
      break;
    case "stairs": {
      const treads = Math.max(3, Math.round(d / 0.27));
      out.ink = rect(L, T, R, B, 1);
      out.fine =
        Array.from({ length: treads - 1 }, (_, i) => {
          const y = T + ((i + 1) * d) / treads;
          return line(L, y, R, y);
        }).join("") +
        line(0, B - 0.12, 0, T + 0.16) +
        line(0, T + 0.16, -0.09, T + 0.3) +
        line(0, T + 0.16, 0.09, T + 0.3);
      break;
    }
    case "platform":
      out.ink = rect(L, T, R, B);
      out.fine = rect(L + 0.08, T + 0.08, R - 0.08, B - 0.08, 0);
      break;
    case "screen": {
      const folds = Math.max(3, Math.round(w / 0.3));
      const points = Array.from({ length: folds * 2 + 1 }, (_, i) =>
        at(L + (i * w) / (folds * 2), i % 2 ? 0.07 : -0.05),
      );
      out.body = "";
      out.ink = /curtain|drape|tapestry/i.test(piece.name)
        ? pen.curve(points, 0.2)
        : points.map((p, i) => (i ? pen.line(points[i - 1], p) : "")).join("");
      break;
    }
    case "mirror":
      out.ink = rect(L, T, R, B, 0.6);
      out.fine = across(L, R, Math.max(3, Math.round(w / 0.12)), (x) =>
        line(x - 0.03, B + 0.03, x + 0.03, B + 0.1),
      );
      break;
    case "sink":
      out.ink = rect(L, T, R, B, 0.8);
      out.fine =
        oval(0, 0.03, w * 0.68, d * 0.56) + line(0, T + 0.03, 0, T + 0.13);
      break;
    case "bath":
      out.ink = soft(L, T, R, B, 0.12);
      out.fine =
        soft(L + 0.08, T + 0.08, R - 0.08, B - 0.08, 0.22) +
        oval(0, B - 0.24, 0.05, 0.05, 6);
      break;
    case "piano":
      out.ink = rect(L, T, R, B) + line(L, 0.02, R, 0.02);
      if (!small)
        out.fine =
          line(L + 0.08, B - 0.05, R - 0.08, B - 0.05) +
          across(L + 0.08, R - 0.08, Math.round(w / 0.07), (x) =>
            line(x, 0.06, x, B - 0.05),
          );
      break;
    case "statue":
      out.ink = rect(L, T, R, B);
      if (piece.h > 1.4)
        out.fine =
          oval(0, 0, w * 0.55, d * 0.45) + oval(0, 0, w * 0.24, w * 0.24, 8);
      break;
    case "well":
      out.ink = oval(0, 0, w, d, 20) + oval(0, 0, w * 0.68, d * 0.68, 16);
      out.fine = hatch(
        { x0: -w * 0.3, y0: -w * 0.3, x1: w * 0.3, y1: w * 0.3 },
        40,
        0.09,
        0.05,
        (p) => Math.hypot(p.x, p.y) < w * 0.31,
      )
        .map(([p, q]) => pen.line(at(p.x, p.y), at(q.x, q.y)))
        .join("");
      break;
    case "tree":
    case "hedge": {
      const lobes =
        kind === "tree"
          ? Math.max(9, Math.round((w * Math.PI) / 0.75))
          : Math.max(8, Math.round((w + d) / 0.35));
      const ring =
        kind === "tree"
          ? ellipse({ x: 0, y: 0 }, w * 0.9, d * 0.9, 0, lobes)
          : along(L, T, R, B, lobes);
      const middle = { x: 0, y: 0 };
      out.ink = pen.round(
        ring
          .flatMap((p, i) => {
            const q = ring[(i + 1) % ring.length];
            const out_ = scale(
              unit(sub(mix(p, q, 0.5), middle)),
              kind === "tree" ? w * 0.075 : 0.09,
            );
            return [
              mix(p, q, 0.04),
              add(mix(p, q, 0.28), out_),
              add(mix(p, q, 0.72), out_),
              mix(p, q, 0.96),
            ];
          })
          .map((p) => at(p.x, p.y)),
        0.8,
      );
      if (kind === "tree") {
        out.body = "";
        out.fine =
          oval(0, 0, Math.min(0.5, w * 0.11), Math.min(0.5, w * 0.11), 8) +
          Array.from({ length: small ? 4 : 9 }, (_, i) => {
            const p = scale(heading(i * 137.5), w * (0.16 + 0.028 * i));
            return pen.curve([
              at(p.x - 0.12, p.y),
              at(p.x, p.y - 0.1),
              at(p.x + 0.12, p.y),
            ]);
          }).join("");
      }
      break;
    }
    case "water": {
      const rows = Math.max(2, Math.round(d / 0.6));
      for (let row = 0; row < rows; row++) {
        const y = T + ((row + 0.5) * d) / rows;
        const waves = Math.max(1, Math.round(w / 2.2));
        for (let i = 0; i < waves; i++) {
          const x = L + ((i + 0.5 + (row % 2) * 0.35) * w) / waves;
          if (x > R - 0.4) continue;
          const by = Math.min(0.32, w / waves / 3);
          out.fine += pen.curve([
            at(x - by, y),
            at(x - by / 2, y - 0.07),
            at(x, y),
            at(x + by / 2, y + 0.07),
            at(x + by, y),
          ]);
        }
      }
      out.ink = isRound(piece)
        ? oval(0, 0, w, d, 20)
        : line(L, T, R, T) + line(R, B, L, B);
      break;
    }
    case "rug":
      out.fine =
        rect(L, T, R, B, 0) +
        (small ? "" : rect(L + 0.12, T + 0.12, R - 0.12, B - 0.12, 0));
      if (!small)
        for (const [x, way] of [
          [L, -1],
          [R, 1],
        ] as const)
          out.fine += Array.from({ length: Math.round(d / 0.09) }, (_, i) =>
            line(x, T + 0.045 + i * 0.09, x + way * 0.07, T + 0.05 + i * 0.09),
          ).join("");
      break;
    case "car":
      out.ink = soft(L, T, R, B, 0.45);
      out.fine =
        line(L + 0.2, T + d * 0.3, R - 0.2, T + d * 0.3) +
        line(L + 0.3, T + d * 0.38, R - 0.3, T + d * 0.38) +
        line(L + 0.3, T + d * 0.76, R - 0.3, T + d * 0.76) +
        line(L + 0.2, T + d * 0.3, L + 0.3, T + d * 0.38) +
        line(R - 0.2, T + d * 0.3, R - 0.3, T + d * 0.38);
      break;
    case "boat": {
      const hull = [
        [0, T],
        [R * 0.7, T + d * 0.2],
        [R, T + d * 0.45],
        [R * 0.86, B],
        [L * 0.86, B],
        [L, T + d * 0.45],
        [L * 0.7, T + d * 0.2],
      ].map(([x, y]) => at(x, y));
      out.body = pen.solid(hull);
      out.ink = pen.round(hull, 0.3);
      out.fine =
        line(L * 0.86, T + d * 0.42, R * 0.86, T + d * 0.42) +
        line(L * 0.9, T + d * 0.68, R * 0.9, T + d * 0.68);
      break;
    }
    default:
      out.ink = isRound(piece) ? oval(0, 0, w, d) : rect(L, T, R, B, 0.8);
  }
  return out;
}

/** Points along a rectangle's edge, evenly spread. */
function along(
  L: number,
  T: number,
  R: number,
  B: number,
  count: number,
): Point[] {
  const corners = rectangle({ x: (L + R) / 2, y: (T + B) / 2 }, R - L, B - T);
  const round = 2 * (R - L + B - T);
  return Array.from({ length: count }, (_, i) => {
    let left = (i * round) / count;
    for (let k = 0; k < 4; k++) {
      const [p, q] = [corners[k], corners[(k + 1) % 4]];
      const long = distance(p, q);
      if (left <= long) return mix(p, q, left / long);
      left -= long;
    }
    return corners[0];
  });
}

function wallMarks(
  foot: WallFoot,
  set: BuiltSet,
  grain: number,
): Marks & { fill: string } {
  const { wall } = foot;
  const pen = new Pen(wall.id, grain);
  const out = { body: "", ink: "", fine: "", warm: "", fill: "" };
  const half = scale(rightOf(foot.along), wall.thick / 2);
  const edge = (at: number): [Point, Point] => {
    const on = onWall(foot, at);
    return [sub(on, half), add(on, half)];
  };
  const run = (from: number, to: number) => {
    const [a0, a1] = from <= 0 ? [foot.aLeft, foot.aRight] : edge(from);
    const [b0, b1] = to >= foot.long ? [foot.bLeft, foot.bRight] : edge(to);
    const outline = [a0, b0, b1, a1].map(cm);
    if (area(outline) === 0) return;
    if (wall.height >= 1.3) out.fill += pen.solid(outline);
    else out.body += pen.solid(outline);
    out.ink +=
      pen.line(outline[0], outline[1], 1) + pen.line(outline[3], outline[2], 1);
    if (from > 0 || foot.aFree) out.ink += pen.line(outline[0], outline[3], 1);
    if (to < foot.long || foot.bFree)
      out.ink += pen.line(outline[1], outline[2], 1);
    if (wall.height < 1.3)
      for (let at = from + 0.1; at < to; at += 0.16) {
        const [p, q] = [edge(at)[0], edge(Math.min(to, at + 0.09))[1]];
        out.fine += pen.line(cm(p), cm(q));
      }
  };
  let clear = 0;
  for (const { opening, from, to } of openingsOn(foot, set.plan.openings)) {
    if (from > clear + 1e-4) run(clear, from);
    clear = to;
    const [a0, a1] = edge(from);
    const [b0, b1] = edge(to);
    if (opening.kind === "window") {
      out.fine += pen.line(cm(a0), cm(b0)) + pen.line(cm(a1), cm(b1));
      out.ink += pen.line(cm(mix(a0, a1, 0.5)), cm(mix(b0, b1, 0.5)));
    } else if (opening.kind === "gap") {
      out.fine += pen.line(cm(mix(a0, a1, 0.5)), cm(mix(b0, b1, 0.5)));
    } else {
      const leaf = set.staging.leaves[opening.id] ?? opening.leaf;
      const stands = leafOf(foot, opening, leaf);
      const end = add(stands.hinge, scale(stands.along, stands.width));
      const thin = scale(rightOf(stands.along), 0.022);
      const board = [
        add(stands.hinge, thin),
        add(end, thin),
        sub(end, thin),
        sub(stands.hinge, thin),
      ];
      out.fill += pen.solid(board.map(cm));
      if (leaf !== "shut") {
        const shut = leafOf(foot, opening, "shut");
        const way = opening.side * (opening.hinge === "a" ? 1 : -1);
        out.fine += pen.curve(
          Array.from({ length: 9 }, (_, i) =>
            cm(
              add(
                stands.hinge,
                scale(
                  rotate(shut.along, (way * LEAF_ANGLE[leaf] * i) / 8),
                  stands.width,
                ),
              ),
            ),
          ),
          0.2,
        );
      } else out.fine += pen.line(cm(a0), cm(b0)) + pen.line(cm(a1), cm(b1));
    }
  }
  if (foot.long > clear + 1e-4) run(clear, foot.long);
  return out;
}

const ORDER = (piece: SetPiece): number => {
  const kind = KINDS[piece.kind];
  if (piece.kind === "tree") return 9;
  return (
    (kind.wet ? 0 : kind.flat ? 1 : kind.floor ? 2 : kind.small ? 6 : 4) +
    piece.base
  );
};

/** Walls, openings and furniture. `grain` is centimetres to the pixel. */
export function drawPlan(set: BuiltSet, grain: number, small = false): string {
  let out = "";
  for (const piece of [...set.plan.pieces].sort(
    (p, q) => ORDER(p) - ORDER(q),
  )) {
    const lit = set.staging.lamps[piece.id] ?? piece.lit ?? false;
    const marks = symbol(piece, lit, grain, small);
    out += `<g class="set-piece" data-piece="${escape(piece.id)}">${path("paper", marks.body)}${path("fine", marks.fine)}${path("ink", marks.ink)}${path("warm", marks.warm)}${piece.kind === "pillar" ? path("wall", new Pen(piece.id, grain).solid(footprint(piece).map(cm))) : ""}</g>`;
  }
  const walls = [...set.feet.values()].map((foot) =>
    wallMarks(foot, set, grain),
  );
  const all = (pick: (marks: (typeof walls)[number]) => string) =>
    walls.map(pick).join("");
  return `${out}<g class="set-walls">${path(
    "paper",
    all((w) => w.body),
  )}${path(
    "wall",
    all((w) => w.fill),
  )}${path(
    "fine",
    all((w) => w.fine),
  )}${path(
    "ink",
    all((w) => w.ink),
  )}</g>`;
}

const escape = (text: string): string =>
  text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * What the sheet has to show: the plan and everybody on it, with a margin.
 * What lies outside a room, such as the river in its window, runs off the edge.
 */
export function sheetOf(set: BuiltSet, margin = 0.6): Box {
  const indoors = set.feet.size > 2;
  const box = boundsOf([
    ...[...set.feet.values()].flatMap((foot) => [
      foot.aLeft,
      foot.aRight,
      foot.bLeft,
      foot.bRight,
    ]),
    ...set.plan.pieces.flatMap((piece) =>
      indoors && !set.indoors(piece.at) ? [] : footprint(piece),
    ),
    ...[...set.bodies.values()].flatMap((body) => body.outline),
  ]);
  if (!box) return { x0: -4, y0: -3, x1: 4, y1: 3 };
  return {
    x0: box.x0 - margin,
    y0: box.y0 - margin,
    x1: box.x1 + margin,
    y1: box.y1 + margin,
  };
}

const strokes = (
  name: string,
  seed: string,
  lines: [Point, Point][],
  grain: number,
): string => {
  const pen = new Pen(seed, grain);
  return path(name, lines.map(([p, q]) => pen.hatch([cm(p), cm(q)])).join(""));
};

/** Pencil where the sun falls on the floor, lying along the light. */
export function drawSun(
  set: BuiltSet,
  toward: number,
  altitude: number,
  grain: number,
): string {
  if (altitude <= 0.5) return "";
  const box = sheetOf(set, 0.2);
  const size = Math.max(box.x1 - box.x0, box.y1 - box.y0);
  const roofed = set.plan.roof !== null && set.plan.walls.length > 2;
  const gap = Math.max(
    roofed ? 0.09 : 0.24,
    size / (roofed ? 90 : 46),
    (grain * 4.5) / CM,
  );
  const step = Math.max(0.12, size / 90);
  return strokes(
    "sun",
    "sun",
    hatch(
      box,
      toward,
      gap,
      step,
      (at) =>
        (!roofed || set.indoors(at)) &&
        sunlit(set, toward, altitude, { ...at, z: 0.02 }),
    ),
    grain,
  );
}

/** The ground these eyes cannot see somebody standing on. */
export function drawHidden(set: BuiltSet, eyes: Eyes, grain: number): string {
  const box = sheetOf(set, 0.2);
  const size = Math.max(box.x1 - box.x0, box.y1 - box.y0);
  const inside = set.indoors(eyes.eye);
  return strokes(
    "hidden",
    `hidden:${eyes.id}`,
    hatch(
      box,
      32,
      Math.max(0.17, size / 56, (grain * 7) / CM),
      Math.max(0.14, size / 70),
      (at) => (!inside || set.indoors(at)) && hiddenAt(set, eyes, at),
    ),
    grain,
  );
}

/** Footprints along the way somebody went, left and right. */
export function drawSteps(
  points: readonly Point[],
  grain: number,
  step = 0.62,
): string {
  const pen = new Pen("steps", grain);
  let left = step * 0.6;
  let foot = 1;
  let out = "";
  for (let i = 1; i < points.length; i++) {
    const [from, to] = [points[i - 1], points[i]];
    const long = distance(from, to);
    if (long < 1e-6) continue;
    const way = unit(sub(to, from));
    for (let at = left; at < long; at += step) {
      const on = add(
        add(from, scale(way, at)),
        scale(rightOf(way), 0.085 * foot),
      );
      const turn = bearing({ x: 0, y: 0 }, way) + foot * 7;
      out += pen.round(ellipse(on, 0.095, 0.24, turn, 8).map(cm), 0.3);
      foot = -foot;
    }
    left = step - ((long - left) % step);
    if (left === step) left = 0;
  }
  return path("steps", out);
}

/** From the eyes to what stops them, then on, broken, to what they cannot see. */
export function drawLine(
  from: Point,
  to: Point,
  stop: Point | null,
  grain: number,
): string {
  const pen = new Pen("line", grain);
  if (!stop) return path("sight", pen.line(cm(from), cm(to)));
  const way = unit(sub(to, from));
  const side = rightOf(way);
  const k = (grain * 5) / CM;
  const cross = [1, -1]
    .map((s) =>
      pen.line(
        cm(add(stop, add(scale(way, k), scale(side, s * k)))),
        cm(sub(stop, add(scale(way, k), scale(side, s * k)))),
      ),
    )
    .join("");
  return (
    path("sight", pen.line(cm(from), cm(stop))) +
    path("unseen", pen.line(cm(stop), cm(to))) +
    path("stop", cross)
  );
}

/** Two pencil lines at the edges of what they see without turning. */
export function drawField(eyes: Eyes, reach: number, grain: number): string {
  const pen = new Pen(`field:${eyes.id}`, grain);
  return path(
    "field",
    [-60, 60]
      .map((off) => {
        const way = heading(eyes.facing + off);
        return pen.line(
          cm(add(eyes.eye, scale(way, 0.35))),
          cm(add(eyes.eye, scale(way, reach))),
        );
      })
      .join(""),
  );
}

/** Somebody seen from above, at the origin and facing up the sheet. */
export function drawPerson(id: string, pose: string, grain: number): string {
  const pen = new Pen(id, grain);
  const put = (points: Point[]) => points.map(cm);
  const outline = (name: string, points: Point[]) =>
    path(name, pen.round(put(points), 0.2));
  // The hair is at the back, so the face says which way they are turned.
  const headAt = (y: number) =>
    path(
      "nose",
      pen.curve(
        put([
          { x: -0.045, y: y - 0.1 },
          { x: 0, y: y - 0.185 },
          { x: 0.045, y: y - 0.1 },
        ]),
        0,
      ),
    ) +
    outline("face", ellipse({ x: 0, y }, 0.23, 0.26, 0, 14)) +
    path(
      "head",
      pen.round(
        put([
          { x: -0.115, y: y - 0.03 },
          { x: -0.06, y: y - 0.065 },
          { x: 0.02, y: y - 0.06 },
          { x: 0.08, y: y - 0.07 },
          { x: 0.115, y: y - 0.03 },
          { x: 0.115, y: y + 0.05 },
          { x: 0.07, y: y + 0.12 },
          { x: 0, y: y + 0.135 },
          { x: -0.07, y: y + 0.12 },
          { x: -0.115, y: y + 0.05 },
        ]),
        0,
      ),
    );
  if (pose === "lying")
    return (
      outline("person", [
        { x: -0.2, y: -0.44 },
        { x: 0.2, y: -0.44 },
        { x: 0.21, y: 0 },
        { x: 0.13, y: 0.85 },
        { x: -0.13, y: 0.85 },
        { x: -0.21, y: 0 },
      ]) + headAt(-0.62)
    );
  const legs = (from: number, to: number, spread: number) =>
    path(
      "legs",
      [-1, 1]
        .map((side) =>
          pen.line(
            cm({ x: side * 0.095, y: from }),
            cm({ x: side * spread, y: to }),
          ),
        )
        .join(""),
    );
  const shoes = [-1, 1]
    .map((side) =>
      outline(
        "shoe",
        ellipse({ x: side * 0.075, y: -0.135 }, 0.08, 0.15, side * 5, 8),
      ),
    )
    .join("");
  // Square at the shoulder: an oval with a head in it is an eye.
  const shoulders = [
    { x: -0.25, y: -0.125 },
    { x: -0.1, y: -0.1 },
    { x: 0.1, y: -0.1 },
    { x: 0.25, y: -0.125 },
    { x: 0.285, y: -0.01 },
    { x: 0.24, y: 0.12 },
    { x: 0.08, y: 0.145 },
    { x: -0.08, y: 0.145 },
    { x: -0.24, y: 0.12 },
    { x: -0.285, y: -0.01 },
  ];
  return (
    (pose === "sitting"
      ? legs(-0.1, -0.46, 0.11)
      : pose === "kneeling"
        ? legs(0.1, 0.4, 0.1)
        : // Too small to be shoes, they are ears.
          0.5 * CM > grain * 40
          ? shoes
          : "") +
    outline("person", shoulders) +
    headAt(0)
  );
}

/** Ringed in pencil: what the hand is on. */
export function drawRing(set: BuiltSet, id: string, grain: number): string {
  const pen = new Pen(`ring:${id}`, grain);
  const outline = outlineOf(set, id);
  if (!outline) return "";
  if (set.bodies.has(id)) {
    const { at } = set.bodies.get(id)!;
    const size = Math.max(0.92, (grain * 40) / CM);
    return path(
      "ring",
      pen.round(ellipse(at, size, size * 0.94, 0, 14).map(cm), 1.6),
    );
  }
  return path("ring", pen.shape(grow(outline, (grain * 5) / CM).map(cm), 5));
}

/** A line or a room on its way to being walls. */
export function drawGhost(
  from: Point,
  to: Point,
  room: boolean,
  grain: number,
): string {
  const pen = new Pen("ghost", grain);
  const ends = room
    ? [from, { x: to.x, y: from.y }, to, { x: from.x, y: to.y }].map(cm)
    : [cm(from), cm(to)];
  return path(
    "ghost",
    room ? pen.shape(ends, 5) : pen.line(ends[0], ends[1], 5),
  );
}

const alone = new Map<string, { box: string; svg: string }>();

/** One thing by itself: on a slip in the tray, or a shelf in the store room. */
export function drawAlone(
  kind: Nouned | "person",
  name: string = kind,
  pixels = 40,
): { box: string; svg: string } {
  const key = `${kind}|${name}|${pixels}`;
  const known = alone.get(key);
  if (known) return known;
  let plan = emptyPlan(null);
  let reach: Box | null = null;
  if (kind === "door" || kind === "window" || kind === "gap") {
    const wall = {
      ...newWall({ x: -0.85, y: 0 }, { x: 0.85, y: 0 }),
      id: "wall",
    };
    const opening = newOpening(kind, wall, 0.85, {
      id: kind,
      side: -1,
      leaf: kind === "door" ? "open" : "shut",
    });
    plan = { ...plan, walls: [wall], openings: [opening] };
    reach = { x0: -0.95, y0: -0.95, x1: 0.95, y1: 0.35 };
  } else if (kind !== "person") {
    const piece: SetPiece = {
      id: name,
      kind,
      name,
      at: { x: 0, y: 0 },
      turn: 0,
      ...sizeOf(kind, name),
      base: 0,
      words: [],
      ...(KINDS[kind].flame === undefined ? {} : { lit: true }),
    };
    plan = { ...plan, pieces: [piece] };
    reach = boundsOf(footprint(piece))!;
    if (piece.kind === "lamp") reach = { x0: -0.4, y0: -0.4, x1: 0.4, y1: 0.4 };
  }
  reach ??= { x0: -0.32, y0: -0.32, x1: 0.32, y1: 0.32 };
  const size = Math.max(reach.x1 - reach.x0, reach.y1 - reach.y0) * 1.12;
  const middle = { x: (reach.x0 + reach.x1) / 2, y: (reach.y0 + reach.y1) / 2 };
  const grain = (size * CM) / pixels;
  const drawn = {
    box: [middle.x - size / 2, middle.y - size / 2, size, size]
      .map((at) => Math.round(at * CM * 10) / 10)
      .join(" "),
    svg:
      kind === "person"
        ? drawPerson("somebody", "standing", grain)
        : drawPlan(buildSet(plan), grain, true),
  };
  alone.set(key, drawn);
  return drawn;
}

/** A length to put under the drawing: 1, 2, 5, 10 … metres or feet. */
export function scaleBar(
  pixelsPerMetre: number,
  unit: number,
): { count: number; pixels: number } {
  const wanted = 110;
  const each = pixelsPerMetre * unit;
  const power = 10 ** Math.floor(Math.log10(wanted / each));
  const count =
    [5, 2, 1].map((n) => n * power).find((n) => n * each <= wanted) ?? power;
  return { count, pixels: count * each };
}

interface Spot {
  at: Point;
  turn: 0 | -90;
  box: Point[];
  /** The best there was, and still over something else or past the edge. */
  crowded: boolean;
}

/**
 * Where a thing's name goes: on it when there is room, along it when it is long
 * and stands the other way, else beside it, wherever nothing else is drawn.
 */
function labelSpot(
  set: BuiltSet,
  piece: SetPiece,
  grain: number,
  taken: readonly Point[][],
  within: Box | undefined,
): Spot {
  const px = grain / CM;
  const [long, tall] = [(piece.name.length * 6.5 + 8) * px, 15 * px];
  const box = boundsOf(footprint(piece))!;
  const [wide, deep] = [box.x1 - box.x0, box.y1 - box.y0];
  const x = (box.x0 + box.x1) / 2;
  const y = (box.y0 + box.y1) / 2;
  const tries: Pick<Spot, "at" | "turn">[] = [];
  if (piece.kind !== "bed")
    for (const off of [0, -0.27, 0.27]) {
      if (Math.abs(off) * wide + long / 2 < wide / 2 && deep > tall * 1.4)
        tries.push({ at: { x: x + off * wide, y }, turn: 0 });
      if (Math.abs(off) * deep + long / 2 < deep / 2 && wide > tall * 1.4)
        tries.push({ at: { x, y: y + off * deep }, turn: -90 });
    }
  const [across, down] = [tall * 0.8, tall * 0.8];
  tries.push(
    { at: { x, y: box.y1 + down }, turn: 0 },
    { at: { x, y: box.y0 - down }, turn: 0 },
    { at: { x: box.x1 + long / 2, y }, turn: 0 },
    { at: { x: box.x0 - long / 2, y }, turn: 0 },
    { at: { x: box.x0 - across, y }, turn: -90 },
    { at: { x: box.x1 + across, y }, turn: -90 },
  );
  const past = ({ x, y }: Point) =>
    !!within &&
    (x < within.x0 || x > within.x1 || y < within.y0 || y > within.y1);
  const drawn = [
    ...[...set.feet.values()].map((foot) => [
      foot.aLeft,
      foot.bLeft,
      foot.bRight,
      foot.aRight,
    ]),
    ...set.plan.pieces
      .filter((other) => other.id !== piece.id && !KINDS[other.kind].flat)
      .map((other) => footprint(other)),
  ];
  const people = [...set.bodies.values()].map((body) => body.outline);
  let best: Spot | undefined;
  let least = Infinity;
  for (const spot of tries) {
    const [w, d] = spot.turn ? [tall, long] : [long, tall];
    const box = rectangle(spot.at, w, d);
    const over = (all: readonly Point[][]) =>
      all.filter((other) => clash(box, other)).length;
    // People walk on; a name on another thing, or cut off, is a wrong name.
    const lost = over(drawn) + (over(taken) + Number(box.some(past))) * 2;
    const worth = lost * 2 + over(people);
    if (worth < least)
      [best, least] = [{ ...spot, box, crowded: lost > 0 }, worth];
    if (!worth) break;
  }
  return best!;
}

/**
 * Where every piece's name goes. `kept` names are always shown, and keep clear
 * of each other and of the edge of what is seen.
 */
export function labelSpots(
  set: BuiltSet,
  grain: number,
  kept: (piece: SetPiece) => boolean,
  named: (person: string) => string,
  within?: Box,
): Map<string, Spot> {
  const px = grain / CM;
  const taken = [...set.bodies.values()].map((body) =>
    rectangle(
      add(body.at, { x: 0, y: Math.max(0.3, 15 * px) + 7 * px }),
      named(body.id).length * 7.6 * px,
      16 * px,
    ),
  );
  const spots = new Map<string, Spot>();
  const first = (piece: SetPiece) => Number(kept(piece)) * piece.w * piece.d;
  for (const piece of [...set.plan.pieces].sort(
    (p, q) => first(q) - first(p),
  )) {
    const spot = labelSpot(set, piece, grain, taken, within);
    spots.set(piece.id, spot);
    if (kept(piece) && !spot.crowded) taken.push(spot.box);
  }
  return spots;
}
