import { describe, expect, test } from "bun:test";
import { buildSet, emptyStaging } from "./build";
import { emptyPlan, newOpening, newRoom, type SetPiece } from "./model";
import { strolled } from "./spots";

/** Ten metres by six, with a cupboard a metre square in the middle. */
const cupboard: SetPiece = {
  id: "cupboard",
  kind: "thing",
  name: "cupboard",
  at: { x: 5, y: 3 },
  turn: 0,
  w: 1,
  d: 1,
  h: 2,
  base: 0,
  words: [],
};
const set = buildSet(
  {
    ...emptyPlan(3),
    walls: newRoom({ x: 0, y: 0 }, { x: 10, y: 6 }),
    pieces: [cupboard],
  },
  emptyStaging(),
);

test("a shut door lets the writer through, and no wall beside it does", () => {
  const plan = {
    ...emptyPlan(3),
    walls: newRoom({ x: 0, y: 0 }, { x: 10, y: 6 }),
  };
  const door = newOpening("door", plan.walls[1], 3, { leaf: "shut" });
  const shut = buildSet({ ...plan, openings: [door] }, emptyStaging());
  const walk = (y: number) => {
    let at = { x: 9.5, y };
    for (let i = 0; i < 20; i++) at = strolled(shut, at, { x: 0.1, y: 0 });
    return at.x;
  };
  expect(walk(3)).toBeCloseTo(11.5, 9);
  expect(walk(1)).toBeLessThan(9.8);
});

describe("walking about on one's own feet", () => {
  test("over open floor, as far as was meant", () => {
    expect(strolled(set, { x: 1, y: 5 }, { x: 1, y: -0.5 })).toEqual({
      x: 2,
      y: 4.5,
    });
  });
  test("not through a wall, but along it", () => {
    // The east wall is at 10, and its near side at 9.92.
    expect(strolled(set, { x: 9.7, y: 3 }, { x: 0.5, y: 0 })).toEqual({
      x: 9.7,
      y: 3,
    });
    expect(strolled(set, { x: 9.7, y: 3 }, { x: 0.5, y: 0.5 })).toEqual({
      x: 9.7,
      y: 3.5,
    });
  });
  test("nor over a wall in one long step", () => {
    // Half a metre on from 9.77 is 10.27, well clear of its far side at 10.08.
    expect(strolled(set, { x: 9.77, y: 3 }, { x: 0.5, y: 0 })).toEqual({
      x: 9.77,
      y: 3,
    });
  });
  test("nor through a cupboard, whose near side is at 4.5", () => {
    expect(strolled(set, { x: 4.1, y: 3 }, { x: 0.5, y: 0 })).toEqual({
      x: 4.1,
      y: 3,
    });
  });
  test("however short the steps are: fourteen centimetres from it is the end", () => {
    let at = { x: 4.1, y: 3 };
    for (let i = 0; i < 20; i++) at = strolled(set, at, { x: 0.07, y: 0 });
    expect(at.x).toBeCloseTo(4.31, 9);
  });
  test("but nobody is held by what they already stand against", () => {
    expect(strolled(set, { x: 4.4, y: 3 }, { x: -0.5, y: 0 }).x).toBeCloseTo(
      3.9,
      9,
    );
    expect(strolled(set, { x: 5, y: 3 }, { x: 0, y: 0.5 })).toEqual({
      x: 5,
      y: 3.5,
    });
  });
});
