import { describe, expect, test } from "bun:test";
import { buildSet, emptyStaging, firstStop, type Staging } from "./build";
import { contains, crossing, grow, rectangle, turnBetween } from "./geometry";
import { hears } from "./hear";
import { againstLight, sunlit, sunOn } from "./light";
import { hiddenAt, eyesOf, look, nearestView } from "./sight";
import { compass, daylight, sunAt, zoneOffset } from "./sun";
import {
  emptyPlan,
  newOpening,
  newRoom,
  type SetMark,
  type SetPiece,
  type SetPlan,
} from "./model";
import { route, routeTo, stepsIn, walkSeconds } from "./walk";

/** A room 10 m wide and 6 m deep: north wall, east, south, west. */
function room(): SetPlan {
  return { ...emptyPlan(3), walls: newRoom({ x: 0, y: 0 }, { x: 10, y: 6 }) };
}

function piece(
  over: Partial<SetPiece> & Pick<SetPiece, "id" | "kind">,
): SetPiece {
  return {
    name: over.kind,
    at: { x: 5, y: 3 },
    turn: 0,
    w: 1,
    d: 1,
    h: 3,
    base: 0,
    words: [],
    ...over,
  };
}

const mark = (x: number, y: number, facing = 90): SetMark => ({
  at: { x, y },
  facing,
  pose: "standing",
});
const staged = (
  marks: Record<string, SetMark>,
  over: Partial<Staging> = {},
): Staging => ({ ...emptyStaging(), marks, ...over });

describe("lines and blocks", () => {
  test("a level line meets a block where it starts", () => {
    // A block from x = 4 to x = 6. A line from 0 to 10 enters at 4: t = 0.4.
    const set = buildSet({
      ...emptyPlan(null),
      pieces: [
        piece({ id: "block", kind: "counter", at: { x: 5, y: 0 }, w: 2 }),
      ],
    });
    const stop = firstStop(
      set.solids,
      { x: 0, y: 0, z: 1.6 },
      { x: 10, y: 0, z: 1.6 },
    );
    expect(stop?.id).toBe("block");
    expect(stop?.t).toBeCloseTo(0.4, 9);
    expect(stop?.at.x).toBeCloseTo(4, 9);
  });

  test("a line of sight passes over a low block and is caught by its far edge on the way down", () => {
    // From 1.6 m up at x = 0 to the floor at x = 10 the line falls 0.16 m a metre.
    // Over a block from 4 to 6 it is 0.96 m up at the near edge, 0.64 at the far.
    const block = (h: number) =>
      buildSet({
        ...emptyPlan(null),
        pieces: [
          piece({ id: "block", kind: "counter", at: { x: 5, y: 0 }, w: 2, h }),
        ],
      }).solids;
    const eye = { x: 0, y: 0, z: 1.6 };
    const floor = { x: 10, y: 0, z: 0 };
    expect(firstStop(block(0.6), eye, floor)).toBeNull();
    // 0.8 m tall: the line comes down to 0.8 at x = 5.
    expect(firstStop(block(0.8), eye, floor)?.at.x).toBeCloseTo(5, 9);
    expect(firstStop(block(1), eye, floor)?.at.x).toBeCloseTo(4, 9);
  });

  test("touching a corner is not crossing", () => {
    const square = rectangle({ x: 5, y: 1 }, 2, 2);
    expect(crossing({ x: 0, y: 0 }, { x: 10, y: 0 }, square)).toBeNull();
    expect(crossing({ x: 0, y: 1 }, { x: 10, y: 1 }, square)).toEqual([
      0.4, 0.6,
    ]);
    expect(contains(grow(square, 0.5), { x: 3.6, y: -0.4 })).toBe(true);
    expect(contains(grow(square, 0.5), { x: 3.4, y: 1 })).toBe(false);
  });

  test("the shorter turn", () => {
    expect(turnBetween(350, 10)).toBe(20);
    expect(turnBetween(10, 350)).toBe(-20);
    expect(turnBetween(0, 180)).toBe(180);
  });
});

