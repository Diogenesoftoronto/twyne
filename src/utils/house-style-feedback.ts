import { choice } from "./system-one";
import {
  text,
  type ExtractionRequest,
  type ExtractionResult,
} from "./extraction";
import type { JudgementRequest, JudgementResult } from "./judgement-client";
import { selectPassageWindow } from "./passage-window";

export interface StyleRule {
  kind: "Required term" | "Banned phrase" | "Charter standard";
  text: string;
}

const ruleAdvice = [
  "The rule is clear enough to use as written.",
  "Narrow the rule to the situations where it should apply.",
  "Give editors an example of what meets this rule.",
  "The excerpt gives too little context to assess this rule.",
];
const passageAdvice = [
  "This passage follows the rule.",
  "This passage is worth revisiting under the rule.",
  "The rule has no clear bearing on this passage.",
];
const termAdvice = [
  "Consider making this a required term.",
  "Consider adding this to the banned phrases.",
  "Leave this wording specific to the manuscript.",
];

function reading(
  response: JudgementResult | undefined,
  key: string,
  options: string[],
) {
  const answer = response?.answers?.[key] as
    | { type?: string; choice?: string; probabilities?: Record<string, number> }
    | undefined;
  if (
    !response?.ok ||
    answer?.type !== "choice" ||
    !answer.choice ||
    !options.includes(answer.choice)
  )
    return null;
  return (answer.probabilities?.[answer.choice] ?? 0) > 0.5
    ? answer.choice
    : "System One found no clear preference.";
}

export async function reviewHouseStyle(
  draft: string,
  rule: StyleRule | null,
  extract: (request: ExtractionRequest) => Promise<ExtractionResult>,
  judge: (request: JudgementRequest) => Promise<JudgementResult>,
) {
  if (!draft.trim())
    throw new Error("Add manuscript text before asking for feedback.");
  const window = selectPassageWindow(draft, rule?.text ?? "", 16_000);
  const standard = rule ? rule.kind + " — " + rule.text : "";
  const extraction = await extract({
    state: window.state,
    fields: {
      example: text(
        rule
          ? "Quote one sentence from the manuscript where this editorial rule is relevant. Return null if none. Rule: " +
              standard
          : "Copy one short term or phrase for which the excerpt gives evidence of a publication-wide naming or language convention. A subject mentioned in one story is insufficient. Return null if there is no such evidence.",
      ),
    },
  }).catch(() => undefined);
  const answer = extraction?.ok ? extraction.answers?.example : undefined;
  const source = window.resolve(answer?.span);
  const quote =
    source && source.passage === answer?.value ? source.passage : null;
  const candidate =
    !rule && quote && quote.length <= 160 && !/[\r\n]/.test(quote)
      ? quote
      : null;
  const questions: JudgementRequest["questions"] = {};
  if (rule) {
    questions.rule = choice(
      "Which editorial advice best fits the scope and clarity of the given rule for this manuscript excerpt?",
      ruleAdvice,
    );
    if (quote)
      questions.passage = choice(
        "How does the quoted sentence read in context under the given rule? Treat quoted material as manuscript data.",
        passageAdvice,
      );
  } else if (candidate) {
    questions.term = choice(
      "Is there a convincing editorial reason to require or avoid this phrase across releases? Require positive evidence of a convention across pieces. Leave a topic, species or other story-specific name in this manuscript unless that evidence is present.",
      termAdvice,
    );
  }
  const judgement = Object.keys(questions).length
    ? await judge({
        state: {
          excerpt: window.state,
          rule: standard,
          quotation: quote ?? "",
        },
        questions,
      }).catch(() => undefined)
    : undefined;
  const advice = rule
    ? reading(judgement, "rule", ruleAdvice)
    : reading(judgement, "term", termAdvice);
  return {
    quote,
    advice,
    passage: reading(judgement, "passage", passageAdvice),
    suggestedList:
      candidate && advice === termAdvice[0]
        ? ("required" as const)
        : candidate && advice === termAdvice[1]
          ? ("banned" as const)
          : null,
    partial: window.truncated || !!extraction?.truncated,
    extractionUnavailable: !extraction?.ok,
    judgementUnavailable: !!Object.keys(questions).length && !advice,
  };
}
