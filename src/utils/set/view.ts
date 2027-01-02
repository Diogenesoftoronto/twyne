/**
 * The set from where somebody stands.
 *
 * The same blocks the sight-lines are read from are put through a camera at
 * their eyes. One pass gives, for every point of the picture, what is there and
 * how far off. From that come the pen drawing, at no cost and with no network,
 * and the depth a painted view has to follow.
 */
import {
  add,
  area,
  boundsOf,
  centre,
  contains,
  cross,
  distance,
  dot,
  heading,
  RAD,
  rightOf,
  scale,
  sub,
  turnBetween,
  unit,
} from "./geometry";
import type { Body, BuiltSet, Place3 } from "./build";
import { sunlit } from "./light";
import type { Point } from "./model";
import { Pen } from "./pen";
import { flameOf, footprint } from "./pieces";
import { roomAt } from "./spots";

export interface Camera {
  at: Place3;
  /** Degrees clockwise on the sheet, and up. */
  heading: number;
  pitch: number;
  /** Top to bottom, in degrees. */
  fov: number;
  width: number;
  height: number;
}

const NEAR = 0.06;
export const EYE_FOV = 54;

interface Frame {
  right: Place3;
  up: Place3;
  ahead: Place3;
  focal: number;
}

const dot3 = (a: Place3, b: Place3) => a.x * b.x + a.y * b.y + a.z * b.z;
const sub3 = (a: Place3, b: Place3): Place3 => ({
  x: a.x - b.x,
  y: a.y - b.y,
  z: a.z - b.z,
});

export function frameOf(camera: Camera): Frame {
  const flat = heading(camera.heading);
  const [sin, cos] = [
    Math.sin(camera.pitch * RAD),
    Math.cos(camera.pitch * RAD),
  ];
  const side = rightOf(flat);
  return {
    right: { ...side, z: 0 },
    up: { x: -flat.x * sin, y: -flat.y * sin, z: cos },
    ahead: { x: flat.x * cos, y: flat.y * cos, z: sin },
    focal: camera.height / 2 / Math.tan((camera.fov / 2) * RAD),
  };
}

/** Across, down and away: pixels, and metres along the way they look. */
export function project(
  camera: Camera,
  point: Place3,
  frame = frameOf(camera),
): Place3 {
  const p = sub3(point, camera.at);
  const z = dot3(p, frame.ahead);
  return {
    x: camera.width / 2 + (frame.focal * dot3(p, frame.right)) / z,
    y: camera.height / 2 - (frame.focal * dot3(p, frame.up)) / z,
    z,
  };
}

interface Face {
  /** What it belongs to: an id on the plan, or the ground, or the ceiling. */
  id: string;
  normal: Place3;
  /** Faces in the same plane share this, so the join between them is not drawn. */
  plane: string;
}

export interface Raster {
  width: number;
  height: number;
  /** Metres along the way they look; 0 where there is only sky. */
  depth: Float32Array;
  /** Which face is there, or −1. */
  face: Int32Array;
  faces: Face[];
}

export const GROUND = "ground";
export const CEILING = "ceiling";

interface Limb {
  id: string;
  /** On the screen. */
  outline: Point[];
  away: number;
}

