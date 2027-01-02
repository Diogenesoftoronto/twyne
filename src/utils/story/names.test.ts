import { describe, expect, test } from "bun:test";
import { emptyHouseState } from "../house-model";
import {
  findMentions,
  readStoryNames,
  storyScopeFor,
  type StoryName,
} from "./names";

const name = (
  id: string,
  kind: StoryName["kind"],
  value: string,
  aliases: string[] = [],
): StoryName => ({ id, kind, name: value, aliases, updatedAt: 1 });

const CAST = [
  name("mara", "person", "Mara Vane", ["Mara", "Mrs Vane"]),
  name("mark", "person", "Mark"),
  name("quay", "place", "Customs Quay", ["the quay"]),
];

const read = (text: string) =>
  findMentions(text, CAST).map((m) => [m.id, text.slice(m.from, m.to)]);

describe("story names", () => {
  test("a chapter shares its collection's names; a single piece keeps its own", () => {
    const house = {
      ...emptyHouseState(),
      collections: [
        {
          id: "harbour",
          name: "The Glass Harbour",
          description: "",
          folioIds: ["ch1", "ch2"],
          dossier: {},
          createdAt: 0,
          updatedAt: 0,
        },
      ],
    };
    expect(storyScopeFor(house, "ch2")).toBe("collection:harbour");
    expect(storyScopeFor(house, "essay")).toBe("folio:essay");
  });

  test("the longest name wins and whole words only", () => {
    expect(read("Mara Vane met Mark. Mara's coat was wet; Marabel's was not.")).toEqual([
      ["mara", "Mara Vane"],
      ["mark", "Mark"],
      ["mara", "Mara"],
    ]);
  });

  test("a name keeps its capital, an alias may open a sentence", () => {
    expect(read("He made a mark on the quay. The quay was empty.")).toEqual([
      ["quay", "the quay"],
      ["quay", "The quay"],
    ]);
  });

  test("stored names are checked before use", () => {
    expect(readStoryNames(null)).toEqual([]);
    expect(
      readStoryNames({
        names: [
          { id: "a", kind: "person", name: " Ada ", aliases: ["Ada", " A. ", 4] },
          { id: "a", kind: "person", name: "Twice" },
          { id: "b", kind: "weather", name: "Rain" },
          { id: "c", kind: "place", name: "  " },
        ],
      }),
    ).toEqual([
      { id: "a", kind: "person", name: "Ada", aliases: ["A."], updatedAt: 0 },
    ]);
  });
});
