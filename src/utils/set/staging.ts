/** Who is where at a sentence: the moments up to it, one laid over another. */
import { emptyStaging, type Staging } from "./build";
import { hoursIn } from "./claims";
import { findWords, wordsFor, type PageLine } from "./page";
import type { Leaf, SetMark, SetMoment, SetScene } from "./model";
import { newId } from "./model";

export interface PlacedMoment {
  moment: SetMoment;
  line: number;
  /** Its words are no longer on the page; it is held where it last made sense. */
  lost: boolean;
}

export function placedMoments(
  scene: Pick<SetScene, "moments">,
  lines: readonly PageLine[],
): PlacedMoment[] {
  let last = 0;
  return scene.moments
    .map((moment): PlacedMoment => {
      const found = findWords(lines, moment.words);
      if (found) last = found.line;
      return { moment, line: found?.line ?? last, lost: !found };
    })
    .map((placed, i) => ({ placed, i }))
    .sort((p, q) => p.placed.line - q.placed.line || p.i - q.i)
    .map(({ placed }) => placed);
}

export interface Move {
  id: string;
  /** Null when they come in or go out. */
  from: SetMark | null;
  to: SetMark | null;
}

export interface SceneNow {
  staging: Staging;
  /** What this very sentence changes. */
  moves: Move[];
  moment: SetMoment | null;
}

/** Everything as it stands once this sentence has been read. */
export function stagingAt(
  scene: Pick<SetScene, "moments" | "clock">,
  lines: readonly PageLine[],
  line: number,
): SceneNow {
  const staging = emptyStaging(scene.clock);
  const moves: Move[] = [];
  let here: SetMoment | null = null;
  for (const { moment, line: at } of placedMoments(scene, lines)) {
    if (at > line) break;
    if (at === line) here = moment;
    for (const [id, mark] of Object.entries(moment.marks)) {
      if (at === line && line > 0)
        moves.push({ id, from: staging.marks[id] ?? null, to: mark });
      if (mark) staging.marks[id] = mark;
      else delete staging.marks[id];
    }
    Object.assign(staging.leaves, moment.leaves);
    Object.assign(staging.lamps, moment.lamps);
    staging.clock = moment.clock ?? staging.clock;
  }
  return { staging, moves, moment: here };
}

const without = (
  marks: SetMoment["marks"],
  person: string,
): SetMoment["marks"] =>
  Object.fromEntries(Object.entries(marks).filter(([id]) => id !== person));

const holds = (moment: SetMoment): boolean =>
  Object.keys(moment.marks).length > 0 ||
  !!Object.keys(moment.leaves ?? {}).length ||
  !!Object.keys(moment.lamps ?? {}).length ||
  moment.clock !== undefined;

function changeAt(
  scene: SetScene,
  lines: readonly PageLine[],
  line: number,
  change: (moment: SetMoment) => SetMoment,
): SetScene {
  const at = placedMoments(scene, lines).find(
    (placed) => placed.line === line && !placed.lost,
  )?.moment;
  const moment: SetMoment = change(
    at ?? {
      id: newId("moment"),
      words: wordsFor(scene.folioId, lines[line]),
      marks: {},
    },
  );
  const moments = [
    ...scene.moments.filter((other) => other.id !== moment.id),
    moment,
  ].filter(holds);
  const order = placedMoments({ moments }, lines).map(
    (placed) => placed.moment,
  );
  return { ...scene, moments: order, updatedAt: Date.now() };
}

/**
 * Put somebody on a mark from this sentence on, or take them off with null.
 * The first time anybody is put down they are there from the opening line:
 * coming in later is something the writer says with `entersAt`.
 */
export function setMark(
  scene: SetScene,
  lines: readonly PageLine[],
  line: number,
  person: string,
  mark: SetMark | null,
): SetScene {
  if (!lines[line]) return scene;
  const known = scene.moments.some((moment) => moment.marks[person]);
  return changeAt(scene, lines, known || !mark ? line : 0, (moment) => ({
    ...moment,
    marks: { ...moment.marks, [person]: mark },
  }));
}

/** They come in at this sentence, and were not here before it. */
export function entersAt(
  scene: SetScene,
  lines: readonly PageLine[],
  line: number,
  person: string,
  mark: SetMark,
): SetScene {
  if (!lines[line]) return scene;
  const early = new Set(
    placedMoments(scene, lines)
      .filter((placed) => placed.line < line)
      .map((placed) => placed.moment.id),
  );
  const moments = scene.moments
    .map((moment) => {
      if (!early.has(moment.id) || !(person in moment.marks)) return moment;
      return { ...moment, marks: without(moment.marks, person) };
    })
    .filter(holds);
  return changeAt({ ...scene, moments }, lines, line, (moment) => ({
    ...moment,
    marks: { ...moment.marks, [person]: mark },
  }));
}

/** Forget what this sentence did to somebody, or everything about them. */
export function forgetMark(
  scene: SetScene,
  person: string,
  moment?: string,
): SetScene {
  return {
    ...scene,
    moments: scene.moments
      .map((entry) => {
        if ((moment && entry.id !== moment) || !(person in entry.marks))
          return entry;
        return { ...entry, marks: without(entry.marks, person) };
      })
      .filter(holds),
    updatedAt: Date.now(),
  };
}

export const setLeaf = (
  scene: SetScene,
  lines: readonly PageLine[],
  line: number,
  opening: string,
  leaf: Leaf,
): SetScene =>
  changeAt(scene, lines, line, (moment) => ({
    ...moment,
    leaves: { ...moment.leaves, [opening]: leaf },
  }));

export const setLamp = (
  scene: SetScene,
  lines: readonly PageLine[],
  line: number,
  lamp: string,
  lit: boolean,
): SetScene =>
  changeAt(scene, lines, line, (moment) => ({
    ...moment,
    lamps: { ...moment.lamps, [lamp]: lit },
  }));

/**
 * The hour, from this sentence on. As long as nothing before it has given one,
 * the scene opens at that hour too: what it had until then was only a guess.
 */
export function setClock(
  scene: SetScene,
  lines: readonly PageLine[],
  line: number,
  clock: number,
): SetScene {
  if (!lines[line]) return scene;
  const [first] = placedMoments(scene, lines).filter(
    (placed) => placed.line <= line && placed.moment.clock !== undefined,
  );
  const given =
    lines.slice(0, line).some(({ narration }) => hoursIn(narration).length) ||
    (first &&
      (first.line < line || (line > 0 && first.moment.clock !== scene.clock)));
  return changeAt(
    given ? scene : { ...scene, clock },
    lines,
    line,
    (moment) => ({ ...moment, clock }),
  );
}
