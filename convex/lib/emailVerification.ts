/**
 * Server half of "confirm your email" for writers whose Not Organic account
 * refuses with `email_not_verified`.
 *
 * Each call authenticates to the gateway's verification endpoints one of two
 * ways, and neither credential leaves this module:
 *   - a DPoP-bound access token, when the token exchange still succeeds and
 *     only a later account call is refused;
 *   - `Authorization: Verification <ticket>`, when the token exchange itself
 *     is refused. The ticket comes fresh from that refusal on every call, so
 *     Twyne never stores it, logs it, or hands it to the browser.
 *
 * When the gateway has not shipped these endpoints (404/405) or sent no
 * ticket, results say `supported: false` and the browser falls back to the
 * hosted confirmation page.
 */
import {
  createDpopFetch,
  issueNotOrganicAccessToken,
  NOTORGANIC_PRODUCT,
} from "./notorganic";
import {
  epochMs,
  isEmailNotVerified,
  notOrganicErrorOf,
  type PublicEmailVerification,
} from "./notorganicErrors";

export interface LinkedDid {
  did: string;
  sessionVersion: number;
}

export interface VerificationSession {
  readonly send: (path: string, init?: RequestInit) => Promise<Response>;
  /** Hints from the refusal that produced the ticket, if any. */
  readonly verification?: PublicEmailVerification;
}

export type OpenSessionResult =
  | { ok: true; session: VerificationSession }
  | { ok: false; portalUrl: string | null };

export interface VerificationDependencies {
  issuer: string;
  fetch?: typeof fetch;
  issueToken?: typeof issueNotOrganicAccessToken;
}

const VERIFICATION_PATH = "/v1/account/verification";
const TIMEOUT_MS = 15_000;

export const VERIFICATION_CODE = /^\d{6}$/;
const EMAIL = /^[^\s@<>]{1,64}@[^\s@<>]{1,189}\.[^\s@<>]{2,63}$/;

export function isPlausibleEmail(value: string): boolean {
  return value.length <= 254 && EMAIL.test(value);
}

function baseHeaders(init?: RequestInit): Headers {
  const headers = new Headers(init?.headers);
  headers.set("x-notorganic-product", NOTORGANIC_PRODUCT);
  headers.set("x-notorganic-feature", "account");
  if (init?.body !== undefined) headers.set("content-type", "application/json");
  return headers;
}

export async function openVerificationSession(
  link: LinkedDid,
  dependencies: VerificationDependencies,
): Promise<OpenSessionResult> {
  const fetchImpl = dependencies.fetch ?? fetch;
  const issuer = dependencies.issuer.replace(/\/$/, "");
  const issueToken = dependencies.issueToken ?? issueNotOrganicAccessToken;
  try {
    const token = await issueToken(
      {
        did: link.did,
        feature: "account",
        capabilities: ["wallet:read"],
        sessionVersion: link.sessionVersion,
      },
      undefined,
      fetchImpl,
    );
    const dpopFetch = createDpopFetch(token, fetchImpl);
    return {
      ok: true,
      session: {
        send: (path, init) =>
          dpopFetch(`${issuer}${path}`, {
            ...init,
            headers: baseHeaders(init),
            signal: AbortSignal.timeout(TIMEOUT_MS),
          }),
      },
    };
  } catch (error) {
    if (!isEmailNotVerified(error)) throw error;
    const ticket = error.verificationTicket();
    if (!ticket) return { ok: false, portalUrl: error.verification?.url ?? null };
    return {
      ok: true,
      session: {
        verification: error.verification,
        send: (path, init) => {
          const headers = baseHeaders(init);
          headers.set("authorization", `Verification ${ticket}`);
          return fetchImpl(`${issuer}${path}`, {
            ...init,
            headers,
            signal: AbortSignal.timeout(TIMEOUT_MS),
          });
        },
      },
    };
  }
}

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

async function jsonBody(response: Response): Promise<Record<string, unknown>> {
  try {
    return record(await response.json());
  } catch {
    return {};
  }
}

function hint(value: unknown): string | null {
  return typeof value === "string" && value.trim() && value.length <= 254
    ? value.trim()
    : null;
}

function unsupported(status: number): boolean {
  return status === 404 || status === 405 || status === 501;
}

export type VerificationStatusResult =
  | {
      supported: true;
      confirmed: boolean;
      emailHint: string | null;
      sentAt: number | null;
      resendAvailableAt: number | null;
      portalUrl: string | null;
    }
  | { supported: false; portalUrl: string | null };