/** Where a lay figure's joints are, in metres from its mark. */
function limbsOf(
  body: Body,
  pose: "standing" | "sitting" | "kneeling" | "lying",
): {
  a: [number, number, number];
  b: [number, number, number];
  r: number;
  wide?: number;
}[] {
  const tall =
    pose === "standing"
      ? body.height
      : pose === "sitting"
        ? body.height / 0.53
        : pose === "kneeling"
          ? body.height / 0.76
          : 1.7;
  const s = tall / 1.7;
  const both = (
    a: [number, number, number],
    b: [number, number, number],
    r: number,
  ) => [
    { a, b, r },
    {
      a: [-a[0], a[1], a[2]] as [number, number, number],
      b: [-b[0], b[1], b[2]] as [number, number, number],
      r,
    },
  ];
  // Across, ahead, up. `drop` is how far the hips have come down.
  const drop =
    pose === "sitting" ? 0.47 * tall : pose === "kneeling" ? 0.24 * tall : 0;
  const up = (z: number) => z * s - drop;
  const torso = [
    {
      a: [0, 0.01, up(1.6)] as [number, number, number],
      b: [0, 0.01, up(1.53)] as [number, number, number],
      r: 0.088 * s,
    },
    {
      a: [0, 0, up(1.44)] as [number, number, number],
      b: [0, 0, up(1.36)] as [number, number, number],
      r: 0.045 * s,
    },
    {
      a: [0, 0, up(1.3)] as [number, number, number],
      b: [0, 0, up(1.08)] as [number, number, number],
      r: 0.13 * s,
      wide: 0.175 * s,
    },
    {
      a: [0, 0, up(0.97)] as [number, number, number],
      b: [0, 0, up(0.9)] as [number, number, number],
      r: 0.115 * s,
      wide: 0.145 * s,
    },
  ];
  if (pose === "sitting")
    return [
      ...torso,
      ...both([0.21 * s, 0, up(1.36)], [0.24 * s, 0.05, up(1.08)], 0.045 * s),
      ...both(
        [0.24 * s, 0.05, up(1.08)],
        [0.15 * s, 0.28, up(0.98)],
        0.038 * s,
      ),
      ...both([0.09 * s, 0.02, 0.09], [0.11 * s, 0.44, 0.08], 0.072 * s),
      ...both(
        [0.11 * s, 0.44, 0.06],
        [0.11 * s, 0.42, Math.max(-body.floor, -0.45) + 0.06],
        0.05 * s,
      ),
    ];
  if (pose === "kneeling")
    return [
      ...torso,
      ...both([0.21 * s, 0, up(1.36)], [0.24 * s, 0.06, up(1.1)], 0.045 * s),
      ...both([0.24 * s, 0.06, up(1.1)], [0.16 * s, 0.24, up(0.95)], 0.038 * s),
      ...both([0.09 * s, 0, up(0.88)], [0.1 * s, 0.1, 0.09], 0.07 * s),
      ...both([0.1 * s, 0.08, 0.07], [0.1 * s, -0.34, 0.06], 0.05 * s),
    ];
  return [
    ...torso,
    ...both([0.21 * s, 0, up(1.36)], [0.245 * s, -0.01, up(1.08)], 0.045 * s),
    ...both(
      [0.245 * s, -0.01, up(1.08)],
      [0.23 * s, 0.05, up(0.84)],
      0.036 * s,
    ),
    ...both([0.09 * s, 0, up(0.86)], [0.1 * s, 0.01, up(0.5)], 0.072 * s),
    ...both([0.1 * s, 0.01, up(0.47)], [0.1 * s, -0.01, up(0.1)], 0.052 * s),
    ...both([0.1 * s, -0.02, up(0.05)], [0.105 * s, 0.13, up(0.04)], 0.036 * s),
  ];
}

function figure(
  set: BuiltSet,
  body: Body,
  camera: Camera,
  frame: Frame,
): Limb[] {
  const pose = set.staging.marks[body.id]?.pose ?? "standing";
  const ahead = heading(body.facing);
  const side = rightOf(ahead);
  const place = ([x, y, z]: [number, number, number]): Place3 =>
    pose === "lying"
      ? {
          ...add(body.at, add(scale(ahead, z - 0.85), scale(side, x))),
          z: body.floor + 0.12 + y,
        }
      : {
          ...add(body.at, add(scale(side, x), scale(ahead, y))),
          z: body.floor + z,
        };
  // How much of their breadth is turned to the eye.
  const turned = Math.abs(
    Math.cos(turnBetween(camera.heading, body.facing) * RAD),
  );
  return limbsOf(body, pose).flatMap(({ a, b, r, wide }): Limb[] => {
    const [p, q] = [
      project(camera, place(a), frame),
      project(camera, place(b), frame),
    ];
    if (p.z < NEAR * 2 || q.z < NEAR * 2) return [];
    const across = wide ? r + (wide - r) * turned : r;
    const size = (z: number, by: number) => (frame.focal * by) / z;
    const along = unit(sub(q, p));
    const axis = along.x || along.y ? along : { x: 0, y: 1 };
    const out = rightOf(axis);
    const cap = (at: Place3, way: number) =>
      [-90, -54, -18, 18, 54, 90].map((degrees) => {
        const [sin, cos] = [Math.sin(degrees * RAD), Math.cos(degrees * RAD)];
        return add(
          at,
          add(
            scale(out, -sin * size(at.z, across) * way),
            scale(axis, cos * size(at.z, r) * way),
          ),
        );
      });
    return [
      {
        id: body.id,
        outline: [...cap(p, -1), ...cap(q, 1)],
        away: (p.z + q.z) / 2,
      },
    ];
  });
}

