import { describe, expect, test } from "bun:test";
import { followPage, putAllDown, startPlace, unfollowed } from "./changes";
import { SetDesk } from "./desk";
import { manuscript } from "./fixture";
import { distance } from "./geometry";
import { look } from "./sight";
import { contradictions } from "./stage";
import type { SetStorage } from "./store";

const nowhere: SetStorage = {
  load: async () => null,
  update: async () => {},
  list: async () => [],
};
const PAGE = [
  "Mara stood at the door with her coat still buttoned. Tomas sat behind the ticket counter, under the lamp, and he did not look up.",
  "Between the bench and the desk an iron pillar held up the ceiling.",
  "She crossed to the window and watched the water.",
  "She went back to the door. He saw her hand on the latch.",
];

async function open(...blocks: string[]) {
  const desk = new SetDesk("f", nowhere);
  await desk.open();
  desk.names = ["Mara", "Tomas"].map((name) => ({
    ...{ id: name.toLowerCase(), kind: "person" as const, name },
    ...{ aliases: [], updatedAt: 0 },
  }));
  desk.read(manuscript(...blocks));
  startPlace(desk, 0, "ferry office", "room");
  return desk;
}
const openingAt = (desk: SetDesk, name: string) => {
  const { plan } = desk.stage(0)!;
  const opening = plan.openings.find((item) => item.name === name)!;
  const wall = plan.walls.find((item) => item.id === opening.wall)!;
  const long = distance(wall.a, wall.b);
  const t = opening.at / long;
  return {
    x: wall.a.x + (wall.b.x - wall.a.x) * t,
    y: wall.a.y + (wall.b.y - wall.a.y) * t,
  };
};

describe("a scene walked through as its sentences have it", () => {
  test("everybody goes where each sentence puts them, in one step", async () => {
    const desk = await open(...PAGE);
    putAllDown(desk, 0);
    const lines = desk.stage(0)!.lines.map((line) => line.text);
    const at = (words: string) =>
      desk.stage(0)!.at(lines.findIndex((text) => text.includes(words))).staging
        .marks;
    const [door, window] = ["door", "window"].map((name) =>
      openingAt(desk, name),
    );
    // On the threshold, 34 cm in from the face of a 15 cm wall.
    expect(distance(at("Mara stood").mara.at, door)).toBeLessThan(0.6);
    expect(distance(at("She crossed").mara.at, window)).toBeLessThan(0.6);
    expect(distance(at("She went back").mara.at, door)).toBeLessThan(0.6);
    expect(at("He saw").tomas).toEqual(at("Mara stood").tomas);
    expect(unfollowed(desk.stage(0)!)).toEqual([]);

    desk.undo();
    expect(desk.stage(0)!.scene.moments).toEqual([]);
    expect(desk.stage(0)!.plan.pieces).toEqual([]);
  });

  test("a press follows what was written since, and leaves what was left", async () => {
    const desk = await open(PAGE[0]);
    putAllDown(desk, 0);
    desk.read(manuscript(PAGE[0], "She crossed to the counter."));
    expect(unfollowed(desk.stage(0)!)).toHaveLength(1);
    expect(contradictions(desk.stage(0)!)).toHaveLength(1);
    followPage(desk, 0);
    expect(unfollowed(desk.stage(0)!)).toEqual([]);
  });

  test("a long scene is followed at once", async () => {
    const blocks = Array.from({ length: 60 }, (_, i) =>
      i % 2
        ? `She went back to the door, ${i} steps.`
        : `She crossed to the window, ${i} steps.`,
    );
    const desk = await open(PAGE[0], ...blocks);
    const start = performance.now();
    putAllDown(desk, 0);
    expect(performance.now() - start).toBeLessThan(1500);
    expect(unfollowed(desk.stage(0)!)).toEqual([]);
  });
});

describe("somebody who sits", () => {
  test("has a seat under a roof, whether or not it is drawn", async () => {
    const desk = await open(PAGE[0]);
    putAllDown(desk, 0);
    const { set } = desk.stage(0)!.at(1);
    // 0.45 m of seat, and 0.935 - 0.47 of 1.7 m above it.
    expect(set.bodies.get("tomas")!.eye.z).toBeCloseTo(0.45 + 0.465 * 1.7, 6);
    // So he sees over a counter 95 cm high to somebody standing at the door.
    expect(look(set, "tomas", "mara")!.shows).toContain("head");
  });
});
