import type { DossierProbe, ProjectInterviewAnswers } from "../types";
import type { InterviewMessage, InterviewTurnResult } from "./ai-client";
import { FIELD_FACETS } from "./brief-facets";
import { createAppError, successResult } from "./application-errors";
import type { ApplicationResult } from "../types/application-errors";
import { isAnswered, normalizeProbe, probeAnswerText } from "./dossier-probes";

export const FORM_PROBE_COUNT = 3;

/** Redraft after a material change, including the landing answer typed last. */
export function probeDraftKey(answers: ProjectInterviewAnswers): string {
  return JSON.stringify(answers);
}

function probeIdentity(probe: Pick<DossierProbe, "prompt">): string {
  return probe.prompt.replace(/\s+/g, " ").trim().toLocaleLowerCase();
}

/**
 * Merge generated questions without changing the order in which the writer
 * saw them. IDs are useful for answer updates, while prompt identity catches
 * providers that return the same question with a fresh random ID.
 *
 * An answered copy always wins over an unanswered duplicate so retries cannot
 * erase a choice the writer already made.
 */
export function mergeFormProbes(
  ...groups: ReadonlyArray<ReadonlyArray<DossierProbe>>
): DossierProbe[] {
  return mergeFormProbesWithLimit(FORM_PROBE_COUNT, ...groups);
}

export function mergeFormProbesWithLimit(
  limit: number,
  ...groups: ReadonlyArray<ReadonlyArray<DossierProbe>>
): DossierProbe[] {
  const merged: DossierProbe[] = [];
  const indexById = new Map<string, number>();
  const indexByPrompt = new Map<string, number>();
  const boundedLimit = Math.max(0, Math.floor(limit));

  for (const probe of groups.flat()) {
    const promptKey = probeIdentity(probe);
    const existingIndex =
      indexById.get(probe.id) ?? indexByPrompt.get(promptKey);
    if (existingIndex === undefined) {
      if (merged.length >= boundedLimit) continue;
      const index = merged.push(probe) - 1;
      indexById.set(probe.id, index);
      indexByPrompt.set(promptKey, index);
      continue;
    }

    if (!isAnswered(merged[existingIndex]!) && isAnswered(probe)) {
      merged[existingIndex] = probe;
      indexById.set(probe.id, existingIndex);
      indexByPrompt.set(promptKey, existingIndex);
    }
  }

  return merged;
}

/**
 * Install provider questions without losing answers entered while the
 * provider request was in flight. The current store is the authority here;
 * callers must not reuse the answered snapshot captured before awaiting.
 */
export function mergeProviderFormProbes(
  current: ReadonlyArray<DossierProbe>,
  provider: ReadonlyArray<DossierProbe>,
  localFallback: ReadonlyArray<DossierProbe>,
  editingIds: readonly string[] = [],
): DossierProbe[] {
  const retained = current.filter(
    (probe) => isAnswered(probe) || editingIds.includes(probe.id),
  );
  const visibleQuestionLimit = Math.max(FORM_PROBE_COUNT, retained.length);
  return mergeFormProbesWithLimit(
    visibleQuestionLimit,
    retained,
    provider,
    localFallback,
  );
}

type Field = keyof ProjectInterviewAnswers;
type LocalQuestion =
  | { prompt: string; template: string }
  | { prompt: string; options: string[] };

const followUps: Record<Field, LocalQuestion> = {
  workingTitle: {
    prompt: "What should the title tell us about your angle?",
    template: "The title should suggest ___.",
  },
  format: {
    prompt: "What should carry the middle of the piece?",
    options: [
      "One worked example",
      "A sequence of steps",
      "Two contrasting cases",
      "A scene followed by analysis",
    ],
  },
  audience: {
    prompt: "What can the opening assume the reader already knows?",
    template: "Assume the reader already knows ___.",
  },
  goal: {
    prompt: "Which idea should the reader reconsider?",
    template: "They may think ___. Ask them to consider ___.",
  },
  tone: {
    prompt: "How should the draft sound when it makes a difficult point?",
    options: [
      "State it plainly",
      "Walk through an example",
      "Let a scene make the point",
      "Pose a question",
    ],
  },
  constraints: {
    prompt: "What should go first if the draft runs long?",
    template: "Cut ___ before cutting ___.",
  },
  successSignal: {
    prompt: "What could a reader say afterward that would count as success?",
    template: "I would listen for ___.",
  },
};

