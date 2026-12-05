import { $, component$, useSignal, useStore } from "@qwik.dev/core";
import type { Folio } from "../../../types";
import { buildFolioExportPayload } from "../../../utils/folio-export";
import { downloadBlob, safeFilename } from "../../../utils/exchange";

export const BookPackages = component$<{ folio: Folio }>(({ folio }) => {
  const details = useStore({
    author: "",
    language: "en",
    synopsis: "",
    keywords: "",
    queryLetter: "",
    isbn: "",
    prices: "",
  });
  const message = useSignal(""),
    busy = useSignal(false);
  const build = $(async (kind: "kdp" | "agent") => {
    if (busy.value) return;
    busy.value = true;
    message.value = "Preparing manuscript…";
    try {
      const snapshot = { ...details };
      const payload = await buildFolioExportPayload({
        folioId: folio.id,
        folioName: folio.name,
        layout: folio.layout,
      });
      const { buildBookPackage } = await import("../../../utils/book-packages");
      const blob = await buildBookPackage(kind, payload, snapshot);
      downloadBlob(blob, safeFilename(payload.title + "-" + kind, "zip"));
      message.value = "Package downloaded.";
    } catch (e) {
      message.value = e instanceof Error ? e.message : String(e);
    } finally {
      busy.value = false;
    }
  });
  return (
    <section>
      <h2>Book packages</h2>
      <p>
        Prepare a 5.5 × 8.5 inch paperback and EPUB for KDP, or a Word
        manuscript, synopsis and query letter for an agent.
      </p>
      <label>
        Author
        <input
          value={details.author}
          onInput$={(_, el) => (details.author = el.value)}
        />
      </label>
      <label>
        Synopsis
        <textarea
          value={details.synopsis}
          onInput$={(_, el) => (details.synopsis = el.value)}
        />
      </label>
      <label>
        Book language
        <input
          value={details.language}
          onInput$={(_, el) => (details.language = el.value)}
        />
      </label>
      <label>
        KDP keywords
        <input
          value={details.keywords}
          onInput$={(_, el) => (details.keywords = el.value)}
        />
      </label>
      <label>
        ISBN (optional)
        <input
          value={details.isbn}
          onInput$={(_, el) => (details.isbn = el.value)}
        />
      </label>
      <label>
        List prices and currency (optional)
        <input
          value={details.prices}
          onInput$={(_, el) => (details.prices = el.value)}
        />
      </label>
      <label>
        Agent query letter
        <textarea
          value={details.queryLetter}
          onInput$={(_, el) => (details.queryLetter = el.value)}
        />
      </label>
      <button
        class="btn-paper"
        disabled={busy.value}
        onClick$={() => build("kdp")}
      >
        Download KDP package
      </button>
      <button
        class="btn-paper"
        disabled={busy.value}
        onClick$={() => build("agent")}
      >
        Download agent kit
      </button>
      <p role="status">{message.value}</p>
    </section>
  );
});
