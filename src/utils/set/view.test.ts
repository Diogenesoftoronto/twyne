import { describe, expect, test } from "bun:test";
import { inflateSync } from "node:zlib";
import { buildSet, emptyStaging } from "./build";
import { logDepth } from "./depth-png";
import { emptyPlan, newOpening, newRoom, type SetPiece } from "./model";
import {
  CEILING,
  drawView,
  GROUND,
  posed,
  project,
  rasterise,
  unposed,
  viewsRound,
  type Camera,
} from "./view";

const room = {
  ...emptyPlan(3),
  walls: newRoom({ x: 0, y: 0 }, { x: 10, y: 6 }),
};
const piece = (
  over: Partial<SetPiece> & Pick<SetPiece, "id" | "kind">,
): SetPiece => ({
  name: over.kind,
  at: { x: 5, y: 3 },
  turn: 0,
  w: 1,
  d: 1,
  h: 3,
  base: 0,
  words: [],
  ...over,
});
/** Eyes 1.5 m up at (1, 3), looking east. 90 degrees top to bottom: one pixel is one unit. */
const camera: Camera = {
  at: { x: 1, y: 3, z: 1.5 },
  heading: 90,
  pitch: 0,
  fov: 90,
  width: 200,
  height: 100,
};
const pixel = (raster: { width: number }, x: number, y: number) =>
  y * raster.width + x;

describe("the camera", () => {
  test("ahead is the middle, right is right and up is up", () => {
    // The focal length is 50 px: 2 m off, a metre is 25 px.
    expect(project(camera, { x: 3, y: 3, z: 1.5 })).toMatchObject({
      x: 100,
      y: 50,
      z: 2,
    });
    expect(project(camera, { x: 3, y: 4, z: 1.5 }).x).toBeCloseTo(125, 9);
    expect(project(camera, { x: 3, y: 3, z: 2.5 }).y).toBeCloseTo(25, 9);
  });

  test("it is posed as Atlas has it, and comes back the same", () => {
    // Their own example: a turn of 30 degrees to the right.
    const turned = posed({ ...camera, heading: 30 });
    expect(
      turned.extrinsics.quaternion.map((n) => Math.round(n * 1e4) / 1e4),
    ).toEqual([0, -0.2588, 0, 0.9659]);
    expect(turned.extrinsics.position).toEqual([1, 1.5, 3]);
    expect(turned.intrinsics).toMatchObject({
      fx: 50,
      fy: 50,
      cx: 100,
      cy: 50,
    });
    const tilted = { ...camera, heading: 215, pitch: -12, fov: 50 };
    const back = unposed(posed(tilted));
    expect(back.heading).toBeCloseTo(215, 3);
    expect(back.pitch).toBeCloseTo(-12, 3);
    expect(back.fov).toBeCloseTo(50, 3);
    expect(back.at).toEqual(tilted.at);
  });
});

