/** What a press in the room, the slip or the plan by the page does to a set. */
import type { StoryName } from "../story/names";
import { bearing } from "./geometry";
import type { SetDesk } from "./desk";
import {
  changeOpening,
  changePiece,
  layOut,
  roomyFor,
  setDown,
  spotOf,
} from "./edit";
import { hintsOf } from "./hints";
import {
  emptyPlan,
  newId,
  newPlace,
  removeFromPlan,
  WALL,
  withPlan,
  type PageWords,
  type Point,
  type SetMark,
  type SetOpening,
  type SetPerson,
  type SetPiece,
  type SetPlace,
  type SetPlan,
  type SetScene,
} from "./model";
import { wordsFor, type PageLine } from "./page";
import { newRoom } from "./model";
import { the } from "./say";
import { roomAt } from "./spots";
import type { Fix, Reading, Stage } from "./stage";
import {
  entersAt,
  forgetMark,
  setClock,
  setLamp,
  setLeaf,
  setMark,
} from "./staging";
import { onPlan, trayOf, type TrayItem } from "./tray";
import { roomSize, whereabouts } from "./where";

/** Put a changed plan back into the state this scene is played in. */
export function putPlan(
  desk: SetDesk,
  order: number,
  label: string,
  plan: SetPlan,
  run?: string,
): void {
  const stage = desk.stage(order);
  if (stage?.place && plan !== stage.plan)
    desk.commit(
      label,
      { places: [withPlan(stage.place, stage.scene.stateId, plan)] },
      run,
    );
}

export function putScene(
  desk: SetDesk,
  order: number,
  label: string,
  change: (scene: SetScene, lines: readonly PageLine[]) => SetScene,
  run?: string,
): void {
  const stage = desk.stage(order);
  if (stage)
    desk.commit(label, { scenes: [change(stage.scene, stage.lines)] }, run);
}

export function putPlace(
  desk: SetDesk,
  id: string,
  label: string,
  over: Partial<SetPlace>,
  run?: string,
): void {
  const place = desk.place(id);
  if (place)
    desk.commit(
      label,
      { places: [{ ...place, ...over, updatedAt: Date.now() }] },
      run,
    );
}

export function putPerson(
  desk: SetDesk,
  id: string,
  label: string,
  over: Partial<SetPerson>,
  run?: string,
): void {
  desk.commit(label, { people: [{ ...desk.person(id), ...over }] }, run);
}

export function putMark(
  desk: SetDesk,
  order: number,
  line: number,
  person: string,
  mark: SetMark | null,
  label = `Moved ${desk.stage(order)?.called(person) ?? "somebody"}`,
  run?: string,
): void {
  putScene(
    desk,
    order,
    label,
    (scene, lines) => setMark(scene, lines, line, person, mark),
    run,
  );
}

export const putPiece = (
  desk: SetDesk,
  order: number,
  id: string,
  over: Partial<SetPiece>,
  label: string,
  run?: string,
): void => {
  const plan = desk.stage(order)?.plan;
  if (plan) putPlan(desk, order, label, changePiece(plan, id, over), run);
};

export const putOpeningAs = (
  desk: SetDesk,
  order: number,
  id: string,
  over: Partial<SetOpening>,
  label: string,
  run?: string,
): void => {
  const plan = desk.stage(order)?.plan;
  if (plan) putPlan(desk, order, label, changeOpening(plan, id, over), run);
};

/** Do to the staging what a reading suggested, from this sentence on. */
export function applyFix(
  desk: SetDesk,
  order: number,
  line: number,
  fix: Fix,
): void {
  putScene(desk, order, fix.label, (scene, lines) =>
    fix.do === "mark"
      ? setMark(scene, lines, line, fix.person, fix.mark)
      : fix.do === "leaf"
        ? setLeaf(scene, lines, line, fix.id, fix.leaf)
        : setClock(scene, lines, line, fix.clock),
  );
}

/** Looked at, and nothing is wrong: not to be asked again. */
export function leave(
  desk: SetDesk,
  order: number,
  key: string,
  label = "Left the words as they are",
): void {
  putScene(desk, order, label, (scene) => ({
    ...scene,
    left: [...new Set([...scene.left, key])],
  }));
}

