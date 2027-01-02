import { describe, expect, test } from "bun:test";
import {
  askAbout,
  bearsOn,
  cutItem,
  dropQuestion,
  fileLine,
  inkBreak,
  inkClaim,
  inkName,
  nameFirstDay,
  noteScene,
  pairClue,
  readSceneWhen,
  rubOut,
  setItem,
  turnBearing,
  untell,
} from "./filing";
import { makeAnchor } from "./anchors";
import { lowCauseway } from "./fixtures/low-causeway";
import { buildStory, toldIn } from "./model";
import { pencilBreaks, pencilClaims, pencilNames } from "./pencil";
import { queriesOf } from "./queries";
import { chapterFromHtml } from "./text";
import { sayDay } from "./time";
import { emptyStory, type StoryFile, type StoryItem } from "./types";

const example = lowCauseway();
const chapters = example.chapters.map((c) =>
  chapterFromHtml(c.folio, c.title, c.html),
);
const lay = (file: StoryFile, names = example.names) =>
  buildStory({ file, names, chapters });
const story = lay(example.file);
const shelf = { file: example.file, names: example.names };

describe("one line typed on the wall", () => {
  const line = (
    words: string,
    kind: "happening" | "claim" | "clue" | "fact" = "happening",
  ) => fileLine(shelf, words, kind).item;

  test("who, where and when are read out of it", () => {
    expect(
      line("Tom burns the letter in the kitchen, Tuesday at nine"),
    ).toMatchObject({
      label: "Tom burns the letter",
      who: ["tom"],
      where: "kitchen",
      when: { text: "Tuesday at nine", from: 1260, to: 1260 },
    });
    expect(line("Ruth and Julian quarrel before supper")).toMatchObject({
      label: "Ruth and Julian quarrel",
      who: ["ruth", "julian"],
      when: { text: "before supper", to: 1080 },
    });
    expect(line("Edmund’s brother dies ten years ago").when?.text).toBe(
      "ten years ago",
    );
  });

  test("what cannot be read is left in the name", () => {
    expect(line("Somebody moves the skiff")).toMatchObject({
      label: "Somebody moves the skiff",
    });
    expect(line("Somebody moves the skiff").who).toBeUndefined();
    expect(line("a brass button, very old", "clue")).toMatchObject({
      kind: "clue",
      label: "A brass button, very old",
    });
  });

  test("a place nobody has named yet is not read as part of the time", () => {
    const found = fileLine(
      { file: emptyStory(), names: [] },
      "Ruth finds the button, on the causeway, Monday at six",
      "happening",
    );
    expect(found.item).toMatchObject({
      label: "Ruth finds the button, on the causeway",
      when: { text: "Monday at six", from: 1080 },
    });
    expect(sayDay(1, found.day1)).toBe("Monday");
    const bare = (words: string) => {
      const { label, when, where } = fileLine(
        { file: emptyStory(), names: [] },
        words,
        "happening",
      ).item;
      return [label, when?.text, where];
    };
    expect(
      bare("Ruth finds the button, Monday at six, on the causeway"),
    ).toEqual([
      "Ruth finds the button, on the causeway",
      "Monday at six",
      undefined,
    ]);
    expect(bare("Ruth leaves in November, 1924")).toEqual([
      "Ruth leaves",
      "in November, 1924",
      undefined,
    ]);
    expect(
      bare("Tom burns the letter, Tuesday at nine, in the evening"),
    ).toEqual([
      "Tom burns the letter",
      "Tuesday at nine, in the evening",
      undefined,
    ]);
  });

  test("a time begins where it begins, with or without a comma", () => {
    const parts = (words: string) => {
      const { label, when } = fileLine(
        { file: emptyStory(), names: [] },
        words,
        "happening",
      ).item;
      return [label, when?.text ?? ""].join(" | ");
    };
    for (const said of [
      "Ruth leaves | Monday at six",
      "Ruth leaves | on Monday",
      "Ruth leaves | 4 November 1924",
      "Ruth leaves | on the 4th of November",
      "Ruth leaves | from Monday to Friday",
      "Ruth leaves | just before supper",
      "Ruth leaves | that night",
      "Ruth waits | from nine to eleven on Tuesday",
      "Ruth falls on the stairs | at ten",
      "Ruth may leave | at ten",
      "Ruth reads the letter from Tom | ten years ago",
      "Ruth goes to the shop | ",
    ])
      expect(parts(said.replace(" | ", " "))).toBe(said);
    expect(parts("Ruth works Monday at the shop")).toBe(
      "Ruth works at the shop | Monday",
    );
  });

  test("a place may stand before the time or after it", () => {
    for (const words of [
      "Tom burns the letter in the kitchen, Tuesday at nine",
      "Tom burns the letter, Tuesday at nine, in the kitchen",
      "Tom burns the letter Tuesday at nine in the kitchen",
    ])
      expect([words, line(words)]).toMatchObject([
        words,
        {
          label: "Tom burns the letter",
          where: "kitchen",
          when: { text: "Tuesday at nine", from: 1260 },
        },
      ]);
  });

  test("a claim has a speaker, and whom it places", () => {
    expect(
      line("Mrs Pell says Ruth was in the library, at ten at night", "claim"),
    ).toMatchObject({
      speaker: "pell",
      who: ["ruth"],
      where: "library",
      when: { from: 1320 },
    });
  });

  test("filed on an hour of the clock, it takes that hour", () => {
    const { item } = fileLine(shelf, "The dog barks", "happening", {
      minute: 1300,
      day: 1,
    });
    expect(item.when).toEqual({ from: 1300, to: 1300 });
  });
});

