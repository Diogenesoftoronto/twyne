import { describe, expect, test } from "bun:test";
import {
  changeVerificationEmail,
  confirmVerificationCode,
  getVerificationStatus,
  openVerificationSession,
  resendVerification,
  type VerificationSession,
} from "./emailVerification";
import { createDpopKeyPair } from "./notorganic";
import { parseNotOrganicError } from "./notorganicErrors";

const ISSUER = "https://api.example.test";
const TICKET = "vt_synthetic-ticket-value_0123456789";
const LINK = { did: "did:plc:synthetic", sessionVersion: 2 };

function refusal(verification: Record<string, unknown> = {}) {
  return parseNotOrganicError(
    "Not Organic token exchange",
    403,
    JSON.stringify({
      error: {
        code: "email_not_verified",
        verification: {
          url: "https://id.notorganic.info/confirm",
          email_hint: "w•••@example.test",
          ticket: TICKET,
          ...verification,
        },
      },
    }),
  );
}

function recordingFetch(respond: (request: Request) => Response) {
  const requests: Request[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    requests.push(request);
    return respond(request);
  }) as typeof fetch;
  return { requests, fetchImpl };
}

function session(respond: (path: string, init?: RequestInit) => Response) {
  const calls: Array<{ path: string; body?: unknown }> = [];
  const value: VerificationSession = {
    verification: { url: "https://id.notorganic.info/confirm" },
    send: async (path, init) => {
      calls.push({
        path,
        body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
      });
      return respond(path, init);
    },
  };
  return { session: value, calls };
}

describe("openVerificationSession", () => {
  test("uses the DPoP token when the exchange still succeeds", async () => {
    const dpop = await createDpopKeyPair();
    const { requests, fetchImpl } = recordingFetch(() =>
      Response.json({ confirmed: false }),
    );
    const opened = await openVerificationSession(LINK, {
      issuer: ISSUER,
      fetch: fetchImpl,
      issueToken: async () => ({ accessToken: "access", dpop }),
    });
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    await opened.session.send("/v1/account/verification", { method: "GET" });
    expect(requests[0]!.url).toBe(`${ISSUER}/v1/account/verification`);
    expect(requests[0]!.headers.get("authorization")).toBe("DPoP access");
    expect(requests[0]!.headers.get("dpop")).toBeTruthy();
  });

  test("falls back to the ticket from an email_not_verified exchange", async () => {
    const { requests, fetchImpl } = recordingFetch(() =>
      Response.json({ confirmed: false }),
    );
    const opened = await openVerificationSession(LINK, {
      issuer: ISSUER,
      fetch: fetchImpl,
      issueToken: async () => {
        throw refusal();
      },
    });
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    expect(opened.session.verification?.emailHint).toBe("w•••@example.test");
    await opened.session.send("/v1/account/verification/resend", {
      method: "POST",
      body: "{}",
    });
    expect(requests[0]!.headers.get("authorization")).toBe(
      `Verification ${TICKET}`,
    );
    expect(requests[0]!.headers.get("x-notorganic-product")).toBe("twyne");
  });

  test("without a ticket, says to use the hosted page", async () => {
    const opened = await openVerificationSession(LINK, {
      issuer: ISSUER,
      issueToken: async () => {
        throw refusal({ ticket: undefined });
      },
    });
    expect(opened).toEqual({
      ok: false,
      portalUrl: "https://id.notorganic.info/confirm",
    });
  });

  test("other exchange failures propagate", async () => {
    const outage = parseNotOrganicError("x", 503, "{}");
    await expect(
      openVerificationSession(LINK, {
        issuer: ISSUER,
        issueToken: async () => {
          throw outage;
        },
      }),
    ).rejects.toBe(outage);
  });
});

