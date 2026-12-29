import { describe, expect, test } from "bun:test";
import { inflateSync } from "node:zlib";
import type { StoryName } from "../../story/names";
import { buildSet, emptyStaging } from "../build";
import { setMark } from "../staging";
import { manuscript } from "../fixture";
import {
  newOpening,
  newPlace,
  newRoom,
  type SetPiece,
  type SetPlace,
  type SetScene,
} from "../model";
import { findWords, pageScenes, wordsFor } from "../page";
import { openStage } from "../stage";
import { EYE_FOV, posed, unposed, type Camera } from "../view";
import { captionFor } from "./caption";
import {
  faultOf,
  FRAME,
  mostFollowing,
  readCamera,
  readOperation,
} from "./contract";
import { photographAt } from "./prints";
import { moved, shapeOf, shotOf } from "./shot";

const words =
  "It was four in the afternoon and the ferry office smelled of wet wool. Mara stood at the door. A stove ticked in the corner. “Shut the door,” he said. An iron pillar held up the ceiling, painted green to the height of a man. She watched the rain on the glass. The lamp went out.";
const { lines } = pageScenes(manuscript(words))[0];
const said = (quote: string) => {
  const found = findWords(lines, { folioId: "f", quote })!;
  return [wordsFor("f", lines[found.line], found.from, found.to)];
};
const piece = (over: Partial<SetPiece> & Pick<SetPiece, "id" | "name">) => ({
  kind: "thing" as const,
  at: { x: 0, y: 0 },
  turn: 0,
  w: 0.5,
  d: 0.5,
  h: 1,
  base: 0,
  words: [],
  ...over,
});

/** A room eight metres by five, with its door in the east wall. */
const walls = newRoom({ x: 0, y: 0 }, { x: 8, y: 5 });
const place: SetPlace = {
  ...newPlace("ferry office"),
  id: "office",
  states: [
    {
      id: "burnt",
      name: "after the fire",
      change: { gone: ["stove"], walls: [], openings: [], pieces: [] },
    },
  ],
  base: {
    walls,
    openings: [
      newOpening("window", walls[3], 2.5, { id: "glass", name: "window" }),
    ],
    pieces: [
      piece({
        id: "pillar",
        kind: "pillar",
        name: "iron pillar",
        at: { x: 4, y: 2.5 },
        w: 0.4,
        d: 0.4,
        h: 2.7,
        words: said("An iron pillar"),
      }),
      piece({
        id: "stove",
        kind: "hearth",
        name: "stove",
        at: { x: 1, y: 1 },
        w: 0.9,
        d: 0.9,
        lit: false,
        words: said("A stove"),
      }),
      piece({
        id: "desk",
        kind: "desk",
        name: "desk",
        at: { x: 2, y: 4 },
        w: 1.4,
        d: 0.7,
        h: 0.75,
      }),
      piece({
        id: "ledger",
        kind: "thing",
        name: "ledger",
        at: { x: 2, y: 4 },
        w: 0.4,
        d: 0.3,
        h: 0.12,
        base: 0.75,
      }),
      // Behind whoever stands at the door, so in none of the views from there.
      piece({
        id: "bucket",
        name: "bucket",
        at: { x: 7.8, y: 0.3 },
        w: 0.2,
        d: 0.2,
        h: 0.3,
      }),
    ],
    roof: 2.7,
  },
};
const names: StoryName[] = [
  { id: "mara", kind: "person", name: "Mara", aliases: [], updatedAt: 0 },
];
const stage = (over: Partial<SetScene> = {}) => {
  const scene: SetScene = {
    id: "s",
    folioId: "f",
    placeId: "office",
    stateId: null,
    opening: wordsFor("f", lines[0]),
    order: 0,
    day: { month: 6, day: 21 },
    clock: 16 * 60,
    noise: "room",
    moments: [],
    left: [],
    ideas: [],
    updatedAt: 0,
    ...over,
  };
  return openStage({
    scene: setMark(scene, lines, 0, "mara", {
      at: { x: 7.4, y: 2.5 },
      facing: 270,
      pose: "standing",
    }),
    place,
    lines,
    names,
    people: {},
  });
};
/** Mara's eyes: at the door, looking west down the room. */
const eyes: Camera = {
  at: { x: 7.4, y: 2.5, z: 1.6 },
  heading: 270,
  pitch: 0,
  fov: EYE_FOV,
  width: 640,
  height: 360,
};

