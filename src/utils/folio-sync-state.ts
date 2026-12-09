/**
 * Pure helpers for deciding whether a folio's local text is safe to replace.
 *
 * Kept free of IndexedDB so sync logic and its tests share one definition.
 */
import { manuscriptHash } from "../../convex/lib/contentHash";

export interface FolioTextState {
  html: string;
  typstSource?: string;
  kit?: string;
  baseRevision?: number | null;
  baseHash?: string;
}

/** Hash of the parts of a manuscript that sync compares. */
export function folioContentHash(
  content: Pick<FolioTextState, "html" | "typstSource" | "kit">,
): string {
  return manuscriptHash({
    html: content.html,
    typstSource: content.typstSource,
    kit: content.kit,
  });
}

/** A manuscript with no words in it: a fresh device's empty draft. */
export function isBlankManuscript(
  content: Pick<FolioTextState, "html"> | null | undefined,
): boolean {
  if (!content) return true;
  return (
    content.html
      .replace(/<[^>]*>/g, " ")
      .replace(/&nbsp;/g, " ")
      .trim() === ""
  );
}

/**
 * True when local text has edits the server has not acknowledged. A record
 * with no base (written before revisions, or never synced) counts as edited:
 * nothing proves the server has it.
 */
export function hasUnacknowledgedEdits(
  content: FolioTextState | null | undefined,
): boolean {
  if (!content) return false;
  if (content.baseHash === undefined) return true;
  return folioContentHash(content) !== content.baseHash;
}
