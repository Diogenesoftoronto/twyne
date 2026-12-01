import { describe, expect, test } from "bun:test";
import type { DossierProbe, ProjectInterviewAnswers } from "../types";
import type { InterviewTurnResult } from "./ai-client";
import {
  buildFormProbeMessages,
  buildLocalFormProbes,
  FORM_PROBE_COUNT,
  mergeFormProbes,
  mergeFormProbesWithLimit,
  mergeProviderFormProbes,
  particularForFocus,
  requireFormProbe,
  probeDraftKey,
} from "./form-probes";

const answers: ProjectInterviewAnswers = {
  workingTitle: "The Particulars",
  format: "Essay",
  audience: "Editors",
  goal: "Explain the failure",
  tone: "Exact",
  constraints: "Keep the writer's answers",
  successSignal: "The recovery path is visible",
};

const probe: DossierProbe = {
  id: "probe-1",
  kind: "choice",
  prompt: "Which reader needs the most convincing?",
  options: ["Editors", "Writers"],
};

test("matches an existing Particular to its question or local facet on the same field", () => {
  const focus = {
    field: "audience",
    question: "What does this reader already know?",
  } as const;
  const local = {
    ...probe,
    id: "local-particular-knows-audience",
    relatesTo: "audience",
  } as const;
  const provider = {
    ...probe,
    prompt: "  WHAT does this   reader already know? ",
  };
  expect(particularForFocus([local], focus)).toBe(local);
  expect(particularForFocus([provider], focus)).toBe(provider);
  expect(
    particularForFocus([{ ...provider, relatesTo: "goal" }], focus),
  ).toBeUndefined();
});

describe("buildFormProbeMessages", () => {
  test("includes current answers and previously collected questions", () => {
    const messages = buildFormProbeMessages(answers, [probe]);

    expect(messages[1]?.text).toContain("Working title: The Particulars");
    expect(messages[1]?.text).toContain("Goal: Explain the failure");
    expect(messages.at(-3)).toEqual({
      author: "interviewer",
      text: probe.prompt,
    });
  });
});

describe("buildFormProbeMessages with the brief's soft spots", () => {
  const focus = [
    { field: "successSignal" as const, question: "How much of that counts?" },
    { field: "audience" as const, question: "Who exactly is reading this?" },
  ];

  test("each question is aimed at the next soft answer, weakest first", () => {
    const first = buildFormProbeMessages(answers, [], focus);
    expect(first.at(-1)?.text).toContain("about my success signal answer");
    expect(first.at(-1)?.text).toContain("How much of that counts?");
    const second = buildFormProbeMessages(answers, [probe], focus);
    expect(second.at(-1)?.text).toContain("about my audience answer");
  });

  test("past the soft spots, or without any, the interviewer chooses", () => {
    expect(
      buildFormProbeMessages(answers, [probe, probe], focus).at(-1)?.text,
    ).toContain("whichever of those answers is vaguest");
    expect(buildFormProbeMessages(answers, [])[2]?.text).toContain(
      "whichever of those answers is vaguest",
    );
  });
});

describe("requireFormProbe", () => {
  test("accepts a renderable typed question", () => {
    const result: InterviewTurnResult = {
      kind: "question",
      text: probe.prompt,
      probe,
      provider: "test",
      model: "test",
    };

    expect(requireFormProbe(result)).toEqual({ ok: true, value: probe });
  });

  test.each([
    ["an empty response", null],
    [
      "a choice with duplicate options",
      { kind: "question", probe: { ...probe, options: ["Same", "Same"] } },
    ],
    [
      "a blank without a writable slot",
      {
        kind: "question",
        probe: { ...probe, kind: "blanks", template: "Nothing to fill in." },
      },
    ],
    [
      "a prose-only question",
      {
        kind: "question",
        text: "Tell me more.",
        provider: "test",
        model: "test",
      },
    ],
    [
      "an unexpected synthesis",
      {
        kind: "synthesis",
        brief: answers,
        confidence: {},
        provider: "test",
        model: "test",
      },
    ],
  ])("turns %s into a safe, retryable error", (_label, result) => {
    const checked = requireFormProbe(result as InterviewTurnResult | null);

    expect(checked.ok).toBe(false);
    if (checked.ok) return;
    expect(checked.error.code).toBe("MALFORMED_RESPONSE");
    expect(checked.error.recovery).toEqual({
      action: "retry",
      canRetry: true,
    });
    expect(checked.error.message).not.toContain("Tell me more");
  });
});