describe("walls", () => {
  test("corners are mitred to the wall's thickness", () => {
    const plan = room();
    const set = buildSet(plan);
    const north = set.feet.get(plan.walls[0].id)!;
    // 0.16 m thick on centre lines: outside corner −0.08, inside corner 0.08.
    expect(north.aLeft.x).toBeCloseTo(-0.08, 9);
    expect(north.aLeft.y).toBeCloseTo(-0.08, 9);
    expect(north.aRight.x).toBeCloseTo(0.08, 9);
    expect(north.aRight.y).toBeCloseTo(0.08, 9);
    expect(north.aFree).toBe(false);
  });

  test("a wall that stops against another ends on its face", () => {
    const plan = room();
    const inner = {
      ...plan.walls[1],
      id: "inner",
      a: { x: 5, y: 0 },
      b: { x: 5, y: 4 },
    };
    const set = buildSet({ ...plan, walls: [...plan.walls, inner] });
    const foot = set.feet.get("inner")!;
    expect(foot.aLeft.y).toBeCloseTo(0.08, 9);
    expect(foot.aFree).toBe(false);
    expect(foot.bFree).toBe(true);
    expect(foot.bLeft.y).toBeCloseTo(4, 9);
  });

  test("indoors is what a flood from outside cannot reach", () => {
    const plan = room();
    const set = buildSet(plan);
    expect(set.indoors({ x: 5, y: 3 })).toBe(true);
    expect(set.indoors({ x: -1, y: 3 })).toBe(false);
    expect(set.indoors({ x: 10.6, y: 3 })).toBe(false);
    const open = buildSet({ ...plan, walls: plan.walls.slice(0, 3) });
    expect(open.indoors({ x: 5, y: 3 })).toBe(false);
  });
});

