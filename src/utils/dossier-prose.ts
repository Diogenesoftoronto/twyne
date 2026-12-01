import type { ProjectBrief } from "../types";

export function dossierProse(
  text?: string,
  filename?: string,
): ProjectBrief["existingProse"] {
  if (typeof text !== "string" || !text.trim()) return undefined;
  return {
    text,
    ...(typeof filename === "string" && filename.trim() ? { filename } : {}),
  };
}

/** The file keeps the full source. Shared editorial context carries an excerpt. */
export function proseExcerpt(prose: ProjectBrief["existingProse"]): string {
  const text = prose?.text.trim() ?? "";
  return text.length <= 2000 ? text : text.slice(0, 1999).trimEnd() + "…";
}
