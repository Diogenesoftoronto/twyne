/**
 * Where a wall is kept.
 *
 * One wall per story: the collection's when the chapters are in one, the
 * folio's own when they are not. Every change is read, made and written in one
 * step, the wall and its names together, so that things filed at once are both
 * kept, in this window or another, and each can be undone. A write that fails
 * is reported and leaves what was there.
 */
import type { HouseState } from "../house-model";
import { loadMetaFromIdb, updateMetasInIdb } from "../idb";
import {
  readStoryNames,
  STORY_NAMES_CHANGED,
  storyNamesKey,
  storyScopeFor,
  type StoryName,
  type StoryNamesChanged,
  type StoryNamesFile,
  type StoryScope,
} from "./names";
import {
  dated,
  forgetFolio,
  forJson,
  mergeShelf,
  restoreShelf,
  type Shelf,
  type StoryBackup,
} from "./shelf";
import { isBlankStory, readStory, type StoryFile } from "./types";

export const STORY_CHANGED = "twyne:story-changed";
export interface StoryChanged extends Shelf {
  scope: StoryScope;
}

/** The two calls this file makes to storage; tests hand it their own. */
export const storyStorage = {
  read: (key: string): Promise<unknown> => loadMetaFromIdb(key),
  update: updateMetasInIdb,
};

const collectionScope = (id: string): StoryScope => `collection:${id}`;
const folioScope = (id: string): StoryScope => `folio:${id}`;

/** What is stored for a scope: its wall, and its names. */
const keysOf = (scope: StoryScope) => [
  `story-wall:v1:${scope}`,
  storyNamesKey(scope),
];
const shelfOf = ([wall, names]: unknown[]): Shelf => ({
  file: readStory(wall),
  names: readStoryNames(names),
});
const namesFile = (names: StoryName[]): StoryNamesFile => ({
  version: 1,
  names,
});
const isBlank = ({ file, names }: Shelf) => isBlankStory(file) && !names.length;

export async function loadShelf(scope: StoryScope): Promise<Shelf> {
  return shelfOf(await Promise.all(keysOf(scope).map(storyStorage.read)));
}

/* Other windows on the same story hear of a change and read it again. */
const channel =
  typeof BroadcastChannel === "undefined"
    ? null
    : new BroadcastChannel("twyne-story");
function announce(scope: StoryScope, shelf: Shelf, renamed: boolean) {
  if (typeof window === "undefined") return;
  if (renamed)
    window.dispatchEvent(
      new CustomEvent<StoryNamesChanged>(STORY_NAMES_CHANGED, {
        detail: { scope, names: shelf.names },
      }),
    );
  window.dispatchEvent(
    new CustomEvent<StoryChanged>(STORY_CHANGED, {
      detail: { scope, ...shelf },
    }),
  );
}
channel?.addEventListener("message", (event: MessageEvent<StoryScope>) => {
  if (typeof event.data !== "string") return;
  histories.delete(event.data);
  void loadShelf(event.data).then((shelf) => announce(event.data, shelf, true));
});

const queues = new Map<StoryScope, Promise<unknown>>();
function inTurn<T>(scope: StoryScope, work: () => Promise<T>): Promise<T> {
  const next = (queues.get(scope) ?? Promise.resolve()).then(work, work);
  queues.set(scope, next);
  return next;
}

/** The hour of a change: later than anything here, by whatever clock that was dated. */
const next = ({ file, names }: Shelf) =>
  [
    file,
    ...names,
    ...file.items,
    ...file.questions,
    ...file.profiles,
    ...file.travel,
    ...file.scenes,
    ...file.whatIfs,
  ].reduce(
    (at, { updatedAt = 0 }: { updatedAt?: number }) =>
      Math.max(at, updatedAt + 1),
    Date.now(),
  );

