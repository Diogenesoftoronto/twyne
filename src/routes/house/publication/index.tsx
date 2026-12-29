import { $, component$, useSignal, useVisibleTask$ } from "@qwik.dev/core";
import { type DocumentHead, useLocation } from "@qwik.dev/router";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../../../convex/_generated/api";
import { useConvexClient } from "../../../utils/convex-context";
import { useAuth } from "../../../utils/auth-context";
import { loadFoliosFromIdb, loadFolioContentFromIdb } from "../../../utils/idb";
import type { Folio } from "../../../types";
import { PublicationTrail } from "./publication-trail";
import { draftHref } from "../../../components/house/folio-binder";
import { BookPackages } from "./book-packages";
import { LayoutGallery } from "./layout-gallery";
import { StyleFeedback } from "./style-feedback";

type ReviewPage = FunctionReturnType<typeof api.published.reviewPage>;
type ReviewRole = "author" | "editor" | "publisher";

const Review = component$<{
  row: ReviewPage["page"][number];
  role: ReviewRole;
}>(({ row, role }) => {
  const client = useConvexClient();
  const revision = useSignal(0),
    text = useSignal(""),
    note = useSignal(""),
    message = useSignal("");
  const decide = $(
    async (decision: "approved" | "changes requested" | "published") => {
      try {
        if (!client.value) throw new Error("Sign in to continue.");
        await client.value.mutation(api.published.decideReview, {
          id: row._id,
          revision: revision.value,
          decision,
          note: note.value,
        });
        message.value = "";
      } catch (e) {
        message.value = String(e);
      }
    },
  );
  return (
    <article class="border-t py-4">
      <h3>
        {row.title} · revision {row.revision}
      </h3>
      <p>
        {role} · {row.status}
      </p>
      {row.note && <p>{row.note}</p>}
      <button
        class="btn-paper"
        onClick$={async () => {
          try {
            if (!client.value) throw new Error("Sign in to read.");
            const result = await client.value.query(api.published.readReview, {
              id: row._id,
            });
            text.value = result.text;
            revision.value = result.revision;
            message.value = "";
          } catch (e) {
            message.value = String(e);
          }
        }}
      >
        Read submitted manuscript
      </button>
      {revision.value === row.revision && (
        <>
          <p class="my-3 max-h-80 overflow-auto whitespace-pre-wrap">
            {text.value}
          </p>
          {role === "editor" && row.status === "submitted" && (
            <>
              <label>
                Editorial note
                <textarea bind:value={note} />
              </label>
              <button
                class="btn-paper"
                onClick$={() => decide("changes requested")}
              >
                Request changes
              </button>
              <button class="btn-paper" onClick$={() => decide("approved")}>
                Approve revision
              </button>
            </>
          )}
          {role === "publisher" && row.status === "approved" && (
            <button class="btn-paper" onClick$={() => decide("published")}>
              Publish this revision
            </button>
          )}
        </>
      )}
      {row.handle && row.slug && row.status === "published" && (
        <a class="underline" href={`/${row.handle}/${row.slug}/`}>
          Read published piece
        </a>
      )}
      <p role="status">{message.value}</p>
    </article>
  );
});

