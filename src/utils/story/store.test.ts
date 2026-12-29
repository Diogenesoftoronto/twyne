import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import {
  exportAs,
  exportHtml,
  exportMarkdown,
  exportTwyneBackup,
  importAs,
} from "../exchange";
import type { HouseState } from "../house-model";
import { lowCauseway } from "./fixtures/low-causeway";
import type { StoryName, StoryScope } from "./names";
import {
  forgetFolio,
  forgetName,
  mergeShelf,
  readBackup,
  restoreShelf,
  type StoryBackup,
} from "./shelf";
import {
  allStories,
  backupStory,
  changeStory,
  loadShelf,
  redoStory,
  releaseStory,
  removeFolioStory,
  restoreStory,
  settleStory,
  storyStorage,
  storySteps,
  undoStory,
} from "./store";
import { emptyStory, readStory, type StoryItem } from "./types";
import { applyWhatIf } from "./what-if";

const real = { ...storyStorage };
const disk = new Map<string, unknown>();
let full = false;
const wait = () => new Promise((done) => setTimeout(done, 1));
Object.assign(storyStorage, {
  read: async (key: string) => (
    await wait(),
    structuredClone(disk.get(key) ?? null)
  ),
  // As IndexedDB does it: one step, in which nothing else can be written.
  update: async (
    keys: string[],
    change: (before: unknown[]) => unknown[] | null,
  ) => {
    await wait();
    const after = change(
      keys.map((key) => structuredClone(disk.get(key) ?? null)),
    );
    if (full) throw new Error("The disk is full");
    keys.forEach((key, i) => {
      if (!after) return;
      if (after[i] === null) disk.delete(key);
      else disk.set(key, structuredClone(after[i]));
    });
  },
});
afterAll(() => Object.assign(storyStorage, real));
beforeEach(() => {
  disk.clear();
  full = false;
});

const house = (folioIds: string[] = []) =>
  ({
    collections: folioIds.length ? [{ id: "book", folioIds }] : [],
  }) as unknown as HouseState;
const clue = (id: string, label = id, folio = "one"): StoryItem => ({
  id,
  kind: "clue",
  label,
  tellings: [
    {
      id: `t-${id}`,
      how: "shows",
      anchor: { folio, quote: label, before: "", after: "", at: 0 },
    },
  ],
  createdAt: 1,
  updatedAt: 1,
});
const person = (
  id: string,
  name: string,
  aliases: string[] = [],
): StoryName => ({
  id,
  kind: "person",
  name,
  aliases,
  updatedAt: 1,
});
const file = (scope: StoryScope, item: StoryItem, more?: StoryName) =>
  changeStory(scope, `Filed ${item.label}`, (shelf) => ({
    file: { ...shelf.file, items: [...shelf.file.items, item] },
    ...(more ? { names: [...shelf.names, more] } : {}),
  }));
const kept = async (scope: StoryScope) =>
  (await loadShelf(scope)).file.items.map((item) => item.id);

