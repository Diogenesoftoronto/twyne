import { expect, test, type Page } from "@playwright/test";

test.use({ serviceWorkers: "block" });

async function openApparatus(page: Page) {
  await page.route("**/__apparatus-seed", (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html>" }),
  );
  await page.goto("/__apparatus-seed");
  await page.evaluate(async () => {
    const idb = await import(/* @vite-ignore */ "/src/utils/idb.ts");
    const bib = await import(/* @vite-ignore */ "/src/utils/bibliography.ts");
    const lix = await import(/* @vite-ignore */ "/src/utils/lix.ts");
    const id = "folio-salt-roads";
    const now = Date.now();
    await idb.saveFoliosToIdb([
      { id, name: "Salt Roads", type: "draft", createdAt: now, updatedAt: now },
    ]);
    await idb.saveActiveFolioIdToIdb(id);
    await idb.saveFolioContentToIdb(
      id,
      '<p>The road followed the coast.<sup data-type="footnote" data-endnote-text="See the field notes at https://archive.example/log"></sup> Most of the salt came by boat.</p>' +
        "<p>The harbour closed in 1911. See https://port.example/tables and (Wells, 1911).</p>",
    );
    await bib.saveBibliography([
      {
        id: "trade",
        folioId: id,
        title: "The salt trade on the Atlantic coast",
        author: "Bell, Ana",
        year: "1909",
        doi: "10.1234/salt",
        url: "https://doi.org/10.1234/salt",
        accessedAt: now,
        provenance: "background",
        support: "supports",
        target: { kind: "claim", anchor: "Most of the salt came by boat." },
        evidence: "Small boats brought most of the salt to the coast.",
      },
      {
        id: "tides",
        folioId: id,
        title: "Harbour tide tables",
        publisher: "Port Authority",
        url: "https://port.example/tables",
        accessedAt: now,
      },
      {
        id: "survey",
        folioId: id,
        title: "A survey of the outer harbour",
        year: "1913",
        url: "https://survey.example/harbour.pdf",
        accessedAt: now,
        provenance: "background",
        support: "contradicts",
        target: { kind: "event", anchor: "The harbour closed in 1911." },
        evidence: "The harbour was still open in 1913.",
      },
    ]);
    await lix.persistToIdb();
  });
  await page.goto("/editor/?panel=citations");
  await expect(page.locator("[data-source-record]")).toHaveCount(3);
  const notNow = page.getByRole("button", { name: "Not now", exact: true });
  if (await notNow.isVisible()) await notNow.click();
}

async function capture(page: Page, name: string) {
  if (process.env.APPARATUS_SHOTS) {
    await page.evaluate(() => document.fonts.ready);
    await page.mouse.move(0, 0);
    const path = `/tmp/twyne-apparatus-${name}`;
    await page.screenshot({ path: `${path}.png`, animations: "disabled" });
    // Focus captures for the two illustrated manual chapters.
    const clip =
      name === "before"
        ? { x: 784, y: 0, width: 496, height: 744 }
        : name === "note"
          ? { x: 0, y: 144, width: 1280, height: 450 }
          : name === "page" || name === "chicago"
            ? { x: 132, y: 28, width: 1016, height: 968 }
            : undefined;
    if (clip) await page.screenshot({ path: `${path}-guide.png`, clip });
  }
}

test("sources and live manuscript notes stay linked through editing, conversion and removal", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await openApparatus(page);
  const trade = page.locator('[data-source-record="trade"]');
  const marker = page.locator('sup[data-source-id="trade"]');
  const note = page.locator("[data-inline-note-popover]");
  await expect(page.locator(".source-detected")).toHaveCount(3);
  await expect(page.locator(".source-note")).toHaveCount(1);
  await capture(page, "before");
  await trade.getByRole("button", { name: /Cite in draft/ }).click();
  await expect(marker).toHaveAttribute("data-inline-note-number", "2");
  await expect(marker).toHaveAttribute("data-endnote-text", "(Bell)");
  await expect(trade.locator(".source-mark")).toHaveText("†2");
  await trade.locator(".source-mark").click();
  await expect(note).toHaveAccessibleName("Footnote 2");
  await expect(page.locator(".manuscript-note-marker")).toHaveCount(2);
  await capture(page, "note");
  await note.getByLabel("Note text").press("Escape");
  await expect(marker).toBeFocused();
  await marker.click({ timeout: 5000 });
  await expect(note).toHaveAccessibleName("Footnote 2");
  await note.getByLabel("Note text").fill("Bell, p. 18");
  await note.getByLabel("Note kind").selectOption("endnote");
  await expect(trade.locator(".source-mark")).toHaveText("№1");
  await note.getByRole("button", { name: "Show in the Apparatus" }).click();
  await expect(trade.locator("summary")).toBeFocused();
  await expect(trade.locator(".source-detail")).toBeVisible();
  await capture(page, "linked");
  await page.getByRole("button", { name: "Widen the board" }).click();
  await expect(page.locator(".editorial-overlay--wide")).toBeVisible();
  await capture(page, "wide");
  await page
    .getByRole("button", { name: "Open endnote 1 in the manuscript" })
    .click();
  await expect(note.getByLabel("Note text")).toHaveValue("Bell, p. 18");
  await note.getByRole("button", { name: "Delete note" }).click();
  await expect(marker).toHaveCount(0);
  await page
    .getByRole("button", { name: "Toggle the editorial board panel" })
    .click();
  await expect(
    trade.getByRole("button", { name: /Cite in draft/ }),
  ).toBeEnabled();
  expect(errors).toEqual([]);
});

