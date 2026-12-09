/**
 * Browser half of "Continue with Not Organic" — the only Twyne sign-in.
 *
 * PKCE against id.notorganic.info. The browser only keeps the verifier and
 * state; the code is redeemed by Convex (`/sign-in/notorganic`), which verifies
 * the DID and issues the Twyne session.
 */
import {
  claimBriefDraftHandoff,
  FLUSH_BRIEF_DRAFT,
  prepareBriefDraftHandoff,
  type BriefDraftHandoff,
} from "./brief-form-draft";

export const NOTORGANIC_SIGN_IN_ATTEMPT = "twyne:notorganic-sign-in";
export const NOTORGANIC_CALLBACK_PATH = "/auth/notorganic/";

export interface NotOrganicSignInAttempt {
  state: string;
  verifier: string;
  expiresAt: number;
  origin: string;
  /** Where to land after the session is issued. Same-origin path only. */
  returnTo: string;
  briefDraft?: BriefDraftHandoff;
}

const encode = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

function safeReturnTo(value: string | undefined): string {
  if (
    typeof value !== "string" ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.includes("\\") ||
    [...value].some((character) => {
      const code = character.charCodeAt(0);
      return code < 32 || code === 127;
    })
  )
    return "/";
  return value;
}

export interface BeginSignInOptions {
  /**
   * The writer explicitly asked to use a different Not Organic account. Only
   * then does the portal show its account chooser; otherwise a writer coming
   * back from confirming their email continues as themselves.
   */
  switchAccount?: boolean;
}

export async function beginNotOrganicSignIn(
  origin: string,
  returnTo?: string,
  options: BeginSignInOptions = {},
): Promise<{ attempt: NotOrganicSignInAttempt; url: string }> {
  const verifier = encode(crypto.getRandomValues(new Uint8Array(32)));
  const state = encode(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = encode(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)),
    ),
  );
  const url = new URL("https://id.notorganic.info/authorize");
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: origin,
    redirect_uri: `${origin}${NOTORGANIC_CALLBACK_PATH}`,
    code_challenge_method: "S256",
    code_challenge: challenge,
    state,
    scope: "wallet:read",
    product: "twyne",
    // Twyne sign-out does not clear the portal's session, so "Use a different
    // account" asks the portal for its chooser. Never by default: it would
    // bounce a writer who just confirmed their email back to a chooser.
    ...(options.switchAccount ? { prompt: "select_account" } : {}),
  }).toString();
  return {
    attempt: {
      state,
      verifier,
      expiresAt: Date.now() + 600_000,
      origin,
      returnTo: safeReturnTo(returnTo),
    },
    url: url.href,
  };
}

export type NotOrganicCallback =
  | { kind: "code"; code: string; verifier: string }
  /** The hosted confirm page sent the writer back: the email is confirmed. */
  | { kind: "confirmed" }
  /** The hosted confirm page could not confirm; `errorCode` says why. */
  | {
      kind: "confirmation_error";
      errorCode: string | null;
      supportId: string | null;
    };

const CALLBACK_TOKEN = /^[A-Za-z0-9._:-]{1,128}$/;

function callbackToken(value: string | null): string | null {
  return value && CALLBACK_TOKEN.test(value) ? value : null;
}

/**
 * A return from Not Organic's hosted confirm page, or null when this is an
 * ordinary authorization callback. Needs no saved attempt: the writer may
 * have opened the page from the confirm sheet while already signed in.
 */
export function readEmailConfirmationReturn(
  url: URL,
): Exclude<NotOrganicCallback, { kind: "code" }> | null {
  if (url.pathname !== NOTORGANIC_CALLBACK_PATH) return null;
  // An authorization code wins: the portal may finish /authorize after
  // confirming, and that callback signs the writer in directly.
  if (url.searchParams.has("code")) return null;
  if (url.searchParams.has("confirmation_error"))
    return {
      kind: "confirmation_error",
      errorCode: callbackToken(url.searchParams.get("confirmation_error")),
      supportId: callbackToken(url.searchParams.get("support_id")),
    };
  if (url.searchParams.get("confirmed") === "1") return { kind: "confirmed" };
  return null;
}

/**
 * Words for an `?error=` the portal put on the callback. The portal's
 * `error_description` is never shown: it is untrusted text in a URL.
 */
