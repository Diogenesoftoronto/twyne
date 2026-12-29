/// <reference types="vite/client" />

import { makeFunctionReference } from "convex/server";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { GOOD_KEY, NARROW_KEY, POOR_KEY, Works } from "../tests/atlas/works";
import {
  FRAME,
  type AtlasFault,
  type AtlasOperation,
} from "../src/utils/set/atlas/contract";
import { greyPng } from "../src/utils/set/depth-png";
import { posed, type Camera } from "../src/utils/set/view";
import { api } from "./_generated/api";
import type { AtlasJob } from "./lib/atlasRequest";
import { EXPORT_OMITTED_FIELDS, EXPORT_TABLES } from "./accountExport";
import schema from "./schema";

const supportsViteModules = typeof import.meta.glob === "function";
const modules = supportsViteModules ? import.meta.glob("./**/*.ts") : {};
// Convex's harness needs Vite's module glob; the Bun gate skips this file.
const describeConvex = supportsViteModules ? describe : describe.skip;
// Every picture is drawn and read in the test itself: seconds on a busy machine.
if (supportsViteModules) vi.setConfig({ testTimeout: 30_000 });

type Answer<T> =
  | { ok: true; value: T }
  | { ok: false; fault: AtlasFault; after?: number };
const action = <Args extends Record<string, unknown>, T>(name: string) =>
  makeFunctionReference<"action", Args, Answer<T>>(`atlas:${name}`);
const keepKey = action<{ key: string }, { lastFour: string }>("keepKey");
const bring = action<
  { file: ArrayBuffer; contentType: "image/png" },
  { assetId: string }
>("bring");
const send = action<{ job: AtlasJob; sendKey: string }, AtlasOperation>("send");
const look = action<{ operationId: string }, AtlasOperation>("look");
const stop = action<{ operationId: string; stopKey: string }, null>("stop");
const link = action<{ assetId: string }, { url: string }>("link");
const carry = action<
  { assetId: string; from?: number },
  { part: ArrayBuffer; whole: number; contentType: string }
>("carry");
const access = makeFunctionReference<
  "query",
  Record<string, never>,
  { ready: boolean; key: { lastFour: string; savedAt: number } | null } | null
>("atlas:access");
const forgetKey = makeFunctionReference<
  "mutation",
  Record<string, never>,
  null
>("atlas:forgetKey");

const camera: Camera = {
  at: { x: 5, y: 2, z: 1.6 },
  heading: 270,
  pitch: 0,
  fov: 54,
  ...FRAME,
};
const depth = (value = 30_000) =>
  greyPng(1280, 720, new Uint16Array(1280 * 720).fill(value))
    .buffer as ArrayBuffer;
const chisel = (assetId: string, prompt = "A bare room."): AtlasJob => ({
  task: "atlasChisel",
  request: {
    targetFrames: [
      {
        camera: posed(camera),
        depth: { logDepthAsset: { assetId }, zMin: 1, zMax: 8 },
      },
    ],
    contextFrames: [],
    prompt,
    enhancePrompt: false,
    returnDepth: false,
    modelParameters: { seed: 7 },
  },
});

