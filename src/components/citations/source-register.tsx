import { component$, Slot, type PropFunction } from "@qwik.dev/core";
import { Link } from "@qwik.dev/router";
import type { DetectedCitation } from "../../types";
import type { BibEntry } from "../../utils/bibliography";
import { targetKindLabel } from "../../utils/research-targets";
import { noteKey, type ManuscriptNote } from "../editor/note-editing";
import { Icon } from "../ui/icon";
import { HoldToConfirm } from "../ui/hold-to-confirm";

type OpenNote = PropFunction<(note: ManuscriptNote) => void>;

const labels = {
  url: "Web",
  doi: "DOI",
  isbn: "ISBN",
  "author-year": "Author",
  footnote: "Ref.",
};

function sourceKind(entry: BibEntry) {
  if (entry.doi || /^(https?:\/\/)?(dx\.)?doi\.org\//i.test(entry.url))
    return "DOI";
  if (/worldcat\.org\/search\?q=isbn:/.test(entry.url)) return "ISBN";
  if (/\.pdf(?:$|[?#])/i.test(entry.url)) return "PDF";
  if (/^https?:\/\//i.test(entry.url)) return "Web";
  return "Text";
}

function byline(entry: BibEntry) {
  let host = "";
  try {
    host = new URL(entry.url).hostname.replace(/^www\./, "");
  } catch {
    // Print sources need no URL.
  }
  return (
    [entry.author, entry.publisher || host, entry.year || entry.date]
      .filter(Boolean)
      .join(" · ") ||
    (entry.provenance === "background" ? "Found by the Room" : "Bibliography")
  );
}

function marker(note: ManuscriptNote) {
  return note.kind === "footnote" ? `†${note.number}` : `№${note.number}`;
}

function noteUrl(folioId: string, note: ManuscriptNote) {
  return `/editor/?folio=${encodeURIComponent(folioId)}&note=${noteKey(note)}`;
}

/** The board folds the citation away. The full page sets it out for proofreading. */
export const SourceRecord = component$<{
  entry: BibEntry;
  citation: string;
  cited: boolean;
  note?: ManuscriptNote;
  full?: boolean;
  placing?: boolean;
  onOpen$: PropFunction<(entry: BibEntry) => void>;
  onDrop$: PropFunction<(id: string) => void>;
  onNote$?: OpenNote;
  onCite$?: PropFunction<(entry: BibEntry) => void>;
}>((props) => {
  const { entry, note } = props;
  const kind = sourceKind(entry);
  const review = entry.support === "contradicts";
  const supported = entry.support === "supports";
  const verdict = review
    ? "Review"
    : supported
      ? "Supports"
      : props.cited
        ? "Cited"
        : entry.provenance === "background"
          ? "Found"
          : "Saved";
  const noteLabel = note
    ? `Open ${note.kind} ${note.number}`
    : `Cite in draft as a footnote · ${entry.title}`;
  return (
    <article class="source-record" data-source-record={entry.id}>
      <details open={props.full}>
        <summary class="source-line">
          <span class="source-kind" data-kind={kind}>
            {kind}
          </span>
          <span class="source-copy">
            <strong title={entry.title}>{entry.title}</strong>
            <span title={entry.url}>{byline(entry)}</span>
          </span>
          <span
            class="source-verdict"
            data-verdict={verdict}
            title={
              review
                ? "The source contradicts the claim. Check its wording before citing."
                : supported
                  ? "The source supports this claim."
                  : props.cited
                    ? "Referenced in the manuscript"
                    : undefined
            }
          >
            {review ? "✕ " : supported || props.cited ? "✓ " : ""}
            {verdict}
          </span>
          <Icon name="chevron-down" size={13} />
        </summary>
        <div class="source-detail">
          <p class="source-citation">{props.citation}</p>
          {entry.target && (
            <p>
              <b>{targetKindLabel(entry.target.kind)}</b> “{entry.target.anchor}
              ”
            </p>
          )}
          {entry.evidence ? (
            <p>
              <b>{review ? "Contradicts" : "Evidence"}</b> “{entry.evidence}”
            </p>
          ) : (
            entry.backgroundQuery && (
              <p>
                <b>Search</b> {entry.backgroundQuery}
              </p>
            )
          )}
          <Slot />
          <div class="source-actions">
            {/^https?:\/\//i.test(entry.url) && (
              <button
                type="button"
                onClick$={() => props.onOpen$(entry)}
                title={entry.url}
              >
                <Icon name="eye" size={15} /> Preview
              </button>
            )}
            <Slot name="actions" />
            <HoldToConfirm
              onConfirm$={() => props.onDrop$(entry.id)}
              label="Remove from the bibliography"
              hint="hold to erase"
              class="source-remove"
            >
              <Icon name="trash" size={15} />
            </HoldToConfirm>
          </div>
        </div>
      </details>
      {(note || props.onCite$) &&
        (note && !props.onNote$ ? (
          <Link
            class="source-mark"
            href={noteUrl(entry.folioId, note)}
            aria-label={noteLabel}
            title={noteLabel}
          >
            {marker(note)}
          </Link>
        ) : (
          <button
            class="source-mark"
            type="button"
            title={noteLabel}
            aria-label={noteLabel}
            disabled={props.placing}
            onClick$={() =>
              note ? props.onNote$?.(note) : props.onCite$?.(entry)
            }
          >
            {props.placing ? "…" : note ? marker(note) : "†+"}
          </button>
        ))}
    </article>
  );
});

export const NoteRegister = component$<{
  notes: ManuscriptNote[];
  bibliography: BibEntry[];
  folioId: string;
  onNote$?: OpenNote;
}>((props) => {
  const sources = new Map(
    props.bibliography.map((entry) => [entry.id, entry.title]),
  );
  return (
    <section class="source-group" aria-label="Manuscript notes">
      <h2 class="source-heading">
        {props.notes.every((note) => note.kind === "footnote")
          ? "Footnotes"
          : props.notes.every((note) => note.kind === "endnote")
            ? "Endnotes"
            : "Footnotes & endnotes"}
        <span>{props.notes.length}</span>
      </h2>
      {props.notes.map((note) => {
        const title = note.sourceId && sources.get(note.sourceId);
        const label = `Open ${note.kind} ${note.number} in the manuscript`;
        const body = (
          <>
            <span class="source-kind" data-kind={note.kind}>
              {marker(note)}
            </span>
            <span class="source-copy">
              <strong>{note.text || "Empty note"}</strong>
              {note.sourceId && (
                <span>{title || "Source no longer in bibliography"}</span>
              )}
            </span>
            {note.sourceId && !title && (
              <span class="source-verdict" data-verdict="Review">
                ✕ Review
              </span>
            )}
            <Icon name={props.onNote$ ? "edit" : "arrow-right"} size={15} />
          </>
        );
        return props.onNote$ ? (
          <button
            type="button"
            key={noteKey(note)}
            class="source-line source-note"
            title={label}
            aria-label={label}
            data-note-key={noteKey(note)}
            onClick$={() => props.onNote$?.(note)}
          >
            {body}
          </button>
        ) : (
          <Link
            key={noteKey(note)}
            class="source-line source-note"
            title={label}
            aria-label={label}
            href={noteUrl(props.folioId, note)}
          >
            {body}
          </Link>
        );
      })}
    </section>
  );
});

export const DetectedRecord = component$<{
  citation: DetectedCitation;
  isAdded: boolean;
  isFormatting: boolean;
  hasAi: boolean;
  onAdd$: PropFunction<(citation: DetectedCitation) => void>;
  onDismiss$?: PropFunction<(id: string) => void>;
}>((props) => {
  const c = props.citation;
  const kind = labels[c.type];
  const detail = Object.values(c.metadata ?? {}).join(" · ");
  return (
    <div class="source-line source-detected">
      <span class="source-kind" data-kind={kind}>
        {kind}
      </span>
      <span class="source-copy">
        <strong title={c.text}>{c.text}</strong>
        {detail && <span>{detail}</span>}
      </span>
      {c.lookupUrl && (
        <a
          href={c.lookupUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Look up ${c.text}`}
          title="Look up the citation"
        >
          <Icon name="link" size={16} />
        </a>
      )}
      <button
        type="button"
        class="source-save"
        disabled={props.isAdded || props.isFormatting}
        aria-label={
          props.isAdded ? "In bibliography" : `Add to bibliography · ${c.text}`
        }
        title={
          props.isAdded
            ? "In bibliography"
            : props.hasAi
              ? "Format with AI and add to bibliography"
              : "Add to bibliography"
        }
        onClick$={() => props.onAdd$(c)}
      >
        {props.isFormatting ? (
          "…"
        ) : props.isAdded ? (
          <Icon name="check" size={16} />
        ) : (
          <Icon name="add" size={16} />
        )}
      </button>
      {props.onDismiss$ && (
        <button
          type="button"
          aria-label={`Dismiss ${c.text}`}
          title="Dismiss until the next scan"
          onClick$={() => props.onDismiss$?.(c.id)}
        >
          <Icon name="close-circle" size={15} />
        </button>
      )}
    </div>
  );
});