describe("what is in front of it", () => {
  test("depth is measured along the way they look, not along the ray", () => {
    const raster = rasterise(buildSet(room), camera);
    // The east wall's inner face is at x = 9.92: 8.92 m off, at the middle and at the side.
    expect(raster.depth[pixel(raster, 100, 50)]).toBeCloseTo(8.92, 4);
    expect(raster.depth[pixel(raster, 110, 50)]).toBeCloseTo(8.92, 4);
    // 45 degrees down is the floor, as far off as the eyes are high.
    const down = raster.depth[pixel(raster, 100, 99)];
    expect(down).toBeCloseTo((1.5 * 50) / 49.5, 4);
    expect(raster.faces[raster.face[pixel(raster, 100, 99)]].id).toBe(GROUND);
    expect(raster.faces[raster.face[pixel(raster, 100, 0)]].id).toBe(CEILING);
  });

  test("the nearer thing is in front, and there is no roof over open ground", () => {
    const near = piece({
      id: "near",
      kind: "counter",
      at: { x: 4, y: 3 },
      w: 0.4,
    });
    const far = piece({
      id: "far",
      kind: "counter",
      at: { x: 7, y: 3 },
      w: 0.4,
      d: 6,
    });
    const raster = rasterise(
      buildSet({ ...emptyPlan(null), pieces: [far, near] }),
      camera,
    );
    const id = (x: number, y: number) => {
      const face = raster.face[pixel(raster, x, y)];
      return face < 0 ? null : raster.faces[face].id;
    };
    expect(id(100, 50)).toBe("near");
    expect(raster.depth[pixel(raster, 100, 50)]).toBeCloseTo(2.8, 4);
    expect(id(120, 50)).toBe("far");
    expect(id(100, 0)).toBeNull();
    expect(raster.depth[pixel(raster, 100, 0)]).toBe(0);
  });

  test("a thing's name stands on a part of it that shows", () => {
    // A counter four metres long, its front 3.5 m off, shows from 70 px to 127.
    // Before its middle a pillar half a metre round covers 87 px to 113.
    const set = buildSet({
      ...room,
      pieces: [
        piece({
          id: "counter",
          kind: "counter",
          at: { x: 5, y: 2.9 },
          turn: 90,
          w: 4,
        }),
        piece({ id: "pillar", kind: "pillar", at: { x: 3, y: 3 } }),
      ],
    });
    const { labels } = drawView(set, camera, { toward: 0, altitude: 30 });
    const x = (id: string) => labels.find((label) => label.id === id)!.x;
    expect(x("counter")).toBeGreaterThan(74);
    expect(x("counter")).toBeLessThan(84);
    expect(x("pillar")).toBeCloseTo(100, -1);
  });

  test("people are drawn and can be left out", () => {
    const staging = {
      ...emptyStaging(),
      marks: {
        mara: { at: { x: 4, y: 3 }, facing: 270, pose: "standing" as const },
      },
    };
    const set = buildSet(room, staging);
    const light = { toward: 0, altitude: 30 };
    const drawn = drawView(set, camera, light);
    expect(drawn.people.length).toBeGreaterThan(100);
    expect(drawn.labels.find((label) => label.id === "mara")!.x).toBeCloseTo(
      100,
      -1,
    );
    const without = rasterise(set, camera, { people: false });
    expect(without.depth[pixel(without, 100, 50)]).toBeCloseTo(8.92, 4);
    expect(drawView(set, camera, light, "mara").people).toBe("");
    // The body filled in, a row of pixels at a time, and never past the picture.
    const runs = [...drawn.figures.matchAll(/M(\d+) (\d+)H(\d+)/g)].map(
      ([, from, y, to]) => [+from, +y, +to],
    );
    expect(runs.length).toBeGreaterThan(5);
    for (const [from, y, to] of runs) {
      expect(to).toBeGreaterThan(from);
      expect(to).toBeLessThanOrEqual(camera.width);
      expect(y).toBeLessThanOrEqual(camera.height);
    }
    expect(drawView(set, camera, light, "mara").figures).toBe("");
  });

  test("the join between two lengths of the same wall is not drawn", () => {
    // Under a window the wall is three blocks. At 200 px to the metre at one
    // metre, the joins would stand at x 389 and 411, from y 211 down to 234.
    const window = newOpening("window", room.walls[1], 3, {
      width: 1,
      sill: 1,
      head: 2,
    });
    const drawn = drawView(
      buildSet({ ...room, openings: [window] }),
      { ...camera, width: 800, height: 400 },
      { toward: 0, altitude: -20 },
    );
    const ends = [
      ...(drawn.heavy + drawn.line + drawn.fine).matchAll(
        /(-?[\d.]+) (-?[\d.]+)(?=M|$)/g,
      ),
    ];
    const under = ends.filter(
      ([, x, y]) => Math.abs(+x - 400) < 18 && +y > 214 && +y < 231,
    );
    expect(under).toEqual([]);
    const sill = ends.filter(
      ([, x, y]) => Math.abs(+x - 400) < 18 && Math.abs(+y - 211.2) < 3,
    );
    expect(sill.length).toBeGreaterThan(0);
  });

  test("views round a room stand apart, inside it, and look across it", () => {
    const set = buildSet(room);
    const views = viewsRound(set, 8, { width: 1280, height: 720 });
    expect(views).toHaveLength(8);
    for (const view of views) expect(set.indoors(view.at)).toBe(true);
    const near = Math.min(
      ...views.flatMap((p, i) =>
        views
          .slice(i + 1)
          .map((q) => Math.hypot(p.at.x - q.at.x, p.at.y - q.at.y)),
      ),
    );
    expect(near).toBeGreaterThan(1);
  });
});

describe("depth as a picture", () => {
  test("near is light, far is dark, nothing is black, and the steps are logarithmic", () => {
    // 1 m, 2 m, 4 m and sky.
    const { png, zMin, zMax } = logDepth({
      width: 2,
      height: 2,
      depth: new Float32Array([1, 2, 4, 0]),
    })!;
    expect([zMin, zMax]).toEqual([0.99, 4.04]);
    const view = new DataView(png.buffer);
    expect([view.getUint32(16), view.getUint32(20), png[24], png[25]]).toEqual([
      2, 2, 16, 0,
    ]);
    const length = view.getUint32(33);
    const rows = inflateSync(png.subarray(41, 41 + length));
    const value = (row: number, column: number): number => {
      const read = (r: number, c: number) =>
        (r < 0 ? 0 : 0) + rows[r * 5 + 1 + c];
      const high =
        (read(row, column * 2) + (row ? read(row - 1, column * 2) : 0)) & 255;
      const low =
        (read(row, column * 2 + 1) +
          (row ? read(row - 1, column * 2 + 1) : 0)) &
        255;
      return high * 256 + low;
    };
    const wanted = (z: number) =>
      Math.round(65535 * (1 - Math.log(z / 0.99) / Math.log(4.04 / 0.99)));
    expect([value(0, 0), value(0, 1), value(1, 0), value(1, 1)]).toEqual([
      wanted(1),
      wanted(2),
      wanted(4),
      0,
    ]);
    // Doubling the distance takes the same step down wherever it starts.
    expect(
      Math.abs(wanted(1) - wanted(2) - (wanted(2) - wanted(4))),
    ).toBeLessThanOrEqual(1);
  });

  test("nothing in front of it is no picture", () => {
    expect(
      logDepth({ width: 1, height: 1, depth: new Float32Array([0]) }),
    ).toBeNull();
  });
});
