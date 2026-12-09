import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { authComponent, createAuth, isTrustedOrigin } from "./auth";
import { reportError } from "./lib/errors";
import { tokenIdentifierFromIssuerAndSubject } from "./lib/authIdentity";
import {
  isIntegrationAiOperation,
  runIntegrationAiOperation,
} from "./lib/integrationAiRequests";

/* ── Shared-Lix auth helpers ───────────────────────────────────────
 * The /lsp/* routes are hit by the Lix SDK's sync process, which uses raw
 * fetch. We can't rely on Convex's automatic ctx.auth identity here; instead
 * we verify the better-auth session cookie (or the cross-domain
 * Better-Auth-Cookie header) and only let accepted collaborators read or
 * write a shared document. */

/** Verify the caller's Better Auth session and return its Convex identity key. */
async function getAuthenticatedTokenIdentifier(
  ctx: any,
  request: Request,
): Promise<string | null> {
  try {
    const auth = createAuth(ctx);
    // The cross-domain client sends the session via the Better-Auth-Cookie
    // header; better-auth's session middleware reads the Cookie header. Fold
    // the former into the latter so verification works regardless of whether
    // the request flows through the registered auth handler.
    const headers = new Headers(request.headers);
    const crossDomainCookie = headers.get("better-auth-cookie");
    if (crossDomainCookie && !headers.get("cookie")) {
      headers.set("cookie", crossDomainCookie);
    }
    const session = await (auth as any).api.getSession({
      headers,
      query: { disableCookieCache: true },
    });
    return tokenIdentifierFromIssuerAndSubject(
      process.env.CONVEX_SITE_URL,
      session?.user?.id,
    );
  } catch {
    return null;
  }
}

/** Extract the lix_id from the JSON body of get/pull/push requests. */
function getLixIdFromBody(path: string, body: ArrayBuffer): string | null {
  if (path === "/lsp/new-v1") return null;
  if (body.byteLength === 0) return null;
  try {
    const json = JSON.parse(new TextDecoder().decode(body));
    return typeof json?.lix_id === "string" ? json.lix_id : null;
  } catch {
    return null;
  }
}

const http = httpRouter();

authComponent.registerRoutes(http, createAuth, { cors: true });

/* ── CLI / MCP integration API ─────────────────────────────────────
 * The local tools use a personal bearer token created from Settings. The
 * database stores only its SHA-256 digest; after resolving that digest here,
 * every operation runs through an internal function with the verified owner.
 */

const INTEGRATION_INCLUDES = new Set([
  "content",
  "brief",
  "feedback",
  "rubric",
  "suggestions",
  "citations",
]);
const DEFAULT_INTEGRATION_INCLUDES = [...INTEGRATION_INCLUDES];
const MAX_INTEGRATION_BODY_BYTES = 2 * 1024 * 1024;

function integrationJson(data: unknown, status = 200): Response {
  return Response.json(data, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

function integrationError(message: string, status: number): Response {
  return integrationJson({ ok: false, error: message }, status);
}

function integrationPublicError(error: unknown): string {
  const message =
    (error instanceof Error ? error.message : "")
      .split("\n", 1)[0]
      ?.replace(/^.*Uncaught Error:\s*/, "")
      .trim() ?? "";
  const safeFragments = [
    "is required",
    "must be",
    "characters or fewer",
    "changed since it was read",
    "can hold at most",
    "At most 100 citations",
    "Each citation",
    "Too many requests",
  ];
  return safeFragments.some((fragment) => message.includes(fragment))
    ? message
    : "Integration request failed";
}

const APPLICATION_ERROR_STATUS: Record<string, number> = {
  authentication_required: 401,
  permission_denied: 403,
  email_not_verified: 403,
  validation_failed: 400,
  not_found: 404,
  conflict: 409,
  rate_limited: 429,
  configuration_required: 503,
  provider_unavailable: 503,
  malformed_response: 502,
  timeout: 504,
};

/** `applicationError` payloads survive the action boundary as `error.data`. */
function integrationApplicationError(
  error: unknown,
): { code: string; message: string; status: number } | null {
  const data = (error as { data?: unknown } | null)?.data;
  if (!data || typeof data !== "object") return null;
  const { code, message } = data as { code?: unknown; message?: unknown };
  if (typeof code !== "string" || typeof message !== "string") return null;
  return { code, message, status: APPLICATION_ERROR_STATUS[code] ?? 500 };
}

function integrationRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function integrationString(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`${field} is required`);
  }
  return value.trim();
}