describe("sight", () => {
  const pillar = piece({ id: "pillar", kind: "pillar", w: 0.6, d: 0.6 });

  test("a pillar between two people hides one from the other", () => {
    const set = buildSet(
      { ...room(), pieces: [pillar] },
      staged({ tom: mark(1, 3), mara: mark(9, 3, 270) }),
    );
    const seen = look(set, "tom", "mara")!;
    expect(seen.clear).toBe("none");
    expect(seen.stop?.id).toBe("pillar");
    // The round face is 0.3 m from its middle, so the line stops by x = 4.7.
    expect(seen.stop!.at.x).toBeCloseTo(4.7, 1);
    expect(seen.metres).toBeCloseTo(8 - 0.08, 6);
  });

  test("half a step aside and the pillar no longer hides her", () => {
    const plan = { ...room(), pieces: [pillar] };
    const set = buildSet(
      plan,
      staged({ tom: mark(1, 3), mara: mark(9, 3, 270) }),
    );
    const clear = nearestView(set, "tom", "mara")!;
    expect(clear.metres).toBeLessThanOrEqual(0.75);
    const moved = buildSet(
      plan,
      staged({ tom: { ...mark(1, 3), at: clear.at }, mara: mark(9, 3, 270) }),
    );
    expect(look(moved, "tom", "mara")!.clear).not.toBe("none");
  });

  test("a counter hides the legs and shows the head", () => {
    // Eyes at 1.59 m, 1 m from a counter 1.1 m tall; her legs are at 0.4 m.
    const set = buildSet(
      {
        ...room(),
        pieces: [
          piece({
            id: "bar",
            kind: "counter",
            at: { x: 5, y: 3 },
            w: 0.5,
            d: 5,
            h: 1.1,
          }),
        ],
      },
      staged({ tom: mark(1, 3), mara: mark(9, 3, 270) }),
    );
    const seen = look(set, "tom", "mara")!;
    expect(seen.clear).toBe("part");
    expect(seen.shows).toContain("head");
    expect(seen.shows).not.toContain("legs");
    expect(seen.stop?.id).toBe("bar");
  });

  test("a shut door hides the next room and an open one does not", () => {
    const plan = room();
    const inner = {
      ...plan.walls[1],
      id: "inner",
      a: { x: 5, y: 0 },
      b: { x: 5, y: 6 },
    };
    const door = newOpening("door", inner, 3, { id: "door", side: -1 });
    const both = { ...plan, walls: [...plan.walls, inner], openings: [door] };
    const marks = { tom: mark(2, 3), mara: mark(8, 3, 270) };
    expect(look(buildSet(both, staged(marks)), "tom", "mara")!.stop?.id).toBe(
      "door",
    );
    const open = buildSet(both, staged(marks, { leaves: { door: "open" } }));
    expect(look(open, "tom", "mara")!.clear).toBe("all");
    const wall = buildSet(
      both,
      staged(
        { tom: mark(2, 1), mara: mark(8, 1, 270) },
        { leaves: { door: "open" } },
      ),
    );
    expect(look(wall, "tom", "mara")!.stop?.id).toBe("inner");
  });

  test("sides and turning round are read from where they face", () => {
    // Tom faces east. Mara is due south of him: on his right, 90 degrees.
    const set = buildSet(
      room(),
      staged({ tom: mark(5, 1, 90), mara: mark(5, 5, 0), ann: mark(1, 1, 90) }),
    );
    const right = look(set, "tom", "mara")!;
    expect(right.side).toBe("right");
    // The eyes are 8 cm in front of him, so a hair past the square: atan(0.08 / 4).
    expect(right.turn).toBeCloseTo(91.146, 2);
    expect(right.field).toBe("edge");
    const back = look(set, "tom", "ann")!;
    expect(back.side).toBe("behind");
    expect(back.field).toBe("behind");
    expect(back.clear).toBe("all");
  });

  test("somebody hidden can still be seen in a mirror", () => {
    // Tom at (1,5) and Mara at (9,5) with a wall between them that stops 2.5 m
    // short of the north wall, where a mirror hangs. Equal angles meet at x = 5.
    const plan = room();
    const inner = {
      ...plan.walls[1],
      id: "inner",
      a: { x: 5, y: 2.5 },
      b: { x: 5, y: 6 },
    };
    const glass = piece({
      id: "mirror",
      kind: "mirror",
      at: { x: 5, y: 0.1 },
      w: 1.2,
      d: 0.04,
      h: 1.9,
    });
    const both = { ...plan, walls: [...plan.walls, inner], pieces: [glass] };
    const marks = { tom: mark(1, 5, 45), mara: mark(9, 5, 315) };
    const seen = look(buildSet(both, staged(marks)), "tom", "mara")!;
    expect(seen.clear).toBe("none");
    expect(seen.mirror?.id).toBe("mirror");
    expect(seen.mirror!.at.x).toBeCloseTo(5, 0);
    // Facing 345°, he has her behind him on his right, but the mirror in front:
    // from (1,5) to (5,0.12) is atan(4 / 4.88), 39°, so he turns 54°.
    const turned = { ...marks, tom: mark(1, 5, 345) };
    const back = look(buildSet(both, staged(turned)), "tom", "mara")!;
    expect(back.turn).toBeGreaterThan(52);
    expect(back.turn).toBeLessThan(57);
    expect([back.field, back.side]).toEqual(["ahead", "right"]);
    const bare = buildSet({ ...both, pieces: [] }, staged(marks));
    expect(look(bare, "tom", "mara")!.mirror).toBeUndefined();
  });

  test("the hidden ground is where nobody standing would be seen", () => {
    const set = buildSet(
      { ...room(), pieces: [pillar] },
      staged({ tom: mark(1, 3) }),
    );
    const eyes = eyesOf(set, "tom")!;
    expect(hiddenAt(set, eyes, { x: 7, y: 3 })).toBe(true);
    expect(hiddenAt(set, eyes, { x: 7, y: 5 })).toBe(false);
  });
});

