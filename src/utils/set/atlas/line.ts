/**
 * The way from the room to World Labs. Every question goes through Twyne's
 * server, which holds the key; only finished files are read straight from
 * World Labs, by a link that is good for that one file. If it does not let a
 * browser do that, they come through Twyne as well, in parts.
 */
import type { ConvexClient } from "convex/browser";
import { makeFunctionReference } from "convex/server";
import type {
  AtlasAsset,
  AtlasFault,
  AtlasOperation,
  AtlasRequests,
  AtlasTask,
} from "./contract";
import { MOST_BYTES } from "./contract";
import type { Answer, AtlasLine } from "./press";

export interface AtlasAccess {
  /** This Twyne can keep a key safely. */
  ready: boolean;
  key: { lastFour: string; savedAt: number } | null;
}

type Told<T> =
  | { ok: true; value: T }
  | { ok: false; fault: string; after?: number };
const action = <Args extends Record<string, unknown>, T>(name: string) =>
  makeFunctionReference<"action", Args, Told<T>>(`atlas:${name}`);

const refs = {
  access: makeFunctionReference<
    "query",
    Record<string, never>,
    AtlasAccess | null
  >("atlas:access"),
  forgetKey: makeFunctionReference<"mutation", Record<string, never>, null>(
    "atlas:forgetKey",
  ),
  keepKey: action<{ key: string }, { lastFour: string }>("keepKey"),
  bring: action<{ file: ArrayBuffer; contentType: string }, AtlasAsset>(
    "bring",
  ),
  send: action<
    {
      job: { task: AtlasTask; request: AtlasRequests[AtlasTask] };
      sendKey: string;
    },
    AtlasOperation
  >("send"),
  look: action<{ operationId: string }, AtlasOperation>("look"),
  stop: action<{ operationId: string; stopKey: string }, null>("stop"),
  link: action<{ assetId: string }, { url: string }>("link"),
  carry: action<
    { assetId: string; from: number },
    { part: ArrayBuffer; whole: number; contentType: string }
  >("carry"),
};

const heard = <T>(told: Told<T>): Answer<T> =>
  told.ok ? told : { ...told, fault: told.fault as AtlasFault };

export const readAccess = (client: ConvexClient): Promise<AtlasAccess | null> =>
  client.query(refs.access, {});

export async function keepKey(
  client: ConvexClient,
  key: string,
): Promise<Answer<{ lastFour: string }>> {
  try {
    return heard(await client.action(refs.keepKey, { key }));
  } catch {
    return { ok: false, fault: "unreachable" };
  }
}

export async function forgetKey(client: ConvexClient): Promise<boolean> {
  try {
    await client.mutation(refs.forgetKey, {});
    return true;
  } catch {
    return false;
  }
}

/** A finished file by its link. Null when the browser is not let in, or it has run out. */
async function direct(url: string | null): Promise<Blob | null> {
  if (!url) return null;
  try {
    const response = await fetch(url, {
      credentials: "omit",
      referrerPolicy: "no-referrer",
    });
    return response.ok ? await response.blob() : null;
  } catch {
    return null;
  }
}

/** The same file by way of Twyne, for when the browser is not let in. */
async function carried(
  client: ConvexClient,
  assetId: string,
): Promise<Answer<Blob>> {
  const parts: ArrayBuffer[] = [];
  let have = 0;
  for (;;) {
    const got = heard(await client.action(refs.carry, { assetId, from: have }));
    if (!got.ok) return got;
    const { part, whole, contentType } = got.value;
    if (!part.byteLength) return { ok: false, fault: "lost" };
    parts.push(part);
    have += part.byteLength;
    if (have >= whole)
      return { ok: true, value: new Blob(parts, { type: contentType }) };
  }
}

export function throughTwyne(client: ConvexClient): AtlasLine {
  return {
    bring: async (file) =>
      file.size > MOST_BYTES
        ? { ok: false, fault: "too-big" }
        : heard(
            await client.action(refs.bring, {
              file: await file.arrayBuffer(),
              contentType: file.type || "image/png",
            }),
          ),
    send: async (task, request, sendKey) =>
      heard(
        await client.action(refs.send, { job: { task, request }, sendKey }),
      ),
    look: async (operationId) =>
      heard(await client.action(refs.look, { operationId })),
    stop: async (operationId, stopKey) =>
      heard(await client.action(refs.stop, { operationId, stopKey })),
    fetch: async ({ assetId, url }) => {
      const first = await direct(url);
      if (first) return { ok: true, value: first };
      const link = heard(await client.action(refs.link, { assetId }));
      if (!link.ok) return link;
      const second = await direct(link.value.url);
      if (second) return { ok: true, value: second };
      return carried(client, assetId);
    },
  };
}
