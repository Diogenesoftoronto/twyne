import { describe, expect, test } from "bun:test";
import type { StoryName } from "../story/names";
import { SetDesk } from "./desk";
import { manuscript } from "./fixture";
import {
  emptyPlan,
  newPlace,
  newRoom,
  type SetMark,
  type SetPlace,
  type SetScene,
} from "./model";
import { readFrom } from "./read";
import { setMark } from "./staging";
import { loadState, type SetStorage } from "./store";

function memory(start: Record<string, unknown> = {}) {
  const kept = new Map<string, unknown>(Object.entries(start));
  let broken = false;
  const storage: SetStorage = {
    load: async <T>(key: string) =>
      (structuredClone(kept.get(key)) as T) ?? null,
    update: async (key, change) => {
      if (broken) throw new Error("QuotaExceededError");
      const next = change((structuredClone(kept.get(key)) as never) ?? null);
      if (next === null) kept.delete(key);
      else kept.set(key, structuredClone(next));
    },
    list: async <T>(prefix: string) =>
      [...kept]
        .filter(([key]) => key.startsWith(prefix))
        .map(([key, value]) => ({ key, value: value as T })),
  };
  return { storage, kept, breakIt: (now: boolean) => (broken = now) };
}

const mark = (x: number, y: number, facing = 90): SetMark => ({
  at: { x, y },
  facing,
  pose: "standing",
});
const office = (over: Partial<SetPlace> = {}): SetPlace => ({
  ...newPlace("Ferry office", 1),
  id: "office",
  base: { ...emptyPlan(), walls: newRoom({ x: 0, y: 0 }, { x: 8, y: 5 }) },
  ...over,
});
const doc = manuscript(
  "# One",
  "It was half past four. Tom waited. Mara crossed the room.",
  "***",
  "In the ferry office the lamp was out.",
);

describe("the desk", () => {
  test("a scene reads its hour from the page, and its place when it is named", async () => {
    const { storage } = memory();
    const desk = new SetDesk("f", storage);
    await desk.open();
    desk.read(doc);
    expect(desk.scene(0)).toMatchObject({ clock: 16 * 60 + 30, placeId: null });
    desk.commit("Drew the ferry office", { places: [office()] });
    expect(desk.scene(1)?.placeId).toBe("office");
    expect(desk.scene(0)?.placeId).toBeNull();
    // Looking at a scene keeps nothing: only staging it does.
    await desk.save();
    expect((await loadState("folio:f", "f", storage)).scenes).toEqual([]);
  });

  test("what is staged is there after closing, and one step back undoes it", async () => {
    const { storage } = memory();
    const desk = new SetDesk("f", storage);
    await desk.open();
    desk.read(doc);
    const scene = { ...desk.scene(0)!, placeId: "office" };
    desk.commit("Drew the ferry office", {
      places: [office()],
      scenes: [scene],
    });
    desk.commit("Moved Tom", {
      scenes: [setMark(scene, desk.pages[0].lines, 1, "tom", mark(2, 2))],
    });
    await desk.save();
    const again = new SetDesk("f", storage);
    await again.open();
    again.read(doc);
    expect(again.stage(0)?.at(2).staging.marks.tom).toEqual(mark(2, 2));
    expect(desk.canUndo).toBe("Moved Tom");
    desk.undo();
    await desk.save();
    expect(
      (await loadState("folio:f", "f", storage)).scenes[0].moments,
    ).toEqual([]);
    desk.redo();
    await desk.save();
    expect(
      (await loadState("folio:f", "f", storage)).scenes[0].moments,
    ).toHaveLength(1);
  });

  test("two desks do not wipe out each other's places", async () => {
    const { storage } = memory();
    const [one, two] = [new SetDesk("f", storage), new SetDesk("f", storage)];
    await Promise.all([one.open(), two.open()]);
    one.commit("Drew one", { places: [office({ id: "a" })] });
    await one.save();
    two.commit("Drew two", { places: [office({ id: "b" })] });
    await two.save();
    expect(
      (await loadState("folio:f", "f", storage)).places.map(
        (place) => place.id,
      ),
    ).toEqual(["a", "b"]);
  });

  test("a failed save says so, keeps the work, and is made good", async () => {
    const { storage, breakIt } = memory();
    const desk = new SetDesk("f", storage);
    await desk.open();
    breakIt(true);
    desk.commit("Drew the ferry office", { places: [office()] });
    await desk.save();
    expect(desk.trouble).toContain("could not be saved");
    expect(desk.state.places).toHaveLength(1);
    breakIt(false);
    await desk.save();
    expect(desk.trouble).toBeNull();
    expect((await loadState("folio:f", "f", storage)).places).toHaveLength(1);
  });

  test("a folio that joins a collection brings its places", async () => {
    const { storage } = memory({
      "set:v1:folio:f": {
        version: 1,
        places: [office({ id: "own" })],
        people: [],
        ways: [],
      },
      "set:v1:collection:c": {
        version: 1,
        places: [office({ id: "shared" })],
        people: [],
        ways: [],
      },
    });
    const state = await loadState("collection:c", "f", storage);
    expect(state.places.map((place) => place.id)).toEqual(["shared", "own"]);
  });

  test("broken records are passed over, not thrown at the writer", async () => {
    const { storage } = memory({
      "set:v1:folio:f": {
        places: [
          { id: "x", base: { walls: [{ id: "w", a: { x: 1 } }] } },
          7,
          null,
        ],
        people: "no",
      },
      "set-scenes:v1:f": {
        scenes: [
          { id: "s" },
          {
            id: "t",
            folioId: "f",
            opening: { folioId: "f", quote: "A" },
            clock: 9e9,
          },
        ],
      },
    });
    const state = await loadState("folio:f", "f", storage);
    expect(state.places[0]).toMatchObject({ id: "x", name: "Unnamed place" });
    expect(state.places[0].base.walls).toEqual([]);
    expect(state.scenes.map((scene) => [scene.id, scene.clock])).toEqual([
      ["t", 1440],
    ]);
  });

  test("ideas from the Scene bench are shown with their scene and can be let go", async () => {
    const { storage, kept } = memory({
      "scene-bench:ideas:f:12:abc": {
        passage: {
          id: "f",
          text: "In the ferry office the lamp was out.",
          sourceOffset: 12,
        },
        proposals: [
          {
            dimension: "sound",
            text: "A bell buoy, far off",
            origin: "writer",
          },
          { dimension: "taste", text: "Kelp", origin: "writer" },
        ],
      },
    });
    const desk = new SetDesk("f", storage);
    await desk.open();
    desk.read(doc);
    expect(desk.ideas(0)).toEqual([]);
    const [idea] = desk.ideas(1);
    expect(idea).toMatchObject({
      sense: "sound",
      text: "A bell buoy, far off",
    });
    desk.commit("Let an idea go", {
      scenes: [{ ...desk.scene(1)!, left: [`idea|${idea.id}`] }],
    });
    expect(desk.ideas(1)).toEqual([]);
    expect(kept.has("scene-bench:ideas:f:12:abc")).toBe(true);
  });
});