describe("walking", () => {
  test("across an empty room it is a straight line", () => {
    const set = buildSet(room());
    const way = route(set, { x: 1, y: 3 }, { x: 9, y: 3 })!;
    expect(way.metres).toBeCloseTo(8, 9);
    // 8 m at 1.35 m a second, and 0.731 m to a step for somebody 1.7 m tall.
    expect(walkSeconds(way)).toBeCloseTo(5.926, 3);
    expect(stepsIn(way.metres)).toBe(11);
  });

  test("round a table it goes by the corners", () => {
    // The table is 2 m across the way, 4 m deep, grown 0.2 m for a body:
    // corners at x 3.8 and 6.2, y 0.8 and 5.2. From (1,3) round either end.
    const plan = {
      ...emptyPlan(null),
      pieces: [piece({ id: "table", kind: "table", w: 2, d: 4, h: 0.75 })],
    };
    const way = route(buildSet(plan), { x: 1, y: 3 }, { x: 9, y: 3 })!;
    const expected = 2 * Math.hypot(2.8, 2.2) + 2.4;
    expect(way.metres).toBeGreaterThan(expected);
    expect(way.metres).toBeLessThan(expected + 0.08);
    expect(way.points).toHaveLength(4);
  });

  test("a shut door is on the way and takes a moment; no door is no way", () => {
    const plan = room();
    const inner = {
      ...plan.walls[1],
      id: "inner",
      a: { x: 5, y: 0 },
      b: { x: 5, y: 6 },
    };
    const both = { ...plan, walls: [...plan.walls, inner] };
    expect(route(buildSet(both), { x: 2, y: 3 }, { x: 8, y: 3 })).toBeNull();
    const door = newOpening("door", inner, 3, { id: "door" });
    const way = route(
      buildSet({ ...both, openings: [door] }),
      { x: 2, y: 3 },
      { x: 8, y: 3 },
    )!;
    expect(way.doors).toEqual(["door"]);
    expect(walkSeconds(way)).toBeCloseTo(6 / 1.35 + 1.5, 6);
    const open = buildSet(
      { ...both, openings: [door] },
      staged({}, { leaves: { door: "open" } }),
    );
    expect(route(open, { x: 2, y: 3 }, { x: 8, y: 3 })!.doors).toEqual([]);
  });

  test("to a thing means to its edge, and to somebody means within reach", () => {
    const set = buildSet(
      {
        ...room(),
        pieces: [
          piece({
            id: "desk",
            kind: "desk",
            at: { x: 8, y: 3 },
            w: 1,
            d: 2,
            h: 0.75,
          }),
        ],
      },
      staged({ mara: mark(5, 5) }),
    );
    // The desk's near side is at x = 7.5; a body stops 0.23 m short of it.
    expect(routeTo(set, { x: 1, y: 3 }, "desk")!.metres).toBeCloseTo(6.27, 2);
    expect(routeTo(set, { x: 1, y: 5 }, "mara")!.metres).toBeCloseTo(3.4, 6);
  });
});