/** Everything in front of the camera, nearest first at every point. */
export function rasterise(
  set: BuiltSet,
  camera: Camera,
  { people = true, viewer = "" }: { people?: boolean; viewer?: string } = {},
): Raster & { limbs: Limb[] } {
  const { width, height } = camera;
  const frame = frameOf(camera);
  const near = new Float32Array(width * height);
  const face = new Int32Array(width * height).fill(-1);
  const faces: Face[] = [
    { id: GROUND, normal: { x: 0, y: 0, z: 1 }, plane: GROUND },
    { id: CEILING, normal: { x: 0, y: 0, z: -1 }, plane: CEILING },
  ];
  const { roof } = set.plan;
  const [cx, cy] = [width / 2, height / 2];

  // The ground and the ceiling are met by looking down and up.
  for (let v = 0; v < height; v++) {
    const Y = -(v + 0.5 - cy) / frame.focal;
    const fall = Y * frame.up.z + frame.ahead.z;
    if (fall < 0) {
      const closeness = -fall / camera.at.z;
      if (closeness > 1 / 400)
        for (let u = 0, i = v * width; u < width; u++, i++) {
          near[i] = closeness;
          face[i] = 0;
        }
    } else if (roof !== null && fall > 1e-6 && roof > camera.at.z) {
      const away = (roof - camera.at.z) / fall;
      if (away > 400) continue;
      for (let u = 0, i = v * width; u < width; u++, i++) {
        const X = (u + 0.5 - cx) / frame.focal;
        const at = {
          x:
            camera.at.x +
            away * (X * frame.right.x + Y * frame.up.x + frame.ahead.x),
          y:
            camera.at.y +
            away * (X * frame.right.y + Y * frame.up.y + frame.ahead.y),
        };
        if (set.indoors(at)) {
          near[i] = 1 / away;
          face[i] = 1;
        }
      }
    }
  }

  const fill = (points: Place3[], normal: Place3, index: number) => {
    // Into the camera's own space, and cut off what is behind the eye.
    const seen = points.map((point) => {
      const p = sub3(point, camera.at);
      return {
        x: dot3(p, frame.right),
        y: dot3(p, frame.up),
        z: dot3(p, frame.ahead),
      };
    });
    const cut: Place3[] = [];
    seen.forEach((p, i) => {
      const q = seen[(i + 1) % seen.length];
      if (p.z >= NEAR) cut.push(p);
      if (p.z >= NEAR !== q.z >= NEAR) {
        const t = (NEAR - p.z) / (q.z - p.z);
        cut.push({
          x: p.x + (q.x - p.x) * t,
          y: p.y + (q.y - p.y) * t,
          z: NEAR,
        });
      }
    });
    if (cut.length < 3) return;
    const flat = {
      x: dot3(normal, frame.right),
      y: dot3(normal, frame.up),
      z: dot3(normal, frame.ahead),
    };
    const off = dot3(flat, cut[0]);
    if (Math.abs(off) < 1e-9) return;
    const screen = cut.map((p) => ({
      x: cx + (frame.focal * p.x) / p.z,
      y: cy - (frame.focal * p.y) / p.z,
    }));
    const across = flat.x / frame.focal / off;
    paint(screen, index, (v) => {
      const Y = -(v + 0.5 - cy) / frame.focal;
      return [
        (flat.y * Y + flat.z) / off +
          ((0.5 - cx) / frame.focal) * (flat.x / off),
        across,
      ];
    });
  };
  const paint = (
    screen: Point[],
    index: number,
    row: (v: number) => [number, number],
  ) => {
    const box = boundsOf(screen)!;
    const v0 = Math.max(0, Math.ceil(box.y0 - 0.5));
    const v1 = Math.min(height - 1, Math.floor(box.y1 - 0.5));
    for (let v = v0; v <= v1; v++) {
      const y = v + 0.5;
      let [left, right] = [Infinity, -Infinity];
      for (let i = 0; i < screen.length; i++) {
        const p = screen[i];
        const q = screen[(i + 1) % screen.length];
        if (p.y <= y === q.y <= y) continue;
        const x = p.x + ((y - p.y) / (q.y - p.y)) * (q.x - p.x);
        if (x < left) left = x;
        if (x > right) right = x;
      }
      const u0 = Math.max(0, Math.ceil(left - 0.5));
      const u1 = Math.min(width - 1, Math.floor(right - 0.5));
      const [start, by] = row(v);
      for (let u = u0, i = v * width + u0; u <= u1; u++, i++) {
        const closeness = start + by * u;
        if (closeness > near[i]) {
          near[i] = closeness;
          face[i] = index;
        }
      }
    }
  };

  const planeOf = (of: string, n: Place3, p: Place3) =>
    `${of}:${Math.round(n.x * 60)}:${Math.round(n.y * 60)}:${Math.round(n.z)}:${Math.round(dot3(n, p) * 40)}`;
  for (const block of set.solids) {
    if (block.of === "person") continue;
    const outline =
      area(block.outline) >= 0 ? block.outline : [...block.outline].reverse();
    // Two lengths of wall in one line are one wall to look at.
    const of = block.of === "wall" ? "wall" : block.id;
    outline.forEach((p, i) => {
      const q = outline[(i + 1) % outline.length];
      const out = scale(rightOf(unit(sub(q, p))), -1);
      if (dot(out, sub(camera.at, p)) <= 0) return;
      const normal = { ...out, z: 0 };
      faces.push({
        id: block.id,
        normal,
        plane: planeOf(of, normal, { ...p, z: 0 }),
      });
      fill(
        [
          { ...p, z: block.low },
          { ...q, z: block.low },
          { ...q, z: block.high },
          { ...p, z: block.high },
        ],
        normal,
        faces.length - 1,
      );
    });
    const level =
      camera.at.z > block.high
        ? block.high
        : camera.at.z < block.low
          ? block.low
          : null;
    if (level === null) continue;
    const normal = { x: 0, y: 0, z: level === block.high ? 1 : -1 };
    faces.push({
      id: block.id,
      normal,
      plane: planeOf(of, normal, { x: 0, y: 0, z: level }),
    });
    fill(
      outline.map((p) => ({ ...p, z: level })),
      normal,
      faces.length - 1,
    );
  }
  for (const piece of set.plan.pieces) {
    if (piece.kind !== "water" && piece.kind !== "rug") continue;
    const normal = { x: 0, y: 0, z: 1 };
    faces.push({ id: piece.id, normal, plane: piece.id });
    fill(
      footprint(piece).map((p) => ({ ...p, z: piece.base + 0.006 })),
      normal,
      faces.length - 1,
    );
  }
  const limbs: Limb[] = [];
  if (people)
    for (const body of set.bodies.values()) {
      if (body.id === viewer) continue;
      faces.push({ id: body.id, normal: { x: 0, y: 0, z: 0 }, plane: body.id });
      for (const limb of figure(set, body, camera, frame)) {
        limbs.push(limb);
        paint(limb.outline, faces.length - 1, () => [1 / limb.away, 0]);
      }
    }
  const depth = near.map((closeness) => (closeness > 0 ? 1 / closeness : 0));
  return { width, height, depth, face, faces, limbs };
}

