import { describe, expect, it } from "vitest";
import type { ProjectInterviewAnswers } from "../types";
import { FIELD_FACETS, type BriefField } from "./brief-facets";
import { STRENGTH_KEYS } from "./brief-strength";
import {
  ASKING_AT,
  buildDeskFloorQuestions,
  buildDeskFloorState,
  buildFloorQuestions,
  buildFloorState,
  decideDeskFloor,
  decideFloor,
  FLOOR_KEYS,
  MAX_PRESSES,
  mentionedEditor,
  plainlyAsks,
  pressBelow,
  withoutMentions,
  yieldsTo,
  type FloorEditor,
  type FloorInput,
} from "./room-floor";
import type { SystemOneAnswer } from "./system-one";

const cast: FloorEditor[] = [
  {
    id: "devil",
    name: "Mlle. Sceptique",
    role: "The Devil's Advocate",
    focus: "Logic, argument, the load-bearing weakness",
  },
  {
    id: "angel",
    name: "Sœur Encourageante",
    role: "The Patron of Strengths",
    focus: "What is working",
  },
  {
    id: "reader",
    name: "Le Lecteur",
    role: "The Target Reader",
    focus: "Whether a real reader stays",
  },
];

const EMPTY_INTERVIEW_ANSWERS: ProjectInterviewAnswers = {
  workingTitle: "",
  format: "",
  audience: "",
  goal: "",
  tone: "",
  constraints: "",
  successSignal: "",
};

const input = (over: Partial<FloorInput> = {}): FloorInput => {
  const field = over.field ?? "audience";
  const text = over.text ?? "Funders, mostly.";
  return {
    field,
    question: "Who is this for?",
    text,
    answers: {
      ...EMPTY_INTERVIEW_ANSWERS,
      workingTitle: "Small money",
      [field]: text,
    } as ProjectInterviewAnswers,
    cast,
    presses: 0,
    ...over,
  };
};

const noulAnswer = (p: number): SystemOneAnswer => ({ type: "noul", noul: p });

/** Every facet of a field answered with one probability. */
const facets = (field: BriefField, p: number) =>
  Object.fromEntries(
    FIELD_FACETS[field].map((facet) => [
      STRENGTH_KEYS.facet(field, facet.id),
      noulAnswer(p),
    ]),
  );

const speakerAnswer = (shares: number[]): SystemOneAnswer => {
  const options = cast.map((e) => `${e.name}, ${e.role}: ${e.focus}`);
  const probabilities = Object.fromEntries(
    options.map((option, i) => [option, shares[i] ?? 0]),
  );
  const best = shares.indexOf(Math.max(...shares));
  return {
    type: "choice",
    choice: options[best],
    probabilities,
    confidence: 0.6,
  };
};

describe("addressing", () => {
  it("finds an editor by any word of their name or role, accents optional", () => {
    expect(mentionedEditor("@sceptique is this fair?", cast)?.id).toBe("devil");
    expect(mentionedEditor("what would @Lecteur do", cast)?.id).toBe("reader");
    expect(mentionedEditor("@soeur help", cast)?.id).toBe("angel");
    expect(mentionedEditor("@reader, too long?", cast)?.id).toBe("reader");
    expect(mentionedEditor("@le go on", cast)).toBeNull();
    expect(mentionedEditor("mail me @ noon", cast)).toBeNull();
    expect(mentionedEditor("@nobody here", cast)).toBeNull();
  });

  it("strips mentions from the line that is read", () => {
    expect(withoutMentions("@Sceptique is this fair?")).toBe("is this fair?");
    expect(withoutMentions("Tell me, @reader, honestly")).toBe(
      "Tell me, , honestly",
    );
  });

  it("recognises a plain question", () => {
    expect(plainlyAsks("Can I write for two audiences? ")).toBe(true);
    expect(plainlyAsks("Funders. Why? Because.")).toBe(false);
  });
});

describe("the request", () => {
  it("asks who is asking, who fits, and the field's own checklist", () => {
    const questions = buildFloorQuestions(input());
    expect(questions[FLOOR_KEYS.asking].type).toBe("noul");
    expect(questions[FLOOR_KEYS.speaker]).toMatchObject({
      type: "choice",
      criteria: [
        "Mlle. Sceptique, The Devil's Advocate: Logic, argument, the load-bearing weakness",
        "Sœur Encourageante, The Patron of Strengths: What is working",
        "Le Lecteur, The Target Reader: Whether a real reader stays",
      ],
    });
    for (const facet of FIELD_FACETS.audience)
      expect(
        questions[STRENGTH_KEYS.facet("audience", facet.id)],
      ).toBeDefined();
    // The whole-brief questions belong to the strength meter, not the floor.
    expect(questions.sufficient).toBeUndefined();
  });

  it("does not ask who fits when there is only one editor", () => {
    expect(
      buildFloorQuestions(input({ cast: [cast[0]] }))[FLOOR_KEYS.speaker],
    ).toBeUndefined();
  });

  it("carries the question and the line alongside the brief", () => {
    expect(buildFloorState(input())).toMatchObject({
      workingTitle: "Small money",
      audience: "Funders, mostly.",
      floor_asked: "Who is this for?",
      floor_line: "Funders, mostly.",
    });
  });
});

