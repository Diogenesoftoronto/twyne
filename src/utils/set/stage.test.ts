import { describe, expect, test } from "bun:test";
import type { StoryName } from "../story/names";
import { claimsIn, hoursIn, saysOnPage } from "./claims";
import { manuscript } from "./fixture";
import {
  newOpening,
  newRoom,
  type SetMark,
  type SetPlace,
  type SetScene,
} from "./model";
import { pageScenes, wordsFor } from "./page";
import { clockOnPage, contradictions, openStage } from "./stage";
import { setLeaf, setMark } from "./staging";

const names: StoryName[] = [
  {
    id: "mara",
    kind: "person",
    name: "Mara",
    aliases: ["Mrs Vane"],
    updatedAt: 0,
  },
  { id: "tom", kind: "person", name: "Tom", aliases: [], updatedAt: 0 },
];
const people = {
  mara: { id: "mara", height: 1.65, says: "she" as const },
  tom: { id: "tom", height: 1.8, says: "he" as const },
};
const mark = (
  x: number,
  y: number,
  facing: number,
  pose: SetMark["pose"] = "standing",
): SetMark => ({
  at: { x, y },
  facing,
  pose,
});

/**
 * The ferry office: 8 m by 5 m, the door in the middle of the east wall, a
 * window in the west, a pillar in the middle and a desk by the window.
 */
const walls = newRoom({ x: 0, y: 0 }, { x: 8, y: 5 });
const place: SetPlace = {
  id: "office",
  name: "Ferry office",
  base: {
    walls,
    openings: [
      newOpening("door", walls[1], 2.5, { id: "door", name: "door" }),
      newOpening("window", walls[3], 2.5, { id: "window", name: "window" }),
    ],
    pieces: [
      {
        id: "pillar",
        kind: "pillar",
        name: "iron pillar",
        at: { x: 4.2, y: 2.5 },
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
        at: { x: 1.4, y: 1 },
        turn: 0,
        w: 1.4,
        d: 0.7,
        h: 0.75,
        base: 0,
        words: [],
      },
    ],
    roof: 2.7,
  },
  states: [],
  north: 0,
  sky: { latitude: 51.5 },
  updatedAt: 0,
};

function staged(
  text: string,
  marks: Record<string, SetMark>,
  over: Partial<SetScene> = {},
) {
  const { lines } = pageScenes(manuscript(text))[0];
  let scene: SetScene = {
    id: "s",
    folioId: "f",
    placeId: "office",
    stateId: null,
    opening: wordsFor("f", lines[0]),
    order: 0,
    day: { month: 3, day: 20 },
    clock: 16 * 60,
    noise: "room",
    moments: [],
    left: [],
    ideas: [],
    updatedAt: 0,
    ...over,
  };
  for (const [id, at] of Object.entries(marks))
    scene = setMark(scene, lines, 0, id, at);
  return openStage({ scene, place, lines, names, people });
}
const atDoor = { tom: mark(1.4, 2.5, 90), mara: mark(7.5, 2.5, 270) };

