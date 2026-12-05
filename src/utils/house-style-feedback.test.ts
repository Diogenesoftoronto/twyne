import { expect, test } from "bun:test";
import { reviewHouseStyle, type StyleRule } from "./house-style-feedback";
import type { ExtractionResult } from "./extraction";
import type { JudgementRequest } from "./judgement-client";

const manuscript = "At Marsh House, we record each sighting.";
const term = "Marsh House";
const banned: StyleRule = { kind: "Banned phrase", text: "leverage" };
const located = async (): Promise<ExtractionResult> => ({
  ok: true,
  answers: { example: { type: "text", value: term, span: [3, 14] } },
});
const unavailable = async () => {
  throw new Error("offline");
};

test("discovery requires a grounded phrase and a clear judgement before offering a rule", async () => {
  for (const [index, probability, list] of [
    [0, 0.8, "required"],
    [1, 0.8, "banned"],
    [2, 0.8, null],
    [0, 0.44, null],
  ] as const) {
    const result = await reviewHouseStyle(
      manuscript,
      null,
      located,
      async ({ questions, state }) => {
        expect(state.quotation).toBe(term);
        const choice = questions.term.criteria![index];
        return {
          ok: true,
          answers: {
            term: {
              type: "choice",
              choice,
              probabilities: { [choice]: probability },
            },
          },
        };
      },
    );
    expect(result.judgementUnavailable).toBe(false);
    expect(result.quote).toBe(term);
    expect(result.suggestedList).toBe(list);
  }
});

test("a fabricated quotation, a null answer or a near miss cannot become a suggested rule", async () => {
  for (const value of ["fabrication", null]) {
    let calls = 0;
    const result = await reviewHouseStyle(
      manuscript,
      null,
      async () => ({
        ok: true,
        answers: {
          example: { type: "text", value, guess: term, span: [3, 14] },
        },
      }),
      async () => {
        calls++;
        return { ok: false };
      },
    );
    expect(result.quote).toBeNull();
    expect(result.suggestedList).toBeNull();
    expect(calls).toBe(0);
  }
});

test("either service can fail independently when reviewing a rule", async () => {
  const reviewed = await reviewHouseStyle(
    manuscript,
    banned,
    unavailable,
    async ({ state, questions }: JudgementRequest) => {
      expect(state.rule).toContain("Banned phrase");
      expect(questions.passage).toBeUndefined();
      const choice = questions.rule.criteria![0];
      return {
        ok: true,
        answers: {
          rule: { type: "choice", choice, probabilities: { [choice]: 0.8 } },
        },
      };
    },
  );
  expect(reviewed.advice).toBeTruthy();
  expect(reviewed.extractionUnavailable).toBe(true);
  const quoted = await reviewHouseStyle(
    manuscript,
    banned,
    located,
    unavailable,
  );
  expect(quoted.quote).toBe(term);
  expect(quoted.judgementUnavailable).toBe(true);
});

test("empty drafts never dispatch and sampled manuscripts disclose their coverage", async () => {
  await expect(
    reviewHouseStyle(" ", null, unavailable, unavailable),
  ).rejects.toThrow("Add manuscript text");
  const report = await reviewHouseStyle(
    "birds ".repeat(5000) + "\nleverage",
    banned,
    async ({ state }) => {
      expect(state!.length).toBeLessThanOrEqual(16000);
      expect(state).toContain("leverage");
      return { ok: true, answers: { example: { type: "text", value: null } } };
    },
    unavailable,
  );
  expect(report.extractionUnavailable).toBe(false);
  expect(report.partial).toBe(true);
});
