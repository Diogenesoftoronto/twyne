import { describe, expect, test } from "bun:test";
import type { StoryName } from "../story/names";
import {
  goesOut,
  comesIn,
  putAllDown,
  putDown,
  putMark,
  putPersonDown,
  startPlace,
  takeAway,
  waiting,
} from "./changes";
import { SetDesk } from "./desk";
import { manuscript } from "./fixture";
import { about, fromHere } from "./here";
import { newOpening, newRoom, type SetMark, type SetPlan } from "./model";
import type { SetStorage } from "./store";

const names: StoryName[] = [
  { id: "mara", kind: "person", name: "Mara", aliases: [], updatedAt: 0 },
  { id: "tom", kind: "person", name: "Tom", aliases: [], updatedAt: 0 },
  { id: "ellis", kind: "person", name: "Ellis", aliases: [], updatedAt: 0 },
];
const mark = (x: number, y: number, facing: number): SetMark => ({
  at: { x, y },
  facing,
  pose: "standing",
});
const nowhere: SetStorage = {
  load: async () => null,
  update: async () => {},
  list: async () => [],
};

const text = [
  "She stood by the desk. He waited at the door, by the two chairs and the lamp.",
  "Mara looked at Tom. Tom left. Ellis said nothing.",
];

async function open(...blocks: string[]) {
  const desk = new SetDesk("f", nowhere);
  await desk.open();
  desk.names = names;
  desk.read(manuscript(...(blocks.length ? blocks : text)));
  return desk;
}

/** 8 m by 5 m, a pillar half a metre across in the middle, the sun in at the west window. */
const walls = newRoom({ x: 0, y: 0 }, { x: 8, y: 5 });
const office: SetPlan = {
  walls,
  openings: [
    newOpening("door", walls[1], 2.5, { id: "door", name: "door" }),
    newOpening("window", walls[3], 2.5, {
      id: "window",
      name: "west window",
      width: 1.4,
    }),
  ],
  pieces: [
    {
      id: "pillar",
      kind: "pillar",
      name: "pillar",
      at: { x: 4, y: 2.5 },
      turn: 0,
      w: 0.5,
      d: 0.5,
      h: 2.7,
      base: 0,
      words: [],
    },
    {
      id: "desk",
      kind: "desk",
      name: "desk",
      at: { x: 1.4, y: 0.5 },
      turn: 0,
      w: 1.4,
      d: 0.7,
      h: 0.75,
      base: 0,
      words: [],
    },
  ],
  roof: 2.7,
};

async function staged(marks: Record<string, SetMark>, clock = 17 * 60 + 40) {
  const desk = await open();
  const place = startPlace(desk, 0, "Ferry office", "room")!;
  desk.commit("Drew it", {
    places: [{ ...place, base: office, sky: { latitude: 51.5 } }],
    people: [
      { id: "mara", height: 1.65, says: "she" },
      { id: "tom", height: 1.8, says: "he" },
    ],
    scenes: [{ ...desk.scene(0)!, clock, day: { month: 3, day: 20 } }],
  });
  for (const [id, at] of Object.entries(marks)) putMark(desk, 0, 0, id, at);
  return desk;
}

