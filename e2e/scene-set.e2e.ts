import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { openWorks, type OpenWorks } from "../tests/atlas/server";
import { GOOD_KEY, POOR_KEY } from "../tests/atlas/works";
import {
  answerWith,
  caretIn,
  enter,
  line,
  manuscript,
  openSet,
  room,
  seedSet,
  signIn,
  staged,
} from "./fixtures/scene-set";

const button = (page: Page, name: string | RegExp) =>
  room(page).getByRole("button", { name });
const disagreeing = (page: Page) => button(page, /things? disagrees?$/);
async function leave(page: Page) {
  await button(page, "Back to the manuscript").click();
  await expect(room(page)).toBeHidden();
}

async function capture(page: Page, info: TestInfo, name: string) {
  const path = info.outputPath(`${name}.png`);
  await page.screenshot({ path, animations: "disabled" });
  await info.attach(name, { path, contentType: "image/png" });
}

/** The app's own typefaces, fetched whichever page is open. */
const TYPEFACES = /^fonts\.(googleapis|gstatic)\.com$/;

/** Anything else asked of an address that is not this machine. */
function outside(page: Page): string[] {
  const asked: string[] = [];
  page.on("request", (request) => {
    const { hostname, protocol } = new URL(request.url());
    if (
      protocol.startsWith("http") &&
      !/^(127\.|localhost)/.test(hostname) &&
      !TYPEFACES.test(hostname)
    )
      asked.push(request.url());
  });
  return asked;
}

test("a place is drawn from the words, and what they and the plan disagree about is shown and left alone", async ({
  page,
}, info) => {
  const asked = outside(page);
  await seedSet(page);
  const original = await manuscript(page).innerText();
  await caretIn(page, "He saw her hand");
  await staged(page);

  await line(page, "He saw her hand").click();
  await expect(disagreeing(page)).toBeVisible();
  await line(page, "From there she could not").click();
  const dispute = page.locator(".set-dispute").first();
  await expect(dispute).toContainText("The page");
  await expect(dispute).toContainText("she could not see the clock");
  await expect(dispute).toContainText("The plan");
  await expect(dispute).toContainText("in plain sight");
  await capture(page, info, "01-words-against-the-plan");

  const before = await disagreeing(page).innerText();
  await dispute.getByRole("button", { name: "Leave it" }).click();
  await expect(disagreeing(page)).not.toHaveText(before);
  await line(page, "Mara stood at the door").click();
  await page.keyboard.press("Control+z");
  await expect(disagreeing(page)).toHaveText(before);

  await leave(page);
  expect(await manuscript(page).innerText()).toBe(original);
  expect(asked).toEqual([]);

  await enter(page);
  await openSet(page);
  await expect(disagreeing(page)).toHaveText(before);
  await expect(page.locator(".set-grip--person")).toHaveCount(2);
});

test("Shift F8 lays the set beside the sentence, and writing on lets go of it", async ({
  page,
}, info) => {
  await seedSet(page);
  await staged(page);
  await leave(page);

  await caretIn(page, "From there she could not");
  await page.keyboard.press("Shift+F8");
  const slip = page.locator(".set-line-slip");
  await expect(slip).toBeVisible();
  await expect(slip).toContainText("Mara");
  await expect(slip).toContainText("in plain sight");
  await capture(page, info, "02-slip-beside-the-line");

  await page.mouse.move(4, 4);
  await page.keyboard.type("Still ");
  await expect(slip).toBeHidden();
  await expect(manuscript(page)).toContainText("Still ");
});

test("what a scene gives each sense, an idea kept apart from it, and a quiet run", async ({
  page,
}, info) => {
  await seedSet(page);
  const original = await manuscript(page).innerText();
  await staged(page);
  await page.getByRole("button", { name: /^Sound: 2 on the page/ }).click();
  await expect(page.locator(".set-given")).toHaveText(["ticked", "quietly"]);
  await page
    .getByPlaceholder("an idea of your own")
    .fill("a gull walking on the roof");
  await page.keyboard.press("Enter");
  await expect(page.locator(".set-senses li")).toHaveCount(1);
  await capture(page, info, "03-senses-and-an-idea");

  await line(page, "It was ten past four").click();
  await button(page, "Run the scene").click();
  await expect(page.locator(".set-line[aria-current]")).toContainText(
    "Mara stood at the door",
    { timeout: 30_000 },
  );
  await button(page, "Stop here").click();

  await enter(page);
  await openSet(page);
  await page.getByRole("button", { name: /^Sound: 2 on the page/ }).click();
  await expect(page.locator(".set-senses li")).toContainText(
    "a gull walking on the roof",
  );
  expect(await manuscript(page).innerText()).toBe(original);
});