const ReviewQueue = component$<{ role: ReviewRole }>(({ role }) => {
  const client = useConvexClient();
  const cursors = useSignal<(string | null)[]>([null]);
  const page = useSignal<ReviewPage | null>(null),
    error = useSignal("");
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(
    ({ track, cleanup }) => {
      const cursor = track(() => cursors.value.at(-1) ?? null),
        c = track(() => client.value);
      if (!c) return;
      cleanup(
        c.onUpdate(
          api.published.reviewPage,
          { role, paginationOpts: { cursor, numItems: 25 } },
          (result) => {
            page.value = result;
            error.value = "";
          },
          (e) => (error.value = e.message),
        ),
      );
    },
    { strategy: "document-ready" },
  );
  return (
    <div>
      <div>
        {page.value?.page.map((row) => (
          <Review key={row._id + row.revision} row={row} role={role} />
        ))}
      </div>
      {cursors.value.length > 1 && (
        <button
          class="btn-paper"
          onClick$={() => (cursors.value = cursors.value.slice(0, -1))}
        >
          Previous {role} assignments
        </button>
      )}
      {page.value && !page.value.isDone && (
        <button
          class="btn-paper"
          onClick$={() =>
            (cursors.value = [...cursors.value, page.value!.continueCursor])
          }
        >
          More {role} assignments
        </button>
      )}
      {error.value && <p role="alert">{error.value}</p>}
    </div>
  );
});
export default component$(() => {
  const loc = useLocation();
  const layout = loc.url.searchParams.get("__variant");
  if (layout !== null)
    return (
      <LayoutGallery
        initial={layout}
        folio={loc.url.searchParams.get("folio") ?? ""}
      />
    );
  return <PublicationDesk />;
});

