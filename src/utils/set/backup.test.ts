import { describe, expect, test } from "bun:test";
import { allSets, backupSet, readSetBackup, restoreSet } from "./backup";
import {
  emptyPlan,
  newPlace,
  newRoom,
  readScene,
  type SetPlace,
  type SetScene,
} from "./model";
import {
  loadState,
  saveDifference,
  emptyState,
  type SetStorage,
} from "./store";

function memory() {
  const kept = new Map<string, unknown>();
  const storage: SetStorage = {
    load: async (key) => (structuredClone(kept.get(key)) ?? null) as never,
    update: async (key, change) => {
      const next = change((structuredClone(kept.get(key)) ?? null) as never);
      if (next === null) kept.delete(key);
      else kept.set(key, structuredClone(next));
    },
    list: async <T>(prefix: string) =>
      [...kept]
        .filter(([key]) => key.startsWith(prefix))
        .map(([key, value]) => ({ key, value: value as T })),
  };
  return storage;
}
const loose = { collections: [] };
const inBook = (...folioIds: string[]) =>
  ({ collections: [{ id: "c", folioIds }] }) as never;
const office = (updatedAt: number, name = "ferry office"): SetPlace => ({
  ...newPlace(name, updatedAt),
  id: "office",
  base: {
    ...emptyPlan(),
    walls: newRoom({ x: 0, y: 0 }, { x: 8, y: 5 }),
    pieces: [
      {
        id: "stove",
        kind: "hearth",
        name: "stove",
        at: { x: 1, y: 1 },
        turn: 0,
        w: 0.6,
        d: 0.6,
        h: 1,
        base: 0,
        words: [{ folioId: "old", quote: "The stove ticked" }],
      },
    ],
  },
});
const scene = (folioId: string): SetScene =>
  readScene({
    id: "s",
    folioId,
    placeId: "office",
    opening: { folioId, quote: "It was ten past four" },
    moments: [
      {
        id: "m",
        words: { folioId, quote: "Mara stood" },
        marks: { mara: { at: { x: 2, y: 2 }, facing: 90 } },
      },
    ],
    ideas: [{ id: "i", sense: "smell", text: "Kelp" }],
  })!;
async function saved() {
  const storage = memory();
  await saveDifference(
    "folio:old",
    "old",
    emptyState(),
    { ...emptyState(), places: [office(5)], scenes: [scene("old")] },
    storage,
  );
  return storage;
}

describe("the sets in a backup", () => {
  test("come back under another folio, every line of the page with them", async () => {
    // Through a file, as a backup goes.
    const file = JSON.parse(
      JSON.stringify(await backupSet(loose, "old", await saved())),
    );
    const there = memory();
    await restoreSet(loose, "new", readSetBackup(file)!, there);
    const back = await loadState("folio:new", "new", there);
    expect(back.scenes).toEqual([{ ...scene("new") }]);
    expect(back.scenes[0].ideas[0].text).toBe("Kelp");
    expect(back.places[0].base.pieces[0].words[0].folioId).toBe("new");
    expect(JSON.stringify(back)).not.toContain('"old"');
  });

  test("a place drawn on since stays as it is now", async () => {
    const backup = (await backupSet(loose, "old", await saved()))!;
    const here = memory();
    await saveDifference(
      "collection:c",
      "new",
      emptyState(),
      { ...emptyState(), places: [office(9, "after the fire")] },
      here,
    );
    await restoreSet(inBook("new"), "new", backup, here);
    const back = await loadState("collection:c", "new", here);
    expect(back.places.map(({ name }) => name)).toEqual(["after the fire"]);
    expect(back.scenes).toHaveLength(1);
  });

  test("a file from anywhere is taken only for what it is", () => {
    expect(readSetBackup(null)).toBeUndefined();
    expect(readSetBackup({ places: [] })).toBeUndefined();
    expect(
      readSetBackup({ folio: "f", places: [{ name: "no id" }, 7], scenes: {} }),
    ).toEqual({
      version: 1,
      folio: "f",
      places: [],
      people: [],
      ways: [],
      scenes: [],
      names: [],
    });
  });

  test("the people come back too, under the id they have here", async () => {
    const storage = await saved();
    const mara = {
      id: "mara",
      kind: "person" as const,
      name: "Mara",
      aliases: [],
      updatedAt: 1,
    };
    const state = await loadState("folio:old", "old", storage);
    await saveDifference(
      "folio:old",
      "old",
      state,
      { ...state, scenes: [{ ...scene("old"), updatedAt: 2 }] },
      storage,
      [mara],
    );
    const backup = (await backupSet(loose, "old", storage))!;
    expect(backup.names).toEqual([mara]);
    const marks = async (there: SetStorage) =>
      Object.keys(
        (await loadState("folio:new", "new", there)).scenes[0].moments[0].marks,
      );

    const bare = memory();
    await restoreSet(loose, "new", backup, bare);
    expect(await marks(bare)).toEqual(["mara"]);
    expect(await bare.load("story-names:v1:folio:new")).toEqual({
      version: 1,
      names: [mara],
    } as never);

    const there = memory();
    await there.update("story-names:v1:folio:new", () => ({
      version: 1,
      names: [{ ...mara, id: "ours", name: "Mara Voss", aliases: ["Mara"] }],
    }));
    await restoreSet(loose, "new", backup, there);
    expect(await marks(there)).toEqual(["ours"]);
  });

  test("two chapters that drew before they shared a book both keep theirs", async () => {
    const storage = memory();
    for (const id of ["one", "two"])
      await saveDifference(
        `folio:${id}`,
        id,
        emptyState(),
        { ...emptyState(), places: [{ ...office(5), id: `${id}'s` }] },
        storage,
      );
    const all = await allSets(inBook("one", "two"), ["one", "two"], storage);
    const places = Object.values(all).flatMap(({ places }) => places);
    expect(places.map(({ id }) => id)).toEqual(["one's", "two's"]);
  });

  test("all of them together, each place once for the chapters that share it", async () => {
    const storage = memory();
    for (const id of ["one", "two"])
      await saveDifference(
        "collection:c",
        id,
        emptyState(),
        { ...emptyState(), places: [office(5)], scenes: [scene(id)] },
        storage,
      );
    const house = inBook("one", "two");
    const all = await allSets(house, ["one", "two", "three"], storage);
    expect(Object.keys(all)).toEqual(["collection:c"]);
    expect(all["collection:c"].places).toHaveLength(1);
    expect(Object.keys(all["collection:c"].scenes)).toEqual(["one", "two"]);
  });

  test("a manuscript with no set adds nothing to its backup", async () => {
    expect(await backupSet(loose, "f", memory())).toBeUndefined();
  });
});
