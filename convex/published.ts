import { paginationOptsValidator } from "convex/server";
import {
  sanitizeHtml,
  manuscriptText,
  styleFindings,
  styleFields,
} from "./lib/publicationStyle";
/**
 * Publish / unpublish / read-by-slug for the public reader route. The
 * slug is generated from the title with a short random suffix so
 * (a) it reads well, like standard.horse / leaflet.pub, and
 * (b) collisions are vanishingly unlikely.
 *
 * Reads are public (no auth) so anyone with a URL can view. Writes
 * require auth, and the server-side identity is the only authority on
 * who can publish. There is no `userId` argument — the Convex auth
 * guideline is non-negotiable on that point.
 */

import {
  mutation,
  query,
  type QueryCtx,
  type MutationCtx,
} from "./_generated/server";
import { v, ConvexError } from "convex/values";
import { ownedHandles } from "./profiles";
import { scheduleAchievementCheck } from "./achievements";

/* ── Slug generation ──────────────────────────────────────────── */

function slugify(input: string): string {
  return input
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

function shortId(): string {
  // Avoid crypto-heavy lookups; a 5-char base36 suffix gives ~60M
  // combinations which is plenty for unique slugs.
  return Math.random().toString(36).slice(2, 7);
}

async function generateUniqueSlug(
  ctx: Pick<MutationCtx, "db">,
  title: string,
): Promise<string> {
  const base = slugify(title) || "piece";
  for (let attempt = 0; attempt < 8; attempt++) {
    const candidate = attempt === 0 ? base : `${base}-${shortId()}`;
    const existing = await ctx.db
      .query("published")
      .withIndex("by_slug", (q) => q.eq("slug", candidate))
      .first();
    if (!existing) return candidate;
  }
  // Final fallback: base + 8-char random suffix.
  return `${base}-${shortId()}${shortId()}`;
}

/* ── Public API ───────────────────────────────────────────────── */

export const publish = mutation({
  args: {
    folioId: v.string(),
    title: v.string(),
    authorName: v.optional(v.string()),
    briefSummary: v.optional(v.string()),
    content: v.string(),
    /**
     * "post" (default) for the writer's own share view at
     * /p/[slug]. "blog" only succeeds when the caller is in the
     * admin roster — non-admins asking for the blog kind fall
     * back to "post" with a flag in the response.
     */
    kind: v.optional(v.union(v.literal("post"), v.literal("blog"))),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Not signed in");
    const ownerId = identity.tokenIdentifier;
    if (await reviewFor(ctx, ownerId, args.folioId))
      throw new ConvexError(
        "Use the review desk to release the approved version.",
      );
    return writePublication(ctx, ownerId, args);
  },
});

async function writePublication(
  ctx: MutationCtx,
  ownerId: string,
  args: {
    folioId: string;
    title: string;
    authorName?: string;
    briefSummary?: string;
    content: string;
    kind?: "post" | "blog";
  },
) {
  await scheduleAchievementCheck(ctx, { soon: true });

  // Look up the owner's claimed handle so reader URLs use the first-class
  // /<handle>/<slug> shape; null when the writer hasn't claimed one yet
  // (the /p/[slug] legacy path still serves the piece).
  const aliases = await ownedHandles(ctx, ownerId);
  const handleRow = aliases[0];
  const ownerHandle = handleRow?.handle ?? undefined;

  const now = Date.now();
  const cleanContent = sanitizeHtml(args.content);
  const cleanTitle = (args.title || "Untitled").trim().slice(0, 200);

  // Gate the blog kind on admin status. A non-admin who asks
  // for "blog" gets a "post" with `requestedBlog: true` in
  // the response so the client can show a "you're not an
  // admin" message. We never silently flip the kind — that
  // would mask a privilege confusion.
  let resolvedKind: "post" | "blog" = "post";
  let requestedBlog = false;
  if (args.kind === "blog") {
    requestedBlog = true;
    const isAdmin = await ctx.db
      .query("admins")
      .withIndex("by_userId", (q) => q.eq("userId", ownerId))
      .first();
    if (isAdmin) resolvedKind = "blog";
  }

  // If a published row already exists for this owner + folio, update
  // it in place and keep the same slug.
  const existing = await ctx.db
    .query("published")
    .withIndex("by_owner_folio", (q) =>
      q.eq("ownerId", ownerId).eq("folioId", args.folioId),
    )
    .unique();
  const style = await checkStyle(ctx, ownerId, cleanTitle, cleanContent);
  if (existing) {
    await ctx.db.patch(existing._id, {
      title: cleanTitle,
      authorName: args.authorName ?? existing.authorName,
      briefSummary: args.briefSummary ?? existing.briefSummary,
      ownerHandle: aliases.some(
        (alias) => alias.handle === existing.ownerHandle,
      )
        ? existing.ownerHandle
        : (ownerHandle ?? existing.ownerHandle),
      content: cleanContent,
      theme: style?.theme,
      // The kind can move on re-publish (admin decides what
      // a given folio is today).
      kind: resolvedKind,
      updatedAt: now,
    });
    return {
      slug: existing.slug,
      ownerHandle: ownerHandle ?? existing.ownerHandle ?? null,
      _id: existing._id,
      updated: true,
      kind: resolvedKind,
      requestedBlog,
    };
  }

  const slug = await generateUniqueSlug(ctx, cleanTitle);
  const id = await ctx.db.insert("published", {
    ownerId,
    ownerHandle,
    slug,
    folioId: args.folioId,
    kind: resolvedKind,
    title: cleanTitle,
    authorName: args.authorName,
    briefSummary: args.briefSummary,
    content: cleanContent,
    theme: style?.theme,
    publishedAt: now,
    updatedAt: now,
  });
  return {
    slug,
    ownerHandle: ownerHandle ?? null,
    _id: id,
    updated: false,
    kind: resolvedKind,
    requestedBlog,
  };
}

export const unpublish = mutation({
  args: { slug: v.string() },
  handler: async (ctx, { slug }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Not signed in");
    const ownerId = identity.tokenIdentifier;
    const row = await ctx.db
      .query("published")
      .withIndex("by_slug", (q) => q.eq("slug", slug))
      .first();
    if (!row) return { ok: true, missing: true };
    if (row.ownerId !== ownerId) throw new Error("Not the owner");
    const review = await reviewFor(ctx, ownerId, row.folioId);
    if (review?.status === "published")
      await ctx.db.patch("releaseReviews", review._id, {
        status: "approved",
        slug: undefined,
      });
    await ctx.db.delete(row._id);
    return { ok: true, missing: false };
  },
});

/** Public read — no auth required. */
export const getBySlug = query({
  args: { slug: v.string() },
  handler: async (ctx, { slug }) => {
    const row = await ctx.db
      .query("published")
      .withIndex("by_slug", (q) => q.eq("slug", slug))
      .first();
    if (!row) return null;
    return {
      slug: row.slug,
      ownerHandle: row.ownerHandle ?? null,
      title: row.title,
      authorName: row.authorName ?? null,
      briefSummary: row.briefSummary ?? null,
      content: row.content,
      theme: (await styleFor(ctx, row.ownerId))?.theme ?? row.theme,
      publishedAt: row.publishedAt,
      updatedAt: row.updatedAt,
    };
  },
});

/**
 * Public read by owner's handle + slug — the canonical reader path. No auth;
 * returns null when the handle/slug pair doesn't match a published row.
 */
export const getByHandleAndSlug = query({
  args: { handle: v.string(), slug: v.string() },
  handler: async (ctx, { handle, slug }) => {
    const normalized = handle.toLowerCase();
    const row = await ctx.db
      .query("published")
      .withIndex("by_ownerHandle_slug", (q) =>
        q.eq("ownerHandle", normalized).eq("slug", slug),
      )
      .unique();
    if (!row) return null;
    return {
      slug: row.slug,
      ownerHandle: row.ownerHandle ?? null,
      kind: row.kind,
      title: row.title,
      authorName: row.authorName ?? null,
      briefSummary: row.briefSummary ?? null,
      content: row.content,
      theme: (await styleFor(ctx, row.ownerId))?.theme ?? row.theme,
      publishedAt: row.publishedAt,
      updatedAt: row.updatedAt,
    };
  },
});

/** List the signed-in user's published pieces. */
export const listMine = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];
    const ownerId = identity.tokenIdentifier;
    const rows = await ctx.db
      .query("published")
      .withIndex("by_ownerId", (q) => q.eq("ownerId", ownerId))
      .collect();
    return rows
      .map((r) => ({
        slug: r.slug,
        ownerHandle: r.ownerHandle ?? null,
        folioId: r.folioId,
        title: r.title,
        kind: r.kind,
        publishedAt: r.publishedAt,
        updatedAt: r.updatedAt,
      }))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  },
});

