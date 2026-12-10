/**
 * Per-user sync functions. Every mutation and query is auth-gated to
 * the calling user — the server-side identity is the source of truth,
 * never an argument. This is the contract the Convex AI guidelines
 * require: "NEVER accept a userId or any user identifier as a function
 * argument for authorization purposes."
 *
 * The functions cover everything the browser used to keep in IndexedDB:
 *   • briefs         — project dossier
 *   • folios         — list of pieces
 *   • folioContent   — per-folio manuscript HTML
 *   • customPersonas — user-edited editorial board
 *   • personaNotes   — the room's marginalia
 *   • personaReplies — threaded reply chains on each note
 *   • rubricResults  — latest galley-proof result
 *   • bibliographies — saved citation/source entries
 *
 * For each table, a `getX` (read latest) and `putX` (upsert) is exposed.
 * `pullAll` and `pushAll` are bulk convenience wrappers used on sign-in
 * and sign-up to hydrate or seed the server in one round-trip.
 */

import { noteEvidenceFields } from "./lib/noteEvidence";
import { mutation, query } from "./_generated/server";
import { ConvexError, v } from "convex/values";
import { readCollection, writeCollection } from "./lib/collections";
import { scheduleAchievementCheck } from "./achievements";
import {
  folioConflictError,
  removeFolioContentRow,
  rowHash,
  writeFolioContent,
  type FolioWrite,
} from "./lib/folioHistory";
import type { MutationCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";

const kitValidator = v.union(
  v.literal("essay"),
  v.literal("technical"),
  v.literal("paper"),
  v.literal("play"),
);

/** Advance the account's sync head so every open tab and device catches up. */
async function bumpSyncHead(
  ctx: MutationCtx,
  userId: string,
  now: number,
): Promise<number> {
  const head = await ctx.db
    .query("syncHeads")
    .withIndex("by_userId", (q) => q.eq("userId", userId))
    .unique();
  const revision = (head?.revision ?? 0) + 1;
  if (head) await ctx.db.patch(head._id, { revision, updatedAt: now });
  else await ctx.db.insert("syncHeads", { userId, revision, updatedAt: now });
  return revision;
}

/* ── Identity helpers ───────────────────────────────────────────── */

async function requireIdentity(ctx: {
  auth: { getUserIdentity: () => Promise<{ tokenIdentifier: string } | null> };
}): Promise<string> {
  const id = await ctx.auth.getUserIdentity();
  if (!id) throw new Error("Not signed in");
  return id.tokenIdentifier;
}

/* ── Briefs ──────────────────────────────────────────────────────── */

export const getBrief = query({
  args: { folioId: v.optional(v.string()) },
  handler: async (ctx, { folioId }) => {
    const userId = await requireIdentity(ctx);
    if (folioId) {
      return await ctx.db
        .query("briefs")
        .withIndex("by_userId_folioId", (q) =>
          q.eq("userId", userId).eq("folioId", folioId),
        )
        .first();
    }
    return await ctx.db
      .query("briefs")
      .withIndex("by_userId", (q) => q.eq("userId", userId))
      .first();
  },
});

export const putBrief = mutation({
  args: { folioId: v.string(), brief: v.any() },
  handler: async (ctx, { folioId, brief }) => {
    const userId = await requireIdentity(ctx);
    const existing = await ctx.db
      .query("briefs")
      .withIndex("by_userId_folioId", (q) =>
        q.eq("userId", userId).eq("folioId", folioId),
      )
      .first();
    const now = Date.now();
    if (existing) {
      await ctx.db.patch(existing._id, { brief, updatedAt: now });
      return existing._id;
    }
    return await ctx.db.insert("briefs", {
      userId,
      folioId,
      brief,
      updatedAt: now,
    });
  },
});

/* ── Folios (list of pieces) ─────────────────────────────────────── */

export const getFolios = query({
  args: {},
  handler: async (ctx) => {
    const userId = await requireIdentity(ctx);
    // Shape preserved from when this was one document, so callers that read
    // `.folios` off the result keep working.
    const { items, updatedAt } = await readCollection(
      ctx,
      "folioEntries",
      userId,
    );
    return { userId, folios: items, updatedAt };
  },
});

export const putFolios = mutation({
  args: { folios: v.array(v.any()) },
  handler: async (ctx, { folios }) => {
    const userId = await requireIdentity(ctx);
    return await writeCollection(ctx, "folioEntries", userId, folios);
  },
});

/* ── Folio content (per-piece HTML) ──────────────────────────────── */

export const getFolioContent = query({
  args: { folioId: v.string() },
  handler: async (ctx, { folioId }) => {
    const userId = await requireIdentity(ctx);
    return await ctx.db
      .query("folioContent")
      .withIndex("by_userId_folioId", (q) =>
        q.eq("userId", userId).eq("folioId", folioId),
      )
      .first();
  },
});

export const listFolioContent = query({
  args: {},
  handler: async (ctx) => {
    const userId = await requireIdentity(ctx);
    return await ctx.db
      .query("folioContent")
      .withIndex("by_userId", (q) => q.eq("userId", userId))
      .collect();
  },
});

export const putFolioContent = mutation({
  args: {
    folioId: v.string(),
    html: v.string(),
    format: v.optional(v.union(v.literal("html"), v.literal("typst"))),
    typstSource: v.optional(v.string()),
    kit: v.optional(kitValidator),
    baseRevision: v.optional(v.union(v.number(), v.null())),
    clientUpdatedAt: v.optional(v.number()),
    deviceLabel: v.optional(v.string()),
  },
  returns: v.id("folioContent"),
  handler: async (ctx, { folioId, ...write }) => {
    const userId = await requireIdentity(ctx);
    await scheduleAchievementCheck(ctx);
    const existing = await ctx.db
      .query("folioContent")
      .withIndex("by_userId_folioId", (q) =>
        q.eq("userId", userId).eq("folioId", folioId),
      )
      .first();
    const now = Date.now();
    const result = await writeFolioContent(
      ctx,
      userId,
      folioId,
      existing,
      write,
      now,
    );
    if (result.status === "conflict")
      throw folioConflictError([
        { folioId, currentRevision: result.currentRevision },
      ]);
    if (result.status === "written") await bumpSyncHead(ctx, userId, now);
    return result.id;
  },
});

export const removeFolioContent = mutation({
  args: { folioId: v.string() },
  handler: async (ctx, { folioId }) => {
    const userId = await requireIdentity(ctx);
    const existing = await ctx.db
      .query("folioContent")
      .withIndex("by_userId_folioId", (q) =>
        q.eq("userId", userId).eq("folioId", folioId),
      )
      .first();
    if (existing) {
      const now = Date.now();
      await removeFolioContentRow(ctx, existing, now);
      await bumpSyncHead(ctx, userId, now);
    }
  },
});

/* ── Custom personas ─────────────────────────────────────────────── */

export const getCustomPersonas = query({
  args: {},
  handler: async (ctx) => {
    const userId = await requireIdentity(ctx);
    const { items, updatedAt } = await readCollection(
      ctx,
      "personaEntries",
      userId,
    );
    return { userId, personas: items, updatedAt };
  },
});

export const putCustomPersonas = mutation({
  args: { personas: v.array(v.any()) },
  handler: async (ctx, { personas }) => {
    const userId = await requireIdentity(ctx);
    return await writeCollection(ctx, "personaEntries", userId, personas);
  },
});

/* ── Persona notes & replies ─────────────────────────────────────── */

export const listPersonaNotes = query({
  args: { folioId: v.optional(v.string()) },
  handler: async (ctx, { folioId }) => {
    const userId = await requireIdentity(ctx);
    const rows = folioId
      ? await ctx.db
          .query("personaNotes")
          .withIndex("by_userId_folioId", (q) =>
            q.eq("userId", userId).eq("folioId", folioId),
          )
          .collect()
      : await ctx.db
          .query("personaNotes")
          .withIndex("by_userId", (q) => q.eq("userId", userId))
          .collect();
    return rows.sort((a, b) => a.createdAt - b.createdAt);
  },
});

export const putPersonaNote = mutation({
  args: {
    folioId: v.string(),
    noteId: v.string(),
    personaId: v.string(),
    personaName: v.string(),
    personaColor: v.string(),
    type: v.union(
      v.literal("encouragement"),
      v.literal("suggestion"),
      v.literal("critique"),
      v.literal("perspective"),
    ),
    feedback: v.string(),
    traceId: v.optional(v.string()),
    anchor: v.optional(v.string()),
    ...noteEvidenceFields,
    briefTitle: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const userId = await requireIdentity(ctx);
    const existing = await ctx.db
      .query("personaNotes")
      .withIndex("by_userId_noteId", (q) =>
        q.eq("userId", userId).eq("noteId", args.noteId),
      )
      .first();
    if (existing) {
      await ctx.db.patch(existing._id, {
        folioId: args.folioId,
        feedback: args.feedback,
        traceId: args.traceId,
        type: args.type,
        anchor: args.anchor,
        anchors: args.anchors,
        facts: args.facts,
      });
      return existing._id;
    }
    return await ctx.db.insert("personaNotes", {
      userId,
      folioId: args.folioId,
      noteId: args.noteId,
      personaId: args.personaId,
      personaName: args.personaName,
      personaColor: args.personaColor,
      type: args.type,
      feedback: args.feedback,
      traceId: args.traceId,
      anchor: args.anchor,
      anchors: args.anchors,
      facts: args.facts,
      briefTitle: args.briefTitle,
      createdAt: Date.now(),
    });
  },
});

export const removePersonaNote = mutation({
  args: { noteId: v.string() },
  handler: async (ctx, { noteId }) => {
    const userId = await requireIdentity(ctx);
    const existing = await ctx.db
      .query("personaNotes")
      .withIndex("by_userId_noteId", (q) =>
        q.eq("userId", userId).eq("noteId", noteId),
      )
      .first();
    if (existing) {
      await ctx.db.delete(existing._id);
      // Cascade: delete replies attached to the note.
      const replies = await ctx.db
        .query("personaReplies")
        .withIndex("by_userId_noteId", (q) =>
          q.eq("userId", userId).eq("noteId", noteId),
        )
        .collect();
      for (const r of replies) {
        await ctx.db.delete(r._id);
      }
    }
  },
});

export const listPersonaReplies = query({
  args: {
    folioId: v.optional(v.string()),
    noteId: v.optional(v.string()),
  },
  handler: async (ctx, { folioId, noteId }) => {
    const userId = await requireIdentity(ctx);
    if (noteId) {
      const rows = await ctx.db
        .query("personaReplies")
        .withIndex("by_userId_noteId", (q) =>
          q.eq("userId", userId).eq("noteId", noteId),
        )
        .collect();
      return rows.sort((a, b) => a.createdAt - b.createdAt);
    }
    return folioId
      ? await ctx.db
          .query("personaReplies")
          .withIndex("by_userId_folioId", (q) =>
            q.eq("userId", userId).eq("folioId", folioId),
          )
          .collect()
      : await ctx.db
          .query("personaReplies")
          .withIndex("by_userId", (q) => q.eq("userId", userId))
          .collect();
  },
});

export const addPersonaReply = mutation({
  args: {
    folioId: v.string(),
    noteId: v.string(),
    replyId: v.string(),
    author: v.string(),
    authorKind: v.union(v.literal("user"), v.literal("persona")),
    personaId: v.optional(v.string()),
    text: v.string(),
  },
  handler: async (ctx, args) => {
    const userId = await requireIdentity(ctx);
    return await ctx.db.insert("personaReplies", {
      userId,
      folioId: args.folioId,
      noteId: args.noteId,
      replyId: args.replyId,
      author: args.author,
      authorKind: args.authorKind,
      personaId: args.personaId,
      text: args.text,
      createdAt: Date.now(),
    });
  },
});

export const removePersonaReply = mutation({
  args: { replyId: v.string() },
  handler: async (ctx, { replyId }) => {
    const userId = await requireIdentity(ctx);
    const rows = await ctx.db
      .query("personaReplies")
      .withIndex("by_userId", (q) => q.eq("userId", userId))
      .collect();
    const target = rows.find((r) => r.replyId === replyId);
    if (target) {
      await ctx.db.delete(target._id);
    }
  },
});

/* ── Rubric results ──────────────────────────────────────────────── */

export const getRubricResult = query({
  args: { folioId: v.optional(v.string()) },
  handler: async (ctx, { folioId }) => {
    const userId = await requireIdentity(ctx);
    return folioId
      ? await ctx.db
          .query("rubricResults")
          .withIndex("by_userId_folioId", (q) =>
            q.eq("userId", userId).eq("folioId", folioId),
          )
          .first()
      : await ctx.db
          .query("rubricResults")
          .withIndex("by_userId", (q) => q.eq("userId", userId))
          .first();
  },
});

export const putRubricResult = mutation({
  args: { folioId: v.string(), result: v.any() },
  handler: async (ctx, { folioId, result }) => {
    const userId = await requireIdentity(ctx);
    const existing = await ctx.db
      .query("rubricResults")
      .withIndex("by_userId_folioId", (q) =>
        q.eq("userId", userId).eq("folioId", folioId),
      )
      .first();
    const now = Date.now();
    if (existing) {
      await ctx.db.patch(existing._id, { folioId, result, updatedAt: now });
      return existing._id;
    }
    return await ctx.db.insert("rubricResults", {
      userId,
      folioId,
      result,
      updatedAt: now,
    });
  },
});

/* ── Suggestions (editorial change proposals) ────────────────────── */

export const listSuggestions = query({
  args: { folioId: v.optional(v.string()) },
  handler: async (ctx, { folioId }) => {
    const userId = await requireIdentity(ctx);
    const rows = folioId
      ? await ctx.db
          .query("suggestions")
          .withIndex("by_userId_folioId", (q) =>
            q.eq("userId", userId).eq("folioId", folioId),
          )
          .collect()
      : await ctx.db
          .query("suggestions")
          .withIndex("by_userId", (q) => q.eq("userId", userId))
          .collect();
    return rows.sort((a, b) => a.createdAt - b.createdAt);
  },
});

export const putSuggestion = mutation({
  args: {
    folioId: v.string(),
    suggestionId: v.string(),
    versionId: v.string(),
    personaId: v.string(),
    personaName: v.string(),
    color: v.string(),
    blockId: v.string(),
    original: v.string(),
    replacement: v.string(),
    rationale: v.string(),
    kind: v.union(v.literal("sentence"), v.literal("paragraph")),
    status: v.union(
      v.literal("open"),
      v.literal("accepted"),
      v.literal("rejected"),
    ),
  },
  handler: async (ctx, args) => {
    const userId = await requireIdentity(ctx);
    if (args.status === "accepted")
      await scheduleAchievementCheck(ctx, { soon: true });
    const existing = await ctx.db
      .query("suggestions")
      .withIndex("by_userId_suggestionId", (q) =>
        q.eq("userId", userId).eq("suggestionId", args.suggestionId),
      )
      .first();
    if (existing) {
      await ctx.db.patch(existing._id, {
        folioId: args.folioId,
        status: args.status,
        replacement: args.replacement,
      });
      return existing._id;
    }
    return await ctx.db.insert("suggestions", {
      userId,
      ...args,
      createdAt: Date.now(),
    });
  },
});

export const updateSuggestionStatus = mutation({
  args: {
    folioId: v.string(),
    suggestionId: v.string(),
    status: v.union(
      v.literal("open"),
      v.literal("accepted"),
      v.literal("rejected"),
    ),
  },
  handler: async (ctx, { folioId, suggestionId, status }) => {
    const userId = await requireIdentity(ctx);
    if (status === "accepted")
      await scheduleAchievementCheck(ctx, { soon: true });
    const existing = await ctx.db
      .query("suggestions")
      .withIndex("by_userId_suggestionId", (q) =>
        q.eq("userId", userId).eq("suggestionId", suggestionId),
      )
      .first();
    if (existing) await ctx.db.patch(existing._id, { folioId, status });
  },
});

export const removeSuggestion = mutation({
  args: { suggestionId: v.string() },
  handler: async (ctx, { suggestionId }) => {
    const userId = await requireIdentity(ctx);
    const existing = await ctx.db
      .query("suggestions")
      .withIndex("by_userId_suggestionId", (q) =>
        q.eq("userId", userId).eq("suggestionId", suggestionId),
      )
      .first();
    if (existing) await ctx.db.delete(existing._id);
  },
});

/* ── Room settings (tunable assistance) ──────────────────────────── */

export const getRoomSettings = query({
  args: {},
  handler: async (ctx) => {
    const userId = await requireIdentity(ctx);
    return await ctx.db
      .query("roomSettings")
      .withIndex("by_userId", (q) => q.eq("userId", userId))
      .first();
  },
});

export const putRoomSettings = mutation({
  args: { settings: v.any() },
  handler: async (ctx, { settings }) => {
    const userId = await requireIdentity(ctx);
    const existing = await ctx.db
      .query("roomSettings")
      .withIndex("by_userId", (q) => q.eq("userId", userId))
      .first();
    const now = Date.now();
    if (existing) {
      await ctx.db.patch(existing._id, { settings, updatedAt: now });
      return existing._id;
    }
    return await ctx.db.insert("roomSettings", {
      userId,
      settings,
      updatedAt: now,
    });
  },
});

/* ── Appearance (theme) ──────────────────────────────────────────── */

export const getAppearance = query({
  args: {},
  handler: async (ctx) => {
    const userId = await requireIdentity(ctx);
    return await ctx.db
      .query("appearance")
      .withIndex("by_userId", (q) => q.eq("userId", userId))
      .first();
  },
});

export const putAppearance = mutation({
  args: {
    preset: v.string(),
    custom: v.optional(v.record(v.string(), v.string())),
  },
  handler: async (ctx, { preset, custom }) => {
    const userId = await requireIdentity(ctx);
    const existing = await ctx.db
      .query("appearance")
      .withIndex("by_userId", (q) => q.eq("userId", userId))
      .first();
    const now = Date.now();
    if (existing) {
      await ctx.db.patch(existing._id, { preset, custom, updatedAt: now });
      return existing._id;
    }
    return await ctx.db.insert("appearance", {
      userId,
      preset,
      custom,
      updatedAt: now,
    });
  },
});

/* ── Bulk push / pull ────────────────────────────────────────────── */

/**
 * Push the full local-state payload from the browser to the server.
 * Used on sign-up (when the user has local data and no remote data) and
 * after every subsequent local change (debounced).
 */
export const pushAll = mutation({
  args: {
    expectedRevision: v.optional(v.number()),
    briefs: v.optional(
      v.array(v.object({ folioId: v.string(), brief: v.any() })),
    ),
    folios: v.optional(v.array(v.any())),
    folioContent: v.optional(
      v.array(
        v.object({
          folioId: v.string(),
          html: v.string(),
          format: v.optional(v.union(v.literal("html"), v.literal("typst"))),
          typstSource: v.optional(v.string()),
          kit: v.optional(kitValidator),
          // The folio revision this text was based on; see `FolioWrite`.
          baseRevision: v.optional(v.union(v.number(), v.null())),
          clientUpdatedAt: v.optional(v.number()),
          deviceLabel: v.optional(v.string()),
        }),
      ),
    ),
    customPersonas: v.optional(v.array(v.any())),
    personaNotes: v.optional(
      v.array(
        v.object({
          folioId: v.string(),
          noteId: v.string(),
          personaId: v.string(),
          personaName: v.string(),
          personaColor: v.string(),
          type: v.string(),
          feedback: v.string(),
          traceId: v.optional(v.string()),
          anchor: v.optional(v.string()),
          ...noteEvidenceFields,
          briefTitle: v.optional(v.string()),
          createdAt: v.number(),
        }),
      ),
    ),
    personaReplies: v.optional(
      v.array(
        v.object({
          folioId: v.string(),
          replyId: v.string(),
          noteId: v.string(),
          author: v.string(),
          authorKind: v.string(),
          personaId: v.optional(v.string()),
          text: v.string(),
          createdAt: v.number(),
        }),
      ),
    ),
    rubricResults: v.optional(
      v.array(v.object({ folioId: v.string(), result: v.any() })),
    ),
    bibliography: v.optional(v.array(v.any())),
    removedBriefFolioIds: v.optional(v.array(v.string())),
    removedFolioContentIds: v.optional(v.array(v.string())),
    removedPersonaNoteIds: v.optional(v.array(v.string())),
    removedPersonaReplyIds: v.optional(v.array(v.string())),
    removedRubricFolioIds: v.optional(v.array(v.string())),
  },
  returns: v.object({
    ok: v.literal(true),
    syncedAt: v.number(),
    revision: v.number(),
    /** The server revision each pushed folio now has, written or not. */
    folioRevisions: v.optional(
      v.array(v.object({ folioId: v.string(), revision: v.number() })),
    ),
  }),
  handler: async (ctx, args) => {
    const userId = await requireIdentity(ctx);
    await scheduleAchievementCheck(ctx);
    const now = Date.now();
    const syncHead = await ctx.db
      .query("syncHeads")
      .withIndex("by_userId", (q) => q.eq("userId", userId))
      .unique();
    const currentRevision = syncHead?.revision ?? 0;
    if (
      args.expectedRevision !== undefined &&
      args.expectedRevision !== currentRevision
    ) {
      throw new ConvexError({
        code: "SYNC_CONFLICT",
        message: "This workspace changed on another device.",
        expectedRevision: args.expectedRevision,
        currentRevision,
      });
    }

    // Check every manuscript before writing anything: a stale base on any one
    // folio rejects the whole push, so nothing half-lands.
    const folioRows = new Map<string, Doc<"folioContent"> | null>();
    if (args.folioContent) {
      const conflicts: Array<{ folioId: string; currentRevision: number }> = [];
      for (const fc of args.folioContent) {
        const existing = await ctx.db
          .query("folioContent")
          .withIndex("by_userId_folioId", (q) =>
            q.eq("userId", userId).eq("folioId", fc.folioId),
          )
          .first();
        folioRows.set(fc.folioId, existing);
        const { folioId, ...write } = fc;
        const decision = await writeFolioContent(
          ctx,
          userId,
          folioId,
          existing,
          write as FolioWrite,
          now,
          { dryRun: true },
        );
        if (decision.status === "conflict")
          conflicts.push({
            folioId,
            currentRevision: decision.currentRevision,
          });
      }
      if (conflicts.length)
        throw folioConflictError(conflicts, {
          expectedRevision: args.expectedRevision,
          currentRevision,
        });
    }

    if (args.briefs) {
      for (const dossier of args.briefs) {
        const existing = await ctx.db
          .query("briefs")
          .withIndex("by_userId_folioId", (q) =>
            q.eq("userId", userId).eq("folioId", dossier.folioId),
          )
          .first();
        if (existing) {
          // Re-sent but unchanged: keep the original timestamp.
          if (JSON.stringify(existing.brief) === JSON.stringify(dossier.brief))
            continue;
          await ctx.db.patch(existing._id, {
            brief: dossier.brief,
            updatedAt: now,
          });
        } else {
          await ctx.db.insert("briefs", {
            userId,
            folioId: dossier.folioId,
            brief: dossier.brief,
            updatedAt: now,
          });
        }
      }
    }

    if (args.removedBriefFolioIds) {
      for (const folioId of args.removedBriefFolioIds) {
        const existing = await ctx.db
          .query("briefs")
          .withIndex("by_userId_folioId", (q) =>
            q.eq("userId", userId).eq("folioId", folioId),
          )
          .first();
        if (existing) await ctx.db.delete(existing._id);
      }
    }

    // The three array sections are always sent whole when they are sent at
    // all, so each is authoritative: an item absent from the array has been
    // deleted, and `writeCollection` removes its row. The row-upserted
    // sections cannot claim the same, which is why the writer sends the
    // `removed*` lists — a folio that no longer appears in the whole-folio
    // array also leaves the server for its content, brief, notes and rubric
    // result via those lists.
    if (args.folios !== undefined) {
      await writeCollection(ctx, "folioEntries", userId, args.folios);
    }

    const folioRevisions: Array<{ folioId: string; revision: number }> = [];
    if (args.folioContent) {
      for (const fc of args.folioContent) {
        const { folioId, ...write } = fc;
        // Unchanged text is a no-op: no revision bump, no new timestamp.
        const result = await writeFolioContent(
          ctx,
          userId,
          folioId,
          folioRows.get(folioId) ?? null,
          write as FolioWrite,
          now,
        );
        if (result.status === "conflict")
          throw folioConflictError([
            { folioId, currentRevision: result.currentRevision },
          ]);
        folioRevisions.push({ folioId, revision: result.revision });
        // The same folio twice in one payload: later entries see the write.
        folioRows.set(folioId, await ctx.db.get(result.id));
      }
    }

    if (args.removedFolioContentIds) {
      for (const folioId of args.removedFolioContentIds) {
        const existing = await ctx.db
          .query("folioContent")
          .withIndex("by_userId_folioId", (q) =>
            q.eq("userId", userId).eq("folioId", folioId),
          )
          .first();
        if (existing) await removeFolioContentRow(ctx, existing, now);
      }
    }

    if (args.customPersonas !== undefined) {
      await writeCollection(ctx, "personaEntries", userId, args.customPersonas);
    }

    if (args.personaNotes) {
      for (const n of args.personaNotes) {
        const existing = await ctx.db
          .query("personaNotes")
          .withIndex("by_userId_noteId", (q) =>
            q.eq("userId", userId).eq("noteId", n.noteId),
          )
          .first();
        if (existing) {
          await ctx.db.patch(existing._id, {
            folioId: n.folioId,
            feedback: n.feedback,
            traceId: n.traceId,
            type: n.type as
              | "encouragement"
              | "suggestion"
              | "critique"
              | "perspective",
            anchor: n.anchor,
            anchors: n.anchors,
            facts: n.facts,
            personaName: n.personaName,
            personaColor: n.personaColor,
            personaId: n.personaId,
            briefTitle: n.briefTitle,
          });
        } else {
          await ctx.db.insert("personaNotes", {
            userId,
            folioId: n.folioId,
            noteId: n.noteId,
            personaId: n.personaId,
            personaName: n.personaName,
            personaColor: n.personaColor,
            type: n.type as
              | "encouragement"
              | "suggestion"
              | "critique"
              | "perspective",
            feedback: n.feedback,
            traceId: n.traceId,
            anchor: n.anchor,
            anchors: n.anchors,
            facts: n.facts,
            briefTitle: n.briefTitle,
            createdAt: n.createdAt,
          });
        }
      }
    }

    if (args.removedPersonaNoteIds) {
      // One read for the whole batch, mirroring the reply upsert below —
      // per-note queries inside the loop would be quadratic in a long history.
      const existing = await ctx.db
        .query("personaNotes")
        .withIndex("by_userId", (q) => q.eq("userId", userId))
        .collect();
      const wanted = new Set(args.removedPersonaNoteIds);
      for (const row of existing) {
        if (wanted.has(row.noteId)) await ctx.db.delete(row._id);
      }
    }

    if (args.personaReplies) {
      // One read for the whole batch. Collecting inside the loop made a sync
      // quadratic in the number of replies a writer had ever received, and
      // past a few hundred it stopped being slow and started exceeding the
      // transaction's read limit — taking the draft up with it.
      const existing = await ctx.db
        .query("personaReplies")
        .withIndex("by_userId", (q) => q.eq("userId", userId))
        .collect();
      const known = new Set(existing.map((row) => row.replyId));
      for (const r of args.personaReplies) {
        if (!known.has(r.replyId)) {
          // Guard the rest of the batch too: a payload may carry the same
          // reply twice.
          known.add(r.replyId);
          await ctx.db.insert("personaReplies", {
            userId,
            folioId: r.folioId,
            replyId: r.replyId,
            noteId: r.noteId,
            author: r.author,
            authorKind: r.authorKind as "user" | "persona",
            personaId: r.personaId,
            text: r.text,
            createdAt: r.createdAt,
          });
        }
      }
    }

    if (args.removedPersonaReplyIds) {
      // Batch read, same shape as the upsert above.
      const existing = await ctx.db
        .query("personaReplies")
        .withIndex("by_userId", (q) => q.eq("userId", userId))
        .collect();
      const wanted = new Set(args.removedPersonaReplyIds);
      for (const row of existing) {
        if (wanted.has(row.replyId)) await ctx.db.delete(row._id);
      }
    }

    if (args.rubricResults !== undefined) {
      for (const rubric of args.rubricResults) {
        const existing = await ctx.db
          .query("rubricResults")
          .withIndex("by_userId_folioId", (q) =>
            q.eq("userId", userId).eq("folioId", rubric.folioId),
          )
          .first();
        if (existing) {
          await ctx.db.patch(existing._id, {
            folioId: rubric.folioId,
            result: rubric.result,
            updatedAt: now,
          });
        } else {
          await ctx.db.insert("rubricResults", {
            userId,
            folioId: rubric.folioId,
            result: rubric.result,
            updatedAt: now,
          });
        }
      }
    }

    if (args.removedRubricFolioIds) {
      for (const folioId of args.removedRubricFolioIds) {
        const existing = await ctx.db
          .query("rubricResults")
          .withIndex("by_userId_folioId", (q) =>
            q.eq("userId", userId).eq("folioId", folioId),
          )
          .first();
        if (existing) await ctx.db.delete(existing._id);
      }
    }

    if (args.bibliography !== undefined) {
      await writeCollection(
        ctx,
        "bibliographyEntries",
        userId,
        args.bibliography,
      );
    }

    const revision = currentRevision + 1;
    if (syncHead) {
      await ctx.db.patch(syncHead._id, { revision, updatedAt: now });
    } else {
      await ctx.db.insert("syncHeads", { userId, revision, updatedAt: now });
    }
    return { ok: true as const, syncedAt: now, revision, folioRevisions };
  },
});

/**
 * The account's sync revision alone. Open tabs subscribe to this rather than
 * to `pullAll`, so a push re-sends one number to every tab instead of the
 * whole account, and only a tab that is behind fetches the snapshot.
 */
export const syncRevision = query({
  args: {},
  returns: v.number(),
  handler: async (ctx) => {
    const userId = await requireIdentity(ctx);
    const head = await ctx.db
      .query("syncHeads")
      .withIndex("by_userId", (q) => q.eq("userId", userId))
      .unique();
    return head?.revision ?? 0;
  },
});

/**
 * Pull the full user state in a single round-trip. The browser calls
 * this on sign-in to hydrate; it then merges the result with whatever
 * was already in IndexedDB (newer-wins by `updatedAt`).
 */
export const pullAll = query({
  args: {},
  returns: v.any(),
  handler: async (ctx) => {
    const userId = await requireIdentity(ctx);

    const [
      briefs,
      folios,
      folioContent,
      customPersonas,
      personaNotes,
      personaReplies,
      rubricResults,
      bibliography,
      syncHead,
    ] = await Promise.all([
      ctx.db
        .query("briefs")
        .withIndex("by_userId", (q) => q.eq("userId", userId))
        .collect(),
      readCollection(ctx, "folioEntries", userId),
      ctx.db
        .query("folioContent")
        .withIndex("by_userId", (q) => q.eq("userId", userId))
        .collect(),
      readCollection(ctx, "personaEntries", userId),
      ctx.db
        .query("personaNotes")
        .withIndex("by_userId", (q) => q.eq("userId", userId))
        .collect(),
      ctx.db
        .query("personaReplies")
        .withIndex("by_userId", (q) => q.eq("userId", userId))
        .collect(),
      ctx.db
        .query("rubricResults")
        .withIndex("by_userId", (q) => q.eq("userId", userId))
        .collect(),
      readCollection(ctx, "bibliographyEntries", userId),
      ctx.db
        .query("syncHeads")
        .withIndex("by_userId", (q) => q.eq("userId", userId))
        .unique(),
    ]);

    return {
      syncRevision: syncHead?.revision ?? 0,
      briefs: briefs
        .filter((row) => row.folioId)
        .map((row) => ({
          folioId: row.folioId!,
          brief: row.brief,
          updatedAt: row.updatedAt,
        })),
      legacyBrief:
        briefs.find((row) => row.folioId === undefined)?.brief ?? null,
      legacyBriefUpdatedAt:
        briefs.find((row) => row.folioId === undefined)?.updatedAt ?? 0,
      folios: folios.items,
      foliosUpdatedAt: folios.updatedAt,
      folioContent: folioContent.map((fc) => ({
        folioId: fc.folioId,
        html: fc.html,
        format: fc.format,
        typstSource: fc.typstSource,
        kit: fc.kit,
        updatedAt: fc.updatedAt,
        revision: fc.revision ?? 0,
        contentHash: rowHash(fc),
        ...(fc.deviceLabel !== undefined
          ? { deviceLabel: fc.deviceLabel }
          : {}),
      })),
      // Null still means "this user has no persona record at all", which is
      // what the browser's merge distinguishes from an empty board.
      customPersonas:
        customPersonas.updatedAt === 0 ? null : customPersonas.items,
      customPersonasUpdatedAt: customPersonas.updatedAt,
      personaNotes: personaNotes.map((n) => ({
        folioId: n.folioId,
        noteId: n.noteId,
        personaId: n.personaId,
        personaName: n.personaName,
        personaColor: n.personaColor,
        type: n.type,
        feedback: n.feedback,
        traceId: n.traceId,
        anchor: n.anchor,
        anchors: n.anchors,
        facts: n.facts,
        briefTitle: n.briefTitle,
        createdAt: n.createdAt,
      })),
      personaReplies: personaReplies.map((r) => ({
        folioId: r.folioId,
        replyId: r.replyId,
        noteId: r.noteId,
        author: r.author,
        authorKind: r.authorKind,
        personaId: r.personaId,
        text: r.text,
        createdAt: r.createdAt,
      })),
      rubricResults: rubricResults.map((rubric) => ({
        folioId: rubric.folioId,
        result: rubric.result,
        updatedAt: rubric.updatedAt,
      })),
      bibliography: bibliography.items,
      bibliographyUpdatedAt: bibliography.updatedAt,
    };
  },
});

/* ── Server manuscript history ───────────────────────────────────── */

const historyEntry = v.object({
  _id: v.id("folioRevisions"),
  folioId: v.string(),
  revision: v.number(),
  contentHash: v.string(),
  savedAt: v.number(),
  supersededAt: v.number(),
  reason: v.union(
    v.literal("overwrite"),
    v.literal("restore"),
    v.literal("delete"),
  ),
  wordCount: v.number(),
  clientUpdatedAt: v.optional(v.number()),
  deviceLabel: v.optional(v.string()),
});

/** The caller's history for one folio, newest first, without manuscripts. */
export const listFolioHistory = query({
  args: { folioId: v.string(), limit: v.optional(v.number()) },
  returns: v.array(historyEntry),
  handler: async (ctx, { folioId, limit }) => {
    const userId = await requireIdentity(ctx);
    const rows = await ctx.db
      .query("folioRevisions")
      .withIndex("by_userId_and_folioId_and_supersededAt", (q) =>
        q.eq("userId", userId).eq("folioId", folioId),
      )
      .order("desc")
      .take(Math.max(1, Math.min(limit ?? 200, 200)));
    return rows.map((row) => ({
      _id: row._id,
      folioId: row.folioId,
      revision: row.revision,
      contentHash: row.contentHash,
      savedAt: row.savedAt,
      supersededAt: row.supersededAt,
      reason: row.reason,
      wordCount: row.wordCount,
      ...(row.clientUpdatedAt !== undefined
        ? { clientUpdatedAt: row.clientUpdatedAt }
        : {}),
      ...(row.deviceLabel !== undefined
        ? { deviceLabel: row.deviceLabel }
        : {}),
    }));
  },
});

/** One historical manuscript, for preview. Owner only. */
export const getFolioHistoryRevision = query({
  args: { revisionId: v.id("folioRevisions") },
  returns: v.union(
    v.null(),
    v.object({
      folioId: v.string(),
      revision: v.number(),
      supersededAt: v.number(),
      html: v.string(),
      typstSource: v.optional(v.string()),
      kit: v.optional(kitValidator),
    }),
  ),
  handler: async (ctx, { revisionId }) => {
    const userId = await requireIdentity(ctx);
    const row = await ctx.db.get(revisionId);
    if (!row || row.userId !== userId) return null;
    const content = await ctx.db.get(row.contentId);
    if (!content || content.userId !== userId) return null;
    return {
      folioId: row.folioId,
      revision: row.revision,
      supersededAt: row.supersededAt,
      html: content.html,
      ...(content.typstSource !== undefined
        ? { typstSource: content.typstSource }
        : {}),
      ...(content.kit !== undefined ? { kit: content.kit } : {}),
    };
  },
});

/**
 * Make a historical manuscript current again. Owner only. The text being
 * replaced is filed in history first, so a restore is itself undoable.
 */
export const restoreFolioRevision = mutation({
  args: { revisionId: v.id("folioRevisions") },
  returns: v.object({
    folioId: v.string(),
    revision: v.number(),
    html: v.string(),
    typstSource: v.optional(v.string()),
    kit: v.optional(kitValidator),
  }),
  handler: async (ctx, { revisionId }) => {
    const userId = await requireIdentity(ctx);
    const row = await ctx.db.get(revisionId);
    // Same error whether the row is missing or someone else's: never confirm
    // that another account's revision exists.
    if (!row || row.userId !== userId)
      throw new ConvexError({
        code: "NOT_FOUND",
        message: "That version is not available.",
      });
    const content = await ctx.db.get(row.contentId);
    if (!content || content.userId !== userId)
      throw new ConvexError({
        code: "NOT_FOUND",
        message: "That version is not available.",
      });
    const existing = await ctx.db
      .query("folioContent")
      .withIndex("by_userId_folioId", (q) =>
        q.eq("userId", userId).eq("folioId", row.folioId),
      )
      .first();
    const now = Date.now();
    const result = await writeFolioContent(
      ctx,
      userId,
      row.folioId,
      existing,
      {
        html: content.html,
        format: content.format,
        typstSource: content.typstSource,
        kit: content.kit,
        // A restore is a deliberate choice against whatever is current.
        baseRevision: existing ? (existing.revision ?? 0) : null,
      },
      now,
      { reason: "restore" },
    );
    if (result.status === "conflict")
      throw folioConflictError([
        { folioId: row.folioId, currentRevision: result.currentRevision },
      ]);
    if (result.status === "written") await bumpSyncHead(ctx, userId, now);
    return {
      folioId: row.folioId,
      revision: result.revision,
      html: content.html,
      ...(content.typstSource !== undefined
        ? { typstSource: content.typstSource }
        : {}),
      ...(content.kit !== undefined ? { kit: content.kit } : {}),
    };
  },
});