describe("the store", () => {
  test("two things filed at once are both kept", async () => {
    await Promise.all([
      file("folio:one", clue("a")),
      file("folio:one", clue("b")),
    ]);
    expect(await kept("folio:one")).toEqual(["a", "b"]);
  });

  test("a change is undone and done again, with the name it brought", async () => {
    await file("folio:one", clue("a"), person("ruth", "Ruth"));
    await file("folio:one", clue("b"));
    expect(storySteps("folio:one")).toEqual({
      undo: "Filed b",
      redo: undefined,
    });
    expect(await undoStory("folio:one")).toBe("Filed b");
    expect(await undoStory("folio:one")).toBe("Filed a");
    expect(await loadShelf("folio:one")).toMatchObject({
      names: [],
      file: { items: [] },
    });
    expect(await undoStory("folio:one")).toBeNull();
    await redoStory("folio:one");
    await redoStory("folio:one");
    expect(await kept("folio:one")).toEqual(["a", "b"]);
    expect((await loadShelf("folio:one")).names[0].name).toBe("Ruth");
  });

  test("what was taken back is not brought back by a backup of it", async () => {
    const turn = (label: string, name: string) =>
      changeStory("folio:one", `Named ${label}`, (shelf) => ({
        file: { ...shelf.file, items: [clue("a", label)] },
        names: [person("ruth", name)],
      }));
    await turn("A button", "Ruth");
    await wait();
    const backup = await turn("A brass button", "Judith");
    await wait();
    await undoStory("folio:one");
    const undone = mergeShelf(await loadShelf("folio:one"), backup);
    expect(undone.file.items[0].label).toBe("A button");
    expect(undone.names[0].name).toBe("Ruth");
    // And one of the time it was undone does not undo it again.
    const early = await loadShelf("folio:one");
    await wait();
    await redoStory("folio:one");
    const redone = mergeShelf(early, await loadShelf("folio:one"));
    expect(redone.file.items[0].label).toBe("A brass button");
    expect(redone.names[0].name).toBe("Judith");
  });

  test("what is done again is later than a backup, on a wall dated ahead of the clock", async () => {
    const ahead = Date.now() + 9e7;
    disk.set("story-wall:v1:folio:one", { ...emptyStory(), updatedAt: ahead });
    await file("folio:one", clue("a", "A button"));
    await changeStory("folio:one", "Renamed", (shelf) => ({
      file: { ...shelf.file, items: [clue("a", "A brass button")] },
    }));
    const backup = await loadShelf("folio:one");
    await undoStory("folio:one");
    await undoStory("folio:one");
    await redoStory("folio:one");
    const again = await loadShelf("folio:one");
    expect(again.file.updatedAt).toBeGreaterThan(backup.file.updatedAt);
    expect(mergeShelf(again, backup).file.items[0].label).toBe("A button");
  });

  test("undo never takes back what another window wrote since", async () => {
    await file("folio:one", clue("a"));
    disk.set("story-wall:v1:folio:one", {
      ...emptyStory(),
      items: [clue("theirs")],
      updatedAt: 9,
    });
    expect(await undoStory("folio:one")).toBeNull();
    expect(await kept("folio:one")).toEqual(["theirs"]);
  });

  test("a loose chapter's wall joins the book's, once", async () => {
    await file("folio:one", clue("a"), person("r1", "Ruth"));
    await file(
      "collection:book",
      clue("b"),
      person("r2", "Ruth Thorne", ["Ruth"]),
    );
    await changeStory("folio:one", null, ({ file: f }) => ({
      file: { ...f, items: f.items.map((i) => ({ ...i, about: "r1" })) },
    }));
    expect(await settleStory(house(["one", "two"]), "two")).toBe(
      "collection:book",
    );
    const shelf = await loadShelf("collection:book");
    expect(shelf.names.map((n) => n.id)).toEqual(["r2"]);
    expect(shelf.file.items.map((i) => [i.id, i.about])).toEqual([
      ["b", undefined],
      ["a", "r2"],
    ]);
    expect(disk.has("story-wall:v1:folio:one")).toBe(false);
    expect(disk.has("story-names:v1:folio:one")).toBe(false);
    expect(await settleStory(house(), "one")).toBe("folio:one");
  });

  test("a deleted folio takes its wall, and its words off the book's", async () => {
    await file("folio:one", clue("a"), person("r1", "Ruth"));
    await removeFolioStory(house(), "one");
    expect(disk.size).toBe(0);

    await file("collection:book", clue("b", "a button", "one"));
    await file("collection:book", clue("c", "a page", "two"));
    await removeFolioStory(house(["one", "two"]), "one");
    const { file: wall } = await loadShelf("collection:book");
    expect(wall.items.map((i) => i.tellings.length)).toEqual([0, 1]);
    // And there is no undo that would bring its words back.
    expect(await undoStory("collection:book")).toBeNull();
  });

  test("a wall that cannot be written is not said to be, and loses nothing", async () => {
    await file("folio:one", clue("a"), person("r", "Ruth Thorne"));
    full = true;
    await expect(file("folio:one", clue("b"))).rejects.toThrow("full");
    await expect(settleStory(house(["one"]), "one")).rejects.toThrow("full");
    await expect(undoStory("folio:one")).rejects.toThrow("full");
    full = false;
    expect(await kept("folio:one")).toEqual(["a"]);
    // And the step is still there to be undone.
    expect(await undoStory("folio:one")).toBe("Filed a");
    expect(await kept("folio:one")).toEqual([]);
  });

  test("what is filed while a wall changes hands is not lost on the way", async () => {
    await file("folio:one", clue("a"));
    const book = house(["one"]);
    await Promise.all([settleStory(book, "one"), file("folio:one", clue("b"))]);
    await settleStory(book, "one");
    expect((await kept("collection:book")).sort()).toEqual(["a", "b"]);
    expect(await kept("folio:one")).toEqual([]);
  });

  test("a wall with nothing on it but its settings goes along too", async () => {
    await changeStory("folio:one", null, (shelf) => ({
      file: {
        ...shelf.file,
        day1: "1924-11-04",
        rubbed: ["name:Weather"],
        leftOut: ["notes"],
      },
    }));
    await settleStory(house(["one"]), "one");
    const { file: wall } = await loadShelf("collection:book");
    expect([wall.day1, wall.rubbed, wall.leftOut]).toEqual([
      "1924-11-04",
      ["name:Weather"],
      ["notes"],
    ]);
  });

  test("a dissolved collection hands its wall to its first chapter", async () => {
    await file("collection:book", clue("a"));
    await releaseStory({ id: "book", folioIds: ["one", "two"] });
    expect(await kept("folio:one")).toEqual(["a"]);
    expect(disk.has("story-wall:v1:collection:book")).toBe(false);
  });

  test("a backup comes back under a new folio, twice without doubling", async () => {
    await file("folio:one", clue("a"), person("ruth", "Ruth"));
    const backup = (await backupStory(house(), "one"))!;
    const copy = JSON.parse(JSON.stringify(backup));
    await restoreStory(house(), "nine", copy);
    await restoreStory(house(), "nine", copy);
    const shelf = await loadShelf("folio:nine");
    expect(shelf.file.items.map((i) => i.tellings[0].anchor.folio)).toEqual([
      "nine",
    ]);
    expect(shelf.names).toHaveLength(1);
    expect(await backupStory(house(), "empty")).toBeUndefined();
  });

  test("backups come back in any order, and the newest filing stands", async () => {
    const backups: StoryBackup[] = [];
    for (const [label, name] of [
      ["A button", "Ruth"],
      ["A brass button", "Judith"],
    ]) {
      await changeStory("folio:one", "Named", (shelf) => ({
        file: { ...shelf.file, items: [clue("a", label)] },
        names: [person("ruth", name)],
      }));
      backups.push((await backupStory(house(), "one"))!);
      await wait();
    }
    for (const [folio, order] of [
      ["two", backups],
      ["three", [...backups].reverse()],
    ] as const) {
      for (const backup of order) await restoreStory(house(), folio, backup);
      const shelf = await loadShelf(`folio:${folio}`);
      expect(shelf.file.items.map((i) => i.label)).toEqual(["A brass button"]);
      expect(shelf.names.map((n) => n.name)).toEqual(["Judith"]);
      expect(await undoStory(`folio:${folio}`)).toBeNull();
    }
  });

  test("a backup from a clock that runs ahead does not overrule what follows it", async () => {
    const label = async () =>
      (await loadShelf("folio:one")).file.items[0].label;
    const name = (to: string) =>
      changeStory("folio:one", "Named", (shelf) => ({
        file: { ...shelf.file, items: [clue("a", to)] },
      }));
    await name("A button");
    const backup = (await backupStory(house(), "one"))!;
    backup.wall.items[0] = {
      ...backup.wall.items[0],
      label: "Tomorrow's button",
      updatedAt: Date.now() + 9e7,
    };
    await restoreStory(house(), "one", backup);
    expect(await label()).toBe("Tomorrow's button");
    await name("A brass button");
    await restoreStory(house(), "one", backup);
    expect(await label()).toBe("A brass button");
  });

  test("a what-if that takes something away still does after a backup", async () => {
    await changeStory("folio:one", "Set aside", (shelf) => ({
      file: {
        ...shelf.file,
        items: [{ ...clue("a"), kind: "happening", where: "library" }],
        whatIfs: [
          {
            id: "w",
            name: "Nowhere",
            createdAt: 1,
            changes: [{ do: "change", item: "a", set: { where: undefined } }],
          },
        ],
      },
    }));
    const backup = JSON.parse(
      JSON.stringify(await backupStory(house(), "one")),
    );
    await restoreStory(house(), "nine", backup);
    const { file: back } = await loadShelf("folio:nine");
    expect(back.items[0].where).toBe("library");
    expect(
      applyWhatIf(back, back.whatIfs[0]).file.items[0].where,
    ).toBeUndefined();
  });
});