test("the full Apparatus opens a saved note on its own sheet", async ({
  page,
}) => {
  await openApparatus(page);
  await page.locator('[data-source-record="trade"] .source-mark').click();
  await expect(page.locator(".source-note")).toHaveCount(2);
  await page.setViewportSize({ width: 390, height: 820 });
  await capture(page, "mobile");
  await expect(page.locator(".source-scroll")).toBeVisible();
  expect(
    await page
      .locator(".source-scroll")
      .evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBe(0);
  await page.getByRole("link", { name: "Full Apparatus" }).click();
  await expect(page.locator(".source-page .source-note")).toHaveCount(2);
  await expect(page.locator(".source-page .source-detected")).toHaveCount(3);
  await page.getByRole("button", { name: "APA", exact: true }).click();
  await expect(page.locator('[data-source-record="trade"]')).toContainText(
    "Bell, Ana (1909)",
  );
  await page.evaluate(() => window.scrollTo(0, 0));
  await capture(page, "page-mobile");
  await page.setViewportSize({ width: 1280, height: 1100 });
  await capture(page, "page");
  await page.getByRole("button", { name: "Chicago", exact: true }).click();
  await expect(page.locator('[data-source-record="trade"]')).toContainText(
    "Accessed",
  );
  await expect(
    page.getByRole("link", { name: "Open footnote 2 in the manuscript" }),
  ).toContainText("(Bell)");
  await capture(page, "chicago");
  await page
    .getByRole("link", { name: "Open footnote 1 in the manuscript" })
    .click();
  await expect(page.getByLabel("Note text")).toHaveValue(
    "See the field notes at https://archive.example/log",
  );
  await page.getByRole("button", { name: "Show in the Apparatus" }).click();
  await expect(page.locator('[data-note-key="footnote-1"]')).toBeFocused();
});

test("auto-footnotes skip contrary evidence and a reference inside a note can be saved", async ({
  page,
}) => {
  await openApparatus(page);
  await page.getByLabel("Citation style").selectOption("apa");
  await page
    .getByRole("button", {
      name: "Automatically insert researched sources as footnotes",
    })
    .click();
  await expect(page.locator('sup[data-source-id="trade"]')).toHaveAttribute(
    "data-endnote-text",
    "(Bell, 1909)",
  );
  await expect(page.locator(".source-note")).toHaveCount(2);
  await expect(page.locator('sup[data-source-id="survey"]')).toHaveCount(0);
  await page
    .getByRole("button", {
      name: /Add to bibliography · https:\/\/archive.example/,
    })
    .click();
  const archived = page
    .locator(".source-record")
    .filter({ hasText: "archive.example" });
  await expect(archived.locator(".source-mark")).toHaveText("†1");
  await archived.locator(".source-mark").click();
  await expect(page.getByLabel("Note text")).toHaveValue(
    "See the field notes at https://archive.example/log",
  );
  await page.getByRole("button", { name: "Show in the Apparatus" }).click();
  await expect(archived.locator("summary")).toBeFocused();
  await page.getByRole("link", { name: "Full Apparatus" }).click();
  await expect(page.locator(".source-page .source-note")).toHaveCount(2);
  await expect(
    page.locator('[data-source-record="trade"] .source-mark'),
  ).toHaveText("†2");
  const remove = page.locator('[data-source-record="trade"] .source-remove');
  await remove.press("Enter");
  await expect(remove).toHaveAccessibleName(/Press again to confirm/);
  await remove.press("Enter");
  await expect(page.locator('[data-source-record="trade"]')).toHaveCount(0);
  const orphan = page.getByRole("link", {
    name: "Open footnote 2 in the manuscript",
  });
  await expect(orphan).toContainText("Source no longer in bibliography");
  await expect(orphan).toContainText("(Bell, 1909)");
});
