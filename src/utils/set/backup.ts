/**
 * The sets as they travel in a Twyne backup: the plans of a manuscript's
 * places, who stands where, and the writer's own ideas. Pictures stay behind.
 * They are large, and each can be saved as a file.
 */
import type { HouseState } from "../house-model";
import { readStoryNames, storyScopeFor, type StoryName } from "../story/names";
import {
  readPerson,
  readPlace,
  readScene,
  readWay,
  type SetPerson,
  type SetPlace,
  type SetScene,
  type SetWay,
} from "./model";
import { settleSets } from "./settle";
import {
  loadState,
  onThisDevice,
  readScenes,
  readSetFile,
  saveDifference,
  scenesKey,
  setKey,
  type ScenesFile,
  type SetPlans,
  type SetStorage,
} from "./store";

type House = Pick<HouseState, "collections">;

export interface SetBackup {
  version: 1;
  /** The folio it was saved from. */
  folio: string;
  places: SetPlace[];
  people: SetPerson[];
  ways: SetWay[];
  scenes: SetScene[];
  /** Who the marks are for. */
  names: StoryName[];
}

export async function backupSet(
  house: House,
  folioId: string,
  storage: SetStorage = onThisDevice,
): Promise<SetBackup | undefined> {
  const scope = await settleSets(house, folioId, storage);
  const state = await loadState(scope, folioId, storage);
  if (!state.places.length && !state.scenes.length) return undefined;
  const kept = await storage.load<ScenesFile>(scenesKey(folioId));
  return {
    version: 1,
    folio: folioId,
    ...state,
    names: readStoryNames({ names: kept?.names }),
  };
}

/** Every set in the house, by its owner, for a writer taking everything along. */
export async function allSets(
  house: House,
  folioIds: readonly string[],
  storage: SetStorage = onThisDevice,
): Promise<Record<string, SetPlans & { scenes: Record<string, SetScene[]> }>> {
  const all: Awaited<ReturnType<typeof allSets>> = {};
  const of = (owner: string) =>
    (all[owner] ??= { places: [], people: [], ways: [], scenes: {} });
  for (const { key, value } of await storage.list(setKey(""))) {
    const plans = readSetFile(value);
    if (plans.places.length)
      Object.assign(of(key.slice(setKey("").length)), plans);
  }
  for (const id of folioIds) {
    const scenes = readScenes(await storage.load(scenesKey(id)));
    if (scenes.length) of(storyScopeFor(house, id)).scenes[id] = scenes;
  }
  return all;
}

/** A backup is a file from anywhere: keep what is well formed, or nothing. */
export function readSetBackup(value: unknown): SetBackup | undefined {
  if (!value || typeof value !== "object") return undefined;
  const from = value as Partial<Record<keyof SetBackup, unknown>>;
  if (typeof from.folio !== "string" || !from.folio) return undefined;
  const all = <T>(items: unknown, read: (item: unknown) => T | null): T[] =>
    (Array.isArray(items) ? items : []).flatMap((item) => read(item) ?? []);
  return {
    version: 1,
    folio: from.folio,
    places: all(from.places, readPlace),
    people: all(from.people, readPerson),
    ways: all(from.ways, readWay),
    scenes: all(from.scenes, readScene),
    names: readStoryNames({ names: from.names }),
  };
}

/** Every line of the page in it is a line of another folio now. */
function moved<T>(value: T, from: string, to: string): T {
  if (Array.isArray(value))
    return value.map((item) => moved(item, from, to)) as T;
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      key === "folioId" && item === from ? to : moved(item, from, to),
    ]),
  ) as T;
}

/**
 * Bring a backup's sets back. The scenes are those of the pages that came with
 * them. A place may be used by other chapters, so the later drawing of it stays.
 */
export async function restoreSet(
  house: House,
  folioId: string,
  backup: SetBackup,
  storage: SetStorage = onThisDevice,
): Promise<void> {
  const scope = await settleSets(house, folioId, storage);
  const here = await loadState(scope, folioId, storage);
  const from = moved(backup, backup.folio, folioId);
  const known = new Map(here.places.map((place) => [place.id, place]));
  const missing = <T extends { id: string }>(ours: T[], theirs: T[]): T[] => [
    ...ours,
    ...theirs.filter(({ id }) => !ours.some((item) => item.id === id)),
  ];
  await saveDifference(
    scope,
    folioId,
    here,
    {
      places: [
        ...here.places.filter(
          ({ id }) => !from.places.some((place) => place.id === id),
        ),
        ...from.places.map((place) => {
          const ours = known.get(place.id);
          return ours && ours.updatedAt > place.updatedAt ? ours : place;
        }),
      ],
      people: missing(here.people, from.people),
      ways: missing(here.ways, from.ways),
      scenes: from.scenes,
    },
    storage,
    backup.names,
  );
  // Those in it may be new here. Settling it as a chapter just arrived puts
  // them on the story's list, or finds them there under another id.
  await storage.update<ScenesFile>(
    scenesKey(folioId),
    (now) => now && { ...now, home: undefined },
  );
  await settleSets(house, folioId, storage);
}
