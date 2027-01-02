/**
 * What the set can tell the rest of Twyne.
 *
 * For the story wall and anything else that wants to know who could see whom,
 * who was in earshot, or whether somebody had time to get from one place to
 * another. Reading only: nothing here changes a plan, and it needs no room,
 * no network and no model.
 *
 *   const set = await readSet(folioId, doc);
 *   const scene = set.sceneAt(caret);
 *   scene?.seeing()            // everybody's sight of everybody else, there
 *   set.between(quay, kitchen) // { minutes: 9, from: "ground" }
 *
 * People and places are the ids in the shared list of names. A place that has
 * a plan but no entry in that list goes by its plan's own id. Whatever cannot
 * be told is null: no plan, no mark, no way between them.
 */
import type { Node as PmNode } from "@tiptap/pm/model";
import { loadHouseState } from "../house-store";
import { loadStoryNames, type StoryName } from "../story/names";
import { distance } from "./geometry";
import { hears, type Heard, type Voice } from "./hear";
import type { SetPlace } from "./model";
import { matchScenes, pageScenes, placeOnPage, type PageScene } from "./page";
import { settleSets } from "./settle";
import { look, type Look } from "./sight";
import { contradictions, openStage, type Stage } from "./stage";
import {
  loadState,
  onThisDevice,
  type SetState,
  type SetStorage,
} from "./store";
import { PACE, route, walkSeconds, type Pace } from "./walk";

export interface SeenAt {
  viewer: string;
  target: string;
  clear: Look["clear"];
  /** In a mirror only. */
  mirrored: boolean;
  /** Without turning round. */
  ahead: boolean;
  metres: number;
  /** What is in the way, by its name on the plan. */
  behind: string | null;
}

export interface HeardAt {
  speaker: string;
  listener: string;
  heard: Heard;
  metres: number;
}

export interface SceneRead {
  id: string;
  folioId: string;
  order: number;
  heading?: string;
  /** ProseMirror positions of the stretch it covers. */
  from: number;
  to: number;
  place: string | null;
  /** The scene's day, and the clock at the sentence asked about. */
  day: { month: number; day: number; year?: number };
  clock: number;
  /** On stage at the sentence asked about. */
  here: string[];
  seeing: () => SeenAt[];
  hearing: (voice?: Voice) => HeardAt[];
  /** Seconds for somebody on stage to reach somebody else on stage. */
  reaching: (from: string, to: string, pace?: Pace) => number | null;
  /** What this scene says that its plan does not bear out, and is not left. */
  disagreements: () => {
    from: number;
    to: number;
    page: string;
    plan: string;
  }[];
}

export interface Way {
  minutes: number;
  metres: number | null;
  /** Said by the writer, or worked out from where the two places stand. */
  from: "way" | "ground";
}

export interface SetRead {
  places: { id: string; plan: string; name: string; states: string[] }[];
  scenes: () => SceneRead[];
  sceneAt: (position: number) => SceneRead | null;
  between: (from: string, to: string, pace?: Pace) => Way | null;
}

/** Streets are not straight lines. */
const ROUNDABOUT = 1.25;

export function readFrom(
  folioId: string,
  doc: PmNode,
  state: SetState,
  names: readonly StoryName[],
): SetRead {
  const pages = pageScenes(doc);
  const { byOrder } = matchScenes(pages, state.scenes);
  const people = Object.fromEntries(
    state.people.map((person) => [person.id, person]),
  );
  const called = (place: SetPlace) => place.nameId ?? place.id;
  const known = (id: string) =>
    state.places.find((place) => place.nameId === id || place.id === id) ??
    null;

  const stages = new Map<number, Stage>();
  const stageOf = (page: PageScene): Stage | null => {
    const scene = byOrder.get(page.order);
    if (!scene) return null;
    let stage = stages.get(page.order);
    if (!stage)
      stages.set(
        page.order,
        (stage = openStage({
          scene,
          place:
            state.places.find((place) => place.id === scene.placeId) ?? null,
          lines: page.lines,
          names,
          people,
        })),
      );
    return stage;
  };

  const read = (page: PageScene, line: number): SceneRead | null => {
    const stage = stageOf(page);
    if (!stage) return null;
    const { scene, place } = stage;
    const now = stage.at(line);
    const here = [...now.set.bodies.keys()];
    const pairs = here.flatMap((a) =>
      here.filter((b) => b !== a).map((b) => [a, b] as const),
    );
    return {
      id: scene.id,
      folioId,
      order: page.order,
      ...(page.heading ? { heading: page.heading } : {}),
      from: page.from,
      to: page.to,
      place: place && called(place),
      day: scene.day,
      clock: now.clock,
      here,
      seeing: () =>
        pairs.flatMap(([viewer, target]) => {
          const seen = look(now.set, viewer, target);
          return seen
            ? [
                {
                  viewer,
                  target,
                  clear: seen.clear,
                  mirrored: !!seen.mirror,
                  ahead: seen.field !== "behind",
                  metres: seen.metres,
                  behind: seen.stop ? stage.called(seen.stop.id) : null,
                },
              ]
            : [];
        }),
      hearing: (voice = "talk") =>
        pairs.map(([speaker, listener]) => {
          const [from, to] = [
            now.set.bodies.get(speaker)!.at,
            now.set.bodies.get(listener)!.at,
          ];
          return {
            speaker,
            listener,
            heard: hears(now.set, from, to, voice, scene.noise).heard,
            metres: distance(from, to),
          };
        }),
      reaching: (from, to, pace = "walk") => {
        const [a, b] = [now.set.bodies.get(from), now.set.bodies.get(to)];
        const way = a && b ? route(now.set, a.at, b.at) : null;
        return way && walkSeconds(way, pace);
      },
      disagreements: () =>
        contradictions(stage).map((reading) => {
          const at = stage.lines[reading.line];
          return {
            from: at.from,
            to: at.to,
            page: reading.page,
            plan: reading.plan,
          };
        }),
    };
  };

  return {
    places: state.places.map((place) => ({
      id: called(place),
      plan: place.id,
      name: place.name,
      states: place.states.map((entry) => entry.name),
    })),
    scenes: () =>
      pages.flatMap((page) => read(page, page.lines.length - 1) ?? []),
    sceneAt: (position) => {
      const at = placeOnPage(pages, position);
      return at && read(at.scene, at.line.n);
    },
    between: (from, to, pace = "walk") => {
      const [a, b] = [known(from), known(to)];
      if (!a || !b) return null;
      if (a === b) return { minutes: 0, metres: 0, from: "ground" };
      const way = state.ways.find(
        (entry) =>
          (entry.from === a.id && entry.to === b.id) ||
          (entry.from === b.id && entry.to === a.id),
      );
      const minutes = (metres: number) => metres / PACE[pace] / 60;
      if (way?.minutes !== undefined)
        return {
          minutes: way.minutes,
          metres: way.metres ?? null,
          from: "way",
        };
      if (way?.metres !== undefined)
        return {
          minutes: minutes(way.metres),
          metres: way.metres,
          from: "way",
        };
      if (!a.ground || !b.ground) return null;
      const metres = distance(a.ground, b.ground) * ROUNDABOUT;
      return { minutes: minutes(metres), metres, from: "ground" };
    },
  };
}

export async function readSet(
  folioId: string,
  doc: PmNode,
  storage: SetStorage = onThisDevice,
): Promise<SetRead> {
  const scope = await settleSets(await loadHouseState(), folioId, storage);
  const [state, names] = await Promise.all([
    loadState(scope, folioId, storage),
    loadStoryNames(scope),
  ]);
  return readFrom(folioId, doc, state, names);
}