export async function getVerificationStatus(
  session: VerificationSession,
): Promise<VerificationStatusResult> {
  const response = await session.send(VERIFICATION_PATH, { method: "GET" });
  const portalUrl = session.verification?.url ?? null;
  if (unsupported(response.status)) {
    await response.body?.cancel().catch(() => {});
    return { supported: false, portalUrl };
  }
  if (!response.ok)
    throw await notOrganicErrorOf("Not Organic verification status", response);
  const body = await jsonBody(response);
  return {
    supported: true,
    confirmed: body.confirmed === true,
    emailHint: hint(body.email_hint) ?? session.verification?.emailHint ?? null,
    sentAt: epochMs(body.sent_at) ?? null,
    resendAvailableAt:
      epochMs(body.resend_available_at) ??
      session.verification?.resendAvailableAt ??
      null,
    portalUrl,
  };
}

export type ResendResult =
  | { ok: true; sentAt: number | null; resendAvailableAt: number | null }
  | { ok: false; reason: "rate_limited"; retryAfterMs: number }
  | { ok: false; reason: "unsupported" };

export async function resendVerification(
  session: VerificationSession,
  now = Date.now(),
): Promise<ResendResult> {
  const response = await session.send(`${VERIFICATION_PATH}/resend`, {
    method: "POST",
    body: "{}",
  });
  if (unsupported(response.status)) {
    await response.body?.cancel().catch(() => {});
    return { ok: false, reason: "unsupported" };
  }
  if (response.status === 429) {
    const failure = await notOrganicErrorOf("Not Organic resend", response);
    return {
      ok: false,
      reason: "rate_limited",
      retryAfterMs: failure.retryAfterMs ?? 60_000,
    };
  }
  if (!response.ok)
    throw await notOrganicErrorOf("Not Organic resend", response);
  const body = await jsonBody(response);
  return {
    ok: true,
    sentAt: epochMs(body.sent_at) ?? now,
    resendAvailableAt: epochMs(body.resend_available_at) ?? null,
  };
}

export type ConfirmResult =
  | { ok: true }
  | { ok: false; reason: "invalid" | "expired" | "unsupported" }
  | { ok: false; reason: "rate_limited"; retryAfterMs: number };

export async function confirmVerificationCode(
  session: VerificationSession,
  code: string,
): Promise<ConfirmResult> {
  if (!VERIFICATION_CODE.test(code)) return { ok: false, reason: "invalid" };
  const response = await session.send(`${VERIFICATION_PATH}/confirm`, {
    method: "POST",
    body: JSON.stringify({ code }),
  });
  if (unsupported(response.status)) {
    await response.body?.cancel().catch(() => {});
    return { ok: false, reason: "unsupported" };
  }
  if (!response.ok) {
    const failure = await notOrganicErrorOf("Not Organic confirm", response);
    if (failure.code === "verification_code_invalid" || failure.status === 400)
      return { ok: false, reason: "invalid" };
    if (failure.code === "verification_code_expired" || failure.status === 410)
      return { ok: false, reason: "expired" };
    if (failure.status === 429)
      return {
        ok: false,
        reason: "rate_limited",
        retryAfterMs: failure.retryAfterMs ?? 60_000,
      };
    throw failure;
  }
  const body = await jsonBody(response);
  // A 2xx without `confirmed: true` is not a confirmation.
  return body.confirmed === true ? { ok: true } : { ok: false, reason: "invalid" };
}

export type ChangeEmailResult =
  | { ok: true }
  | { ok: false; reason: "invalid_email" | "unsupported" }
  | { ok: false; reason: "rate_limited"; retryAfterMs: number };

export async function changeVerificationEmail(
  session: VerificationSession,
  email: string,
): Promise<ChangeEmailResult> {
  const trimmed = email.trim();
  if (!isPlausibleEmail(trimmed)) return { ok: false, reason: "invalid_email" };
  const response = await session.send(`${VERIFICATION_PATH}/email`, {
    method: "POST",
    body: JSON.stringify({ email: trimmed }),
  });
  if (unsupported(response.status)) {
    await response.body?.cancel().catch(() => {});
    return { ok: false, reason: "unsupported" };
  }
  if (!response.ok) {
    const failure = await notOrganicErrorOf("Not Organic change email", response);
    if (failure.status === 400 || failure.status === 422)
      return { ok: false, reason: "invalid_email" };
    if (failure.status === 429)
      return {
        ok: false,
        reason: "rate_limited",
        retryAfterMs: failure.retryAfterMs ?? 60_000,
      };
    throw failure;
  }
  await response.body?.cancel().catch(() => {});
  return { ok: true };
}