function authorizationRefusal(error: string | null): SignInRefusedError {
  const code = callbackToken(error);
  if (code === "email_not_verified")
    return new SignInRefusedError({
      message:
        "Confirm your email. Not Organic needs you to confirm your address before Twyne can sign you in.",
      code: "email_not_verified",
      recovery: "confirm_email",
      stage: "sign-in:authorize",
      upstreamCode: code,
    });
  if (code === "access_denied")
    return new SignInRefusedError({
      message: "Signing in was cancelled. Nothing changed.",
      code: "access_denied",
      stage: "sign-in:authorize",
      upstreamCode: code,
    });
  return new SignInRefusedError({
    message:
      "Not Organic couldn't finish signing you in. Please sign in again.",
    stage: "sign-in:authorize",
    ...(code ? { upstreamCode: code } : {}),
  });
}

export function readNotOrganicCallback(
  attempt: NotOrganicSignInAttempt | null,
  url: URL,
): NotOrganicCallback {
  const confirmation = readEmailConfirmationReturn(url);
  if (confirmation) return confirmation;
  if (
    url.pathname === NOTORGANIC_CALLBACK_PATH &&
    url.searchParams.has("error") &&
    (!attempt || url.searchParams.get("state") === attempt.state)
  )
    throw authorizationRefusal(url.searchParams.get("error"));
  if (
    !attempt ||
    typeof attempt.state !== "string" ||
    !attempt.state ||
    typeof attempt.verifier !== "string" ||
    !/^[A-Za-z0-9._~-]{43,128}$/.test(attempt.verifier) ||
    !Number.isFinite(attempt.expiresAt) ||
    Date.now() >= attempt.expiresAt ||
    url.origin !== attempt.origin ||
    url.pathname !== NOTORGANIC_CALLBACK_PATH ||
    url.hash ||
    url.searchParams.getAll("state").length !== 1 ||
    url.searchParams.get("state") !== attempt.state
  ) {
    throw new Error(
      "This sign-in attempt expired or belongs to another tab. Please sign in again.",
    );
  }
  const error = url.searchParams.get("error");
  if (error) {
    const supportId = url.searchParams.get("support_id") ?? undefined;
    if (error === "email_not_verified") {
      throw new SignInRefusedError({
        message:
          "Confirm your email address in your Not Organic account before signing in to Twyne.",
        stage: "callback",
        upstreamStatus: 403,
        upstreamCode: "email_not_verified",
        referenceId: supportId,
      });
    }
    if (error === "verification_unknown") {
      throw new SignInRefusedError({
        message:
          "Not Organic couldn't check whether your email address is confirmed. Verify your email or try signing in again.",
        stage: "callback",
        upstreamStatus: 503,
        upstreamCode: "verification_unknown",
        referenceId: supportId,
      });
    }
    if (error === "access_denied") {
      throw new SignInRefusedError({
        message: "Sign-in was cancelled before Twyne was connected.",
        stage: "callback",
        upstreamCode: "access_denied",
        referenceId: supportId,
      });
    }
    throw new Error(
      "This sign-in attempt expired or belongs to another tab. Please sign in again.",
    );
  }
  if (
    url.searchParams.getAll("code").length !== 1 ||
    !url.searchParams.get("code")
  ) {
    throw new Error(
      "This sign-in attempt expired or belongs to another tab. Please sign in again.",
    );
  }
  return {
    kind: "code",
    code: url.searchParams.get("code")!,
    verifier: attempt.verifier,
  };
}

/** Redirect to Not Organic. Resolves only if the redirect could not start. */
export async function startNotOrganicSignIn(
  returnTo?: string,
  options: BeginSignInOptions = {},
): Promise<void> {
  const { attempt, url } = await beginNotOrganicSignIn(
    location.origin,
    returnTo ?? location.pathname + location.search,
    options,
  );
  window.dispatchEvent(new Event(FLUSH_BRIEF_DRAFT));
  attempt.briefDraft = prepareBriefDraftHandoff(sessionStorage);
  sessionStorage.setItem(NOTORGANIC_SIGN_IN_ATTEMPT, JSON.stringify(attempt));
  location.assign(url);
}