async function integrationTokenHash(token: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(token),
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

http.route({
  path: "/api/integrations/v1",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const authorization = request.headers.get("authorization") ?? "";
    const token = authorization.startsWith("Bearer ")
      ? authorization.slice("Bearer ".length).trim()
      : "";
    if (!token.startsWith("twyne_pat_")) {
      return integrationError("A Twyne access token is required", 401);
    }

    const contentLength = Number(request.headers.get("content-length") ?? "0");
    if (contentLength > MAX_INTEGRATION_BODY_BYTES) {
      return integrationError("Request body is too large", 413);
    }
    const raw = await request.text();
    if (new TextEncoder().encode(raw).byteLength > MAX_INTEGRATION_BODY_BYTES) {
      return integrationError("Request body is too large", 413);
    }
    let body: Record<string, unknown> | null = null;
    try {
      body = integrationRecord(JSON.parse(raw));
    } catch {
      return integrationError("Request body must be valid JSON", 400);
    }
    if (!body) return integrationError("Request body must be an object", 400);

    const auth = await ctx.runQuery(internal.integrations.authenticate, {
      tokenHash: await integrationTokenHash(token),
    });
    if (!auth)
      return integrationError("Access token is invalid or revoked", 401);

    try {
      let data: unknown;
      switch (body.operation) {
        case "folios.list":
          data = await ctx.runQuery(internal.integrations.listFolios, {
            userId: auth.userId,
          });
          break;
        case "folios.get": {
          const requested = Array.isArray(body.include)
            ? body.include.filter(
                (value): value is string =>
                  typeof value === "string" && INTEGRATION_INCLUDES.has(value),
              )
            : DEFAULT_INTEGRATION_INCLUDES;
          data = await ctx.runQuery(internal.integrations.getFolio, {
            userId: auth.userId,
            folioId: integrationString(body.folioId, "folioId"),
            include: requested as Array<
              | "content"
              | "brief"
              | "feedback"
              | "rubric"
              | "suggestions"
              | "citations"
            >,
          });
          break;
        }
        case "folios.put": {
          const folio = integrationRecord(body.folio);
          if (!folio) throw new Error("folio must be an object");
          data = await ctx.runMutation(internal.integrations.putFolio, {
            userId: auth.userId,
            folio: {
              id: typeof folio.id === "string" ? folio.id : undefined,
              name: integrationString(folio.name, "folio.name"),
              type:
                folio.type === "draft" ||
                folio.type === "notes" ||
                folio.type === "outline"
                  ? folio.type
                  : undefined,
              createdAt:
                typeof folio.createdAt === "number"
                  ? folio.createdAt
                  : undefined,
              updatedAt:
                typeof folio.updatedAt === "number"
                  ? folio.updatedAt
                  : undefined,
              layout: folio.layout,
              header:
                typeof folio.header === "string" ? folio.header : undefined,
              footer:
                typeof folio.footer === "string" ? folio.footer : undefined,
            },
            html: typeof body.html === "string" ? body.html : undefined,
            brief: body.brief,
            expectedUpdatedAt:
              typeof body.expectedUpdatedAt === "number"
                ? body.expectedUpdatedAt
                : undefined,
          });
          break;
        }
        case "feedback.get":
          data = await ctx.runQuery(internal.integrations.getFeedback, {
            userId: auth.userId,
            folioId: integrationString(body.folioId, "folioId"),
          });
          break;
        case "citations.list":
          data = await ctx.runQuery(internal.integrations.listCitations, {
            userId: auth.userId,
            folioId:
              typeof body.folioId === "string" ? body.folioId : undefined,
            search: typeof body.search === "string" ? body.search : undefined,
          });
          break;
        case "citations.put":
          if (!Array.isArray(body.entries)) {
            throw new Error("entries must be an array");
          }
          data = await ctx.runMutation(internal.integrations.putCitations, {
            userId: auth.userId,
            folioId: integrationString(body.folioId, "folioId"),
            entries: body.entries,
          });
          break;
        case "folios.search":
          data = await ctx.runQuery(internal.integrations.searchFolios, {
            userId: auth.userId,
            search: integrationString(body.search, "search"),
            limit:
              typeof body.limit === "number" && Number.isFinite(body.limit)
                ? body.limit
                : 20,
          });
          break;
        default:
          // The model-backed operations: the room, rewrites, the rubric, the
          // dossier check and the interview, parsed and dispatched by
          // `lib/integrationAiRequests` so this block stays a switch.
          if (!isIntegrationAiOperation(body.operation)) {
            return integrationError("Unknown operation", 400);
          }
          data = await runIntegrationAiOperation(
            ctx,
            auth.userId,
            body.operation,
            body,
          );
          break;
      }
      return integrationJson({ ok: true, data });
    } catch (error) {
      // The AI cores throw structured application errors (`ConvexError` with
      // a code and a writer-facing message). Those messages are written to be
      // shown, so they pass through with a status that matches the code.
      const application = integrationApplicationError(error);
      if (application) {
        return integrationJson(
          { ok: false, error: application.message, code: application.code },
          application.status,
        );
      }
      const message = integrationPublicError(error);
      const status = message.includes("changed since it was read")
        ? 409
        : message.includes("Too many requests")
          ? 429
          : message === "Integration request failed"
            ? 500
            : 400;
      return integrationError(message, status);
    }
  }),
});

