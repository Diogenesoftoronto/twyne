import { describe, expect, test } from "bun:test";
import { readScene } from "./model";
import type { PageLine } from "./page";
import { givenTo, withIdea, withoutIdea } from "./senses";

const lines = (...texts: string[]) =>
  texts.map((text, n) => ({ n, text }) as PageLine);
const words = (from: PageLine[]) => {
  const given = givenTo(from);
  return (sense: keyof typeof given) =>
    given[sense].map(({ line, from: a, to }) => from[line].text.slice(a, to));
};

describe("what the words give to each sense", () => {
  test("each word is found where it stands", () => {
    const got = words(
      lines(
        "It was ten past four, and the office smelled of wet wool.",
        "The stove ticked under the lamp.",
      ),
    );
    expect(got("smell")).toEqual(["smelled"]);
    expect(got("touch")).toEqual(["wet", "wool"]);
    expect(got("sound")).toEqual(["ticked"]);
    expect(got("light")).toEqual(["lamp"]);
    expect(got("time")).toEqual(["ten past four"]);
    expect(got("place")).toEqual(["office", "stove", "lamp"]);
    expect(got("tension")).toEqual([]);
  });

  test("a word inside another is not taken for it", () => {
    const got = words(
      lines("He was delighted by the wallet and the sunken roadstead."),
    );
    for (const sense of ["light", "place", "sound", "touch"] as const)
      expect(got(sense)).toEqual([]);
  });

  test("either apostrophe, and any of a verb's endings", () => {
    const got = words(
      lines("She couldn’t, and he couldn't.", "It blazed, blazing, a blaze."),
    );
    expect(got("tension")).toEqual(["couldn’t", "couldn't"]);
    expect(got("light")).toEqual(["blazed", "blazing", "blaze"]);
  });

  test("an hour is marked whole", () => {
    expect(words(lines("At four o’clock in the afternoon."))("time")).toEqual([
      "four o’clock",
      "afternoon",
    ]);
  });
});

describe("ideas of the writer's own", () => {
  const idea = { id: "idea-1", sense: "sound" as const, text: "A bell buoy" };
  const scene = readScene({
    id: "s",
    folioId: "f",
    opening: { folioId: "f", quote: "It was ten past four" },
  })!;
  test("one is kept, and let go", () => {
    const kept = withIdea(scene, idea);
    expect(kept.ideas).toEqual([idea]);
    const gone = withoutIdea(kept, idea.id);
    expect(gone.ideas).toEqual([]);
    expect(gone.left).toEqual([]);
  });

  test("one from the old Scene bench is only marked as let go", () => {
    const gone = withoutIdea(scene, "scene-bench:ideas:f:12:abc#0");
    expect(gone.left).toEqual(["idea|scene-bench:ideas:f:12:abc#0"]);
  });
});