/**
 * Public list of a writer's published pieces, by handle. Returns "post"
 * pieces only — the blog feed has its own listBlog query. Reverse-chron.
 * Used by the /<handle> profile page.
 */
export const listByHandle = query({
  args: { handle: v.string() },
  handler: async (ctx, { handle }) => {
    const normalized = handle.toLowerCase();
    const rows = await ctx.db
      .query("published")
      .withIndex("by_ownerHandle_kind_publishedAt", (q) =>
        q.eq("ownerHandle", normalized).eq("kind", "post"),
      )
      .collect();
    return rows
      .map((r) => ({
        slug: r.slug,
        ownerHandle: r.ownerHandle ?? null,
        title: r.title,
        briefSummary: r.briefSummary ?? null,
        publishedAt: r.publishedAt,
        updatedAt: r.updatedAt,
      }))
      .sort((a, b) => b.publishedAt - a.publishedAt);
  },
});

/** Public blog feed — admin-authored "blog" pieces, reverse-chron. */
export const listBlog = query({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, { limit }) => {
    const rows = await ctx.db
      .query("published")
      .withIndex("by_kind_publishedAt", (q) => q.eq("kind", "blog"))
      .order("desc")
      .take(Math.min(Math.max(limit ?? 50, 1), 200));
    return rows.map((r) => ({
      slug: r.slug,
      ownerHandle: r.ownerHandle ?? null,
      title: r.title,
      authorName: r.authorName ?? null,
      briefSummary: r.briefSummary ?? null,
      publishedAt: r.publishedAt,
    }));
  },
});