describe("hearing", () => {
  const marks = [
    { x: 1, y: 3 },
    { x: 9, y: 3 },
  ] as const;

  test("a voice loses six decibels each time the distance doubles", () => {
    const set = buildSet(room());
    const at = (metres: number) =>
      hears(set, { x: 1, y: 3 }, { x: 1 + metres, y: 3 }, "talk", "still")
        .level;
    expect(at(1)).toBe(60);
    expect(at(2)).toBeCloseTo(54, 1);
    expect(at(4)).toBeCloseTo(48, 1);
  });

  test("a whisper carries one table, not one room", () => {
    const set = buildSet(room());
    // 34 dB at 1 m: 34 at 1 m, 15.9 at 8 m, against 34 dB of room.
    expect(
      hears(set, marks[0], { x: 1.6, y: 3 }, "whisper", "room").heard,
    ).toBe("words");
    expect(hears(set, marks[0], marks[1], "whisper", "room").heard).toBe(
      "nothing",
    );
    expect(hears(set, marks[0], marks[1], "talk", "room").heard).toBe("words");
  });

  test("a wall, a shut door, an ajar door and an open one", () => {
    const plan = room();
    const inner = {
      ...plan.walls[1],
      id: "inner",
      a: { x: 5, y: 0 },
      b: { x: 5, y: 6 },
    };
    const walls = [...plan.walls, inner];
    const door = newOpening("door", inner, 3, { id: "door" });
    const solid = hears(buildSet({ ...plan, walls }), ...marks, "talk", "room");
    // 60 − 18.1 for 8 m − 42 for the wall.
    expect(solid.level).toBeCloseTo(-0.1, 1);
    expect(solid.heard).toBe("nothing");
    const with_ = (leaf: "shut" | "ajar" | "open") =>
      hears(
        buildSet(
          { ...plan, walls, openings: [door] },
          staged({}, { leaves: { door: leaf } }),
        ),
        ...marks,
        "talk",
        "room",
      );
    expect(with_("shut").level).toBeCloseTo(19.9, 1);
    expect(with_("shut").through).toEqual(["door"]);
    expect(with_("ajar").level).toBeCloseTo(33.9, 1);
    expect(with_("open").level).toBeCloseTo(41.9, 1);
  });

  test("sound comes round by an open door", () => {
    // Both a metre from the dividing wall and 4 m along it from the door.
    const plan = room();
    const inner = {
      ...plan.walls[1],
      id: "inner",
      a: { x: 5, y: 0 },
      b: { x: 5, y: 6 },
    };
    const door = newOpening("door", inner, 5, { id: "door", leaf: "open" });
    const set = buildSet({
      ...plan,
      walls: [...plan.walls, inner],
      openings: [door],
    });
    const heard = hears(set, { x: 4, y: 1 }, { x: 6, y: 1 }, "talk", "room");
    expect(heard.by).toEqual(["door"]);
    // Twice the root of 17 is 8.25 m, and one corner.
    expect(heard.level).toBeCloseTo(
      60 - 20 * Math.log10(2 * Math.sqrt(17)) - 5,
      1,
    );
  });
});

describe("the sun", () => {
  const solar = (latitude: number) => ({ latitude });
  const equinox = { month: 3, day: 20, year: 2025 };
  const midsummer = { month: 6, day: 21, year: 2025 };

  test("at an equinox noon it stands as high as the latitude leaves", () => {
    // 90 − latitude, and due south in the north.
    const sun = sunAt(solar(50), equinox, 720);
    expect(sun.altitude).toBeCloseTo(40, 0);
    expect(sun.azimuth).toBeCloseTo(180, 5);
    expect(sunAt(solar(-34), equinox, 720).azimuth % 360).toBeCloseTo(0, 5);
  });

  test("at midsummer noon it is 23.44 degrees higher", () => {
    expect(sunAt(solar(51.5), midsummer, 720).altitude).toBeCloseTo(
      90 - 51.5 + 23.44,
      1,
    );
    expect(
      sunAt(solar(51.5), { month: 12, day: 21, year: 2025 }, 720).altitude,
    ).toBeCloseTo(90 - 51.5 - 23.44, 1);
  });

  test("on the equator at an equinox it is overhead at noon and due west at six", () => {
    expect(sunAt(solar(0), equinox, 720).altitude).toBeGreaterThan(89.5);
    const evening = sunAt(solar(0), equinox, 1080);
    expect(evening.altitude).toBeCloseTo(0, 0);
    expect(evening.azimuth).toBeCloseTo(270, 0);
  });

  test("clocks: summer time in London, and Marseille in autumn", () => {
    expect(zoneOffset("Europe/London", Date.UTC(2025, 5, 21, 12))).toBe(60);
    expect(zoneOffset("Europe/London", Date.UTC(2025, 11, 21, 12))).toBe(0);
    // Published: London sunset on 21 June 2025 is 21:21, sunrise 04:43.
    const london = {
      latitude: 51.5074,
      longitude: -0.1278,
      zone: "Europe/London",
    };
    const day = daylight(london, midsummer);
    expect(Math.abs(day.set! - (21 * 60 + 21))).toBeLessThanOrEqual(2);
    expect(Math.abs(day.rise! - (4 * 60 + 43))).toBeLessThanOrEqual(2);
    // Solar noon there is 13:02 by the clock.
    expect(Math.abs(day.noon - 782)).toBeLessThanOrEqual(10);
  });

  test("in Tromsø it does not set in June and does not rise in December", () => {
    const tromso = { latitude: 69.65, longitude: 18.96, zone: "Europe/Oslo" };
    expect(daylight(tromso, midsummer).set).toBeNull();
    const winter = daylight(tromso, { month: 12, day: 21, year: 2025 });
    expect(winter.rise).toBeNull();
    expect(winter.highest).toBeLessThan(0);
  });

  test("the compass", () => {
    expect(compass(0)).toBe("north");
    expect(compass(247)).toBe("west-south-west");
    expect(compass(355)).toBe("north");
  });
});

