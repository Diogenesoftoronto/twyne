import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { LOCAL_WRITING_PACKS } from "../src/utils/local-writing-manifest";

const FIRST =
  "At dawn, Mara stood beside the window. The lamp flickered as Jules opened the door. A clock ticked in the quiet room.";
const SECOND =
  "Across the bridge, Mara carried the ledger. Jules waited below the arch and called her name.";
const HTML = `<h2>The waiting room</h2><p>${FIRST}</p><h2>Across the bridge</h2><p>${SECOND}</p>`;
const manuscript = (page: Page) => page.locator(".ProseMirror").first();
/** Without the handles the editor hangs on its headings. */
const written = (page: Page) =>
  manuscript(page).evaluate((node) => {
    const copy = node.cloneNode(true) as Element;
    for (const widget of copy.querySelectorAll(".ProseMirror-widget"))
      widget.remove();
    return copy.innerHTML;
  });
const dock = (page: Page) =>
  page.getByRole("dialog", { name: "Writing instruments", exact: true });

async function seed(page: Page) {
  await page.route(/\/api\/auth\//, (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  await page.route("**/__instrument-dock-seed", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><title>Fictional dock manuscript</title>",
    }),
  );
  await page.goto("/__instrument-dock-seed");
  await page.evaluate(async (html) => {
    const path = "/src/utils/idb.ts";
    const db = await import(/* @vite-ignore */ path);
    const now = Date.now(),
      id = "offline-instrument-dock-fixture";
    await db.saveFoliosToIdb([
      {
        id,
        name: "The waiting room",
        type: "draft",
        createdAt: now,
        updatedAt: now,
      },
    ]);
    await db.saveFolioContentToIdb(id, html);
    await db.saveActiveFolioIdToIdb(id);
    await db.saveMetaToIdb("live-review-enabled", false);
    await db.saveMetaToIdb("signin-toast-dismissed", true);
    localStorage.setItem("living-desk-open", "false");
    localStorage.setItem(
      "twyne:editor:view:v1",
      JSON.stringify({ zenMode: false, compositorOpen: false }),
    );
  }, HTML);
  await page.goto("/editor/");
  // Cold development hydration imports the editor before this functional mission starts.
  await expect(manuscript(page)).toContainText(FIRST, { timeout: 60_000 });
  await page.evaluate(() => document.fonts.ready);
}

/** Native selection is setup; all instrument interactions use visible controls. */
async function selectPassage(page: Page, text = FIRST) {
  const select = () =>
    manuscript(page).evaluate((root, text) => {
      (root as HTMLElement).focus();
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT),
        nodes: Text[] = [];
      let plain = "",
        node: Node | null;
      while ((node = walker.nextNode())) {
        nodes.push(node as Text);
        plain += node.textContent ?? "";
      }
      const start = plain.indexOf(text);
      if (start < 0) throw new Error("Fixture passage is absent");
      const range = document.createRange();
      let offset = 0,
        began = false;
      for (const node of nodes) {
        const end = offset + node.length;
        if (!began && start >= offset && start < end) {
          range.setStart(node, start - offset);
          began = true;
        }
        if (began && start + text.length <= end) {
          range.setEnd(node, start + text.length - offset);
          break;
        }
        offset = end;
      }
      const selection = window.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
      root.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    }, text);
  // The words are on the page before the editor has hold of them.
  await expect(async () => {
    await select();
    await expect(
      page.getByRole("toolbar", { name: /^Actions for/ }),
    ).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 40_000 });
}
async function openDock(page: Page, text = FIRST) {
  await selectPassage(page, text);
  await page
    .getByRole("toolbar", { name: /^Actions for/ })
    .getByRole("button", { name: "More", exact: false })
    .click();
  await page.getByRole("menuitem", { name: "Task desk", exact: true }).click();
  await expect(dock(page)).toBeVisible();
}
async function capture(page: Page, info: TestInfo, name: string) {
  const path = info.outputPath(`${name}.png`);
  await page.screenshot({ path, animations: "disabled" });
  await info.attach(name, { path, contentType: "image/png" });
}
async function close(page: Page) {
  await dock(page).getByRole("button", { name: "Close", exact: true }).click();
  await expect(dock(page)).not.toBeVisible();
}