async function revise(
  scope: StoryScope,
  make: (shelf: Shelf) => Partial<Shelf> | null,
): Promise<{ was: Shelf; now: Shelf }> {
  let was!: Shelf;
  let now!: Shelf;
  await storyStorage.update(keysOf(scope), (before) => {
    was = shelfOf(before);
    now = was;
    const change = make(was);
    if (!change) return null;
    const names = change.names
      ? readStoryNames(namesFile(change.names))
      : was.names;
    const file = change.file ?? was.file;
    // Never back, even when what is put back is older than what it replaces.
    now = {
      file: { ...file, updatedAt: Math.max(next(was), next({ file, names })) },
      names,
    };
    return [now.file, change.names ? namesFile(names) : before[1]];
  });
  if (now !== was) {
    announce(scope, now, now.names !== was.names);
    channel?.postMessage(scope);
  }
  return { was, now };
}

interface Step {
  was: Shelf;
  now: Shelf;
  say: string;
}
interface History {
  done: Step[];
  undone: Step[];
}
const histories = new Map<StoryScope, History>();
const historyOf = (scope: StoryScope): History => {
  const known = histories.get(scope);
  if (known) return known;
  const fresh: History = { done: [], undone: [] };
  histories.set(scope, fresh);
  return fresh;
};
const MOST_STEPS = 60;

/**
 * Change a wall. `make` gets what is stored now and returns what changes in
 * it, or null to leave it alone. `say` names the change for undo; leave it out
 * for housekeeping nobody would think to undo.
 */
export function changeStory(
  scope: StoryScope,
  say: string | null,
  make: (shelf: Shelf) => Partial<Shelf> | null,
): Promise<Shelf> {
  return inTurn(scope, async () => {
    const { was, now } = await revise(scope, (shelf) => {
      const change = make(shelf);
      return change && dated(shelf, change, next(shelf));
    });
    if (now === was) return was;
    const history = historyOf(scope);
    const last = history.done[history.done.length - 1];
    const follows = last?.now.file.updatedAt === was.file.updatedAt;
    if (say) {
      history.done = [
        ...(follows ? history.done.slice(1 - MOST_STEPS) : []),
        { was, now, say },
      ];
      history.undone = [];
    } else if (follows) {
      // Housekeeping moves the ground under the last step; carry it along.
      last.now = now;
    }
    return now;
  });
}

/** What the next undo and redo would put back, in words. */
export function storySteps(scope: StoryScope): {
  undo?: string;
  redo?: string;
} {
  const history = histories.get(scope);
  return {
    undo: history?.done[history.done.length - 1]?.say,
    redo: history?.undone[history.undone.length - 1]?.say,
  };
}

function step(scope: StoryScope, back: boolean): Promise<string | null> {
  return inTurn(scope, async () => {
    const history = historyOf(scope);
    const [from, to] = back
      ? [history.done, history.undone]
      : [history.undone, history.done];
    const last = from[from.length - 1];
    if (!last) return null;
    const expected = back ? last.now : last.was;
    const goal = back ? last.was : last.now;
    const { was, now } = await revise(scope, (here) =>
      here.file.updatedAt === expected.file.updatedAt
        ? // Taking a thing back is the latest word on it, for a backup too.
          dated(
            here,
            last.was.names === last.now.names ? { file: goal.file } : goal,
            next(here),
          )
        : null,
    );
    if (now === was) {
      // Somebody else has written since; putting it back would lose that.
      histories.delete(scope);
      return null;
    }
    from.pop();
    to.push(back ? { ...last, was: now } : { ...last, now });
    const following = from[from.length - 1];
    if (following) {
      if (back) following.now = now;
      else following.was = now;
    }
    return last.say;
  });
}
export const undoStory = (scope: StoryScope) => step(scope, true);
export const redoStory = (scope: StoryScope) => step(scope, false);

/* ── Changing owners ───────────────────────────────────────────────────── */

async function take(scope: StoryScope): Promise<Shelf | null> {
  const shelf = await loadShelf(scope);
  return isBlank(shelf) ? null : shelf;
}
async function empty(scope: StoryScope): Promise<void> {
  await storyStorage.update(keysOf(scope), () => [null, null]);
  histories.delete(scope);
}