/** Public URL metadata used by the frontend sitemap. */
export const listForSitemap = query({
  args: {},
  returns: v.array(
    v.object({
      slug: v.string(),
      ownerHandle: v.union(v.string(), v.null()),
      kind: v.union(v.literal("post"), v.literal("blog")),
      updatedAt: v.number(),
    }),
  ),
  handler: async (ctx) => {
    const [blogRows, postRows] = await Promise.all([
      ctx.db
        .query("published")
        .withIndex("by_kind_publishedAt", (q) => q.eq("kind", "blog"))
        .order("desc")
        .take(1000),
      ctx.db
        .query("published")
        .withIndex("by_kind_publishedAt", (q) => q.eq("kind", "post"))
        .order("desc")
        .take(1000),
    ]);

    return [...blogRows, ...postRows]
      .map((row) => ({
        slug: row.slug,
        ownerHandle: row.ownerHandle ?? null,
        kind: row.kind,
        updatedAt: row.updatedAt,
      }))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  },
});

/** Lightweight metadata — used by the share dialog to render a link card. */
export const getMetadataBySlug = query({
  args: { slug: v.string() },
  handler: async (ctx, { slug }) => {
    const row = await ctx.db
      .query("published")
      .withIndex("by_slug", (q) => q.eq("slug", slug))
      .first();
    if (!row) return null;
    return {
      title: row.title,
      ownerHandle: row.ownerHandle ?? null,
      authorName: row.authorName ?? null,
      publishedAt: row.publishedAt,
    };
  },
});

