/**
 * What the writer let stand. *Stet* on a proof means: let it stand.
 *
 *  - a word or a name, kept for every piece on this device;
 *  - one place in one piece, or everything like it there;
 *  - a whole kind of note, which is a rule about the piece and so belongs in
 *    its Charter, where the room's editors read it too.
 */
import type { CharterItem, HouseState } from "../house-model";
import { loadMetaFromIdb, updateMetaInIdb } from "../idb";

/* ── Words ─────────────────────────────────────────────────────────────── */

const WORDS_KEY = "copy-desk-words:v1";
/** What the grammar tab before this one had been told to leave alone. */
const OLD_KEY = "twyne:grammar-dictionary:v1";

export interface KeptWords {
  version: 1;
  words: string[];
  /** Whole phrases carried over from the old dictionary. */
  phrases: string[];
}

const strings = (value: unknown): string[] =>
  Array.isArray(value)
    ? [
        ...new Set(
          value
            .filter((s): s is string => typeof s === "string")
            .map((s) => s.trim())
            .filter(Boolean),
        ),
      ]
    : [];

/** The old tab kept a problem, its kind and its message for every choice. */
export function fromOldDictionary(raw: string | null): KeptWords {
  let entries: unknown = [];
  try {
    entries = JSON.parse(raw ?? "[]");
  } catch {
    /* It was already unreadable. */
  }
  const known = (Array.isArray(entries) ? entries : []).filter(
    (e): e is { problem: string; kind: string } =>
      typeof e?.problem === "string" && typeof e?.kind === "string",
  );
  const of = (spelling: boolean) =>
    strings(
      known
        .filter((e) => (e.kind === "Spelling") === spelling)
        .map((e) => e.problem),
    );
  return { version: 1, words: of(true), phrases: of(false) };
}

export function readKeptWords(value: unknown): KeptWords | null {
  const kept = value as Partial<KeptWords> | null;
  if (kept?.version !== 1) return null;
  return {
    version: 1,
    words: strings(kept.words),
    phrases: strings(kept.phrases),
  };
}

function oldWords(): KeptWords {
  try {
    return fromOldDictionary(localStorage.getItem(OLD_KEY));
  } catch {
    return fromOldDictionary(null);
  }
}

export async function loadKeptWords(): Promise<KeptWords> {
  return readKeptWords(await loadMetaFromIdb(WORDS_KEY)) ?? oldWords();
}

export async function changeKeptWords(
  change: (words: string[]) => string[],
): Promise<KeptWords> {
  let saved = oldWords();
  await updateMetaInIdb<KeptWords>(WORDS_KEY, (before) => {
    const kept = readKeptWords(before) ?? oldWords();
    saved = { ...kept, words: strings(change(kept.words)) };
    return saved;
  });
  return saved;
}

/* ── Places ────────────────────────────────────────────────────────────── */

export interface Standing {
  version: 1;
  /** Single places, as `placeKey` names them. */
  places: string[];
  /** Everything about the same thing: one word, one phrase. */
  groups: string[];
}

export const NOTHING_STANDS: Standing = { version: 1, places: [], groups: [] };
export const standingKey = (folioId: string) =>
  `copy-desk-standing:v1:folio:${folioId}`;

export function readStanding(value: unknown): Standing {
  const standing = value as Partial<Standing> | null;
  if (standing?.version !== 1) return NOTHING_STANDS;
  return {
    version: 1,
    places: strings(standing.places),
    groups: strings(standing.groups),
  };
}

export const loadStanding = async (folioId: string): Promise<Standing> =>
  readStanding(await loadMetaFromIdb(standingKey(folioId)));

/** Older places are let go first; nobody comes back to thousands of them. */
const MOST = 2000;

export async function changeStanding(
  folioId: string,
  change: (standing: Standing) => Standing,
): Promise<Standing> {
  let saved = NOTHING_STANDS;
  await updateMetaInIdb<Standing>(standingKey(folioId), (before) => {
    const next = change(readStanding(before));
    saved = {
      version: 1,
      places: strings(next.places).slice(-MOST),
      groups: strings(next.groups).slice(-MOST),
    };
    return saved.places.length || saved.groups.length ? saved : null;
  });
  return saved;
}

const words = (text: string) => text.match(/[\p{L}\p{N}'’]+/gu) ?? [];

/**
 * A place is known by its words and by two on either side, so it still stands
 * when the rest of the sentence is rewritten, and when paragraphs move.
 */
export function placeKey(
  code: string,
  text: string,
  from: number,
  to: number,
): string {
  const before = words(text.slice(Math.max(0, from - 60), from)).slice(-2);
  const after = words(text.slice(to, to + 60)).slice(0, 2);
  // The words of a whole sentence are enough by themselves.
  const long = to - from > 80;
  return [
    code,
    text.slice(from, to).replace(/\s+/g, " "),
    ...(long ? [] : [before.join(" "), after.join(" ")]),
  ]
    .join("|")
    .toLowerCase()
    .slice(0, 400);
}

/* ── Kinds of note ─────────────────────────────────────────────────────── */

const CHARTER_PREFIX = "copy-desk:";
export const charterId = (folioId: string, code: string) =>
  `${CHARTER_PREFIX}${folioId}:${code}`;

/** What a kind of note left standing says to anybody who edits the piece. */
const RULES: Record<string, string> = {
  passive: "The passive voice is deliberate in this piece.",
  long: "Long sentences are deliberate in this piece.",
  echo: "Repeated words are deliberate in this piece.",
  overused: "Words this piece leans on are deliberate.",
  "same-start": "Sentences that start alike are deliberate in this piece.",
  "same-meaning": "This piece says things twice on purpose.",
  filler: "Small words that could go are part of this piece’s voice.",
  wordy: "The longer way of saying it is part of this piece’s voice.",
  hedges: "Hedging is part of this piece’s voice.",
  filter: "“She saw”, “he felt” and their kind are deliberate in this piece.",
  cliche: "Worn phrases are used on purpose in this piece.",
  jargon: "This piece keeps the words of its trade.",
  negative: "Double negatives are part of how people speak in this piece.",
  splice: "Sentences joined by a comma are deliberate in this piece.",
  rhythm: "Sentences of even length are deliberate in this piece.",
  register: "Changes of tone are deliberate in this piece.",
  tense: "Changes of tense are deliberate in this piece.",
  digits: "Small numbers are set in figures in this piece.",
};

export function charterRule(
  folioId: string,
  code: string,
  title: string,
): Omit<CharterItem, "order" | "updatedAt"> {
  return {
    id: charterId(folioId, code),
    scope: "folio",
    ownerRef: folioId,
    text:
      RULES[code] ??
      `“${title}”: let it stand in this piece. It is deliberate.`,
    severity: "prefer",
    kind: "style",
  };
}

/** The kinds of note the Charter keeps the copy desk from making. */
export function silencedBy(
  state: Pick<HouseState, "charter">,
  folioId: string,
): Set<string> {
  const prefix = charterId(folioId, "");
  return new Set(
    state.charter
      .filter((item) => item.id.startsWith(prefix))
      .map((item) => item.id.slice(prefix.length)),
  );
}
