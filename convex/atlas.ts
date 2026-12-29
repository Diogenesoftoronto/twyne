/**
 * World Labs' Atlas, for the set, on the writer's own key.
 *
 * The key comes here once, is tried, sealed and stored. Nothing gives it back:
 * a browser only learns its last four characters. All that the set asks of
 * World Labs goes through this file, so the key is never anywhere a script on
 * a page could read it.
 *
 * Only `send` can cost anything, and the room calls it when the writer has
 * pressed the key that says what it costs and where it goes.
 *
 * World Labs' own words are never passed on, since an error can repeat the
 * request or the key. The room has its own for every kind of fault.
 */
import { makeFunctionReference } from "convex/server";
import { v } from "convex/values";
import {
  action,
  internalMutation,
  internalQuery,
  mutation,
  query,
  type ActionCtx,
} from "./_generated/server";
import {
  ATLAS_API,
  faultOf,
  MOST_BYTES,
  mostFollowing,
  readOperation,
  type AtlasFault,
} from "../src/utils/set/atlas/contract";
import { atlasJob, atlasOperation, type AtlasJob } from "./lib/atlasRequest";
import { consumeRateLimit, RATE_LIMITS, RateLimitError } from "./lib/rateLimit";
import { canSeal, seal, unseal } from "./lib/sealed";

const storedRef = makeFunctionReference<
  "query",
  { ownerId: string },
  { iv: ArrayBuffer; sealed: ArrayBuffer } | null
>("atlas:stored");
const storeRef = makeFunctionReference<
  "mutation",
  {
    ownerId: string;
    iv: ArrayBuffer;
    sealed: ArrayBuffer;
    lastFour: string;
  },
  null
>("atlas:store");

/** A caption, not a chapter. */
const MOST_PROMPT = 8_000;
/** What is carried through here at once when a browser is not let in itself. */
const MOST_CARRIED = 6 * 1024 * 1024;
const ID = /^[A-Za-z0-9_-]{1,160}$/;

type Bad = { ok: false; fault: AtlasFault; after?: number };
const bad = (fault: AtlasFault, after?: number): Bad => ({
  ok: false,
  fault,
  ...(after === undefined ? {} : { after }),
});

const answered = <T extends Parameters<typeof v.object>[0][string]>(value: T) =>
  v.union(
    v.object({ ok: v.literal(true), value }),
    v.object({
      ok: v.literal(false),
      fault: v.string(),
      after: v.optional(v.number()),
    }),
  );

const base = () =>
  (process.env.WORLDLABS_API_URL?.trim() || ATLAS_API).replace(/\/+$/, "");

function waitAsked(response: Response): number | undefined {
  const header = response.headers.get("retry-after");
  if (!header) return undefined;
  const seconds = Number(header);
  const ms = Number.isFinite(seconds)
    ? seconds * 1000
    : Date.parse(header) - Date.now();
  return ms > 0 ? Math.min(ms, 5 * 60_000) : undefined;
}

async function codeOf(response: Response): Promise<string | undefined> {
  try {
    const { code } = (await response.json()) as { code?: unknown };
    return typeof code === "string" && /^[A-Z_]{1,64}$/.test(code)
      ? code
      : undefined;
  } catch {
    return undefined;
  }
}

