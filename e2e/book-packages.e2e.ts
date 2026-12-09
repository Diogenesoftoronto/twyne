import { test, expect } from "@playwright/test";
import { unzipSync, strFromU8 } from "fflate";
import { readFile } from "node:fs/promises";
test("the publication desk downloads a real print interior, ebook, cover guide and agent kit", async ({
  page,
}) => {
  await page.route("**/__book_seed", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<title>Book fixture</title>",
    }),
  );
  await page.goto("/__book_seed");
  await page.evaluate(async () => {
    const path = "/src/utils/idb.ts",
      idb = await import(/* @vite-ignore */ path);
    await idb.saveFoliosToIdb([
      {
        id: "book",
        name: "Marsh birds",
        type: "draft",
        createdAt: 1,
        updatedAt: 1,
      },
    ]);
    await idb.saveFolioContentToIdb(
      "book",
      Array.from(
        { length: 24 },
        (_, i) =>
          `<h2>Chapter ${i + 1}</h2><p>The reed beds shelter birds in winter.</p>`,
      ).join('<div data-type="page-break" data-page-break="true"></div>'),
    );
  });
  await page.goto("/house/publication/?folio=book");
  await page.getByLabel("Author", { exact: true }).fill("River Marsh");
  await page.getByLabel("Synopsis").fill("Winter life in the reeds.");
  await page
    .getByLabel("Agent query letter")
    .fill("Dear Aster, here is my manuscript.");
  for (const kind of ["agent", "KDP"]) {
    const download = page.waitForEvent("download", { timeout: 110000 });
    await page
      .getByRole("button", {
        name: kind === "agent" ? "Download agent kit" : "Download KDP package",
      })
      .click();
    await expect(
      page.getByRole("status").filter({ hasText: "Package downloaded." }),
    ).toBeVisible({ timeout: 90000 });
    const file = await download;
    const files = unzipSync(await readFile((await file.path())!));
    if (kind === "agent") {
      expect(
        strFromU8(unzipSync(files["manuscript.docx"])["word/document.xml"]),
      ).toContain("reed beds");
      expect(strFromU8(files["query-letter.txt"])).toContain("Dear Aster");
      expect(strFromU8(files["synopsis.txt"])).toContain("Winter life");
    } else {
      expect(strFromU8(files["interior.pdf"].slice(0, 5))).toBe("%PDF-");
      expect(strFromU8(files["cover-template.svg"])).toContain("8.75in");
      const epub = unzipSync(files["book.epub"]);
      expect(strFromU8(epub.mimetype)).toBe("application/epub+zip");
      expect(strFromU8(epub["book/text.xhtml"])).toContain("Chapter 24");
      expect(strFromU8(epub["book/book.opf"])).toContain("River Marsh");
    }
  }
});
