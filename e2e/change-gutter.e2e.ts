import { expect, test, type Page } from "@playwright/test";
import { startFakeSyncServer } from "./helpers/fake-sync-server";

/**
 * Another device's newer copy arrives while the piece is open. The editor
 * marks the changes in its gutter (no dialog, nothing over the page), the
 * peek opens inline, and Keep / Restore / next-previous work.
 *
 * Synthetic text only.
 */

const SHOTS = process.env.TWYNE_SHOTS_DIR;
const now = Date.now();
const FOLIO = {
  id: "gutter-piece",
  name: "Gutter piece",
  type: "draft",
  createdAt: now,
  updatedAt: now,
};
const P = (t: string) => `<p>${t}</p>`;
const BEFORE = [
  "The lighthouse keeper counted the ships each evening.",
  "Fog rolled over the quiet harbour before dawn.",
  "Gulls argued over the nets on the pier.",
  "A bell rang twice from the old chapel.",
  "Nobody remembered who had planted the orchard.",
];
const AFTER = [
  "The lighthouse keeper counted the ships each evening.",
  "Fog rolled over the restless harbour long before dawn.",
  "Gulls argued over the nets on the pier.",
  "Nobody remembered who had planted the orchard.",
  "By noon the ferry had not come.",
];

async function stubAuth(page: Page) {
  await page.route(/\/api\/auth\//, (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
}

/** The editor remounts once after a synced reload; wait until it is the last. */
async function editorSettled(page: Page) {
  for (let i = 0; i < 20; i++) {
    const stable = await page.evaluate(async () => {
      const el = document.querySelector<HTMLElement>(".ProseMirror");
      if (!el) return false;
      el.dataset.settleProbe = "1";
      await new Promise((r) => setTimeout(r, 1500));
      return (
        document.querySelector<HTMLElement>(".ProseMirror")?.dataset
          .settleProbe === "1"
      );
    });
    if (stable) return;
  }
  throw new Error("editor kept remounting");
}

async function shot(page: Page, name: string) {
  const path = SHOTS
    ? `${SHOTS}/${name}.png`
    : test.info().outputPath(`${name}.png`);
  await page.screenshot({ path });
}

test("a newer copy shows as gutter marks with an inline peek, never a dialog", async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
  });
  const server = await startFakeSyncServer(context);
  const seed = await context.newPage();
  await stubAuth(seed);
  await seed.route("**/__sync-seed", (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html>Seed" }),
  );
  await seed.goto("/__sync-seed");
  await seed.evaluate(
    async ({ folio, html }) => {
      const idb = await import(/* @vite-ignore */ "/src/utils/idb.ts");
      await idb.saveFoliosToIdb([folio]);
      await idb.saveFolioContentToIdb(folio.id, html);
      await idb.saveActiveFolioIdToIdb(folio.id);
      await idb.saveMetaToIdb("signin-toast-dismissed", true);
      await idb.saveMetaToIdb("live-review-enabled", false);
      localStorage.setItem(
        "twyne:editor:view:v1",
        JSON.stringify({ zenMode: false, compositorOpen: false }),
      );
    },
    { folio: FOLIO, html: BEFORE.map(P).join("") },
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
  await page.waitForTimeout(1_000);

  // Another device pushes a newer copy of the open piece.
  server.seedRemote({
    folios: [FOLIO],
    folioContent: [
      {
        folioId: FOLIO.id,
        html: AFTER.map(P).join(""),
        updatedAt: Date.now(),
        revision: 50,
      },
    ],
  });

  await expect(manuscript).toContainText("restless harbour", {
    timeout: 30_000,
  });
  const status = page.locator(".tw-chg-status");
  await expect(status).toContainText(
    "3 changes since this device last synced",
    { timeout: 15_000 },
  );
  await expect(page.locator(".ProseMirror > .tw-chg")).toHaveCount(2);
  await expect(page.locator(".tw-chg-wedge")).toHaveCount(1);
  await expect(page.locator(".tw-chg-word").first()).toContainText("restless");
  await editorSettled(page);
  await expect(status).toContainText("3 changes since this device last synced");
  // Nothing opened by itself, nothing over the page.
  await expect(page.locator("dialog[open], [aria-modal='true']")).toHaveCount(
    0,
  );
  await expect(page.locator(".tw-chg-peek")).toHaveCount(0);
  await shot(page, "01-gutter-markers");

  // Click the margin bar of the changed passage: the peek opens in the text.
  const changed = page.locator(".ProseMirror > .tw-chg--modified");
  const box = (await changed.boundingBox())!;
  await page.mouse.click(box.x - 17, box.y + box.height / 2);
  const peek = page.locator(".ProseMirror .tw-chg-peek");
  await expect(peek).toBeVisible();
  await expect(peek.locator("del")).toContainText("quiet");
  await expect(peek.locator("ins").first()).toContainText("restless");
  await expect(page.locator("dialog[open], [aria-modal='true']")).toHaveCount(
    0,
  );
  await shot(page, "02-inline-peek");

  // Next goes to the removed passage; Restore previous puts it back.
  await peek.getByRole("button", { name: "Next change" }).click();
  await expect(peek).toHaveClass(/tw-chg-peek--removed/);
  await expect(peek.locator("del")).toContainText("bell rang twice");
  const pushesBefore = server.pushes;
  await peek.getByRole("button", { name: "Restore previous" }).click();
  await expect(manuscript).toContainText(
    "A bell rang twice from the old chapel.",
  );
  await expect(status).toContainText("2 changes");
  // The restore is an ordinary edit: it saves and syncs like typing.
  await expect
    .poll(() => server.pushes, { timeout: 20_000 })
    .toBeGreaterThan(pushesBefore);

  // Status-strip navigation, then Keep this on the added ending.
  await status.getByRole("button", { name: /Next change/ }).click();
  await expect(peek).toBeVisible();
  const kind = await peek.getAttribute("class");
  await peek.getByRole("button", { name: "Keep this" }).click();
  await expect(status).toContainText("1 change since");
  await shot(page, "03-status-strip");
  expect(kind).toMatch(/tw-chg-peek--(added|modified)/);

  // Keep all clears the marks; the text keeps every choice.
  await status.getByRole("button", { name: "Keep all changes" }).click();
  await expect(
    page.locator(".tw-chg, .tw-chg-status, .tw-chg-peek"),
  ).toHaveCount(0);
  await expect(manuscript).toContainText("By noon the ferry had not come.");
  await expect(manuscript).toContainText(
    "A bell rang twice from the old chapel.",
  );

  // Version History shows the same changes in its side panel, word by word.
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
  const wordDiff = page.getByTestId("version-word-diff").first();
  await expect(wordDiff).toBeVisible({ timeout: 20_000 });
  await expect(wordDiff.locator("ins").first()).toBeVisible();
  await expect(page.locator("dialog[open], [aria-modal='true']")).toHaveCount(
    0,
  );
  await wordDiff.scrollIntoViewIfNeeded();
  await shot(page, "04-version-history-side-panel");
  await context.close();
});