async function call(
  key: string,
  path: string,
  body?: unknown,
  { headers = {}, ms = 25_000 }: { headers?: HeadersInit; ms?: number } = {},
): Promise<{ ok: true; value: unknown } | Bad> {
  let response: Response;
  try {
    response = await fetch(`${base()}${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        ...headers,
        "WLT-Api-Key": key,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(ms),
    });
  } catch {
    return bad("unreachable");
  }
  if (!response.ok)
    return bad(
      faultOf(response.status, await codeOf(response)),
      waitAsked(response),
    );
  try {
    return { ok: true, value: await response.json() };
  } catch {
    return bad("down");
  }
}

/** The writer's key, opened for one request. */
async function withKey(
  ctx: ActionCtx,
  limit: keyof Pick<typeof RATE_LIMITS, "atlasSend" | "atlasAsk">,
): Promise<{ ok: true; key: string } | Bad> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return bad("signed-out");
  if (!canSeal()) return bad("not-set-up");
  const ownerId = identity.tokenIdentifier;
  try {
    await consumeRateLimit(ctx, {
      action: limit,
      identifier: ownerId,
      ...RATE_LIMITS[limit],
    });
  } catch (error) {
    if (error instanceof RateLimitError)
      return bad("too-fast", error.retryAfterMs);
    throw error;
  }
  const row = await ctx.runQuery(storedRef, { ownerId });
  if (!row) return bad("no-key");
  const key = await unseal(row, ownerId);
  return key ? { ok: true, key } : bad("no-key");
}

/* ── The key ────────────────────────────────────────────────────── */

export const access = query({
  args: {},
  returns: v.union(
    v.null(),
    v.object({
      ready: v.boolean(),
      key: v.union(
        v.null(),
        v.object({ lastFour: v.string(), savedAt: v.number() }),
      ),
    }),
  ),
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    const row = await ctx.db
      .query("atlasKeys")
      .withIndex("by_ownerId", (q) => q.eq("ownerId", identity.tokenIdentifier))
      .unique();
    return {
      ready: canSeal(),
      key: row && { lastFour: row.lastFour, savedAt: row.savedAt },
    };
  },
});

export const stored = internalQuery({
  args: { ownerId: v.string() },
  returns: v.union(v.null(), v.object({ iv: v.bytes(), sealed: v.bytes() })),
  handler: async (ctx, { ownerId }) => {
    const row = await ctx.db
      .query("atlasKeys")
      .withIndex("by_ownerId", (q) => q.eq("ownerId", ownerId))
      .unique();
    return row && { iv: row.iv, sealed: row.sealed };
  },
});

export const store = internalMutation({
  args: {
    ownerId: v.string(),
    iv: v.bytes(),
    sealed: v.bytes(),
    lastFour: v.string(),
  },
  returns: v.null(),
  handler: async (ctx, row) => {
    const before = await ctx.db
      .query("atlasKeys")
      .withIndex("by_ownerId", (q) => q.eq("ownerId", row.ownerId))
      .unique();
    const next = { ...row, savedAt: Date.now() };
    if (before) await ctx.db.replace("atlasKeys", before._id, next);
    else await ctx.db.insert("atlasKeys", next);
    return null;
  },
});

/** Try a key with a question that costs nothing, and keep it if it is good. */
export const keepKey = action({
  args: { key: v.string() },
  returns: answered(v.object({ lastFour: v.string() })),
  handler: async (ctx, { key: given }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return bad("signed-out");
    if (!canSeal()) return bad("not-set-up");
    const key = given.trim();
    if (!/^[\x21-\x7e]{12,512}$/.test(key)) return bad("key");
    const ownerId = identity.tokenIdentifier;
    try {
      await consumeRateLimit(ctx, {
        action: "atlasKey",
        identifier: ownerId,
        ...RATE_LIMITS.atlasKey,
      });
    } catch (error) {
      if (error instanceof RateLimitError)
        return bad("too-fast", error.retryAfterMs);
      throw error;
    }
    const tried = await call(key, "/operations?pageSize=1");
    if (!tried.ok) return tried;
    const lastFour = key.slice(-4);
    await ctx.runMutation(storeRef, {
      ownerId,
      ...(await seal(key, ownerId)),
      lastFour,
    });
    return { ok: true as const, value: { lastFour } };
  },
});

export const forgetKey = mutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    const row = await ctx.db
      .query("atlasKeys")
      .withIndex("by_ownerId", (q) => q.eq("ownerId", identity.tokenIdentifier))
      .unique();
    if (row) await ctx.db.delete("atlasKeys", row._id);
    return null;
  },
});

/* ── The work ───────────────────────────────────────────────────── */

function base64(buffer: ArrayBuffer): string {
  const all = new Uint8Array(buffer);
  let text = "";
  for (let at = 0; at < all.length; at += 0x8000)
    text += String.fromCharCode(...all.subarray(at, at + 0x8000));
  return btoa(text);
}

/** Put a picture in the writer's own World Labs project. Costs nothing. */
export const bring = action({
  args: {
    file: v.bytes(),
    contentType: v.union(
      v.literal("image/png"),
      v.literal("image/jpeg"),
      v.literal("image/webp"),
    ),
  },
  returns: answered(v.object({ assetId: v.string() })),
  handler: async (ctx, { file, contentType }) => {
    if (!file.byteLength || file.byteLength > MOST_BYTES) return bad("too-big");
    const open = await withKey(ctx, "atlasAsk");
    if (!open.ok) return open;
    const made = await call(
      open.key,
      "/assets",
      {
        asset: {
          displayName: "A set in Twyne",
          base64: `data:${contentType};base64,${base64(file)}`,
          unlisted: true,
        },
      },
      { ms: 60_000 },
    );
    if (!made.ok) return made;
    const { id } = made.value as { id?: unknown };
    return typeof id === "string" && ID.test(id)
      ? { ok: true as const, value: { assetId: id } }
      : bad("down");
  },
});

function tooMuch({ task, request }: AtlasJob): boolean {
  if ("prompt" in request && request.prompt.length > MOST_PROMPT) return true;
  switch (task) {
    case "atlasChisel":
      return (
        !request.targetFrames.length ||
        request.targetFrames.length >
          mostFollowing(request.contextFrames.length)
      );
    case "images2PosedRGBD":
      return request.frames.length !== 1;
    case "atlasGenerate":
      return (
        request.targetCameras.length > 16 || request.contextFrames.length > 8
      );
    case "posedImages2Splats":
      return request.posedFrames.length < 2 || request.posedFrames.length > 32;
  }
}

/**
 * Start a job, or find the one that was started under the same number. This
 * is what World Labs charges the writer's account for.
 */
export const send = action({
  args: { job: atlasJob, sendKey: v.string() },
  returns: answered(atlasOperation),
  handler: async (ctx, { job, sendKey }) => {
    if (!ID.test(sendKey) || tooMuch(job)) return bad("refused");
    const open = await withKey(ctx, "atlasSend");
    if (!open.ok) return open;
    const sent = await call(open.key, `/tasks:${job.task}`, job.request, {
      headers: { "Idempotency-Key": sendKey },
      ms: 70_000,
    });
    if (!sent.ok) return sent;
    const operation = readOperation(sent.value);
    return operation ? { ok: true as const, value: operation } : bad("down");
  },
});

export const look = action({
  args: { operationId: v.string() },
  returns: answered(atlasOperation),
  handler: async (ctx, { operationId }) => {
    if (!ID.test(operationId)) return bad("gone");
    const open = await withKey(ctx, "atlasAsk");
    if (!open.ok) return open;
    const seen = await call(open.key, `/operations/${operationId}`);
    if (!seen.ok) return seen;
    const operation = readOperation(seen.value);
    return operation ? { ok: true as const, value: operation } : bad("down");
  },
});

export const stop = action({
  args: { operationId: v.string(), stopKey: v.string() },
  returns: answered(v.null()),
  handler: async (ctx, { operationId, stopKey }) => {
    if (!ID.test(operationId) || !ID.test(stopKey) || stopKey.length > 36)
      return bad("gone");
    const open = await withKey(ctx, "atlasAsk");
    if (!open.ok) return open;
    const asked = await call(open.key, `/operations/${operationId}:cancel`, {
      requestId: stopKey,
      reason: "The writer stopped it.",
    });
    return asked.ok ? { ok: true as const, value: null } : asked;
  },
});

async function linkTo(
  key: string,
  assetId: string,
): Promise<{ ok: true; value: string } | Bad> {
  const made = await call(key, `/assets/${assetId}:createReadUrl`, {});
  if (!made.ok) return made;
  const { readUrl } = made.value as { readUrl?: unknown };
  return typeof readUrl === "string" &&
    (readUrl.startsWith("https://") || base().startsWith("http://127.0.0.1"))
    ? { ok: true, value: readUrl }
    : bad("down");
}

/** A fresh link to a file. Whoever has it can read that one file for a while. */
export const link = action({
  args: { assetId: v.string() },
  returns: answered(v.object({ url: v.string() })),
  handler: async (ctx, { assetId }) => {
    if (!ID.test(assetId)) return bad("gone");
    const open = await withKey(ctx, "atlasAsk");
    if (!open.ok) return open;
    const made = await linkTo(open.key, assetId);
    return made.ok ? { ok: true as const, value: { url: made.value } } : made;
  },
});

/** A file carried through here in parts, for when the browser is not let in itself. */
export const carry = action({
  args: { assetId: v.string(), from: v.optional(v.number()) },
  returns: answered(
    v.object({ part: v.bytes(), whole: v.number(), contentType: v.string() }),
  ),
  handler: async (ctx, { assetId, from = 0 }) => {
    if (!ID.test(assetId) || !Number.isSafeInteger(from) || from < 0)
      return bad("gone");
    const open = await withKey(ctx, "atlasAsk");
    if (!open.ok) return open;
    const made = await linkTo(open.key, assetId);
    if (!made.ok) return made;
    try {
      const response = await fetch(made.value, {
        headers: { Range: `bytes=${from}-${from + MOST_CARRIED - 1}` },
        signal: AbortSignal.timeout(60_000),
      });
      if (!response.ok) return bad(faultOf(response.status));
      const { headers } = response;
      // Asked for a part, a server may still answer with all of it.
      const inParts = response.status === 206;
      const whole = inParts
        ? Number(/\/(\d+)$/.exec(headers.get("content-range") ?? "")?.[1])
        : Number(headers.get("content-length") ?? 0);
      if (!inParts && whole > MOST_CARRIED) return bad("lost");
      const part = await response.arrayBuffer();
      if (part.byteLength > MOST_CARRIED || (inParts ? !whole : from > 0))
        return bad("lost");
      return {
        ok: true as const,
        value: {
          part,
          whole: inParts ? whole : part.byteLength,
          contentType:
            headers.get("content-type") ?? "application/octet-stream",
        },
      };
    } catch {
      return bad("unreachable");
    }
  },
});
