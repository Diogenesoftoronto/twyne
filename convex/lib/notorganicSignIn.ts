/**
 * Not Organic sign-in — the only way into a Twyne account.
 *
 * The browser runs PKCE against `id.notorganic.info` and posts the returned
 * code + verifier here. The code is redeemed server-side (no gateway CORS, no
 * caller-supplied DID), the verified DID is mapped to a Better Auth user via a
 * `notorganic` account row, and a normal Better Auth session is issued so every
 * Convex query keeps authenticating the way it always has.
 */
import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthEndpoint } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { z } from "zod";
import { ProviderLinkError, redeemProviderLink } from "./providerLink";
import { reportError } from "./errors";
import { describeUpstreamFailure } from "./upstreamFailure";

export const NOTORGANIC_PROVIDER_ID = "notorganic";
export const NOTORGANIC_SIGN_IN_PATH = "/auth/notorganic/";

export interface VerifiedNotOrganicAccount {
  did: string;
  sessionVersion: number;
  handle?: string;
  displayName?: string;
  /** Undefined leaves the stored avatar alone; null removes it. */
  avatarUrl?: string | null;
}

/** Preserve profile fields from the same DPoP-authenticated account proof. */
export async function redeemNotOrganicSignIn(
  input: { code: string; verifier: string },
  origin: string,
  issuer: string,
  fetchImpl: typeof fetch = fetch,
): Promise<VerifiedNotOrganicAccount> {
  let account: Record<string, unknown> | null = null;
  const verified = await redeemProviderLink(
    input,
    origin,
    issuer,
    (async (input: RequestInfo | URL, init?: RequestInit) => {
      const response = await fetchImpl(input, init);
      const url = input instanceof Request ? input.url : String(input);
      if (url === `${issuer}/v1/account` && response.ok) {
        const body: unknown = await response.clone().json();
        if (body !== null && typeof body === "object" && "account" in body) {
          const value = body.account;
          if (
            value !== null &&
            typeof value === "object" &&
            !Array.isArray(value)
          ) {
            account = value as Record<string, unknown>;
          }
        }
      }
      return response;
    }) as typeof fetch,
    NOTORGANIC_SIGN_IN_PATH,
  );
  // redeemProviderLink already checked the account DID, token product and
  // session version. Optional profile data never establishes identity.
  const profile = account as Record<string, unknown> | null;
  const displayName =
    typeof profile?.displayName === "string"
      ? profile.displayName.trim().slice(0, 256)
      : undefined;
  const avatarUrl = safeAvatarUrl(profile?.avatarUrl);
  return {
    ...verified,
    ...(displayName ? { displayName } : {}),
    ...(avatarUrl !== undefined ? { avatarUrl } : {}),
  };
}

