import { expect, test } from "@playwright/test";

test("team estimates and access requests use the same seat count", async ({
  page,
}) => {
  await page.goto("/pricing/#publishing-plans");
  const seats = page.getByRole("spinbutton", { name: "Seats" });
  const studio = page.getByRole("article", { name: "Studio" });
  const press = page.getByRole("article", { name: "Press" });
  await expect(studio).toContainText("$49/month for 1 seat");
  await seats.fill("4");
  await expect(studio).toContainText("$196/month for 4 seats");
  await expect(press).toContainText("$396/month for 4 seats");
  for (const plan of [studio, press]) {
    const href = await plan.getByRole("link").getAttribute("href");
    expect(new URL(href!).searchParams.get("body")).toContain(
      "Number of seats: 4",
    );
  }
  for (const invalid of ["", "0", "0.5"]) {
    await seats.fill(invalid);
    await expect(seats).toHaveAttribute("aria-invalid", "true");
    await expect(press).not.toContainText("$396/month");
  }
  await seats.fill("2");
  await expect(press).toContainText("$198/month for 2 seats");
  await page.setViewportSize({ width: 320, height: 720 });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320);
});

test("the copy chief's sample shows the edit and restores the original", async ({
  page,
}) => {
  await page.goto("/pricing/");
  const sample = page.getByRole("figure", { name: "Sample line edit" });
  const original = sample.getByText(
    "It was at dawn that the last ferry left.",
    { exact: true },
  );
  await expect(original).toBeVisible();
  await sample.getByRole("button", { name: "Try the shorter line" }).click();
  await expect(
    sample.getByText("The last ferry left at dawn.", { exact: true }),
  ).toBeVisible();
  await sample.getByRole("button", { name: "Show original" }).click();
  await expect(original).toBeVisible();
  await page.getByRole("link", { name: "Compare plans" }).click();
  await expect(page).toHaveURL(/#individual-plans$/);
});

test("a shared estimate reopens the same seats and carries the price into email", async ({
  page,
  context,
  baseURL,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/pricing/?seats=4&checkout=success#publishing-plans");
  const seats = page.getByRole("spinbutton", { name: "Seats" });
  await expect(seats).toHaveValue("4");
  await seats.fill("3");
  await page
    .getByRole("button", { name: "Copy link to this seat estimate" })
    .click();
  await expect(
    page.getByRole("button", { name: "Estimate link copied" }),
  ).toBeVisible();
  const shared = await page.evaluate(() => navigator.clipboard.readText());
  expect(shared).toBe(baseURL + "/pricing/?seats=3#publishing-plans");
  await page.goto(shared);
  await expect(seats).toHaveValue("3");
  const email = new URL(
    (await page
      .getByRole("link", { name: "Request Press access" })
      .getAttribute("href"))!,
  );
  expect(email.searchParams.get("body")).toContain(
    "US$297 before tax (US$99 per seat)",
  );
  await page.goto("/pricing/?seats=-4");
  await expect(seats).toHaveValue("1");
  await page.evaluate(() =>
    Object.defineProperty(navigator, "clipboard", { value: undefined }),
  );
  await page
    .getByRole("button", { name: "Copy link to this seat estimate" })
    .click();
  await expect(
    page.getByRole("textbox", { name: "Copy this estimate link" }),
  ).toHaveValue(baseURL + "/pricing/?seats=1#publishing-plans");
});
