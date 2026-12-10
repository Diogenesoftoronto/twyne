import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import {
  startFakeSyncServer,
  type FakeSyncServer,
} from "./helpers/fake-sync-server";

/**
 * Another device's newer copy arrives while the piece is open. The editor
 * shows the changes in the text, like suggesting mode: removed words struck
 * through, new words highlighted. A chip on hover keeps or undoes a change;
 * on a wide editor each change also gets a note in the margin. Nothing is a
 * dialog, and the struck-through words never reach a copy, a count or an
 * export.
 *
 * Synthetic text only.
 */

const SHOTS = process.env.TWYNE_SHOTS_DIR;
const now = Date.now();
const FOLIO = {
  id: "track-piece",
  name: "Track piece",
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
const NO_DIALOG = "dialog[open], [aria-modal='true']";

async function stubAuth(page: Page) {
  await page.route(/\/api\/auth\//, (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
}

async function shot(page: Page, name: string) {
  const path = SHOTS
    ? `${SHOTS}/${name}.png`
    : test.info().outputPath(`${name}.png`);
  await page.screenshot({ path });
}

interface Session {
  context: BrowserContext;
  page: Page;
  server: FakeSyncServer;
}

/** Open the piece, sync, then have "an iPad" push the newer copy. */
async function openWithIncoming(
  browser: Browser,
  viewport: { width: number; height: number },
  theme?: string,
): Promise<Session> {
  const context = await browser.newContext({
    viewport,
    permissions: ["clipboard-read", "clipboard-write"],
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
  if (theme)
    await page.evaluate(
      (t) => document.documentElement.setAttribute("data-theme", t),
      theme,
    );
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
  // The full editor (not the fast-boot draft sheet) is up once track
  // changes is attached. Mark that instance: a remount after the sync
  // would lose the mark.
  await page.waitForFunction(
    () => !!document.getElementById("tw-track-changes-styles"),
    undefined,
    { timeout: 60_000 },
  );
  await page.evaluate(() => {
    document.querySelector<HTMLElement>(".ProseMirror")!.dataset.probe = "1";
  });

  server.seedRemote({
    folios: [FOLIO],
    folioContent: [
      {
        folioId: FOLIO.id,
        html: AFTER.map(P).join(""),
        updatedAt: Date.now() - 5 * 60_000,
        revision: 50,
        deviceLabel: "iPad",
      },
    ],
  });
  await expect(manuscript).toContainText("restless harbour", {
    timeout: 30_000,
  });
  await expect(page.locator(".tw-chg-status")).toContainText(
    "3 changes since this device last synced",
    { timeout: 15_000 },
  );
  return { context, page, server };
}

test("wide: changes show in the text with margin notes, never a dialog, never copied", async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const { context, page } = await openWithIncoming(browser, {
    width: 1440,
    height: 900,
  });
  const manuscript = page.locator(".ProseMirror");

  // Suggesting-mode marks, in the text.
  await expect(manuscript.locator(".tw-chg-del").first()).toHaveText("quiet");
  await expect(manuscript.locator(".tw-chg-ins").first()).toHaveText(
    "restless",
  );
  await expect(manuscript.locator(".tw-chg-removed del")).toHaveText(
    "A bell rang twice from the old chapel.",
  );
  await expect(manuscript.locator(".tw-chg-block--ins")).toHaveText(
    "By noon the ferry had not come.",
  );

  // Margin notes, one per change, labelled with the device.
  const notes = page.locator(".tw-chg-note");
  await expect(notes).toHaveCount(3);
  await expect(notes.nth(0)).toContainText("Changed on iPad");
  await expect(notes.nth(0)).toContainText("was “");
  await expect(notes.nth(0)).toContainText("quiet");
  await expect(notes.nth(1)).toContainText("Removed");
  await expect(
    notes.nth(1).getByRole("button", { name: /Bring back/ }),
  ).toBeVisible();
  await expect(notes.nth(2)).toContainText("Added on iPad");
  // Notes never overlap.
  const boxes = await notes.evaluateAll((els) =>
    els.map((el) => el.getBoundingClientRect().toJSON() as DOMRect),
  );
  for (let i = 1; i < boxes.length; i++)
    expect(boxes[i]!.top).toBeGreaterThanOrEqual(boxes[i - 1]!.bottom);
  // Notes sit beside the text, not over it.
  const text = (await manuscript.locator("p").first().boundingBox())!;
  expect(boxes[0]!.left).toBeGreaterThanOrEqual(text.x + text.width);

  await expect(page.locator(NO_DIALOG)).toHaveCount(0);
  await page.mouse.move(5, 5);
  await shot(page, "01-wide-margin-notes");

  // Hovering a change lights its note and shows the caption chip.
  await manuscript.locator(".tw-chg-ins").first().hover();
  await expect(notes.nth(0)).toHaveClass(/is-hovered/);
  const chip = page.locator(".tw-chg-chip");
  await expect(chip).toBeVisible();
  await expect(chip).toContainText("From iPad · 5m ago");
  // Wide: the buttons live in the note, the chip is a caption.
  await expect(chip.getByRole("button")).toHaveCount(0);
  await page.waitForTimeout(300);
  await shot(page, "02-wide-hover");
  // And the reverse: hovering a note lights its change.
  await notes.nth(2).hover();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          getComputedStyle(
            document.querySelector(".ProseMirror .tw-chg-block--ins")!,
          ).boxShadow,
      ),
    )
    .not.toBe("none");

  // Struck-through words are decoration only: not copied...
  await manuscript.locator("p").first().click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("ControlOrMeta+c");
  const clip = await page.evaluate(async () => {
    const items = await navigator.clipboard.read();
    let html = "";
    for (const item of items)
      if (item.types.includes("text/html"))
        html = await (await item.getType("text/html")).text();
    return { text: await navigator.clipboard.readText(), html };
  });
  expect(clip.text).toContain("restless harbour");
  expect(clip.text).not.toContain("quiet");
  expect(clip.text).not.toContain("bell rang twice");
  expect(clip.html).not.toContain("quiet");
  expect(clip.html).not.toContain("tw-chg");
  // ...not exported...
  const exported = await page.evaluate(async (folioId) => {
    const mod = await import(/* @vite-ignore */ "/src/utils/folio-export.ts");
    const payload = await mod.buildFolioExportPayload({
      folioId,
      folioName: "Track piece",
    });
    return payload.html as string;
  }, FOLIO.id);
  expect(exported).toContain("restless harbour");
  expect(exported).not.toContain("quiet");
  expect(exported).not.toContain("bell rang twice");
  expect(exported).not.toContain("tw-chg");
  // ...and not counted.
  const words = AFTER.join(" ").split(/\s+/).length;
  await expect(page.getByText(`${words} words`, { exact: true })).toBeVisible();

  // The editor was not remounted after the synced reload, and typing right
  // after it is kept.
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(" Typed right after the sync.");
  await page.waitForTimeout(3_000);
  await expect(manuscript).toHaveAttribute("data-probe", "1");
  await expect(manuscript).toContainText("Typed right after the sync.");

  // Keep from a note clears that change; Bring back restores a paragraph.
  await notes
    .filter({ hasText: "Removed" })
    .getByRole("button", { name: /Bring back/ })
    .click();
  await expect(manuscript).toContainText(
    "A bell rang twice from the old chapel.",
  );
  await expect(manuscript.locator(".tw-chg-removed")).toHaveCount(0);
  await expect(page.locator(".tw-chg-status")).toContainText("2 changes");
  await expect(page.locator(NO_DIALOG)).toHaveCount(0);
  await context.close();
});

test("narrow: no notes, the chip keeps and undoes, keyboard reaches it", async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const { context, page, server } = await openWithIncoming(browser, {
    width: 820,
    height: 1000,
  });
  const manuscript = page.locator(".ProseMirror");
  await expect(manuscript.locator(".tw-chg-del").first()).toHaveText("quiet");
  // No margin notes on a narrow editor.
  await expect(page.locator(".tw-chg-note:visible")).toHaveCount(0);

  // Hover: the chip has the buttons.
  await manuscript.locator(".tw-chg-ins").first().hover();
  const chip = page.locator(".tw-chg-chip");
  await expect(chip).toBeVisible();
  await expect(chip).toContainText("From iPad");
  await expect(
    chip.getByRole("button", { name: "Undo this change" }),
  ).toBeVisible();
  await expect(page.locator(NO_DIALOG)).toHaveCount(0);
  await shot(page, "03-narrow-chip");

  // Undo restores the previous words as an ordinary edit that syncs.
  const pushesBefore = server.pushes;
  await chip.getByRole("button", { name: "Undo this change" }).click();
  await expect(manuscript).toContainText(
    "Fog rolled over the quiet harbour before dawn.",
  );
  await expect(manuscript.locator(".tw-chg-ins")).toHaveCount(0);
  await expect(page.locator(".tw-chg-status")).toContainText("2 changes");
  await expect
    .poll(() => server.pushes, { timeout: 20_000 })
    .toBeGreaterThan(pushesBefore);
  // And it undoes like typing.
  await manuscript.locator("p").first().click();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(manuscript).toContainText("restless harbour");
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect(manuscript).toContainText("quiet harbour");

  // The removed paragraph stands struck through in place.
  const removed = manuscript.locator(".tw-chg-removed");
  await removed.scrollIntoViewIfNeeded();
  await removed.hover();
  await expect(chip).toBeVisible();
  await page.waitForTimeout(300);
  await shot(page, "04-removed-paragraph");

  // Keyboard: Alt+F5 moves to a change and focuses its chip; Enter keeps.
  await page.mouse.move(2, 2);
  await manuscript.locator("p").first().click();
  await page.keyboard.press("Alt+F5");
  await expect(chip).toBeVisible();
  await expect(chip.getByRole("button").first()).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator(".tw-chg-status")).toContainText("1 change since");
  await page.keyboard.press("Escape");

  // Keep all clears every mark; the text keeps every choice.
  await page
    .locator(".tw-chg-status")
    .getByRole("button", { name: "Keep all changes" })
    .click();
  await expect(
    page.locator(".tw-chg-del, .tw-chg-ins, .tw-chg-status, .tw-chg-removed"),
  ).toHaveCount(0);
  await expect(page.locator(NO_DIALOG)).toHaveCount(0);
  await context.close();
});

test("dark: the same marks read on the Nightpress page", async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const { context, page } = await openWithIncoming(
    browser,
    { width: 1440, height: 900 },
    "nightpress",
  );
  await expect(page.locator(".tw-chg-note")).toHaveCount(3);
  await page.mouse.move(5, 5);
  await shot(page, "05-dark-mode");
  await context.close();
});

test("Version History shows the word diff in the same colours", async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const { context, page } = await openWithIncoming(browser, {
    width: 1440,
    height: 900,
  });
  await page
    .locator(".tw-chg-status")
    .getByRole("button", { name: "Keep all changes" })
    .click();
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
  await expect(wordDiff.locator("ins.tw-track-ins").first()).toBeVisible();
  await expect(wordDiff.locator("del.tw-track-del").first()).toBeVisible();
  await expect(page.locator(NO_DIALOG)).toHaveCount(0);
  await wordDiff.scrollIntoViewIfNeeded();
  await shot(page, "06-version-history");
  await context.close();
});
