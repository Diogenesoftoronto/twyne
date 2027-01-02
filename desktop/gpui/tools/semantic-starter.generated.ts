// Generated from src/utils/anti-tabula-rasa.ts by build-helper.ts.
import type { ProjectInterviewAnswers, ProjectBrief } from "../../../src/types";
export const DEFAULT_INTERVIEW_ANSWERS: ProjectInterviewAnswers = {
  workingTitle: "Untitled project",
  format: "Essay",
  audience: "A thoughtful reader who needs the point made clearly",
  goal: "Make the central argument feel inevitable and worth caring about",
  tone: "Clear, exact, and generous",
  constraints: "Keep the piece grounded in evidence and avoid generic filler",
  successSignal:
    "A reader should know what this is, who it is for, and why it matters",
};

export function buildStarterDocument(answers: ProjectInterviewAnswers): string {
  return titleHeading(answers);
}

export function buildImportedMaterialDocument(
  answers: ProjectInterviewAnswers,
  raw: string,
  filename?: string,
): string {
  void filename;
  const paragraphs = raw
    .trim()
    .split(/\n{2,}/)
    .map(
      (paragraph) => `<p>${escapeHtml(paragraph).replace(/\n/g, "<br>")}</p>`,
    )
    .join("\n");

  return `${titleHeading(answers)}\n${paragraphs}`.trim();
}

function titleHeading(answers: ProjectInterviewAnswers): string {
  const title = answers.workingTitle.trim();
  if (!title || title === DEFAULT_INTERVIEW_ANSWERS.workingTitle) {
    return "<p></p>";
  }
  return `<h1>${escapeHtml(title)}</h1><p></p>`;
}

export function summarizeBrief(brief: ProjectBrief | null): string {
  const answers = brief?.answers ?? DEFAULT_INTERVIEW_ANSWERS;
  return `${answers.format} for ${answers.audience}. Goal: ${answers.goal}`;
}

function normalizeInterviewAnswers(
  answers: ProjectInterviewAnswers,
): ProjectInterviewAnswers {
  // Keep a deliberately blank field blank so the House can supply its default.
  // Older records may omit keys altogether.
  return Object.fromEntries(
    Object.entries(DEFAULT_INTERVIEW_ANSWERS).map(([field, fallback]) => {
      const value = answers[field as keyof ProjectInterviewAnswers];
      return [field, typeof value === "string" ? value.trim() : fallback];
    }),
  ) as unknown as ProjectInterviewAnswers;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
