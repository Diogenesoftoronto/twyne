import { describe, expect, test } from "bun:test";
import type { StoryName } from "../story/names";
import { manuscript } from "./fixture";
import {
  findWords,
  matchScenes,
  pageScenes,
  placeOnPage,
  sentencesIn,
  withoutSpeech,
  wordsFor,
} from "./page";
import {
  entersAt,
  forgetMark,
  placedMoments,
  setClock,
  setLeaf,
  setMark,
  stagingAt,
} from "./staging";
import { likelyPeople, meantBy, onPlan, phrasesIn, trayOf } from "./tray";
import {
  emptyPlan,
  newRoom,
  newOpening,
  type SetMark,
  type SetScene,
} from "./model";

const mark = (x: number, y: number): SetMark => ({
  at: { x, y },
  facing: 0,
  pose: "standing",
});

function staging(
  folioId: string,
  quote: string,
  over: Partial<SetScene> = {},
): SetScene {
  return {
    id: "scene",
    folioId,
    placeId: null,
    stateId: null,
    opening: { folioId, quote },
    order: 0,
    day: { month: 6, day: 21 },
    clock: 720,
    noise: "room",
    moments: [],
    left: [],
    ideas: [],
    updatedAt: 0,
    ...over,
  };
}

describe("reading the page", () => {
  test("headings, breaks and ornaments start a scene; empty ones are not scenes", () => {
    const doc = manuscript(
      "# One",
      "The ferry was late. Mara waited.",
      "***",
      "It was dark.",
      "",
      "* * *",
      "# Two",
      "Rain.",
    );
    const scenes = pageScenes(doc);
    expect(
      scenes.map((scene) => [
        scene.heading,
        scene.lines.map((line) => line.text),
      ]),
    ).toEqual([
      ["One", ["The ferry was late.", "Mara waited."]],
      ["One", ["It was dark."]],
      ["Two", ["Rain."]],
    ]);
    const line = scenes[0].lines[1];
    expect(doc.textBetween(line.from, line.to)).toBe("Mara waited.");
    expect(placeOnPage(scenes, line.from + 3)?.line.n).toBe(1);
    expect(placeOnPage(scenes, scenes[1].lines[0].to)?.scene.order).toBe(1);
  });

  test("a tag stays with its speech and a title is not a full stop", () => {
    const text = "“Where is it?” she asked. Mr. Vane said nothing. “Gone.”";
    expect(sentencesIn(text).map(([from, to]) => text.slice(from, to))).toEqual(
      ["“Where is it?” she asked.", "Mr. Vane said nothing.", "“Gone.”"],
    );
  });

  test("speech is blanked and keeps its length", () => {
    const text = "“I saw him,” Mara said. ‘Don’t,’ Tom said.";
    const quiet = withoutSpeech(text);
    expect(quiet).toHaveLength(text.length);
    expect(quiet.replace(/\s+/g, " ").trim()).toBe("Mara said. Tom said.");
  });

  test("words are found again where they stand, after an edit, and not when gone", () => {
    const before = pageScenes(
      manuscript(
        "She crossed to the window. The door shut.",
        "Later the door shut.",
      ),
    )[0].lines;
    const second = wordsFor("f", before[2], 6);
    expect(second.quote).toBe("the door shut.");
    const after = pageScenes(
      manuscript(
        "Rain.",
        "She crossed slowly to the window. The door shut.",
        "Later the door shut.",
      ),
    )[0].lines;
    expect(findWords(after, second)).toMatchObject({
      line: 3,
      from: 6,
      exact: true,
    });
    expect(findWords(after, wordsFor("f", before[0]))).toMatchObject({
      line: 1,
      exact: false,
    });
    expect(
      findWords(after, {
        folioId: "f",
        quote: "He burned the letters one by one.",
      }),
    ).toBeNull();
  });

  test("a scene keeps its staging when another is written before it", () => {
    const kept = [
      staging("f", "The ferry was late.", { id: "ferry", order: 0 }),
      staging("f", "It was dark.", { id: "dark", order: 1 }),
      staging("f", "Nobody came to the funeral.", { id: "cut", order: 2 }),
    ];
    const pages = pageScenes(
      manuscript(
        "A new beginning.",
        "***",
        "The ferry was late. Mara waited.",
        "***",
        "It was dark.",
      ),
    );
    const { byOrder, loose } = matchScenes(pages, kept);
    expect(
      [...byOrder].map(([order, scene]) => [order, scene.id]).sort(),
    ).toEqual([
      [1, "ferry"],
      [2, "dark"],
    ]);
    expect(loose.map((scene) => scene.id)).toEqual(["cut"]);
  });
});

