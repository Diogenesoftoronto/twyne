import { describe, expect, test } from "bun:test";
import {
  addRoom,
  addWall,
  layOut,
  moveJoint,
  moveOpening,
  moveWall,
  newPiece,
  putOpening,
  renamed,
  roomyFor,
  setDown,
  settle,
  snapEnd,
  spotFor,
} from "./edit";
import { buildSet } from "./build";
import { boundsOf, clash, rectangle } from "./geometry";
import { emptyPlan, type SetPlan } from "./model";
import { footprint } from "./pieces";
import type { TrayItem } from "./tray";

const room = (): SetPlan =>
  addRoom(emptyPlan(2.7), { x: 0, y: 0 }, { x: 6, y: 4 })!;
const item = (kind: TrayItem["kind"], name: string, count = 1): TrayItem => ({
  key: name,
  kind,
  name,
  count,
  mentions: [],
});

describe("walls", () => {
  test("a wall being drawn runs square, to the decimetre, and finds corners", () => {
    const plan = room();
    // 3 degrees off square, 2.03 m long.
    const to = snapEnd(emptyPlan(), { x: 2.03, y: 0.1 }, { x: 0, y: 0 }, 0.2);
    expect(to).toEqual({ x: 2, y: 0 });
    expect(snapEnd(plan, { x: 5.9, y: 0.1 }, { x: 3, y: 2 }, 0.2)).toEqual({
      x: 6,
      y: 0,
    });
    // Ending on the face of the south wall.
    expect(snapEnd(plan, { x: 3, y: 3.95 }, { x: 3, y: 0 }, 0.2)).toEqual({
      x: 3,
      y: 4,
    });
    expect(addWall(plan, { x: 1, y: 1 }, { x: 1.1, y: 1 })).toBeNull();
  });

  test("pushing a wall takes its corners and whatever stops against it", () => {
    let plan = room();
    plan = addWall(plan, { x: 3, y: 0 }, { x: 3, y: 4 })!.plan;
    const south = plan.walls[2];
    // The south wall runs from right to left, so its right hand is up the sheet.
    const moved = moveWall(plan, south.id, -1);
    expect(moved.walls[2]).toMatchObject({
      a: { x: 6, y: 5 },
      b: { x: 0, y: 5 },
    });
    expect(moved.walls[1].b).toEqual({ x: 6, y: 5 });
    expect(moved.walls[3].a).toEqual({ x: 0, y: 5 });
    expect(moved.walls[4].b).toEqual({ x: 3, y: 5 });
  });

  test("moving a corner keeps windows inside their wall", () => {
    let plan = room();
    const window = putOpening(plan, "window", plan.walls[0].id, 5.3)!;
    plan = window.plan;
    const shorter = moveJoint(plan, { x: 6, y: 0 }, { x: 4, y: 0 });
    expect(shorter.walls[0].b).toEqual({ x: 4, y: 0 });
    expect(shorter.walls[1].a).toEqual({ x: 4, y: 0 });
    expect(shorter.openings[0].at).toBeCloseTo(4 - 0.55, 6);
  });

  test("a second room shares the wall between them", () => {
    const two = addRoom(room(), { x: 6, y: 0 }, { x: 9, y: 4 })!;
    expect(two.walls).toHaveLength(7);
    const set = buildSet(two);
    expect(set.indoors({ x: 7.5, y: 2 })).toBe(true);
  });
});

describe("doors and windows", () => {
  test("they do not overlap, and slide to where they are taken", () => {
    let plan = room();
    const north = plan.walls[0].id;
    const door = putOpening(plan, "door", north, 3)!;
    const window = putOpening(door.plan, "window", north, 3)!;
    plan = window.plan;
    const [first, second] = plan.openings;
    expect(Math.abs(first.at - second.at)).toBeGreaterThanOrEqual(
      (0.85 + 1.1) / 2,
    );
    const along = moveOpening(plan, door.id, { x: 1, y: 0.2 });
    expect(along.openings[0]).toMatchObject({ wall: north, at: 1 });
    const over = moveOpening(plan, door.id, { x: 5.8, y: 2 });
    expect(over.openings[0]).toMatchObject({ wall: plan.walls[1].id, at: 2 });
  });
});

