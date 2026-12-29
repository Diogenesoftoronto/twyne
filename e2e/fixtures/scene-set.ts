import { expect, type Page } from "@playwright/test";
import type { JSONValue } from "convex/values";
import type { Kind, OpenWorks } from "../../tests/atlas/server";

const paragraphs = (...lines: string[]) =>
  lines.map((line) => `<p>${line}</p>`).join("");

/** A fictional scene with a pillar in it, and the same place after a fire. */
export const SCENE = [
  "<h1>The Last Boat</h1>",
  "<h2>The ferry office</h2>",
  paragraphs(
    "It was ten past four in the afternoon, late in October, and the ferry office smelled of wet wool and coal.",
    "Mara stood at the door with her coat still buttoned. Tomas sat behind the ticket counter, under the lamp, and did not look up.",
    "The stove ticked in the corner. Between the bench and the desk an iron pillar held up the ceiling, painted green to the height of a man.",
    "“You might have written,” he said.",
    "She crossed to the window and watched the water. Rain ran down the glass, and the last light lay along the floorboards.",
    "“I did write.” She put her hand on the desk, quietly, and slid the letter under the ledger.",
    "He saw her hand on the ledger. He said nothing about it.",
    "Mara went back to the door. From there she could not see the clock.",
  ),
  '<div data-role="scene-break" data-style="asterism"></div>',
  paragraphs(
    "The ferry office was open to the sky now. Somebody had dragged the bench out of the ashes and set it against the wall, and Tomas was sitting on it.",
    "Mara waited by the door that was no longer a door.",
  ),
].join("");

export const manuscript = (page: Page) => page.locator(".ProseMirror").first();
export const room = (page: Page) => page.locator(".working-rooms");
/** A sentence of the scene, on the page the room keeps beside the plan. */
export const line = (page: Page, words: string) =>
  page.locator(".set-page").getByText(words).first();

export async function enter(page: Page) {
  await page.goto("/editor/", { waitUntil: "domcontentloaded" });
  // Cold development hydration imports the editor before the test itself starts.
  await expect(manuscript(page)).toContainText("ferry office smelled", {
    timeout: 90_000,
  });
  await page.evaluate(() => document.fonts.ready);
  await expect(
    page.getByRole("button", { name: "The set", exact: true }).first(),
  ).toBeVisible({ timeout: 60_000 });
}

