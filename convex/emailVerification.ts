/**
 * Confirm-email actions for the browser's confirm sheet.
 *
 * Thin wrappers over `lib/emailVerification`: they resolve the signed-in
 * writer's linked DID, open a verification session (token or ticket, both
 * server-only) and return plain results. Expected outcomes — a wrong code,
 * an expired code, a resend cooldown, endpoints not yet shipped — are
 * values, not errors, so the sheet can answer them in place. Anything else
 * becomes a reported application error whose reference id matches the log.
 */
import { makeFunctionReference } from "convex/server";
import { v } from "convex/values";
import { action, type ActionCtx } from "./_generated/server";
import {
  applicationError,
  reportedApplicationError,
} from "./lib/applicationErrors";
import {
  changeVerificationEmail,
  confirmVerificationCode,
  getVerificationStatus,
  openVerificationSession,
  resendVerification,
  type VerificationSession,
} from "./lib/emailVerification";
import { notOrganicIssuer } from "./lib/notorganic";
import { upstreamContext } from "./lib/notorganicErrors";

const getLinkedDidBySubject = makeFunctionReference<
  "query",
  { productSubject: string },
  { did: string; sessionVersion: number } | null
>("providerIdentity:getLinkedDidBySubject");

const nullableNumber = v.union(v.number(), v.null());
const nullableString = v.union(v.string(), v.null());
const rateLimited = v.object({
  ok: v.literal(false),
  reason: v.literal("rate_limited"),
  retryAfterMs: v.number(),
});
const unsupported = v.object({
  ok: v.literal(false),
  reason: v.literal("unsupported"),
  portalUrl: nullableString,
});

async function withSession<T>(
  ctx: ActionCtx,
  operation: string,
  run: (session: VerificationSession) => Promise<T>,
  onUnsupported: (portalUrl: string | null) => T,
): Promise<T> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity)
    throw applicationError("authentication_required", { operation });
  const link = await ctx.runQuery(getLinkedDidBySubject, {
    productSubject: identity.subject || identity.tokenIdentifier,
  });
  if (!link) throw applicationError("authentication_required", { operation });
  try {
    const opened = await openVerificationSession(link, {
      issuer: notOrganicIssuer(),
    });
    if (!opened.ok) return onUnsupported(opened.portalUrl);
    return await run(opened.session);
  } catch (error) {
    const upstream = upstreamContext(error);
    throw reportedApplicationError(
      `emailVerification.${operation}`,
      "provider_unavailable",
      error,
      {
        title: "Not Organic couldn't answer",
        message:
          "Twyne couldn't reach your Not Organic account just now. Nothing was changed; try again in a moment.",
        provider: "notorganic",
        operation: `confirm-email:${operation}`,
        ...upstream,
      },
      { provider: "notorganic", stage: operation, ...upstream },
    );
  }
}

export const status = action({
  args: {},
  returns: v.union(
    v.object({
      supported: v.literal(true),
      confirmed: v.boolean(),
      emailHint: nullableString,
      sentAt: nullableNumber,
      resendAvailableAt: nullableNumber,
      portalUrl: nullableString,
    }),
    v.object({ supported: v.literal(false), portalUrl: nullableString }),
  ),
  handler: (ctx) =>
    withSession(ctx, "status", getVerificationStatus, (portalUrl) => ({
      supported: false as const,
      portalUrl,
    })),
});

export const resend = action({
  args: {},
  returns: v.union(
    v.object({
      ok: v.literal(true),
      sentAt: nullableNumber,
      resendAvailableAt: nullableNumber,
    }),
    rateLimited,
    unsupported,
  ),
  handler: (ctx) =>
    withSession(
      ctx,
      "resend",
      async (session) => {
        const result = await resendVerification(session);
        return result.ok || result.reason === "rate_limited"
          ? result
          : { ...result, portalUrl: session.verification?.url ?? null };
      },
      (portalUrl) => ({
        ok: false as const,
        reason: "unsupported" as const,
        portalUrl,
      }),
    ),
});

export const confirm = action({
  args: { code: v.string() },
  returns: v.union(
    v.object({ ok: v.literal(true) }),
    v.object({
      ok: v.literal(false),
      reason: v.union(v.literal("invalid"), v.literal("expired")),
    }),
    rateLimited,
    unsupported,
  ),
  handler: (ctx, args) =>
    withSession(
      ctx,
      "confirm",
      async (session) => {
        const result = await confirmVerificationCode(session, args.code.trim());
        if (result.ok || result.reason === "rate_limited") return result;
        if (result.reason === "unsupported")
          return {
            ok: false as const,
            reason: "unsupported" as const,
            portalUrl: session.verification?.url ?? null,
          };
        return { ok: false as const, reason: result.reason };
      },
      (portalUrl) => ({
        ok: false as const,
        reason: "unsupported" as const,
        portalUrl,
      }),
    ),
});

export const changeEmail = action({
  args: { email: v.string() },
  returns: v.union(
    v.object({ ok: v.literal(true) }),
    v.object({ ok: v.literal(false), reason: v.literal("invalid_email") }),
    rateLimited,
    unsupported,
  ),
  handler: (ctx, args) =>
    withSession(
      ctx,
      "changeEmail",
      async (session) => {
        const result = await changeVerificationEmail(session, args.email);
        if (result.ok || result.reason === "rate_limited") return result;
        if (result.reason === "unsupported")
          return {
            ok: false as const,
            reason: "unsupported" as const,
            portalUrl: session.verification?.url ?? null,
          };
        return { ok: false as const, reason: result.reason };
      },
      (portalUrl) => ({
        ok: false as const,
        reason: "unsupported" as const,
        portalUrl,
      }),
    ),
});