export function setLight(
  desk: SetDesk,
  order: number,
  line: number,
  id: string,
  lit: boolean,
): void {
  putScene(desk, order, lit ? "Lit it" : "Put it out", (scene, lines) =>
    setLamp(scene, lines, line, id, lit),
  );
}

/* ── Places ─────────────────────────────────────────────────────── */

export type Shape = "room" | "ground";

/** The place this scene is headed by or names, to call a new plan by. */
export function likelyPlace(
  stage: Stage,
  heading?: string,
): { name: string; nameId?: string; shape: Shape } | null {
  const said = whereabouts(
    stage.lines.map((line) => line.text),
    heading,
  );
  const named = trayOf(stage.lines, stage.names).find(
    (item) => item.kind === "place",
  );
  if (!named) return said;
  return {
    name: named.name,
    ...(named.nameId ? { nameId: named.nameId } : {}),
    shape: whereabouts([], named.name)?.shape ?? said?.shape ?? "room",
  };
}

/** A new plan for this scene: four walls to push about, or open ground. */
export function startPlace(
  desk: SetDesk,
  order: number,
  name: string,
  shape: Shape,
  nameId?: string,
): SetPlace | null {
  const scene = desk.scene(order);
  if (!scene) return null;
  const known =
    nameId ??
    desk.names.find((entry) => entry.kind === "place" && entry.name === name)
      ?.id;
  const before = desk.state.places[desk.state.places.length - 1];
  const place: SetPlace = {
    ...newPlace(name),
    base:
      shape === "room"
        ? {
            ...emptyPlan(WALL.height),
            walls: newRoom({ x: 0, y: 0 }, roomSize(name)),
          }
        : emptyPlan(null),
    // Most stories stay in one part of the world.
    ...(before ? { sky: before.sky } : {}),
    ...(known ? { nameId: known } : {}),
  };
  desk.commit(`Began a plan of ${the(name)}`, {
    places: [place],
    scenes: [
      { ...scene, placeId: place.id, stateId: null, updatedAt: Date.now() },
    ],
  });
  if (!known)
    void desk
      .addName("place", name)
      .then((id) => desk.annotate(place.id, id))
      .catch(() => {});
  return place;
}

export function goToPlace(
  desk: SetDesk,
  order: number,
  placeId: string | null,
  stateId: string | null = null,
): void {
  const place = desk.place(placeId);
  putScene(
    desk,
    order,
    place ? `Set it in ${the(place.name)}` : "Took it off the plan",
    (scene) => ({
      ...scene,
      placeId,
      stateId,
      updatedAt: Date.now(),
    }),
  );
}

/** The same place at another time. It starts as the state in front of the writer. */
export function addState(desk: SetDesk, order: number, name: string): void {
  const stage = desk.stage(order);
  if (!stage?.place) return;
  const state = {
    id: newId("state"),
    name,
    change: { gone: [], walls: [], openings: [], pieces: [] },
  };
  const { states } = stage.place;
  const at = states.findIndex((entry) => entry.id === stage.scene.stateId) + 1;
  desk.commit(`Added “${name}”`, {
    places: [
      {
        ...stage.place,
        states: [...states.slice(0, at), state, ...states.slice(at)],
        updatedAt: Date.now(),
      },
    ],
    scenes: [{ ...stage.scene, stateId: state.id, updatedAt: Date.now() }],
  });
}

/** Take a place away, and every scene off it. The scenes keep their marks. */
export function removePlace(desk: SetDesk, id: string): void {
  const place = desk.place(id);
  if (!place) return;
  desk.commit(`Threw away the plan of ${the(place.name)}`, {
    gone: [
      id,
      ...desk.state.ways
        .filter((way) => way.from === id || way.to === id)
        .map((way) => way.id),
    ],
    scenes: desk.state.scenes
      .filter((scene) => scene.placeId === id)
      .map((scene) => ({
        ...scene,
        placeId: null,
        stateId: null,
        updatedAt: Date.now(),
      })),
  });
}

/* ── The tray ───────────────────────────────────────────────────── */

export const trayKey = (item: Pick<TrayItem, "key">): string =>
  `tray|${item.key}`;

