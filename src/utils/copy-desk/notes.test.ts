import { describe, expect, test } from "bun:test";
import { EditorState, type Transaction } from "@tiptap/pm/state";
import type { Finding } from "../../../packages/corrector/src";
import {
  follow,
  isMarked,
  isSure,
  markOf,
  named,
  passageAt,
  proofLines,
  setOnPage,
  standsAlready,
  waitsForHand,
  wordsOf,
  type DeskNote,
  type Leaves,
} from "./notes";
import { doc, endnote, p, schema } from "./page.fixture";
import { passagesOf } from "./passages";
import { NOTHING_STANDS, placeKey } from "./standing";

const page = doc(
  p("Their was nobody on the quay."),
  p("Mara had recieved the letter, and Tom had recieved his."),
);
const passages = passagesOf(page);

/** A finding about the nth time `words` stand in a block. */
function finding(
  block: number,
  words: string,
  more: Partial<Finding> = {},
  nth = 0,
): Finding {
  let from = -1;
  for (let n = 0; n <= nth; n++)
    from = passages[block].text.indexOf(words, from + 1);
  if (from < 0) throw new Error(`“${words}” is not in passage ${block}`);
  return {
    block,
    from,
    to: from + words.length,
    code: "spelling",
    pass: "slips",
    title: "Spelling",
    say: "",
    why: "",
    sure: 3,
    group: words,
    fixes: ["received"],
    ...more,
  };
}
const set = (...findings: Finding[]) =>
  named(setOnPage(findings, passages), []);
const THEIR = { code: "confused", fixes: ["There"] };

/** The notes after a change to the text. */
function after(notes: DeskNote[], change: (tr: Transaction) => Transaction) {
  const tr = change(EditorState.create({ schema, doc: page }).tr);
  return follow(notes, tr.mapping, passagesOf(tr.doc));
}

describe("setting findings on the page", () => {
  test("puts them where their words stand", () => {
    const [their, received] = set(
      finding(1, "recieved"),
      finding(0, "Their", THEIR),
    );
    expect(page.textBetween(their.from, their.to)).toBe("Their");
    expect(page.textBetween(received.from, received.to)).toBe("recieved");
    expect(wordsOf(received)).toBe("recieved");
    expect(received.pencil).toBe("red");
  });

  test("never over a note's number", () => {
    const noted = passagesOf(doc(p("The lamp", endnote(), " was out")));
    const over: Finding = { ...finding(0, "Their"), from: 4, to: 13 };
    expect(setOnPage([over], noted)).toEqual([]);
  });

  test("a note keeps its name from one reading to the next", () => {
    const first = set(finding(1, "recieved"));
    const again = named(
      setOnPage([finding(0, "Their", THEIR), finding(1, "recieved")], passages),
      first,
    );
    expect(again[1].id).toBe(first[0].id);
    expect(again[0].id).not.toBe(first[0].id);
  });

  test("the passage a place is in", () => {
    expect(passageAt(passages, passages[1].pos + 3)).toBe(passages[1]);
    expect(passageAt(passages, 0)).toBeNull();
    expect(passageAt(passages, page.content.size + 9)).toBeNull();
  });
});

describe("following an edit", () => {
  const notes = set(finding(0, "Their", THEIR), finding(1, "recieved"));
  const [their, received] = notes;

  test("moves the notes behind it", () => {
    const moved = after(notes, (tr) => tr.insertText("There, ", 1));
    expect(moved.map(wordsOf)).toEqual(["Their", "recieved"]);
    expect(moved[1].from).toBe(received.from + 7);
    expect(moved[0].text.startsWith("There, Their")).toBe(true);
  });

  test("lets go of a note whose words were changed", () => {
    const mended = after(notes, (tr) =>
      tr.insertText("ei", received.from + 3, received.from + 5),
    );
    expect(mended.map(wordsOf)).toEqual(["Their"]);
    const cut = after(notes, (tr) => tr.delete(their.from, their.to));
    expect(cut.map(wordsOf)).toEqual(["recieved"]);
  });

  test("lets go of a missing point when a neighbour changed", () => {
    const at = passages[0].text.length;
    const stop: Finding = {
      ...finding(0, "quay."),
      from: at,
      to: at,
      code: "full-stop",
      pass: "points",
      fixes: ["."],
    };
    const [missing] = set(stop);
    expect(after([missing], (tr) => tr.insertText("So ", 1))).toHaveLength(1);
    expect(
      after([missing], (tr) =>
        tr.insertText("!", missing.from - 1, missing.from),
      ),
    ).toHaveLength(0);
  });
});

