/**
 * A wall and its names, moved as one: laid over another when a loose piece
 * joins a book or a backup comes back, and thinned when a chapter goes.
 */
import type { StoryName } from "./names";
import { DAY, layCalendars, moved } from "./time";
import {
  readStory,
  said,
  type SceneNote,
  type StoryAnchor,
  type StoryChange,
  type StoryFile,
  type StoryItem,
  type StoryWhen,
  type Telling,
} from "./types";

export interface Shelf {
  file: StoryFile;
  names: StoryName[];
}

interface Turn {
  /** A name's new id; null when the name is gone. */
  name?: (id: string) => string | null;
  folio?: (id: string) => string | null;
  /** Minutes to move every time by. */
  shift?: number;
}

/** Rewrite every reference in a wall in one pass. */
export function turnStory(file: StoryFile, turn: Turn): StoryFile {
  const name = turn.name ?? ((id: string) => id);
  const folio = turn.folio ?? ((id: string) => id);
  const one = (id?: string) => (id ? (name(id) ?? undefined) : undefined);
  const many = (ids?: string[]) => {
    const kept = [...new Set((ids ?? []).flatMap((id) => name(id) ?? []))];
    return kept.length ? kept : undefined;
  };
  const anchor = (a: StoryAnchor): StoryAnchor | null => {
    const to = folio(a.folio);
    return to === null ? null : to === a.folio ? a : { ...a, folio: to };
  };
  const when = (w?: StoryWhen): StoryWhen | undefined =>
    w && turn.shift
      ? said({
          ...w,
          from: w.from === undefined ? undefined : w.from + turn.shift,
          to: w.to === undefined ? undefined : w.to + turn.shift,
        })
      : w;
  const telling = (t: Telling): Telling | null => {
    const at = anchor(t.anchor);
    return at && said({ ...t, anchor: at, who: many(t.who) });
  };
  const fields = <T extends Partial<StoryItem>>(item: T): T => {
    const out: Partial<StoryItem> = { ...item };
    if (item.who) out.who = many(item.who);
    if (item.saw) out.saw = many(item.saw);
    if (item.where) out.where = one(item.where);
    if (item.speaker) out.speaker = one(item.speaker);
    if (item.about) out.about = one(item.about);
    if (item.when) out.when = when(item.when);
    if (item.only)
      out.only = said({
        ...item.only,
        who: many(item.only.who),
        where: many(item.only.where),
      });
    if (item.tellings)
      out.tellings = item.tellings.flatMap((t) => telling(t) ?? []);
    return said(out) as T;
  };
  return said<StoryFile>({
    ...file,
    items: file.items.map(fields),
    questions: file.questions.map((q) =>
      said({
        ...q,
        answers: q.answers.map((a) => said({ ...a, who: one(a.who) })),
        reveal: (q.reveal && telling(q.reveal)) ?? undefined,
      }),
    ),
    profiles: file.profiles.flatMap((p) => {
      const id = name(p.id);
      if (!id) return [];
      const ties = (p.ties ?? []).flatMap((t) => {
        const to = name(t.to);
        return to ? [{ ...t, to }] : [];
      });
      return [
        said({
          ...p,
          id,
          ties: ties.length ? ties : undefined,
          within: one(p.within),
          members: many(p.members),
        }),
      ];
    }),
    travel: file.travel.flatMap((t) => {
      const a = name(t.a);
      const b = name(t.b);
      return a && b && a !== b ? [{ ...t, a, b }] : [];
    }),
    scenes: file.scenes.flatMap((s): SceneNote[] => {
      const at = anchor(s.anchor);
      return at
        ? [
            said({
              ...s,
              anchor: at,
              where: one(s.where),
              when: when(s.when),
              present: many(s.present),
            }),
          ]
        : [];
    }),
    whatIfs: file.whatIfs.map((w) =>
      said({
        ...w,
        day1: w.day1 && moved(w.day1, -(turn.shift ?? 0) / DAY),
        changes: w.changes.map(
          (c): StoryChange =>
            c.do === "change"
              ? { ...c, set: fields(c.set) }
              : c.do === "add"
                ? { ...c, item: fields(c.item) }
                : c,
        ),
      }),
    ),
    chapters: file.chapters?.flatMap((id) => folio(id) ?? []),
    leftOut: file.leftOut?.flatMap((id) => folio(id) ?? []),
  });
}

