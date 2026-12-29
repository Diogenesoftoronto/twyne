/**
 * The names a piece is about: its people, places and things.
 *
 * One small list, shared by everything that needs to recognise a name in the
 * manuscript: the story wall files what happens to them, the set gives places
 * a floor plan, and the copy desk never calls them misspelt. Anything richer
 * about a person or a place lives with the tool that needs it and refers back
 * here by `id`.
 *
 * A novel is usually a collection of folios, one per chapter, so the list
 * belongs to the collection when the folio is in one, and to the folio when it
 * is not.
 */
import { collectionForFolio, type HouseState } from "../house-model";
import { loadMetaFromIdb, saveMetaToIdb } from "../idb";

export type StoryNameKind = "person" | "place" | "thing";

export interface StoryName {
  id: string;
  kind: StoryNameKind;
  /** The name as the writer sets it. */
  name: string;
  /** Other words the manuscript uses for the same one: "Mrs Vane", "the quay". */
  aliases: string[];
  /** One line to tell two of them apart. */
  note?: string;
  updatedAt: number;
}

/** `collection:<id>` or `folio:<id>`. */
export type StoryScope = `collection:${string}` | `folio:${string}`;

export interface StoryNamesFile {
  version: 1;
  names: StoryName[];
}

export const STORY_NAMES_CHANGED = "twyne:story-names-changed";
export interface StoryNamesChanged {
  scope: StoryScope;
  names: StoryName[];
}

export function storyScopeFor(
  house: Pick<HouseState, "collections">,
  folioId: string,
): StoryScope {
  const collection = collectionForFolio(house as HouseState, folioId);
  return collection ? `collection:${collection.id}` : `folio:${folioId}`;
}

const metaKey = (scope: StoryScope) => `story-names:v1:${scope}`;
/** For whoever writes the list in one step with something of their own. */
export const storyNamesKey = metaKey;

const KINDS: readonly StoryNameKind[] = ["person", "place", "thing"];

/** Keep only well-formed names; storage and synced copies are untrusted. */
export function readStoryNames(value: unknown): StoryName[] {
  const names = (value as StoryNamesFile | null)?.names;
  if (!Array.isArray(names)) return [];
  const seen = new Set<string>();
  const kept: StoryName[] = [];
  for (const entry of names as Partial<StoryName>[]) {
    const name = typeof entry?.name === "string" ? entry.name.trim() : "";
    if (!name || typeof entry.id !== "string" || seen.has(entry.id)) continue;
    if (!KINDS.includes(entry.kind as StoryNameKind)) continue;
    seen.add(entry.id);
    kept.push({
      id: entry.id,
      kind: entry.kind as StoryNameKind,
      name,
      aliases: Array.isArray(entry.aliases)
        ? [
            ...new Set(
              entry.aliases
                .filter((alias): alias is string => typeof alias === "string")
                .map((alias) => alias.trim())
                .filter((alias) => alias && alias !== name),
            ),
          ]
        : [],
      ...(typeof entry.note === "string" && entry.note.trim()
        ? { note: entry.note.trim() }
        : {}),
      updatedAt: typeof entry.updatedAt === "number" ? entry.updatedAt : 0,
    });
  }
  return kept;
}

export async function loadStoryNames(scope: StoryScope): Promise<StoryName[]> {
  return readStoryNames(await loadMetaFromIdb(metaKey(scope)));
}

export async function saveStoryNames(
  scope: StoryScope,
  names: StoryName[],
): Promise<StoryName[]> {
  const file: StoryNamesFile = { version: 1, names: readStoryNames({ names }) };
  await saveMetaToIdb(metaKey(scope), file);
  if (typeof window !== "undefined")
    window.dispatchEvent(
      new CustomEvent<StoryNamesChanged>(STORY_NAMES_CHANGED, {
        detail: { scope, names: file.names },
      }),
    );
  return file.names;
}

export interface NameMention {
  id: string;
  from: number;
  to: number;
}

const LETTER = /[\p{L}\p{N}]/u;

/**
 * Every place the text says one of these names. Longest match wins, whole
 * words only, a possessive counts, and names keep their capitals: "Mark" is
 * not found in "mark". An alias written in lower case, such as "the quay", is
 * also found at the start of a sentence.
 */
export function findMentions(
  text: string,
  names: readonly StoryName[],
): NameMention[] {
  const forms: { form: string; id: string }[] = [];
  for (const entry of names)
    for (const form of [entry.name, ...entry.aliases]) {
      forms.push({ form, id: entry.id });
      const opened = form.charAt(0).toLocaleUpperCase() + form.slice(1);
      if (opened !== form) forms.push({ form: opened, id: entry.id });
    }
  forms.sort((a, b) => b.form.length - a.form.length);
  const found: NameMention[] = [];
  for (const { form, id } of forms) {
    for (
      let at = text.indexOf(form);
      at >= 0;
      at = text.indexOf(form, at + 1)
    ) {
      const to = at + form.length;
      if (at > 0 && LETTER.test(text.charAt(at - 1))) continue;
      if (to < text.length && LETTER.test(text.charAt(to))) continue;
      if (found.some((m) => at < m.to && to > m.from)) continue;
      found.push({ id, from: at, to });
    }
  }
  return found.sort((a, b) => a.from - b.from);
}