/** What the page mentions and the plan does not have yet. */
export function waiting(stage: Stage): TrayItem[] {
  const staged = new Set(
    stage.scene.moments.flatMap((moment) => Object.keys(moment.marks)),
  );
  const left = new Set(stage.scene.left);
  return trayOf(stage.lines, stage.names).filter(
    (item) =>
      item.kind !== "place" &&
      !left.has(trayKey(item)) &&
      !(item.kind === "person"
        ? staged.has(item.nameId!)
        : onPlan(stage.plan, item).length),
  );
}

export const wordsOfItem = (
  stage: Stage,
  item: Pick<TrayItem, "mentions">,
): PageWords[] =>
  item.mentions
    .slice(0, 3)
    .map(({ line, from, to }) =>
      wordsFor(stage.scene.folioId, stage.lines[line], from, to),
    );

/** Where the words put things, and what those things are called on this plan. */
function wordsPut(stage: Stage) {
  const items = trayOf(stage.lines, stage.names);
  const byKey = new Map(items.map((item) => [item.key, item]));
  return {
    hints: hintsOf(items, stage.lines),
    known: (key: string) => {
      const item = byKey.get(key);
      return item && onPlan(stage.plan, item)[0];
    },
  };
}

/** Where the words put somebody: at this sentence, before it, or failing that after. */
export function likelyMark(
  stage: Stage,
  person: string,
  line: number,
): { line: number; mark: SetMark } | null {
  const before = Array.from({ length: line + 1 }, (_, i) => line - i);
  const after = stage.lines.map((_, n) => n).slice(line + 1);
  for (const n of [...before, ...after])
    for (const reading of stage.readings(n))
      for (const fix of reading.fixes)
        if (fix.do === "mark" && fix.person === person)
          return { line: Math.min(n, line), mark: fix.mark };
  return null;
}

/** Somebody on the plan, where the words have them or somewhere free. */
export function putPersonLikely(
  desk: SetDesk,
  order: number,
  line: number,
  person: string,
  run?: string,
): void {
  const stage = desk.stage(order);
  if (!stage) return;
  const likely = likelyMark(stage, person, line);
  if (likely)
    putMark(
      desk,
      order,
      likely.line,
      person,
      likely.mark,
      `Put ${stage.called(person)} on a mark`,
      run,
    );
  else putPersonDown(desk, order, line, person, undefined, undefined, run);
}

/** Put one thing from the tray on the plan. Gives back what it is called there. */
export function putDown(
  desk: SetDesk,
  order: number,
  item: Pick<TrayItem, "kind" | "name" | "count" | "mentions"> & {
    key?: string;
  },
  at?: Point,
): string | null {
  const stage = desk.stage(order);
  if (!stage) return null;
  const { hints, known } = wordsPut(stage);
  const set = setDown(
    stage.plan,
    item,
    wordsOfItem(stage, item),
    at,
    at ? undefined : spotOf(stage.plan, hints.get(item.key ?? ""), known),
  );
  if (!set) return null;
  putPlan(desk, order, `Set down ${the(item.name)}`, set.plan);
  return set.id;
}

/** Everything the page mentions, and everybody the story knows, in one step. */
export function putAllDown(desk: SetDesk, order: number, line = 0): void {
  const stage = desk.stage(order);
  if (!stage?.place) return;
  const run = newId("all");
  const [people, items] = [true, false].map((is) =>
    waiting(stage).filter((item) => (item.kind === "person") === is),
  );
  const { hints, known } = wordsPut(stage);
  putPlan(
    desk,
    order,
    "Set everything down",
    layOut(
      roomyFor(stage.plan, items),
      items,
      (item) => wordsOfItem(stage, item),
      hints,
      known,
    ),
    run,
  );
  for (const { nameId } of people)
    if (nameId) putPersonLikely(desk, order, line, nameId, run);
  if (people.length) followPage(desk, order, run);
}

/** Where one sentence has people that the plan does not. */
const notThere = (stage: Stage, line: number): Reading[] =>
  stage
    .readings(line)
    .filter(
      (reading) =>
        reading.kind === "at" &&
        reading.agrees !== true &&
        !stage.scene.left.includes(reading.key) &&
        reading.fixes.some((fix) => fix.do === "mark"),
    );

