/**
 * Folio manuscript writes with server-side history.
 *
 * Every path that changes a `folioContent` row goes through
 * {@link writeFolioContent}: it ignores writes that carry identical text,
 * rejects writes based on a stale revision, files the replaced text in
 * `folioRevisions` before patching, and bumps the per-folio revision.
 */
import { ConvexError, type Value } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { manuscriptHash } from "./contentHash";

export type Kit = "essay" | "technical" | "paper" | "play";

export interface FolioManuscript {
  html: string;
  format?: "html" | "typst";
  typstSource?: string;
  kit?: Kit;
}

/** Retention: the newest N revisions per folio are always kept. */
export const KEEP_RECENT_REVISIONS = 100;
/** Beyond those, the newest revision of each hour for this long… */
export const KEEP_HOURLY_FOR_MS = 24 * 60 * 60 * 1000;
/** …and the newest revision of each day for this long. */
export const KEEP_DAILY_FOR_MS = 30 * 24 * 60 * 60 * 1000;
/** Upper bound on rows a single prune inspects (they are small listings). */
const PRUNE_SCAN_LIMIT = 400;

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export function rowHash(row: Doc<"folioContent">): string {
  return (
    row.contentHash ??
    manuscriptHash({
      html: row.html,
      typstSource: row.typstSource,
      kit: row.kit,
    })
  );
}

function wordCount(html: string): number {
  const text = html
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .trim();
  return text ? text.split(/\s+/).length : 0;
}

/**
 * File `row`'s current text as a history revision, then prune the folio's
 * history to the retention policy.
 */
export async function fileFolioRevision(
  ctx: MutationCtx,
  row: Doc<"folioContent">,
  reason: Doc<"folioRevisions">["reason"],
  now: number,
): Promise<Id<"folioRevisions">> {
  const contentId = await ctx.db.insert("folioRevisionContents", {
    userId: row.userId,
    folioId: row.folioId,
    html: row.html,
    ...(row.format !== undefined ? { format: row.format } : {}),
    ...(row.typstSource !== undefined ? { typstSource: row.typstSource } : {}),
    ...(row.kit !== undefined ? { kit: row.kit } : {}),
  });
  const id = await ctx.db.insert("folioRevisions", {
    userId: row.userId,
    folioId: row.folioId,
    revision: row.revision ?? 0,
    contentHash: rowHash(row),
    contentId,
    savedAt: row.updatedAt,
    supersededAt: now,
    reason,
    wordCount: wordCount(row.html),
    ...(row.clientUpdatedAt !== undefined
      ? { clientUpdatedAt: row.clientUpdatedAt }
      : {}),
    ...(row.deviceLabel !== undefined ? { deviceLabel: row.deviceLabel } : {}),
  });
  await pruneFolioRevisions(ctx, row.userId, row.folioId, now);
  return id;
}

/**
 * Which of a folio's history rows (newest first) the retention policy keeps:
 * the newest {@link KEEP_RECENT_REVISIONS}, then the newest per hour for a
 * day and the newest per day for thirty days. Exported for tests.
 */
export function revisionsToPrune<
  T extends { supersededAt: number; _id: unknown },
>(newestFirst: readonly T[], now: number): T[] {
  const hours = new Set<number>();
  const days = new Set<number>();
  const prune: T[] = [];
  newestFirst.forEach((row, index) => {
    const hour = Math.floor(row.supersededAt / HOUR_MS);
    const day = Math.floor(row.supersededAt / DAY_MS);
    const age = now - row.supersededAt;
    let keep = index < KEEP_RECENT_REVISIONS;
    if (age <= KEEP_HOURLY_FOR_MS && !hours.has(hour)) keep = true;
    if (age <= KEEP_DAILY_FOR_MS && !days.has(day)) keep = true;
    hours.add(hour);
    days.add(day);
    if (!keep) prune.push(row);
  });
  return prune;
}

async function pruneFolioRevisions(
  ctx: MutationCtx,
  userId: string,
  folioId: string,
  now: number,
): Promise<void> {
  const rows = await ctx.db
    .query("folioRevisions")
    .withIndex("by_userId_and_folioId_and_supersededAt", (q) =>
      q.eq("userId", userId).eq("folioId", folioId),
    )
    .order("desc")
    .take(PRUNE_SCAN_LIMIT);
  if (rows.length <= KEEP_RECENT_REVISIONS) return;
  for (const row of revisionsToPrune(rows, now)) {
    await ctx.db.delete(row.contentId);
    await ctx.db.delete(row._id);
  }
}

