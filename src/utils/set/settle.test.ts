import { describe, expect, test } from "bun:test";
import { storyNamesKey, type StoryName } from "../story/names";
import { SetDesk } from "./desk";
import { manuscript } from "./fixture";
import {
  emptyPlan,
  newPlace,
  newRoom,
  readScene,
  type SetPlace,
  type SetScene,
} from "./model";
import { readSet } from "./read";
import { settleSets } from "./settle";
import {
  emptyState,
  fileKey,
  loadState,
  saveDifference,
  setKey,
  shelfKey,
  usedElsewhere,
  type SetState,
  type SetStorage,
} from "./store";

function memory() {
  const kept = new Map<string, unknown>();
  /** Which writes the disk has no room for. */
  let full: (key: string) => boolean = () => false;
  const storage: SetStorage = {
    load: async <T>(key: string) =>
      (structuredClone(kept.get(key)) as T) ?? null,
    update: async (key, change) => {
      if (full(key)) throw new Error("QuotaExceededError");
      const next = change((structuredClone(kept.get(key)) as never) ?? null);
      if (next === null) kept.delete(key);
      else kept.set(key, structuredClone(next));
    },
    list: async <T>(prefix: string) =>
      [...kept]
        .filter(([key]) => key.startsWith(prefix))
        .map(([key, value]) => ({ key, value: value as T })),
  };
  return {
    storage,
    kept,
    refuse: (when: (key: string) => boolean) => (full = when),
  };
}

const place = (id: string, updatedAt = 1, name = id): SetPlace => ({
  ...newPlace(name, updatedAt),
  id,
  base: { ...emptyPlan(), walls: newRoom({ x: 0, y: 0 }, { x: 8, y: 5 }) },
});
const scene = (folioId: string, placeId: string, who = "mara"): SetScene =>
  readScene({
    id: `${folioId} in ${placeId}`,
    folioId,
    placeId,
    opening: { folioId, quote: "It was ten past four" },
    moments: [
      {
        id: "m",
        words: { folioId, quote: "She stood" },
        marks: { [who]: { at: { x: 2, y: 2 }, facing: 90 } },
      },
    ],
    left: [`sees|${who}|clock|she saw the clock`],
  })!;
const person = (id: string, name: string, aliases: string[] = []) =>
  ({ id, kind: "person", name, aliases, updatedAt: 1 }) as StoryName;

const books = (all: Record<string, string[]>) =>
  ({
    collections: Object.entries(all).map(([id, folioIds]) => ({
      id,
      folioIds,
    })),
  }) as never;
const alone = books({});

const keep = (
  { storage }: ReturnType<typeof memory>,
  scope: Parameters<typeof saveDifference>[0],
  folioId: string,
  state: Partial<SetState>,
  names: StoryName[] = [],
) =>
  saveDifference(
    scope,
    folioId,
    emptyState(),
    { ...emptyState(), ...state },
    storage,
    names,
  );
const ids = (items: { id: string }[]) => items.map(({ id }) => id).sort();

