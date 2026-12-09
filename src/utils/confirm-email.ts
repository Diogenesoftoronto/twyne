/**
 * Browser half of "confirm your email" — the pure pieces.
 *
 * Not Organic refuses with `email_not_verified` until the writer confirms
 * the address on their account. The confirm sheet lets them do that without
 * leaving Twyne; when the provider's in-app endpoints or hints are missing it
 * falls back to the hosted confirmation page, then to a fresh sign-in.
 *
 * Nothing here talks to the network. The sheet host wires these to the
 * Convex actions in `convex/emailVerification.ts`.
 */
import type {
  AppError,
  EmailVerificationHint,
} from "../types/application-errors";
import { NOTORGANIC_CALLBACK_PATH } from "./notorganic-connect";

export const CODE_LENGTH = 6;
export const CONFIRM_EMAIL_REQUEST_EVENT = "twyne:confirm-email-request";
/** Where the writer was when they left for the hosted confirmation page. */
export const CONFIRM_EMAIL_RETURN_KEY = "twyne:confirm-email-return";

export type ConfirmEmailStep =
  | "loading"
  | "code"
  | "change"
  | "portal"
  | "success";

export interface ConfirmEmailRequest {
  verification?: EmailVerificationHint;
  /** Shown on the success button, e.g. "Back to sharing". */
  resumeLabel?: string;
  /** Runs once after the address is confirmed: resume what was interrupted. */
  onConfirmed?: () => unknown;
}

export interface ConfirmEmailRequestDetail {
  id: number;
  verification?: EmailVerificationHint;
  resumeLabel?: string;
}

/* ── Code entry ──────────────────────────────────────────────── */

export function emptyCode(): string[] {
  return Array.from({ length: CODE_LENGTH }, () => "");
}

export interface CodeEntry {
  digits: string[];
  /** The box that should hold focus next. */
  focusIndex: number;
  /** All six digits are present: submit. */
  complete: boolean;
}

/**
 * Apply what arrived in box `index`. A single digit fills the box and moves
 * on; a pasted or autofilled run spreads across the following boxes; anything
 * that is not a digit is ignored.
 */
export function applyCodeInput(
  current: readonly string[],
  index: number,
  raw: string,
): CodeEntry {
  const digits = normalizeDigits(current);
  const start = clampIndex(index);
  const incoming = raw.replace(/\D/g, "");
  if (!incoming) {
    digits[start] = "";
    return { digits, focusIndex: start, complete: false };
  }
  // A full code pasted anywhere replaces the whole code.
  const spread =
    incoming.length >= CODE_LENGTH ? incoming.slice(-CODE_LENGTH) : incoming;
  const from = incoming.length >= CODE_LENGTH ? 0 : start;
  for (
    let offset = 0;
    offset < spread.length && from + offset < CODE_LENGTH;
    offset++
  ) {
    digits[from + offset] = spread[offset]!;
  }
  const filled = Math.min(from + spread.length, CODE_LENGTH);
  const complete = digits.every((digit) => digit !== "");
  return {
    digits,
    focusIndex: complete ? CODE_LENGTH - 1 : firstEmpty(digits, filled),
    complete,
  };
}

/** Backspace in an empty box clears and focuses the one before it. */
export function applyCodeBackspace(
  current: readonly string[],
  index: number,
): CodeEntry {
  const digits = normalizeDigits(current);
  const at = clampIndex(index);
  if (digits[at]) {
    digits[at] = "";
    return { digits, focusIndex: at, complete: false };
  }
  const previous = Math.max(0, at - 1);
  digits[previous] = "";
  return { digits, focusIndex: previous, complete: false };
}

export function codeValue(digits: readonly string[]): string {
  return normalizeDigits(digits).join("");
}

function normalizeDigits(current: readonly string[]): string[] {
  return Array.from({ length: CODE_LENGTH }, (_, index) => {
    const value = current[index] ?? "";
    return /^\d$/.test(value) ? value : "";
  });
}

function clampIndex(index: number): number {
  return Number.isInteger(index)
    ? Math.min(Math.max(index, 0), CODE_LENGTH - 1)
    : 0;
}

function firstEmpty(digits: readonly string[], from: number): number {
  for (let index = from; index < CODE_LENGTH; index++) {
    if (!digits[index]) return index;
  }
  for (let index = 0; index < from; index++) {
    if (!digits[index]) return index;
  }
  return CODE_LENGTH - 1;
}

/* ── Resend countdown ────────────────────────────────────────── */

export function secondsUntil(
  at: number | undefined | null,
  now: number,
): number {
  if (typeof at !== "number" || !Number.isFinite(at)) return 0;
  return Math.max(0, Math.ceil((at - now) / 1000));
}

