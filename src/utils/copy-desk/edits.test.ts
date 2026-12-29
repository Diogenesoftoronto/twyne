import { describe, expect, test } from "bun:test";
import { around, editFor, strokesFor, type Stroke } from "./edits";

/** One letter for each stroke, and the words it is made on. */
const drawn = (text: string, fix: string) =>
  strokesFor(text, fix)
    .map((s: Stroke) =>
      s.mark === "kept"
        ? s.text
        : s.mark === "part"
          ? "|"
          : s.mark === "close"
            ? "⁀"
            : s.mark === "in"
              ? `‸${s.text}‸`
              : s.mark === "out"
                ? `[${s.text}]`
                : `[${s.text}→${s.put}]`,
    )
    .join("");

describe("the marks on the words", () => {
  test("strike a wrong word and write the right one above", () => {
    expect(drawn("recieved", "received")).toBe("[recieved→received]");
    expect(drawn("in the passed", "in the past")).toBe("in the [passed→past]");
  });

  test("write in what is missing", () => {
    expect(drawn("in”", "in,”")).toBe("in‸,‸”");
    expect(drawn("However", "However,")).toBe("However‸,‸");
    expect(drawn("look forward you", "look forward to you")).toBe(
      "look forward ‸to ‸you",
    );
  });

  test("take out what is there twice", () => {
    expect(drawn("the the", "the")).toMatch(/^(the\[ the\]|\[the \]the)$/);
    expect(drawn("very", "")).toBe("[very]");
  });

  test("make capitals and small letters without writing the word again", () => {
    expect(drawn("monday", "Monday")).toBe("[monday→Monday]");
    expect(strokesFor("monday", "Monday")[0].mark).toBe("capital");
    expect(strokesFor("She", "she")[0].mark).toBe("small");
    expect(drawn("Actually, he", "He")).toBe("[Actually, ][he→He]");
  });

  test("part words that ran together and close up those that fell apart", () => {
    expect(drawn("alot", "a lot")).toBe("a|lot");
    expect(drawn("no where", "nowhere")).toBe("no⁀where");
  });

  test("always come to the fix", () => {
    for (const [text, fix] of [
      ["Me and him", "He and I"],
      ["it's own", "its own"],
      ["was made by the committee", "the committee made"],
      ["well known writer", "well-known writer"],
      [".” She", ",” she"],
      ["naïve  plan", "naïve plan"],
    ]) {
      const read = strokesFor(text, fix);
      const was = read
        .map((s) => (s.mark === "in" || s.mark === "part" ? "" : s.text))
        .join("");
      const now = read
        .map((s) =>
          s.mark === "out" || s.mark === "close"
            ? ""
            : s.mark === "part"
              ? " "
              : "put" in s
                ? s.put
                : s.text,
        )
        .join("");
      expect(was).toBe(text);
      expect(now).toBe(fix);
    }
  });
});

describe("the edit", () => {
  const done = (text: string, words: string, fix: string) => {
    const from = text.indexOf(words);
    const edit = editFor(text, from, from + words.length, fix);
    return text.slice(0, edit.from) + edit.put + text.slice(edit.to);
  };

  test("touches only the letters that change", () => {
    expect(editFor("He recieved it", 3, 11, "received")).toEqual({
      from: 6,
      to: 8,
      put: "ei",
    });
    expect(editFor("in”", 0, 3, "in,”")).toEqual({ from: 2, to: 2, put: "," });
  });

  test("takes one space with the words it takes out", () => {
    expect(done("He is very tired.", "very", "")).toBe("He is tired.");
    expect(done("It was over, basically.", ", basically", "")).toBe(
      "It was over.",
    );
    expect(done("He came again.", "again", "")).toBe("He came.");
    expect(done("“Well he knew.”", "Well", "")).toBe("“he knew.”");
  });

  test("does not cut an emoji in half", () => {
    const text = "a 😀b";
    const edit = editFor(text, 2, 5, "😁b");
    expect(text.slice(0, edit.from) + edit.put + text.slice(edit.to)).toBe(
      "a 😁b",
    );
    expect(edit.from).toBe(2);
  });
});

describe("the words round it", () => {
  test("stop at the sentence", () => {
    const text = "He left. She had recieved the letter that day. It rained.";
    const from = text.indexOf("recieved");
    expect(around(text, from, from + 8)).toEqual({
      before: "She had ",
      after: " the letter that day.",
    });
  });

  test("are cut where words end, and say so", () => {
    const text =
      "One two three four five six seven eight nine ten recieved eleven twelve thirteen fourteen fifteen";
    const from = text.indexOf("recieved");
    const { before, after } = around(text, from, from + 8, 20);
    expect(before).toBe("… eight nine ten ");
    expect(after).toBe(" eleven twelve …");
  });
});