export async function seedSet(page: Page) {
  await page.route(/\/api\/auth\//, (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  await page.route("**/__scene-set-seed", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><title>Fictional scene</title>",
    }),
  );
  await page.goto("/__scene-set-seed");
  await page.evaluate(async (html) => {
    const path = "/src/utils/idb.ts";
    const db = await import(/* @vite-ignore */ path);
    const now = Date.now(),
      id = "offline-scene-set-fixture";
    await db.saveFoliosToIdb([
      {
        id,
        name: "The Last Boat",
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
  }, SCENE);
  await enter(page);
}

/** The caret among some words of the manuscript, as a click would leave it. */
export async function caretIn(page: Page, words: string) {
  await manuscript(page).evaluate((root, words) => {
    (root as HTMLElement).focus();
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const at = walker.currentNode.textContent!.indexOf(words);
      if (at < 0) continue;
      walker.currentNode.parentElement!.scrollIntoView({ block: "center" });
      getSelection()!.collapse(walker.currentNode, at + 2);
      return;
    }
    throw new Error(`Not in the manuscript: ${words}`);
  }, words);
}

export async function openSet(page: Page) {
  await page
    .getByRole("button", { name: "The set", exact: true })
    .first()
    .click();
  // The room comes with its first opening, and slowly on a busy machine.
  await expect(room(page)).toBeVisible({ timeout: 60_000 });
}

/** Four walls, everything the scene names set down, and both people on a mark. */
export async function staged(page: Page) {
  await openSet(page);
  await room(page).getByRole("button", { name: "Four walls" }).click();
  await room(page)
    .getByRole("button", { name: /^Set all/ })
    .click();
  for (const [name, words] of [
    ["Mara", "Mara stood at the door"],
    ["Tomas", "Tomas sat behind"],
  ]) {
    await line(page, words).click();
    await page
      .locator(".set-tray__slips button")
      .filter({ hasText: name })
      .first()
      .click();
    // Whoever is set down has the keys next.
    await expect(
      page.locator(".set-grip--person").and(page.getByLabel(`${name}, `)),
    ).toBeFocused();
  }
}

/** Twyne's own functions for Atlas, in the place of the page's Convex client. */
export async function answerWith(page: Page, atlas: OpenWorks) {
  await page.exposeFunction(
    "atlasCall",
    async (kind: Kind, name: string, args: string) => {
      try {
        const told = await atlas.call(
          kind,
          name,
          JSON.parse(args) as JSONValue,
        );
        return JSON.stringify({ told });
      } catch (error) {
        return JSON.stringify({ error: String(error).slice(0, 300) });
      }
    },
  );
}

/** A signed-in writer. No account and no server stand behind it. */
export async function signIn(page: Page) {
  await page.evaluate(async () => {
    const loaded = performance
      .getEntriesByType("resource")
      .map(({ name }) => name);
    const of = (file: string) => loaded.find((url) => url.includes(file))!;
    const { ConvexClient } = await import(
      /* @vite-ignore */ of("/convex_browser.js")
    );
    const { getFunctionName } = await import(
      /* @vite-ignore */ of("/convex_server.js")
    );
    const path = "/src/utils/auth-client.ts";
    const { authClient } = await import(/* @vite-ignore */ path);

    // Convex writes bytes as {$bytes: base64}; the rest of these calls is plain.
    const base64 = (value: ArrayBuffer) =>
      new Promise<string>((done) => {
        const reader = new FileReader();
        reader.onload = () => done(String(reader.result).split(",")[1]);
        reader.readAsDataURL(new Blob([value]));
      });
    const out = async (value: unknown): Promise<unknown> => {
      if (value instanceof ArrayBuffer) return { $bytes: await base64(value) };
      if (Array.isArray(value)) return Promise.all(value.map(out));
      if (!value || typeof value !== "object") return value;
      const parts = Object.entries(value).filter(
        ([, part]) => part !== undefined,
      );
      return Object.fromEntries(
        await Promise.all(
          parts.map(async ([name, part]) => [name, await out(part)] as const),
        ),
      );
    };
    const back = (value: unknown): unknown => {
      if (Array.isArray(value)) return value.map(back);
      if (!value || typeof value !== "object") return value;
      if ("$bytes" in value)
        return Uint8Array.from(atob(String(value.$bytes)), (c) =>
          c.charCodeAt(0),
        ).buffer;
      return Object.fromEntries(
        Object.entries(value).map(([name, part]) => [name, back(part)]),
      );
    };
    const scope = window as unknown as {
      atlasCall(kind: string, name: string, args: string): Promise<string>;
      letIn?: () => void;
    };
    ConvexClient.prototype.setAuth = (
      _: unknown,
      done: (signedIn: boolean) => void,
    ) => {
      scope.letIn = () => done(true);
    };
    ConvexClient.prototype.onUpdate = () => () => {};
    for (const kind of ["query", "mutation", "action"])
      ConvexClient.prototype[kind] = async (ref: unknown, args: unknown) => {
        const name = getFunctionName(ref);
        if (!name.startsWith("atlas:"))
          return name === "preferences:list"
            ? []
            : kind === "mutation"
              ? {}
              : null;
        const answer = JSON.parse(
          await scope.atlasCall(
            kind,
            name,
            JSON.stringify(await out(args ?? {})),
          ),
        );
        if (answer.error) throw new Error(answer.error);
        return back(answer.told);
      };
    authClient.useSession.set({
      ...authClient.useSession.get(),
      isPending: false,
      data: {
        user: {
          id: "atlas-writer",
          name: "A writer",
          email: "writer@example.test",
        },
        session: { id: "atlas-session" },
      },
    });
  });
  await page.waitForFunction(() => "letIn" in window);
  await page.evaluate(() =>
    (window as unknown as { letIn: () => void }).letIn(),
  );
}
