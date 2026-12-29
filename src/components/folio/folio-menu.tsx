import { Link } from "@qwik.dev/router";
import { htmlToTypst } from "../../utils/typst/document";
import {
  component$,
  useStore,
  $,
  useSignal,
  useVisibleTask$,
  noSerialize,
  type NoSerialize,
} from "@qwik.dev/core";
import { useConvexClient } from "../../utils/convex-context";
import { api } from "../../../convex/_generated/api";
import {
  exportAs,
  exportDocx,
  exportHtml,
  exportHtmlPage,
  exportPdf,
  downloadBlob,
  safeFilename,
  importAs,
  type ExportFormat,
  type ImportResult,
} from "../../utils/exchange";
import {
  loadFoliosFromIdb,
  saveFolioTypstToIdb,
  saveFoliosToIdb,
  saveActiveFolioIdToIdb,
} from "../../utils/idb";
import {
  buildFolioExportPayload,
  readActiveFolioHtml,
} from "../../utils/folio-export";
import { loadHouseState } from "../../utils/house-store";
import { backupStory, restoreStory } from "../../utils/story/store";
import { backupSet, restoreSet } from "../../utils/set/backup";
import { setDesk } from "../../utils/set/desk";
import { useAuth } from "../../utils/auth-context";
import { getAgent, signInWithBluesky } from "../../utils/atproto";
import {
  ensurePublication,
  loadPublishedDocument,
  publishDocument,
  type PublishResult,
  unpublishDocument,
} from "../../utils/standard-site";
import type { Folio, ProjectBrief } from "../../types";
import type { AppError } from "../../types/application-errors";
import { ApplicationNotice } from "../ui/application-notice";
import {
  createAppError,
  normalizeApplicationError,
} from "../../utils/application-errors";
import {
  reportApplicationDiagnostic,
  reportApplicationError,
} from "../../utils/application-diagnostics";
import { captureProductEvent } from "../../utils/product-analytics";
import { publishViaMicropub } from "../../utils/micropub";
import { Icon } from "../ui/icon";
import { DestinationTag } from "../ui/destination-tag";
import { HoldToConfirm } from "../ui/hold-to-confirm";
import type { TwyneIconName } from "../../utils/icon-system";
import type { LeftBehind } from "../../utils/design/left-behind";

/**
 * The folio's "File" menu. Sits in the editor toolbar and gives the
 * writer three groups of operations:
 *
 *   Export      — markdown / html / txt / twyne-backup
 *   Import      — file picker, recognises format from extension
 *   Share       — publish the folio to a public URL, copy the link,
 *                 unpublish, or open the public view
 *
 * Import rewrites the active folio (or, for `.twyne.json` backups,
 * restores brief + folios + content in one shot). Export never
 * mutates state. Share writes through Convex with the active user's
 * tokenIdentifier; it is a no-op for unauthenticated users.
 */

interface FolioMenuProps {
  brief: ProjectBrief | null;
  /** The current folio's id; used as the publish key. */
  activeFolioId: string | null;
  /** Title of the current folio (drives export filename + publish title). */
  activeFolioName: string;
  /** Author name for the share card; falls back to "Anonymous". */
  authorName?: string;
  /** Optional layout to drive export margins + width. */
  layout?: import("../../types").LayoutSettings;
  /** Optional running header / footer. */
  header?: string;
  footer?: string;
  /**
   * Called when an import replaces the current draft. The host route
   * is responsible for loading the new content into the editor and
   * updating its own state.
   */
  onImported$?: import("@qwik.dev/core").PropFunction<
    (r: ImportResult) => void
  >;
}

/**
 * Compose the public reader URL for a published piece. Uses the first-class
 * /<handle>/<slug> shape. Returns null when the writer hasn't claimed a
 * handle yet — the caller surfaces a "claim a handle" prompt in that case.
 */
function shareUrlFor(
  ownerHandle: string | null | undefined,
  slug: string,
): string | null {
  if (!ownerHandle) return null;
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  return `${origin}/${ownerHandle}/${slug}`;
}

