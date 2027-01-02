import { describe, expect, test } from "bun:test";
import {
  createPauseDetector,
  joinSpoken,
  spokenAddress,
  spokenCommand,
  type PauseVerdict,
  type VoiceEntry,
} from "./line-voice";
import { decideFloor, type FloorEditor } from "./room-floor";

const cast: FloorEditor[] = [
  {
    id: "devil",
    name: "Mlle. Sceptique",
    role: "The Devil's Advocate",
    focus: "Weak claims",
  },
  {
    id: "scholar",
    name: "Professeur Athenæum",
    role: "The Scholar",
    focus: "Sources",
  },
  {
    id: "reader",
    name: "Le Lecteur",
    role: "The Target Reader",
    focus: "Clarity",
  },
];

const entries: VoiceEntry[] = [
  { index: 0, names: ["Working Title", "Working title"] },
  { index: 1, names: ["Form"] },
  { index: 2, names: ["Reader"] },
  { index: 3, names: ["Intent", "Aim"] },
  { index: 5, names: ["Non-Negotiables", "Constraints"] },
];

describe("spoken instructions", () => {
  test("hears an instruction however a transcriber punctuates it", () => {
    expect(spokenCommand("Next.")).toEqual({ kind: "next" });
    expect(spokenCommand("Okay, next question please")).toEqual({
      kind: "next",
    });
    expect(spokenCommand("File it.")).toEqual({ kind: "next" });
    expect(spokenCommand("Go back")).toEqual({ kind: "back" });
    expect(spokenCommand("Say that again?")).toEqual({ kind: "repeat" });
    expect(spokenCommand("Scratch that.")).toEqual({ kind: "scratch" });
    expect(spokenCommand("That’s enough")).toEqual({ kind: "stop" });
    expect(spokenCommand("STOP")).toEqual({ kind: "stop" });
  });

  test("leaves an answer that opens like an instruction alone", () => {
    expect(spokenCommand("Next, I would say night-shift nurses")).toBeNull();
    expect(spokenCommand("Stop the Clocks")).toBeNull();
    expect(spokenCommand("Back")).toEqual({ kind: "back" });
    expect(spokenCommand("Back pain clinics in the north")).toBeNull();
    expect(spokenCommand("")).toBeNull();
    expect(spokenCommand("please")).toBeNull();
  });

  test("goes to a question by any of its names", () => {
    expect(spokenCommand("Go to the reader", entries)).toEqual({
      kind: "goto",
      index: 2,
    });
    expect(spokenCommand("back to the title", entries)).toEqual({
      kind: "goto",
      index: 0,
    });
    expect(spokenCommand("Jump to constraints.", entries)).toEqual({
      kind: "goto",
      index: 5,
    });
    expect(spokenCommand("go to the aim question", entries)).toEqual({
      kind: "goto",
      index: 3,
    });
  });

  test("does not invent a destination", () => {
    expect(spokenCommand("Go to Paris", entries)).toBeNull();
    expect(spokenCommand("to the lighthouse", entries)).toBeNull();
    expect(spokenCommand("go to the reader")).toBeNull();
  });
});

describe("an editor named out loud", () => {
  test("hears a name or a role that opens the line", () => {
    expect(
      spokenAddress("Scholar, what counts as a constraint?", cast),
    ).toEqual({ editor: cast[1], rest: "what counts as a constraint?" });
    expect(spokenAddress("Devil's advocate: is that too broad?", cast)).toEqual(
      { editor: cast[0], rest: "is that too broad?" },
    );
    expect(spokenAddress("Le Lecteur, would you read this?", cast)).toEqual({
      editor: cast[2],
      rest: "would you read this?",
    });
  });

  test("hears a name that closes the line", () => {
    expect(spokenAddress("Is that too broad, Reader?", cast)).toEqual({
      editor: cast[2],
      rest: "Is that too broad?",
    });
  });

  test("forgives a long name heard a letter or two off", () => {
    expect(spokenAddress("Professor, is this sourced?", cast)?.editor.id).toBe(
      "scholar",
    );
    expect(
      spokenAddress("Mademoiselle Sceptique, go on.", cast)?.editor.id,
    ).toBe("devil");
  });

  test("leaves an answer that only mentions readers alone", () => {
    expect(spokenAddress("Readers of the Guardian, mostly", cast)).toBeNull();
    expect(spokenAddress("Scholars, and their students", cast)).toBeNull();
    expect(spokenAddress("Night-shift nurses", cast)).toBeNull();
    expect(spokenAddress("The reader should feel seen", cast)).toBeNull();
    expect(
      spokenAddress("Nurses, doctors, and the scholar next door", cast),
    ).toBeNull();
  });

  test("gives the floor to whoever was named, with no judgement at all", () => {
    const named = spokenAddress("Scholar, what counts as a constraint?", cast)!;
    const decision = decideFloor(
      {
        field: "constraints",
        question: "What can't change?",
        text: named.rest,
        answers: {
          workingTitle: "",
          format: "",
          audience: "",
          goal: "",
          tone: "",
          constraints: "",
          successSignal: "",
        },
        cast,
        presses: 0,
        addressedId: named.editor.id,
      },
      null,
    );
    expect(decision).toMatchObject({
      kind: "answer",
      speaker: { id: "scholar" },
      reason: "You asked Professeur Athenæum.",
    });
  });
});

