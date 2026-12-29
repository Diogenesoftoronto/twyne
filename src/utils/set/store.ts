/**
 * Where sets are kept: on this device, and nowhere else.
 *
 *   set:v1:<scope>          places, people's heights, ways between places. Kept
 *                           for the whole story, so one kitchen serves every
 *                           chapter that is set in it.
 *   set-scenes:v1:<folio>   how each scene of one folio is staged.
 *   set-prints:v1:<scope>   pictures and worlds of those places, and the jobs
 *                           that are out to get more.
 *   set-file:<scope>:<id>   a picture, a depth or a world, as it came.
 */
import { listMetaFromIdb, loadMetaFromIdb, updateMetaInIdb } from "../idb";
import type { StoryName, StoryScope } from "../story/names";
import {
  readPerson,
  readPlace,
  readScene,
  readWay,
  SENSES,
  type SetIdea,
  type SetPerson,
  type SetPlace,
  type SetScene,
  type SetSense,
  type SetWay,
} from "./model";

export interface SetState {
  places: SetPlace[];
  people: SetPerson[];
  ways: SetWay[];
  scenes: SetScene[];
}

export const emptyState = (): SetState => ({
  places: [],
  people: [],
  ways: [],
  scenes: [],
});

export interface SetStorage {
  load: <T>(key: string) => Promise<T | null>;
  /** One step, and it throws when nothing was written. */
  update: <T>(
    key: string,
    change: (before: T | null) => T | null,
  ) => Promise<void>;
  list: <T>(prefix: string) => Promise<{ key: string; value: T }[]>;
}

export const onThisDevice: SetStorage = {
  load: loadMetaFromIdb,
  update: updateMetaInIdb,
  list: listMetaFromIdb,
};

export const setKey = (scope: StoryScope | ""): string => `set:v1:${scope}`;
export const scenesKey = (folioId: string): string =>
  `set-scenes:v1:${folioId}`;
export const shelfKey = (scope: StoryScope | ""): string =>
  `set-prints:v1:${scope}`;
export const fileKey = (scope: StoryScope, id: string): string =>
  `set-file:${scope}:${id}`;

/** What the chapters of a story share. */
export type SetPlans = Omit<SetState, "scenes">;
export interface SetFile extends SetPlans {
  version: 1;
}

export interface ScenesFile {
  version: 1;
  /** Whose places the scenes were set in when they were last kept. */
  home?: StoryScope;
  /** The people in them, as the story's own list had them then. */
  names?: StoryName[];
  scenes: SetScene[];
}

const items = <T>(value: unknown, read: (entry: unknown) => T | null): T[] =>
  Array.isArray(value) ? value.flatMap((entry) => read(entry) ?? []) : [];

export function readSetFile(value: unknown): SetPlans {
  const file = (value ?? {}) as Partial<SetFile>;
  return {
    places: items(file.places, readPlace),
    people: items(file.people, readPerson),
    ways: items(file.ways, readWay),
  };
}

export const readScenes = (value: unknown): SetScene[] =>
  items((value as { scenes?: unknown } | null)?.scenes, readScene);

export async function loadState(
  scope: StoryScope,
  folioId: string,
  storage: SetStorage = onThisDevice,
): Promise<SetState> {
  const [file, scenes] = await Promise.all([
    storage.load(setKey(scope)),
    storage.load(scenesKey(folioId)),
  ]);
  const state = { ...readSetFile(file), scenes: readScenes(scenes) };
  if (scope !== `folio:${folioId}`) {
    // Here only when it could not be handed over: see `settle.ts`.
    const own = readSetFile(await storage.load(setKey(`folio:${folioId}`)));
    for (const key of ["places", "people", "ways"] as const) {
      const known = new Set(state[key].map((entry) => entry.id));
      const more = own[key].filter((entry) => !known.has(entry.id));
      Object.assign(state, { [key]: [...state[key], ...more] });
    }
  }
  return state;
}

/** Whether any scene of this folio has a place drawn for it. */
export async function hasSet(
  folioId: string,
  storage: SetStorage = onThisDevice,
): Promise<boolean> {
  const scenes = readScenes(await storage.load(scenesKey(folioId)));
  return scenes.some((scene) => scene.placeId);
}