/** JSON leaves out what is undefined, and with it what a what-if takes away. */
export const forJson = (file: StoryFile): StoryFile => ({
  ...file,
  whatIfs: file.whatIfs.map((w) => ({
    ...w,
    changes: w.changes.map(
      (c): StoryChange =>
        c.do === "change"
          ? {
              ...c,
              set: Object.fromEntries(
                Object.entries(c.set).map(([key, value]) => [
                  key,
                  value ?? null,
                ]),
              ),
            }
          : c,
    ),
  })),
});

/** A chapter is gone: nothing of its words stays on the wall. */
export const forgetFolio = (file: StoryFile, id: string): StoryFile =>
  turnStory(file, { folio: (f) => (f === id ? null : f) });

/** A name is struck from the list, and from everything that spoke of it. */
export const forgetName = (file: StoryFile, id: string): StoryFile =>
  turnStory(file, { name: (n) => (n === id ? null : n) });

const plain = (words: string) =>
  words.trim().toLocaleLowerCase().replace(/^the /, "");
const formsOf = (name: StoryName) => [name.name, ...name.aliases].map(plain);

interface Dated {
  updatedAt?: number;
}
const isLater = (a: Dated, b: Dated) => (a.updatedAt ?? 0) > (b.updatedAt ?? 0);

/** Two lists as one; where both have a thing, the later filing of it stands. */
const later = <T extends Dated>(
  base: T[],
  added: T[],
  idOf: (entry: T) => string,
  both: (kept: T, other: T) => T = (kept) => kept,
): T[] => {
  const extra = new Map(added.map((entry) => [idOf(entry), entry]));
  return [
    ...base.map((entry) => {
      const other = extra.get(idOf(entry));
      if (!other) return entry;
      extra.delete(idOf(entry));
      return isLater(other, entry) ? both(other, entry) : both(entry, other);
    }),
    ...extra.values(),
  ];
};
const byId = (entry: { id: string }) => entry.id;
const roadOf = ({ a, b }: { a: string; b: string }) => [a, b].sort().join(" ");
const union = (a: string[] = [], b: string[] = []) => [
  ...new Set([...a, ...b]),
];

/** Whatever was changed says when, so that the later filing of it can stand. */
export function dated(
  was: Shelf,
  now: Partial<Shelf>,
  at: number,
): Partial<Shelf> {
  const list = <T extends Dated>(
    before: T[],
    after: T[],
    idOf: (entry: T) => string,
  ): T[] => {
    if (before === after) return after;
    const known = new Map(before.map((entry) => [idOf(entry), entry]));
    return after.map((entry) => {
      const old = known.get(idOf(entry));
      if (old === entry) return entry;
      const next = { ...entry, updatedAt: old?.updatedAt };
      return old && JSON.stringify(said(next)) === JSON.stringify(old)
        ? old
        : { ...entry, updatedAt: at };
    });
  };
  const { file, names } = now;
  return {
    ...(names && { names: list(was.names, names, byId) }),
    ...(file && {
      file: {
        ...file,
        items: list(was.file.items, file.items, byId),
        questions: list(was.file.questions, file.questions, byId),
        profiles: list(was.file.profiles, file.profiles, byId),
        travel: list(was.file.travel, file.travel, roadOf),
        scenes: list(was.file.scenes, file.scenes, byId),
        whatIfs: list(was.file.whatIfs, file.whatIfs, byId),
      },
    }),
  };
}

