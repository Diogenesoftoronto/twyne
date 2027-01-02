import {
  $,
  component$,
  useSignal,
  useStore,
  useVisibleTask$,
  type PropFunction,
} from "@qwik.dev/core";
import { api } from "../../../convex/_generated/api";
import type { DossierAttachment } from "../../types";
import type { BibEntry } from "../../utils/bibliography";
import { useAuth } from "../../utils/auth-context";
import { useConvexClient } from "../../utils/convex-context";
import { Icon } from "./icon";
import {
  alreadyFiled,
  attachmentFromBibEntry,
  attachmentFromReading,
  readingFromFetchedPage,
  readReferenceFile,
  REFERENCE_ACCEPT,
  referenceFormat,
  ReferenceIntakeError,
  SCAN_MAX_PAGES,
  soleUrl,
  type FetchedPage,
} from "../../utils/reference-intake";
import type {
  PictureDestination,
  PictureReading,
} from "../../utils/reference-vision";

interface InsertMaterialProps {
  /** What is already on file, so the same reference is not filed twice. */
  attachments: DossierAttachment[];
  onInsert$: PropFunction<(attachment: DossierAttachment) => void>;
  /** Offers this folio's Apparatus sources when it has any. */
  folioId?: string | null;
  disabled?: boolean;
  /** Also take files dropped anywhere on the page. */
  acceptDrops?: boolean;
  /** Where the sheet opens from the key. A composer sits low, so `above`. */
  placement?: "above" | "below";
}

interface InsertStore {
  open: boolean;
  view: "menu" | "link" | "sources";
  busy: string | null;
  notice: string | null;
  error: string | null;
  url: string;
  sources: BibEntry[];
  dragging: boolean;
  /** Where a picture would go to be read; null until the sheet has looked. */
  pictures: PictureDestination | "none" | null;
}

/** Said on hover, before anything is picked: what is read where. */
const PICTURES_GO: Record<PictureDestination | "none", string> = {
  provider: "Pictures and scans are read by your model provider.",
  credit: "Pictures and scans are read by Twyne's model, on your credit.",
  none: "Pictures and scans need a model that can see; add one in AI settings.",
};

/**
 * The Insert key — one place to hand the room a PDF, a document, a web page,
 * or a source already in the Apparatus.
 *
 * It lives on the composer because that is where a writer is when they think
 * "the call for proposals says this better than I can". Each kind names where
 * it is read: files on this device, pages by Twyne's server, and pictures and
 * scans by a model that can see, named before anything is picked.
 */