/** Finish the redirect on the callback page; returns where to go next. */
export async function completeNotOrganicSignIn(
  url: URL,
  dependencies: {
    storage?: Pick<Storage, "getItem" | "removeItem"> &
      Partial<Pick<Storage, "setItem">>;
    client?: {
      $fetch: (
        path: string,
        options: {
          method: "POST";
          body: { code: string; verifier: string; origin: string };
        },
      ) => Promise<{ data?: unknown; error?: unknown }>;
      getSession: (options: {
        query: { disableCookieCache: true };
      }) => Promise<{ data?: unknown; error?: unknown }>;
    };
  } = {},
): Promise<string> {
  const storage = dependencies.storage ?? sessionStorage;
  const saved = storage.getItem(NOTORGANIC_SIGN_IN_ATTEMPT);
  storage.removeItem(NOTORGANIC_SIGN_IN_ATTEMPT);
  if (!saved) {
    // A portal refusal still deserves its own words without an attempt.
    if (url.searchParams.has("error")) readNotOrganicCallback(null, url);
    throw new Error("Start signing in again from Twyne.");
  }
  let attempt: NotOrganicSignInAttempt;
  try {
    attempt = JSON.parse(saved) as NotOrganicSignInAttempt;
  } catch {
    throw new Error("Start signing in again from Twyne.");
  }
  const callback = readNotOrganicCallback(attempt, url);
  if (callback.kind !== "code") {
    // The callback page reads confirmation returns before calling this.
    throw new Error("Start signing in again from Twyne.");
  }
  const args = { code: callback.code, verifier: callback.verifier };
  const client =
    dependencies.client ?? (await import("./auth-client")).authClient;
  const result = await client.$fetch("/sign-in/notorganic", {
    method: "POST",
    body: { ...args, origin: attempt.origin },
  });
  if (result?.error) throw new SignInRefusedError(result.error);
  // The crossDomain client stores the new session cookie; refresh the atom.
  const refreshed = await client.getSession({
    query: { disableCookieCache: true },
  });
  const issuedUser = record(record(result?.data)?.user);
  const sessionData = record(refreshed?.data);
  const session = record(sessionData?.session);
  const user = record(sessionData?.user);
  if (
    refreshed?.error ||
    typeof issuedUser?.id !== "string" ||
    !issuedUser.id ||
    !session ||
    typeof session.id !== "string" ||
    !session.id ||
    session.userId !== issuedUser.id ||
    user?.id !== issuedUser.id
  ) {
    throw new Error(
      "Twyne could not confirm your session. Please sign in again.",
    );
  }
  if (storage.setItem)
    claimBriefDraftHandoff(
      storage as Storage,
      attempt.briefDraft,
      issuedUser.id,
    );
  return safeReturnTo(attempt.returnTo);
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/**
 * A refused sign-in with what the server could say about it. The message is
 * already writer-facing; `referenceId` matches the Convex log line
 * `[twyne:notorganic.signIn]`, and `upstreamCode` is Not Organic's reason.
 */
export class SignInRefusedError extends Error {
  readonly referenceId?: string;
  readonly stage?: string;
  readonly upstreamStatus?: number;
  readonly upstreamCode?: string;
  /** Twyne's application code, e.g. `email_not_verified`. */
  readonly code?: string;
  readonly recovery?: string;
  /** Hints for the confirm sheet (never a ticket). */
  readonly verification?: {
    url?: string;
    emailHint?: string;
    resendAvailableAt?: number;
  };
  constructor(raw: unknown) {
    const r = (raw && typeof raw === "object" ? raw : {}) as Record<
      string,
      unknown
    >;
    const text = (k: string) =>
      typeof r[k] === "string" && r[k] ? (r[k] as string) : undefined;
    super(text("message") ?? "Not Organic could not verify this sign-in.");
    this.name = "SignInRefusedError";
    this.referenceId = text("referenceId");
    this.stage = text("stage");
    this.upstreamCode = text("upstreamCode");
    this.code = text("code");
    this.recovery = text("recovery");
    this.upstreamStatus =
      typeof r.upstreamStatus === "number" ? r.upstreamStatus : undefined;
    const v = record(r.verification);
    if (v) {
      const url = typeof v.url === "string" ? v.url : undefined;
      const emailHint =
        typeof v.emailHint === "string" ? v.emailHint : undefined;
      const resendAvailableAt =
        typeof v.resendAvailableAt === "number"
          ? v.resendAvailableAt
          : undefined;
      this.verification = {
        ...(url ? { url } : {}),
        ...(emailHint ? { emailHint } : {}),
        ...(resendAvailableAt ? { resendAvailableAt } : {}),
      };
    }
  }

  /** Not Organic refused because the writer's email is unconfirmed. */
  get needsEmailConfirmation(): boolean {
    return (
      this.code === "email_not_verified" ||
      this.upstreamCode === "email_not_verified" ||
      this.recovery === "confirm_email"
    );
  }
}