describe("what the first day is called", () => {
  test("a wrong first date is put right, and a time said by its date keeps to it", () => {
    const file: StoryFile = {
      ...emptyStory(),
      day1: "1924-11-03",
      items: [
        [
          "met",
          {
            text: "Monday 10 November at six",
            from: 7 * 1440 + 1080,
            to: 7 * 1440 + 1080,
          },
        ],
        ["that-night", { text: "ten at night", from: 1320, to: 1320 }],
        [
          "later",
          { text: "day 3, at noon", from: 2 * 1440 + 720, to: 2 * 1440 + 720 },
        ],
        ["undated", undefined],
      ].map(
        ([id, when]) =>
          ({
            id,
            kind: "happening",
            label: id,
            when,
            tellings: [],
            createdAt: 1,
            updatedAt: 1,
          }) as StoryItem,
      ),
    };
    const from = (f: StoryFile) => f.items.map((i) => i.when?.from);
    const put = nameFirstDay(file, "1924-11-10");
    expect(put.day1).toBe("1924-11-10");
    expect(from(put)).toEqual([1080, 1320, 2 * 1440 + 720, undefined]);
    expect(put.items[1]).toBe(file.items[1]);
    // Taken off, the days are only counted, and nothing moves.
    const plain = nameFirstDay(put, undefined);
    expect(plain.day1).toBeUndefined();
    expect(from(plain)).toEqual(from(put));
  });
});