describe("words joining the line", () => {
  test("adds to what the line holds and never replaces it", () => {
    expect(joinSpoken("", " Night-shift nurses ")).toBe("Night-shift nurses");
    expect(joinSpoken("Nurses", "on rural wards")).toBe(
      "Nurses on rural wards",
    );
    expect(joinSpoken("Nurses ", "  ")).toBe("Nurses");
  });
});

describe("knowing when the writer has stopped", () => {
  const run = (
    levels: number[],
    options?: Parameters<typeof createPauseDetector>[0],
  ) => {
    const detector = createPauseDetector(options);
    const verdicts: Array<[number, Exclude<PauseVerdict, null>]> = [];
    levels.forEach((level, tick) => {
      const verdict = detector.push(level);
      if (verdict) verdicts.push([tick, verdict]);
    });
    return verdicts;
  };
  const span = (level: number, ticks: number) =>
    Array.from({ length: ticks }, () => level);

  test("starts on a voice and ends on the pause after it", () => {
    const verdicts = run([
      ...span(0.01, 5),
      ...span(0.3, 10),
      ...span(0.01, 20),
    ]);
    expect(verdicts).toEqual([
      [6, "start"],
      [30, "end"],
    ]);
  });

  test("rides out the gaps between words", () => {
    const verdicts = run([
      ...span(0.02, 3),
      ...span(0.25, 6),
      ...span(0.02, 10),
      ...span(0.25, 6),
      ...span(0.02, 16),
    ]);
    expect(verdicts.map(([, verdict]) => verdict)).toEqual(["start", "end"]);
    expect(verdicts[1][0]).toBe(40);
  });

  test("ignores a single loud tick", () => {
    const verdicts = run([...span(0.01, 3), 0.5, ...span(0.01, 30)], {
      patienceMs: 2_000,
    });
    expect(verdicts).toEqual([[19, "nobody"]]);
  });

  test("measures a voice against the room it is in", () => {
    // A kitchen: the hum alone would clear any fixed threshold.
    const noisy = run([...span(0.2, 6), ...span(0.45, 8), ...span(0.2, 16)]);
    expect(noisy.map(([, verdict]) => verdict)).toEqual(["start", "end"]);
    // And the hum on its own is nobody speaking.
    expect(run(span(0.2, 40), { patienceMs: 3_000 })).toEqual([[29, "nobody"]]);
  });

  test("recovers when the writer is already talking as it starts", () => {
    const verdicts = run([
      ...span(0.3, 4),
      ...span(0.03, 2),
      ...span(0.3, 5),
      ...span(0.03, 16),
    ]);
    expect(verdicts.map(([, verdict]) => verdict)).toEqual(["start", "end"]);
  });

  test("hears an answer given in one breath before the room was measured", () => {
    // Talking from the first instant: the voice is the only level there is
    // until it stops and the room shows underneath.
    const verdicts = run([...span(0.3, 8), ...span(0.01, 20)]);
    expect(verdicts).toEqual([
      [8, "start"],
      [23, "end"],
    ]);
  });

  test("does not take the click of a microphone opening for a voice", () => {
    expect(run([0.6, ...span(0.01, 30)], { patienceMs: 2_000 })).toEqual([
      [19, "nobody"],
    ]);
  });

  test("cuts a turn that never pauses, and says nothing after it is done", () => {
    const detector = createPauseDetector({ longestMs: 1_000 });
    const verdicts = [0.01, ...span(0.4, 12)].map((level) =>
      detector.push(level),
    );
    expect(verdicts.filter(Boolean)).toEqual(["start", "end"]);
    expect(detector.push(0.4)).toBeNull();
    expect(detector.heard()).toBe(true);
  });

  test("treats an unreadable level as silence", () => {
    expect(run(span(Number.NaN, 30), { patienceMs: 1_000 })).toEqual([
      [9, "nobody"],
    ]);
  });
});
