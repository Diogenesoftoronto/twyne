import { describe, expect, test } from "bun:test";
import { inspect } from "node:util";
import {
  createDpopKeyPair,
  exchangeProductAssertion,
  providerJsonRequest,
} from "./notorganic";
import {
  epochMs,
  isEmailNotVerified,
  NotOrganicApiError,
  parseNotOrganicError,
  upstreamContext,
} from "./notorganicErrors";

const TICKET = "vt_synthetic-ticket-value_0123456789";

const refusal = {
  error: {
    code: "email_not_verified",
    type: "permission_error",
    message: "Confirm your email to get started. (writer@example.test)",
    verification: {
      url: "https://id.notorganic.info/confirm?flow=abc",
      email_hint: "w•••@example.test",
      ticket: TICKET,
      ticket_expires_at: "2099-01-01T00:00:00Z",
      resend_available_at: "2026-12-09T12:01:00Z",
    },
  },
};

describe("parseNotOrganicError", () => {
  test("keeps status, code and the public verification hints", () => {
    const error = parseNotOrganicError(
      "Not Organic API",
      403,
      JSON.stringify(refusal),
    );
    expect(error).toBeInstanceOf(NotOrganicApiError);
    expect(error.status).toBe(403);
    expect(error.code).toBe("email_not_verified");
    expect(error.type).toBe("permission_error");
    expect(error.verification).toEqual({
      url: "https://id.notorganic.info/confirm?flow=abc",
      emailHint: "w•••@example.test",
      resendAvailableAt: Date.parse("2026-12-09T12:01:00Z"),
    });
    expect(isEmailNotVerified(error)).toBe(true);
    // Existing callers branch on "(status)" in the message.
    expect(error.message).toBe(
      "Not Organic API failed (403): email_not_verified",
    );
  });

  test("never exposes the ticket or the provider's prose", () => {
    const error = parseNotOrganicError(
      "Not Organic API",
      403,
      JSON.stringify(refusal),
    );
    expect(error.verificationTicket(Date.parse("2026-12-09T12:00:00Z"))).toBe(
      TICKET,
    );
    for (const rendered of [
      JSON.stringify(error),
      JSON.stringify({ ...error }),
      inspect(error, { depth: 5 }),
      String(error),
      error.stack ?? "",
    ]) {
      expect(rendered).not.toContain(TICKET);
      expect(rendered).not.toContain("writer@example.test");
    }
  });

  test("an expired ticket is not offered", () => {
    const body = structuredClone(refusal);
    body.error.verification.ticket_expires_at = "2001-01-01T00:00:00Z";
    const error = parseNotOrganicError("x", 403, JSON.stringify(body));
    expect(error.verificationTicket()).toBeUndefined();
  });

  test("drops non-https portal links and malformed hints", () => {
    const error = parseNotOrganicError(
      "x",
      403,
      JSON.stringify({
        error: {
          code: "email_not_verified",
          verification: {
            url: "javascript:alert(1)",
            email_hint: "a\nb",
            ticket: "short",
          },
        },
      }),
    );
    expect(error.verification).toEqual({});
    expect(error.verificationTicket()).toBeUndefined();
  });

  test("reads flat bodies, string errors, non-JSON and retry hints", () => {
    expect(
      parseNotOrganicError("x", 409, '{"code":"knowledge_tool_changed"}').code,
    ).toBe("knowledge_tool_changed");
    expect(parseNotOrganicError("x", 401, '{"error":"invalid_token"}').code).toBe(
      "invalid_token",
    );
    const html = parseNotOrganicError("x", 502, "<html>bad gateway</html>");
    expect(html.code).toBeUndefined();
    expect(html.message).toBe("x failed (502)");
    expect(
      parseNotOrganicError(
        "x",
        429,
        '{"error":{"code":"verification_rate_limited","retry_after_ms":4200}}',
      ).retryAfterMs,
    ).toBe(4200);
    expect(
      parseNotOrganicError("x", 429, "{}", new Headers({ "retry-after": "7" }))
        .retryAfterMs,
    ).toBe(7000);
  });

  test("normalizes timestamps from seconds, milliseconds and ISO strings", () => {
    expect(epochMs(1_800_000_000)).toBe(1_800_000_000_000);
    expect(epochMs(1_800_000_000_000)).toBe(1_800_000_000_000);
    expect(epochMs("2026-12-09T00:00:00Z")).toBe(
      Date.parse("2026-12-09T00:00:00Z"),
    );
    expect(epochMs("not a date")).toBeUndefined();
    expect(epochMs(-1)).toBeUndefined();
  });

  test("upstream context is status and code only", () => {
    const error = parseNotOrganicError("x", 403, JSON.stringify(refusal));
    expect(upstreamContext(error)).toEqual({
      upstreamStatus: 403,
      upstreamCode: "email_not_verified",
    });
    expect(upstreamContext(new Error("plain"))).toEqual({});
  });
});

describe("gateway calls throw typed refusals", () => {
  const refuse = (async () =>
    Response.json(refusal, { status: 403 })) as unknown as typeof fetch;

  test("token exchange", async () => {
    const error = await exchangeProductAssertion("assertion", {
      issuer: "https://api.example.test",
      fetch: refuse,
    }).catch((caught: unknown) => caught);
    expect(isEmailNotVerified(error)).toBe(true);
    expect((error as Error).message).toBe(
      "Not Organic token exchange failed (403): email_not_verified",
    );
  });

  test("account calls", async () => {
    const error = await providerJsonRequest(
      "/v1/wallet",
      { accessToken: "token", dpop: await createDpopKeyPair() },
      {},
      { issuer: "https://api.example.test", feature: "wallet", fetch: refuse },
    ).catch((caught: unknown) => caught);
    expect(isEmailNotVerified(error)).toBe(true);
    expect((error as NotOrganicApiError).verification?.emailHint).toBe(
      "w•••@example.test",
    );
  });
});