describe("a wall leaves and comes back in a file", () => {
  const { file: wall, names } = lowCauseway();
  const story = { version: 1 as const, folio: "low-causeway-1", names, wall };

  test("a Twyne backup carries it, and gives it back whole", async () => {
    const source = "= The Low Causeway";
    const text = exportTwyneBackup({
      title: "One",
      html: "",
      typstSource: source,
      story,
    });
    const back = await importAs(new File([text], "one.twyne.json"));
    expect(back.story).toEqual(JSON.parse(JSON.stringify(story)));
  });

  test("an older backup has none, and a damaged one brings only what is sound", async () => {
    const plain = exportTwyneBackup({
      title: "One",
      html: "",
      typstSource: "x",
    });
    expect(JSON.parse(plain)).not.toHaveProperty("story");
    expect(
      (await importAs(new File([plain], "one.twyne.json"))).story,
    ).toBeUndefined();
    expect(readBackup("nonsense")).toBeUndefined();
    expect(readBackup({ names, wall })).toBeUndefined();
    const hurt = readBackup({
      folio: "one",
      names: [
        null,
        { id: "x" },
        { ...names[0], aliases: [3, "R"], extra: "no" },
      ],
      wall: { items: [{ id: 4 }, null, wall.items[0]], questions: "?" },
    })!;
    expect(hurt.names).toEqual([
      expect.objectContaining({ id: names[0].id, aliases: ["R"] }),
    ]);
    expect(hurt.names[0]).not.toHaveProperty("extra");
    expect(hurt.wall.items.map((i) => i.id)).toEqual([wall.items[0].id]);
    expect(hurt.wall.questions).toEqual([]);
  });

  test("no other export says a word of it", () => {
    const payload = { title: "One", html: "<p>Twice a day.</p>", story };
    for (const format of ["markdown", "html", "txt"] as const)
      expect(JSON.stringify(exportAs(format, payload))).not.toContain(
        "Ines kills Edmund",
      );
    expect(exportHtml(payload)).not.toContain("Ines kills Edmund");
    expect(exportMarkdown(payload)).not.toContain("Ines kills Edmund");
  });

  test("a writer taking everything along takes every wall", async () => {
    await changeStory("folio:one", null, ({ file }) => ({
      file: { ...file, items: wall.items },
    }));
    const all = await allStories(house(), ["one", "two"]);
    expect(Object.keys(all)).toEqual(["folio:one"]);
    expect(all["folio:one"].file.items).toHaveLength(wall.items.length);
  });
});

