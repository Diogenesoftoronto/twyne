/**
 * Pro entitlement — read from the writer's Not Organic wallet.
 *
 * Twyne no longer keeps its own subscription table: the plan lives on the
 * Not Organic account linked at sign-in (`providerIdentities`).
 *
 * `checkProEntitlement` says *why* a writer is not Pro: no plan, an
 * unconfirmed email, or a wallet Twyne could not reach. `userIsPro` keeps
 * the old fail-closed boolean for gates that only need free-tier limits.
 */
import type { ConvexError, Value } from "convex/values";
import { makeFunctionReference } from "convex/server";
import { hasCurrentTwynePlan } from "../../src/utils/subscription-plan";
import {
  applicationError,
  reportedApplicationError,
} from "./applicationErrors";
import { reportError } from "./errors";
import {
  issueNotOrganicAccessToken,
  notOrganicIssuer,
  providerJsonRequest,
} from "./notorganic";
import {
  isEmailNotVerified,
  upstreamContext,
  type NotOrganicApiError,
} from "./notorganicErrors";

type RunQueryCtx = {
  runQuery: (ref: any, args: any) => Promise<any>;
};

const getLinkedDidBySubject = makeFunctionReference<
  "query",
  { productSubject: string },
  { did: string; sessionVersion: number } | null
>("providerIdentity:getLinkedDidBySubject");

export type ProEntitlement =
  | { status: "pro" }
  | { status: "free"; reason: "not_linked" | "no_plan" }
  | { status: "email_not_verified"; failure: NotOrganicApiError }
  | { status: "unavailable"; error: unknown };

export interface EntitlementDependencies {
  issueToken?: typeof issueNotOrganicAccessToken;
  request?: typeof providerJsonRequest;
}

/** Whether the writer holds Pro, and if not, whether that is certain. */
export async function checkProEntitlement(
  ctx: RunQueryCtx,
  productSubject: string,
  dependencies: EntitlementDependencies = {},
): Promise<ProEntitlement> {
  const issueToken = dependencies.issueToken ?? issueNotOrganicAccessToken;
  const request = dependencies.request ?? providerJsonRequest;
  try {
    const link = await ctx.runQuery(getLinkedDidBySubject, { productSubject });
    if (!link) return { status: "free", reason: "not_linked" };
    const token = await issueToken({
      did: link.did,
      feature: "wallet",
      capabilities: ["wallet:read"],
      sessionVersion: link.sessionVersion,
    });
    const wallet = await request<unknown>(
      "/v1/wallet",
      token,
      {},
      { issuer: notOrganicIssuer(), feature: "wallet" },
    );
    return hasCurrentTwynePlan(wallet)
      ? { status: "pro" }
      : { status: "free", reason: "no_plan" };
  } catch (error) {
    if (isEmailNotVerified(error))
      return { status: "email_not_verified", failure: error };
    return { status: "unavailable", error };
  }
}

/** Whether the signed-in Twyne user (by Better Auth subject) holds Pro. */
export async function userIsPro(
  ctx: RunQueryCtx,
  productSubject: string,
): Promise<boolean> {
  const entitlement = await checkProEntitlement(ctx, productSubject);
  if (entitlement.status === "pro") return true;
  if (entitlement.status === "free") return false;
  // Fail closed, but say why: otherwise a paying writer who hits a wallet
  // outage is told they are not Pro and the cause is invisible.
  const error =
    entitlement.status === "email_not_verified"
      ? entitlement.failure
      : entitlement.error;
  reportError({
    feature: "entitlement.userIsPro",
    error,
    context: { kind: entitlement.status, ...upstreamContext(error) },
  });
  return false;
}

/**
 * The application error for a Pro gate the writer did not pass. Each case
 * reaches the browser as a typed `ConvexError` (never a redacted plain
 * Error) so it can offer the right fix: upgrade, confirm email, or retry.
 */
export function entitlementApplicationError(
  feature: string,
  entitlement: Exclude<ProEntitlement, { status: "pro" }>,
  copy: { proTitle: string; proMessage: string },
): ConvexError<Value> {
  switch (entitlement.status) {
    case "free":
      return applicationError("permission_denied", {
        title: copy.proTitle,
        message: copy.proMessage,
        kind: "pro_required",
        recovery: "upgrade",
        operation: feature,
      });
    case "email_not_verified": {
      const { failure } = entitlement;
      const upstream = upstreamContext(failure);
      return reportedApplicationError(
        feature,
        "email_not_verified",
        failure,
        {
          ...upstream,
          provider: "notorganic",
          operation: feature,
          stage: "entitlement",
          ...(failure.verification
            ? { verification: { ...failure.verification } }
            : {}),
        },
        { ...upstream, provider: "notorganic", stage: "entitlement" },
      );
    }
    case "unavailable": {
      const upstream = upstreamContext(entitlement.error);
      return reportedApplicationError(
        feature,
        "provider_unavailable",
        entitlement.error,
        {
          title: "Twyne couldn't check your plan",
          message:
            "Not Organic did not answer when Twyne checked your plan. Nothing changed; try again in a moment.",
          ...upstream,
          provider: "notorganic",
          operation: feature,
          stage: "entitlement",
        },
        { ...upstream, provider: "notorganic", stage: "entitlement" },
      );
    }
  }
}
