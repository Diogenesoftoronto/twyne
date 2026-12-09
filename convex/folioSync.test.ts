/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import {
  KEEP_RECENT_REVISIONS,
  revisionsToPrune,
} from "./lib/folioHistory";

const supportsViteModules = typeof import.meta.glob === "function";
const modules = supportsViteModules ? import.meta.glob("./**/*.ts") : {};
const describeConvex = supportsViteModules ? describe : describe.skip;

const WRITER = { tokenIdentifier: "issuer|writer" };
const OTHER = { tokenIdentifier: "issuer|other" };

function draft(html: string, baseRevision?: number | null) {
  return {
    folioId: "f1",
    html,
    format: "typst" as const,
    typstSource: html.replace(/<[^>]+>/g, ""),
    ...(baseRevision !== undefined ? { baseRevision } : {}),
  };
}

function conflictCode(error: unknown): unknown {
  return (error as { data?: { code?: unknown } }).data?.code;
}

describeConvex("folio sync by revision", () => {
  test("an unchanged full push bumps neither revision nor timestamp", async () => {
    const t = convexTest(schema, modules).withIdentity(WRITER);
    await t.mutation(api.sync.pushAll, {
      folioContent: [draft("<p>one</p>", null)],
    });
    const before = await t.query(api.sync.getFolioContent, { folioId: "f1" });
    expect(before?.revision).toBe(1);

    await new Promise((resolve) => setTimeout(resolve, 5));
    const result = await t.mutation(api.sync.pushAll, {
      folioContent: [draft("<p>one</p>", 1)],
    });
    const after = await t.query(api.sync.getFolioContent, { folioId: "f1" });
    expect(after?.revision).toBe(1);
    expect(after?.updatedAt).toBe(before?.updatedAt);
    expect(result.folioRevisions).toEqual([{ folioId: "f1", revision: 1 }]);
    const history = await t.query(api.sync.listFolioHistory, {
      folioId: "f1",
    });
    expect(history).toEqual([]);
  });

  test("a stale base revision is a conflict, not an overwrite", async () => {
    const t = convexTest(schema, modules).withIdentity(WRITER);
    await t.mutation(api.sync.pushAll, {
      folioContent: [draft("<p>one</p>", null)],
    });
    await t.mutation(api.sync.pushAll, {
      folioContent: [draft("<p>two, newer</p>", 1)],
    });
    let error: unknown;
    try {
      // Still based on revision 1: this device never saw "two, newer".
      await t.mutation(api.sync.pushAll, {
        folioContent: [draft("<p>one, plus an old keystroke</p>", 1)],
      });
    } catch (caught) {
      error = caught;
    }
    expect(conflictCode(error)).toBe("SYNC_CONFLICT");
    const current = await t.query(api.sync.getFolioContent, { folioId: "f1" });
    expect(current?.html).toBe("<p>two, newer</p>");
    expect(current?.revision).toBe(2);
  });

  test("a device that never saw the server copy cannot replace it", async () => {
    const t = convexTest(schema, modules).withIdentity(WRITER);
    await t.mutation(api.sync.pushAll, {
      folioContent: [draft("<p>the cloud copy</p>", null)],
    });
    await expect(
      t.mutation(api.sync.pushAll, {
        folioContent: [draft("<p>a fresh device's draft</p>", null)],
      }),
    ).rejects.toThrow();
    // Identical text from that device is simply acknowledged.
    const same = await t.mutation(api.sync.pushAll, {
      folioContent: [draft("<p>the cloud copy</p>", null)],
    });
    expect(same.folioRevisions).toEqual([{ folioId: "f1", revision: 1 }]);
  });

  test("skewed client clocks never decide the winner", async () => {
    const t = convexTest(schema, modules).withIdentity(WRITER);
    const year3000 = Date.UTC(3000, 0, 1);
    const year2000 = Date.UTC(2000, 0, 1);
    // Device A's clock is centuries fast.
    await t.mutation(api.sync.pushAll, {
      folioContent: [
        { ...draft("<p>A's text</p>", null), clientUpdatedAt: year3000 },
      ],
    });
    // Device B's clock is decades slow, but it saw revision 1: it wins.
    await t.mutation(api.sync.pushAll, {
      folioContent: [
        { ...draft("<p>B's edit on top</p>", 1), clientUpdatedAt: year2000 },
      ],
    });
    // A pushes again from its stale base with the "newest" timestamp: refused.
    await expect(
      t.mutation(api.sync.pushAll, {
        folioContent: [
          {
            ...draft("<p>A again, stale</p>", 1),
            clientUpdatedAt: year3000 + 1,
          },
        ],
      }),
    ).rejects.toThrow();
    const current = await t.query(api.sync.getFolioContent, { folioId: "f1" });
    expect(current?.html).toBe("<p>B's edit on top</p>");
    expect(current?.clientUpdatedAt).toBe(year2000);
    // The server's own updatedAt is server time, not either device's clock.
    expect(current?.updatedAt).toBeLessThan(year3000);
    expect(current?.updatedAt).toBeGreaterThan(year2000);
  });

  test("every changed write files the text it replaced, and restore brings it back", async () => {
    const base = convexTest(schema, modules);
    const t = base.withIdentity(WRITER);
    await t.mutation(api.sync.pushAll, {
      folioContent: [draft("<p>the good long version</p>", null)],
    });
    // A legacy client (no base revision at all) overwrites it.
    await t.mutation(api.sync.pushAll, {
      folioContent: [
        {
          folioId: "f1",
          html: "<p>stale</p>",
          format: "typst" as const,
          typstSource: "stale",
        },
      ],
    });
    const history = await t.query(api.sync.listFolioHistory, {
      folioId: "f1",
    });
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({ revision: 1, reason: "overwrite" });
    const preview = await t.query(api.sync.getFolioHistoryRevision, {
      revisionId: history[0]._id,
    });
    expect(preview?.html).toBe("<p>the good long version</p>");

    // Another account can neither read nor restore it.
    const other = base.withIdentity(OTHER);
    expect(
      await other.query(api.sync.getFolioHistoryRevision, {
        revisionId: history[0]._id,
      }),
    ).toBeNull();
    await expect(
      other.mutation(api.sync.restoreFolioRevision, {
        revisionId: history[0]._id,
      }),
    ).rejects.toThrow();

    const headBefore = await t.query(api.sync.syncRevision, {});
    const restored = await t.mutation(api.sync.restoreFolioRevision, {
      revisionId: history[0]._id,
    });
    expect(restored).toMatchObject({
      folioId: "f1",
      revision: 3,
      html: "<p>the good long version</p>",
    });
    const current = await t.query(api.sync.getFolioContent, { folioId: "f1" });
    expect(current?.html).toBe("<p>the good long version</p>");
    // Other devices are told to catch up.
    expect(await t.query(api.sync.syncRevision, {})).toBe(headBefore + 1);
    // The text the restore replaced is itself recoverable.
    const after = await t.query(api.sync.listFolioHistory, { folioId: "f1" });
    expect(after.map((row) => row.reason)).toEqual(["restore", "overwrite"]);
  });

  test("removing a folio's manuscript keeps its last text in history", async () => {
    const t = convexTest(schema, modules).withIdentity(WRITER);
    await t.mutation(api.sync.pushAll, {
      folioContent: [draft("<p>keep me</p>", null)],
    });
    await t.mutation(api.sync.pushAll, { removedFolioContentIds: ["f1"] });
    expect(
      await t.query(api.sync.getFolioContent, { folioId: "f1" }),
    ).toBeNull();
    const history = await t.query(api.sync.listFolioHistory, {
      folioId: "f1",
    });
    expect(history[0]).toMatchObject({ reason: "delete" });
  });

  test("pull reports each manuscript's revision; old rows read as revision 0", async () => {
    const t = convexTest(schema, modules).withIdentity(WRITER);
    await t.run(async (ctx) => {
      await ctx.db.insert("folioContent", {
        userId: WRITER.tokenIdentifier,
        folioId: "legacy",
        html: "<p>from before revisions</p>",
        updatedAt: 1,
      });
    });
    const pulled = await t.query(api.sync.pullAll, {});
    expect(pulled.folioContent[0]).toMatchObject({
      folioId: "legacy",
      revision: 0,
    });
    // A client that saw revision 0 can edit it.
    const result = await t.mutation(api.sync.pushAll, {
      folioContent: [
        { folioId: "legacy", html: "<p>edited</p>", baseRevision: 0 },
      ],
    });
    expect(result.folioRevisions).toEqual([{ folioId: "legacy", revision: 1 }]);
  });
});

