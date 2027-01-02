import { describe, expect, test } from "bun:test";
import type { Choice, Kin } from "../../../packages/corrector/src";
import { atHand, layCase, sayCell } from "./case";

const choice = (
  word: string,
  manner: number,
  warmth: number,
  kin: Kin = "near",
  suits = 0,
): Choice => ({
  word,
  fix: word,
  from: 0,
  kin,
  manner,
  warmth,
  sight: 0,
  suits,
});

describe("type case", () => {
  const word = { manner: -100, warmth: -100, sight: 0 };

  test("a choice lies where it sounds, seen from the word", () => {
    const cells = layCase(
      {
        ...word,
        choices: [
          choice("big", -330, 80),
          choice("immense", -30, -90),
          choice("stupendous", 200, -300),
        ],
      },
      "manner",
    );
    expect(cells).toHaveLength(9);
    const at = (w: string) =>
      cells.find((cell) => cell.choices.some((c) => c.word === w))!;
    expect(sayCell(at("big"), "manner")).toBe("plainer and warmer");
    expect(sayCell(at("immense"), "manner")).toBe("sounds much the same");
    expect(sayCell(at("stupendous"), "manner")).toBe("more formal and cooler");
    expect(cells.indexOf(at("big"))).toBe(8);
  });

  test("no compartment is filled to spilling", () => {
    const many = Array.from({ length: 12 }, (_, n) =>
      choice(`w${n}`, -100, -100),
    );
    const cells = layCase({ ...word, choices: many }, "manner");
    expect(cells[4].choices).toHaveLength(5);
  });

  test("the nearest words come to hand first", () => {
    const words = atHand(
      [
        choice("thing", 0, 0, "wider", 900),
        choice("glow", 0, 0, "near", 100),
        choice("shine", 0, 0, "same", 10),
        choice("gleam", 0, 0, "near", 300),
      ],
      3,
    ).map((c) => c.word);
    expect(words).toEqual(["shine", "gleam", "glow"]);
  });
});