async function caller(ctx: QueryCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw new ConvexError("Sign in to use the publication desk.");
  return identity.tokenIdentifier;
}
function styleFor(ctx: QueryCtx, ownerId: string) {
  return ctx.db
    .query("publicationStyles")
    .withIndex("by_owner", (q) => q.eq("ownerId", ownerId))
    .unique();
}
function reviewFor(ctx: QueryCtx, ownerId: string, folioId: string) {
  return ctx.db
    .query("releaseReviews")
    .withIndex("by_owner_folio", (q) =>
      q.eq("ownerId", ownerId).eq("folioId", folioId),
    )
    .unique();
}
async function checkStyle(
  ctx: QueryCtx,
  ownerId: string,
  title: string,
  content: string,
) {
  const style = await styleFor(ctx, ownerId);
  if (style) {
    const findings = styleFindings(
      title + " " + manuscriptText(content),
      style,
    );
    if (findings.length) throw new ConvexError(findings.join("\n"));
  }
  return style;
}
export const saveStyle = mutation({
  args: styleFields,
  handler: async (ctx, args) => {
    const ownerId = await caller(ctx);
    const normalize = (terms: string[]) =>
      Array.from(new Set(terms.map((term) => term.trim()).filter(Boolean)));
    const required = normalize(args.required),
      banned = normalize(args.banned);
    if (
      [...required, ...banned].some((term) => term.length > 160) ||
      required.length + banned.length > 100
    )
      throw new ConvexError(
        "Use up to 100 terms, each at most 160 characters.",
      );
    if (
      required.some(
        (term) => styleFindings(term, { required: [], banned }).length,
      )
    )
      throw new ConvexError("A required term contains a banned phrase.");
    const fields = { required, banned, theme: args.theme };
    const current = await styleFor(ctx, ownerId);
    if (current) await ctx.db.patch("publicationStyles", current._id, fields);
    else await ctx.db.insert("publicationStyles", { ownerId, ...fields });
  },
});
export const requestReaders = mutation({
  args: {},
  handler: async (ctx) => {
    const ownerId = await caller(ctx);
    const current = await ctx.db
      .query("readerRequests")
      .withIndex("by_owner", (q) => q.eq("ownerId", ownerId))
      .unique();
    if (!current)
      await ctx.db.insert("readerRequests", {
        ownerId,
        requestedAt: Date.now(),
      });
  },
});
export const desk = query({
  args: {},
  handler: async (ctx) => {
    const user = await caller(ctx);
    const [style, readerRequest] = await Promise.all([
      styleFor(ctx, user),
      ctx.db
        .query("readerRequests")
        .withIndex("by_owner", (q) => q.eq("ownerId", user))
        .unique(),
    ]);
    return {
      style: style
        ? { required: style.required, banned: style.banned, theme: style.theme }
        : null,
      readerRequested: !!readerRequest,
    };
  },
});
export const reviewPage = query({
  args: {
    role: v.union(
      v.literal("author"),
      v.literal("editor"),
      v.literal("publisher"),
    ),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    const user = await caller(ctx),
      rows = ctx.db.query("releaseReviews");
    const assigned =
      args.role === "author"
        ? rows.withIndex("by_owner_folio", (q) => q.eq("ownerId", user))
        : args.role === "editor"
          ? rows.withIndex("by_editor", (q) => q.eq("editorId", user))
          : rows.withIndex("by_publisher", (q) => q.eq("publisherId", user));
    const result = await assigned.order("desc").paginate(args.paginationOpts);
    return {
      ...result,
      page: result.page.map(
        ({ _id, title, revision, status, note, handle, slug }) => ({
          _id,
          title,
          revision,
          status,
          note,
          handle,
          slug,
        }),
      ),
    };
  },
});
export const checkManuscript = query({
  args: { title: v.string(), content: v.string() },
  handler: async (ctx, args) => {
    const style = await styleFor(ctx, await caller(ctx));
    return style
      ? styleFindings(
          args.title + " " + manuscriptText(sanitizeHtml(args.content)),
          style,
        )
      : [];
  },
});
export const submitReview = mutation({
  args: {
    folioId: v.string(),
    title: v.string(),
    content: v.string(),
    editor: v.string(),
    publisher: v.string(),
  },
  handler: async (ctx, args) => {
    const ownerId = await caller(ctx);
    const lookup = (handle: string) =>
      ctx.db
        .query("handles")
        .withIndex("by_handle", (q) =>
          q.eq("handle", handle.trim().replace(/^@/, "").toLowerCase()),
        )
        .unique();
    const [editor, publisher] = await Promise.all([
      lookup(args.editor),
      lookup(args.publisher),
    ]);
    if (!editor || !publisher)
      throw new ConvexError("Choose existing editor and publisher handles.");
    if (new Set([ownerId, editor.userId, publisher.userId]).size !== 3)
      throw new ConvexError(
        "Assign distinct author, editor and publisher accounts.",
      );
    if (!(await ownedHandles(ctx, ownerId)).length)
      throw new ConvexError(
        "Claim a writer handle in Settings before submitting for publication.",
      );
    const content = sanitizeHtml(args.content),
      title = args.title.trim();
    if (
      !title ||
      title.length > 200 ||
      !args.folioId ||
      !manuscriptText(content)
    )
      throw new ConvexError("A folio, title and manuscript are required.");
    await checkStyle(ctx, ownerId, title, content);
    const current = await reviewFor(ctx, ownerId, args.folioId);
    const fields = {
      title,
      editorId: editor.userId,
      publisherId: publisher.userId,
      status: "submitted" as const,
      note: "",
      revision: (current?.revision ?? 0) + 1,
    };
    if (current) {
      if (
        current.status === "submitted" &&
        current.title === title &&
        current.editorId === editor.userId &&
        current.publisherId === publisher.userId &&
        (await ctx.db.get("releaseDrafts", current.draft))?.content === content
      )
        return current._id;
      await ctx.db.patch("releaseDrafts", current.draft, { content });
      await ctx.db.patch("releaseReviews", current._id, fields);
      return current._id;
    }
    const draft = await ctx.db.insert("releaseDrafts", { ownerId, content });
    return ctx.db.insert("releaseReviews", {
      ownerId,
      folioId: args.folioId,
      draft,
      ...fields,
    });
  },
});
export const readReview = query({
  args: { id: v.id("releaseReviews") },
  handler: async (ctx, { id }) => {
    const user = await caller(ctx),
      row = await ctx.db.get("releaseReviews", id);
    if (!row || ![row.editorId, row.ownerId, row.publisherId].includes(user))
      throw new ConvexError("Review unavailable.");
    return {
      revision: row.revision,
      text: manuscriptText(
        (await ctx.db.get("releaseDrafts", row.draft))!.content,
      ),
    };
  },
});
export const decideReview = mutation({
  args: {
    id: v.id("releaseReviews"),
    revision: v.number(),
    decision: v.union(
      v.literal("approved"),
      v.literal("changes requested"),
      v.literal("published"),
    ),
    note: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await caller(ctx),
      row = await ctx.db.get("releaseReviews", args.id);
    if (!row || row.revision !== args.revision)
      throw new ConvexError("Refresh and read the current revision.");
    if (args.decision === "published") {
      if (row.publisherId !== user || row.status !== "approved")
        throw new ConvexError(
          "Only the assigned publisher can release an approved revision.",
        );
      const draft = await ctx.db.get("releaseDrafts", row.draft);
      if (!draft) throw new ConvexError("Revision missing.");
      const result = await writePublication(ctx, row.ownerId, {
        title: row.title,
        folioId: row.folioId,
        content: draft.content,
      });
      await ctx.db.patch("releaseReviews", row._id, {
        status: "published",
        slug: result.slug,
        handle: result.ownerHandle ?? undefined,
      });
    } else {
      if (row.editorId !== user || row.status !== "submitted")
        throw new ConvexError(
          "Only the assigned editor can decide on a submitted revision.",
        );
      if (
        args.note.length > 4000 ||
        (args.decision === "changes requested" && !args.note.trim())
      )
        throw new ConvexError(
          "Describe the requested changes in up to 4000 characters.",
        );
      await ctx.db.patch("releaseReviews", row._id, {
        status: args.decision,
        note: args.note.trim(),
      });
    }
  },
});

/** Recheck the exact outgoing folio when the signed-in author sends it to another publisher. */
export const checkExternalRelease = query({
  args: { folioId: v.string(), title: v.string(), content: v.string() },
  handler: async (ctx, args) => {
    const ownerId = await caller(ctx);
    const content = sanitizeHtml(args.content);
    await checkStyle(ctx, ownerId, args.title, content);
    const review = await reviewFor(ctx, ownerId, args.folioId);
    if (review) {
      const draft = await ctx.db.get("releaseDrafts", review.draft);
      if (
        review.status !== "published" ||
        review.title !== args.title.trim() ||
        draft?.content !== content
      )
        throw new ConvexError(
          "Release this revision from the publication desk before sharing it elsewhere.",
        );
    }
    return null;
  },
});