describe("moments", () => {
  const { lines } = pageScenes(
    manuscript(
      "The room was cold. Tom sat. Mara came in. She crossed to the window. Tom left.",
    ),
  )[0];
  const opening = staging("f", lines[0].text);

  test("somebody put down is there from the first line; coming in is said", () => {
    let scene = setMark(opening, lines, 1, "tom", mark(1, 1));
    expect(stagingAt(scene, lines, 0).staging.marks.tom).toBeDefined();
    scene = setMark(scene, lines, 2, "mara", mark(4, 4));
    scene = entersAt(scene, lines, 2, "mara", mark(4, 4));
    expect(stagingAt(scene, lines, 1).staging.marks.mara).toBeUndefined();
    expect(stagingAt(scene, lines, 2).moves).toEqual([
      { id: "mara", from: null, to: mark(4, 4) },
    ]);
  });

  test("a mark holds until a later sentence moves it", () => {
    let scene = setMark(opening, lines, 0, "mara", mark(4, 4));
    scene = setMark(scene, lines, 3, "mara", mark(8, 1));
    scene = setMark(scene, lines, 4, "mara", null);
    const x = (line: number): number | undefined =>
      stagingAt(scene, lines, line).staging.marks.mara?.at.x;
    expect<(number | undefined)[]>([0, 1, 2, 3, 4].map(x)).toEqual([
      4,
      4,
      4,
      8,
      undefined,
    ]);
    expect(stagingAt(scene, lines, 3).moves[0]).toMatchObject({
      from: mark(4, 4),
      to: mark(8, 1),
    });
    scene = forgetMark(scene, "mara", scene.moments[1].id);
    expect<(number | undefined)[]>([3, 4].map(x)).toEqual([4, undefined]);
  });

  test("doors and the hour change at a sentence too", () => {
    let scene = setLeaf(opening, lines, 2, "door", "open");
    scene = setLeaf(scene, lines, 4, "door", "shut");
    expect<(string | undefined)[]>(
      [1, 2, 3, 4].map((n) => stagingAt(scene, lines, n).staging.leaves.door),
    ).toEqual([undefined, "open", "open", "shut"]);
  });

  test("the first hour that is set is the hour the scene opens at", () => {
    const hours = (scene: SetScene) =>
      [0, 1, 2, 3, 4].map((n) => stagingAt(scene, lines, n).staging.clock);
    let scene = setClock(opening, lines, 3, 600);
    expect(hours(scene)).toEqual([600, 600, 600, 600, 600]);
    // Set better, still at that sentence.
    scene = setClock(scene, lines, 3, 660);
    expect(hours(scene)).toEqual([660, 660, 660, 660, 660]);
    // From here on it is later than it was.
    scene = setClock(scene, lines, 4, 720);
    expect(hours(scene)).toEqual([660, 660, 660, 660, 720]);
    scene = setClock(scene, lines, 0, 500);
    expect(hours(scene)).toEqual([500, 500, 500, 660, 720]);
  });

  test("an hour the page gives later leaves the one it opened with", () => {
    const { lines } = pageScenes(
      manuscript("It was ten past four. Tom sat. By six Mara had gone."),
    )[0];
    const opens = { ...staging("f", lines[0].text), clock: 970 };
    const scene = setClock(opens, lines, 2, 1080);
    expect(
      [0, 1, 2].map((n) => stagingAt(scene, lines, n).staging.clock),
    ).toEqual([970, 970, 1080]);
  });

  test("a moment whose words are cut stays where it was, and says so", () => {
    let scene = setMark(opening, lines, 0, "mara", mark(4, 4));
    scene = setMark(scene, lines, 3, "mara", mark(8, 1));
    const cut = pageScenes(
      manuscript("The room was cold. Tom sat. Tom left."),
    )[0].lines;
    const placed = placedMoments(scene, cut);
    expect(placed.map((p) => [p.line, p.lost])).toEqual([
      [0, false],
      [0, true],
    ]);
  });
});

describe("the tray", () => {
  const names: StoryName[] = [
    { id: "tom", kind: "person", name: "Tom", aliases: [], updatedAt: 0 },
  ];

  test("noun phrases, their heads and their measures", () => {
    const text =
      "She set the lamp on the long, scarred table by the window seat, two chairs and Tom's desk.";
    expect(
      phrasesIn(text).map(({ name, head, count }) => [name, head, count]),
    ).toEqual([
      ["lamp", "lamp", 1],
      ["long, scarred table", "table", 1],
      ["window seat", "seat", 1],
      ["chairs", "chair", 2],
      ["desk", "desk", 1],
    ]);
    expect(
      phrasesIn("the table of contents, a chest of drawers").map((p) => p.head),
    ).toEqual(["chest"]);
    expect(phrasesIn("the man by the door").map((p) => p.name)).toEqual([
      "door",
    ]);
  });

  test("the same thing said twice is one thing, and two tables are two", () => {
    const { lines } = pageScenes(
      manuscript(
        "Tom put the ledger on the long table. The table shook. A small table stood by the doorway.",
        "He went to the door.",
      ),
    )[0];
    const tray = trayOf(lines, names);
    expect(
      tray.map((item) => [item.name, item.kind, item.mentions.length]),
    ).toEqual([
      ["Tom", "person", 1],
      ["ledger", "thing", 1],
      ["long table", "table", 2],
      ["small table", "table", 1],
      ["doorway", "door", 2],
    ]);
  });

  test("what is on the plan already is known by its noun and its adjectives", () => {
    const walls = newRoom({ x: 0, y: 0 }, { x: 5, y: 4 });
    const piece = {
      kind: "table" as const,
      at: { x: 1, y: 1 },
      turn: 0,
      w: 1,
      d: 1,
      h: 1,
      base: 0,
      words: [],
    };
    const plan = {
      ...emptyPlan(),
      walls,
      openings: [
        newOpening("door", walls[0], 2, { id: "front", name: "front door" }),
      ],
      pieces: [
        { ...piece, id: "long", name: "long table" },
        { ...piece, id: "small", name: "small table" },
      ],
    };
    expect(meantBy(plan, { head: "table", adjectives: ["small"] })).toEqual([
      "small",
    ]);
    expect(meantBy(plan, { head: "table", adjectives: [] })).toEqual([
      "long",
      "small",
    ]);
    expect(
      onPlan(plan, {
        key: "",
        kind: "door",
        name: "doorway",
        count: 1,
        mentions: [],
      }),
    ).toEqual(["front"]);
  });

  test("people nobody has listed yet are offered from what they do", () => {
    const { lines } = pageScenes(
      manuscript(
        "Mara crossed the room. “No,” said Mrs Vane. Tom sat. Outside was rain in Calais.",
      ),
    )[0];
    expect(likelyPeople(lines, names).map((person) => person.name)).toEqual([
      "Mara",
      "Mrs Vane",
    ]);
  });
});