describe("what others can read", () => {
  const names: StoryName[] = [
    { id: "tom", kind: "person", name: "Tom", aliases: [], updatedAt: 0 },
    { id: "mara", kind: "person", name: "Mara", aliases: [], updatedAt: 0 },
    {
      id: "ferry",
      kind: "place",
      name: "Ferry office",
      aliases: [],
      updatedAt: 0,
    },
  ];

  test("who sees whom, who hears whom, and how long it takes to walk", async () => {
    const { storage } = memory();
    const desk = new SetDesk("f", storage);
    await desk.open();
    desk.read(doc);
    const lines = desk.pages[0].lines;
    let scene: SetScene = { ...desk.scene(0)!, placeId: "office" };
    scene = setMark(scene, lines, 0, "tom", mark(1, 2.5));
    scene = setMark(scene, lines, 0, "mara", mark(7, 2.5));
    const home = {
      ...office({ id: "home", nameId: undefined }),
      name: "Home",
      ground: { x: 0, y: 0 },
    };
    desk.commit("Staged", {
      places: [office({ nameId: "ferry", ground: { x: 648, y: 0 } }), home],
      scenes: [scene],
    });
    const read = readFrom("f", doc, desk.state, names);
    expect(read.places).toEqual([
      { id: "ferry", plan: "office", name: "Ferry office", states: [] },
      { id: "home", plan: "home", name: "Home", states: [] },
    ]);
    const at = read.sceneAt(lines[1].from)!;
    expect(at).toMatchObject({
      place: "ferry",
      here: ["tom", "mara"],
      clock: 990,
    });
    expect(at.seeing()).toMatchObject([
      {
        viewer: "tom",
        target: "mara",
        clear: "all",
        ahead: true,
        behind: null,
      },
      { viewer: "mara", target: "tom", clear: "all", ahead: false },
    ]);
    expect(at.hearing("whisper").map((entry) => entry.heard)).toEqual([
      "nothing",
      "nothing",
    ]);
    expect(at.reaching("tom", "mara")).toBeCloseTo(6 / 1.35, 5);
    // 648 m as the crow flies, a quarter more by the streets, at 1.35 m a second: 10 minutes.
    expect(read.between("ferry", "home")).toEqual({
      minutes: 10,
      metres: 810,
      from: "ground",
    });
    expect(read.between("ferry", "nowhere")).toBeNull();
    const told = readFrom(
      "f",
      doc,
      {
        ...desk.state,
        ways: [{ id: "w", from: "home", to: "office", minutes: 25, words: [] }],
      },
      names,
    );
    expect(told.between("ferry", "home")).toEqual({
      minutes: 25,
      metres: null,
      from: "way",
    });
  });
});