describe("scenes and pencil", () => {
  test("a scene note is tied to its opening and changed in place", () => {
    const bare = lay({ ...emptyStory(), day1: "1924-11-04" });
    const { when, day1 } = readSceneWhen(bare, 2, "nine at night");
    const once = noteScene(
      bare.file,
      bare,
      2,
      { when, where: "library" },
      day1,
    );
    const after = lay(once);
    expect(after.scenes[2]).toMatchObject({
      place: "library",
      time: { lo: 1260, hi: 1260 },
    });
    const twice = noteScene(once, after, 2, { present: ["ruth"] });
    expect(twice.scenes).toHaveLength(1);
    expect(lay(twice).scenes[2]).toMatchObject({
      place: "library",
      present: ["ruth"],
    });
    // The next one leans on it for its day.
    expect(readSceneWhen(after, 3, "an hour later").when).toMatchObject({
      from: 1305,
      to: 1335,
    });
  });

  test("inked pencil is filed, rubbed pencil does not come back", () => {
    const [first] = pencilNames(chapters, []);
    const names = inkName([], first);
    expect(names[0]).toMatchObject({ name: "Ruth Thorne", aliases: ["Ruth"] });
    const bare = lay(emptyStory());
    const claim = pencilClaims(bare).find((c) => c.where === "kitchen")!;
    const file = inkClaim(emptyStory(), claim, "Mrs Pell: in the kitchen");
    expect(pencilClaims(lay(file)).some((c) => c.key === claim.key)).toBe(
      false,
    );
    const rubbed = rubOut(emptyStory(), claim.key);
    expect(
      pencilClaims(lay(rubbed), rubbed.rubbed).some((c) => c.key === claim.key),
    ).toBe(false);
  });

  test("an inked break cuts the scene there", () => {
    const text = chapterFromHtml(
      "x",
      "",
      "<p>They went to bed.</p><p>The next morning it rained.</p>",
    );
    const before = buildStory({
      file: emptyStory(),
      names: [],
      chapters: [text],
    });
    const [found] = pencilBreaks(before);
    const file = inkBreak(emptyStory(), found);
    const after = buildStory({ file, names: [], chapters: [text] });
    expect(after.scenes.map((s) => s.opening)).toEqual([
      "They went to bed.",
      "The next morning it rained.",
    ]);
    expect(pencilBreaks(after)).toEqual([]);
  });
});

describe("things and questions", () => {
  test("a thing cut from the wall leaves nothing resting on it", () => {
    const file = cutItem(example.file, "murder");
    const left = JSON.stringify([file.items, file.questions]);
    expect(left).not.toContain('"murder"');
    expect(file.items.find((i) => i.id === "key")!.from).toBeUndefined();
  });

  test("a bearing turns: points to, rules out, nothing", () => {
    let item = story.items.get("button")!;
    const ways = [0, 1, 2].map(() => {
      item = { ...item, ...turnBearing(item, "q-killer", "a-tom") };
      return bearsOn(item, "a-tom");
    });
    expect(ways).toEqual(["for", "against", undefined]);
    expect(item.bears).toBeUndefined();
  });

  test("an unsaid field is gone, not empty", () => {
    const file = setItem(example.file, "murder", { where: undefined });
    expect("where" in file.items.find((i) => i.id === "murder")!).toBe(false);
  });

  test("a passage let go, a question asked and dropped", () => {
    const reveal = example.file.questions[0].reveal!.id;
    expect(untell(example.file, reveal).questions[0].reveal).toBeUndefined();
    const asked = askAbout(story, "Who found him?", "finds");
    expect(asked).toMatchObject({
      about: "finds",
      answers: [{ text: "Tom Abel", who: "tom" }],
    });
    expect(asked.truth).toBe(asked.answers[0].id);
    const file = dropQuestion(example.file, "q-killer");
    expect(JSON.stringify(file)).not.toContain("q-killer");
  });
});

test("two passages that answer each other are one clue, planted and paid", () => {
  const text = "A brass button shone. Nobody spoke. The button was his.";
  const anchor = (words: string) =>
    makeAnchor(
      "one",
      text,
      text.indexOf(words),
      text.indexOf(words) + words.length,
    );
  const item = pairClue(
    "A brass button",
    anchor("A brass button shone."),
    anchor("The button was his."),
  );
  const story = buildStory({
    file: { ...emptyStory(), items: [item] },
    names: [],
    chapters: [chapterFromHtml("one", "One", `<p>${text}</p>`)],
  });
  expect(toldIn(story, item.id).map((t) => t.telling.how)).toEqual([
    "shows",
    "pays",
  ]);
  expect(queriesOf(story).map((q) => q.kind)).not.toContain("unpaid");
});