const PublicationDesk = component$(() => {
  const loc = useLocation(),
    auth = useAuth(),
    client = useConvexClient();
  const data = useSignal<FunctionReturnType<typeof api.published.desk> | null>(
    null,
  );
  const folios = useSignal<Folio[]>([]),
    folioId = useSignal(loc.url.searchParams.get("folio") ?? ""),
    required = useSignal(""),
    banned = useSignal(""),
    theme = useSignal<"paper" | "midnight" | "linen">("paper");
  const editor = useSignal(""),
    publisher = useSignal(""),
    message = useSignal("");
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(async () => {
    folios.value = await loadFoliosFromIdb();
    const requested = loc.url.searchParams.get("folio");
    folioId.value =
      folios.value.find((item) => item.id === requested)?.id ??
      folios.value[0]?.id ??
      "";
  });
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    const user = track(
        () => auth.value.convexAuthenticated && auth.value.user?.id,
      ),
      c = track(() => client.value);
    data.value = null;
    required.value = "";
    banned.value = "";
    theme.value = "paper";
    if (!user || !c) return;
    let first = true;
    cleanup(
      c.onUpdate(
        api.published.desk,
        {},
        (value) => {
          data.value = value;
          if (first) {
            required.value = value.style?.required.join("\n") ?? "";
            banned.value = value.style?.banned.join("\n") ?? "";
            theme.value = value.style?.theme ?? "paper";
            first = false;
          }
        },
        (e) => (message.value = e.message),
      ),
    );
  });
  const folio = folios.value.find((f) => f.id === folioId.value);
  return (
    <main class="publication-desk mx-auto max-w-3xl px-6 py-12">
      <header class="publication-bar">
        <PublicationTrail folio={folioId.value} />
        <a class="btn-paper" href={draftHref(folioId.value)}>
          Back to editor
        </a>
      </header>
      <h1>Publication desk</h1>
      <label>
        Manuscript
        <select
          value={folioId.value}
          onChange$={(_, el) => {
            folioId.value = el.value;
            const url = new URL(location.href);
            url.searchParams.set("folio", el.value);
            history.replaceState(history.state, "", url);
          }}
        >
          {folios.value.map((f) => (
            <option key={f.id} value={f.id} selected={f.id === folioId.value}>
              {f.name}
            </option>
          ))}
        </select>
      </label>
      {folio && (
        <StyleFeedback
          key={JSON.stringify([auth.value.user?.id, folio.id])}
          folioId={folio.id}
          manuscript={folio.name}
          required={required}
          banned={banned}
          canEdit={!!data.value}
        />
      )}
      <div class="publication-layout-link">
        <a
          id="layout-studies"
          href={`/house/publication/?${new URLSearchParams({ ...(folioId.value ? { folio: folioId.value } : {}), __variant: "annotated-galley" })}`}
        >
          Explore House style layouts <span aria-hidden="true">→</span>
        </a>
        <p>Try the annotated galley and compare layouts on a sample manuscript.</p>
      </div>
      {folio && <BookPackages key={folio.id} folio={folio} />}
      {!auth.value.user && (
        <p>
          <a href="/signin/" class="underline">
            Sign in
          </a>{" "}
          to manage house style, reviews and reader requests.
        </p>
      )}
      {data.value && (
        <section>
          <h2>House style</h2>
          <p>
            These rules apply to releases from your account. Enter one term per
            line.
          </p>
          <label>
            Required terms
            <textarea bind:value={required} />
          </label>
          <label>
            Banned phrases
            <textarea bind:value={banned} />
          </label>
          <label>
            Reading page theme
            <select bind:value={theme}>
              <option value="paper">Paper</option>
              <option value="linen">Linen</option>
              <option value="midnight">Midnight</option>
            </select>
          </label>
          <button
            class="btn-paper"
            onClick$={async () => {
              try {
                await client.value!.mutation(api.published.saveStyle, {
                  required: required.value.split("\n"),
                  banned: banned.value.split("\n"),
                  theme: theme.value,
                });
                message.value = "House style saved.";
              } catch (e) {
                message.value = String(e);
              }
            }}
          >
            Save house style
          </button>
          {folio && (
            <button
              class="btn-paper"
              onClick$={async () => {
                try {
                  const findings = await client.value!.query(
                    api.published.checkManuscript,
                    {
                      title: folio.name,
                      content: await loadFolioContentFromIdb(folio.id),
                    },
                  );
                  message.value =
                    findings.join("\n") ||
                    "Manuscript passes the saved House rules.";
                } catch (e) {
                  message.value = String(e);
                }
              }}
            >
              Check manuscript against saved rules
            </button>
          )}
        </section>
      )}
      {data.value && (
        <>
          {folio && (
            <section>
              <h2>Send for review</h2>
              <p>
                The editor and publisher read the version you submit. Sending a
                revision starts a fresh review.
              </p>
              <label>
                Editor handle
                <input bind:value={editor} />
              </label>
              <label>
                Publisher handle
                <input bind:value={publisher} />
              </label>
              <button
                class="btn-paper"
                onClick$={async () => {
                  try {
                    const [{ buildFolioExportPayload }, { publishedBody }] =
                      await Promise.all([
                        import("../../../utils/folio-export"),
                        import("../../../utils/design/publish"),
                      ]);
                    const payload = await buildFolioExportPayload({
                      folioId: folio.id,
                      folioName: folio.name,
                      layout: folio.layout,
                    });
                    await client.value!.mutation(api.published.submitReview, {
                      folioId: folio.id,
                      title: folio.name,
                      content: await publishedBody(payload),
                      editor: editor.value,
                      publisher: publisher.value,
                    });
                    message.value = "Revision submitted.";
                  } catch (e) {
                    message.value = String(e);
                  }
                }}
              >
                Submit revision
              </button>
            </section>
          )}
          <section>
            <h2>Review queue</h2>
            {(["author", "editor", "publisher"] as const).map((role) => (
              <ReviewQueue key={auth.value.user!.id + role} role={role} />
            ))}
          </section>
          <section>
            <h2>Reader testing</h2>
            <button
              class="btn-paper"
              disabled={data.value.readerRequested}
              onClick$={async () => {
                try {
                  await client.value!.mutation(
                    api.published.requestReaders,
                    {},
                  );
                  message.value = "VoxQ reader testing requested.";
                } catch (e) {
                  message.value = String(e);
                }
              }}
            >
              {data.value.readerRequested
                ? "Reader testing requested"
                : "Request VoxQ reader testing"}
            </button>
          </section>
        </>
      )}
      <p
        class="sticky bottom-2 bg-[var(--color-paper)] whitespace-pre-line"
        role="status"
      >
        {message.value}
      </p>
    </main>
  );
});

export const head: DocumentHead = ({ url }) => ({
  title: url.searchParams.has("__variant")
    ? "House style layouts · Publication desk · Twyne"
    : "Publication desk · Twyne",
});
