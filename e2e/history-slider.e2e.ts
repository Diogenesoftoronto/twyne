import { expect, test, type Page } from "@playwright/test";
import { startFakeSyncServer } from "./helpers/fake-sync-server";

/**
 * The history slider: scrub through saved versions (this device's snapshots
 * and the server's history), preview each in place read-only with track-
 * changes marks, bring back one passage, or restore a whole version after
 * snapshotting the current copy. Never a dialog.
 *
 * Synthetic text only.
 */

const SHOTS = process.env.TWYNE_SHOTS_DIR;
const DAY = 24 * 60 * 60 * 1000;
const now = Date.now();
const FOLIO = {
  id: "slider-piece",
  name: "Slider piece",
  type: "draft",
  createdAt: now - 5 * DAY,
  updatedAt: now,
};
const P = (t: string) => `<p>${t}</p>`;
const CURRENT = [
  "The orchard wall leaned toward the road.",
  "Bees worked the clover until dusk.",
  "A cart passed with a load of slate.",
  "The miller's dog slept in the sun.",
];
/** On the server, written from an iPad yesterday. */
const YESTERDAY = [
  "The orchard wall leaned toward the road.",
  "Bees worked the white clover until dusk.",
  "A cart passed with a load of slate.",
  "Rain was promised for the evening.",
];
/** A snapshot on this device, three days ago. */
const EARLIER = [
  "The orchard wall stood straight.",
  "Bees worked the clover.",
  "The miller's dog slept in the sun.",
];
const NO_DIALOG = "dialog[open], [aria-modal='true']";