// A specific gap in the grading takes precedence over a general genre question.
const facetInputs: Partial<
  Record<
    Field,
    Record<
      string,
      { prompt?: string } & ({ template: string } | { options: string[] })
    >
  >
> = {
  format: {
    size: {
      prompt: "What length should the writer aim for?",
      template: "Aim for ___.",
    },
    venue: { template: "Write this for ___." },
  },
  audience: {
    knows: {
      options: [
        "They are new to the subject",
        "They know the problem firsthand",
        "They have tried a similar approach",
      ],
    },
    narrow: { template: "I would leave out material aimed at ___." },
  },
  goal: { missable: { template: "The draft misses if ___." } },
  tone: {
    imitable: { template: "One sentence in that voice: ___" },
    avoid: { template: "Avoid phrasing like ___." },
  },
  successSignal: {
    threshold: {
      prompt: "What’s the smallest result you’d count as success?",
      template: "It would be enough if ___.",
    },
    earned: { template: "Even if ___, it falls short unless ___." },
  },
};

const startingQuestions: Partial<Record<Field, LocalQuestion>> = {
  audience: {
    prompt: "Who is the one reader you most want to reach?",
    template: "Write for ___.",
  },
  goal: {
    prompt: "What do you want that reader to do differently?",
    template: "Help them ___.",
  },
  successSignal: {
    prompt: "How could you tell the piece helped?",
    template: "I would know if ___.",
  },
};

const formDecisions = {
  proposal: {
    audience: {
      prompt: "Which concern should the proposal address first?",
      options: [
        "Evidence that it works",
        "Time the reader would need to commit",
        "Who would benefit",
        "What trying it would cost",
      ],
    },
    goal: {
      prompt: "What is the smallest commitment you want from the reader?",
      template: "Ask them to ___.",
    },
    successSignal: {
      prompt: "What would show the reader is ready to act?",
      template: "Look for ___.",
    },
  },
  guide: {
    audience: {
      prompt: "Where is a first-time reader likely to get stuck?",
      template: "They may get stuck when ___.",
    },
    goal: {
      prompt: "What should the first worked example demonstrate?",
      options: [
        "The simplest complete task",
        "A common mistake and its fix",
        "How to choose between two approaches",
      ],
    },
    successSignal: {
      prompt: "How can the reader check their own result?",
      template: "They can verify it by ___.",
    },
  },
  story: {
    audience: {
      prompt: "When should the reader understand what is at stake?",
      options: [
        "Before the character does",
        "Alongside the character",
        "Only in hindsight",
      ],
    },
    goal: {
      prompt: "Which decision changes the course of the story?",
      template: "Everything changes when ___.",
    },
    successSignal: {
      prompt: "What image should stay with the reader after the ending?",
      template: "Leave them with ___.",
    },
  },
} satisfies Record<string, Partial<Record<Field, LocalQuestion>>>;

/** Offline questions use the same weak-field ranking as provider questions.
 * The format supplies a writing decision; the answer supplies the detail.
 */
export function buildLocalFormProbes(
  answers: ProjectInterviewAnswers,
  focus: ReadonlyArray<ProbeFocus> = [],
): DossierProbe[] {
  const format = answers.format
    .toLowerCase()
    .replace(/\bnon[- ]?fiction\b/g, "");
  const family = /\b(proposal|pitch)\b/.test(format)
    ? "proposal"
    : /\b(guide|tutorial|manual|how[- ]to)\b/.test(format)
      ? "guide"
      : /\b(fiction|short story|novel)\b/.test(format)
        ? "story"
        : undefined;
  const fields = new Set<Field>([
    ...focus.map((spot) => spot.field),
    "audience",
    "successSignal",
    "constraints",
  ]);
  return [...fields].slice(0, FORM_PROBE_COUNT).map((field) => {
    const tailored =
      family &&
      (field === "goal" || field === "audience" || field === "successSignal");
    const starter = !answers[field].trim()
      ? startingQuestions[field]
      : undefined;
    const gap = focus.find((spot) => spot.field === field);
    const facet =
      gap && FIELD_FACETS[field].find((item) => item.question === gap.question);
    const input = facet && facetInputs[field]?.[facet.id];
    const specific =
      facet && input ? { prompt: facet.question, ...input } : undefined;
    const question =
      starter ??
      specific ??
      (tailored ? formDecisions[family][field] : followUps[field]);
    const base = {
      id: `local-particular-${starter ? "start" : specific ? facet?.id : tailored ? family : "brief"}-${field}`,
      relatesTo: field,
      prompt: question.prompt,
    };
    return "template" in question
      ? { ...base, kind: "blanks", template: question.template }
      : { ...base, kind: "choice", options: [...question.options] };
  });
}