export interface FolioWrite extends FolioManuscript {
  /**
   * The folio revision the writer's text was based on.
   *   number    — the client saw this revision; a different current revision
   *               is a conflict.
   *   null      — the client has never seen a server copy; an existing row
   *               with different text is a conflict.
   *   undefined — a legacy caller that predates revisions; accepted, but the
   *               replaced text is still filed in history.
   */
  baseRevision?: number | null;
  clientUpdatedAt?: number;
  /** The writing device's human label; see `deviceLabel` in the schema. */
  deviceLabel?: string;
}

/** A device label as stored: trimmed, short, or absent. */
export function cleanDeviceLabel(label: string | undefined): string | undefined {
  const trimmed = label?.trim();
  return trimmed ? trimmed.slice(0, 40) : undefined;
}

export type FolioWriteResult =
  | { status: "unchanged"; revision: number; id: Id<"folioContent"> }
  | { status: "written"; revision: number; id: Id<"folioContent"> }
  | { status: "conflict"; currentRevision: number };

/**
 * Decide and apply one folio write. Conflicts are returned, not thrown, so a
 * batch can check every folio before writing any of them.
 */
export async function writeFolioContent(
  ctx: MutationCtx,
  userId: string,
  folioId: string,
  existing: Doc<"folioContent"> | null,
  next: FolioWrite,
  now: number,
  options: { dryRun?: boolean; reason?: "overwrite" | "restore" } = {},
): Promise<FolioWriteResult> {
  const contentHash = manuscriptHash({
    html: next.html,
    typstSource: next.typstSource,
    kit: next.kit,
  });
  if (existing) {
    const currentRevision = existing.revision ?? 0;
    if (rowHash(existing) === contentHash) {
      return { status: "unchanged", revision: currentRevision, id: existing._id };
    }
    if (existing.typstSource !== undefined && next.typstSource === undefined)
      throw new Error(
        "This document uses Typst. Update your client before editing it.",
      );
    if (
      next.baseRevision !== undefined &&
      next.baseRevision !== currentRevision
    ) {
      return { status: "conflict", currentRevision };
    }
    if (options.dryRun)
      return {
        status: "written",
        revision: currentRevision + 1,
        id: existing._id,
      };
    await fileFolioRevision(ctx, existing, options.reason ?? "overwrite", now);
    const revision = currentRevision + 1;
    await ctx.db.patch(existing._id, {
      html: next.html,
      format: next.format,
      typstSource: next.typstSource,
      kit: next.kit,
      updatedAt: now,
      revision,
      contentHash,
      clientUpdatedAt: next.clientUpdatedAt,
      deviceLabel: cleanDeviceLabel(next.deviceLabel),
    });
    return { status: "written", revision, id: existing._id };
  }
  if (typeof next.baseRevision === "number" && next.baseRevision > 0) {
    // The client edited a copy of a row that has since been removed. Writing
    // it back silently would resurrect a deleted piece without asking.
    return { status: "conflict", currentRevision: 0 };
  }
  if (options.dryRun)
    return {
      status: "written",
      revision: 1,
      id: "" as Id<"folioContent">,
    };
  const id = await ctx.db.insert("folioContent", {
    userId,
    folioId,
    html: next.html,
    ...(next.format !== undefined ? { format: next.format } : {}),
    ...(next.typstSource !== undefined
      ? { typstSource: next.typstSource }
      : {}),
    ...(next.kit !== undefined ? { kit: next.kit } : {}),
    updatedAt: now,
    revision: 1,
    contentHash,
    ...(next.clientUpdatedAt !== undefined
      ? { clientUpdatedAt: next.clientUpdatedAt }
      : {}),
    ...(cleanDeviceLabel(next.deviceLabel) !== undefined
      ? { deviceLabel: cleanDeviceLabel(next.deviceLabel) }
      : {}),
  });
  return { status: "written", revision: 1, id };
}

/** Delete a folio's manuscript, keeping its last text in history. */
export async function removeFolioContentRow(
  ctx: MutationCtx,
  existing: Doc<"folioContent">,
  now: number,
): Promise<void> {
  await fileFolioRevision(ctx, existing, "delete", now);
  await ctx.db.delete(existing._id);
}

export function folioConflictError(
  conflicts: Array<{ folioId: string; currentRevision: number }>,
  extra: Record<string, Value | undefined> = {},
): ConvexError<Record<string, Value>> {
  return new ConvexError({
    code: "SYNC_CONFLICT",
    message: "A manuscript changed on another device.",
    folioConflicts: conflicts,
    ...Object.fromEntries(
      Object.entries(extra).filter(
        (entry): entry is [string, Value] => entry[1] !== undefined,
      ),
    ),
  });
}
