import { describe, expect, test } from "bun:test";
import { lowCauseway } from "./fixtures/low-causeway";
import {
  filedBefore,
  filingAs,
  guessFiling,
  refiled,
  shortLabel,
} from "./guess";
import { buildStory, type Story } from "./model";
import { pencilBreaks, pencilClaims, pencilNames, pencilScene } from "./pencil";
import { chapterFromHtml } from "./text";
import {
  emptyStory,
  type StoryFile,
  type StoryItem,
  type StoryKind,
} from "./types";

const example = lowCauseway();
const chapters = example.chapters.map((c) =>
  chapterFromHtml(c.folio, c.title, c.html),
);
const lay = (file: StoryFile, names = example.names): Story =>
  buildStory({ file, names, chapters });
const filed = lay(example.file);
const bare = lay({ ...emptyStory(), day1: "1924-11-04" });

/** File these words of a chapter, as the slip would. */
const at = (chapter: number, words: string, story: Story = bare) => {
  const text = chapters[chapter - 1];
  const from = text.text.indexOf(words);
  expect(from).toBeGreaterThanOrEqual(0);
  const scene = story.scenes.find(
    (s) => s.chapter === chapter - 1 && from >= s.from && from < s.to,
  );
  return { chapter: text, from, to: from + words.length, scene, story };
};

describe("pencil", () => {
  test("the cast and the places are found without being told", () => {
    const found = pencilNames(chapters, []);
    const people = found.filter((n) => n.kind === "person").map((n) => n.name);
    const places = found.filter((n) => n.kind === "place").map((n) => n.name);
    for (const name of [
      "Ruth Thorne",
      "Mrs Pell",
      "Tom Abel",
      "Ines Marlow",
      "Edmund Thorne",
    ])
      expect(people).toContain(name);
    for (const name of [
      "the Anchor",
      "the boathouse",
      "the library",
      "the surgery",
    ])
      expect(places).toContain(name);
    expect(found.find((n) => n.name === "Ines Marlow")?.aliases).toContain(
      "Dr Marlow",
    );
    expect(found.find((n) => n.name === "Ruth Thorne")?.aliases).toContain(
      "Ruth",
    );
    // Three people are called Thorne, so the bare surname belongs to none.
    expect(found.flatMap((n) => n.aliases)).not.toContain("Thorne");
  });

  test("names already filed, and names rubbed out, are left alone", () => {
    const found = pencilNames(chapters, example.names).map((n) => n.name);
    expect(found).not.toContain("Ruth Thorne");
    expect(found).not.toContain("the library");
    expect(
      pencilNames(chapters, [], ["name:Tom Abel"]).map((n) => n.name),
    ).not.toContain("Tom Abel");
  });

  test("a scene suggests its own time, place and company", () => {
    const hall = pencilScene(bare, 3);
    expect(hall.when?.text?.toLowerCase()).toBe("by eleven");
    const found = pencilScene(bare, 4);
    expect(found.when?.text).toBe("at seven on Wednesday morning");
    expect(found.where).toBe("boathouse");
    expect(found.present).toContain("tom");
    // Said already: nothing left to suggest.
    expect(pencilScene(filed, 4).when).toBeUndefined();
    expect(pencilScene(filed, 4).where).toBeUndefined();
  });

  test("alibis are heard in speech", () => {
    const heard = pencilClaims(bare).map((c) => [c.speaker, c.where, c.words]);
    expect(heard).toContainEqual(["tom", "anchor", "I was at the Anchor"]);
    expect(heard).toContainEqual([
      "pell",
      "kitchen",
      "I was alone in the kitchen from nine to eleven",
    ]);
    // The ones on the wall are not offered again.
    expect(pencilClaims(filed).map((c) => c.words)).not.toContain(
      "I was alone in the kitchen from nine to eleven",
    );
  });

  test("an alibi lands on the night it is about", () => {
    const words = (from: Story) =>
      pencilClaims(from).find((c) => c.words.includes("alone in the kitchen"))!;
    // The scene is on Wednesday; the only thing said is "from nine to eleven".
    const asked = lay({
      ...example.file,
      items: example.file.items.filter((i) => i.kind !== "claim"),
    });
    const { when } = words(asked);
    expect([when?.from, when?.to]).toEqual([21 * 60, 23 * 60]);
  });

  test("a jump in time suggests a break where the text has none", () => {
    const one = chapterFromHtml(
      "x",
      "",
      "<p>They went to bed.</p><p>The next morning it rained.</p><p></p><p>Nobody spoke.</p>",
    );
    const story = buildStory({
      file: emptyStory(),
      names: [],
      chapters: [one],
    });
    expect(pencilBreaks(story).map((b) => b.opening)).toEqual([
      "The next morning it rained.",
      "Nobody spoke.",
    ]);
  });
});

