import { expect, test } from "@playwright/test";

test("House files reusable context and preserves collections and charter after reload", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/__house-seed", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><title>House seed</title>",
    }),
  );
  await page.goto("/__house-seed");
  await page.evaluate(async () => {
    const path = "/src/utils/idb.ts";
    const idb = await import(/* @vite-ignore */ path);
    const now = Date.now();
    await idb.saveFoliosToIdb([
      {
        id: "house-salt",
        name: "Salt Roads",
        type: "draft",
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "house-coast",
        name: "The Coast in Winter",
        type: "draft",
        createdAt: now,
        updatedAt: now,
      },
    ]);
    await idb.saveActiveFolioIdToIdb("house-salt");
    await idb.saveMetaToIdb("house-state", {
      house: { name: "", dossier: {}, updatedAt: now },
      collections: [],
      charter: [],
      ledger: [],
    });
  });
  await page.goto("/house/");
  await page.locator(".house-node--house").click();
  const name = page.getByRole("textbox", { name: "The name of your house" });
  await name.fill("Éditions du Passage");
  await name.press("Tab");
  await page
    .getByRole("textbox", { name: "Aim", exact: true })
    .fill("Make familiar places strange again.");
  await page.getByRole("textbox", { name: "Aim", exact: true }).press("Tab");
  await page
    .getByRole("textbox", { name: "New charter article" })
    .fill("Ground every claim in a concrete scene.");
  await page.getByRole("button", { name: "Add article", exact: true }).click();
  await expect(
    page.getByRole("textbox", { name: "Charter article", exact: true }),
  ).toHaveValue("Ground every claim in a concrete scene.");
  await page.getByRole("button", { name: "Found a collection" }).click();
  const collection = page.getByRole("textbox", { name: "Collection name" });
  await collection.fill("Journeys & Returns");
  await collection.press("Tab");
  await page.getByRole("checkbox", { name: "Salt Roads", exact: true }).check();
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const path = "/src/utils/idb.ts";
        const idb = await import(/* @vite-ignore */ path);
        return await idb.loadMetaFromIdb("house-state");
      }),
    )
    .toMatchObject({
      house: {
        name: "Éditions du Passage",
        dossier: { goal: "Make familiar places strange again." },
      },
      collections: [{ name: "Journeys & Returns", folioIds: ["house-salt"] }],
      charter: [{ text: "Ground every claim in a concrete scene." }],
    });
  await page.getByRole("button", { name: "The register" }).click();
  await expect(page.locator(".house-register")).toContainText(
    "Journeys & Returns",
  );
  await page.getByRole("button", { name: "Engine room", exact: true }).click();
  await expect(page.locator(".house-engine")).toBeVisible();
  await page.reload();
  await expect(name).toHaveValue("Éditions du Passage");
  await expect(page.locator(".house-tree")).toContainText("Journeys & Returns");
  await page.locator(".house-node--house").click();
  await expect(
    page.getByRole("textbox", { name: "Aim", exact: true }),
  ).toHaveValue("Make familiar places strange again.");
  await expect(
    page.getByRole("textbox", { name: "Charter article", exact: true }),
  ).toHaveValue("Ground every claim in a concrete scene.");
  await page.locator(".house-folder").filter({ hasText: "Salt Roads" }).click();
  const review = page.getByRole("region", { name: "What the models read" });
  const aim = review.locator("dt").filter({ hasText: /^Aim$/ });
  await expect(aim.locator("..").locator("dd > p")).toHaveText(
    "Make familiar places strange again.",
  );
  await expect(review.locator("li")).toContainText(
    "Ground every claim in a concrete scene.",
  );
  await review.getByText("View assembled text", { exact: true }).click();
  await expect(review.locator("pre")).toContainText(
    "Aim: Make familiar places strange again.",
  );
  await expect(review.locator("pre")).toContainText("Charter:");
  await review.getByText("View assembled text", { exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  const labelBox = await aim.boundingBox();
  const valueBox = await aim.locator("..").locator("dd").boundingBox();
  expect(valueBox!.y).toBeGreaterThanOrEqual(labelBox!.y + labelBox!.height);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  expect(errors).toEqual([]);
});