/* ── Lix server protocol relay ──────────────────────────────────────
 * The LSP routes. Each is a thin httpAction that authenticates the caller's
 * better-auth session, extracts the lix_id from the request body, and
 * forwards the raw body to `lixRelay.handleLspRequest` (a `"use node"` action
 * that runs the Lix SDK). The action re-checks the caller's collaborator role
 * on the document before letting the Lix SDK read or mutate the blob, then
 * persists the updated blob and returns the serialized response.
 *
 * `new-v1` is not exposed here — shared documents are created through the
 * authenticated `shareFolio` action so collaboration metadata is always set
 * up alongside the blob. */

const LSP_ROUTES = [
  "/lsp/new-v1",
  "/lsp/get-v1",
  "/lsp/push-v1",
  "/lsp/pull-v1",
];

/* The relay lives on the Convex site origin and the editor on twyne.love, so
 * every call is cross-origin. Its JSON body and Better-Auth-Cookie header make
 * the browser ask first; without an answer here it never sends the request, and
 * without Allow-Origin on the reply it hides the response from the page. The
 * session travels in that header, never as a cookie, so credentials stay off. */
function lspCorsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get("origin");
  return isTrustedOrigin(origin)
    ? { "Access-Control-Allow-Origin": origin!, Vary: "Origin" }
    : { Vary: "Origin" };
}

function withLspCors(request: Request, response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(lspCorsHeaders(request)))
    headers.set(name, value);
  return new Response(response.body, { status: response.status, headers });
}

for (const path of LSP_ROUTES) {
  http.route({
    path,
    method: "OPTIONS",
    handler: httpAction(async (_ctx, request) => {
      const cors = lspCorsHeaders(request);
      if (!cors["Access-Control-Allow-Origin"])
        return new Response(null, { status: 403, headers: cors });
      return new Response(null, {
        status: 204,
        headers: {
          ...cors,
          "Access-Control-Allow-Methods": "POST",
          "Access-Control-Allow-Headers": "Content-Type, Better-Auth-Cookie",
          "Access-Control-Max-Age": "86400",
        },
      });
    }),
  });

  http.route({
    path,
    method: "POST",
    handler: httpAction(async (ctx, request) => {
      // Shared documents are never created via the LSP new-v1 route; sharing
      // is done through the authenticated shareFolio action. Block this path
      // so we don't create orphaned blobs without collaboration metadata.
      if (path === "/lsp/new-v1") {
        return withLspCors(request, new Response("not found", { status: 404 }));
      }

      const body = await request.arrayBuffer().catch(() => new ArrayBuffer(0));
      const lixId = getLixIdFromBody(path, body);
      if (!lixId) {
        return withLspCors(
          request,
          new Response("missing lix_id", { status: 400 }),
        );
      }

      const userId = await getAuthenticatedTokenIdentifier(ctx, request);
      if (!userId) {
        return withLspCors(
          request,
          new Response("unauthorized", { status: 401 }),
        );
      }

      try {
        const result = await ctx.runAction(internal.lixRelay.handleLspRequest, {
          path,
          method: "POST",
          body,
          lixId,
          userId,
        });
        return withLspCors(
          request,
          new Response(result.body ? new Blob([result.body]) : null, {
            status: result.status,
            headers: result.headers,
          }),
        );
      } catch (err) {
        // A relay failure drops a multiplayer change-set silently; report
        // so we have a signal before a collaborator notices data loss.
        reportError({
          feature: "lixRelay.lsp",
          error: err,
          context: { path, lixId },
        });
        return withLspCors(
          request,
          new Response("relay error", { status: 502 }),
        );
      }
    }),
  });
}

export default http;