describe("when a chapter joins a book", () => {
  test("what it drew is the book's, for the other chapters too, and is not joined twice", async () => {
    const disk = memory();
    await keep(disk, "folio:one", "one", {
      places: [place("quay")],
      scenes: [scene("one", "quay")],
    });
    await keep(disk, "collection:book", "two", { places: [place("office")] });
    const house = books({ book: ["one", "two"] });

    // The other chapter is the first to be opened.
    expect(await settleSets(house, "two", disk.storage)).toBe(
      "collection:book",
    );
    const two = await loadState("collection:book", "two", disk.storage);
    expect(ids(two.places)).toEqual(["office", "quay"]);
    expect(disk.kept.has(setKey("folio:one"))).toBe(false);

    // Thrown away in the book, it stays away.
    await saveDifference(
      "collection:book",
      "two",
      two,
      { ...two, places: two.places.filter(({ id }) => id !== "quay") },
      disk.storage,
    );
    await settleSets(house, "one", disk.storage);
    const one = await loadState("collection:book", "one", disk.storage);
    expect(ids(one.places)).toEqual(["office"]);
  });

  test("of a place both have, the later drawing stands", async () => {
    const disk = memory();
    await keep(disk, "folio:one", "one", { places: [place("quay", 5, "new")] });
    await keep(disk, "collection:book", "two", {
      places: [place("quay", 3, "old")],
    });
    await settleSets(books({ book: ["one", "two"] }), "one", disk.storage);
    const { places } = await loadState("collection:book", "one", disk.storage);
    expect(places.map(({ name }) => name)).toEqual(["new"]);
  });

  test("its Mara becomes the Mara the book already has", async () => {
    const disk = memory();
    await keep(
      disk,
      "folio:one",
      "one",
      {
        places: [{ ...place("quay"), nameId: "old-quay", name: "The Quay" }],
        people: [{ id: "mara-1", height: 1.6 }],
        scenes: [scene("one", "quay", "mara-1")],
      },
      [person("mara-1", "Mara")],
    );
    disk.kept.set(shelfKey("folio:one"), {
      prints: [{ id: "p", placeId: "quay", who: "mara-1", file: "f" }],
    });
    // The story has made one list of the two by now, and dropped her old id.
    disk.kept.set(storyNamesKey("collection:book"), {
      version: 1,
      names: [
        person("mara-2", "Mara Voss", ["Mara"]),
        { ...person("the-quay", "the quay"), kind: "place" },
      ],
    });
    await settleSets(books({ book: ["one"] }), "one", disk.storage);
    const state = await loadState("collection:book", "one", disk.storage);
    expect(Object.keys(state.scenes[0].moments[0].marks)).toEqual(["mara-2"]);
    expect(state.scenes[0].left).toEqual([
      "sees|mara-2|clock|she saw the clock",
    ]);
    expect(state.people).toMatchObject([{ id: "mara-2", height: 1.6 }]);
    expect(state.places[0].nameId).toBe("the-quay");
    expect(disk.kept.get(shelfKey("collection:book"))).toMatchObject({
      prints: [{ who: "mara-2" }],
    });
  });

  test("somebody the book has never heard of is put on its list", async () => {
    const disk = memory();
    const ruth = person("ruth", "Ruth");
    await keep(
      disk,
      "folio:one",
      "one",
      { places: [place("quay")], scenes: [scene("one", "quay", "ruth")] },
      [ruth, person("tom", "Tom")],
    );
    await settleSets(books({ book: ["one"] }), "one", disk.storage);
    expect(disk.kept.get(storyNamesKey("collection:book"))).toMatchObject({
      names: [ruth],
    });
    // Taken off the list by the writer afterwards, she stays off it.
    disk.kept.set(storyNamesKey("collection:book"), { version: 1, names: [] });
    await settleSets(books({ book: ["one"] }), "one", disk.storage);
    expect(disk.kept.get(storyNamesKey("collection:book"))).toMatchObject({
      names: [],
    });
  });
});