export function formatCountdown(seconds: number): string {
  const whole = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

/* ── Copy ────────────────────────────────────────────────────── */

/** "your email" when no hint arrived, so sentences still read. */
export function addressLabel(hint: string | undefined | null): string {
  return hint?.trim() ? hint.trim() : "your email address";
}

export type ConfirmOutcome =
  | { ok: true }
  | { ok: false; reason: "invalid" | "expired" | "unsupported" }
  | { ok: false; reason: "rate_limited"; retryAfterMs: number };

export function confirmOutcomeMessage(outcome: ConfirmOutcome): string | null {
  if (outcome.ok) return null;
  switch (outcome.reason) {
    case "invalid":
      return "That code doesn't match. Check the latest email and try again.";
    case "expired":
      return "That code has expired. Send a new one and use it within a few minutes.";
    case "rate_limited":
      return `Too many tries. Wait ${formatCountdown(outcome.retryAfterMs / 1000)} and try again.`;
    case "unsupported":
      return "Codes can't be checked here yet. Use the confirmation page instead.";
  }
}

/**
 * Words for `?confirmation_error=<code>` when the hosted page sends the
 * writer back. Unknown codes still get a useful sentence.
 */
export function confirmationErrorMessage(code: string | null): string {
  switch (code) {
    case "expired":
    case "link_expired":
    case "code_expired":
    case "verification_code_expired":
    case "ticket_expired":
      return "That confirmation link has expired. Send yourself a new one and use it within a few minutes.";
    case "invalid":
    case "invalid_link":
    case "code_invalid":
    case "verification_code_invalid":
      return "That confirmation link isn't valid any more. Open the newest email from Not Organic, or send a new one.";
    case "rate_limited":
    case "verification_rate_limited":
      return "Not Organic is limiting confirmation attempts. Wait a minute, then try again.";
    case "email_taken":
    case "email_in_use":
      return "That address already belongs to another Not Organic account. Use a different address.";
    case "cancelled":
    case "access_denied":
      return "Confirmation was cancelled. Your email is still unconfirmed.";
    default:
      return "Not Organic couldn't confirm your email. Try again, or contact support with the reference below.";
  }
}

/* ── Hosted page ─────────────────────────────────────────────── */

/**
 * The hosted page returns to Twyne's allow-listed callback. Only https portal
 * links are opened; anything else yields null and the sheet hides the link.
 */
export function confirmationPortalUrl(
  url: string | undefined | null,
  origin: string,
): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password)
      return null;
    parsed.searchParams.set(
      "return_to",
      `${origin}${NOTORGANIC_CALLBACK_PATH}`,
    );
    return parsed.href;
  } catch {
    return null;
  }
}

/** A same-origin path to come back to after the hosted page. */
export function safeReturnPath(value: unknown): string | null {
  if (
    typeof value !== "string" ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.includes("\\") ||
    value.startsWith(NOTORGANIC_CALLBACK_PATH) ||
    [...value].some((character) => {
      const code = character.charCodeAt(0);
      return code < 32 || code === 127;
    })
  )
    return null;
  return value;
}

/* ── Request bus ─────────────────────────────────────────────── */

let nextRequestId = 1;
const pendingCallbacks = new Map<number, () => unknown>();

/**
 * Ask the mounted confirm sheet to open. Resolves nothing: the sheet runs
 * `onConfirmed` itself once the address is confirmed.
 */
export function requestEmailConfirmation(
  request: ConfirmEmailRequest = {},
  target: Pick<EventTarget, "dispatchEvent"> | undefined = typeof window ===
  "undefined"
    ? undefined
    : window,
): number {
  const id = nextRequestId++;
  if (request.onConfirmed) pendingCallbacks.set(id, request.onConfirmed);
  target?.dispatchEvent(
    new CustomEvent<ConfirmEmailRequestDetail>(CONFIRM_EMAIL_REQUEST_EVENT, {
      detail: {
        id,
        verification: request.verification,
        resumeLabel: request.resumeLabel,
      },
    }),
  );
  return id;
}

/** The resume callback for a request, removed so it runs at most once. */
export function takeConfirmedCallback(id: number): (() => unknown) | undefined {
  const callback = pendingCallbacks.get(id);
  pendingCallbacks.delete(id);
  return callback;
}

export function discardConfirmedCallback(id: number): void {
  pendingCallbacks.delete(id);
}

/** Whether an application error is the provider's "confirm your email". */
export function needsEmailConfirmation(
  error: AppError | null | undefined,
): boolean {
  return (
    error?.code === "EMAIL_NOT_VERIFIED" ||
    error?.recovery.action === "confirm-email"
  );
}