describe("buildLocalFormProbes", () => {
  test.each([
    [
      "Concept proposal",
      "Which concern should the proposal address first?",
      "What would show the reader is ready to act?",
    ],
    [
      "Workshop guide",
      "Where is a first-time reader likely to get stuck?",
      "How can the reader check their own result?",
    ],
    [
      "Short story",
      "When should the reader understand what is at stake?",
      "What image should stay with the reader after the ending?",
    ],
  ])(
    "turns weak answers into distinct drafting decisions for a %s",
    (format, reader, signal) => {
      const spots = [
        { field: "successSignal" as const, question: "What changes?" },
        { field: "audience" as const, question: "Who reads?" },
      ];
      const questions = buildLocalFormProbes({ ...answers, format }, spots);
      expect(questions.map((p) => p.prompt).slice(0, 2)).toEqual([
        signal,
        reader,
      ]);
      expect(new Set(questions.map((p) => p.relatesTo)).size).toBe(
        FORM_PROBE_COUNT,
      );
      expect(new Set(questions.map((p) => p.id)).size).toBe(FORM_PROBE_COUNT);
      expect(questions.every((p) => p.prompt.length < 86)).toBe(true);
    },
  );

  test("a measured gap in the success threshold overrides the generic proposal prompt", () => {
    const [threshold] = buildLocalFormProbes(
      { ...answers, format: "Proposal" },
      [
        {
          field: "successSignal",
          question: "How much of that counts as success?",
        },
      ],
    );
    expect(threshold?.template).toBe("It would be enough if ___.");
    expect(threshold?.prompt).toBe(
      "What’s the smallest result you’d count as success?",
    );
  });

  test("starts with the reader when the audience is missing and treats nonfiction as nonfiction", () => {
    const sparse = buildLocalFormProbes({
      ...answers,
      audience: "",
      format: "Proposal",
    });
    expect(sparse[0]?.prompt).toBe(
      "Who is the one reader you most want to reach?",
    );
    const essay = buildLocalFormProbes({
      ...answers,
      format: "Narrative non-fiction",
    });
    expect(essay[0]?.prompt).toBe(
      "What can the opening assume the reader already knows?",
    );
  });

  test("revisiting the landing answer invalidates a stale set", () => {
    expect(probeDraftKey(answers)).not.toEqual(
      probeDraftKey({ ...answers, successSignal: "They schedule a call" }),
    );
  });

  test("the provider receives filed answers and the next uncovered question last", () => {
    const msgs = buildFormProbeMessages(
      answers,
      [{ ...probe, answer: "Editors", relatesTo: "audience" }],
      [
        { field: "goal", question: "What decision?" },
        { field: "audience", question: "Who?" },
      ],
    );
    expect(msgs.at(-2)?.text).toBe("Editors");
    expect(msgs.at(-1)?.text).toContain("What decision?");
  });

  test("late provider turns keep an in-progress local input and cap the list", () => {
    const local = buildLocalFormProbes(answers);
    const next = mergeProviderFormProbes(local, [probe], local, [local[1]!.id]);
    expect(next[0]).toEqual(local[1]!);
    expect(next).toContainEqual(probe);
    expect(next).toHaveLength(3);
  });
  test("handles empty and very long answers without empty or unbounded copy", () => {
    const probes = buildLocalFormProbes({
      workingTitle: "",
      format: "",
      audience: "reader ".repeat(100),
      goal: "",
      tone: "",
      constraints: "",
      successSignal: "",
    });

    expect(probes).toHaveLength(FORM_PROBE_COUNT);
    expect(probes.every((item) => item.prompt.trim().length > 0)).toBe(true);
    expect(Math.max(...probes.map((item) => item.prompt.length))).toBeLessThan(
      240,
    );
  });
});

describe("mergeFormProbes", () => {
  test("preserves order, removes duplicate IDs and prompts, and caps the set", () => {
    const duplicatePrompt = {
      ...probe,
      id: "different-id",
      prompt: `  ${probe.prompt.toUpperCase()}  `,
    };
    const extra = buildLocalFormProbes(answers);

    const merged = mergeFormProbes([probe], [duplicatePrompt], extra);

    expect(merged).toHaveLength(FORM_PROBE_COUNT);
    expect(merged[0]).toEqual(probe);
    expect(
      merged.filter(
        (item) =>
          item.prompt.trim().toLowerCase() === probe.prompt.toLowerCase(),
      ),
    ).toHaveLength(1);
  });

  test("keeps an answered duplicate over an unanswered copy", () => {
    const answered = { ...probe, answer: "Editors" };

    const merged = mergeFormProbes([probe], [answered]);

    expect(merged).toEqual([answered]);
  });

  test("can preserve more previously answered questions than the generation limit", () => {
    const answered = buildLocalFormProbes(answers).map((item, index) => ({
      ...item,
      id: `answered-${index}`,
      answer:
        item.kind === "scale"
          ? 4
          : item.kind === "blanks"
            ? ["uncertain", "clear"]
            : "Change a belief",
    }));
    answered.push({
      ...probe,
      id: "answered-extra",
      answer: "Editors",
    });

    expect(mergeFormProbesWithLimit(answered.length, answered)).toHaveLength(
      answered.length,
    );
  });

  test("preserves an answer entered while provider probes were loading", () => {
    const local = buildLocalFormProbes(answers);
    const answeredDuringRequest = local.map((item, index) =>
      index === 0 ? { ...item, answer: ["uncertain", "clear"] } : item,
    );
    const provider = [
      {
        ...probe,
        id: "provider-particular",
        prompt: "What evidence should change the reader's mind?",
      },
    ];

    const merged = mergeProviderFormProbes(
      answeredDuringRequest,
      provider,
      local,
    );

    expect(merged.find((item) => item.id === local[0]?.id)?.answer).toEqual([
      "uncertain",
      "clear",
    ]);
    expect(merged.some((item) => item.id === "provider-particular")).toBe(true);
  });
});