/** Lay one owner's wall over another's and clear the first: both, or neither. */
async function hand(from: StoryScope, to: StoryScope): Promise<void> {
  await inTurn(to, async () => {
    const laid: Shelf[] = [];
    await storyStorage.update([...keysOf(from), ...keysOf(to)], (before) => {
      const given = shelfOf(before);
      if (isBlank(given)) return [null, null, before[2], before[3]];
      const here = shelfOf(before.slice(2));
      const { file, names } = mergeShelf(here, given);
      laid.push({ file: { ...file, updatedAt: next({ file, names }) }, names });
      return [null, null, laid[0].file, namesFile(names)];
    });
    histories.delete(from);
    if (!laid.length) return;
    // What came in with it was never a step of this wall's to undo.
    histories.delete(to);
    announce(to, laid[0], true);
    channel?.postMessage(to);
  });
}

/**
 * The scope of the story a folio is in, once anything filed while its
 * chapters were loose has joined the book's own wall.
 */
export async function settleStory(
  house: Pick<HouseState, "collections">,
  folioId: string,
): Promise<StoryScope> {
  const scope = storyScopeFor(house, folioId);
  const collection = house.collections.find(
    (c) => collectionScope(c.id) === scope,
  );
  for (const id of collection?.folioIds ?? [])
    if (await take(folioScope(id))) await hand(folioScope(id), scope);
  return scope;
}

/** A deleted folio takes its own wall with it, and its words off the book's. */
export async function removeFolioStory(
  house: Pick<HouseState, "collections">,
  folioId: string,
): Promise<void> {
  await empty(folioScope(folioId));
  const scope = storyScopeFor(house, folioId);
  if (scope === folioScope(folioId)) return;
  await changeStory(scope, null, (shelf) =>
    isBlank(shelf) ? null : { file: forgetFolio(shelf.file, folioId) },
  );
  histories.delete(scope);
}

/**
 * A dissolved collection leaves its chapters loose. The wall goes to the
 * first of them, so that nothing filed is lost and nothing is left ownerless.
 */
export async function releaseStory(collection: {
  id: string;
  folioIds: readonly string[];
}): Promise<void> {
  const scope = collectionScope(collection.id);
  const [first] = collection.folioIds;
  if (first) await hand(scope, folioScope(first));
  else await empty(scope);
}

/* ── Backup ────────────────────────────────────────────────────────────── */

export async function backupStory(
  house: Pick<HouseState, "collections">,
  folioId: string,
): Promise<StoryBackup | undefined> {
  const shelf = await take(storyScopeFor(house, folioId));
  return shelf
    ? {
        version: 1,
        folio: folioId,
        names: shelf.names,
        wall: forJson(shelf.file),
      }
    : undefined;
}

export async function restoreStory(
  house: Pick<HouseState, "collections">,
  folioId: string,
  backup: StoryBackup,
): Promise<void> {
  const scope = storyScopeFor(house, folioId);
  await inTurn(scope, async () => {
    await revise(scope, (here) => restoreShelf(here, backup, folioId));
    // What came back was never a step of this wall's to undo.
    histories.delete(scope);
  });
}

/** Every wall in the house, by its owner, for a writer taking everything along. */
export async function allStories(
  house: Pick<HouseState, "collections">,
  folioIds: readonly string[],
): Promise<Record<string, Shelf>> {
  const scopes = [
    ...house.collections.map((c) => collectionScope(c.id)),
    ...folioIds.map(folioScope),
  ];
  const found = await Promise.all(
    scopes.map(async (scope) => {
      const shelf = await take(scope);
      return [scope, shelf && { ...shelf, file: forJson(shelf.file) }] as const;
    }),
  );
  return Object.fromEntries(
    found.filter((entry): entry is [StoryScope, Shelf] => !!entry[1]),
  );
}

export interface StoryListener {
  (change: { scope: StoryScope; file?: StoryFile; names: StoryName[] }): void;
}

/** Hear of every change to walls and to names, whoever made it. */
export function onStoryChange(listener: StoryListener): () => void {
  const wall = (event: Event) =>
    listener((event as CustomEvent<StoryChanged>).detail);
  const names = (event: Event) =>
    listener((event as CustomEvent<StoryNamesChanged>).detail);
  window.addEventListener(STORY_CHANGED, wall);
  window.addEventListener(STORY_NAMES_CHANGED, names);
  return () => {
    window.removeEventListener(STORY_CHANGED, wall);
    window.removeEventListener(STORY_NAMES_CHANGED, names);
  };
}