/* ── The drawing ────────────────────────────────────────────────── */

export interface ViewLabel {
  id: string;
  x: number;
  y: number;
  /** Metres off. */
  away: number;
  person: boolean;
}

export interface DrawnView {
  width: number;
  height: number;
  /** Path data, by weight of pen. */
  heavy: string;
  line: string;
  fine: string;
  /** Hatching away from the light, and pencil where the sun falls. */
  shade: string;
  sun: string;
  people: string;
  /** What shows of the people, filled: strokes two units wide, one per row. */
  figures: string;
  labels: ViewLabel[];
}

export interface ViewLight {
  /** The sun's heading on the sheet, and its height. */
  toward: number;
  altitude: number;
}

export function drawView(
  set: BuiltSet,
  camera: Camera,
  light: ViewLight,
  viewer = "",
): DrawnView {
  const raster = rasterise(set, camera, { viewer });
  const { width, height, face, faces, depth } = raster;
  const frame = frameOf(camera);
  const pen = new Pen(`view:${viewer}`, 1);
  const out = { heavy: "", line: "", fine: "", shade: "", sun: "", people: "" };
  const at = (x: number, y: number): number => {
    const u = Math.round(x - 0.5);
    const v = Math.round(y - 0.5);
    return u < 0 || v < 0 || u >= width || v >= height ? -1 : v * width + u;
  };
  const alike = (p: number, q: number): boolean => {
    if (p < 0 || q < 0) return p === q;
    const [a, b] = [faces[p], faces[q]];
    if (a.plane === b.plane) return true;
    return a.id === b.id && dot3(a.normal, b.normal) > 0.88;
  };

  const trace = (
    from: Place3,
    to: Place3,
    weigh: (side: { edge: boolean; away: number }) => "heavy" | "line" | "fine",
    { crease = true, only }: { crease?: boolean; only?: string } = {},
  ) => {
    const inFront = [from, to].map((p) =>
      dot3(sub3(p, camera.at), frame.ahead),
    );
    if (inFront[0] < NEAR && inFront[1] < NEAR) return;
    const clipped = [from, to].map((p, i) => {
      if (inFront[i] >= NEAR) return p;
      const other = i ? from : to;
      const t = (NEAR * 1.2 - inFront[i]) / (inFront[1 - i] - inFront[i]);
      return {
        x: p.x + (other.x - p.x) * t,
        y: p.y + (other.y - p.y) * t,
        z: p.z + (other.z - p.z) * t,
      };
    });
    const [a, b] = clipped.map((p) => project(camera, p, frame));
    if (!lineTouches(a, b, width, height)) return;
    const long = distance(a, b);
    if (long < 0.8) return;
    const count = Math.min(1600, Math.ceil(long / 1.6));
    const side = scale(rightOf(unit(sub(b, a))), 2.2);
    let start = -1;
    let last = -1;
    let edges = 0;
    const finish = () => {
      if (start >= 0 && last - start >= 1) {
        const [s, e] = [start / count, last / count];
        const p = { x: a.x + (b.x - a.x) * s, y: a.y + (b.y - a.y) * s };
        const q = { x: a.x + (b.x - a.x) * e, y: a.y + (b.y - a.y) * e };
        const away = 1 / (1 / a.z + ((1 / b.z - 1 / a.z) * (s + e)) / 2);
        const weight = weigh({ edge: edges > (last - start) / 2, away });
        out[weight] += pen.line(
          p,
          q,
          last - start > 12 && weight !== "fine" ? 1.4 : 0,
        );
      }
      start = last = -1;
      edges = 0;
    };
    for (let i = 0; i <= count; i++) {
      const t = i / count;
      const x = a.x + (b.x - a.x) * t;
      const y = a.y + (b.y - a.y) * t;
      const here = at(x, y);
      if (here < 0) {
        finish();
        continue;
      }
      const closeness = 1 / a.z + (1 / b.z - 1 / a.z) * t;
      const away = 1 / closeness;
      // Hidden when everything about this point is nearer than the line is.
      let shown = false;
      for (const step of [0, -1, 1, -width, width]) {
        const found = depth[here + step];
        if (found === undefined) continue;
        if (!found || found >= away * 0.988 - 0.012) {
          shown = true;
          break;
        }
      }
      if (shown && only)
        shown = face[here] >= 0 && faces[face[here]].id === only;
      let edge = false;
      if (shown && crease) {
        const [one, two] = [
          at(x + side.x, y + side.y),
          at(x - side.x, y - side.y),
        ];
        const [p, q] = [one < 0 ? -1 : face[one], two < 0 ? -1 : face[two]];
        const same = alike(p, q);
        const jump =
          one >= 0 &&
          two >= 0 &&
          Math.abs((depth[one] || 900) - (depth[two] || 900)) >
            0.25 + away * 0.06;
        if (same && !jump && alike(p, face[here])) shown = false;
        edge = jump || (p >= 0 && q >= 0 && faces[p].id !== faces[q].id);
      }
      if (!shown) {
        if (start >= 0 && i - last > 2) finish();
        continue;
      }
      if (start < 0) start = i;
      last = i;
      if (edge) edges++;
    }
    finish();
  };

  const weigh = ({ edge, away }: { edge: boolean; away: number }) =>
    edge && away < 7 ? "heavy" : away > 14 ? "fine" : "line";
  for (const block of set.solids) {
    if (block.of === "person") continue;
    const { outline } = block;
    outline.forEach((p, i) => {
      const q = outline[(i + 1) % outline.length];
      trace({ ...p, z: block.low }, { ...p, z: block.high }, weigh);
      for (const z of [block.high, block.low]) {
        if (z === set.plan.roof && block.of !== "wall") continue;
        trace({ ...p, z }, { ...q, z }, weigh);
      }
    });
  }
  for (const piece of set.plan.pieces) {
    if (piece.kind !== "water" && piece.kind !== "rug") continue;
    const outline = footprint(piece).map((p) => ({
      ...p,
      z: piece.base + 0.006,
    }));
    outline.forEach((p, i) =>
      trace(p, outline[(i + 1) % outline.length], () => "fine"),
    );
  }

  outside(set, camera, frame, trace);
  boards(
    set,
    camera,
    light,
    trace,
    (path) => (out.sun += path),
    pen,
    raster,
    frame,
  );

  // Hatching, by how far each face is turned from the light.
  const night = light.altitude < -4;
  const lamp =
    light.altitude > 0
      ? {
          ...scale(heading(light.toward), Math.cos(light.altitude * RAD)),
          z: Math.sin(light.altitude * RAD),
        }
      : null;
  const over: Place3 = {
    x: frame.right.x * -0.45 - frame.ahead.x * 0.35,
    y: frame.right.y * -0.45 - frame.ahead.y * 0.35,
    z: 0.82,
  };
  const flames = set.plan.pieces.flatMap((piece) => {
    const lit = set.staging.lamps[piece.id] ?? piece.lit;
    const z = lit ? flameOf(piece) : null;
    return z === null ? [] : [{ ...piece.at, z }];
  });
  const tones = faces.map((entry) => {
    if (entry.id === GROUND) return -1;
    if (entry.id === CEILING) return night ? 0.62 : 0.4;
    if (!entry.normal.x && !entry.normal.y && !entry.normal.z) return -1;
    const facing = dot3(entry.normal, over);
    const sunny =
      lamp && set.plan.roof === null
        ? Math.max(0, dot3(entry.normal, lamp)) * 0.7
        : 0;
    return 0.62 - facing * 0.62 - sunny + (night && !flames.length ? 0.3 : 0);
  });
  const hatch = (degrees: number, gap: number, above: number) => {
    const along = heading(degrees);
    const across = rightOf(along);
    const reach = Math.hypot(width, height) / 2;
    const middle = { x: width / 2, y: height / 2 };
    for (let off = -reach; off < reach; off += gap) {
      const base = add(middle, scale(across, off));
      let start: Point | null = null;
      let last: Point | null = null;
      let of = -1;
      const finish = () => {
        if (start && last && distance(start, last) > 4)
          out.shade += pen.hatch([start, last]);
        start = last = null;
      };
      for (let t = -reach; t < reach; t += 2.4) {
        const p = add(base, scale(along, t));
        const here = at(p.x, p.y);
        const which = here < 0 ? -1 : face[here];
        const on = which >= 0 && tones[which] > above && depth[here] < 60;
        if (!on || (which !== of && start)) finish();
        if (!on) continue;
        of = which;
        start ??= p;
        last = p;
      }
      finish();
    }
  };
  hatch(38, 6.5, 0.52);
  hatch(38 + 78, 7.5, 0.86);

  // A lay figure on every mark: its outline, where nothing is in front of it.
  for (const limb of raster.limbs) {
    let run: Point[] = [];
    const flush = () => {
      if (run.length > 1) out.people += pen.curve(run, 0.25);
      run = [];
    };
    const points = limb.outline.flatMap((p, i) => {
      const q = limb.outline[(i + 1) % limb.outline.length];
      const count = Math.max(1, Math.ceil(distance(p, q) / 5));
      return Array.from({ length: count }, (_, k) =>
        add(p, scale(sub(q, p), k / count)),
      );
    });
    for (const p of [...points, points[0]]) {
      const here = at(p.x, p.y);
      const shown =
        here >= 0 && (!depth[here] || depth[here] >= limb.away - 0.03);
      if (shown) run.push(p);
      else flush();
    }
    flush();
  }

  return {
    width,
    height,
    ...out,
    figures: figuresIn(set, raster),
    labels: labelsIn(set, raster, viewer),
  };
}