// No model answers or provider responses are fabricated in these fixtures.
test("The set leaves the dock for its room, and the manuscript as it was", async ({
  page,
}) => {
  await seed(page);
  await openDock(page);
  const original = await written(page);
  await dock(page)
    .getByRole("button", { name: "The set", exact: true })
    .click();
  await expect(dock(page)).not.toBeVisible();
  await expect(page.getByRole("region", { name: "The set" })).toBeVisible();
  expect(await written(page)).toBe(original);
});

test("Entities shows code presence and jumps to an exact manuscript passage", async ({
  page,
}, info) => {
  await seed(page);
  await openDock(page);
  const original = await written(page);
  await dock(page)
    .getByRole("button", { name: "Entities", exact: true })
    .click();
  const entity = dock(page).getByRole("region", {
    name: "Entity instrument",
    exact: true,
  });
  await expect(
    entity.getByRole("heading", { name: "Presence · code", exact: true }),
  ).toBeVisible();
  await entity
    .getByRole("combobox", { name: "Entity candidate", exact: true })
    .selectOption({ label: "Mara · 2 mentions" });
  await expect(entity.locator(".entity-presence")).toContainText(
    "The waiting room",
  );
  await expect(entity.locator(".entity-presence")).toContainText(
    "Across the bridge",
  );
  expect(
    await entity.locator(".entity-presence strong").allTextContents(),
  ).toEqual(["1", "1"]);
  await entity.getByText("Inspect source passages", { exact: true }).click();
  const source = entity.locator(".entity-source").first();
  await expect(source.locator("blockquote")).toHaveText(FIRST);
  await expect(entity.locator(".entity-reading")).toHaveCount(0);
  await capture(page, info, "03-entity-presence-and-exact-source");
  await source.getByRole("button", { name: /jump to exact source/ }).click();
  await expect(dock(page)).not.toBeVisible();
  await info.attach("Focus after Escape", {
    body: JSON.stringify(
      await page.evaluate(() => ({
        tag: document.activeElement?.tagName,
        text: document.activeElement?.textContent?.slice(0, 100),
        className: document.activeElement?.className,
      })),
    ),
    contentType: "application/json",
  });
  await expect
    .poll(() => page.evaluate(() => window.getSelection()?.toString()))
    .toBe(FIRST);
  expect(await written(page)).toBe(original);
});

test("signed-out Task desk retains the selected passage and disables queue and account resources", async ({
  page,
}, info) => {
  await seed(page);
  await selectPassage(page);
  await page
    .getByRole("toolbar", { name: /^Actions for/ })
    .getByRole("button", { name: "More", exact: false })
    .click();
  await page.getByRole("menuitem", { name: "Task desk", exact: true }).click();
  const tasks = dock(page).getByRole("region", {
    name: "Task desk",
    exact: true,
  });
  await expect(tasks).toBeVisible();
  await expect(
    tasks.getByLabel("Reference passage", { exact: true }),
  ).toHaveValue(FIRST);
  await expect(tasks).toContainText(
    "Sign in with Not Organic and sync this folio to queue durable tasks.",
  );
  await expect(
    tasks.getByRole("button", { name: "Queue task", exact: true }),
  ).toBeDisabled();
  await expect(
    tasks.getByRole("button", { name: "Refresh account sources", exact: true }),
  ).toBeDisabled();
  await expect(
    tasks.getByRole("button", { name: "List resources", exact: true }),
  ).toBeDisabled();
  await tasks
    .getByRole("combobox", { name: "Task", exact: true })
    .selectOption("source-research");
  await expect(
    tasks.getByRole("button", { name: "Queue task", exact: true }),
  ).toBeDisabled();
  await expect(tasks.locator(".task-card")).toHaveCount(0);
  await capture(page, info, "04-signed-out-task-desk");
});