describe("what the page claims", () => {
  const read = (text: string, line = 0) => {
    const { lines } = pageScenes(manuscript(text))[0];
    return claimsIn(lines, line, {
      names,
      says: new Map([
        ["mara", "she"],
        ["tom", "he"],
      ]),
      people: new Set(["mara", "tom"]),
      plan: place.base,
    }).map((claim) => [
      claim.kind,
      "who" in claim ? claim.who.id : null,
      "what" in claim ? claim.what.id : null,
    ]);
  };

  test("who saw what, with the pronouns told apart", () => {
    expect(
      read("Mara waited. Tom looked up, and he saw her hand on the latch.", 1),
    ).toEqual([["sees", "tom", "mara"]]);
    expect(read("From the doorway Tom could see the desk.")).toEqual([
      ["sees", "tom", "desk"],
    ]);
    expect(read("Tom watched Mara cross the room.")).toEqual([
      ["sees", "tom", "mara"],
    ]);
    expect(read("Tom couldn’t see Mara.")).toEqual([["unseen", "tom", "mara"]]);
  });

  test("what is thought, denied, supposed or said aloud claims nothing", () => {
    for (const text of [
      "“He saw her hand on the latch,” Mara said.",
      "If Tom saw Mara he gave no sign.",
      "Tom never saw Mara.",
      "Tom remembered how he saw Mara.",
      "Tom saw her letter was wet.",
      "Mara saw what he had done.",
      "Nobody saw her.",
      "If Tom couldn’t see Mara, she was safe.",
      "Mara stood as though Tom could not hear her.",
    ])
      expect([text, read(text)]).toEqual([text, []]);
    // Something else that is denied before it takes nothing from it.
    expect(read("Tom did not turn, and could not see Mara.")).toEqual([
      ["unseen", "tom", "mara"],
    ]);
  });

  test("hearing, reaching, steps, sides, doors and places", () => {
    expect(read("Tom heard Mara whisper.")).toEqual([["hears", "tom", "mara"]]);
    expect(read("Mara was tired. “Now,” she whispered to Tom.", 1)).toEqual([
      ["hears", "tom", "mara"],
    ]);
    expect(read("Tom touched Mara’s sleeve.")).toEqual([
      ["reaches", "tom", "mara"],
    ]);
    expect(read("Tom was four steps from the door.")).toEqual([
      ["distance", "tom", "door"],
    ]);
    expect(read("Mara crossed the room in six strides.")).toEqual([
      ["crossed", "mara", null],
    ]);
    expect(read("The desk on Mara’s left was bare.")).toEqual([
      ["side", "mara", "desk"],
    ]);
    expect(read("The door shut behind Mara.")).toEqual([
      ["side", "mara", "door"],
      ["leaf", null, "door"],
    ]);
    expect(read("Mara stood at the window.")).toEqual([
      ["at", "mara", "window"],
    ]);
    expect(read("Tom turned and went back to the desk.")).toEqual([
      ["at", "tom", "desk"],
    ]);
    expect(read("The door was open.")).toEqual([["leaf", null, "door"]]);
    expect(read("Sunlight fell across the desk.")).toEqual([
      ["sun on", null, "desk"],
    ]);
    expect(read("The low sun was in Mara’s eyes.")).toEqual([
      ["sun in eyes", "mara", null],
    ]);
  });

  test("two people who could both be meant are left alone", () => {
    const both: StoryName[] = [
      ...names,
      { id: "ann", kind: "person", name: "Ann", aliases: [], updatedAt: 0 },
    ];
    const { lines } = pageScenes(
      manuscript("Ann and Mara waited. Tom saw her."),
    )[0];
    const cast = {
      names: both,
      says: new Map([
        ["mara", "she"],
        ["ann", "she"],
        ["tom", "he"],
      ] as const),
      people: new Set(["mara", "tom", "ann"]),
      plan: place.base,
    };
    expect(
      claimsIn(lines, 1, cast).filter(
        (claim) => "what" in claim && claim.what.id,
      ),
    ).toEqual([]);
  });

  test("what the page calls somebody is read from the page", () => {
    const { lines } = pageScenes(
      manuscript(
        "Mara waited. She was cold. Her hands shook. Tom came in. He sat, and he said nothing.",
      ),
    )[0];
    expect([...saysOnPage(lines, names)]).toEqual([
      ["mara", "she"],
      ["tom", "he"],
    ]);
  });

  test("the hour, in figures and in words", () => {
    const hours = (text: string) =>
      hoursIn(text).map(({ at, part, label }) => at ?? part ?? label);
    expect(hours("It was half past six.")).toEqual([390]);
    expect(hours("At seven o’clock the bell rang.")).toEqual([420]);
    expect(hours("The 18:42 was late.")).toEqual([18 * 60 + 42 + 1440]);
    expect(hours("It was ten past four in the afternoon.")).toEqual([
      16 * 60 + 10 + 1440,
    ]);
    expect(hours("Twenty-five to nine, and nobody came.")).toEqual([515]);
    expect(hours("They came at three o’clock in the morning.")).toEqual([
      3 * 60 + 1440,
    ]);
    expect(hours("He waited five to ten minutes.")).toEqual([]);
    expect(hours("It was nearly dusk.")).toEqual(["dusk"]);
    expect(
      hours("Every evening she walked; that morning had been warm."),
    ).toEqual([]);
    const { lines } = pageScenes(
      manuscript("The office was shut. It was quarter to five."),
    )[0];
    expect(clockOnPage(lines, place, { month: 6, day: 21 })).toBe(16 * 60 + 45);
  });
});