export const InsertMaterial = component$<InsertMaterialProps>((props) => {
  const clientSig = useConvexClient();
  const auth = useAuth();
  const root = useSignal<HTMLDivElement>();
  const fileInput = useSignal<HTMLInputElement>();
  const store = useStore<InsertStore>({
    open: false,
    view: "menu",
    busy: null,
    notice: null,
    error: null,
    url: "",
    sources: [],
    dragging: false,
    pictures: null,
  });

  /** Who would read a picture for this writer, looked up when it matters. */
  const pictureReader = $(async (): Promise<PictureReading | null> => {
    const { pictureReaderFor } = await import("../../utils/reference-vision");
    const reading = await pictureReaderFor(clientSig.value, !!auth.value.user);
    store.pictures = reading?.destination ?? "none";
    return reading;
  });

  const file = $(async (attachment: DossierAttachment, label: string) => {
    if (alreadyFiled(props.attachments, attachment)) {
      store.notice = `${label} is already on file.`;
      return;
    }
    await props.onInsert$(attachment);
    store.notice = `Filed ${label}.`;
  });

  const takeFiles = $(async (files: File[]) => {
    if (files.length === 0 || props.disabled) return;
    store.error = null;
    store.notice = null;
    let pictures: PictureReading | null | undefined;
    for (const picked of files) {
      store.busy = `Reading ${picked.name}…`;
      try {
        // Only a picture or a PDF can need a model; text never asks for one.
        const format = referenceFormat(picked.name, picked.type);
        if ((format === "image" || format === "pdf") && pictures === undefined)
          pictures = await pictureReader();
        const reading = await readReferenceFile(picked, {
          readPicture: pictures?.read,
          onProgress: (note) => {
            store.busy = note;
          },
        });
        const detail = [
          reading.pages
            ? `${reading.pages} ${reading.pages === 1 ? "page" : "pages"}`
            : null,
          reading.truncated
            ? reading.scanned && reading.pages
              ? `first ${Math.min(reading.pages, SCAN_MAX_PAGES)} read`
              : "opening section kept"
            : null,
          reading.scanned ? "read by a model" : null,
        ]
          .filter(Boolean)
          .join(", ");
        await file(
          attachmentFromReading(reading),
          detail ? `${picked.name} (${detail})` : picked.name,
        );
      } catch (error) {
        store.error =
          error instanceof ReferenceIntakeError
            ? error.message
            : `${picked.name} could not be read.`;
      }
    }
    store.busy = null;
  });

  const fetchLink = $(async () => {
    const url = soleUrl(store.url);
    if (!url) {
      store.error = "Enter one web address, such as example.org/guidelines.";
      return;
    }
    store.error = null;
    store.notice = null;
    store.busy = "Fetching the page…";
    let page: FetchedPage | null = null;
    try {
      page = clientSig.value
        ? ((await clientSig.value.action(api.research.fetchSource, {
            url,
          })) as FetchedPage)
        : null;
    } catch {
      page = null;
    }
    const reading = readingFromFetchedPage(url, page);
    await file(attachmentFromReading(reading), reading.title);
    if (!reading.text) {
      store.notice = `Filed the address for ${reading.title}; the page itself could not be fetched.`;
    }
    store.busy = null;
    store.url = "";
    store.view = "menu";
  });

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(async ({ track }) => {
    const folioId = track(() => props.folioId);
    // The Apparatus lives in the document-history engine, which is large. Only
    // an opened sheet lists its sources, so a page that merely shows the key
    // never pays for it.
    if (!track(() => store.open)) return;
    if (!folioId) {
      store.sources = [];
      return;
    }
    const { loadBibliographyForFolio } = await import(
      "../../utils/bibliography"
    );
    const sources = await loadBibliographyForFolio(folioId);
    if (props.folioId === folioId) store.sources = sources;
  });

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    if (!track(() => props.acceptDrops)) return;
    const carriesFiles = (event: DragEvent) =>
      Array.from(event.dataTransfer?.types ?? []).includes("Files");
    const over = (event: DragEvent) => {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      store.dragging = true;
    };
    const leave = (event: DragEvent) => {
      if (event.relatedTarget === null) store.dragging = false;
    };
    const drop = (event: DragEvent) => {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      store.dragging = false;
      store.open = true;
      store.view = "menu";
      void takeFiles(Array.from(event.dataTransfer?.files ?? []));
    };
    document.addEventListener("dragover", over);
    document.addEventListener("dragleave", leave);
    document.addEventListener("drop", drop);
    cleanup(() => {
      document.removeEventListener("dragover", over);
      document.removeEventListener("dragleave", leave);
      document.removeEventListener("drop", drop);
    });
  });

  return (
    <div
      class="insert-material"
      data-placement={props.placement ?? "above"}
      ref={root}
      onFocusout$={(event, el) => {
        const next = (event as FocusEvent).relatedTarget as Node | null;
        // A busy read keeps the sheet up so its result is not lost.
        if (next && !el.contains(next) && !store.busy) store.open = false;
      }}
      onKeyDown$={(event, el) => {
        if (event.key !== "Escape" || !store.open) return;
        store.open = false;
        el.querySelector<HTMLElement>(".insert-material__key")?.focus();
      }}
    >
      <button
        type="button"
        class="insert-material__key icon-btn p-1 text-[var(--color-ink-muted)] hover:text-[var(--color-vermilion)] disabled:opacity-30"
        disabled={props.disabled}
        aria-haspopup="true"
        aria-expanded={store.open}
        aria-label="Insert reference material"
        title="Insert a PDF, document, picture or web page"
        onClick$={() => {
          store.open = !store.open;
          store.view = "menu";
          store.error = null;
          if (store.open) void pictureReader();
        }}
      >
        <Icon name="paperclip" size={16} />
      </button>

      <input
        ref={fileInput}
        type="file"
        multiple
        accept={REFERENCE_ACCEPT}
        class="hidden"
        tabIndex={-1}
        aria-hidden="true"
        onChange$={async (_, el) => {
          const files = Array.from(el.files ?? []);
          el.value = "";
          await takeFiles(files);
        }}
      />

      {store.dragging && (
        <div class="insert-material__drop" aria-hidden="true">
          <p>Drop to file as reference material</p>
        </div>
      )}

      {store.open && (
        <div
          class="insert-material__sheet"
          role="group"
          aria-label="Insert reference material"
        >
          {store.view === "menu" && (
            <div class="insert-material__menu">
              <button
                type="button"
                class="insert-material__item"
                disabled={!!store.busy}
                title={`PDF, Word, text, Markdown or HTML. Read on this device.${store.pictures ? ` ${PICTURES_GO[store.pictures]}` : ""}`}
                onClick$={() => fileInput.value?.click()}
              >
                <Icon name="file-up" size={16} />
                <span>File</span>
              </button>
              <button
                type="button"
                class="insert-material__item"
                disabled={!!store.busy}
                title="Fetched by Twyne's server and filed as text."
                onClick$={() => {
                  store.view = "link";
                  store.error = null;
                }}
              >
                <Icon name="globe" size={16} />
                <span>Web page</span>
              </button>
              {store.sources.length > 0 && (
                <button
                  type="button"
                  class="insert-material__item"
                  disabled={!!store.busy}
                  title={`${store.sources.length} ${store.sources.length === 1 ? "source" : "sources"} already in this folio's Apparatus.`}
                  onClick$={() => {
                    store.view = "sources";
                    store.error = null;
                  }}
                >
                  <Icon name="book-open" size={16} />
                  <span>Apparatus</span>
                </button>
              )}
              <span
                class="insert-material__info"
                tabIndex={0}
                role="img"
                aria-label="Filed material is sent to your model provider with your messages. You can also drop a file anywhere on this page."
                title="Filed material is sent to your model provider with your messages. You can also drop a file anywhere on this page."
              >
                <Icon name="info-circle" size={14} />
              </span>
            </div>
          )}

          {store.view === "link" && (
            <form
              class="insert-material__link"
              preventdefault:submit
              onSubmit$={fetchLink}
            >
              <input
                id="insert-material-url"
                aria-label="Web address"
                type="url"
                inputMode="url"
                autoFocus
                placeholder="https://…"
                value={store.url}
                onInput$={(_, el) => {
                  store.url = el.value;
                }}
              />
              <div class="insert-material__row">
                <button
                  type="button"
                  class="icon-btn"
                  aria-label="Back"
                  title="Back"
                  onClick$={() => {
                    store.view = "menu";
                  }}
                >
                  <Icon name="arrow-left" size={15} />
                </button>
                <button
                  type="submit"
                  class="icon-btn"
                  disabled={!!store.busy}
                  aria-label="Fetch and file"
                  title="Fetch this page and file its text"
                >
                  <Icon name="check" size={16} />
                </button>
              </div>
            </form>
          )}

          {store.view === "sources" && (
            <div class="insert-material__sources">
              <ul>
                {store.sources.map((entry) => (
                  <li key={entry.id}>
                    <button
                      type="button"
                      class="insert-material__item"
                      title={
                        [entry.author, entry.year ?? entry.date]
                          .filter(Boolean)
                          .join(", ") || entry.url
                      }
                      onClick$={() =>
                        file(attachmentFromBibEntry(entry), entry.title)
                      }
                    >
                      <span>{entry.title}</span>
                    </button>
                  </li>
                ))}
              </ul>
              <button
                type="button"
                class="icon-btn"
                aria-label="Back"
                title="Back"
                onClick$={() => {
                  store.view = "menu";
                }}
              >
                <Icon name="arrow-left" size={15} />
              </button>
            </div>
          )}

          <p class="insert-material__status" role="status">
            {store.busy ?? store.notice ?? ""}
          </p>
          {store.error && (
            <p class="insert-material__error" role="alert">
              {store.error}
            </p>
          )}
        </div>
      )}
    </div>
  );
});

interface FiledMaterialProps {
  attachments: DossierAttachment[];
  onRemove$: PropFunction<(id: string) => void>;
}

/** What is on file, as removable slips above the composer. */
export const FiledMaterial = component$<FiledMaterialProps>((props) =>
  props.attachments.length === 0 ? null : (
    <ul class="filed-material" aria-label="Reference material on file">
      {props.attachments.map((item) => (
        <li key={item.id} title={item.why}>
          <Icon
            name={item.kind === "link" ? "link" : item.url ? "globe" : "file"}
            size={13}
          />
          <span class="filed-material__title">{item.title}</span>
          <button
            type="button"
            aria-label={`Remove ${item.title}`}
            title="Remove"
            onClick$={() => props.onRemove$(item.id)}
          >
            ×
          </button>
        </li>
      ))}
    </ul>
  ),
);