describe("sunlight in the room", () => {
  // A window in the west wall, 1 m wide, from 1 to 2 m up, its middle at y = 3.
  const plan = room();
  const west = plan.walls[3];
  const window_ = newOpening("window", west, 3, {
    id: "window",
    width: 1,
    sill: 1,
    head: 2,
  });
  const lit = { ...plan, openings: [window_] };

  test("a low sun in the west lies on the floor where the angle puts it", () => {
    // At 45 degrees the light falls as far as it is high: from the outer face
    // 1 to 2 m in, less the wall's thickness for the sill.
    const set = buildSet(lit);
    const floor = (x: number, y = 3) => sunlit(set, 270, 45, { x, y, z: 0 });
    expect(floor(1.5)).toBe(true);
    expect(floor(0.8)).toBe(false);
    expect(floor(2.3)).toBe(false);
    expect(floor(1.5, 4)).toBe(false);
    expect(sunlit(set, 90, 45, { x: 1.5, y: 3, z: 0 })).toBe(false);
  });

  test("it is in the eyes of whoever faces the window and at the back of whoever does not", () => {
    // At 10 degrees the light has risen 0.35 m by the glass 2 m off: eyes at
    // 1.59 m look out at 1.94, just under the window's head.
    const set = buildSet(
      lit,
      staged({ mara: mark(2, 3, 270), ann: mark(2, 5, 270) }),
    );
    expect(sunOn(set, "mara", 270, 10)).toBe("in their eyes");
    expect(sunOn(set, "ann", 270, 10)).toBeNull();
    const alone = buildSet(lit, staged({ tom: mark(1.8, 3, 90) }));
    expect(sunOn(alone, "tom", 270, 10)).toBe("behind them");
  });

  test("standing before the window she is a shape, not a face", () => {
    const set = buildSet(
      lit,
      staged({ tom: mark(6, 3, 270), mara: mark(1, 3, 90) }),
    );
    expect(
      againstLight(set, "tom", "mara", 0, { altitude: 40, azimuth: 180 }),
    ).toBe("window");
    expect(
      againstLight(set, "mara", "tom", 0, { altitude: 40, azimuth: 180 }),
    ).toBeNull();
    expect(
      againstLight(set, "tom", "mara", 0, { altitude: -20, azimuth: 0 }),
    ).toBeNull();
  });

  test("with no roof the sun comes over the wall", () => {
    // The wall is 2.7 m; at 60 degrees its shadow is 2.7 / tan 60 = 1.56 m.
    const open = buildSet({ ...lit, roof: null, openings: [] });
    expect(sunlit(open, 270, 60, { x: 1.2, y: 3, z: 0 })).toBe(false);
    expect(sunlit(open, 270, 60, { x: 2, y: 3, z: 0 })).toBe(true);
  });
});
