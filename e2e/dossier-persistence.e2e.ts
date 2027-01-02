import { expect, test, type Page } from "@playwright/test";

/**
 * The dossier used to "file" and then vanish: the brief carried Qwik store
 * Proxies into IndexedDB, structured clone rejected them, and the IDB helper
 * swallowed the DataCloneError. This walks a guest through filing and then
 * refining a dossier and reads the stored record back each time.
 */

const ANSWERS = [
  "Libraries as Civic Infrastructure",
  "Essay",
  "Municipal leaders deciding next year's library budget",
  "Show that library funding is practical civic infrastructure",
  "Calm, evidence-led, and direct",
  "Avoid nostalgia and tie every claim to observable public value",
  "A reader can name three measurable outcomes worth funding",
];

async function storedWorkingTitles(page: Page): Promise<string[]> {
  return page.evaluate(
    () =>
      new Promise<string[]>((resolve, reject) => {
        const open = indexedDB.open("twyne");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const req = open.result
            .transaction("brief")
            .objectStore("brief")
            .getAll();
          req.onerror = () => reject(req.error);
          req.onsuccess = () =>
            resolve(
              (
                req.result as Array<{
                  brief: { answers: { workingTitle: string } };
                }>
              ).map((record) => record.brief.answers.workingTitle),
            );
        };
      }),
  );
}

async function openEditorChrome(page: Page) {
  const zen = page.getByRole("button", { name: "Toggle Zen mode" });
  const drawer = page.getByRole("button", {
    name: "Toggle the drawer sidebar",
  });
  // The editor settles its own view a moment after it opens, so a click that
  // lands in between flips writing focus back on. Wait for it to stay off.
  await expect(async () => {
    if ((await zen.getAttribute("aria-pressed")) === "true") await zen.click();
    await expect(zen).toHaveAttribute("aria-pressed", "false", {
      timeout: 1500,
    });
    await expect(drawer).toBeVisible({ timeout: 1500 });
  }).toPass({ timeout: 20000 });
  return drawer;
}

/** Step past the optional folios (probes, material, references) and file. */
async function sendToPress(page: Page): Promise<void> {
  const press = page.getByRole("button", { name: /send to press/i });
  const next = page.getByRole("button", { name: "Next", exact: true });
  const progress = page.getByRole("progressbar", {
    name: "Interview progress",
  });
  await progress.waitFor();
  while (await next.isVisible()) {
    const step = await progress.getAttribute("aria-valuenow");
    await next.click();
    await expect(progress).not.toHaveAttribute("aria-valuenow", step!);
  }
  await press.click();
}