describe("furniture", () => {
  test("a bed let go near a wall puts its head to it", () => {
    const plan = room();
    // A bed is 2 m deep; the wall's face is 8 cm in.
    const bed = settle(plan, {
      ...newPiece("bed", "bed", { x: 1.2, y: 2 }),
      turn: 0,
    });
    expect(bed.turn).toBe(270);
    expect(bed.at.x).toBeCloseTo(0.08 + 1 + 0.02, 6);
    const free = settle(plan, newPiece("table", "table", { x: 0.6, y: 2 }));
    expect(free.at).toEqual({ x: 0.6, y: 2 });
  });

  test("a lamp let go over a desk stands on it", () => {
    let plan = room();
    const desk = { ...newPiece("desk", "desk", { x: 3, y: 2 }) };
    plan = { ...plan, pieces: [desk] };
    expect(settle(plan, newPiece("lamp", "lamp", { x: 3.2, y: 2 })).base).toBe(
      0.75,
    );
    expect(settle(plan, newPiece("lamp", "lamp", { x: 5, y: 3 })).base).toBe(0);
  });

  test("a whole tray is laid out without anything standing in anything else", () => {
    const plan = layOut(
      room(),
      [
        item("lamp", "lamp"),
        item("chair", "chair", 2),
        item("table", "long table"),
        item("bed", "iron bed"),
        item("door", "door"),
        item("window", "window"),
        item("shelf", "bookcase"),
        item("hearth", "stove"),
      ],
      () => [],
    );
    expect(plan.openings.map((opening) => opening.kind)).toEqual([
      "door",
      "window",
    ]);
    expect(plan.pieces).toHaveLength(7);
    const set = buildSet(plan);
    const standing = plan.pieces.filter((piece) => piece.base === 0);
    for (const [i, piece] of standing.entries()) {
      expect(footprint(piece).every((corner) => set.indoors(corner))).toBe(
        true,
      );
      for (const other of standing.slice(i + 1)) {
        const chair = [piece, other].some((one) => one.kind === "chair");
        if (!chair)
          expect(clash(footprint(piece), footprint(other), 0.02)).toBe(false);
      }
    }
    expect(
      plan.pieces.find((piece) => piece.kind === "lamp")!.base,
    ).toBeGreaterThan(0.5);
  });

  test("a door set down after the furniture is not put behind it", () => {
    // Six by four, with a desk before the middle of the north wall.
    const plan = room();
    const [north, east] = plan.walls;
    const desk = {
      ...newPiece("desk", "desk", { x: 3, y: 0.5 }),
      w: 1.4,
      d: 0.7,
    };
    const door = (furnished: SetPlan) => {
      const down = setDown(furnished, item("door", "door"), [])!;
      return down.plan.openings[0];
    };
    expect(door(plan)).toMatchObject({ wall: north.id, at: 3 });
    // The south wall is as long, and its middle is free.
    const south = plan.walls[2];
    const filled = { ...plan, pieces: [desk] };
    expect(door(filled)).toMatchObject({ wall: south.id, at: 3 });
    // A counter a metre before that leaves the side wall.
    const counter = {
      ...newPiece("counter", "counter", { x: 3, y: 2.7 }),
      w: 2.4,
      d: 0.6,
    };
    const both = { ...plan, pieces: [desk, counter] };
    expect(door(both)).toMatchObject({ wall: east.id, at: 2 });
    // A window over a desk is where one would have it.
    const window = setDown(filled, item("window", "window"), [])!;
    expect(window.plan.openings[0]).toMatchObject({ wall: north.id, at: 3 });
  });

  test("four walls make room for it all, wherever they were drawn", () => {
    const beds = [item("bed", "bed", 6)];
    const size = (from: { x: number; y: number }) => {
      const plan = addRoom(emptyPlan(2.7), from, {
        x: from.x + 6,
        y: from.y + 4,
      })!;
      const { walls } = roomyFor(plan, beds);
      const { x0, y0, x1, y1 } = boundsOf(walls.flatMap(({ a, b }) => [a, b]))!;
      return { corner: [x0, y0], wide: x1 - x0, deep: y1 - y0 };
    };
    const here = size({ x: 0, y: 0 });
    expect(here.wide).toBeGreaterThan(6);
    const there = size({ x: -6, y: -4 });
    expect(there.corner).toEqual([-6, -4]);
    expect(there.wide).toBeCloseTo(here.wide, 5);
    expect(there.deep).toBeCloseTo(here.deep, 5);
  });

  test("a full wall refuses, a plan with no walls has no doors, and open ground works", () => {
    expect(setDown(emptyPlan(null), item("door", "gate"), [])).toBeNull();
    const oak = spotFor(
      emptyPlan(null),
      newPiece("tree", "oak", { x: 9, y: 9 }),
    );
    expect(oak.at).toEqual({ x: 0, y: 0 });
  });

  test("a new name can change what it is", () => {
    const table = newPiece("table", "table", { x: 0, y: 0 });
    expect(renamed(table, "long table")).toMatchObject({
      kind: "table",
      name: "long table",
      w: 1.6,
    });
    expect(
      renamed(newPiece("thing", "it", { x: 0, y: 0 }), "iron stove"),
    ).toMatchObject({ kind: "hearth", lit: false });
  });

  test("overlap, not touching", () => {
    const square = rectangle({ x: 0, y: 0 }, 2, 2);
    expect(clash(square, rectangle({ x: 2, y: 0 }, 2, 2))).toBe(false);
    expect(clash(square, rectangle({ x: 1.9, y: 0 }, 2, 2))).toBe(true);
    expect(clash(square, rectangle({ x: 1.6, y: 1.6 }, 1, 1, 45))).toBe(false);
  });
});