describe("decideFloor", () => {
  it("files an empty line without asking anyone", () => {
    expect(decideFloor(input({ text: "  " }), null).kind).toBe("file");
  });

  it("gives an addressed editor the floor, judgement or not", () => {
    const asked = input({ text: "@sceptique is that reader too narrow" });
    expect(decideFloor(asked, null)).toMatchObject({
      kind: "answer",
      speaker: { id: "devil" },
      reason: "You asked Mlle. Sceptique.",
    });
    expect(
      decideFloor(asked, {
        [FLOOR_KEYS.asking]: noulAnswer(0),
        [FLOOR_KEYS.speaker]: speakerAnswer([0, 0, 1]),
        ...facets("audience", 1),
      }),
    ).toMatchObject({ kind: "answer", speaker: { id: "devil" } });
  });

  it("never interrupts without a judgement, except to answer a question", () => {
    expect(decideFloor(input(), null)).toMatchObject({
      kind: "file",
      reason: "Filed as written.",
    });
    expect(
      decideFloor(input({ text: "Can it be two readers?" }), null),
    ).toMatchObject({ kind: "answer", speaker: { id: "reader" } });
    // The home editor steps aside when they have only just spoken.
    expect(
      decideFloor(
        input({ text: "Can it be two readers?", lastSpeakerId: "reader" }),
        null,
      ),
    ).toMatchObject({ kind: "answer", speaker: { id: "devil" } });
  });

  it("answers what System One reads as a question, by the best fit", () => {
    const decision = decideFloor(
      input({ text: "I'm not sure who would even read this" }),
      {
        [FLOOR_KEYS.asking]: noulAnswer(ASKING_AT + 0.2),
        [FLOOR_KEYS.speaker]: speakerAnswer([0.1, 0.2, 0.7]),
        ...facets("audience", 0),
      },
    );
    expect(decision).toMatchObject({
      kind: "answer",
      speaker: { id: "reader" },
      reason: "You asked the room. Best fit of the room, 70%.",
    });
  });

  it("presses on a thin load-bearing answer with what is missing", () => {
    const decision = decideFloor(input(), {
      [FLOOR_KEYS.asking]: noulAnswer(0.05),
      [FLOOR_KEYS.speaker]: speakerAnswer([0.2, 0.1, 0.7]),
      ...facets("audience", 0.05),
    });
    expect(decision.kind).toBe("press");
    if (decision.kind !== "press") return;
    expect(decision.speaker.id).toBe("reader");
    expect(decision.gap).toBeTruthy();
    expect(decision.strength?.level).toBeLessThan(pressBelow("audience"));
    expect(decision.reason).toContain("Best fit of the room, 70%.");
  });

  it("files a strong answer in silence", () => {
    expect(
      decideFloor(
        input({ text: "Program officers at arts funders under $2M a year" }),
        {
          [FLOOR_KEYS.asking]: noulAnswer(0.02),
          [FLOOR_KEYS.speaker]: speakerAnswer([0.2, 0.1, 0.7]),
          ...facets("audience", 0.95),
        },
      ).kind,
    ).toBe("file");
  });

  it("stops pressing after the limit and files instead", () => {
    const weak = {
      [FLOOR_KEYS.asking]: noulAnswer(0.05),
      [FLOOR_KEYS.speaker]: speakerAnswer([0.2, 0.1, 0.7]),
      ...facets("audience", 0.05),
    };
    expect(decideFloor(input({ presses: MAX_PRESSES - 1 }), weak).kind).toBe(
      "press",
    );
    expect(decideFloor(input({ presses: MAX_PRESSES }), weak).kind).toBe(
      "file",
    );
  });

  it("holds a title to a lower bar than the reader", () => {
    expect(pressBelow("workingTitle")).toBeLessThan(pressBelow("audience"));
  });

  it("passes the floor on when the best fit has only just spoken", () => {
    const close = {
      [FLOOR_KEYS.asking]: noulAnswer(0.9),
      [FLOOR_KEYS.speaker]: speakerAnswer([0.35, 0.05, 0.6]),
      ...facets("audience", 0.5),
    };
    expect(
      decideFloor(input({ lastSpeakerId: "reader" }), close),
    ).toMatchObject({ speaker: { id: "devil" } });
    // A clear best fit keeps the floor even so.
    expect(
      decideFloor(input({ lastSpeakerId: "reader" }), {
        ...close,
        [FLOOR_KEYS.speaker]: speakerAnswer([0.1, 0.05, 0.85]),
      }),
    ).toMatchObject({ speaker: { id: "reader" } });
  });

  it("falls back to the home editor when no speaker answer came back", () => {
    expect(
      decideFloor(input(), {
        [FLOOR_KEYS.asking]: noulAnswer(0.05),
        ...facets("audience", 0.05),
      }),
    ).toMatchObject({ kind: "press", speaker: { id: "reader" } });
  });
});

