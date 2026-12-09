import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { ConvexError } from "convex/values";
import { createDpopKeyPair } from "./notorganic";
import { parseNotOrganicError } from "./notorganicErrors";
import {
  checkProEntitlement,
  entitlementApplicationError,
  userIsPro,
} from "./entitlement";

const TICKET = "vt_synthetic-ticket-value_0123456789";
const linked = {
  runQuery: async () => ({ did: "did:plc:synthetic", sessionVersion: 1 }),
};
const unlinked = { runQuery: async () => null };
const copy = { proTitle: "Sharing is a Pro feature", proMessage: "Upgrade." };

const unverified = () =>
  parseNotOrganicError(
    "Not Organic token exchange",
    403,
    JSON.stringify({
      error: {
        code: "email_not_verified",
        verification: {
          url: "https://id.notorganic.info/confirm",
          email_hint: "w•••@example.test",
          ticket: TICKET,
        },
      },
    }),
  );

async function token() {
  return { accessToken: "access", dpop: await createDpopKeyPair() };
}

afterEach(() => {
  spyOn(console, "error").mockRestore();
});

describe("checkProEntitlement", () => {
  test("pro and free are certain answers", async () => {
    expect(
      await checkProEntitlement(linked, "subject", {
        issueToken: token,
        request: async () =>
          ({
            subscriptions: [
              {
                product: "twyne",
                plan: "twyne_pro_v2",
                status: "active",
                currentPeriodEnd: Date.now() + 86_400_000,
              },
            ],
          }) as never,
      }),
    ).toEqual({ status: "pro" });
    expect(await checkProEntitlement(unlinked, "subject")).toEqual({
      status: "free",
      reason: "not_linked",
    });
    expect(
      await checkProEntitlement(linked, "subject", {
        issueToken: token,
        request: async () => ({}) as never,
      }),
    ).toEqual({ status: "free", reason: "no_plan" });
  });

  test("an unconfirmed email is not the same as not Pro", async () => {
    const result = await checkProEntitlement(linked, "subject", {
      issueToken: async () => {
        throw unverified();
      },
    });
    expect(result.status).toBe("email_not_verified");
  });

  test("an outage is 'could not check', not 'not Pro'", async () => {
    const outage = new Error("fetch failed");
    expect(
      await checkProEntitlement(linked, "subject", {
        issueToken: token,
        request: async () => {
          throw outage;
        },
      }),
    ).toEqual({ status: "unavailable", error: outage });
  });

  test("userIsPro stays fail-closed", async () => {
    const quiet = spyOn(console, "error").mockImplementation(() => {});
    expect(await userIsPro(unlinked, "subject")).toBe(false);
    quiet.mockRestore();
  });
});

describe("entitlementApplicationError", () => {
  test("not Pro is a typed permission error with the upgrade recovery", () => {
    const error = entitlementApplicationError(
      "share-folio",
      { status: "free", reason: "no_plan" },
      copy,
    );
    expect(error).toBeInstanceOf(ConvexError);
    expect(error.data).toMatchObject({
      code: "permission_denied",
      kind: "pro_required",
      recovery: "upgrade",
      title: "Sharing is a Pro feature",
      operation: "share-folio",
    });
  });

  test("confirm email carries hints and a logged reference, never the ticket", () => {
    const logs: unknown[][] = [];
    const quiet = spyOn(console, "error").mockImplementation((...args) => {
      logs.push(args);
    });
    const error = entitlementApplicationError(
      "share-folio",
      { status: "email_not_verified", failure: unverified() },
      copy,
    );
    quiet.mockRestore();
    const data = error.data as Record<string, unknown>;
    expect(data).toMatchObject({
      code: "email_not_verified",
      recovery: "confirm_email",
      upstreamStatus: 403,
      upstreamCode: "email_not_verified",
      verification: {
        url: "https://id.notorganic.info/confirm",
        emailHint: "w•••@example.test",
      },
    });
    expect(typeof data.referenceId).toBe("string");
    expect(JSON.stringify(data)).not.toContain(TICKET);
    // The log line carries the same reference and the upstream status/code.
    const logged = JSON.stringify(logs, (_key, value) =>
      value instanceof Error ? { ...value, message: value.message } : value,
    );
    expect(logged).toContain(String(data.referenceId));
    expect(logged).toContain("email_not_verified");
    expect(logged).not.toContain(TICKET);
  });

  test("an outage asks to retry", () => {
    const quiet = spyOn(console, "error").mockImplementation(() => {});
    const error = entitlementApplicationError(
      "share-folio",
      { status: "unavailable", error: parseNotOrganicError("x", 503, "{}") },
      copy,
    );
    quiet.mockRestore();
    expect(error.data).toMatchObject({
      code: "provider_unavailable",
      retryable: true,
      upstreamStatus: 503,
    });
  });
});