function figuresIn(set: BuiltSet, { width, height, face, faces }: Raster) {
  if (!set.bodies.size) return "";
  const person = faces.map(({ id }) => set.bodies.has(id));
  let path = "";
  for (let v = 0; v < height; v += 2)
    for (let u = 0, i = v * width; u < width; u++, i++) {
      if (face[i] < 0 || !person[face[i]]) continue;
      const from = u;
      while (u + 1 < width && face[i + 1] >= 0 && person[face[i + 1]]) {
        u++;
        i++;
      }
      path += `M${from} ${v + 1}H${u + 1}`;
    }
  return path;
}

function lineTouches(
  a: Point,
  b: Point,
  width: number,
  height: number,
): boolean {
  return !(
    (a.x < 0 && b.x < 0) ||
    (a.y < 0 && b.y < 0) ||
    (a.x > width && b.x > width) ||
    (a.y > height && b.y > height)
  );
}

/** Water that moves, and the line where the ground ends, in a window or a door. */
function outside(
  set: BuiltSet,
  { at }: Camera,
  { ahead, right }: Frame,
  trace: (
    from: Place3,
    to: Place3,
    weigh: () => "fine",
    options: { crease: boolean; only?: string },
  ) => void,
): void {
  const flat = unit(ahead);
  const from = (away: number, along: number, z: number): Place3 => ({
    x: at.x + flat.x * away + right.x * along,
    y: at.y + flat.y * away + right.y * along,
    z,
  });
  const plain = { crease: false };
  trace(from(600, -1200, 0), from(600, 1200, 0), () => "fine", plain);
  for (const piece of set.plan.pieces) {
    if (piece.kind !== "water") continue;
    const edge = footprint(piece);
    const z = piece.base + 0.006;
    let row = 0;
    for (let away = 0.6; away < 60; away *= 1.17, row++) {
      const dash = away * 0.17;
      for (let k = -8; k < 8; k++) {
        const along = (k + (row % 3) / 3) * dash * 1.9;
        const [p, q] = [from(away, along, z), from(away, along + dash, z)];
        if (contains(edge, p) && contains(edge, q))
          trace(p, q, () => "fine", { crease: false, only: piece.id });
      }
    }
  }
}

