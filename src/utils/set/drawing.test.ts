import { describe, expect, test } from "bun:test";
import { buildSet } from "./build";
import { labelSpots } from "./drawing";
import { boundsOf } from "./geometry";
import { emptyPlan, newRoom, type SetPiece } from "./model";

const counter: SetPiece = {
  id: "counter",
  kind: "counter",
  name: "ticket counter",
  at: { x: 6.8, y: 1.7 },
  turn: 0,
  w: 2.3,
  d: 0.6,
  h: 1.1,
  base: 0,
  words: [],
};
const shelf: SetPiece = { ...counter, id: "shelf", name: "shelf", d: 0.9 };
/** Eight metres by five, and the counter shut in on every side but the wall's. */
const office = buildSet({
  ...emptyPlan(),
  walls: newRoom({ x: 0, y: 0 }, { x: 8, y: 5 }),
  pieces: [
    counter,
    { ...shelf, at: { x: 6.8, y: 0.9 } },
    { ...shelf, id: "other", at: { x: 6.8, y: 2.5 } },
    { ...shelf, id: "third", at: { x: 4.4, y: 1.7 }, d: 3 },
  ],
});
/** Pixels on paper for a sheet as narrow as a telephone. */
const NARROW = 2.7;
const spotFor = (right: number) =>
  labelSpots(
    office,
    NARROW,
    () => true,
    (id) => id,
    { x0: -0.6, y0: -1, x1: right, y1: 6 },
  ).get("counter")!;

describe("names on the plan", () => {
  test("one goes past the wall where there is paper for it", () => {
    const spot = spotFor(12);
    expect(spot.crowded).toBe(false);
    expect(boundsOf(spot.box)!.x0).toBeGreaterThan(7.9);
  });

  test("with little paper it stands along the wall", () => {
    const spot = spotFor(8.6);
    expect(spot).toMatchObject({ turn: -90, crowded: false });
    expect(boundsOf(spot.box)!.x1).toBeLessThan(8.6);
  });

  test("with none it waits to be asked for", () => {
    expect(spotFor(8.2).crowded).toBe(true);
  });
});