describe("verification endpoints", () => {
  test("status maps the provider body and fills gaps from the refusal", async () => {
    const { session: s } = session(() =>
      Response.json({
        confirmed: false,
        sent_at: "2026-12-09T12:00:00Z",
        resend_available_at: 1_900_000_000,
      }),
    );
    expect(await getVerificationStatus(s)).toEqual({
      supported: true,
      confirmed: false,
      emailHint: null,
      sentAt: Date.parse("2026-12-09T12:00:00Z"),
      resendAvailableAt: 1_900_000_000_000,
      portalUrl: "https://id.notorganic.info/confirm",
    });
  });

  test("a gateway without the endpoints is unsupported, not an error", async () => {
    const { session: s } = session(() => new Response("", { status: 404 }));
    expect(await getVerificationStatus(s)).toEqual({
      supported: false,
      portalUrl: "https://id.notorganic.info/confirm",
    });
    expect(await resendVerification(s)).toEqual({
      ok: false,
      reason: "unsupported",
    });
    expect(await confirmVerificationCode(s, "123456")).toEqual({
      ok: false,
      reason: "unsupported",
    });
  });

  test("resend reports the cooldown", async () => {
    const ok = session(() =>
      Response.json(
        { sent_at: 1_800_000_000, resend_available_at: 1_800_000_060 },
        { status: 202 },
      ),
    );
    expect(await resendVerification(ok.session)).toEqual({
      ok: true,
      sentAt: 1_800_000_000_000,
      resendAvailableAt: 1_800_000_060_000,
    });
    const limited = session(() =>
      Response.json(
        { error: { code: "verification_rate_limited", retry_after_ms: 30_000 } },
        { status: 429 },
      ),
    );
    expect(await resendVerification(limited.session)).toEqual({
      ok: false,
      reason: "rate_limited",
      retryAfterMs: 30_000,
    });
  });

  test("confirm distinguishes invalid, expired and confirmed", async () => {
    const cases: Array<[Response, unknown]> = [
      [Response.json({ confirmed: true }), { ok: true }],
      [
        Response.json(
          { error: { code: "verification_code_invalid" } },
          { status: 400 },
        ),
        { ok: false, reason: "invalid" },
      ],
      [
        Response.json(
          { error: { code: "verification_code_expired" } },
          { status: 410 },
        ),
        { ok: false, reason: "expired" },
      ],
      // A 2xx that does not say confirmed is not a confirmation.
      [Response.json({}), { ok: false, reason: "invalid" }],
    ];
    for (const [response, expected] of cases) {
      const { session: s, calls } = session(() => response);
      expect(await confirmVerificationCode(s, "123456")).toEqual(
        expected as never,
      );
      expect(calls[0]).toEqual({
        path: "/v1/account/verification/confirm",
        body: { code: "123456" },
      });
    }
  });

  test("malformed codes never reach the provider", async () => {
    const { session: s, calls } = session(() => Response.json({}));
    for (const code of ["", "12345", "1234567", "12a456"]) {
      expect(await confirmVerificationCode(s, code)).toEqual({
        ok: false,
        reason: "invalid",
      });
    }
    expect(calls).toHaveLength(0);
  });

  test("change email validates locally and maps refusals", async () => {
    const ok = session(() => new Response(null, { status: 202 }));
    expect(
      await changeVerificationEmail(ok.session, " new@example.test "),
    ).toEqual({ ok: true });
    expect(ok.calls[0]!.body).toEqual({ email: "new@example.test" });

    const local = session(() => Response.json({}));
    expect(await changeVerificationEmail(local.session, "nope")).toEqual({
      ok: false,
      reason: "invalid_email",
    });
    expect(local.calls).toHaveLength(0);

    const refused = session(() => Response.json({}, { status: 422 }));
    expect(
      await changeVerificationEmail(refused.session, "taken@example.test"),
    ).toEqual({ ok: false, reason: "invalid_email" });
  });

  test("unexpected failures throw a typed error without the body", async () => {
    const { session: s } = session(() =>
      Response.json({ error: { code: "internal", message: "secret" } }, { status: 500 }),
    );
    const error = await getVerificationStatus(s).catch((caught) => caught);
    expect((error as Error).message).toBe(
      "Not Organic verification status failed (500): internal",
    );
  });
});