/** Floorboards, which say how deep a room is, and the sun lying across them. */
function boards(
  set: BuiltSet,
  camera: Camera,
  light: ViewLight,
  trace: (
    from: Place3,
    to: Place3,
    weigh: () => "fine",
    options: { crease: boolean; only: string },
  ) => void,
  sun: (path: string) => void,
  pen: Pen,
  raster: Raster,
  frame: Frame,
): void {
  const walls = [...set.feet.values()];
  const box = boundsOf(walls.flatMap((foot) => [foot.wall.a, foot.wall.b]));
  const near = (at: Point) => distance(at, camera.at) < 16;
  if (box && box.x1 - box.x0 < 80 && box.y1 - box.y0 < 80) {
    const longest = [...walls].sort((p, q) => q.long - p.long)[0];
    const along = longest.along;
    const out = rightOf(along);
    const middle = { x: (box.x0 + box.x1) / 2, y: (box.y0 + box.y1) / 2 };
    const reach = Math.hypot(box.x1 - box.x0, box.y1 - box.y0) / 2 + 0.2;
    for (let off = -reach; off < reach; off += 0.32) {
      let start: Point | null = null;
      let last: Point | null = null;
      for (let t = -reach; t <= reach + 0.25; t += 0.25) {
        const at = add(middle, add(scale(out, off), scale(along, t)));
        if (t <= reach && near(at) && set.indoors(at)) {
          start ??= at;
          last = at;
        } else if (start && last) {
          trace({ ...start, z: 0 }, { ...last, z: 0 }, () => "fine", {
            crease: false,
            only: GROUND,
          });
          start = last = null;
        }
      }
    }
  }
  if (light.altitude <= 0.5) return;
  // Pencil where the sun is, in strokes that lie along the light.
  const flat = heading(light.toward);
  const across = rightOf(flat);
  const visible = (at: Point): Point | null => {
    const p = project(camera, { ...at, z: 0 }, frame);
    if (p.z < NEAR * 2) return null;
    const u = Math.round(p.x - 0.5);
    const v = Math.round(p.y - 0.5);
    if (u < 0 || v < 0 || u >= raster.width || v >= raster.height) return null;
    const which = raster.face[v * raster.width + u];
    if (which < 0) return null;
    const { id } = raster.faces[which];
    return id === GROUND ||
      set.plan.pieces.some((piece) => piece.id === id && piece.kind === "rug")
      ? p
      : null;
  };
  const indoorsOnly = set.plan.roof !== null && set.indoors(camera.at);
  const reach = indoorsOnly ? 12 : 9;
  for (let off = -reach; off <= reach; off += indoorsOnly ? 0.11 : 0.34) {
    let start: Point | null = null;
    let last: Point | null = null;
    const finish = () => {
      if (start && last) sun(pen.hatch([start, last]));
      start = last = null;
    };
    for (let t = -reach; t <= reach; t += 0.16) {
      const at = add(camera.at, add(scale(across, off), scale(flat, t)));
      const seen =
        (!indoorsOnly || set.indoors(at)) &&
        sunlit(set, light.toward, light.altitude, { ...at, z: 0.01 }) &&
        visible(at);
      if (!seen) finish();
      else {
        start ??= seen;
        last = seen;
      }
    }
    finish();
  }
}