describe("server history retention", () => {
  const HOUR = 60 * 60 * 1000;
  const DAY = 24 * HOUR;

  test("keeps the newest 100, one per hour for a day, one per day for 30 days", () => {
    const now = 400 * DAY;
    const rows: Array<{ _id: number; supersededAt: number }> = [];
    // 150 saves in the last ten minutes, then 3 per hour for two days back,
    // then 2 per day for 60 days back. Newest first.
    for (let i = 0; i < 150; i++)
      rows.push({ _id: rows.length, supersededAt: now - i * 4000 });
    for (let h = 1; h <= 48; h++)
      for (let k = 0; k < 3; k++)
        rows.push({
          _id: rows.length,
          supersededAt: now - h * HOUR - k * 60_000,
        });
    for (let d = 3; d <= 60; d++)
      for (let k = 0; k < 2; k++)
        rows.push({
          _id: rows.length,
          supersededAt: now - d * DAY - k * HOUR,
        });
    rows.sort((a, b) => b.supersededAt - a.supersededAt);

    const pruned = new Set(revisionsToPrune(rows, now).map((row) => row._id));
    const kept = rows.filter((row) => !pruned.has(row._id));
    // The newest 100 are always kept.
    expect(rows.slice(0, KEEP_RECENT_REVISIONS).every((r) => !pruned.has(r._id)))
      .toBe(true);
    // Nothing older than 30 days survives beyond the newest 100.
    expect(kept.some((row) => now - row.supersededAt > 30 * DAY + DAY)).toBe(
      false,
    );
    // Each of the last 30 days keeps at least one revision.
    for (let d = 3; d <= 29; d++) {
      const dayStart = Math.floor((now - d * DAY) / DAY) * DAY;
      expect(
        kept.some(
          (row) =>
            row.supersededAt >= dayStart && row.supersededAt < dayStart + DAY,
        ),
      ).toBe(true);
    }
    // Hourly tier: at most one extra per hour within the last day.
    const lastDayExtras = kept
      .slice(KEEP_RECENT_REVISIONS)
      .filter((row) => now - row.supersededAt <= DAY);
    const hours = lastDayExtras.map((row) => Math.floor(row.supersededAt / HOUR));
    expect(new Set(hours).size).toBe(hours.length);
  });
});