describe("the first guess", () => {
  test("knows a clue, a happening, a claim, a fact and a law by their words", () => {
    const kinds = [
      [1, "a brass button with an anchor on it"],
      [2, "There was ink on his cuff"],
      [1, "Ruth and her uncle stood in the porch and watched her lantern"],
      [4, "I was alone in the kitchen from nine to eleven"],
      [1, "Mrs Pell’s grey eyes"],
      [4, "A will wants two witnesses."],
      [4, "Once the sea has the road, Constable, nobody crosses it."],
    ] as const;
    expect(kinds.map(([c, words]) => guessFiling(at(c, words)).kind)).toEqual([
      "clue",
      "clue",
      "happening",
      "claim",
      "fact",
      "clue",
      "law",
    ]);
  });

  test("fills in what the words already say", () => {
    expect(
      guessFiling(at(4, "I was alone in the kitchen from nine to eleven")),
    ).toMatchObject({
      label: "Mrs Pell: I was alone in the kitchen from nine to…",
      set: {
        speaker: "pell",
        who: ["pell"],
        where: "kitchen",
        when: { from: 1260, to: 1380, span: true },
      },
      telling: { how: "says" },
    });
    expect(guessFiling(at(1, "Mrs Pell’s grey eyes")).set).toEqual({
      about: "pell",
      aspect: "eyes",
      value: "grey",
    });
    expect(
      filingAs(
        "happening",
        at(3, "Tom Abel found him at seven on Wednesday morning.", filed),
      ).set,
    ).toMatchObject({
      who: ["tom"],
      where: "boathouse",
      when: { text: "at seven on Wednesday morning", from: 1440 + 420 },
    });
  });

  describe("filed as another kind", () => {
    const input = at(
      3,
      "Tom Abel found him at seven on Wednesday morning.",
      filed,
    );
    const { set, telling, label } = filingAs("happening", input);
    const item: StoryItem = {
      ...set,
      id: "i",
      kind: "happening",
      label,
      tellings: [
        {
          ...telling,
          id: "t",
          anchor: { folio: "f", quote: "q", before: "", after: "", at: 0 },
        },
      ],
      createdAt: 1,
      updatedAt: 1,
    };
    const through = (from: StoryItem, ...kinds: StoryKind[]) =>
      kinds.reduce(
        (now, kind) => refiled(now.item, "t", kind, input, now.own),
        { item: from, own: {} } as Pick<
          ReturnType<typeof refiled>,
          "item" | "own"
        >,
      ).item;

    test("what was only guessed is guessed again", () => {
      const claim = through(item, "claim");
      const guess = filingAs("claim", input);
      expect(claim).toMatchObject({
        kind: "claim",
        label: guess.label,
        createdAt: 1,
      });
      expect(claim.where).toBe(guess.set.where);
      expect(claim.tellings[0].how).toBe("says");
      expect(through(item, "clue")).not.toHaveProperty("where");
      expect({ ...through(item, "clue", "happening"), updatedAt: 1 }).toEqual(
        item,
      );
    });

    test("what the writer said of it stays, through kinds with no room for it", () => {
      const said: StoryItem = {
        ...item,
        label: "Tom finds the body",
        who: ["tom", "ruth"],
        where: "library",
        when: undefined,
        note: "Too early?",
        bears: [{ question: "q-killer", answer: "a-tom", way: "for" }],
        tellings: [{ ...item.tellings[0], how: "hints", who: ["ruth"] }],
      };
      const kept = {
        label: "Tom finds the body",
        who: ["tom", "ruth"],
        where: "library",
        note: "Too early?",
        bears: said.bears,
      };
      const back = through(said, "claim", "clue", "fact", "law", "happening");
      expect(back).toMatchObject(kept);
      expect(back).not.toHaveProperty("when");
      const claim = through(said, "claim");
      expect(claim).toMatchObject({
        ...kept,
        tellings: [{ how: "hints", who: ["ruth"] }],
      });
      // A clue has nowhere to put a place, and a law nothing to pay off.
      expect(through(said, "clue")).not.toHaveProperty("where");
      const paid = {
        ...said,
        tellings: [{ ...said.tellings[0], how: "pays" as const }],
      };
      expect(through(paid, "law").tellings[0].how).toBe("shows");
    });

    test("what the writer took out stays out, and each passage keeps its part", () => {
      // The scene's place is guessed for a happening, and never for a claim.
      const bareItem: StoryItem = { ...item, where: undefined };
      expect(filingAs("happening", input).set.where).toBeDefined();
      for (const by of [
        ["claim", "clue"],
        ["clue"],
        ["fact", "claim", "law"],
      ] as StoryKind[][])
        expect(through(bareItem, ...by, "happening").where).toBeUndefined();
      const hidden: StoryItem = {
        ...item,
        tellings: [
          { ...item.tellings[0], how: "hides", who: ["ruth"], by: "works out" },
          { ...item.tellings[0], id: "u", how: "hides" },
          { ...item.tellings[0], id: "v", how: "pays" },
        ],
      };
      const hows = (i: StoryItem) => i.tellings.map((t) => t.how);
      expect(hows(through(hidden, "clue"))).toEqual(["shows", "shows", "pays"]);
      expect(hows(through(hidden, "clue", "law", "happening"))).toEqual([
        "hides",
        "hides",
        "pays",
      ]);
      expect(through(hidden, "clue").tellings[0].by).toBe("works out");
      // Unless the writer has since said something else of one.
      const clue = refiled(hidden, "t", "clue", input);
      const again = {
        ...clue.item,
        tellings: clue.item.tellings.map((t) => ({
          ...t,
          how: "hints" as const,
        })),
      };
      expect(
        hows(refiled(again, "t", "happening", input, clue.own).item),
      ).toEqual(["hints", "hints", "hints"]);
    });
  });

  test("labels stop at the first clause", () => {
    expect(shortLabel("the spare key that hangs under the third slate")).toBe(
      "The spare key",
    );
    expect(shortLabel("“Nobody crossed,” he said")).toBe("Nobody crossed");
  });

  test("words about a filed thing are offered as that thing again", () => {
    expect(
      filedBefore(at(5, "He had borrowed the oilskin, too.", filed)),
    ).toContainEqual({ item: "oilskin", how: "hints" });
    const unpaid = lay({
      ...example.file,
      items: example.file.items.map((item) =>
        item.id === "oilskin"
          ? { ...item, tellings: item.tellings.slice(0, 1) }
          : item,
      ),
    });
    expect(
      filedBefore(at(5, "He had borrowed the oilskin, too.", unpaid))[0],
    ).toEqual({ item: "oilskin", how: "pays" });
    expect(filedBefore(at(1, "“Weather,” he said", filed))).toEqual([]);
  });
});