test("the House file, brief and desk follow the selected folio across the binder", async ({
  page,
}, info) => {
  await page.route("**/__binder-seed", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><title>Binder fixture</title>",
    }),
  );
  await page.goto("/__binder-seed");
  await page.evaluate(async () => {
    const path = "/src/utils/idb.ts";
    const db = await import(/* @vite-ignore */ path);
    const now = Date.now();
    await db.saveFoliosToIdb(
      ["Field notes", "Concept Proposal for Keating"].map((name, i) => ({
        id: i ? "keating" : "notes",
        name,
        type: "draft",
        createdAt: now,
        updatedAt: now + i,
      })),
    );
    await db.saveActiveFolioIdToIdb("notes");
    await db.saveBriefToIdb("keating", {
      answers: {
        workingTitle: "Concept Proposal for Keating",
        format: "Concept proposal",
        audience: "Erika Twani",
        goal: "Invite Erika to advise Keating.",
        tone: "Visionary and precise",
        constraints: "Keep the proposal short.",
        successSignal: "Erika can describe the learning cycle.",
      },
      attachments: [],
      updatedAt: now,
      completedAt: now,
    });
    await db.saveFolioContentToIdb(
      "keating",
      "<p>Keating gives learners a way to plan and review their own work.</p>",
    );
    await db.saveMetaToIdb("house-state", {
      house: {
        name: "Keating Press",
        dossier: { tone: "Write plainly." },
        updatedAt: now,
      },
      collections: [
        {
          id: "education",
          name: "Education proposals",
          description: "",
          folioIds: ["keating"],
          dossier: { tone: "Lead with the learning problem." },
          createdAt: now,
          updatedAt: now,
        },
      ],
      charter: [
        {
          id: "evidence",
          scope: "house",
          ownerRef: "house",
          text: "Support claims with a classroom example.",
          kind: "other",
          severity: "must",
          order: 0,
          updatedAt: now,
        },
      ],
      ledger: [],
    });
  });
  await page.goto("/house/?folio=keating");
  const binder = page.getByRole("navigation", { name: "Folio binder" });
  await expect(binder.locator("[data-tab]")).toHaveText([
    "Brief",
    "House",
    "Desk",
  ]);
  await expect(binder.locator('[aria-current="page"]')).toHaveText("House");
  await expect(page.locator(".house-sheet__title")).toHaveText(
    "Concept Proposal for Keating",
  );
  await binder.scrollIntoViewIfNeeded();
  await page.screenshot({
    path: info.outputPath("house.png"),
    animations: "disabled",
  });
  await binder.getByRole("link", { name: "Brief", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Next", exact: true }),
  ).toBeInViewport();
  await expect(binder.locator('[aria-current="page"]')).toHaveText("Brief");
  await expect(
    page.locator(".brief-folder-edge").getByRole("navigation"),
  ).toHaveCount(1);
  await expect(page.getByRole("link", { name: /Back to desk/ })).toHaveCount(0);
  await page.screenshot({
    path: info.outputPath("brief.png"),
    animations: "disabled",
  });
  await page.locator(".brief-folder-tools summary").click();
  await page.getByRole("button", { name: "Use conversation" }).click();
  await expect(page.locator(".brief-folder-tools summary")).toHaveText(
    "Conversation",
  );
  await expect(binder.locator('[aria-current="page"]')).toHaveText("Brief");
  await binder.getByRole("link", { name: "Desk" }).click();
  await expect(page.locator(".ProseMirror").first()).toContainText(
    "Keating gives learners",
  );
  await expect(binder.locator('[aria-current="page"]')).toHaveText("Desk");
  const header = page.locator(".desk-masthead-row");
  const drawer = page.getByRole("button", { name: "Toggle the drawer sidebar" });
  await expect(header).toHaveAttribute("data-layout", "wordmark");
  const binderBox = (await binder.boundingBox())!;
  const headerBox = (await header.boundingBox())!;
  const drawerBox = (await drawer.boundingBox())!;
  expect(binderBox.width).toBe(headerBox.width);
  expect(binderBox.y).toBeGreaterThanOrEqual(drawerBox.y + drawerBox.height);
  await page.screenshot({
    path: info.outputPath("draft.png"),
    animations: "disabled",
  });
  await page.setViewportSize({ width: 320, height: 740 });
  await expect(
    binder.getByRole("link", { name: "Brief", exact: true }),
  ).toBeInViewport();
  await expect(
    binder.getByRole("link", { name: "House", exact: true }),
  ).toBeInViewport();
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.reload();
  await expect(page.locator(".ProseMirror").first()).toContainText(
    "Keating gives learners",
  );
  await binder.getByRole("link", { name: "House", exact: true }).click();
  await expect(page.locator(".house-sheet__title")).toHaveText(
    "Concept Proposal for Keating",
  );
  await page
    .locator(".house-folder")
    .filter({ hasText: "Field notes" })
    .click();
  await binder.getByRole("link", { name: "Brief", exact: true }).click();
  await expect(page).toHaveURL(/dossier\/create\/\?folio=notes/);
  await expect(binder.getByRole("link", { name: "Desk" })).toHaveAttribute(
    "href",
    "/editor/?folio=notes",
  );
  await page.setViewportSize({ width: 320, height: 740 });
  await expect(binder.getByRole("link", { name: "Desk" })).toBeInViewport();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320);
  await page.goto("/dossier/refine/?folio=keating");
  await expect(
    page.getByRole("button", { name: "Next", exact: true }),
  ).toBeInViewport();
  await expect(page.locator(".brief-folder-tools summary")).toBeInViewport();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: info.outputPath("phone.png"),
    animations: "disabled",
  });

  await page.goto("/settings/");
  const compact = page.getByRole("checkbox", { name: "Compact Desk header" });
  await expect(compact).not.toBeChecked();
  await compact.check();
  await expect
    .poll(() =>
      page.evaluate(() =>
        JSON.parse(localStorage.getItem("twyne:editor:view:v1") ?? "{}")
          .deskHeaderLayout,
      ),
    )
    .toBe("compact");
  await page.reload();
  await expect(compact).toBeChecked();
  await page.goto("/house/?folio=keating");
  await binder.getByRole("link", { name: "Desk", exact: true }).click();
  await expect(header).toHaveAttribute("data-layout", "compact");
  await expect(
    page.getByRole("button", { name: "File", exact: true }),
  ).toBeVisible();
  await expect(
    binder.getByRole("link", { name: "Brief", exact: true }),
  ).toBeInViewport();
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    const compactBox = (await binder.boundingBox())!;
    const toggleBox = (await drawer.boundingBox())!;
    expect(compactBox.y).toBeLessThan(toggleBox.y + toggleBox.height);
    expect(compactBox.x).toBeGreaterThanOrEqual(toggleBox.x + toggleBox.width);
    expect(
      await binder.locator("[data-tab]").evaluateAll((tabs) =>
        tabs.every((tab) => tab.scrollWidth <= tab.clientWidth),
      ),
    ).toBe(true);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  }
  await page.reload();
  await expect(header).toHaveAttribute("data-layout", "compact");
});
