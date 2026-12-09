/**
 * Typed Not Organic refusals.
 *
 * The gateway answers with `{ error: { code, type, message, verification? } }`.
 * Twyne keeps the HTTP status and the machine code (both safe to log and to
 * show) and, for `email_not_verified`, the verification hints. The prose
 * `message` is never kept: providers echo requests in it.
 *
 * The verification ticket is a bearer credential for the confirm-email
 * endpoints. It lives in a private class field, so it never appears when the
 * error is logged, serialized or spread, and it never leaves the server.
 */

export const EMAIL_NOT_VERIFIED = "email_not_verified";

/** Hints Twyne may hand the browser: no ticket. */
export interface PublicEmailVerification {
  /** Hosted confirmation page; the browser adds `return_to` before opening. */
  url?: string;
  /** Already masked by Not Organic, e.g. `m•••@example.com`. */
  emailHint?: string;
  /** Epoch milliseconds. */
  resendAvailableAt?: number;
}

const MACHINE_CODE = /^[a-z][a-z0-9_.:-]{0,63}$/;
const TICKET = /^[A-Za-z0-9._~+/=-]{8,4096}$/;

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function machineCode(value: unknown): string | undefined {
  return typeof value === "string" && MACHINE_CODE.test(value)
    ? value
    : undefined;
}

/** ISO strings, epoch seconds or epoch milliseconds → epoch milliseconds. */
export function epochMs(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return Math.round(value < 1e12 ? value * 1000 : value);
  }
  if (typeof value === "string" && value.trim()) {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

function httpsUrl(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 2048) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password
      ? url.href
      : undefined;
  } catch {
    return undefined;
  }
}

function emailHint(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  // A hint is short and single-line; anything else is not a hint.
  return trimmed && trimmed.length <= 254 && !/[\r\n<>]/.test(trimmed)
    ? trimmed
    : undefined;
}

function retryAfterMs(
  error: Record<string, unknown> | undefined,
  headers?: Headers,
): number | undefined {
  const fromBody = error?.retry_after_ms ?? error?.retryAfterMs;
  if (typeof fromBody === "number" && Number.isFinite(fromBody) && fromBody >= 0)
    return Math.min(Math.round(fromBody), 24 * 60 * 60 * 1000);
  const header = headers?.get("retry-after");
  if (!header) return undefined;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0)
    return Math.min(Math.round(seconds * 1000), 24 * 60 * 60 * 1000);
  const at = Date.parse(header);
  return Number.isFinite(at) ? Math.max(0, at - Date.now()) : undefined;
}

export class NotOrganicApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly type?: string;
  readonly retryAfterMs?: number;
  readonly verification?: PublicEmailVerification;
  readonly ticketExpiresAt?: number;
  readonly #ticket: string | undefined;

  constructor(
    operation: string,
    details: {
      status: number;
      code?: string;
      type?: string;
      retryAfterMs?: number;
      verification?: PublicEmailVerification;
      ticket?: string;
      ticketExpiresAt?: number;
    },
  ) {
    // Keep "(status)" in the message: existing callers branch on it.
    super(
      `${operation} failed (${details.status})${details.code ? `: ${details.code}` : ""}`,
    );
    this.name = "NotOrganicApiError";
    this.status = details.status;
    if (details.code) this.code = details.code;
    if (details.type) this.type = details.type;
    if (details.retryAfterMs !== undefined)
      this.retryAfterMs = details.retryAfterMs;
    if (details.verification) this.verification = details.verification;
    if (details.ticketExpiresAt !== undefined)
      this.ticketExpiresAt = details.ticketExpiresAt;
    this.#ticket = details.ticket;
  }

  /** Server-side only. Never log, return or store this value. */
  verificationTicket(now = Date.now()): string | undefined {
    if (!this.#ticket) return undefined;
    if (this.ticketExpiresAt !== undefined && this.ticketExpiresAt <= now)
      return undefined;
    return this.#ticket;
  }

  /** Safe for logs: status and machine code only. */
  toJSON(): Record<string, unknown> {
    return {
      name: this.name,
      status: this.status,
      ...(this.code ? { code: this.code } : {}),
      ...(this.type ? { type: this.type } : {}),
    };
  }
}

/** Parse a failed gateway response body (already read as text). */
export function parseNotOrganicError(
  operation: string,
  status: number,
  bodyText: string,
  headers?: Headers,
): NotOrganicApiError {
  let body: Record<string, unknown> | undefined;
  try {
    body = record(JSON.parse(bodyText));
  } catch {
    body = undefined;
  }
  const nested = record(body?.error);
  const error = nested ?? body;
  const code =
    machineCode(error?.code) ??
    machineCode(body?.code) ??
    (nested ? undefined : machineCode(body?.error));
  const type = machineCode(error?.type) ?? machineCode(body?.type);
  const rawVerification = record(error?.verification) ?? record(body?.verification);
  let verification: PublicEmailVerification | undefined;
  let ticket: string | undefined;
  let ticketExpiresAt: number | undefined;
  if (rawVerification) {
    const url = httpsUrl(rawVerification.url);
    const hint = emailHint(rawVerification.email_hint ?? rawVerification.emailHint);
    const resendAvailableAt = epochMs(
      rawVerification.resend_available_at ?? rawVerification.resendAvailableAt,
    );
    verification = {
      ...(url ? { url } : {}),
      ...(hint ? { emailHint: hint } : {}),
      ...(resendAvailableAt !== undefined ? { resendAvailableAt } : {}),
    };
    const rawTicket = rawVerification.ticket;
    if (typeof rawTicket === "string" && TICKET.test(rawTicket)) ticket = rawTicket;
    ticketExpiresAt = epochMs(
      rawVerification.ticket_expires_at ?? rawVerification.ticketExpiresAt,
    );
  }
  return new NotOrganicApiError(operation, {
    status,
    code,
    type,
    retryAfterMs: retryAfterMs(error, headers),
    verification,
    ticket,
    ticketExpiresAt,
  });
}

/** Read and parse a failed response; the body is consumed. */
export async function notOrganicErrorOf(
  operation: string,
  response: Response,
): Promise<NotOrganicApiError> {
  const text = await response.text().catch(() => "");
  return parseNotOrganicError(operation, response.status, text, response.headers);
}

export function isNotOrganicApiError(error: unknown): error is NotOrganicApiError {
  return error instanceof NotOrganicApiError;
}

export function isEmailNotVerified(error: unknown): error is NotOrganicApiError {
  return isNotOrganicApiError(error) && error.code === EMAIL_NOT_VERIFIED;
}

/** Status and code for `reportError` context. Never the body or ticket. */
export function upstreamContext(error: unknown): {
  upstreamStatus?: number;
  upstreamCode?: string;
} {
  if (!isNotOrganicApiError(error)) return {};
  return {
    upstreamStatus: error.status,
    ...(error.code ? { upstreamCode: error.code } : {}),
  };
}