export const FolioMenu = component$<FolioMenuProps>((props) => {
  const auth = useAuth();
  const clientSig = useConvexClient();
  const menuOpen = useSignal(false);
  const menuTrigger = useSignal<HTMLButtonElement>();
  const includePersonaComments = useSignal(false);
  const leftBehind = useSignal<LeftBehind | null>(null);
  const dialog = useSignal<"import" | "share" | null>(null);
  const fileError = useSignal<AppError | null>(null);
  const typstBusy = useSignal(false);
  const typstStatus = useSignal("");
  const typstFailed = useSignal(false);
  const typstAbort = useSignal<NoSerialize<AbortController>>();
  const importBusy = useSignal(false);
  const shareBusy = useSignal(false);
  const shareError = useSignal<AppError | null>(null);
  const shareNotice = useSignal<string | null>(null);
  const shareSlug = useSignal<string | null>(null);
  const shareUrl = useSignal<string | null>(null);
  const copyState = useSignal<"idle" | "copied">("idle");
  const publishedNow = useSignal(false);
  const pdsPublishedNow = useSignal(false);

  // ATProto / Bluesky PDS publishing.
  const pdsBusy = useSignal(false);
  const pdsError = useSignal<AppError | null>(null);
  const pdsResult = useSignal<PublishResult | null>(null);
  const pdsCopyState = useSignal<"idle" | "copied">("idle");
  const pdsHandle = useSignal("");
  const micropubEndpoint = useSignal("");
  const micropubToken = useSignal("");
  const micropubBusy = useSignal(false);
  const micropubResult = useSignal<string | null>(null);
  const micropubError = useSignal<AppError | null>(null);

  const store = useStore({ menuOpen: false });
  void store; // reserved for future menu state

  // A detached folio must not keep compiling or downloading in the background.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    track(() => props.activeFolioId);
    cleanup(() => typstAbort.value?.abort());
  });

  // Close the menu on outside click.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    const open = track(() => menuOpen.value);
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest?.("[data-folio-menu]")) {
        menuOpen.value = false;
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        menuOpen.value = false;
        menuTrigger.value?.focus();
      }
    };
    document.addEventListener("click", onDoc);
    document.addEventListener("keydown", onEsc);
    cleanup(() => {
      document.removeEventListener("click", onDoc);
      document.removeEventListener("keydown", onEsc);
    });
  });

  // Return keyboard focus to File when a modal closes.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    const current = track(() => dialog.value);
    if (!current) return;
    const frame = requestAnimationFrame(() => {
      document
        .querySelector<HTMLElement>(
          "[data-folio-modal] button, [data-folio-modal] input",
        )
        ?.focus();
    });
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") dialog.value = null;
    };
    document.addEventListener("keydown", onEscape);
    cleanup(() => {
      cancelAnimationFrame(frame);
      document.removeEventListener("keydown", onEscape);
      menuTrigger.value?.focus();
    });
  });

  // Load any existing share slug for this folio.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(async ({ track }) => {
    track(() => auth.value.user?.id);
    track(() => props.activeFolioId);
    publishedNow.value = false;
    pdsPublishedNow.value = false;
    if (!auth.value.user || !props.activeFolioId) {
      shareSlug.value = null;
      shareUrl.value = null;
      return;
    }
    const client = clientSig.value;
    if (!client) return;
    try {
      const mine = (await client.query(api.published.listMine, {})) as Array<{
        slug: string;
        ownerHandle: string | null;
        folioId: string;
      }>;
      const existing = mine.find((m) => m.folioId === props.activeFolioId);
      if (existing) {
        shareSlug.value = existing.slug;
        shareUrl.value = shareUrlFor(existing.ownerHandle, existing.slug);
      } else {
        shareSlug.value = null;
        shareUrl.value = null;
      }
    } catch (err) {
      reportApplicationDiagnostic("twyne:folio:list-publications", err, {
        operation: "list-publications",
      });
    }
  });

  // Restore the locally-known PDS record when the writer changes folios or
  // reopens the share panel. The PDS remains the source of truth; IDB only
  // remembers the record key needed for update/delete controls.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(async ({ track }) => {
    track(() => props.activeFolioId);
    const did = track(() => auth.value.atproto?.did);
    if (!props.activeFolioId || !did) {
      pdsResult.value = null;
      return;
    }
    pdsResult.value = await loadPublishedDocument(props.activeFolioId, did);
  });

  /**
   * The page setup travels with the payload — without `layout` the exporter
   * silently fell back to DEFAULT_LAYOUT, so a writer who had set their own
   * margins got someone else's page.
   */
  const buildExportPayload = $((forPublishing = false) =>
    buildFolioExportPayload({
      folioId: props.activeFolioId,
      folioName: props.activeFolioName,
      brief: props.brief,
      layout: props.layout,
      header: props.header,
      footer: props.footer,
      includePersonaComments: !forPublishing && includePersonaComments.value,
    }),
  );

  const doExportPdf = $(async () => {
    fileError.value = null;
    try {
      const payload = await buildExportPayload();
      menuOpen.value = false;
      await exportPdf(payload);
      void captureProductEvent("draft_exported", { format: "pdf" });
    } catch (err) {
      reportApplicationDiagnostic("twyne:folio:export-pdf", err, {
        operation: "export",
      });
      fileError.value = normalizeApplicationError(err, {
        source: "application",
        metadata: { operation: "export" },
      });
    }
  });

  const doExportTypst = $(async (format: "pdf" | "source") => {
    if (typstBusy.value) return;
    const controller = new AbortController();
    typstAbort.value = noSerialize(controller);
    typstBusy.value = true;
    typstFailed.value = false;
    typstStatus.value = "Preparing your manuscript…";
    fileError.value = null;
    menuOpen.value = false;
    try {
      const payload = await buildExportPayload();
      controller.signal.throwIfAborted();
      const { exportTypst } = await import("../../utils/typst/export");
      const blob = await exportTypst(payload, format, {
        signal: controller.signal,
        onProgress: (message) => {
          typstStatus.value = message;
        },
      });
      controller.signal.throwIfAborted();
      downloadBlob(
        blob,
        safeFilename(payload.title, format === "pdf" ? "pdf" : "typ"),
      );
      typstStatus.value =
        format === "pdf" ? "Typst PDF downloaded." : "Typst source downloaded.";
    } catch (error) {
      if (controller.signal.aborted) {
        typstStatus.value = "Export cancelled.";
      } else {
        typstFailed.value = true;
        typstStatus.value =
          error instanceof Error
            ? error.message
            : "Typst export failed. Please try again.";
      }
    } finally {
      typstBusy.value = false;
      typstAbort.value = undefined;
    }
  });

  const doExport = $(async (format: ExportFormat) => {
    fileError.value = null;
    try {
      const payload = await buildExportPayload();
      if (format === "twyne-backup" && props.activeFolioId) {
        const house = await loadHouseState();
        payload.story = await backupStory(house, props.activeFolioId);
        payload.set = await backupSet(house, props.activeFolioId);
      }
      const blob =
        format === "docx"
          ? await exportDocx(payload)
          : format === "html"
            ? new Blob([await exportHtmlPage(payload)], {
                type: "text/html;charset=utf-8",
              })
            : exportAs(format, payload);
      const ext =
        format === "markdown"
          ? "md"
          : format === "html"
            ? "html"
            : format === "txt"
              ? "txt"
              : format === "docx"
                ? "docx"
                : "twyne.json";
      downloadBlob(blob, safeFilename(props.activeFolioName, ext));
      menuOpen.value = false;
      void captureProductEvent("draft_exported", {
        format: format === "twyne-backup" ? "twyne_backup" : format,
      });
    } catch (err) {
      reportApplicationDiagnostic("twyne:folio:export", err, {
        operation: "export",
      });
      fileError.value = normalizeApplicationError(err, {
        source: "application",
        metadata: { operation: "export" },
      });
    }
  });

  const handleImportFile = $(async (file: File) => {
    importBusy.value = true;
    fileError.value = null;
    try {
      const result = await importAs(file);
      // Persist to the active folio.
      const activeId = props.activeFolioId;
      let landedId = activeId;
      if (activeId) {
        await saveFolioTypstToIdb(
          activeId,
          result.typstSource ?? htmlToTypst(result.html),
          result.html,
        );
      } else {
        // No active folio — create one.
        const folio: Folio = {
          id: crypto.randomUUID(),
          name: result.title,
          type: "draft",
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
        const folios = await loadFoliosFromIdb();
        await saveFoliosToIdb([...folios, folio]);
        await saveFolioTypstToIdb(
          folio.id,
          result.typstSource ?? htmlToTypst(result.html),
          result.html,
        );
        await saveActiveFolioIdToIdb(folio.id);
        landedId = folio.id;
        void captureProductEvent("folio_created", {
          source: "import",
          folio_type: folio.type,
        });
      }
      if (result.story && landedId)
        await restoreStory(
          await loadHouseState(),
          landedId,
          result.story,
        ).catch((error: unknown) => {
          // The pages are in: leave them, and say what is missing.
          reportApplicationError("twyne:story:restore", error, {
            title: "The pages came back, but not their story wall",
          });
        });
      if (result.set && landedId)
        await restoreSet(await loadHouseState(), landedId, result.set)
          .then(() => setDesk(landedId!).again())
          .catch((error: unknown) => {
            reportApplicationError("twyne:set:restore", error, {
              title: "The pages came back, but not the plans of their places",
            });
          });
      dialog.value = null;
      if (props.onImported$) {
        await props.onImported$(result);
      }
    } catch (err) {
      reportApplicationDiagnostic("twyne:folio:import", err, {
        operation: "import",
      });
      const normalized = normalizeApplicationError(err, {
        source: "application",
        metadata: { operation: "import" },
      });
      fileError.value =
        normalized.code === "MALFORMED_RESPONSE" ||
        normalized.code === "VALIDATION_FAILED"
          ? createAppError("VALIDATION_FAILED", {
              source: "validation",
              validationKey: "invalid_format",
              metadata: { operation: "import" },
            })
          : normalized;
    } finally {
      importBusy.value = false;
    }
  });

  const doPublish = $(async () => {
    publishedNow.value = false;
    shareBusy.value = true;
    shareError.value = null;
    shareNotice.value = null;
    try {
      if (!auth.value.user) {
        shareError.value = createAppError("AUTHENTICATION_REQUIRED", {
          source: "auth",
          metadata: { operation: "publish" },
        });
        return;
      }
      if (!props.activeFolioId) {
        shareError.value = createAppError("VALIDATION_FAILED", {
          source: "validation",
          validationKey: "required",
          metadata: { operation: "publish", field: "activeFolioId" },
        });
        return;
      }
      const client = clientSig.value;
      if (!client) {
        shareError.value = createAppError("NETWORK_UNAVAILABLE", {
          source: "convex",
          metadata: { operation: "publish" },
        });
        return;
      }
      const [payload, { publishedBody }] = await Promise.all([
        buildExportPayload(true),
        import("../../utils/design/publish"),
      ]);
      const draftText = await publishedBody(payload);

      // If the caller is an admin, route the publish through
      // the blog stream (`kind: "blog"`) so it shows up on
      // /blog instead of just at the private share URL. The
      // server checks the admin roster; non-admins asking for
      // "blog" get a plain "post" with `requestedBlog: true`
      // in the response so the client can surface a "you're
      // not an admin" message.
      const isAdmin = await client.query(api.admins.isCurrentUserAdmin, {});
      const result = (await client.mutation(api.published.publish, {
        folioId: props.activeFolioId,
        title: props.activeFolioName || "Untitled",
        authorName: props.authorName ?? undefined,
        briefSummary: props.brief?.answers.goal ?? undefined,
        content: draftText,
        kind: isAdmin ? "blog" : "post",
      })) as {
        slug: string;
        ownerHandle: string | null;
        kind: "post" | "blog";
        requestedBlog: boolean;
      };
      shareSlug.value = result.slug;
      publishedNow.value = true;
      // Admin publishes land on the blog feed; everyone else gets a
      // share URL using their claimed handle. A writer without a
      // claimed handle is prompted to claim one in Settings — the
      // piece is still published and readable at the handle-less URL
      // once they claim one (the server denormalizes ownerHandle on
      // the next publish or via claimHandle's backfill).
      shareUrl.value = isAdmin
        ? `${window.location.origin}/blog/${result.slug}`
        : shareUrlFor(result.ownerHandle, result.slug);
      if (!isAdmin && !result.ownerHandle) {
        shareNotice.value =
          "Published — claim a writer handle in Settings to get your share URL.";
      }
      if (result.requestedBlog && !isAdmin) {
        shareNotice.value =
          "You're not in the blog roster — published as a private share instead.";
      }
      void captureProductEvent("draft_published", {
        destination: result.kind === "blog" ? "twyne_blog" : "twyne_share",
      });
    } catch (err) {
      reportApplicationDiagnostic("twyne:folio:publish", err, {
        operation: "publish",
      });
      shareError.value = normalizeApplicationError(err, {
        source: "convex",
        metadata: { operation: "publish" },
      });
    } finally {
      shareBusy.value = false;
    }
  });

  const doUnpublish = $(async () => {
    if (!shareSlug.value) return;
    shareBusy.value = true;
    shareError.value = null;
    shareNotice.value = null;
    try {
      const client = clientSig.value;
      if (!client) {
        shareError.value = createAppError("NETWORK_UNAVAILABLE", {
          source: "convex",
          metadata: { operation: "unpublish" },
        });
        return;
      }
      await client.mutation(api.published.unpublish, {
        slug: shareSlug.value,
      });
      shareSlug.value = null;
      shareUrl.value = null;
      publishedNow.value = false;
      menuTrigger.value?.focus();
    } catch (err) {
      reportApplicationDiagnostic("twyne:folio:unpublish", err, {
        operation: "unpublish",
      });
      shareError.value = normalizeApplicationError(err, {
        source: "convex",
        metadata: { operation: "unpublish" },
      });
    } finally {
      shareBusy.value = false;
    }
  });

  const copyLink = $(async () => {
    if (!shareUrl.value) return;
    try {
      await navigator.clipboard.writeText(shareUrl.value);
      copyState.value = "copied";
      setTimeout(() => (copyState.value = "idle"), 1500);
    } catch (err) {
      reportApplicationDiagnostic("twyne:folio:copy-public-link", err, {
        operation: "copy-public-link",
      });
      shareError.value = normalizeApplicationError(err, {
        source: "application",
        metadata: { operation: "copy-public-link" },
      });
    }
  });

  const checkExternalRelease = $(async (title: string, content: string) => {
    if (!auth.value.user) return;
    if (!clientSig.value || !props.activeFolioId)
      throw new Error("Connect your account to check the publication rules.");
    await clientSig.value.query(api.published.checkExternalRelease, {
      folioId: props.activeFolioId,
      title,
      content,
    });
  });

  const doPublishPds = $(async () => {
    pdsPublishedNow.value = false;
    pdsBusy.value = true;
    pdsError.value = null;
    try {
      if (!props.activeFolioId) {
        pdsError.value = createAppError("VALIDATION_FAILED", {
          source: "validation",
          validationKey: "required",
          metadata: { operation: "publish-pds", field: "activeFolioId" },
        });
        return;
      }
      const agent = await getAgent();
      const html = await readActiveFolioHtml(props.activeFolioId);
      const folios = await loadFoliosFromIdb();
      const folio =
        folios.find((f) => f.id === props.activeFolioId) ??
        ({
          id: props.activeFolioId,
          name: props.activeFolioName || "Untitled",
          type: "draft",
          createdAt: Date.now(),
          updatedAt: Date.now(),
        } as Folio);
      const pubName =
        auth.value.atproto?.displayName ||
        auth.value.atproto?.handle ||
        props.authorName ||
        "My Twyne publication";
      await checkExternalRelease(folio.name, html);
      const publication = await ensurePublication(agent, {
        name: pubName,
      });
      pdsResult.value = await publishDocument(agent, {
        folio,
        html,
        brief: props.brief,
        publication,
      });
      pdsPublishedNow.value = true;
      void captureProductEvent("draft_published", {
        destination: "standard_site",
      });
    } catch (err) {
      reportApplicationDiagnostic("twyne:folio:publish-pds", err, {
        operation: "publish-pds",
      });
      pdsError.value = normalizeApplicationError(err, {
        source: "provider",
        metadata: { operation: "publish-pds", provider: "atproto" },
      });
    } finally {
      pdsBusy.value = false;
    }
  });

  const doConnectPds = $(async () => {
    pdsBusy.value = true;
    pdsError.value = null;
    try {
      // Redirects to the PDS's own approval page; /auth/callback/ restores
      // the publishing session on return.
      await signInWithBluesky(pdsHandle.value);
    } catch (err) {
      pdsError.value = normalizeApplicationError(err, {
        source: "provider",
        metadata: { operation: "connect-pds", provider: "atproto" },
      });
      pdsBusy.value = false;
    }
  });

  const doUnpublishPds = $(async () => {
    if (!props.activeFolioId) return;
    pdsBusy.value = true;
    pdsError.value = null;
    try {
      const agent = await getAgent();
      await unpublishDocument(agent, props.activeFolioId);
      pdsResult.value = null;
      pdsPublishedNow.value = false;
      menuTrigger.value?.focus();
    } catch (err) {
      reportApplicationDiagnostic("twyne:folio:unpublish-pds", err, {
        operation: "unpublish-pds",
      });
      pdsError.value = normalizeApplicationError(err, {
        source: "provider",
        metadata: { operation: "unpublish-pds", provider: "atproto" },
      });
    } finally {
      pdsBusy.value = false;
    }
  });

  const copyPdsUri = $(async () => {
    const uri = pdsResult.value?.uri;
    if (!uri) return;
    try {
      await navigator.clipboard.writeText(uri);
      pdsCopyState.value = "copied";
      setTimeout(() => (pdsCopyState.value = "idle"), 1500);
    } catch (err) {
      reportApplicationDiagnostic("twyne:folio:copy-pds-uri", err, {
        operation: "copy-pds-uri",
      });
      pdsError.value = normalizeApplicationError(err, {
        source: "application",
        metadata: { operation: "copy-pds-uri" },
      });
    }
  });

  const doPublishMicropub = $(async () => {
    micropubBusy.value = true;
    micropubError.value = null;
    micropubResult.value = null;
    try {
      const payload = await buildExportPayload(true);
      await checkExternalRelease(payload.title, payload.html);
      // The site it goes to dresses it in its own style.
      const standalone = exportHtml({ ...payload, design: undefined });
      const article =
        standalone.match(/<article>([\s\S]*?)<\/article>/i)?.[1] ??
        payload.html;
      const result = await publishViaMicropub({
        endpoint: micropubEndpoint.value,
        token: micropubToken.value,
        title: payload.title,
        html: article,
      });
      micropubToken.value = "";
      micropubResult.value = result.url ?? "Published successfully.";
      void captureProductEvent("draft_published", {
        destination: "micropub",
      });
    } catch (err) {
      reportApplicationDiagnostic("twyne:folio:publish-micropub", err, {
        operation: "publish-micropub",
      });
      micropubError.value = normalizeApplicationError(err, {
        source: "provider",
        metadata: { operation: "publish-micropub" },
      });
    } finally {
      micropubBusy.value = false;
    }
  });

  return (
    <div class="relative" data-folio-menu>
      <button
        ref={menuTrigger}
        class="btn-paper inline-flex items-center gap-1.5 text-xs"
        onClick$={() => {
          menuOpen.value = !menuOpen.value;
          if (menuOpen.value)
            void import("../../utils/design/left-behind").then(
              async (design) => {
                leftBehind.value = await design.leftBehind(
                  props.activeFolioId,
                  props.layout,
                );
              },
            );
        }}
        aria-haspopup="menu"
        aria-expanded={menuOpen.value}
        title="Export, import, share"
      >
        <Icon name="file" size={16} />
        File <span aria-hidden="true">▾</span>
      </button>
      {menuOpen.value && (
        <div
          class="press-popover absolute right-0 top-full mt-1 w-56 folio z-50"
          role="menu"
          style={{ padding: "0.4rem 0", whiteSpace: "normal" }}
        >
          <Link
            href={
              props.activeFolioId
                ? `/house/?folio=${encodeURIComponent(props.activeFolioId)}`
                : "/house/"
            }
            role="menuitem"
            class="block px-3 py-2 text-sm hover:bg-[var(--color-paper-2)]"
            onClick$={() => (menuOpen.value = false)}
          >
            Dossier &amp; House context
          </Link>
          <Link
            href={`/house/publication/?folio=${encodeURIComponent(props.activeFolioId ?? "")}`}
            role="menuitem"
            class="block px-3 py-2 text-sm hover:bg-[var(--color-paper-2)]"
            onClick$={() => (menuOpen.value = false)}
          >
            Publication desk &amp; book packages
          </Link>
          {/* One docket for the whole group: every export is a file
              written to this device; nothing is sent anywhere. */}
          <p class="dept-label flex items-center justify-between px-3 py-1.5">
            Export <DestinationTag to="local" />
          </p>
          <label class="mx-3 mb-1 flex cursor-pointer items-start gap-2 border-b border-dashed border-[var(--color-paper-3)] pb-2 text-[12px] text-[var(--color-ink)]">
            <input
              type="checkbox"
              checked={includePersonaComments.value}
              onChange$={(_, element) => {
                includePersonaComments.value = element.checked;
              }}
              class="mt-0.5 h-3.5 w-3.5 flex-none accent-[var(--color-vermilion)]"
              aria-describedby="persona-comments-export-hint"
            />
            <span>
              <span
                class="block leading-4"
                style="font-family: var(--font-typewriter);"
              >
                Include persona comments
              </span>
              <span
                id="persona-comments-export-hint"
                class="mt-0.5 block text-[10px] leading-4 text-[var(--color-ink-muted)]"
                style="font-family: var(--font-serif);"
              >
                The HTML page includes comments and their replies.
              </span>
            </span>
          </label>
          <MenuItem
            icon="code-file"
            label="HTML page (.html)"
            onClick$={() => doExport("html")}
          />
          <MenuItem icon="file-pdf" label="PDF…" onClick$={doExportPdf} />
          <MenuItem
            icon="file-pdf"
            label={typstBusy.value ? "Preparing Typst export…" : "PDF (Typst)…"}
            disabled={typstBusy.value}
            onClick$={() => doExportTypst("pdf")}
          />
          <MenuItem
            icon="code-file"
            label="Typst source (.typ)"
            disabled={typstBusy.value}
            onClick$={() => doExportTypst("source")}
          />
          {typstBusy.value && (
            <MenuItem
              icon="close-circle"
              label="Cancel Typst export"
              onClick$={() => typstAbort.value?.abort()}
            />
          )}
          <MenuItem
            icon="document-text"
            label="Markdown (.md)"
            note={leftBehind.value?.words}
            onClick$={() => doExport("markdown")}
          />
          <MenuItem
            icon="document-text"
            label="Microsoft Word (.docx)"
            note={leftBehind.value?.docx}
            onClick$={() => doExport("docx")}
          />
          <MenuItem
            icon="file"
            label="Plain text"
            note={leftBehind.value?.words}
            onClick$={() => doExport("txt")}
          />
          <MenuItem
            icon="save"
            label="Twyne backup (.json)"
            onClick$={() => doExport("twyne-backup")}
          />
          <hr class="my-1 border-[var(--color-paper-3)]" />
          <MenuItem
            icon="file-up"
            label="Import…"
            onClick$={() => {
              menuOpen.value = false;
              dialog.value = "import";
              fileError.value = null;
            }}
          />
          <hr class="my-1 border-[var(--color-paper-3)]" />
          <MenuItem
            icon="share"
            label={shareSlug.value ? "Manage share…" : "Share…"}
            onClick$={() => {
              menuOpen.value = false;
              dialog.value = "share";
              shareError.value = null;
              shareNotice.value = null;
            }}
          />
          <hr class="my-1 border-[var(--color-paper-3)]" />
          <Link
            href="/library/"
            class="flex w-full items-center gap-2 px-3 py-1.5 text-[13px] text-[var(--color-ink)] hover:bg-[var(--color-paper-soft)] focus-ring"
          >
            <Icon name="page" /> Manage folios…
          </Link>
          {fileError.value && (
            <div class="px-2 pt-2">
              <ApplicationNotice
                error={fileError.value}
                compact
                onDismiss$={$(() => {
                  fileError.value = null;
                })}
              />
            </div>
          )}
        </div>
      )}

      {typstStatus.value && !menuOpen.value && (
        <div class="press-popover absolute right-0 top-full mt-1 w-72 max-w-[90vw] folio z-50 p-3 text-xs">
          <p
            role={typstFailed.value ? "alert" : "status"}
            class="leading-5 text-[var(--color-ink)]"
          >
            {typstStatus.value}
          </p>
          <button
            class="btn-paper text-xs mt-2"
            onClick$={() => {
              if (typstBusy.value) typstAbort.value?.abort();
              else typstStatus.value = "";
            }}
          >
            {typstBusy.value ? "Cancel export" : "Dismiss"}
          </button>
        </div>
      )}

      {dialog.value === "import" && (
        <div
          class="press-scrim fixed inset-0 z-50 flex items-center justify-center"
          onClick$={(e) => {
            if (e.target === e.currentTarget) dialog.value = null;
          }}
        >
          <div
            class="press-popover folio p-5 w-[28rem] max-w-[92vw]"
            role="dialog"
            data-folio-modal
            aria-modal="true"
            aria-label="Import a document"
          >
            <p class="dept-label">Import</p>
            <h3
              class="mt-1 text-lg text-[var(--color-ink)]"
              style="font-family: var(--font-display); font-weight: 600;"
            >
              Bring a piece into the room
            </h3>
            <p
              class="mt-2 text-[13px] leading-5 text-[var(--color-ink-light)]"
              style="font-family: var(--font-serif);"
            >
              Accepts <code>.docx</code>, <code>.md</code>,{" "}
              <code>.markdown</code>, <code>.html</code>, <code>.htm</code>,{" "}
              <code>.txt</code>, and Twyne backups (<code>.twyne.json</code>).
              The file becomes the active folio.
            </p>

            <label
              class="mt-4 block border border-dashed border-[var(--color-paper-3)] bg-[var(--color-paper-soft)] p-4 text-center cursor-pointer"
              style="border-radius: 2px;"
            >
              <input
                type="file"
                accept=".typ,.docx,.md,.markdown,.html,.htm,.txt,.json,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/markdown,text/html,text/plain,application/json"
                class="sr-only"
                onChange$={async (e) => {
                  const file = (e.target as HTMLInputElement).files?.[0];
                  if (file) await handleImportFile(file);
                }}
              />
              <span
                class="text-xs tracking-[0.16em] uppercase text-[var(--color-ink-muted)]"
                style="font-family: var(--font-typewriter);"
              >
                {importBusy.value ? "reading…" : "click to choose a file"}
              </span>
            </label>

            {fileError.value && (
              <div class="mt-3">
                <ApplicationNotice
                  error={fileError.value}
                  compact
                  onDismiss$={$(() => {
                    fileError.value = null;
                  })}
                />
              </div>
            )}

            <div class="mt-4 flex justify-end gap-2">
              <button
                class="btn-paper text-xs"
                onClick$={() => {
                  dialog.value = null;
                }}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {dialog.value === "share" && (
        <div
          class="press-scrim fixed inset-0 z-50 flex items-center justify-center"
          onClick$={(e) => {
            if (e.target === e.currentTarget) dialog.value = null;
          }}
        >
          <div
            class="press-popover folio max-h-[90vh] w-[30rem] max-w-[92vw] overflow-y-auto p-5"
            role="dialog"
            data-folio-modal
            aria-modal="true"
            aria-label="Share this piece"
            style="white-space: normal; overflow-wrap: anywhere;"
          >
            <p class="dept-label">Share</p>
            <h3
              class="mt-1 text-lg text-[var(--color-ink)]"
              style="font-family: var(--font-display); font-weight: 600;"
            >
              Publish a reading view
            </h3>
            <p
              class="mt-2 text-[13px] leading-5 text-[var(--color-ink-light)]"
              style="font-family: var(--font-serif);"
            >
              Anyone with the link can read this piece. There is no edit access
              — it's a public galley, not a co-authoring session. Unpublishing
              takes the page down immediately.
            </p>

            {!auth.value.user ? (
              <p
                class="mt-4 text-[12px] text-[var(--color-vermilion)]"
                style="font-family: var(--font-typewriter);"
              >
                Sign in (the editor's office, top right) to publish.
              </p>
            ) : shareUrl.value ? (
              <div class="mt-4 space-y-3">
                <button
                  class={[
                    "btn-press w-full",
                    publishedNow.value && "press-published",
                  ]}
                  data-consequence="public"
                  onClick$={doPublish}
                  disabled={shareBusy.value || publishedNow.value}
                >
                  {shareBusy.value
                    ? "Updating…"
                    : publishedNow.value
                      ? "Published"
                      : "Update the page"}{" "}
                  <DestinationTag to="public" />
                </button>
                <p class="dept-label">Live at</p>
                <div class="flex gap-2">
                  <input
                    readOnly
                    value={shareUrl.value}
                    class="field-input min-w-0 flex-1 text-[12px]"
                    style="font-family: var(--font-mono);"
                    onFocus$={(e) => (e.target as HTMLInputElement).select()}
                  />
                  <button class="btn-press text-xs" onClick$={copyLink}>
                    {copyState.value === "copied" ? "Copied" : "Copy"}
                  </button>
                </div>
                <div class="flex gap-2">
                  <a
                    href={shareUrl.value}
                    target="_blank"
                    rel="noopener noreferrer"
                    class="btn-paper text-xs flex-1"
                  >
                    Open the public view ↗
                  </a>
                  <HoldToConfirm
                    class="btn-paper text-xs"
                    onConfirm$={doUnpublish}
                    disabled={shareBusy.value}
                    label="Unpublish this reading view"
                    hint="hold to unpublish"
                    consequence="erase"
                  >
                    Unpublish
                  </HoldToConfirm>
                </div>
              </div>
            ) : (
              <div class="mt-4 space-y-3">
                <p class="dept-label">Title to publish</p>
                <p
                  class="text-[14px] text-[var(--color-ink)]"
                  style="font-family: var(--font-display); font-weight: 600;"
                >
                  {props.activeFolioName || "Untitled"}
                </p>
                <button
                  class={[
                    "btn-press w-full",
                    publishedNow.value && "press-published",
                  ]}
                  data-consequence="public"
                  onClick$={doPublish}
                  disabled={shareBusy.value || publishedNow.value}
                >
                  {shareBusy.value
                    ? "Publishing…"
                    : publishedNow.value
                      ? "Published"
                      : "Publish now"}{" "}
                  <DestinationTag to="public" />
                </button>
              </div>
            )}

            {auth.value.user && leftBehind.value?.online && (
              <p class="mt-3 text-[12px] leading-5 text-[var(--color-ink-light)]">
                {leftBehind.value.online}
              </p>
            )}

            {shareNotice.value && (
              <p
                class="mt-3 border border-[var(--color-mustard)] bg-[var(--color-paper-soft)] p-3 text-[12px] text-[var(--color-ink-light)]"
                role="status"
                style="font-family: var(--font-serif); border-radius: 2px;"
              >
                {shareNotice.value}
              </p>
            )}

            {shareError.value && (
              <div class="mt-3">
                <ApplicationNotice
                  error={shareError.value}
                  compact
                  recoveryLabel={
                    shareError.value.code === "AUTHENTICATION_REQUIRED"
                      ? "Sign in"
                      : undefined
                  }
                  recoveryHref={
                    shareError.value.code === "AUTHENTICATION_REQUIRED"
                      ? "/signin/"
                      : undefined
                  }
                  onDismiss$={$(() => {
                    shareError.value = null;
                  })}
                />
              </div>
            )}

            <div class="mt-5 border-t border-dashed border-[var(--color-paper-3)] pt-4">
              <p class="dept-label">Your own domain</p>
              <h4
                class="mt-1 text-[15px] text-[var(--color-ink)]"
                style="font-family: var(--font-display); font-weight: 600;"
              >
                Download a site-ready page
              </h4>
              <p class="mt-2 text-[12px] leading-5 text-[var(--color-ink-light)]">
                Twyne packages the piece as one complete HTML file with its
                reading layout, print styles, notes, and bibliography. Rename it{" "}
                <code>index.html</code>, upload it to your web host, and use
                that host's domain or DNS settings. No Twyne account or runtime
                is required for the published page.
              </p>
              <button
                type="button"
                class="btn-paper mt-3 w-full text-xs"
                onClick$={() => doExport("html")}
              >
                Download page for my domain
              </button>
            </div>

            <div class="mt-5 pt-4 border-t border-dashed border-[var(--color-paper-3)]">
              <p class="dept-label">Your own repo</p>
              <h4
                class="mt-1 text-[15px] text-[var(--color-ink)]"
                style="font-family: var(--font-display); font-weight: 600;"
              >
                Publish to your PDS (Bluesky)
              </h4>
              {auth.value.atproto ? (
                <div class="mt-2 space-y-3">
                  <p
                    class="text-[13px] leading-5 text-[var(--color-ink-light)]"
                    style="font-family: var(--font-serif);"
                  >
                    Files this piece as a <code>site.standard.document</code> in
                    your own ATProto repository, discoverable across the
                    ATmosphere. {leftBehind.value?.elsewhere}
                  </p>
                  {pdsResult.value ? (
                    <div class="space-y-2">
                      <p class="dept-label">Record</p>
                      <div class="flex gap-2">
                        <input
                          readOnly
                          value={pdsResult.value.uri}
                          class="field-input flex-1 text-[11px]"
                          style="font-family: var(--font-mono);"
                          onFocus$={(e) =>
                            (e.target as HTMLInputElement).select()
                          }
                        />
                        <button class="btn-press text-xs" onClick$={copyPdsUri}>
                          {pdsCopyState.value === "copied" ? "Copied" : "Copy"}
                        </button>
                      </div>
                      <div class="flex gap-2">
                        <a
                          href={pdsResult.value.viewerUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          class="btn-paper text-xs flex-1"
                        >
                          Open the reading view ↗
                        </a>
                        <a
                          href={pdsResult.value.explorerUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          class="btn-paper text-xs flex-1"
                        >
                          Inspect the record ↗
                        </a>
                      </div>
                      <button
                        class={[
                          "btn-paper text-xs w-full",
                          pdsPublishedNow.value && "press-published",
                        ]}
                        data-consequence="public"
                        onClick$={doPublishPds}
                        disabled={pdsBusy.value}
                      >
                        {pdsBusy.value
                          ? "Updating…"
                          : pdsPublishedNow.value
                            ? "Published"
                            : "Re-publish (update)"}{" "}
                        <DestinationTag to="public" />
                      </button>
                      <HoldToConfirm
                        class="btn-paper text-xs w-full"
                        onConfirm$={doUnpublishPds}
                        disabled={pdsBusy.value}
                        label="Unpublish from PDS"
                        hint="hold to unpublish"
                        consequence="erase"
                      >
                        Unpublish from PDS
                      </HoldToConfirm>
                    </div>
                  ) : (
                    <button
                      class="btn-press w-full"
                      data-consequence="public"
                      onClick$={doPublishPds}
                      disabled={pdsBusy.value}
                    >
                      {pdsBusy.value
                        ? "Filing to your repo…"
                        : "Publish to your PDS"}{" "}
                      <DestinationTag to="public" />
                    </button>
                  )}
                  {pdsError.value && (
                    <ApplicationNotice
                      error={pdsError.value}
                      compact
                      recoveryLabel={
                        pdsError.value.code === "CONFIGURATION_ERROR"
                          ? "Open settings"
                          : undefined
                      }
                      recoveryHref={
                        pdsError.value.code === "CONFIGURATION_ERROR"
                          ? "/settings/"
                          : undefined
                      }
                      onDismiss$={$(() => {
                        pdsError.value = null;
                      })}
                    />
                  )}
                </div>
              ) : (
                <form
                  class="mt-2 space-y-2"
                  preventdefault:submit
                  onSubmit$={doConnectPds}
                >
                  <p
                    class="text-[12px] text-[var(--color-ink-muted)]"
                    style="font-family: var(--font-typewriter);"
                  >
                    Connect the repository to publish into — your Not Organic
                    handle (yourname.pds.notorganic.info) or any Bluesky handle.
                  </p>
                  <input
                    class="w-full border border-[var(--color-paper-3)] bg-transparent px-2 py-1 text-[13px]"
                    type="text"
                    autoComplete="username"
                    placeholder="yourname.pds.notorganic.info"
                    aria-label="PDS handle"
                    bind:value={pdsHandle}
                  />
                  <button
                    class="btn-paper text-xs w-full"
                    type="submit"
                    disabled={pdsBusy.value}
                  >
                    {pdsBusy.value ? "Opening your PDS…" : "Connect PDS"}
                  </button>
                </form>
              )}
            </div>

            <form
              class="mt-5 border-t border-dashed border-[var(--color-paper-3)] pt-4"
              preventdefault:submit
              onSubmit$={doPublishMicropub}
            >
              <p class="dept-label">Your publishing system</p>
              <h4
                class="mt-1 text-[15px] text-[var(--color-ink)]"
                style="font-family: var(--font-display); font-weight: 600;"
              >
                Publish with Micropub
              </h4>
              <p class="mt-2 text-[12px] leading-5 text-[var(--color-ink-light)]">
                Works with WordPress, Ghost, IndieWeb sites, and newsletter
                tools that provide a Micropub endpoint. Your token is used for
                this request only and is not saved by Twyne.{" "}
                {leftBehind.value?.elsewhere}
              </p>
              <label class="field-label mt-3" for="micropub-endpoint">
                Endpoint
              </label>
              <input
                id="micropub-endpoint"
                class="field-input w-full text-xs"
                type="url"
                value={micropubEndpoint.value}
                placeholder="https://example.com/micropub"
                onInput$={(_, element) => {
                  micropubEndpoint.value = element.value;
                }}
              />
              <label class="field-label mt-3" for="micropub-token">
                Access token
              </label>
              <input
                id="micropub-token"
                class="field-input w-full text-xs"
                type="password"
                autocomplete="off"
                value={micropubToken.value}
                onInput$={(_, element) => {
                  micropubToken.value = element.value;
                }}
              />
              <button
                type="submit"
                class={[
                  "btn-press mt-3 w-full",
                  micropubResult.value && "press-published",
                ]}
                data-consequence="public"
                disabled={
                  micropubBusy.value ||
                  !micropubEndpoint.value.trim() ||
                  !micropubToken.value.trim()
                }
              >
                {micropubBusy.value
                  ? "Publishing…"
                  : micropubResult.value
                    ? "Published"
                    : "Publish via Micropub"}{" "}
                <DestinationTag to="public" />
              </button>
              {micropubResult.value && (
                <p
                  class="mt-3 break-all text-xs text-[var(--color-sage)]"
                  role="status"
                >
                  {micropubResult.value.startsWith("http") ? (
                    <a
                      href={micropubResult.value}
                      target="_blank"
                      rel="noopener noreferrer"
                      class="underline"
                    >
                      Open published post ↗
                    </a>
                  ) : (
                    micropubResult.value
                  )}
                </p>
              )}
              {micropubError.value && (
                <div class="mt-3">
                  <ApplicationNotice
                    error={micropubError.value}
                    compact
                    onRetry$={doPublishMicropub}
                    onDismiss$={$(() => {
                      micropubError.value = null;
                    })}
                  />
                </div>
              )}
            </form>

            <div class="mt-4 flex justify-end">
              <button
                class="btn-paper text-xs"
                onClick$={() => {
                  dialog.value = null;
                }}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
});

interface MenuItemProps {
  icon: TwyneIconName;
  label: string;
  /** What the file leaves behind. */
  note?: string;
  disabled?: boolean;
  onClick$: import("@qwik.dev/core").PropFunction<() => void>;
}

const MenuItem = component$<MenuItemProps>((props) => {
  return (
    <button
      class="flex w-full items-center gap-2 text-left px-3 py-1.5 text-[13px] text-[var(--color-ink)] hover:bg-[var(--color-paper-soft)] focus-ring"
      style="font-family: var(--font-serif); border-radius: 0;"
      onClick$={props.onClick$}
      disabled={props.disabled}
      role="menuitem"
    >
      <Icon name={props.icon} size={16} />
      <span>
        {props.label}
        {props.note && (
          <span class="block text-[11px] leading-4 text-[var(--color-ink-muted)]">
            {props.note}
          </span>
        )}
      </span>
    </button>
  );
});
