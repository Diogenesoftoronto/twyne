import { expect, test, type Page } from "@playwright/test";
import { startFakeSyncServer } from "./helpers/fake-sync-server";

/**
 * Regression for 2026-12-09: signing in on another device with remote changes
 * opened a blocking review sheet (showModal) on every page, because a sync
 * conflict held the folio and asked the writer in a modal. Sync must settle
 * without any dialog: both copies go to Version History, the server copy is
 * installed, and nothing is held back.
 */

const now = Date.now();
const FOLIOS = [
  {
    id: "remote-only",
    name: "Remote only",
    type: "draft",
    createdAt: now,
    updatedAt: now,
  },
  {
    id: "both-changed",
    name: "Both changed",
    type: "draft",
    createdAt: now,
    updatedAt: now,
  },
];

async function stubAuth(page: Page) {
  await page.route(/\/api\/auth\//, (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
}

async function openModals(page: Page) {
  return page.evaluate(() => ({
    dialogs: document.querySelectorAll("dialog[open]").length,
    modals: [...document.querySelectorAll("[aria-modal='true']")].filter(
      (el) => el.getClientRects().length > 0,
    ).length,
  }));
}

test("signing in on a new device with remote changes opens no dialog on any page", async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
  });
  const server = await startFakeSyncServer(context);
  server.seedRemote({
    folios: FOLIOS,
    folioContent: [
      {
        folioId: "remote-only",
        html: "<p>Remote paragraph alpha.</p>",
        updatedAt: now,
        revision: 3,
      },
      {
        folioId: "both-changed",
        html: "<p>Remote paragraph beta, newer.</p>",
        updatedAt: now,
        revision: 2,
      },
    ],
  });

  // This device already holds an edited copy of one piece, based on an older
  // server revision: the exact shape that used to open the blocking sheet.
  const seed = await context.newPage();
  await stubAuth(seed);
  await seed.route("**/__sync-seed", (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html>Seed" }),
  );
  await seed.goto("/__sync-seed");
  await seed.evaluate(async (folios) => {
    const idb = await import(/* @vite-ignore */ "/src/utils/idb.ts");
    await idb.saveFoliosToIdb([folios[1]]);
    await idb.saveFolioContentToIdb(
      "both-changed",
      "<p>Local paragraph beta, edited here.</p>",
    );
    await idb.acknowledgeFolioContentInIdb(
      "both-changed",
      1,
      "hash-of-an-older-copy",
    );
    await idb.saveActiveFolioIdToIdb("both-changed");
  }, FOLIOS);
  await seed.close();

  for (const path of ["/", "/library/", "/editor/"]) {
    const page = await context.newPage();
    await stubAuth(page);
    await page.goto(path);
    await page.waitForLoadState("load");
    await page.waitForTimeout(2_000);
    await server.attach(page);
    await expect
      .poll(
        () =>
          page.evaluate(
            () =>
              (
                window as unknown as { __syncStatus?: () => { kind: string } }
              ).__syncStatus?.().kind ?? "none",
          ),
        { timeout: 60_000 },
      )
      .toBe("synced");
    await page.waitForTimeout(3_000);
    expect(await openModals(page), `modal on ${path}`).toEqual({
      dialogs: 0,
      modals: 0,
    });
    await page.screenshot({
      path: test.info().outputPath(`new-device${path.replace(/\//g, "_")}.png`),
    });
    await page.close();
  }

  // Nothing was lost: the server copy is installed and this device's copy is
  // in Version History. Nothing is held back from sync.
  const check = await context.newPage();
  await stubAuth(check);
  await check.goto("/__sync-seed");
  const state = await check.evaluate(async () => {
    const idb = await import(/* @vite-ignore */ "/src/utils/idb.ts");
    const history = await import(
      /* @vite-ignore */ "/src/utils/revision-history.ts"
    );
    const content = await idb.loadFolioContentSnapshotFromIdb("both-changed");
    const list = await history.loadRevisionHistory("both-changed");
    const held = (await idb.loadMetaFromIdb("sync-conflicts")) ?? [];
    return {
      installed: content?.html.includes("Remote paragraph beta") ?? false,
      localKept: JSON.stringify(list ?? []).includes("Local paragraph beta"),
      held: Array.isArray(held) ? held.length : -1,
    };
  });
  expect(state).toEqual({ installed: true, localKept: true, held: 0 });
  await context.close();
});