describe("from here", () => {
  test("in front, behind and hidden, with what is in the way", async () => {
    const desk = await staged({
      mara: mark(1, 2.5, 90),
      tom: mark(7, 2.5, 270),
      ellis: mark(2.5, 3.6, 0),
    });
    const stage = desk.stage(0)!;
    const here = fromHere(stage, stage.at(0), "mara")!;
    // Three metres off, the pillar covers 25 cm to each side of the line; at the
    // door, seven metres off, that has grown to 58 cm, and the door is 43.
    expect(here.hidden).toEqual([
      { id: "tom", name: "Tom", person: true, note: "behind the pillar" },
      {
        id: "door",
        name: "the door",
        person: false,
        note: "behind the pillar",
      },
    ]);
    expect(here.behind.map((item) => item.name)).toEqual(["the west window"]);
    expect(here.ahead.map((item) => item.id)).toContain("ellis");
    expect(here.ahead.map((item) => item.id)).toContain("pillar");
  });

  test("the quietest voice each of the others would follow", async () => {
    // Ellis is 1.9 m off and Tom 6 m, in a quiet room of 34 dB. A whisper is
    // 34 − 20·log₁₀ 1.86 = 28.6: under the room. Talk at 6 m is 60 − 15.6 = 44.4.
    const desk = await staged({
      mara: mark(1, 2.5, 90),
      tom: mark(7, 2.5, 270),
      ellis: mark(2.5, 3.6, 0),
    });
    const stage = desk.stage(0)!;
    expect(fromHere(stage, stage.at(0), "mara")!.heard).toEqual([
      { voice: "talk", ids: ["tom", "ellis"] },
    ]);
  });

  test("the evening sun comes in at the west window and into the eyes of whoever faces it", async () => {
    // At the equinox the sun sets due west a little after six by the sun's own time.
    const desk = await staged(
      { tom: mark(2, 2.5, 270), mara: mark(5.5, 1, 270) },
      17 * 60 + 20,
    );
    const stage = desk.stage(0)!;
    expect(fromHere(stage, stage.at(0), "tom")!.light).toEqual([
      "The sun is in his eyes",
    ]);
    expect(fromHere(stage, stage.at(0), "mara")!.light).toEqual([]);
  });

  test("one thing from here: which side, how far, and the way on foot", async () => {
    const desk = await staged({
      mara: mark(1, 2.5, 90),
      tom: mark(7, 2.5, 270),
    });
    const stage = desk.stage(0)!;
    const tom = about(stage, stage.at(0), "mara", "tom")!;
    expect(tom.sight).toBe(
      "Out of sight, behind the pillar. 5.9 m in front of her",
    );
    // Round the pillar and to arm's length: 6 m less 0.6, a little over 5.4 m,
    // at 0.71 m a step.
    expect(tom.walk).toBe("8 steps, 4 seconds at a walk");
    expect(tom.step).toBeGreaterThan(0);
    expect(about(stage, stage.at(0), "mara", "mara")).toBeNull();
  });
});

describe("changing a set", () => {
  test("what the page mentions waits until it is on the plan", async () => {
    const desk = await open();
    expect(
      waiting(desk.stage(0)!).map((item) => [item.name, item.count]),
    ).toEqual([
      ["desk", 1],
      ["door", 1],
      ["chair", 2],
      ["lamp", 1],
      ["Mara", 1],
      ["Tom", 1],
      ["Ellis", 1],
    ]);
    startPlace(desk, 0, "Office", "room");
    const [item] = waiting(desk.stage(0)!);
    putDown(desk, 0, item);
    expect(desk.stage(0)!.plan.pieces[0]).toMatchObject({
      name: "desk",
      words: [{ quote: "the desk", folioId: "f" }],
    });
    putAllDown(desk, 0);
    expect(waiting(desk.stage(0)!)).toEqual([]);
    expect(Object.keys(desk.stage(0)!.at(1).staging.marks).sort()).toEqual([
      "ellis",
      "mara",
      "tom",
    ]);
    expect(
      desk.stage(0)!.plan.pieces.filter((piece) => piece.kind === "chair"),
    ).toHaveLength(2);
    // Things and people together are one step back.
    desk.undo();
    expect(desk.stage(0)!.plan.pieces).toHaveLength(1);
    expect(desk.stage(0)!.at(1).staging.marks).toEqual({});
  });

  test("people come in and go out at a sentence", async () => {
    const desk = await staged({});
    putPersonDown(desk, 0, 0, "tom", { x: 6, y: 2 });
    putPersonDown(desk, 0, 0, "mara", { x: 2, y: 2 });
    expect(desk.stage(0)!.at(0).staging.marks.mara.facing).toBe(90);
    comesIn(desk, 0, 2, "mara");
    goesOut(desk, 0, 3, "tom");
    const here = (line: number) =>
      Object.keys(desk.stage(0)!.at(line).staging.marks).sort();
    expect([here(0), here(2), here(3)]).toEqual([
      ["tom"],
      ["mara", "tom"],
      ["mara"],
    ]);
    takeAway(desk, 0, "tom");
    expect([here(0), here(2), here(3)]).toEqual([[], ["mara"], ["mara"]]);
    takeAway(desk, 0, "pillar");
    expect(desk.stage(0)!.plan.pieces.map((piece) => piece.id)).toEqual([
      "desk",
    ]);
  });

  test("a key held down is one step to take back", async () => {
    const desk = await staged({ tom: mark(2, 2, 0) });
    for (let i = 1; i <= 5; i++)
      putMark(
        desk,
        0,
        0,
        "tom",
        mark(2 + i / 10, 2, 0),
        "Moved Tom",
        "move:tom",
      );
    expect(desk.stage(0)!.at(0).staging.marks.tom.at.x).toBeCloseTo(2.5, 9);
    desk.undo();
    expect(desk.stage(0)!.at(0).staging.marks.tom.at.x).toBe(2);
  });
});
