import { describe, expect, test } from "bun:test";
import { lowCauseway } from "./fixtures/low-causeway";
import { gapsOf } from "./gaps";
import { buildStory } from "./model";
import { queriesOf } from "./queries";
import { chapterFromHtml } from "./text";
import { emptyStory, type StoryFile } from "./types";

const example = lowCauseway();
const chapters = example.chapters.map((c) =>
  chapterFromHtml(c.folio, c.title, c.html),
);
const tell = (file: Partial<StoryFile>) =>
  buildStory({
    file: { ...emptyStory(), ...file },
    names: example.names,
    chapters,
  });
const thing = { tellings: [], createdAt: 0, updatedAt: 0 };

describe("what is not filed", () => {
  test("is said for what it is, and asks nothing", () => {
    const half = tell({
      items: [
        {
          ...thing,
          id: "a",
          kind: "happening",
          label: "Ruth leaves",
          who: ["ruth"],
        },
        { ...thing, id: "b", kind: "clue", label: "A glove" },
        { ...thing, id: "c", kind: "law", label: "No lamps" },
        { ...thing, id: "d", kind: "happening", label: "Rain", who: ["tom"] },
      ],
      questions: [{ id: "q", text: "Who?", answers: [] }],
    });
    expect(queriesOf(half).filter((q) => q.weight > 1)).toEqual([]);
    expect(gapsOf(half, "threads")).toEqual([
      "3 things are not tied to any words, so the reader is not counted as having them.",
    ]);
    expect(gapsOf(half, "whereabouts")).toEqual([
      "2 happenings say who but not where.",
      "2 happenings have no time.",
    ]);
    expect(gapsOf(half, "suspicion")).toEqual([
      "One question has no true answer yet.",
    ]);
    expect(gapsOf(half, "laws")).toEqual([
      "One law is in words only, so nothing is checked against it.",
    ]);
  });

  test("an empty wall has nothing to own up to but its scenes", () => {
    const empty = tell({});
    for (const lens of [
      "threads",
      "whereabouts",
      "suspicion",
      "causes",
      "laws",
      "people",
    ] as const)
      expect(gapsOf(empty, lens)).toEqual([]);
    expect(gapsOf(empty, "knows")[0]).toMatch(/do not say who is in them/);
  });

  test("roads somebody took without anyone saying how long they are", () => {
    const { file } = example;
    const none = tell({ ...file, travel: [] });
    expect(gapsOf(none, "whereabouts").join(" ")).toMatch(
      /Nobody has said how long/,
    );
    expect(gapsOf(tell(file), "whereabouts").join(" ")).not.toEqual(
      gapsOf(none, "whereabouts").join(" "),
    );
  });
});