/**
 * Lay one wall over another. The same id is the same thing, and the later
 * filing of it stands; the same name under two ids becomes one name.
 */
export function mergeShelf(base: Shelf, added: Shelf): Shelf {
  const names = [...base.names];
  const turned = new Map<string, string>();
  for (const name of added.names) {
    const at = names.findIndex(
      (n) =>
        n.id === name.id ||
        (n.kind === name.kind &&
          (formsOf(n).includes(plain(name.name)) ||
            formsOf(name).includes(plain(n.name)))),
    );
    if (at < 0) {
      names.push(name);
      continue;
    }
    const { id } = names[at];
    if (id !== name.id) turned.set(name.id, id);
    // Renamed since: the later name stands, and the text may still say either.
    const [kept, other] =
      id === name.id && isLater(name, names[at])
        ? [name, names[at]]
        : [names[at], name];
    names[at] = said({
      ...kept,
      aliases: union(kept.aliases, [other.name, ...other.aliases]).filter(
        (form) => form !== kept.name,
      ),
      note: kept.note ?? other.note,
      updatedAt: Math.max(kept.updatedAt, other.updatedAt),
    });
  }

  const a = base.file;
  const { shift, day1 } = layCalendars(a.day1, added.file.day1);
  const b = turnStory(added.file, {
    name: (id) => turned.get(id) ?? id,
    shift: shift * DAY,
  });
  return {
    names,
    file: said<StoryFile>({
      ...a,
      items: later(a.items, b.items, byId),
      questions: later(a.questions, b.questions, byId),
      profiles: later(a.profiles, b.profiles, byId, (kept, other) => ({
        ...other,
        ...kept,
      })),
      travel: later(a.travel, b.travel, roadOf),
      scenes: later(a.scenes, b.scenes, byId),
      whatIfs: later(a.whatIfs, b.whatIfs, byId),
      chapters:
        a.chapters || b.chapters ? union(a.chapters, b.chapters) : undefined,
      leftOut: a.leftOut || b.leftOut ? union(a.leftOut, b.leftOut) : undefined,
      day1,
      rubbed: union(a.rubbed, b.rubbed),
      meant: union(a.meant, b.meant),
      updatedAt: Math.max(a.updatedAt, b.updatedAt),
    }),
  };
}

/* ── In a backup ───────────────────────────────────────────────────────── */

/** The wall as it travels in a backup, with the folio it was saved from. */
export interface StoryBackup {
  version: 1;
  folio: string;
  names: StoryName[];
  wall: StoryFile;
}

/** A backup is a file from anywhere: keep what is well formed, or nothing. */
export function readBackup(value: unknown): StoryBackup | undefined {
  if (!value || typeof value !== "object") return undefined;
  const { folio, names, wall } = value as Record<string, unknown>;
  if (typeof folio !== "string" || !folio) return undefined;
  const text = (x: unknown): x is string => typeof x === "string" && !!x.trim();
  return {
    version: 1,
    folio,
    names: (Array.isArray(names) ? names : []).flatMap((n): StoryName[] =>
      n &&
      text(n.id) &&
      text(n.name) &&
      ["person", "place", "thing"].includes(n.kind)
        ? [
            {
              id: n.id,
              kind: n.kind,
              name: n.name,
              aliases: Array.isArray(n.aliases) ? n.aliases.filter(text) : [],
              ...(text(n.note) ? { note: n.note } : {}),
              updatedAt: Number.isFinite(n.updatedAt) ? n.updatedAt : 0,
            },
          ]
        : [],
    ),
    wall: readStory(wall),
  };
}

/** Lay a backed-up wall over the one here, its chapter now under a new id. */
export function restoreShelf(
  here: Shelf,
  backup: StoryBackup,
  folio: string,
): Shelf {
  return mergeShelf(here, {
    names: backup.names,
    file: turnStory(backup.wall, {
      folio: (id) => (id === backup.folio ? folio : id),
    }),
  });
}
