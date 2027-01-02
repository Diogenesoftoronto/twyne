/**
 * Plans and pictures belong to the story a folio is part of: to its collection,
 * or to the folio itself while it is loose. When that changes:
 *
 *   a chapter that joins a book hands over what it drew and had painted;
 *   a chapter that leaves one takes along the places its scenes are set in, and
 *   the book keeps its own;
 *   when the book itself is gone, each of its chapters takes everything.
 *
 * Nothing is taken away before it is safe where it goes, so a step that fails
 * is simply asked again the next time.
 */
import type { HouseState } from "../house-model";
import {
  readStoryNames,
  STORY_NAMES_CHANGED,
  storyNamesKey,
  storyScopeFor,
  type StoryName,
  type StoryNamesChanged,
  type StoryNamesFile,
  type StoryScope,
} from "../story/names";
import {
  fileKey,
  onThisDevice,
  readScenes,
  readSetFile,
  scenesKey,
  setKey,
  shelfKey,
  type ScenesFile,
  type SetFile,
  type SetPlans,
  type SetStorage,
} from "./store";

type House = Pick<HouseState, "collections">;

/** Whose sets a folio uses, once everything that goes with it is there. */
export async function settleSets(
  house: House,
  folioId: string,
  storage: SetStorage = onThisDevice,
): Promise<StoryScope> {
  const scope = storyScopeFor(house, folioId);
  const book = house.collections.find(({ id }) => scope === `collection:${id}`);
  try {
    for (const id of book?.folioIds ?? [])
      await handOver(`folio:${id}`, scope, storage);
    await follow(house, folioId, scope, storage);
  } catch {
    // The disk is full, say. Everything is still where it was.
  }
  return scope;
}

/* ── Joining ────────────────────────────────────────────────────── */

const added = <T extends { id: string }>(ours: T[], theirs: T[]): T[] => [
  ...ours,
  ...theirs.filter(({ id }) => !ours.some((item) => item.id === id)),
];

/** Of the same place, the later drawing stands. */
function plansTogether(here: SetPlans, more: SetPlans): SetFile {
  const other = new Map(more.places.map((place) => [place.id, place]));
  return {
    version: 1,
    places: added(
      here.places.map((place) => {
        const theirs = other.get(place.id);
        return theirs && theirs.updatedAt > place.updatedAt ? theirs : place;
      }),
      more.places,
    ),
    people: added(here.people, more.people),
    ways: added(here.ways, more.ways),
  };
}

/** Pictures, worlds and jobs, for as far as moving them needs to know them. */
interface Entry {
  id: string;
  placeId: string;
}
const SHELVES = ["prints", "worlds", "jobs"] as const;
type Entries = Record<(typeof SHELVES)[number], Entry[]>;

function readEntries(value: unknown): Entries {
  const shelf = (value ?? {}) as Partial<Entries>;
  const of = (name: (typeof SHELVES)[number]) => {
    const entries = shelf[name];
    return Array.isArray(entries) ? entries : [];
  };
  return { prints: of("prints"), worlds: of("worlds"), jobs: of("jobs") };
}
const some = (shelf: Entries) => SHELVES.some((name) => shelf[name].length);

const shelvesTogether = (here: Entries, more: Entries): Entries => ({
  prints: added(here.prints, more.prints),
  worlds: added(here.worlds, more.worlds),
  jobs: added(here.jobs, more.jobs),
});

/** Everything of one owner's becomes another's. */
async function handOver(
  own: StoryScope,
  book: StoryScope,
  storage: SetStorage,
): Promise<void> {
  const kept = await storage.load(setKey(own));
  const plans = readSetFile(kept);
  if (plans.places.length || plans.people.length || plans.ways.length) {
    await storage.update<SetFile>(setKey(book), (there) =>
      plansTogether(readSetFile(there), plans),
    );
    const read = JSON.stringify(kept);
    // Another window may have drawn on it since.
    await storage.update(setKey(own), (now) =>
      JSON.stringify(now) === read ? null : now,
    );
  }
  const shelf = readEntries(await storage.load(shelfKey(own)));
  if (!some(shelf)) return;
  const files = new Map<string, string>();
  for (const { key, value } of await storage.list<Blob>(fileKey(own, ""))) {
    const to = fileKey(book, key.slice(fileKey(own, "").length));
    await storage.update<Blob>(to, () => value);
    files.set(key, to);
  }
  const moved = turned(shelf, files);
  await storage.update<Entries>(shelfKey(book), (there) =>
    shelvesTogether(readEntries(there), moved),
  );
  await storage.update(shelfKey(own), () => null);
  for (const key of files.keys()) await storage.update(key, () => null);
}

/* ── Following a chapter ────────────────────────────────────────── */