/** One label to a thing, above the middle of the widest part that shows of it. */
function labelsIn(set: BuiltSet, raster: Raster, viewer: string): ViewLabel[] {
  const { width, height, face, faces, depth } = raster;
  const columns = Math.ceil(width / 2);
  const found = new Map<
    string,
    { n: number; many: Uint16Array; top: Uint16Array; away: number }
  >();
  for (let v = 0; v < height; v += 2)
    for (let c = 0, i = v * width; c < columns; c++, i += 2) {
      if (face[i] < 2) continue;
      const { id } = faces[face[i]];
      let entry = found.get(id);
      if (!entry) {
        const [many, top] = [
          new Uint16Array(columns),
          new Uint16Array(columns),
        ];
        found.set(id, (entry = { n: 0, many, top, away: Infinity }));
      }
      if (!entry.many[c]++) entry.top[c] = v;
      entry.n++;
      entry.away = Math.min(entry.away, depth[i]);
    }
  return [...found].flatMap(([id, { n, many, top, away }]) => {
    const person = set.bodies.has(id);
    if (id === viewer || set.feet.has(id)) return [];
    if (n < (person ? 6 : 24)) return [];
    // A pillar in front of a counter leaves two ends of it, and no middle.
    let best = { n: 0, x: 0, y: 0 };
    for (let c = 0; c < columns; c++) {
      const part = { n: 0, x: 0, y: height };
      for (; many[c]; c++) {
        part.n += many[c];
        part.x += many[c] * c * 2;
        part.y = Math.min(part.y, top[c]);
      }
      if (part.n > best.n) best = part;
    }
    return [{ id, x: best.x / best.n, y: best.y, away, person }];
  });
}

/* ── For a painted view ─────────────────────────────────────────── */