async function stubAuth(page: Page) {
  await page.route(/\/api\/auth\//, (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
}

/** The document's own text: the page minus track-changes widgets. */
function docText(page: Page) {
  return page.evaluate(() => {
    const clone = document
      .querySelector(".ProseMirror")!
      .cloneNode(true) as HTMLElement;
    clone
      .querySelectorAll(".tw-chg-was, .tw-chg-removed")
      .forEach((el) => el.remove());
    return [...clone.querySelectorAll("p")].map((p) => p.textContent).join("|");
  });
}

async function shot(page: Page, name: string) {
  const path = SHOTS
    ? `${SHOTS}/${name}.png`
    : test.info().outputPath(`${name}.png`);
  await page.screenshot({ path });
}

test("scrub saved versions, bring back one passage, restore a whole version", async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  const server = await startFakeSyncServer(context);
  server.seedHistory([
    {
      folioId: FOLIO.id,
      html: YESTERDAY.map(P).join(""),
      savedAt: now - DAY,
      revision: 3,
      deviceLabel: "iPad",
    },
  ]);
  const seed = await context.newPage();
  await stubAuth(seed);
  await seed.route("**/__sync-seed", (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html>Seed" }),
  );
  await seed.goto("/__sync-seed");
  await seed.evaluate(
    async ({ folio, html, earlier, at }) => {
      const idb = await import(/* @vite-ignore */ "/src/utils/idb.ts");
      const revisions = await import(
        /* @vite-ignore */ "/src/utils/revision-history.ts"
      );
      await idb.saveFoliosToIdb([folio]);
      await idb.saveFolioContentToIdb(folio.id, html);
      await idb.saveActiveFolioIdToIdb(folio.id);
      await idb.saveMetaToIdb("signin-toast-dismissed", true);
      await idb.saveMetaToIdb("live-review-enabled", false);
      await revisions.createRevisionSnapshot({
        folioId: folio.id,
        html: earlier,
        label: "Morning draft",
        source: "manual",
        now: at,
        force: true,
      });
      localStorage.setItem(
        "twyne:editor:view:v1",
        JSON.stringify({ zenMode: false, compositorOpen: false }),
      );
    },
    {
      folio: FOLIO,
      html: CURRENT.map(P).join(""),
      earlier: EARLIER.map(P).join(""),
      at: now - 3 * DAY,
    },
  );
  await seed.close();

  const page = await context.newPage();
  await stubAuth(page);
  await page.goto("/editor/");
  const manuscript = page.locator(".ProseMirror");
  await expect(manuscript).toHaveAttribute("contenteditable", "true", {
    timeout: 90_000,
  });
  await server.attach(page);
  await expect
    .poll(
      () =>
        page.evaluate(
          () =>
            (
              window as unknown as { __syncStatus: () => { kind: string } }
            ).__syncStatus().kind,
        ),
      { timeout: 60_000 },
    )
    .toBe("synced");

  // Never on by default, never opens by itself.
  await page.waitForTimeout(1_000);
  await expect(page.locator(".tw-hist")).toHaveCount(0);

  // Turn it on from Version History.
  await page.getByRole("button", { name: "Toggle compositor" }).first().click();
  const open = page.getByRole("button", { name: "Open version history" });
  if (!(await open.isVisible().catch(() => false)))
    await page
      .locator(
        '[data-compositor-tab="review"], [role="tab"]:has-text("Review")',
      )
      .first()
      .click();
  await open.click();
  await page
    .getByRole("button", { name: /History: scrub through saved versions/ })
    .click();
  const bar = page.locator(".tw-hist");
  await expect(bar).toBeVisible();
  const range = bar.locator("input[type=range]");
  // Two saved versions (one per source) plus "Now".
  await expect(range).toHaveAttribute("max", "2", { timeout: 20_000 });
  await expect(range).toHaveAttribute("aria-valuetext", /Now/);
  await expect(bar.locator(".tw-hist__ends")).toContainText("Now");
  // Close the side panel: the margin notes need a wide editor.
  await page
    .getByRole("button", { name: "Toggle the editorial board panel" })
    .first()
    .click();
  await expect(page.getByText("The Editorial Board")).toBeHidden();

  // Keyboard: one step back is yesterday's copy from the iPad.
  await range.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(range).toHaveAttribute("aria-valuetext", /iPad/);
  await expect(manuscript).toHaveAttribute("contenteditable", "false", {
    timeout: 15_000,
  });
  await expect(bar.locator(".tw-hist__status")).toContainText("2 differences");
  // That version's words show green; words it lacks are struck.
  await expect(manuscript.locator("ins.tw-chg-ins").first()).toHaveText(
    "white",
  );
  const notes = page.locator(".tw-chg-note");
  await expect(notes).toHaveCount(2);
  await expect(
    notes.first().getByRole("button", { name: /Bring back/ }),
  ).toBeVisible();
  await expect(page.locator(NO_DIALOG)).toHaveCount(0);
  await page.mouse.move(5, 5);
  await shot(page, "07-history-slider");

  // Bring back one passage from that version.
  await notes
    .first()
    .getByRole("button", { name: /Bring back/ })
    .click();
  await expect
    .poll(() => docText(page))
    .toContain("Bees worked the white clover until dusk.");
  expect(await docText(page)).toContain("The miller's dog slept in the sun.");
  await expect(notes).toHaveCount(1);

  // Back to the earliest snapshot, then restore all of it.
  await range.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(range).toHaveAttribute("aria-valuetext", /This device/);
  await expect(bar.locator(".tw-hist__status")).toContainText(
    /\d+ differences?/,
    {
      timeout: 15_000,
    },
  );
  await page.mouse.move(5, 5);
  await shot(page, "08-history-slider-earliest");
  await bar.getByRole("button", { name: "Restore this version" }).click();
  await expect(bar).toHaveCount(0);
  await expect(manuscript).toHaveAttribute("contenteditable", "true");
  for (const line of EARLIER) await expect(manuscript).toContainText(line);
  await expect(manuscript).not.toContainText("A cart passed");
  await expect(page.locator(".tw-chg-del, .tw-chg-ins")).toHaveCount(0);
  // The copy it replaced went to Version History first.
  const labels = await page.evaluate(async (folioId) => {
    const revisions = await import(
      /* @vite-ignore */ "/src/utils/revision-history.ts"
    );
    return (await revisions.loadRevisionHistory(folioId)).map(
      (r: { label: string; html: string }) => ({
        label: r.label,
        html: r.html,
      }),
    );
  }, FOLIO.id);
  const before = labels.find((r) => r.label.startsWith("Before restoring"));
  expect(before?.html).toContain("Bees worked the white clover until dusk.");
  // An ordinary edit: undo brings the current text back.
  await manuscript.locator("p").first().click();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(manuscript).toContainText("A cart passed with a load of slate.");
  await expect(page.locator(NO_DIALOG)).toHaveCount(0);
  await context.close();
});