describe("the floor at the desk", () => {
  const remitOf = (editor: FloorEditor) =>
    `${editor.name}, ${editor.role}: ${editor.focus}`;
  const pick = (shares: Record<string, number>): SystemOneAnswer => {
    const probabilities = Object.fromEntries(
      cast.map((editor) => [remitOf(editor), shares[editor.id] ?? 0]),
    );
    const best = Object.entries(probabilities).sort((a, b) => b[1] - a[1])[0];
    return {
      type: "choice",
      choice: best[0],
      probabilities,
      confidence: 0.6,
    } as SystemOneAnswer;
  };

  it("asks only who fits, over the writer's line", () => {
    const desk = {
      text: "  Is the second paragraph earning its place?  ",
      cast,
    };
    expect(buildDeskFloorState(desk)).toEqual({
      floor_line: "Is the second paragraph earning its place?",
    });
    const questions = buildDeskFloorQuestions(desk);
    expect(Object.keys(questions)).toEqual([FLOOR_KEYS.speaker]);
    expect(
      buildDeskFloorQuestions({ text: "Hello?", cast: [cast[0]] }),
    ).toEqual({});
  });

  it("gives an @mention the floor without a judgement", () => {
    expect(
      decideDeskFloor({ text: "@lecteur would you keep reading?", cast }, null),
    ).toEqual({ speaker: cast[2], reason: "You asked Le Lecteur." });
  });

  it("takes the best fit, and says how sure it was", () => {
    expect(
      decideDeskFloor(
        { text: "Does the argument hold?", cast },
        { [FLOOR_KEYS.speaker]: pick({ devil: 0.7, angel: 0.1, reader: 0.2 }) },
      ),
    ).toEqual({ speaker: cast[0], reason: "Best fit of the room, 70%." });
  });

  it("passes the floor on when the best fit just spoke and it is close", () => {
    expect(
      decideDeskFloor(
        { text: "And the ending?", cast, lastSpeakerId: "devil" },
        { [FLOOR_KEYS.speaker]: pick({ devil: 0.45, reader: 0.4 }) },
      ),
    ).toMatchObject({ speaker: { id: "reader" } });
    expect(
      decideDeskFloor(
        { text: "And the ending?", cast, lastSpeakerId: "devil" },
        { [FLOOR_KEYS.speaker]: pick({ devil: 0.9, reader: 0.05 }) },
      ),
    ).toMatchObject({ speaker: { id: "devil" } });
  });

  it("takes turns round the room when nothing can be judged", () => {
    expect(decideDeskFloor({ text: "Thoughts?", cast }, null)).toEqual({
      speaker: cast[0],
      reason: "Next in the room.",
    });
    expect(
      decideDeskFloor(
        { text: "Thoughts?", cast, lastSpeakerId: "devil" },
        null,
      ),
    ).toMatchObject({ speaker: { id: "angel" } });
    expect(
      decideDeskFloor(
        { text: "Thoughts?", cast, lastSpeakerId: "reader" },
        null,
      ),
    ).toMatchObject({ speaker: { id: "devil" } });
  });

  it("has nobody answer nothing, or an empty room", () => {
    expect(decideDeskFloor({ text: "   ", cast }, null)).toBeNull();
    expect(decideDeskFloor({ text: "Hello?", cast: [] }, null)).toBeNull();
  });
});

describe("handing the floor on", () => {
  it("reads a closing name and question mark as a hand-off", () => {
    expect(
      yieldsTo(
        "Unproven. The budget is asserted twice. Lecteur?",
        cast,
        "devil",
      ),
    ).toBe(cast[2]);
    expect(
      yieldsTo("That is a matter of proof. Mlle. Sceptique?", cast, "reader"),
    ).toBe(cast[0]);
    expect(
      yieldsTo("Keep the orchard. Sœur Encourageante?", cast, "devil"),
    ).toBe(cast[1]);
    expect(yieldsTo("I would stop here.\nLe Lecteur?", cast, "devil")).toBe(
      cast[2],
    );
  });

  it("does not take an ordinary closing question for one", () => {
    for (const reply of [
      "Which funder do you picture reading this?",
      "Unclear. Which funder?",
      "Who is the reader?",
      "The reader?",
      "A sceptic would ask for the number. And the source?",
      "Lecteur.",
      "Ask Le Lecteur about that.",
    ])
      expect(yieldsTo(reply, cast, "devil")).toBeNull();
  });

  it("never hands the floor back to the speaker", () => {
    expect(yieldsTo("Is that so? Sceptique?", cast, "devil")).toBeNull();
  });
});
