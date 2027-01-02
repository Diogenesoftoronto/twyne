import type { DetectedCitation } from "../../types";
import { normalizeUrl, type BibEntry } from "../../utils/bibliography";
import { detectCitations } from "../../utils/citations";
import { noteKey, type ManuscriptNote } from "../editor/note-editing";

/** The standalone Apparatus has saved HTML instead of a ProseMirror document. */
export function readManuscript(html: string) {
  const template = document.createElement("template");
  template.innerHTML = html;
  const root = template.content;
  const numbers = { endnote: 0, footnote: 0 };
  const notes: ManuscriptNote[] = [];
  for (const marker of root.querySelectorAll<HTMLElement>(
    'sup[data-type="footnote"], sup[data-type="endnote"]',
  )) {
    const kind = marker.dataset.type === "footnote" ? "footnote" : "endnote";
    notes.push({
      kind,
      number: ++numbers[kind],
      text: marker.dataset.endnoteText ?? "",
      sourceId: marker.dataset.sourceId,
    });
  }
  for (const block of root.querySelectorAll(
    "p, h1, h2, h3, h4, h5, h6, li, br, td, th",
  ))
    block.after("\n\n");
  return { notes, citations: detectCitations(root.textContent ?? "") };
}

/** Notes are atoms. Keep their prose out of automatic AI formatting. Offer
 * explicit identifiers in a manual note for the writer to file locally. */
export function indexReferences(
  citations: DetectedCitation[],
  notes: ManuscriptNote[],
  bibliography: BibEntry[],
) {
  const key = (url?: string) => (url ? normalizeUrl(url) : "");
  const detected = [...citations];
  const manualLinks = new Map<string, ManuscriptNote>();
  const links = new Map<string, ManuscriptNote>();
  for (const note of notes) {
    if (note.sourceId) {
      if (!links.has(note.sourceId)) links.set(note.sourceId, note);
      continue;
    }
    for (const hit of detectCitations(note.text)) {
      if (!["url", "doi", "isbn"].includes(hit.type)) continue;
      if (hit.lookupUrl && !manualLinks.has(key(hit.lookupUrl)))
        manualLinks.set(key(hit.lookupUrl), note);
      detected.push({
        ...hit,
        id: `${noteKey(note)}-${hit.id}`,
        metadata: {
          note: `${note.kind === "footnote" ? "Footnote" : "Endnote"} ${note.number}`,
        },
      });
    }
  }
  const saved = new Set<string>();
  const plain = new Set<string>();
  const cited = new Set(
    detected.map((citation) => key(citation.lookupUrl)).filter(Boolean),
  );
  const citedIds = new Set<string>();
  for (const entry of bibliography) {
    if (!entry.url) plain.add(entry.title);
    const doiUrl = entry.doi && `https://doi.org/${entry.doi}`;
    for (const url of [entry.url, entry.lookupUrl, doiUrl]) {
      if (!url) continue;
      const id = key(url);
      saved.add(id);
      if (cited.has(id)) citedIds.add(entry.id);
      const note = manualLinks.get(id);
      if (note && !links.has(entry.id)) links.set(entry.id, note);
    }
  }
  return {
    detected,
    links,
    isSaved: (citation: DetectedCitation) =>
      citation.lookupUrl
        ? saved.has(key(citation.lookupUrl))
        : plain.has(citation.text),
    isCited: (entry: BibEntry) => links.has(entry.id) || citedIds.has(entry.id),
  };
}