async function follow(
  house: House,
  folioId: string,
  scope: StoryScope,
  storage: SetStorage,
): Promise<void> {
  const kept = await storage.load<ScenesFile>(scenesKey(folioId));
  const scenes = readScenes(kept);
  const cast = new Set(
    scenes.flatMap(({ moments }) =>
      moments.flatMap(({ marks }) => Object.keys(marks)),
    ),
  );
  const home = kept?.home;
  if (home?.startsWith("collection:") && home !== scope) {
    const gone = !house.collections.some(
      ({ id }) => home === `collection:${id}`,
    );
    const left = readSetFile(await storage.load(setKey(home)));
    const used = new Set(scenes.map(({ placeId }) => placeId));
    const places = left.places.filter(({ id }) => gone || used.has(id));
    const along = new Set(places.map(({ id }) => id));
    if (places.length)
      await storage.update<SetFile>(setKey(scope), (there) =>
        plansTogether(readSetFile(there), {
          places,
          people: left.people.filter(({ id }) => gone || cast.has(id)),
          ways: left.ways.filter(
            ({ from, to }) => along.has(from) && along.has(to),
          ),
        }),
      );
    const shelf = readEntries(await storage.load(shelfKey(home)));
    // The pictures stay where they are: two shelves can hold the same one.
    const here: Entries = {
      prints: shelf.prints.filter(({ placeId }) => along.has(placeId)),
      worlds: shelf.worlds.filter(({ placeId }) => along.has(placeId)),
      jobs: gone ? shelf.jobs : [],
    };
    if (some(here))
      await storage.update<Entries>(shelfKey(scope), (there) =>
        shelvesTogether(readEntries(there), here),
      );
    // A job is waited for in one place only: with the first chapter to ask.
    if (here.jobs.length)
      await storage.update<Entries>(shelfKey(home), (there) => ({
        ...readEntries(there),
        jobs: [],
      }));
  }
  const moving = !!kept && home !== scope;
  const ids = await sameNames(kept?.names, cast, scope, moving, storage);
  if (kept && (moving || ids.size))
    await storage.update<ScenesFile>(
      scenesKey(folioId),
      (now) => now && { ...turned(now, ids), home: scope },
    );
}

/* ── Names ──────────────────────────────────────────────────────── */

const formsOf = ({ name, aliases }: StoryName) =>
  [name, ...aliases].map((form) => form.trim().toLocaleLowerCase());

/**
 * Marks belong to people on the story's list. Two lists that become one keep
 * one Mara, under one of her two ids: hers here is turned into that. Somebody
 * the new list has never heard of is put on it when the chapter moves.
 */
async function sameNames(
  copies: StoryName[] | undefined,
  cast: ReadonlySet<string>,
  scope: StoryScope,
  moving: boolean,
  storage: SetStorage,
): Promise<Map<string, string>> {
  const ids = new Map<string, string>();
  const names = readStoryNames(await storage.load(storyNamesKey(scope)));
  const { places } = readSetFile(await storage.load(setKey(scope)));
  const lost = [
    ...readStoryNames({ names: copies }).filter(({ id }) => cast.has(id)),
    ...places.flatMap(({ nameId, name }): StoryName[] =>
      nameId
        ? [{ id: nameId, kind: "place", name, aliases: [], updatedAt: 0 }]
        : [],
    ),
  ].filter(({ id }) => !names.some((name) => name.id === id));
  const bring: StoryName[] = [];
  for (const name of lost) {
    const forms = formsOf(name);
    const same = names.find(
      (other) =>
        other.kind === name.kind &&
        formsOf(other).some((form) => forms.includes(form)),
    );
    if (same) ids.set(name.id, same.id);
    else if (moving && cast.has(name.id)) bring.push(name);
  }
  if (ids.size) {
    await storage.update<SetFile>(setKey(scope), (there) => {
      if (!there) return there;
      const file = turned(readSetFile(there), ids);
      const once = new Map(file.people.map((person) => [person.id, person]));
      return { version: 1, ...file, people: [...once.values()] };
    });
    await storage.update(shelfKey(scope), (there) => turned(there, ids));
  }
  if (bring.length) {
    let list: StoryName[] = [];
    await storage.update<StoryNamesFile>(storyNamesKey(scope), (there) => {
      list = added(readStoryNames(there), bring);
      return { version: 1, names: list };
    });
    if (typeof window !== "undefined")
      window.dispatchEvent(
        new CustomEvent<StoryNamesChanged>(STORY_NAMES_CHANGED, {
          detail: { scope, names: list },
        }),
      );
  }
  return ids;
}

/** One id for another, wherever it stands: as a key, whole, or in a reading's. */
function turned<T>(value: T, ids: ReadonlyMap<string, string>): T {
  if (!ids.size) return value;
  if (typeof value === "string")
    return (ids.get(value) ??
      value
        .split("|")
        .map((part) => ids.get(part) ?? part)
        .join("|")) as T;
  if (Array.isArray(value)) return value.map((item) => turned(item, ids)) as T;
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      ids.get(key) ?? key,
      turned(item, ids),
    ]),
  ) as T;
}