/** A camera as World Labs' Atlas reads one: right, up, back; Y is up. */
export interface PosedCamera {
  intrinsics: {
    fx: number;
    fy: number;
    cx: number;
    cy: number;
    width: number;
    height: number;
  };
  extrinsics: {
    position: [number, number, number];
    /** X, Y, Z, W. */
    quaternion: [number, number, number, number];
    coordinateSystem: "rub";
  };
}

const exact = (value: number) => Math.round(value * 1e6) / 1e6 || 0;

/** The sheet's right is X, its height is Y and down the sheet is Z. */
export function posed(camera: Camera): PosedCamera {
  const { focal } = frameOf(camera);
  const [turn, tilt] = [(-camera.heading / 2) * RAD, (camera.pitch / 2) * RAD];
  const [sy, cy, sx, cx] = [
    Math.sin(turn),
    Math.cos(turn),
    Math.sin(tilt),
    Math.cos(tilt),
  ];
  return {
    intrinsics: {
      fx: exact(focal),
      fy: exact(focal),
      cx: camera.width / 2,
      cy: camera.height / 2,
      width: camera.width,
      height: camera.height,
    },
    extrinsics: {
      position: [exact(camera.at.x), exact(camera.at.z), exact(camera.at.y)],
      quaternion: [
        exact(cy * sx),
        exact(sy * cx),
        exact(-sy * sx),
        exact(cy * cx),
      ],
      coordinateSystem: "rub",
    },
  };
}

/** The same camera, back on the sheet. */
export function unposed({ intrinsics, extrinsics }: PosedCamera): Camera {
  const [x, y, z, w] = extrinsics.quaternion;
  // Where −Z goes: the way it looks.
  const ahead = {
    x: -(2 * (x * z + w * y)),
    y: -(1 - 2 * (x * x + y * y)),
    z: -(2 * (y * z - w * x)),
  };
  const [px, py, pz] = extrinsics.position;
  return {
    at: { x: px, y: pz, z: py },
    heading: (((Math.atan2(ahead.x, -ahead.y) / RAD) % 360) + 360) % 360,
    pitch: Math.asin(Math.max(-1, Math.min(1, ahead.z))) / RAD,
    fov: (2 * Math.atan(intrinsics.height / 2 / intrinsics.fy)) / RAD,
    width: intrinsics.width,
    height: intrinsics.height,
  };
}

/**
 * Standing places that between them see the whole room, each looking across
 * it, far enough apart to give a sense of depth and near enough to overlap.
 */
export function viewsRound(
  set: BuiltSet,
  count: number,
  size: Pick<Camera, "width" | "height">,
): Camera[] {
  const outline = [...set.feet.values()].flatMap((foot) => [
    foot.wall.a,
    foot.wall.b,
  ]);
  const box = boundsOf(
    outline.length
      ? outline
      : set.plan.pieces.flatMap((piece) => footprint(piece)),
  );
  if (!box) return [];
  const pad = outline.length ? 0 : 3;
  const step = Math.max(
    0.35,
    Math.hypot(box.x1 - box.x0 + pad, box.y1 - box.y0 + pad) / 26,
  );
  const spots: Point[] = [];
  for (let x = box.x0 - pad + step / 2; x < box.x1 + pad; x += step)
    for (let y = box.y0 - pad + step / 2; y < box.y1 + pad; y += step)
      if (
        (!outline.length || set.plan.roof === null || set.indoors({ x, y })) &&
        roomAt(set, { x, y }, new Set())
      )
        spots.push({ x, y });
  if (!spots.length) return [];
  const middle = centre(spots);
  // As far from the middle and from each other as the room allows.
  const chosen = [
    spots.reduce((far, spot) =>
      distance(spot, middle) > distance(far, middle) ? spot : far,
    ),
  ];
  while (chosen.length < Math.min(count, spots.length))
    chosen.push(
      spots.reduce((best, spot) => {
        const gap = (p: Point) =>
          Math.min(...chosen.map((other) => distance(p, other)));
        return gap(spot) > gap(best) ? spot : best;
      }),
    );
  chosen.sort(
    (p, q) =>
      Math.atan2(cross({ x: 1, y: 0 }, sub(p, middle)), sub(p, middle).x) -
      Math.atan2(cross({ x: 1, y: 0 }, sub(q, middle)), sub(q, middle).x),
  );
  return chosen.map((spot, i) => {
    const toward = sub(middle, spot);
    const facing =
      distance(middle, spot) < 0.4
        ? (i * 360) / chosen.length
        : Math.atan2(toward.x, -toward.y) / RAD;
    return {
      at: { ...spot, z: 1.55 },
      heading: ((facing % 360) + 360) % 360,
      pitch: -4,
      fov: 62,
      ...size,
    };
  });
}
