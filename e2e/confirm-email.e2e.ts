import { expect, test, type Page } from "@playwright/test";

/**
 * The sign-in callback when Not Organic refuses with `email_not_verified`,
 * and the returns from its hosted confirmation page. Auth responses are
 * synthetic; the callback page, Better Auth client and sheet are real.
 *
 * Needs `VITE_CONVEX_SITE_URL` set (any URL; requests are intercepted):
 * without it the dev auth client is a no-op mock with no `$fetch`, which
 * also breaks the callback tests in notorganic-signin.e2e.ts.
 * Set TWYNE_CONFIRM_EMAIL_SHOTS=<dir> to save screenshots of each state.
 */
const SHOTS = process.env.TWYNE_CONFIRM_EMAIL_SHOTS;

async function routeAuth(
  page: Page,
  signInBody: (redeemed: () => void) => { status: number; body: unknown },
) {
  let redeemed = false;
  const requests: string[] = [];
  await page.route(/\/api\/auth\//, async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const headers = {
      "access-control-allow-origin": request.headers().origin ?? "*",
      "access-control-allow-credentials": "true",
      "access-control-allow-headers": "content-type, better-auth-cookie",
      "access-control-allow-methods": "GET, POST, OPTIONS",
    };
    if (request.method() === "OPTIONS")
      return route.fulfill({ status: 204, headers });
    requests.push(path);
    if (path.endsWith("/sign-in/notorganic")) {
      const { status, body } = signInBody(() => {
        redeemed = true;
      });
      return route.fulfill({
        status,
        contentType: "application/json",
        headers,
        body: JSON.stringify(body),
      });
    }
    const body = path.endsWith("/convex/token") ? { token: null } : null;
    void redeemed;
    return route.fulfill({
      contentType: "application/json",
      headers,
      body: JSON.stringify(body),
    });
  });
  await page.route("https://id.notorganic.info/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><title>Not Organic fixture</title>",
    }),
  );
  return requests;
}

async function seedAttempt(page: Page, returnTo = "/library/") {
  await page.route("**/__signin-seed", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><title>Sign-in seed</title>",
    }),
  );
  await page.goto("/__signin-seed");
  await page.evaluate((path) => {
    sessionStorage.setItem(
      "twyne:notorganic-sign-in",
      JSON.stringify({
        state: "synthetic-state",
        verifier: "a".repeat(43),
        origin: location.origin,
        returnTo: path,
        expiresAt: Date.now() + 60000,
      }),
    );
  }, returnTo);
}

test("an unconfirmed email opens the confirm sheet instead of a dead end", async ({
  page,
}) => {
  await routeAuth(page, () => ({
    status: 403,
    body: {
      code: "email_not_verified",
      message:
        "Confirm your email. Not Organic needs you to confirm your email address before Twyne can continue.",
      recovery: "confirm_email",
      stage: "sign-in:account",
      upstreamStatus: 403,
      upstreamCode: "email_not_verified",
      referenceId: "4c1f6c7e-synthetic-reference",
      verification: {
        url: "https://id.notorganic.info/confirm?flow=synthetic",
        emailHint: "m•••@example.com",
      },
    },
  }));
  await seedAttempt(page, "/editor?folio=synthetic");
  await page.goto(
    "/auth/notorganic/?code=synthetic-one-time&state=synthetic-state",
  );

  const sheet = page.getByRole("dialog", { name: "Confirm your email" });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByTestId("confirm-email-address")).toHaveText(
    "m•••@example.com",
  );
  const portal = sheet.getByRole("link", {
    name: "Open the confirmation page",
  });
  const href = new URL((await portal.getAttribute("href"))!);
  expect(href.origin).toBe("https://id.notorganic.info");
  expect(href.searchParams.get("flow")).toBe("synthetic");
  expect(href.searchParams.get("return_to")).toBe(
    `${new URL(page.url()).origin}/auth/notorganic/`,
  );
  await expect(
    sheet.getByRole("button", { name: "Use a different Not Organic account" }),
  ).toBeVisible();
  await expect(page.getByText("Twyne could not complete that")).toHaveCount(0);
  if (SHOTS)
    await page.screenshot({ path: `${SHOTS}/20-callback-confirm-email.png` });

  // "I've confirmed" restarts /authorize as the same account: no chooser.
  await sheet.getByRole("button", { name: "I've confirmed — sign in" }).click();
  await expect(page).toHaveURL(/https:\/\/id\.notorganic\.info\/authorize\?/);
  const authorize = new URL(page.url());
  expect(authorize.searchParams.has("prompt")).toBe(false);
});

test("switching account is the only path that asks for the chooser", async ({
  page,
}) => {
  await routeAuth(page, () => ({
    status: 403,
    body: {
      code: "email_not_verified",
      recovery: "confirm_email",
      upstreamCode: "email_not_verified",
    },
  }));
  await seedAttempt(page);
  await page.goto(
    "/auth/notorganic/?code=synthetic-one-time&state=synthetic-state",
  );
  const sheet = page.getByRole("dialog", { name: "Confirm your email" });
  // No hints: the address reads naturally and there is no portal link.
  await expect(sheet.getByTestId("confirm-email-address")).toHaveText(
    "your email address",
  );
  await expect(
    sheet.getByRole("link", { name: "Open the confirmation page" }),
  ).toHaveCount(0);
  await sheet
    .getByRole("button", { name: "Use a different Not Organic account" })
    .click();
  await expect(page).toHaveURL(/https:\/\/id\.notorganic\.info\/authorize\?/);
  expect(new URL(page.url()).searchParams.get("prompt")).toBe("select_account");
});

test("returning with confirmed=1 continues signing in by itself", async ({
  page,
}) => {
  const requests = await routeAuth(page, () => ({ status: 500, body: {} }));
  await page.route("**/__signin-seed", (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html>" }),
  );
  await page.goto("/__signin-seed");
  await page.evaluate(() =>
    sessionStorage.setItem("twyne:confirm-email-return", "/library/"),
  );
  await page.goto("/auth/notorganic/?confirmed=1");
  const sheet = page.getByRole("dialog", { name: "Email confirmed" });
  await expect(sheet).toBeVisible();
  if (SHOTS)
    await page.screenshot({ path: `${SHOTS}/21-callback-confirmed.png` });
  await expect(page).toHaveURL(/https:\/\/id\.notorganic\.info\/authorize\?/, {
    timeout: 10_000,
  });
  const authorize = new URL(page.url());
  expect(authorize.searchParams.has("prompt")).toBe(false);
  expect(requests.some((path) => path.endsWith("/sign-in/notorganic"))).toBe(
    false,
  );
});

test("a confirmation_error return explains itself with the support id", async ({
  page,
}) => {
  await routeAuth(page, () => ({ status: 500, body: {} }));
  await page.goto(
    "/auth/notorganic/?confirmation_error=link_expired&support_id=sup_7Q2K9",
  );
  const sheet = page.getByRole("dialog", { name: "Confirm your email" });
  await expect(sheet.getByRole("alert")).toContainText(
    "That confirmation link has expired",
  );
  await expect(sheet.getByRole("alert")).toContainText("Reference sup_7Q2K9");
  if (SHOTS)
    await page.screenshot({
      path: `${SHOTS}/22-callback-confirmation-error.png`,
    });
});
