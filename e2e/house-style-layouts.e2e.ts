import { expect, test } from "@playwright/test";

const layouts = [
  "folio",
  "margin",
  "footnotes",
  "broadsheet",
  "catalogue",
  "ledger",
  "plate",
  "letter",
  "parallel",
  "galley",
  "annotated-galley",
];

for (const width of [1280, 320]) {
  test(`all rule layouts support a correction and undo at ${width}px`, async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.setViewportSize({ width, height: 800 });
    await page.emulateMedia({
      reducedMotion: width === 320 ? "reduce" : "no-preference",
    });
    await page.goto("/house/publication/?__variant=folio");
    for (const [n, id] of layouts.entries()) {
      if (width === 320)
        await page.getByLabel("Choose a layout").selectOption(id);
      else await page.locator(`[data-layout="${id}"]`).click();
      await expect(page).toHaveURL(new RegExp("__variant=" + id));
      if (id === "annotated-galley")
        await page.getByLabel("Sample manuscript").selectOption("short");
      await page.locator(`[data-rule="${n % 3}"]`).click();
      const [before, after] = [
        ["grey", "gray"],
        ["very still", "still"],
        ["made a turn", "wheeled"],
      ][n % 3];
      const surface = page.locator(".hg-paper");
      const word = (value: string) =>
        surface
          .locator("mark")
          .filter({ hasText: new RegExp("^" + value + "$") });
      if (id === "parallel") {
        await expect(surface.locator("del")).toHaveText(before);
        await expect(surface.locator("ins")).toHaveText(after);
      } else await expect(word(before)).toBeVisible();
      const apply = page.locator("[data-apply]");
      await expect(apply).toHaveText(
        ["Use “gray”", "Cut “very”", "Use “wheeled”"][n % 3],
      );
      await apply.click();
      await expect(apply).toContainText("Undo");
      if (id === "parallel")
        await expect(surface.getByText("Applied copy")).toBeVisible();
      else await expect(word(after)).toBeVisible();
      await expect(page.locator(".hg-meta")).toContainText("1 of 3 applied");
      await apply.click();
      await expect(page.locator(".hg-meta")).toContainText("0 of 3 applied");
      if (id === "parallel")
        await expect(surface.getByText("Proposed copy")).toBeVisible();
      else await expect(word(before)).toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    }
    expect(errors).toEqual([]);
  });
}

test("layout links survive keyboard navigation and browser history", async ({
  page,
}) => {
  await page.goto("/house/publication/?__variant=plate");
  await expect(page.locator(".hg-caption h2")).toHaveText("Specimen plate");
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(".hg-caption h2")).toHaveText("Editor's letter");
  await page.goBack();
  await expect(page.locator(".hg-caption h2")).toHaveText("Specimen plate");
  await page.keyboard.press("h");
  await expect(
    page.getByRole("button", { name: "Show layouts" }),
  ).toBeVisible();
});