describe("what is left out", () => {
  const leaves = (more: Partial<Leaves>): Leaves => ({
    standing: NOTHING_STANDS,
    silenced: new Set(),
    kept: new Set(),
    phrases: new Set(),
    ...more,
  });
  const [first, second] = set(
    finding(1, "recieved"),
    finding(1, "recieved", {}, 1),
  );

  test("one place that stands, or everything like it", () => {
    const place = placeKey(first.code, first.text, first.at, first.end);
    const one = leaves({
      standing: { ...NOTHING_STANDS, places: [place] },
    });
    expect(standsAlready(first, one)).toBe(true);
    expect(standsAlready(second, one)).toBe(false);
    const all = leaves({
      standing: { ...NOTHING_STANDS, groups: ["spelling|recieved"] },
    });
    expect(standsAlready(second, all)).toBe(true);
  });

  test("a kind of note the Charter does without", () => {
    const quiet = leaves({ silenced: new Set(["spelling"]) });
    expect(standsAlready(first, quiet)).toBe(true);
  });

  test("a kept word is spelled right, and can still be the wrong word", () => {
    const kept = leaves({ kept: new Set(["recieved"]) });
    expect(standsAlready(first, kept)).toBe(true);
    expect(standsAlready({ ...first, code: "confused" }, kept)).toBe(false);
  });

  test("a word under the hand is not wrong yet", () => {
    const hand = { start: passages[1].pos, caret: first.to, moving: true };
    expect(waitsForHand(first, hand)).toBe(true);
    expect(waitsForHand(first, { ...hand, moving: false })).toBe(false);
    expect(waitsForHand(first, { ...hand, caret: first.to + 9 })).toBe(false);
    expect(waitsForHand(second, hand)).toBe(false);
    expect(waitsForHand(first, null)).toBe(false);
  });

  test("a sentence is not unfinished while the hand is in its block", () => {
    const [stop] = set(finding(1, "his.", { code: "full-stop" }));
    const hand = { start: passages[1].pos, caret: stop.to, moving: false };
    expect(waitsForHand(stop, hand)).toBe(true);
    expect(waitsForHand(stop, { ...hand, start: passages[0].pos })).toBe(false);
  });
});

describe("the marks and the list", () => {
  test("a whole sentence is marked where it begins", () => {
    const [long] = set(
      finding(0, passages[0].text, { code: "long", pass: "tighten" }),
    );
    const { from, to } = markOf(long);
    expect(page.textBetween(from, to)).toBe("Their");
  });

  test("the same slip is one line, wherever it stands", () => {
    const lines = proofLines(
      set(
        finding(0, "Their", THEIR),
        finding(1, "recieved"),
        finding(1, "recieved", {}, 1),
      ),
    );
    expect(lines.map(({ notes }) => notes.length)).toEqual([1, 2]);
  });

  test("a note without a correction stands on its own line", () => {
    const long = { code: "long", pass: "tighten", fixes: [] } as const;
    const lines = proofLines(
      set(
        finding(0, "Their", { ...long, fixes: [] }),
        finding(1, "Mara", { ...long, fixes: [] }),
      ),
    );
    expect(lines).toHaveLength(2);
  });

  test("only what leaves no doubt is put right unread", () => {
    const [sure] = set(finding(1, "recieved"));
    expect(isSure(sure)).toBe(true);
    expect(isSure({ ...sure, sure: 2 })).toBe(false);
    expect(isSure({ ...sure, fixes: [] })).toBe(false);
    expect(isSure({ ...sure, pencil: "blue" })).toBe(false);
  });

  test("the text shows what is wrong unasked, and the rest when asked", () => {
    const [slip, echo] = set(
      finding(0, "Their", THEIR),
      finding(1, "letter", { code: "echo", pass: "words", fixes: [] }),
    );
    expect(isMarked(slip, null)).toBe(true);
    expect(isMarked({ ...slip, sure: 1 }, null)).toBe(false);
    expect(isMarked(echo, null)).toBe(false);
    expect(isMarked(echo, { pencil: "blue", pass: null })).toBe(true);
    expect(isMarked(echo, { pencil: "blue", pass: "voice" })).toBe(false);
  });
});