test("a filed and refined dossier survives into the editor", async ({
  page,
}) => {
  await page.goto("/onboarding/");
  await page
    .getByRole("button", { name: /just check things out/i })
    .first()
    .click();
  await page.getByRole("button", { name: "Begin" }).click();
  await expect(page).toHaveURL(/\/dossier\/create\//);

  for (const [index, answer] of ANSWERS.entries()) {
    await page.locator(`[data-dossier-step="${index}"]`).fill(answer);
    await page.getByRole("button", { name: "Next", exact: true }).click();
  }
  const original = "On Tuesday the library opened its reading room early.";
  const sourceFile = original + "\r\n";
  const revised = "Interview notes for the funding proposal.";
  const overview = page.locator(".dossier-overview");
  await overview.getByRole("button", { name: "Paste", exact: true }).click();
  await page.locator('[data-dossier-step="8"]').fill("Preliminary notes.");
  await overview.getByLabel("Upload existing prose").setInputFiles({
    name: "opening.txt",
    mimeType: "text/plain",
    buffer: Buffer.from(sourceFile),
  });
  await expect(page.locator('[data-dossier-step="8"]')).toHaveValue(
    original + "\n",
  );
  await sendToPress(page);
  await expect(page.getByText("The dossier is filed")).toBeVisible();
  await expect.poll(() => storedWorkingTitles(page)).toEqual([ANSWERS[0]]);
  const storedSource = await page.evaluate(async () => {
    const path = "/src/utils/idb.ts";
    const idb = await import(/* @vite-ignore */ path);
    const folioId = await idb.loadActiveFolioIdFromIdb();
    return (await idb.loadBriefFromIdb(folioId))?.existingProse;
  });
  expect(storedSource).toEqual({ text: sourceFile, filename: "opening.txt" });

  await page.getByRole("button", { name: /continue to the editor/i }).click();
  await expect(page).toHaveURL(/\/editor\//);
  await openEditorChrome(page);
  await expect(page.locator(".ProseMirror").first()).toContainText(original);
  const refine = page
    .getByRole("navigation", { name: "Folio binder" })
    .getByRole("link", { name: "Brief", exact: true });
  await expect(refine).toBeVisible();

  await refine.click();
  await expect(page).toHaveURL(/\/dossier\/refine\//);
  await page.getByRole("button", { name: "Talk live", exact: true }).click();
  const voiceDesk = page.getByRole("complementary", {
    name: "Live voice desk",
  });
  await expect(
    voiceDesk.getByRole("heading", { name: "Brief conversation" }),
  ).toBeVisible();
  await voiceDesk.getByRole("button", { name: "Close voice desk" }).click();
  const title = page
    .locator('input:not([type="file"]), textarea')
    .filter({ visible: true })
    .first();
  await expect(title).toHaveValue(ANSWERS[0]);
  await title.fill("Libraries, Refined");
  await overview
    .getByRole("button", { name: "Edit prose", exact: true })
    .click();
  const prose = page.locator('[data-dossier-step="8"]');
  await expect(prose).toHaveValue(original + "\n");
  await expect(
    page.getByText("opening.txt", { exact: false }).last(),
  ).toBeVisible();
  await prose.fill(revised);
  await page.getByRole("button", { name: "Use conversation" }).click();
  await expect(overview.getByText("6 words", { exact: true })).toBeVisible();
  await expect(overview.locator(".dossier-readonly").first()).toContainText(
    "Libraries, Refined",
  );
  await page.getByRole("button", { name: "Use form", exact: true }).click();
  await expect(prose).toHaveValue(revised);
  await page.getByRole("button", { name: "Save changes", exact: true }).click();

  await expect(page).toHaveURL(/\/editor\//);
  await expect
    .poll(() => storedWorkingTitles(page))
    .toEqual(["Libraries, Refined"]);
  await expect(
    page.getByRole("article", { name: "Filed dossier: Libraries, Refined" }),
  ).toContainText("Libraries, Refined");
  await expect(page.locator(".ProseMirror").first()).toContainText(original);
  await expect(page.locator(".ProseMirror").first()).not.toContainText(revised);
  await refine.click();
  await overview
    .getByRole("button", { name: "Edit prose", exact: true })
    .click();
  await expect(prose).toHaveValue(revised);
  await page.reload();
  await expect(prose).toHaveValue(revised);
  await prose.fill("");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.locator(".ProseMirror").first()).toContainText(original);
  await refine.click();
  await expect(overview).toContainText("0 words");
  await expect(
    page.getByRole("button", { name: "Saved", exact: true }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "Start over", exact: true }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Start over", exact: true })
    .click();
  await expect(page).toHaveURL(/\/dossier\/create\/\?folio=/);
  await expect(overview.locator(".stamp")).toHaveText("0 / 7 filled");
  await overview.getByRole("button", { name: "Edit prose" }).click();
  await expect(prose).toHaveValue(new RegExp(original));
});

test("a new folio's name becomes its dossier's working title", async ({
  page,
}) => {
  await page.goto("/onboarding/");
  await page
    .getByRole("button", { name: /just check things out/i })
    .first()
    .click();
  await page.getByRole("button", { name: "Begin" }).click();
  for (const [index, answer] of ANSWERS.entries()) {
    await page.locator(`[data-dossier-step="${index}"]`).fill(answer);
    await page.getByRole("button", { name: "Next", exact: true }).click();
  }
  await sendToPress(page);
  await page.getByRole("button", { name: /continue to the editor/i }).click();
  await expect(page).toHaveURL(/\/editor\//);

  const drawer = await openEditorChrome(page);
  if ((await drawer.getAttribute("aria-expanded")) !== "true")
    await drawer.click();
  await page.getByRole("button", { name: /new folio/i }).click();
  await page.getByPlaceholder("Folio name").fill("Harbour Notes");
  await page.getByRole("button", { name: "Create", exact: true }).click();

  await expect(page).toHaveURL(/\/dossier\/create\/\?folio=/);
  const title = page
    .locator('input:not([type="file"]), textarea')
    .filter({ visible: true })
    .first();
  await expect(title).toHaveValue("Harbour Notes");
  await sendToPress(page);

  await expect
    .poll(async () => (await storedWorkingTitles(page)).sort())
    .toEqual([ANSWERS[0], "Harbour Notes"].sort());
});

test("overview opens the material editors and reflects their contents", async ({
  page,
}) => {
  await page.goto("/onboarding/");
  await page
    .getByRole("button", { name: /just check things out/i })
    .first()
    .click();
  await page.getByRole("button", { name: "Begin" }).click();
  const overview = page.locator(".dossier-overview");
  await expect(overview.locator('[aria-current="step"]')).toContainText(
    "Working title",
  );
  const titleInput = page.locator("input[data-dossier-step]");
  await expect(overview.locator(".stamp")).toHaveText("0 / 7 filled");
  await titleInput.fill("Testing the working copy");
  await expect(overview.getByRole("heading", { level: 1 })).toHaveText(
    "Testing the working copy",
  );
  const meter = overview.locator('[aria-current="step"] .answer-strength');
  await expect(meter).toHaveAttribute("data-source", "quick");
  await expect(overview.locator(".stamp")).toHaveText("1 / 7 filled");
  await expect(
    overview.locator("summary").filter({ hasText: "First estimates" }),
  ).toBeVisible();
  await expect(meter.locator(".answer-strength__notch")).toHaveCount(4);
  const notch = meter.locator(".answer-strength__notch").first();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect
    .poll(() =>
      notch.evaluate((el) =>
        parseFloat(getComputedStyle(el, "::before").transitionDuration),
      ),
    )
    .toBeLessThan(0.001);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect
    .poll(() =>
      notch.evaluate(
        (el) => getComputedStyle(el, "::before").transitionDuration,
      ),
    )
    .toContain("0.22s");
  await overview.getByRole("button", { name: "Add link reference" }).click();
  await expect(page.getByPlaceholder("https://…")).toBeVisible();
  await page.getByPlaceholder("Title", { exact: true }).fill("Research notes");
  await page.getByPlaceholder("https://…").fill("https://example.org/research");
  await page
    .getByPlaceholder(/Why does this matter/)
    .fill("Background for the proposal");
  await page.getByRole("button", { name: /Add to dossier/ }).click();
  await expect(overview.getByText("1 source", { exact: true })).toBeVisible();
  await overview
    .getByRole("button", { name: "Add document reference" })
    .click();
  await expect(page.getByPlaceholder("Paste the document text")).toBeVisible();
  await overview.getByRole("button", { name: "Paste", exact: true }).click();
  const prose = page.locator("textarea[data-dossier-step]");
  await expect(prose).toBeFocused();
  await prose.fill("A short excerpt");
  await expect(overview.getByText("3 words", { exact: true })).toBeVisible();
  await overview.getByLabel("Upload existing prose").setInputFiles({
    name: "excerpt.md",
    mimeType: "text/markdown",
    buffer: Buffer.from("One new excerpt here"),
  });
  await expect(prose).toHaveValue("One new excerpt here");
  await expect(overview.getByText("4 words", { exact: true })).toBeVisible();
  await overview.getByRole("button", { name: "Open questions" }).click();
  await expect(
    page
      .locator(".dept-label")
      .filter({ hasText: /Dept. of Particulars/i })
      .first(),
  ).toBeVisible();
});

test("Particulars preserve a writer's own answer through filing and refinement", async ({
  page,
}) => {
  await page.goto("/onboarding/");
  await page
    .getByRole("button", { name: /just check things out/i })
    .first()
    .click();
  await page.getByRole("button", { name: "Begin" }).click();
  const brief = [
    "Concept Proposal for Keating",
    "Concept proposal",
    "Erika Twani",
    "Help Erika decide whether to advise Keating.",
    "Concise",
    "Keep citations light",
    "Erika understands the vision.",
  ];
  for (const [index, text] of brief.entries()) {
    await page.locator(`[data-dossier-step="${index}"]`).fill(text);
    await page.getByRole("button", { name: "Next", exact: true }).click();
  }
  await expect(page.locator(".dossier-overview .stamp")).toHaveText(
    "7 / 7 filled",
  );
  const readerQuestion = page
    .locator(".particular-entry")
    .filter({ hasText: "What does this reader already know?" });
  const toggle = readerQuestion.getByRole("button", {
    name: /What does this reader already know/,
  });
  if ((await toggle.getAttribute("aria-expanded")) !== "true")
    await toggle.click();
  await readerQuestion.getByText("From your brief", { exact: true }).click();
  await expect(readerQuestion.locator("details p")).toHaveText("Erika Twani");
  const screenshot = test.info().outputPath("keating-particulars.png");
  await page.screenshot({ path: screenshot });
  await test.info().attach("keating-particulars", {
    path: screenshot,
    contentType: "image/png",
  });
  await readerQuestion.getByRole("button", { name: "My own answer" }).click();
  await readerQuestion
    .getByRole("textbox", { name: "Your own answer" })
    .fill("How self-directed learning works in a classroom.");
  await readerQuestion
    .getByRole("button", { name: "Answer", exact: true })
    .click();
  await expect(readerQuestion.locator('[role="status"]')).toContainText(
    "in a classroom",
  );
  await expect(page.locator(".dossier-question")).not.toContainText(
    "What does this reader already know?",
  );
  await expect(
    page.locator(".dossier-material").filter({ hasText: "Particulars" }),
  ).toContainText("1/3 answered");
  const filedAnswers = page
    .locator("details")
    .filter({ has: page.getByText("Your answers", { exact: true }) });
  await filedAnswers.locator("summary").click();
  await expect(filedAnswers).toContainText("in a classroom");
  await expect(filedAnswers.locator("li")).toHaveCount(1);
  await readerQuestion.getByRole("button", { name: "Next question →" }).click();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await filedAnswers
    .getByRole("button", { name: "What does this reader already know?" })
    .click();
  await expect(toggle).toBeFocused();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await toggle.click();
  await expect(readerQuestion.locator(".particular-filed")).toContainText(
    "in a classroom",
  );
  await page.reload();
  await expect(readerQuestion).toContainText("in a classroom");
  await toggle.click();
  const updated = "How a learner sets a goal and checks their own progress.";
  await readerQuestion
    .getByRole("textbox", { name: "Your own answer" })
    .fill(updated);
  await readerQuestion.getByRole("button", { name: "Update answer" }).click();
  await expect(readerQuestion.locator('[role="status"]')).toContainText(
    updated,
  );
  await sendToPress(page);
  await page.getByRole("button", { name: /continue to the editor/i }).click();
  await openEditorChrome(page);
  await page
    .getByRole("navigation", { name: "Folio binder" })
    .getByRole("link", { name: "Brief", exact: true })
    .click();
  await page
    .getByRole("button", { name: /^(View answers|Open questions)$/ })
    .click();
  await expect(readerQuestion).toContainText(updated);
  await expect(page.locator(".particular-entry")).toHaveCount(3);
  await page.setViewportSize({ width: 390, height: 844 });
  if ((await toggle.getAttribute("aria-expanded")) !== "true")
    await toggle.click();
  const ownAnswer = readerQuestion.getByRole("textbox", {
    name: "Your own answer",
  });
  await expect(ownAnswer).toHaveValue(updated);
  await ownAnswer.scrollIntoViewIfNeeded();
  const bounds = await readerQuestion.boundingBox();
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(390);
  await page.screenshot({
    path: test.info().outputPath("keating-particulars-mobile.png"),
  });
});