/** A soft spot in the brief, and what a stranger would ask about it. */
export interface ProbeFocus {
  field: keyof ProjectInterviewAnswers;
  question: string;
}

/** A local Particular can phrase the same facet as a shorter question. */
export function particularForFocus(
  probes: DossierProbe[],
  focus: ProbeFocus,
): DossierProbe | undefined {
  const facet = FIELD_FACETS[focus.field].find(
    (item) => item.question === focus.question,
  );
  const prompt = probeIdentity({ prompt: focus.question });
  return probes.find(
    (probe) =>
      (!probe.relatesTo || probe.relatesTo === focus.field) &&
      (probeIdentity(probe) === prompt ||
        (facet && probe.id === `local-particular-${facet.id}-${focus.field}`)),
  );
}

const FOCUS_LABELS: Record<keyof ProjectInterviewAnswers, string> = {
  workingTitle: "working title",
  format: "format",
  audience: "audience",
  goal: "goal",
  tone: "tone",
  constraints: "constraints",
  successSignal: "success signal",
};

const TYPED_QUESTION =
  "ask me one sharp follow-up as a typed question — a choice, a scale, or a fill-in-the-blanks —";

/**
 * Build the form interview from the writer's current answers. Each subsequent
 * request includes the probes already collected so the model does not ask the
 * same question three ways.
 *
 * `focus` names the answers the brief's own grading found soft, weakest
 * first, one per question. Without it the model is left to guess which
 * answer is vaguest, and it guesses by length.
 */
export function buildFormProbeMessages(
  answers: ProjectInterviewAnswers,
  collected: DossierProbe[],
  focus: ReadonlyArray<ProbeFocus> = [],
): InterviewMessage[] {
  const covered = new Set(
    collected.map((probe) => probe.relatesTo).filter(Boolean),
  );
  const unassigned = collected.filter((probe) => !probe.relatesTo).length;
  const target = focus.filter((spot) => !covered.has(spot.field))[unassigned];
  return [
    {
      author: "interviewer",
      text: "Tell me about the piece — the form, the reader, the goal, the tone, the constraints, and how you'll know it landed.",
    },
    {
      author: "writer",
      text: [
        `Working title: ${answers.workingTitle}`,
        `Format: ${answers.format}`,
        `Audience: ${answers.audience}`,
        `Goal: ${answers.goal}`,
        `Tone: ${answers.tone}`,
        `Constraints: ${answers.constraints}`,
        `Success signal: ${answers.successSignal}`,
      ].join("\n"),
    },
    ...collected.flatMap((probe): InterviewMessage[] => [
      { author: "interviewer", text: probe.prompt },
      {
        author: "writer",
        text: isAnswered(probe) ? probeAnswerText(probe) : "(Already asked.)",
      },
    ]),
    {
      author: "writer",
      text: [
        target
          ? `(${TYPED_QUESTION} about my ${FOCUS_LABELS[target.field]} answer. Someone handed this brief cold would ask: "${target.question}")`
          : `(${TYPED_QUESTION} about whichever of those answers is vaguest)`,
        "Ask for one missing decision that changes the draft. Use a detail from my brief without quoting whole answers. Skip anything already settled. Offer distinct, plausible choices or a short completion in my own words. Use a scale only for a genuine trade-off with named endpoints.",
      ].join(" "),
    },
  ];
}

/**
 * The Particulars page can only render typed probes. Treat a prose-only,
 * synthesis, or empty response as a failed response contract instead of
 * presenting an empty page as a successful result.
 */
export function requireFormProbe(
  result: InterviewTurnResult | null,
): ApplicationResult<DossierProbe> {
  if (result?.kind === "question" && result.probe) {
    const probe = normalizeProbe(result.probe);
    if (probe) return successResult(probe);
  }

  return {
    ok: false,
    error: createAppError("MALFORMED_RESPONSE", {
      source: "provider",
      recovery: { action: "retry", canRetry: true },
      metadata: {
        feature: "interview",
        operation: "form-probes",
        kind: result?.kind ?? "empty",
      },
    }),
  };
}