test("the desk opens its layout index and returns to the chosen manuscript", async ({
  page,
}) => {
  await page.goto("/house/publication/");
  await page.evaluate(async () => {
    const path = "/src/utils/idb.ts";
    const idb = await import(/* @vite-ignore */ path);
    await idb.saveFoliosToIdb(
      ["First", "Field notes"].map((name, i) => ({
        id: "folio " + i,
        name,
        type: "draft",
        createdAt: 1,
        updatedAt: 1,
      })),
    );
  });
  await page.reload();
  const select = page.getByRole("combobox", {
    name: "Manuscript",
    exact: true,
  });
  await select.selectOption("folio 1");
  await page.getByRole("link", { name: "Explore House style layouts" }).click();
  await expect(page).toHaveTitle(/House style layouts/);
  const trail = page.getByRole("navigation", { name: "Breadcrumb" });
  await expect(trail.locator('[aria-current="page"]')).toHaveText(
    "House style layouts",
  );
  await page.getByRole("button", { name: "Next layout" }).click();
  expect(new URL(page.url()).searchParams.get("folio")).toBe("folio 1");
  const exit = page.getByRole("link", { name: "Return to publication desk" });
  await expect(exit).toHaveAttribute(
    "href",
    (await trail
      .getByRole("link", { name: "Publication desk" })
      .getAttribute("href"))!,
  );
  await exit.click();
  await expect(page).toHaveURL(/#layout-studies$/);
  await expect(select).toHaveValue("folio 1");
  await expect(
    page.getByRole("link", { name: "Back to editor" }),
  ).toHaveAttribute("href", "/editor/?folio=folio%201");
  await expect(trail.getByRole("link", { name: "House" })).toHaveAttribute(
    "href",
    "/house/?folio=folio%201",
  );
});

test("the annotated galley links each footnote to its queue entry and updates the proof", async ({
  page,
}) => {
  await page.goto("/house/publication/?__variant=annotated-galley");
  await page.getByLabel("Sample manuscript").selectOption("short");
  const queue = page.getByRole("complementary", { name: "Proof queue" });
  for (const [j, label] of ["House spelling", "Modifiers", "Verbs"].entries()) {
    await page
      .getByRole("button", { name: "Footnote " + (j + 1) + ", " + label })
      .click();
    const entry = queue.getByRole("button", { name: new RegExp(label) });
    await expect(entry).toHaveAttribute("aria-pressed", "true");
    await page.locator("#proof-footnote [data-apply]").click();
    await expect(entry).toContainText("Applied");
  }
  await expect(queue.getByRole("status")).toHaveText("Proof complete");
  await queue.getByRole("button", { name: /Modifiers/ }).click();
  await expect(
    page.getByRole("button", { name: "Footnote 2, Modifiers" }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: /Undo change/ }).click();
  await expect(queue.getByRole("status")).toContainText("1 open");
  await expect(page.locator(".hg-reading")).toContainText("very still");
});

test("a long proof can be filtered across sections, cleared, and reopened", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/house/publication/?__variant=annotated-galley");
  const queue = page.getByRole("complementary", { name: "Proof queue" });
  const ruleIndex = queue.getByRole("button", { name: "By rule", exact: true });
  const apply = page.getByRole("button", { name: "Apply correction" });
  const next = page.getByRole("button", { name: "Next open" });
  await expect(queue.getByRole("status")).toContainText("48 open");
  await page.getByRole("link", { name: "Jump to proof queue" }).click();
  await expect(
    queue.getByRole("heading", { name: "Proof queue" }),
  ).toBeFocused();
  await ruleIndex.click();
  const register = queue.getByRole("list", {
    name: "Rules by open corrections",
  });
  await expect(register.getByRole("button")).toHaveCount(10);
  await expect(register.getByRole("button").first()).toContainText(
    "Directional terms",
  );
  await register
    .getByRole("button", { name: /House spelling.*5 open/ })
    .click();
  await queue.getByRole("button", { name: /Last crossing/ }).click();
  await expect(
    page.getByRole("heading", { name: "Last crossing" }),
  ).toBeVisible();
  await expect(page.locator("#long-proof-note")).toBeFocused();
  await apply.click();
  await expect(queue.getByRole("status")).toContainText("47 open");
  await expect(queue.getByRole("status")).toContainText("1 applied");
  await expect(
    queue.getByRole("button", { name: /Last crossing.*Applied/ }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByRole("button", { name: /Footnote 44, House spelling, applied/ }),
  ).toHaveAttribute("aria-pressed", "true");
  await next.click();
  await expect(
    page.getByRole("heading", { name: "First light" }),
  ).toBeVisible();
  await queue.getByRole("button", { name: "All rules" }).click();
  await expect(
    register.getByRole("button", { name: /House spelling.*4 open/ }),
  ).toBeVisible();
  await queue.getByRole("button", { name: "By section" }).click();
  for (let n = 1; n < 48; n++) {
    await apply.click();
    if (n < 47) await next.click();
  }
  await expect(queue.getByRole("status")).toContainText("Proof complete");
  await page.getByRole("button", { name: "Undo change" }).click();
  await expect(queue.getByRole("status")).toContainText("1 open");
  await expect(queue.getByRole("status")).toContainText("47 applied");
  await ruleIndex.click();
  await expect(register.getByRole("button").first()).toContainText("1 open");
  await expect(register.getByRole("button", { name: /0 open/ })).toHaveCount(9);
  await register
    .getByRole("button", { name: /House spelling.*0 open/ })
    .click();
  await expect(
    queue.getByRole("button", { name: /Last crossing.*Applied/ }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("review a rule in bulk, keep an exception, and undo only the batch's remaining marks", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto("/house/publication/?__variant=annotated-galley");
  const queue = page.getByRole("complementary", { name: "Proof queue" });
  const note = page.locator("#long-proof-note");
  const spelling = page.getByRole("button", {
    name: "Footnote 2, House spelling, open",
  });
  await spelling.click();
  await note.getByRole("button", { name: "Apply correction" }).click();
  const launch = note.getByRole("button", {
    name: "Review 4 matches for this rule",
  });
  await launch.click();
  const workspace = page.getByRole("region", { name: "Bulk proof" });
  const lines = workspace.locator(".hg-batch-line input");
  await expect(lines).toHaveCount(4);
  await expect(workspace.getByLabel(/First light/)).toHaveCount(0);
  await lines.last().uncheck();
  await workspace.getByText("Choose rules for this batch").click();
  await expect(
    workspace.getByRole("checkbox", {
      name: "Select all House spelling passages",
    }),
  ).toBeChecked({ indeterminate: true });
  await expect(workspace.getByRole("status")).toContainText("3 selected");
  await expect(
    workspace.getByRole("button", { name: "Apply 3 corrections" }),
  ).toBeVisible();
  expect(
    await workspace.evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true);
  await workspace.getByRole("button", { name: "Back to proof" }).click();
  await expect(launch).toBeFocused();
  await expect(queue.getByRole("status")).toContainText("1 applied");
  await launch.click();
  await lines.last().uncheck();
  await workspace.getByRole("button", { name: "Apply 3 corrections" }).click();
  await expect(queue.getByRole("status")).toContainText("4 applied");
  await page.getByLabel("Jump to section").selectOption("7");
  await expect(
    page.getByRole("button", { name: "Footnote 44, House spelling, open" }),
  ).toBeVisible();
  await page.getByLabel("Jump to section").selectOption("2");
  await page
    .getByRole("button", { name: "Footnote 13, House spelling, applied" })
    .click();
  await note.getByRole("button", { name: "Undo change" }).click();
  await note.getByRole("button", { name: "Apply correction" }).click();
  await queue.getByRole("button", { name: "Undo batch (2)" }).click();
  await expect(queue.getByRole("status")).toContainText("2 applied");
  await expect(
    page.getByRole("button", { name: "Footnote 13, House spelling, applied" }),
  ).toBeVisible();
  await page.getByLabel("Jump to section").selectOption("0");
  await expect(
    page.getByRole("button", { name: "Footnote 2, House spelling, applied" }),
  ).toBeVisible();
});

test("batch multiple rules, finish the open proof and undo in reverse order", async ({
  page,
}) => {
  await page.goto("/house/publication/?__variant=annotated-galley");
  const queue = page.getByRole("complementary", { name: "Proof queue" });
  const launch = queue.getByRole("button", { name: "Review rules in bulk" });
  const workspace = page.getByRole("region", { name: "Bulk proof" });
  await launch.click();
  await expect(
    workspace.getByRole("heading", { name: "Bulk proof" }),
  ).toBeFocused();
  await expect(workspace.getByRole("status")).toContainText("4 selected");
  await page.keyboard.press("ArrowRight");
  await expect(page).toHaveURL(/annotated-galley/);
  await workspace.getByRole("button", { name: "Back to proof" }).click();
  await expect(workspace).toHaveCount(0);
  await expect(launch).toBeFocused();
  await launch.click();
  await workspace.getByText("Choose rules for this batch").click();
  await workspace
    .getByRole("checkbox", { name: "Select all House spelling passages" })
    .check();
  await workspace
    .getByRole("checkbox", { name: "Select all Clock style passages" })
    .check();

  await workspace
    .getByRole("checkbox", { name: /Last crossing · Footnote 44/ })
    .uncheck();
  await expect(workspace.getByRole("status")).toContainText(
    "8 selected · 2 rules",
  );
  await workspace.getByRole("button", { name: "Apply 8 corrections" }).click();
  await expect(queue.getByRole("status")).toContainText("40 open");
  await launch.click();
  await workspace.getByText("Choose rules for this batch").click();
  await workspace
    .getByRole("button", { name: "Select all", exact: true })
    .click();
  await expect(workspace.getByRole("status")).toContainText(
    "40 selected · 9 rules",
  );
  await workspace.getByRole("button", { name: "Clear selection" }).click();
  await expect(
    workspace.getByRole("button", { name: "Apply 0 corrections" }),
  ).toBeDisabled();
  await workspace
    .getByRole("button", { name: "Select all", exact: true })
    .click();
  await workspace.getByRole("button", { name: "Apply 40 corrections" }).click();
  await expect(queue.getByRole("status")).toHaveText("Proof complete");
  await queue.getByRole("button", { name: "Edit House rules" }).click();
  await expect(
    workspace.getByText("No open passages for this rule."),
  ).toBeVisible();
  await workspace.getByRole("button", { name: "Back to proof" }).click();
  await page.getByLabel("Sample manuscript").selectOption("short");
  await page.getByLabel("Sample manuscript").selectOption("long");
  await queue.getByRole("button", { name: "Undo batch (40)" }).click();
  await expect(queue.getByRole("status")).toContainText("8 applied");
  await queue.getByRole("button", { name: "Undo batch (8)" }).click();
  await expect(queue.getByRole("status")).toContainText("48 open");
});

test("editable wording previews the actual batch, keeps exceptions, and preserves previously applied copy", async ({
  page,
}) => {
  await page.goto("/house/publication/?__variant=annotated-galley");
  const note = page.locator("#long-proof-note");
  const queue = page.getByRole("complementary", { name: "Proof queue" });
  await page
    .getByRole("button", { name: "Footnote 2, House spelling, open" })
    .click();
  await note.getByRole("button", { name: "Apply correction" }).click();
  await note
    .getByRole("button", { name: "Review 4 matches for this rule" })
    .click();
  const desk = page.getByRole("region", { name: "Bulk proof" });
  const proof = desk.getByRole("region", { name: "Manuscript preview" });
  const word = desk.getByRole("textbox", { name: "Replace “grey” with" });
  await word.fill("slate-gray");
  await expect(proof.locator("ins")).toHaveText(Array(4).fill("slate-gray"));
  await proof.getByRole("checkbox", { name: /Last crossing/ }).uncheck();
  await desk.getByRole("button", { name: "Clean copy" }).click();
  await expect(proof.locator("ins,del,input")).toHaveCount(0);
  await expect(
    proof.getByRole("region", { name: "Gauge house" }),
  ).toContainText("A hand-drawn scale ran three metres up the door.");
  await expect(
    proof.getByRole("region", { name: "Last crossing" }),
  ).toContainText("A grey cloud");
  await expect(
    proof.getByRole("region", { name: "Gauge house" }),
  ).toContainText("the slate-gray walls");
  await word.fill("grey");
  await expect(
    desk.getByRole("button", { name: "Save & apply 3 corrections" }),
  ).toBeDisabled();
  await word.fill("slate-gray");
  await desk
    .getByRole("button", { name: "Save & apply 3 corrections" })
    .click();
  await expect(queue.getByRole("status")).toContainText("4 applied");
  await expect(page.locator(".hg-reading mark.clean")).toHaveText("gray");
  await page.getByLabel("Jump to section").selectOption("2");
  await expect(page.locator(".hg-reading mark.clean")).toHaveText("slate-gray");
  await queue.getByRole("button", { name: "Undo batch (3)" }).click();
  await expect(page.locator(".hg-reading")).toContainText("the grey walls");
  await expect(note.getByRole("heading")).toContainText("slate-gray");
  await note
    .getByRole("button", { name: "Review 4 matches for this rule" })
    .click();
  await word.fill("silver-gray");
  await desk.getByRole("button", { name: "Save wording only" }).click();
  await desk.getByRole("button", { name: "Back to proof" }).click();
  await expect(queue.getByRole("status")).toContainText("1 applied");
  await expect(note.getByRole("heading")).toContainText("silver-gray");
  await note
    .getByRole("button", { name: "Review 4 matches for this rule" })
    .click();
  await word.fill("discard me");
  await desk.getByRole("button", { name: "Back to proof" }).click();
  await expect(note.getByRole("heading")).toContainText("silver-gray");
  await note.getByRole("button", { name: "Apply correction" }).click();
  await expect(page.locator(".hg-reading mark.clean")).toHaveText(
    "silver-gray",
  );
  await page.reload();
  await page
    .getByRole("button", { name: "Footnote 2, House spelling, open" })
    .click();
  await expect(note.getByRole("heading")).toContainText("silver-gray");
});