describeConvex("Atlas on the writer's own key", () => {
  let works: Works;
  /** Milliseconds by which World Labs' clock is ahead of ours. */
  let ahead = 0;
  let t: ReturnType<typeof convexTest>;
  const as = (name: string) =>
    t.withIdentity({ tokenIdentifier: `test|${name}` });
  /** Everything that has come back to a browser in a test. */
  let told: unknown[];
  const run = async <Args extends Record<string, unknown>, T>(
    ref: ReturnType<typeof action<Args, T>>,
    args: Args,
    who = "mara",
  ): Promise<Answer<T>> => {
    const answer = await (as(who) as any).action(ref, args);
    told.push(answer);
    return answer;
  };
  const value = async <T>(answer: Promise<Answer<T>>): Promise<T> => {
    const got = await answer;
    if (!got.ok) throw new Error(got.fault);
    return got.value;
  };

  beforeEach(() => {
    ahead = 0;
    works = new Works(() => Date.now() + ahead);
    told = [];
    t = convexTest(schema, modules);
    vi.stubEnv("BETTER_AUTH_SECRET", "a-long-enough-secret-for-a-test");
    vi.stubEnv("WORLDLABS_API_URL", "https://works.test/api/v2");
    vi.stubGlobal("fetch", works.fetch);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    // Whatever happened, no answer carried the key or World Labs' own prose.
    const all = JSON.stringify(told, (_, part) =>
      part instanceof ArrayBuffer ? "bytes" : part,
    );
    expect(all).not.toContain("wlt-test-key");
    expect(all).not.toContain("INVALID");
    expect(all).not.toContain("Could not run");
  });

  test("a key is tried, sealed, and never handed back", async () => {
    expect(await value(run(keepKey, { key: `  ${GOOD_KEY}\n` }))).toEqual({
      lastFour: "0001",
    });
    expect(works.log).toEqual(["GET /operations"]);
    expect(works.charged).toEqual([]);

    const rows = await t.run((ctx) => ctx.db.query("atlasKeys").take(5));
    expect(rows).toHaveLength(1);
    const written = new TextDecoder("latin1").decode(rows[0].sealed);
    expect(written).not.toContain(GOOD_KEY);
    expect(JSON.stringify({ ...rows[0], sealed: 0, iv: 0 })).not.toContain(
      GOOD_KEY,
    );
    expect(await (as("mara") as any).query(access, {})).toEqual({
      ready: true,
      key: { lastFour: "0001", savedAt: expect.any(Number) },
    });
  });

  test("a key that is not one is not kept", async () => {
    expect(await run(keepKey, { key: "wlt-test-key-made-up" })).toEqual({
      ok: false,
      fault: "key",
    });
    expect(await run(keepKey, { key: "two words" })).toEqual({
      ok: false,
      fault: "key",
    });
    expect(works.log).toEqual(["GET /operations"]);
    expect(await (as("mara") as any).query(access, {})).toEqual({
      ready: true,
      key: null,
    });
  });

  test("a new key takes the place of the old, and can be forgotten", async () => {
    await value(run(keepKey, { key: GOOD_KEY }));
    await value(run(keepKey, { key: POOR_KEY }));
    expect(
      await t.run((ctx) => ctx.db.query("atlasKeys").take(5)),
    ).toHaveLength(1);
    await (as("mara") as any).mutation(forgetKey, {});
    expect(await run(look, { operationId: "op_1" })).toEqual({
      ok: false,
      fault: "no-key",
    });
  });

  test("nobody else can use it, not even with a copy of the row", async () => {
    await value(run(keepKey, { key: GOOD_KEY }));
    expect(await run(look, { operationId: "op_1" }, "tom")).toEqual({
      ok: false,
      fault: "no-key",
    });
    await t.run(async (ctx) => {
      const [row] = await ctx.db.query("atlasKeys").take(1);
      const { _id, _creationTime, ...copy } = row;
      await ctx.db.insert("atlasKeys", { ...copy, ownerId: "test|tom" });
    });
    works.log = [];
    expect(await run(look, { operationId: "op_1" }, "tom")).toEqual({
      ok: false,
      fault: "no-key",
    });
    expect(works.log).toEqual([]);
  });

  test("signed out, or with nowhere to seal it, nothing goes out", async () => {
    told.push(await (t as any).action(keepKey, { key: GOOD_KEY }));
    expect(told[0]).toEqual({ ok: false, fault: "signed-out" });
    expect(await (t as any).query(access, {})).toBeNull();
    vi.stubEnv("BETTER_AUTH_SECRET", "");
    expect(await run(keepKey, { key: GOOD_KEY })).toEqual({
      ok: false,
      fault: "not-set-up",
    });
    expect(works.log).toEqual([]);
  });

  test("a view goes out, is waited for and comes home", async () => {
    await value(run(keepKey, { key: GOOD_KEY }));
    works.takes = 60_000;
    const { assetId } = await value(
      run(bring, { file: depth(), contentType: "image/png" }),
    );
    const job = chisel(assetId);
    const first = await value(run(send, { job, sendKey: "twyne-1" }));
    expect(first).toEqual({
      id: "op_test_1",
      done: false,
      fault: null,
      result: null,
    });
    // The answer was lost, so it is sent again: the same job, charged once.
    expect(await value(run(send, { job, sendKey: "twyne-1" }))).toEqual(first);
    expect(works.charged).toEqual([{ task: "atlasChisel", key: "twyne-1" }]);
    ahead = works.takes;

    const { done, result } = await value(
      run(look, { operationId: "op_test_1" }),
    );
    expect(done).toBe(true);
    expect(result!.words).toBe("A bare room.");
    expect(result!.frames[0].camera).toEqual(posed(camera));
    const { image } = result!.frames[0];
    const { url } = await value(run(link, { assetId: image.assetId }));
    expect(url).toContain(image.assetId);
    const { part, whole, contentType } = await value(
      run(carry, { assetId: image.assetId }),
    );
    expect([contentType, whole]).toEqual(["image/png", part.byteLength]);
    expect(new Uint8Array(part).slice(1, 4)).toEqual(
      new Uint8Array([80, 78, 71]),
    );
    const rest = await value(run(carry, { assetId: image.assetId, from: 40 }));
    expect(rest.whole).toBe(whole);
    expect(new Uint8Array(rest.part)).toEqual(new Uint8Array(part).slice(40));
  });

  test("the same number with other words is not taken for the same job", async () => {
    await value(run(keepKey, { key: GOOD_KEY }));
    const { assetId } = await value(
      run(bring, { file: depth(), contentType: "image/png" }),
    );
    await value(run(send, { job: chisel(assetId), sendKey: "twyne-1" }));
    expect(
      await run(send, { job: chisel(assetId, "Another."), sendKey: "twyne-1" }),
    ).toEqual({ ok: false, fault: "conflict" });
    expect(works.charged).toHaveLength(1);
  });

  test("a job can be stopped", async () => {
    await value(run(keepKey, { key: GOOD_KEY }));
    works.takes = 60_000;
    const { assetId } = await value(
      run(bring, { file: depth(), contentType: "image/png" }),
    );
    const { id } = await value(
      run(send, { job: chisel(assetId), sendKey: "twyne-1" }),
    );
    await value(run(stop, { operationId: id, stopKey: "stop-1" }));
    expect(await value(run(look, { operationId: id }))).toMatchObject({
      done: true,
      fault: "stopped",
    });
  });

  test("each refusal comes back as what can be done about it", async () => {
    await value(run(keepKey, { key: GOOD_KEY }));
    const { assetId } = await value(
      run(bring, { file: depth(), contentType: "image/png" }),
    );
    const job = chisel(assetId);
    const refused = async (status: number, code: string, after?: number) => {
      works.refuse = { status, code, after };
      return run(send, { job, sendKey: "twyne-1" });
    };
    expect(await refused(402, "CREDITS_UNAVAILABLE")).toEqual({
      ok: false,
      fault: "credit",
    });
    expect(await refused(402, "SPEND_LIMIT_EXCEEDED")).toMatchObject({
      fault: "limit",
    });
    expect(await refused(403, "REGION_NOT_DECLARED")).toMatchObject({
      fault: "region",
    });
    expect(await refused(429, "RATE_LIMIT_EXCEEDED", 7)).toEqual({
      ok: false,
      fault: "busy",
      after: 7_000,
    });
    expect(await refused(503, "UNAVAILABLE")).toMatchObject({ fault: "down" });
    expect(await refused(451, "REGION_NOT_SUPPORTED")).toMatchObject({
      fault: "not-offered",
    });
    expect(works.charged).toEqual([]);
    works.end = { code: 3, reason: "CONTENT_POLICY" };
    const { id } = await value(run(send, { job, sendKey: "twyne-1" }));
    expect(await value(run(look, { operationId: id }))).toEqual({
      id,
      done: true,
      fault: "content",
      result: null,
    });
    vi.stubGlobal("fetch", () => Promise.reject(new TypeError("offline")));
    expect(await run(look, { operationId: id })).toEqual({
      ok: false,
      fault: "unreachable",
    });
  });

  test("a key without the right to start a job says so", async () => {
    await value(run(keepKey, { key: NARROW_KEY }));
    expect(
      await run(send, { job: chisel("asset_1"), sendKey: "twyne-1" }),
    ).toEqual({ ok: false, fault: "scope" });
  });

  test("nothing but a plain number gets into an address", async () => {
    await value(run(keepKey, { key: GOOD_KEY }));
    works.log = [];
    for (const id of ["../assets", "op_1:cancel", "op_1?x=1", ""]) {
      expect(await run(look, { operationId: id })).toEqual({
        ok: false,
        fault: "gone",
      });
      expect(await run(link, { assetId: id })).toMatchObject({ ok: false });
      expect(await run(carry, { assetId: id })).toMatchObject({ ok: false });
    }
    expect(works.log).toEqual([]);
  });

  test("too much at once is turned away before it goes", async () => {
    await value(run(keepKey, { key: GOOD_KEY }));
    works.log = [];
    const job = chisel("asset_1") as Extract<AtlasJob, { task: "atlasChisel" }>;
    const [frame] = job.request.targetFrames;
    expect(
      await run(send, {
        job: {
          ...job,
          request: { ...job.request, targetFrames: Array(33).fill(frame) },
        },
        sendKey: "twyne-1",
      }),
    ).toEqual({ ok: false, fault: "refused" });
    expect(
      await run(bring, {
        file: new ArrayBuffer(4 * 1024 * 1024 + 1),
        contentType: "image/png",
      }),
    ).toEqual({ ok: false, fault: "too-big" });
    expect(works.log).toEqual([]);
  });

  test("a loop is held to ten jobs a minute", async () => {
    await value(run(keepKey, { key: GOOD_KEY }));
    const { assetId } = await value(
      run(bring, { file: depth(), contentType: "image/png" }),
    );
    for (let n = 0; n < 10; n++)
      await value(run(send, { job: chisel(assetId), sendKey: "twyne-1" }));
    expect(
      await run(send, { job: chisel(assetId), sendKey: "twyne-1" }),
    ).toEqual({ ok: false, fault: "too-fast", after: expect.any(Number) });
  });

  test("the key goes when the account goes, and is in no export", async () => {
    vi.useFakeTimers();
    await value(run(keepKey, { key: GOOD_KEY }));
    await value(run(keepKey, { key: GOOD_KEY }, "tom"));
    await as("mara").mutation(api.account.deleteAccount, {});
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const left = await t.run((ctx) => ctx.db.query("atlasKeys").take(5));
    expect(left.map((row) => row.ownerId)).toEqual(["test|tom"]);
    expect(EXPORT_TABLES.atlasKeys.field).toBe("ownerId");
    expect(EXPORT_OMITTED_FIELDS.atlasKeys).toEqual(["iv", "sealed"]);
  });
});