test("On-device pack sizes and explicit controls do not start any download on opening", async ({
  page,
}, info) => {
  const requests: string[] = [];
  await page.route(/https:\/\/huggingface\.co\//, (route) => {
    requests.push(route.request().url());
    return route.abort("failed");
  });
  page.on("request", (request) => {
    if (/cdn\.jsdelivr/.test(request.url())) requests.push(request.url());
  });
  await seed(page);
  await openDock(page);
  await dock(page)
    .getByRole("button", { name: "On-device tools", exact: true })
    .click();
  const local = dock(page).getByRole("region", {
    name: "On-device writing tools",
    exact: true,
  });
  await expect(local).toBeVisible();
  for (const pack of Object.values(LOCAL_WRITING_PACKS)) {
    const section = local.locator(".pack").filter({
      has: page.getByRole("heading", { name: pack.label, exact: true }),
    });
    const mb = (
      pack.files.reduce((sum, file) => sum + file.size, 0) / 1_000_000
    ).toFixed(1);
    await expect(section).toContainText(`${mb} MB model pack`);
    await expect(section).toContainText("Not fully downloaded");
    await expect(
      section.getByRole("button", { name: "Download & load", exact: true }),
    ).toBeEnabled();
  }
  await expect(
    local.getByRole("button", { name: "Compare on this device", exact: true }),
  ).toBeDisabled();
  await expect(
    local.getByRole("button", { name: "Start recording", exact: true }),
  ).toBeDisabled();
  await capture(page, info, "05-explicit-local-pack-inventory");
  expect(requests).toEqual([]);
  const embeddings = local.locator(".pack").filter({
    has: page.getByRole("heading", {
      name: "Passage connections",
      exact: true,
    }),
  });
  await embeddings
    .getByRole("button", { name: "Download & load", exact: true })
    .click();
  await expect.poll(() => requests.length).toBeGreaterThan(0);
  await expect(
    local.getByRole("button", { name: "Download & load", exact: true }).first(),
  ).toBeEnabled();
  await expect(embeddings).toContainText("Not fully downloaded");
  await expect(
    local.getByRole("button", { name: "Compare on this device", exact: true }),
  ).toBeDisabled();
});

test("390px dock stays centered and contained, retains focus and closes back to its opener", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await seed(page);
  await openDock(page);
  for (const tab of ["Entities", "On-device tools", "Task desk"]) {
    await dock(page).getByRole("button", { name: tab, exact: true }).click();
    const box = await dock(page).boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(15);
    expect(box!.x + box!.width).toBeLessThanOrEqual(375);
    expect(box!.y).toBeGreaterThanOrEqual(0);
    expect(box!.y + box!.height).toBeLessThanOrEqual(845);
    expect(Math.abs(box!.x + box!.width / 2 - 195)).toBeLessThanOrEqual(2);
    expect(Math.abs(box!.y + box!.height / 2 - 422)).toBeLessThanOrEqual(2);
  }
  await capture(page, info, "06-narrow-centered-local-tools");
  await dock(page).getByRole("button", { name: "Close", exact: true }).focus();
  await page.keyboard.press("Tab");
  expect(
    await page.evaluate(
      () => !!document.activeElement?.closest("dialog[open]"),
    ),
  ).toBe(true);
  await page.keyboard.press("Escape");
  await expect(dock(page)).not.toBeVisible();
  await info.attach("Focus after Escape", {
    body: JSON.stringify(
      await page.evaluate(() => ({
        tag: document.activeElement?.tagName,
        text: document.activeElement?.textContent?.slice(0, 100),
        className: document.activeElement?.className,
      })),
    ),
    contentType: "application/json",
  });
  await expect
    .poll(() =>
      page.evaluate(() => {
        const active = document.activeElement;
        return (
          !!active &&
          (active.matches(".ProseMirror") ||
            (active instanceof HTMLButtonElement &&
              active.textContent?.trim().startsWith("More")))
        );
      }),
    )
    .toBe(true);
  await openDock(page);
  await close(page);
  await expect
    .poll(() =>
      page.evaluate(() => {
        const active = document.activeElement;
        return (
          !!active &&
          (active.matches(".ProseMirror") ||
            (active instanceof HTMLButtonElement &&
              active.textContent?.trim().startsWith("More")))
        );
      }),
    )
    .toBe(true);
});