/** How many other folios have a scene set in this place. */
export async function usedElsewhere(
  scope: StoryScope,
  folioId: string,
  placeId: string,
  storage: SetStorage = onThisDevice,
): Promise<number> {
  const all = await storage.list<ScenesFile>(scenesKey(""));
  return all.filter(
    ({ key, value }) =>
      key !== scenesKey(folioId) &&
      value?.home === scope &&
      readScenes(value).some((scene) => scene.placeId === placeId),
  ).length;
}

interface Difference<T> {
  changed: T[];
  gone: Set<string>;
}

function differ<T extends { id: string }>(from: T[], to: T[]): Difference<T> {
  const before = new Map(from.map((item) => [item.id, item]));
  const left = new Set(to.map((item) => item.id));
  return {
    changed: to.filter((item) => before.get(item.id) !== item),
    gone: new Set(
      from.filter((item) => !left.has(item.id)).map((item) => item.id),
    ),
  };
}

function patch<T extends { id: string }>(
  items: T[],
  { changed, gone }: Difference<T>,
): T[] {
  const next = new Map(changed.map((item) => [item.id, item]));
  const kept = items.flatMap((item) => {
    if (gone.has(item.id)) return [];
    const replacement = next.get(item.id);
    next.delete(item.id);
    return [replacement ?? item];
  });
  return [...kept, ...next.values()];
}

/** The names of those who are in the scenes, as they are now or last were. */
function namesIn(
  scenes: readonly SetScene[],
  names: readonly StoryName[],
  before: readonly StoryName[],
): StoryName[] {
  const cast = new Set(
    scenes.flatMap(({ moments }) =>
      moments.flatMap(({ marks }) => Object.keys(marks)),
    ),
  );
  const known = new Map([...before, ...names].map((name) => [name.id, name]));
  return [...cast].flatMap((id) => known.get(id) ?? []);
}

/** Write only what is different, over whatever is there by now. */
export async function saveDifference(
  scope: StoryScope,
  folioId: string,
  from: SetState,
  to: SetState,
  storage: SetStorage = onThisDevice,
  names: readonly StoryName[] = [],
): Promise<void> {
  const places = differ(from.places, to.places);
  const people = differ(from.people, to.people);
  const ways = differ(from.ways, to.ways);
  const scenes = differ(from.scenes, to.scenes);
  const some = (difference: Difference<unknown>) =>
    difference.changed.length > 0 || difference.gone.size > 0;
  if (some(places) || some(people) || some(ways))
    await storage.update<SetFile>(setKey(scope), (before) => {
      const file = readSetFile(before);
      return {
        version: 1,
        places: patch(file.places, places),
        people: patch(file.people, people),
        ways: patch(file.ways, ways),
      };
    });
  if (some(scenes))
    await storage.update<ScenesFile>(scenesKey(folioId), (before) => {
      const next = patch(readScenes(before), scenes);
      return {
        version: 1,
        home: scope,
        names: namesIn(next, names, before?.names ?? []),
        scenes: next,
      };
    });
}

/* ── Kept from the Scene bench ──────────────────────────────────── */

export interface BenchIdeas {
  /** The passage they were written against. */
  passage: string;
  ideas: SetIdea[];
}

/**
 * Ideas a writer saved in the old Scene bench. They stay where they are and
 * are shown with the scene whose words they were written for.
 */
export async function loadBenchIdeas(
  folioId: string,
  storage: SetStorage = onThisDevice,
): Promise<BenchIdeas[]> {
  const records = await storage.list<{
    passage?: { text?: unknown };
    proposals?: { dimension?: unknown; text?: unknown }[];
  }>(`scene-bench:ideas:${folioId}:`);
  return records.flatMap(({ key, value }) => {
    const passage = value?.passage?.text;
    if (typeof passage !== "string" || !Array.isArray(value.proposals))
      return [];
    const ideas = value.proposals.flatMap((entry, i): SetIdea[] => {
      const text = typeof entry?.text === "string" ? entry.text.trim() : "";
      return text && SENSES.includes(entry.dimension as SetSense)
        ? [{ id: `${key}#${i}`, sense: entry.dimension as SetSense, text }]
        : [];
    });
    return ideas.length ? [{ passage, ideas }] : [];
  });
}