describe("a view to be painted", () => {
  const here = stage();
  const set = here.at(1).set;
  const shot = shotOf(set, eyes)!;

  test("has the one size a painted frame can have", () => {
    expect(shot.camera).toEqual({ ...eyes, ...FRAME });
    expect(posed(shot.camera).intrinsics).toMatchObject({ cx: 640, cy: 360 });
  });

  test("measures the pillar and the far wall as the plan has them", () => {
    const { png, zMin, zMax } = shot.depth;
    // Signature, 1280 by 720, sixteen bits of grey.
    expect([...png.slice(0, 4)]).toEqual([137, 80, 78, 71]);
    const head = new DataView(png.buffer, png.byteOffset);
    expect([head.getUint32(16), head.getUint32(20)]).toEqual([1280, 720]);
    expect([png[24], png[25]]).toEqual([16, 0]);
    let at = 33;
    const size = head.getUint32(at);
    expect(new TextDecoder().decode(png.slice(at + 4, (at += 8)))).toBe("IDAT");
    const rows = inflateSync(png.slice(at, at + size));
    const grey = new Uint16Array(1280 * 720);
    for (let v = 0; v < 720; v++)
      for (let u = 0; u < 1280 * 2; u++) {
        const i = v * 2561 + 1 + u;
        rows[i] = (rows[i] + (v ? rows[i - 2561] : 0)) & 255;
        if (u % 2) grey[v * 1280 + (u >> 1)] = (rows[i - 1] << 8) | rows[i];
      }
    const metres = (u: number, v: number) =>
      zMin * (zMax / zMin) ** (1 - grey[v * 1280 + u] / 65535);
    // The pillar's near face is at 4.2, three metres twenty from her eyes.
    expect(metres(640, 360)).toBeCloseTo(3.2, 2);
    // Past it, the inside of the west wall: half its thickness in from x = 0.
    expect(metres(760, 360)).toBeCloseTo(7.4 - walls[3].thick / 2, 2);
  });

  test("leaves the people out of what is painted", () => {
    const crowd = buildSet(place.base, {
      ...emptyStaging(),
      marks: { tom: { at: { x: 5, y: 2.5 }, facing: 90, pose: "standing" } },
    });
    expect(shotOf(crowd, eyes)!.shape).toBe(shot.shape);
    expect(shotOf(crowd, eyes)!.seen).not.toContain("tom");
  });

  test("knows what is in it, and that the bucket is not", () => {
    expect(shot.seen).toEqual(
      expect.arrayContaining(["pillar", "stove", "desk"]),
    );
    expect(shot.seen).not.toContain("bucket");
  });

  test("tells a view that has changed from one that has not", () => {
    const change = (id: string, x: number) =>
      shapeOf(
        buildSet(
          {
            ...place.base,
            pieces: place.base.pieces.map((one) =>
              one.id === id ? { ...one, at: { ...one.at, x } } : one,
            ),
          },
          emptyStaging(),
        ),
        shot.camera,
      );
    expect(moved(shot.shape, shapeOf(set, shot.camera))).toBe(false);
    expect(moved(shot.shape, change("bucket", 7.6))).toBe(false);
    expect(moved(shot.shape, change("pillar", 4.8))).toBe(true);
  });

  test("is told in the scene's own sentences, without the people or the talk", () => {
    expect(captionFor(here, here.at(1), shot)).toBe(
      "The ferry office. It was four in the afternoon and the ferry office smelled of wet wool. A stove ticked in the corner. An iron pillar held up the ceiling, painted green to the height of a man. Also in view: the desk with the ledger. Daylight, the sun from straight ahead. Nobody is there.",
    );
  });

  test("names the window only from where the pillar does not hide it", () => {
    const aside = { ...eyes, at: { x: 7.4, y: 1.2, z: 1.6 } };
    expect(captionFor(here, here.at(1), shotOf(set, aside)!)).toContain(
      "Also in view: the desk with the ledger and the window.",
    );
  });

  test("says which state the place is in, and what of it is gone", () => {
    const burnt = stage({ stateId: "burnt" });
    const now = burnt.at(1);
    const said = captionFor(burnt, now, shotOf(now.set, eyes)!);
    expect(said).toStartWith("The ferry office, after the fire.");
    expect(said).not.toContain("the stove");
  });

  test("lists everything when the whole room is meant", () => {
    const said = captionFor(here, here.at(1), null);
    expect(said).toContain("the bucket");
    expect(said).toContain("Daylight. Nobody is there.");
  });
});