function safeAvatarUrl(value: unknown): string | null | undefined {
  if (value === null || value === "") return null;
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

/**
 * Better Auth requires a unique email. Not Organic accounts don't hand one
 * over, so the user row carries an undeliverable, DID-derived placeholder.
 */
export async function placeholderEmailForDid(did: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(did),
  );
  const hex = Array.from(new Uint8Array(digest).slice(0, 16), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  return `${hex}@notorganic.invalid`;
}

export function notOrganicSignIn(options: {
  redeem: (input: {
    code: string;
    verifier: string;
    /** The browser origin that started PKCE; it is the gateway client_id. */
    origin: string;
  }) => Promise<VerifiedNotOrganicAccount>;
  /** Persist the DID ↔ user link used for wallet, inference and entitlement. */
  onSignedIn: (
    input: VerifiedNotOrganicAccount & { userId: string },
  ) => Promise<void>;
}) {
  return {
    id: "notorganic-sign-in",
    endpoints: {
      signInNotOrganic: createAuthEndpoint(
        "/sign-in/notorganic",
        {
          method: "POST",
          body: z.object({
            code: z.string().min(1).max(2048),
            verifier: z.string().regex(/^[A-Za-z0-9._~-]{43,128}$/),
            origin: z
              .string()
              .url()
              .max(256)
              .refine((value) => {
                try {
                  return new URL(value).origin === value;
                } catch {
                  return false;
                }
              }, "The sign-in origin must be an exact origin."),
          }),
        },
        async (ctx) => {
          const requestOrigin =
            ctx.request?.headers.get("origin") ?? ctx.headers?.get("origin");
          if (requestOrigin && requestOrigin !== ctx.body.origin) {
            throw new APIError("FORBIDDEN", {
              message: "This sign-in belongs to a different origin.",
            });
          }
          let verified: VerifiedNotOrganicAccount;
          try {
            verified = await options.redeem({
              ...ctx.body,
              origin: new URL(ctx.body.origin).origin,
            });
          } catch (error) {
            throw signInRefusal(error, new URL(ctx.body.origin).origin);
          }
          const adapter = ctx.context.internalAdapter;
          const name =
            verified.displayName?.trim() ||
            verified.handle?.trim() ||
            verified.did;
          const image = safeAvatarUrl(verified.avatarUrl);
          const account = await adapter.findAccountByProviderId(
            verified.did,
            NOTORGANIC_PROVIDER_ID,
          );
          let user = account
            ? await adapter.findUserById(account.userId)
            : null;
          if (!user) {
            user = await adapter.createUser({
              email: await placeholderEmailForDid(verified.did),
              name,
              emailVerified: false,
              ...(image !== undefined ? { image } : {}),
            });
            if (account) {
              await adapter.updateAccount(account.id, { userId: user.id });
            } else {
              await adapter.linkAccount({
                accountId: verified.did,
                providerId: NOTORGANIC_PROVIDER_ID,
                userId: user.id,
              });
            }
          } else {
            const update: { name?: string; image?: string | null } = {};
            if (
              (verified.displayName || verified.handle) &&
              user.name !== name
            ) {
              update.name = name;
            }
            if (image !== undefined && user.image !== image)
              update.image = image;
            if (Object.keys(update).length) {
              user = await adapter.updateUser(user.id, update);
            }
          }
          await options.onSignedIn({ ...verified, userId: user.id });
          const session = await adapter.createSession(user.id);
          await setSessionCookie(ctx, { session, user });
          return ctx.json({
            user: {
              id: user.id,
              name: user.name,
              image: user.image,
              did: verified.did,
            },
          });
        },
      ),
    },
  } satisfies BetterAuthPlugin;
}

/**
 * Why a sign-in was refused, in words the writer can act on, plus a
 * reference id that matches the `[twyne:notorganic.signIn]` log line.
 * The response body carries `code`, `stage`, `upstreamStatus`,
 * `upstreamCode` and `referenceId` so the callback page can show them.
 */
export function signInRefusal(error: unknown, origin: string): APIError {
  const referenceId = crypto.randomUUID();
  const link = error instanceof ProviderLinkError ? error : undefined;
  const stage = link ? `sign-in:${link.stage}` : "sign-in";
  reportError({
    feature: "notorganic.signIn",
    error,
    context: {
      referenceId,
      stage,
      clientOrigin: origin,
      ...(link?.failure
        ? {
            upstreamStatus: link.failure.status,
            ...(link.failure.code ? { upstreamCode: link.failure.code } : {}),
          }
        : {}),
    },
  });
  const described = link?.failure
    ? describeUpstreamFailure("Not Organic", link.failure)
    : undefined;
  const message = described
    ? `${described.title}. ${described.message}`
    : error instanceof Error
      ? error.message
      : "Not Organic could not verify this sign-in.";
  const verification = link?.failure?.verification;
  return new APIError(
    described?.code === "email_not_verified" ? "FORBIDDEN" : "UNAUTHORIZED",
    {
      message,
      code: described?.code ?? "authentication_failed",
      stage,
      referenceId,
      ...(described?.recovery ? { recovery: described.recovery } : {}),
      ...(link?.failure
        ? {
            upstreamStatus: link.failure.status,
            ...(link.failure.code ? { upstreamCode: link.failure.code } : {}),
          }
        : {}),
      // Hints for the confirm sheet. The ticket never leaves the server.
      ...(verification ? { verification: { ...verification } } : {}),
    },
  );
}