test("the plan can be worked with the keys alone", async ({ page }) => {
  await seedSet(page);
  await staged(page);
  const pillar = page.getByRole("button", { name: /^iron pillar, / });
  await pillar.focus();
  const at = () => pillar.evaluate((grip) => grip.getAttribute("style"));
  const before = await at();
  await page.keyboard.press("Shift+ArrowLeft");
  await expect.poll(at).not.toBe(before);
  await page.keyboard.press("Control+z");
  await expect.poll(at).toBe(before);
});

test("the room holds together at 390 px", async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await seedSet(page);
  await staged(page);
  await line(page, "From there she could not").click();
  await expect(page.locator(".set-dispute").first()).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  // Every name that is shown is whole.
  const cut = await page
    .locator(".set-name--on")
    .evaluateAll((names) =>
      names
        .filter((name) => name.getBoundingClientRect().right > innerWidth)
        .map((name) => name.textContent),
    );
  expect(cut).toEqual([]);
  await capture(page, info, "04-phone");
});

test.describe("Atlas on the writer's own key", () => {
  test.skip(
    !process.env.VITE_CONVEX_URL || !process.env.VITE_CONVEX_SITE_URL,
    "Needs addresses for a Convex deployment; nothing is asked of it.",
  );
  let atlas: OpenWorks;
  test.beforeEach(async ({ page }) => {
    atlas = await openWorks();
    await page.routeWebSocket(
      (url) => url.host === new URL(process.env.VITE_CONVEX_URL!).host,
      () => {},
    );
    await answerWith(page, atlas);
    await seedSet(page);
    await signIn(page);
    await staged(page);
    await button(page, "Look at it large, and walk about").click();
  });
  test.afterEach(() => atlas.close());

  const giveKey = async (page: Page, key: string) => {
    await page.getByLabel(/World Labs key/).fill(key);
    await button(page, "Keep it").click();
    await expect(room(page)).toContainText(`····${key.slice(-4)}`);
  };

  test("a view is painted through a reload, and charged once", async ({
    page,
  }, info) => {
    await button(page, "Paint this view…").click();
    expect(atlas.works.charged).toEqual([]);
    await giveKey(page, GOOD_KEY);
    expect(atlas.works.charged).toEqual([]);
    await capture(page, info, "05-docket");

    atlas.works.takes = 60_000;
    await button(page, "Send it").click();
    await expect(room(page)).toContainText("Painting the view");
    await expect.poll(() => atlas.works.charged.length).toBe(1);

    atlas.works.takes = 0;
    await enter(page);
    await signIn(page);
    await openSet(page);
    await button(page, /The view is painted/).click({ timeout: 60_000 });
    await expect(page.locator(".set-view__under img")).toBeVisible();
    await capture(page, info, "06-painted");
    expect(atlas.works.charged.map(({ task }) => task)).toEqual([
      "atlasChisel",
    ]);
  });

  test("an account without credit holds the job up, and it goes on as the same one", async ({
    page,
  }, info) => {
    await button(page, "Paint this view…").click();
    await giveKey(page, POOR_KEY);
    await button(page, "Send it").click();
    await expect(room(page)).toContainText("has no credit for this");
    expect(atlas.works.charged).toEqual([]);
    await capture(page, info, "07-no-credit");

    await button(page, "The drawing").click();
    await button(page, /World Labs key/).click();
    await button(page, "use another").click();
    await giveKey(page, GOOD_KEY);
    await button(page, "Done").click();
    await page.locator(".set-tile--job").click();
    await button(page, "Go on with it").click();
    await expect(page.locator(".set-view__under img")).toBeVisible({
      timeout: 60_000,
    });
    expect(atlas.works.charged).toHaveLength(1);
  });
});