describe("one wall over another", () => {
  const example = lowCauseway();
  const shelf = { file: example.file, names: example.names };

  test("the finished example survives storage and a merge with itself", () => {
    const stored = readStory(JSON.parse(JSON.stringify(example.file)));
    expect(stored).toEqual(example.file);
    expect(mergeShelf(shelf, shelf)).toEqual(shelf);
    expect(mergeShelf({ file: emptyStory(), names: [] }, shelf)).toEqual(shelf);
  });

  test("the later filing of the same thing stands", () => {
    const later = { ...clue("a", "A brass button"), updatedAt: 5 };
    const one = { file: { ...emptyStory(), items: [clue("a")] }, names: [] };
    const two = { file: { ...emptyStory(), items: [later] }, names: [] };
    expect(mergeShelf(one, two).file.items).toEqual([later]);
    expect(mergeShelf(two, one).file.items).toEqual([later]);
  });

  test("so does a later answer to a question, and a later name", async () => {
    const question = (text: string) => ({ id: "q", text, answers: [] });
    await changeStory("folio:one", "Asked", (shelf) => ({
      file: {
        ...shelf.file,
        questions: [question("Who did it?")],
        travel: [{ a: "house", b: "village", minutes: 40 }],
        profiles: [{ id: "r", wants: "To leave" }],
      },
      names: [person("r", "Ruth Thorne")],
    }));
    const early = await loadShelf("folio:one");
    await wait();
    const late = await changeStory("folio:one", "Changed", (shelf) => ({
      file: {
        ...shelf.file,
        questions: [question("Who killed Edmund?")],
        travel: [{ a: "house", b: "village", minutes: 25 }],
        profiles: [{ id: "r", wants: "To stay" }],
      },
      names: [{ ...person("r", "Ruth Marlow"), updatedAt: 2 }],
    }));
    for (const both of [mergeShelf(early, late), mergeShelf(late, early)]) {
      expect(both.file.questions.map((q) => q.text)).toEqual([
        "Who killed Edmund?",
      ]);
      expect(both.file.travel.map((t) => t.minutes)).toEqual([25]);
      expect(both.file.profiles.map((p) => p.wants)).toEqual(["To stay"]);
      expect(both.names.map((n) => [n.name, n.aliases])).toEqual([
        ["Ruth Marlow", ["Ruth Thorne"]],
      ]);
    }
  });

  test("only what was changed is dated", async () => {
    await file("folio:one", clue("a"));
    const { file: before } = await file("folio:one", clue("b"));
    await wait();
    const { file: after } = await changeStory(
      "folio:one",
      "Renamed",
      (shelf) => ({
        file: {
          ...shelf.file,
          items: shelf.file.items.map((i) => ({
            ...i,
            label: i.id === "b" ? "B" : i.label,
          })),
        },
      }),
    );
    expect(after.items[0]).toEqual(before.items[0]);
    expect(after.items[1].updatedAt).toBeGreaterThan(before.items[1].updatedAt);
  });

  test("two calendars meet on one day 1", () => {
    const wall = (day1: string, id: string) => ({
      names: [],
      file: {
        ...emptyStory(),
        day1,
        items: [{ ...clue(id), when: { from: 60, to: 60 } }],
      },
    });
    const both = mergeShelf(
      wall("1924-11-04", "a"),
      wall("1924-11-06", "b"),
    ).file;
    expect(both.items.map((i) => i.when?.from)).toEqual([60, 60 + 2 * 1440]);
  });

  test("a restored chapter keeps its passages under its new id", () => {
    const back = restoreShelf(
      { file: emptyStory(), names: [] },
      {
        version: 1,
        folio: "low-causeway-1",
        names: example.names,
        wall: example.file,
      },
      "new",
    ).file;
    const folios = new Set(
      back.items.flatMap((i) => i.tellings.map((t) => t.anchor.folio)),
    );
    expect(folios.has("new")).toBe(true);
    expect(folios.has("low-causeway-1")).toBe(false);
    expect(folios.has("low-causeway-2")).toBe(true);
  });

  test("forgetting a chapter or a name leaves nothing pointing at it", () => {
    const less = JSON.stringify(forgetFolio(example.file, "low-causeway-6"));
    expect(less).not.toContain("low-causeway-6");
    expect(less).toContain("The spare key");
    const { items, questions, profiles } = forgetName(example.file, "ines");
    expect(JSON.stringify([items, questions, profiles])).not.toContain(
      '"ines"',
    );
  });
});
