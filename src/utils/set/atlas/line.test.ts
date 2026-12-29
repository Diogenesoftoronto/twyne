import { afterEach, describe, expect, test } from "bun:test";
import type { ConvexClient } from "convex/browser";
import { getFunctionName } from "convex/server";
import { throughTwyne } from "./line";

const letIn = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = letIn;
});

const world = new Uint8Array(15).map((_, n) => n + 1);

/** Twyne's side, handing a file on six bytes at a time. */
const twyne = (most = Infinity) => {
  const asked: string[] = [];
  const client = {
    action: async (ref: never, { from = 0 }: { from?: number }) => {
      const name = getFunctionName(ref);
      asked.push(name === "atlas:carry" ? `carry ${from}` : name);
      if (name === "atlas:link")
        return { ok: true, value: { url: "https://files.test/again" } };
      if (from >= most) return { ok: false, fault: "unreachable" };
      return {
        ok: true,
        value: {
          part: world.slice(from, from + 6).buffer,
          whole: world.length,
          contentType: "application/octet-stream",
        },
      };
    },
  } as unknown as ConvexClient;
  return { asked, line: throughTwyne(client) };
};
const file = { assetId: "asset_1", url: "https://files.test/first" };

describe("bringing a finished file home", () => {
  test("straight from World Labs when it lets a browser in", async () => {
    globalThis.fetch = (async () => new Response(world)) as never;
    const { asked, line } = twyne();
    const got = await line.fetch(file);
    expect(got.ok && got.value.size).toBe(15);
    expect(asked).toEqual([]);
  });

  test("through Twyne in parts when it does not, and put together again", async () => {
    globalThis.fetch = (async () => {
      throw new TypeError("Failed to fetch");
    }) as never;
    const { asked, line } = twyne();
    const got = await line.fetch(file);
    expect(asked).toEqual(["atlas:link", "carry 0", "carry 6", "carry 12"]);
    expect(got.ok && new Uint8Array(await got.value.arrayBuffer())).toEqual(
      world,
    );
  });

  test("half a file is no file", async () => {
    globalThis.fetch = (async () => {
      throw new TypeError("Failed to fetch");
    }) as never;
    expect(await twyne(6).line.fetch(file)).toEqual({
      ok: false,
      fault: "unreachable",
    });
  });
});