describe("a photograph of a real place", () => {
  const at = {
    scope: "folio:f",
    placeId: "office",
    stateId: null,
    who: "mara",
    clock: 970,
    day: { month: 10, day: 25 },
  } as const;
  const from: Camera = {
    at: { x: 2, y: 3, z: 1.6 },
    heading: 40,
    pitch: -12,
    fov: EYE_FOV,
    width: 16,
    height: 9,
  };
  test("is held level where the writer stands, with a lens like a phone's", () => {
    const wide = photographAt(at, from, { width: 1920, height: 1080 });
    expect(wide.camera).toEqual({
      at: from.at,
      heading: 40,
      pitch: 0,
      fov: 53,
      width: 1920,
      height: 1080,
    });
    // It is of a real place, and so through nobody's eyes.
    expect(wide).toMatchObject({ from: "photograph", who: null, shape: null });
    expect(wide.file).toContain(wide.id);
    expect(
      photographAt(at, from, { width: 1080, height: 1920 }).camera.fov,
    ).toBe(67);
  });
});

describe("what World Labs answers", () => {
  const camera = posed({ ...eyes, ...FRAME });
  const frame = {
    imageAsset: { assetId: "asset_1", url: "https://example.com/1.png" },
    camera,
  };
  const operation = { id: "op_1", done: true, error: null };

  test("a painted frame comes back with the camera it was asked for", () => {
    const read = readOperation({
      ...operation,
      response: { frames: [frame], promptUsed: "A room." },
    })!;
    expect(read).toMatchObject({ done: true, fault: null });
    expect(read.result!.words).toBe("A room.");
    const back = unposed(read.result!.frames[0].camera);
    expect(back.at.x).toBeCloseTo(7.4, 5);
    expect(back.heading).toBeCloseTo(270, 3);
    expect(back.fov).toBeCloseTo(EYE_FOV, 3);
  });

  test("a camera that looks along plus Z is turned to look the same way", () => {
    const [x, y, z, w] = camera.extrinsics.quaternion;
    // Turned over about its own X once, the reading has to undo it.
    const other = {
      ...camera,
      extrinsics: {
        ...camera.extrinsics,
        quaternion: [-w, -z, y, x],
        coordinateSystem: "rdf",
      },
    };
    const back = unposed(readCamera(other)!);
    expect(back.heading).toBeCloseTo(270, 3);
    expect(back.pitch).toBeCloseTo(0, 3);
  });

  test("still going, failed, and nothing at all are told apart", () => {
    expect(readOperation({ id: "op_1", done: false })).toEqual({
      id: "op_1",
      done: false,
      fault: null,
      result: null,
    });
    const ended = (error: unknown) =>
      readOperation({ ...operation, error, response: null })?.fault;
    expect(
      ended({
        code: 3,
        message: "sk-secret prose",
        details: [{ reason: "CONTENT_POLICY" }],
      }),
    ).toBe("content");
    expect(ended({ code: 3, details: [{ reason: "INVALID_INPUT" }] })).toBe(
      "refused",
    );
    expect(ended({ code: 8 })).toBe("throttled");
    expect(ended({ code: 4 })).toBe("slow");
    expect(ended({ code: 13 })).toBe("failed");
    expect(readOperation({ ...operation, response: {} })?.fault).toBe("empty");
    expect(readOperation({ detail: "not an operation" })).toBeNull();
    expect(readOperation("<html>")).toBeNull();
  });

  test("the largest set of splats a browser can carry is taken", () => {
    const file = (id: string) => ({ assetId: id, url: `https://e.com/${id}` });
    const splats = (response: unknown) =>
      readOperation({ ...operation, response })!.result!.splats!.assetId;
    expect(
      splats({
        refinedSplats: {
          "500000": file("a"),
          "2000000": file("b"),
          "8000000": file("c"),
        },
      }),
    ).toBe("b");
    expect(splats({ refinedSplats: { "8000000": file("c") } })).toBe("c");
    expect(splats({ refinedSplats: {}, draftSplat: file("d") })).toBe("d");
  });

  test("refusals are sorted by what can be done about them", () => {
    expect(faultOf(401)).toBe("key");
    expect(faultOf(402, "CREDITS_UNAVAILABLE")).toBe("credit");
    expect(faultOf(402, "SPEND_LIMIT_EXCEEDED")).toBe("limit");
    expect(faultOf(403, "REGION_NOT_DECLARED")).toBe("region");
    expect(faultOf(403)).toBe("scope");
    expect(faultOf(409)).toBe("conflict");
    expect(faultOf(422)).toBe("refused");
    expect(faultOf(429, "RATE_LIMIT_EXCEEDED")).toBe("busy");
    expect(faultOf(451)).toBe("not-offered");
    expect(faultOf(503)).toBe("down");
  });

  test("thirty-two views follow a plan at once, thirty with eight pictures", () => {
    expect(mostFollowing(0)).toBe(32);
    expect(mostFollowing(8)).toBe(30);
  });
});
