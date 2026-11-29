import { describe, expect, test } from "bun:test";

describe("editor filed dossier paper", () => {
  test("replaces the old index card with the latest filed per-folio paper", async () => {
    const [paper, editor, css] = await Promise.all([
      Bun.file("src/components/brief/project-brief-card.tsx").text(),
      Bun.file("src/routes/editor/index.tsx").text(),
      Bun.file("src/global.css").text(),
    ]);

    // The paper waits for the folio's own dossier read before it shows one.
    expect(editor).toContain("brief={activeBrief}");
    expect(editor).toContain("loadProjectBriefForFolio");
    expect(paper).toContain('selectedEdition?.id ?? "current"');
    expect(paper).toContain("Current filed copy");
    expect(paper).toContain(
      "formatFiledAt(selectedEdition?.savedAt ?? brief.updatedAt)",
    );
    expect(paper).toContain("filed-dossier-paper");
    expect(paper).not.toContain('class="index-card');
    expect(css).toContain("@keyframes filed-dossier-arrive");
  });
});