describe("when a chapter leaves a book", () => {
  const book = async () => {
    const disk = memory();
    await keep(
      disk,
      "collection:book",
      "one",
      {
        places: [place("office"), place("quay"), place("attic")],
        people: [
          { id: "mara", height: 1.62 },
          { id: "tom", height: 1.8 },
        ],
        ways: [
          { id: "w", from: "office", to: "quay", minutes: 4, words: [] },
          { id: "v", from: "office", to: "attic", minutes: 1, words: [] },
        ],
        scenes: [scene("one", "office"), scene("one", "quay")],
      },
      [person("mara", "Mara")],
    );
    await keep(disk, "collection:book", "two", {
      scenes: [scene("two", "attic")],
    });
    disk.kept.set(shelfKey("collection:book"), {
      prints: [
        { id: "p", placeId: "office", file: fileKey("collection:book", "p") },
        { id: "q", placeId: "attic", file: fileKey("collection:book", "q") },
      ],
      worlds: [],
      jobs: [{ id: "j", placeId: "office" }],
    });
    return disk;
  };

  test("the places of its scenes come along, and the book keeps its own", async () => {
    const disk = await book();
    await settleSets(books({ book: ["two"] }), "one", disk.storage);
    const one = await loadState("folio:one", "one", disk.storage);
    expect(ids(one.places)).toEqual(["office", "quay"]);
    expect(one.people).toMatchObject([{ id: "mara", height: 1.62 }]);
    expect(ids(one.ways)).toEqual(["w"]);
    expect(disk.kept.get(storyNamesKey("folio:one"))).toMatchObject({
      names: [{ id: "mara", name: "Mara" }],
    });
    // Its pictures too. The job stays: the book is still there to wait for it.
    expect(disk.kept.get(shelfKey("folio:one"))).toMatchObject({
      prints: [{ id: "p", file: "set-file:collection:book:p" }],
      jobs: [],
    });
    const two = await loadState("collection:book", "two", disk.storage);
    expect(ids(two.places)).toEqual(["attic", "office", "quay"]);
    expect(disk.kept.get(shelfKey("collection:book"))).toMatchObject({
      prints: [{ id: "p" }, { id: "q" }],
      jobs: [{ id: "j" }],
    });
  });

  test("and nothing comes back that is thrown away in the book later", async () => {
    const disk = await book();
    await settleSets(books({ book: ["two"] }), "one", disk.storage);
    const one = await loadState("folio:one", "one", disk.storage);
    await saveDifference(
      "folio:one",
      "one",
      one,
      { ...one, places: [] },
      disk.storage,
    );
    await settleSets(books({ book: ["two"] }), "one", disk.storage);
    const again = await loadState("folio:one", "one", disk.storage);
    expect(again.places).toEqual([]);
  });

  test("when the book is gone, each chapter has all of it, and one of them its jobs", async () => {
    const disk = await book();
    for (const id of ["one", "two"]) await settleSets(alone, id, disk.storage);
    for (const id of ["one", "two"] as const) {
      const { places } = await loadState(`folio:${id}`, id, disk.storage);
      expect(ids(places)).toEqual(["attic", "office", "quay"]);
      expect(disk.kept.get(shelfKey(`folio:${id}`))).toMatchObject({
        prints: [{ id: "p" }, { id: "q" }],
      });
    }
    expect(disk.kept.get(shelfKey("folio:one"))).toMatchObject({
      jobs: [{ id: "j" }],
    });
    expect(disk.kept.get(shelfKey("folio:two"))).toMatchObject({ jobs: [] });
  });

  test("a disk with no room leaves it all where it was, for the next time", async () => {
    const disk = await book();
    disk.refuse((key) => key.includes("folio:one"));
    expect(await settleSets(alone, "one", disk.storage)).toBe("folio:one");
    expect((await loadState("folio:one", "one", disk.storage)).places).toEqual(
      [],
    );
    disk.refuse(() => false);
    await settleSets(alone, "one", disk.storage);
    const { places } = await loadState("folio:one", "one", disk.storage);
    expect(places).toHaveLength(3);
  });

  test("who else would lose a place that is thrown away", async () => {
    const disk = await book();
    const used = (id: string) =>
      usedElsewhere("collection:book", "one", id, disk.storage);
    expect(await used("attic")).toBe(1);
    expect(await used("office")).toBe(0);
    // A chapter that has left has its own copy.
    await settleSets(books({ book: ["one"] }), "two", disk.storage);
    expect(await used("attic")).toBe(0);
  });
});

test("work that could not be written is not thrown away by reading again", async () => {
  const disk = memory();
  const desk = new SetDesk("f", disk.storage);
  await desk.open();
  disk.refuse(() => true);
  desk.commit("Drew the quay", { places: [place("quay")] });
  await desk.again();
  expect(ids(desk.state.places)).toEqual(["quay"]);
  expect(desk.trouble).not.toBeNull();
  disk.refuse(() => false);
  await desk.again();
  expect(desk.trouble).toBeNull();
  expect(ids(desk.state.places)).toEqual(["quay"]);
  expect(ids((await loadState("folio:f", "f", disk.storage)).places)).toEqual([
    "quay",
  ]);
});

test("whoever only reads the set is told what the desk kept", async () => {
  const disk = memory();
  await keep(disk, "folio:one", "one", {
    places: [place("quay")],
    scenes: [scene("one", "quay")],
  });
  const page = manuscript("It was ten past four.", "She stood at the rail.");
  const read = await readSet("one", page, disk.storage);
  expect(ids(read.places)).toEqual(["quay"]);
  const at = read.sceneAt(page.content.size - 4);
  expect([at?.place, at?.here]).toEqual(["quay", ["mara"]]);
});
