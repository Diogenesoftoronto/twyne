import { expect, test, describe } from "bun:test";
import { putAllDown, startPlace } from "./changes";
import { SetDesk } from "./desk";
import { manuscript } from "./fixture";
import { clash, distance, mix, rotate, sub } from "./geometry";
import { moveWall, newPiece } from "./edit";
import { newRoom, type SetPiece, type SetPlan } from "./model";
import { footprint, KINDS } from "./pieces";
import type { SetStorage } from "./store";
import { likelyPeople } from "./tray";

const nowhere: SetStorage = {
  load: async () => null,
  update: async () => {},
  list: async () => [],
};
async function laid(
  ...blocks: string[]
): Promise<{ desk: SetDesk; plan: SetPlan }> {
  const desk = new SetDesk("f", nowhere);
  await desk.open();
  desk.read(manuscript(...blocks));
  startPlace(desk, 0, "ferry office", "room");
  putAllDown(desk, 0);
  return { desk, plan: desk.stage(0)!.plan };
}
const named = (plan: SetPlan, name: string): SetPiece =>
  plan.pieces.find((piece) => piece.name === name)!;

describe("the words say where things stand", () => {
  test("in the corner, between, and on the desk", async () => {
    const { plan } = await laid(
      "Mara stood at the door. Tomas sat behind the ticket counter, under the lamp.",
      "The stove ticked in the corner. Between the bench and the desk an iron pillar held up the ceiling.",
      "She crossed to the window and watched the water. Rain ran down the glass.",
      "She put her hand on the desk and slid the letter under the ledger.",
    );
    const [bench, desk, pillar] = ["bench", "desk", "iron pillar"].map((name) =>
      named(plan, name),
    );
    expect(distance(pillar.at, mix(bench.at, desk.at, 0.5))).toBeLessThan(0.5);

    const stove = named(plan, "stove");
    const corners = plan.walls.map((wall) => wall.a);
    expect(
      Math.min(...corners.map((corner) => distance(corner, stove.at))),
    ).toBeLessThan(1.1);

    for (const name of ["letter", "ledger"]) {
      const small = named(plan, name);
      expect(small.base).toBe(desk.h);
      expect(distance(small.at, desk.at)).toBeLessThan(desk.w / 2);
    }
    expect(named(plan, "lamp").base).toBe(named(plan, "ticket counter").h);

    // What she watched is outside, and nothing stands in anything else.
    const water = named(plan, "water");
    expect(
      clash(footprint(water), [
        { x: 0, y: 0 },
        { x: 5.4, y: 0 },
        { x: 5.4, y: 4 },
        { x: 0, y: 4 },
      ]),
    ).toBe(false);
    const solid = plan.pieces.filter(
      (piece) => !KINDS[piece.kind].small && !KINDS[piece.kind].flat,
    );
    for (const [i, a] of solid.entries())
      for (const b of solid.slice(i + 1))
        expect([a.name, b.name, clash(footprint(a), footprint(b))]).toEqual([
          a.name,
          b.name,
          false,
        ]);
  });

  test("somebody behind the counter has room to be there, and is", async () => {
    const desk = new SetDesk("f", nowhere);
    await desk.open();
    desk.names = [
      { id: "tomas", kind: "person", name: "Tomas", aliases: [], updatedAt: 0 },
    ];
    desk.read(manuscript("Tomas sat behind the ticket counter by the door."));
    startPlace(desk, 0, "ferry office", "room");
    putAllDown(desk, 0);
    const { plan, at } = desk.stage(0)!;
    const counter = named(plan, "ticket counter");
    const { tomas } = at(0).staging.marks;
    // On the wall's side of it, looking across it into the room.
    const across = rotate(sub(tomas.at, counter.at), -counter.turn);
    expect(across.y).toBeCloseTo(-counter.d / 2 - 0.4, 1);
    expect(tomas.pose).toBe("sitting");
    expect(tomas.facing).toBe((counter.turn + 180) % 360);
    expect(
      desk
        .stage(0)!
        .readings(0)
        .map((reading) => reading.agrees),
    ).toContain(true);
  });

  test("weather is nobody", () => {
    const desk = new SetDesk("f", nowhere);
    desk.read(
      manuscript(
        "Rain ran down the glass. Mara stood by the door. Gulls cried.",
      ),
    );
    expect(
      likelyPeople(desk.pages[0].lines, []).map((person) => person.name),
    ).toEqual(["Mara"]);
  });
});

test("a wall pushed out takes what stands against it along", () => {
  const walls = newRoom({ x: 0, y: 0 }, { x: 5, y: 4 });
  const [north] = walls;
  const bed = { ...newPiece("bed", "bed", { x: 2, y: 1.1 }), turn: 0 };
  const table = newPiece("table", "table", { x: 2.5, y: 2.6 });
  const plan: SetPlan = {
    walls,
    openings: [],
    pieces: [bed, table],
    roof: 2.5,
  };
  const moved = moveWall(plan, north.id, -0.5);
  expect(moved.pieces.find((piece) => piece.id === bed.id)!.at).toEqual({
    x: 2,
    y: 0.6,
  });
  expect(moved.pieces.find((piece) => piece.id === table.id)!.at).toEqual({
    x: 2.5,
    y: 2.6,
  });
});