export const unfollowed = (stage: Stage): Reading[] =>
  stage.lines.flatMap((_, n) => notThere(stage, n));

/** Walk everybody through the scene as its sentences have them, in one step. */
export function followPage(
  desk: SetDesk,
  order: number,
  run = newId("follow"),
): void {
  const lines = desk.stage(order)?.lines.length ?? 0;
  for (let n = 0; n < lines; n++)
    // Each sentence as it stands once the ones before it have been followed.
    for (let again = 0; again < 6; again++) {
      const fix = notThere(desk.stage(order)!, n)[0]?.fixes.find(
        (each) => each.do === "mark",
      );
      if (fix?.do !== "mark") break;
      putMark(
        desk,
        order,
        n,
        fix.person,
        fix.mark,
        "Put everybody where the page has them",
        run,
      );
    }
}

/** Somewhere free to stand, near the middle and out of everybody's way. */
export function freeSpot(stage: Stage, line: number): Point {
  const { set } = stage.at(line);
  const middle = { x: 0, y: 0 };
  const points = stage.plan.walls.flatMap((wall) => [wall.a, wall.b]);
  if (points.length) {
    middle.x =
      (Math.min(...points.map((p) => p.x)) +
        Math.max(...points.map((p) => p.x))) /
      2;
    middle.y =
      (Math.min(...points.map((p) => p.y)) +
        Math.max(...points.map((p) => p.y))) /
      2;
  }
  for (let ring = 0; ring < 16; ring++)
    for (let k = 0; k < Math.max(1, ring * 6); k++) {
      const angle = (k * 2 * Math.PI) / Math.max(1, ring * 6);
      const at = {
        x: Math.round((middle.x + Math.sin(angle) * ring * 0.4) * 20) / 20,
        y: Math.round((middle.y - Math.cos(angle) * ring * 0.4) * 20) / 20,
      };
      if ((points.length < 3 || set.indoors(at)) && roomAt(set, at, new Set()))
        return at;
    }
  return middle;
}

/** Give somebody a mark, looking at whoever is already there. */
export function putPersonDown(
  desk: SetDesk,
  order: number,
  line: number,
  person: string,
  at?: Point,
  facing?: number,
  run?: string,
): void {
  const stage = desk.stage(order);
  if (!stage) return;
  const spot = at ?? freeSpot(stage, line);
  const [other] = [...stage.at(line).set.bodies.values()].filter(
    (body) => body.id !== person,
  );
  putMark(
    desk,
    order,
    line,
    person,
    {
      at: spot,
      facing:
        facing ?? (other ? Math.round(bearing(spot, other.at)) % 360 : 180),
      pose: "standing",
    },
    `Put ${stage.called(person)} on a mark`,
    run,
  );
}

/** They come in with this sentence, or go out with it. */
export function comesIn(
  desk: SetDesk,
  order: number,
  line: number,
  person: string,
): void {
  const stage = desk.stage(order);
  const mark = stage?.at(line).staging.marks[person];
  if (stage && mark)
    putScene(
      desk,
      order,
      `${stage.called(person)} comes in here`,
      (scene, lines) => entersAt(scene, lines, line, person, mark),
    );
}

export function goesOut(
  desk: SetDesk,
  order: number,
  line: number,
  person: string,
): void {
  putMark(
    desk,
    order,
    line,
    person,
    null,
    `${desk.stage(order)?.called(person)} goes out here`,
  );
}

/** Off the plan: a thing altogether, a person from every sentence. */
export function takeAway(desk: SetDesk, order: number, id: string): void {
  const stage = desk.stage(order);
  if (!stage) return;
  if (stage.scene.moments.some((moment) => id in moment.marks))
    putScene(desk, order, `Took ${stage.called(id)} off the plan`, (scene) =>
      forgetMark(scene, id),
    );
  else
    putPlan(
      desk,
      order,
      `Took ${stage.called(id)} away`,
      removeFromPlan(stage.plan, id),
    );
}

/** Which entry in the shared list a person, a place or a thing is. */
export const nameOf = (
  names: readonly StoryName[],
  id: string,
): StoryName | undefined => names.find((name) => name.id === id);