describe("the page beside the plan", () => {
  test("he saw her hand on the latch, with the pillar between them", () => {
    const stage = staged(
      "Mara reached the door. He saw her hand on the latch.",
      atDoor,
    );
    const [found] = contradictions(stage, 1);
    expect(found).toMatchObject({
      kind: "sees",
      who: "tom",
      what: "mara",
      agrees: false,
      page: "Tom sees Mara’s hands",
      plan: "The iron pillar is in the way, 2.5 m from Tom",
    });
    expect(found.line3?.stop?.id).toBe("pillar");
    expect(stage.lines[1].text.slice(found.from, found.to)).toBe(
      "He saw her hand",
    );
    // Moving him where it says clears it.
    const [fix] = found.fixes;
    expect(fix.do).toBe("mark");
    const moved = setMark(
      stage.scene,
      stage.lines,
      1,
      "tom",
      (fix as { mark: SetMark }).mark,
    );
    expect(contradictions(openStage({ ...stage, scene: moved }), 1)).toEqual(
      [],
    );
    // And leaving it is remembered.
    const left = { ...stage.scene, left: [found.key] };
    expect(contradictions(openStage({ ...stage, scene: left }))).toEqual([]);
  });

  test("a clear line agrees, and says how long it is", () => {
    const stage = staged("Tom saw Mara.", {
      tom: mark(1.4, 4, 90),
      mara: mark(7.5, 4, 270),
    });
    expect(contradictions(stage)).toEqual([]);
    expect(stage.readings(0)[0]).toMatchObject({
      agrees: true,
      plan: "A clear line, 6 m",
    });
  });

  test("a whisper across the office does not carry", () => {
    const stage = staged("“Now,” Mara whispered to Tom.", atDoor);
    expect(contradictions(stage)[0]).toMatchObject({
      kind: "hears",
      page: "Tom hears Mara",
      plan: "6.1 m: a whisper does not carry that far",
    });
    expect(
      contradictions(
        staged("“Now,” Mara whispered to Tom.", {
          ...atDoor,
          tom: mark(6.8, 2.5, 90),
        }),
      ),
    ).toEqual([]);
  });

  test("steps, reach and sides", () => {
    // Tom is 1.8 m tall, so 0.774 m to a step; 6.1 m from the door's side of the room.
    const steps = staged("Tom was three steps from the door.", atDoor);
    expect(contradictions(steps)[0].plan).toMatch(/^8 steps, /);
    expect(
      contradictions(staged("Tom was seven steps from the door.", atDoor)),
    ).toEqual([]);
    expect(contradictions(staged("Tom took Mara’s arm.", atDoor))[0].plan).toBe(
      "They are 6.1 m apart, and an arm is about 70 cm",
    );
    // Mara faces west; the desk is ahead of her and to the right.
    const side = staged("The desk on Mara’s left was bare.", atDoor);
    const [found] = contradictions(side);
    expect(found).toMatchObject({
      page: "The desk is on Mara’s left",
      agrees: false,
    });
    const turned = found.fixes[0] as { mark: SetMark };
    const again = setMark(side.scene, side.lines, 0, "mara", turned.mark);
    expect(contradictions(openStage({ ...side, scene: again }))).toEqual([]);
  });

  test("nobody reaches through a wall, or a shut door", () => {
    const beside = (y: number) => ({
      tom: mark(7.6, y, 90),
      mara: mark(8.4, y, 270),
    });
    // The east wall is at 8 and its door from 2.07 to 2.93: 80 cm apart.
    const wall = staged("Tom touched Mara’s sleeve.", beside(1));
    expect(wall.readings(0)[0]).toMatchObject({
      agrees: false,
      plan: "The wall is between them",
    });
    const shut = staged("Tom touched Mara’s sleeve.", beside(2.5));
    const as = (leaf: "open" | "shut") =>
      openStage({
        ...shut,
        scene: setLeaf(shut.scene, shut.lines, 0, "door", leaf),
      }).readings(0)[0];
    expect(as("shut")).toMatchObject({
      agrees: false,
      plan: "The door is between them",
    });
    expect(as("open").agrees).toBe(true);
  });

  test("the same words said again are another reading, to be left by themselves", () => {
    const stage = staged(
      "Tom saw Mara. Mara crossed the room. Tom saw Mara.",
      atDoor,
    );
    const [first, second] = contradictions(stage);
    expect([first.line, second.line]).toEqual([0, 2]);
    expect(second.key).toBe(`${first.key}|2`);
    const left = openStage({
      ...stage,
      scene: { ...stage.scene, left: [first.key] },
    });
    expect(contradictions(left).map(({ line }) => line)).toEqual([2]);
  });

  test("the sun falls on somebody by the window, and not by the door", () => {
    // At four on 20 March it is in the south-west, 18° up, and comes in at the
    // west window: a metre in and half a metre north of its middle, it is met.
    const text = "Sunlight fell on Mara.";
    const lit = (at: SetMark) => staged(text, { mara: at }).readings(0)[0];
    expect(lit(mark(1, 2, 90)).agrees).toBe(true);
    expect(lit(mark(7.5, 2.5, 270))).toMatchObject({ agrees: false });
  });

  test("where she stands, and an offer to put her there", () => {
    const stage = staged("Mara stood at the window.", { tom: atDoor.tom });
    const [reading] = stage.readings(0);
    expect(reading).toMatchObject({
      agrees: null,
      plan: "Mara has no mark yet",
    });
    const { mark: offered } = reading.fixes[0] as { mark: SetMark };
    // Indoors, just inside the west wall, looking out.
    expect(offered.at.x).toBeCloseTo(0.42, 2);
    expect(offered.at.y).toBeCloseTo(2.5, 2);
    expect(offered.facing).toBe(270);
    const far = staged("Mara stood at the window.", atDoor);
    expect(contradictions(far)[0].plan).toBe("Mara is 7.4 m from the window");
  });

  test("doors, the hour and the sun", () => {
    const open = staged("The door was open.", {});
    expect(contradictions(open)[0]).toMatchObject({
      plan: "It stands shut on the plan",
      fixes: [{ do: "leaf", id: "door", leaf: "open" }],
    });
    expect(contradictions(staged("It was midnight.", {}))[0]).toMatchObject({
      plan: "The clock here says 16:00",
      fixes: [{ do: "clock", clock: 0 }],
    });
    // At the equinox at 16:00 the sun is 18 degrees up and south of west; the
    // window is in the west wall and the desk is north of it.
    const sun = staged("The low sun was in Mara’s eyes.", {
      mara: mark(1, 2.1, 250),
    });
    expect(sun.readings(0)[0].agrees).toBe(true);
    const away = staged("The low sun was in Mara’s eyes.", {
      mara: mark(1, 2.1, 60),
    });
    expect(contradictions(away)[0].plan).toMatch(
      /^At 16:00 the sun is 1\d° up in the west-south-west, and Mara faces away from it$/,
    );
    const night = staged(
      "Sunlight fell across the desk.",
      {},
      { clock: 23 * 60 },
    );
    expect(contradictions(night)[0].plan).toMatch(
      /^At 23:00 the sun has been down since 18:/,
    );
  });

  test("it asks whom a pronoun means rather than guess", () => {
    const { lines } = pageScenes(
      manuscript("Mara waited by the door. Tom stood still. He saw Mara."),
    )[0];
    const stage = staged(lines.map((line) => line.text).join(" "), atDoor);
    const unknown = openStage({ ...stage, people: { mara: people.mara } });
    expect(unknown.readings(2)[0]).toMatchObject({
      agrees: null,
      asks: { says: "he", of: ["tom"] },
    });
  });
});
