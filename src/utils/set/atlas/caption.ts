/**
 * The words that go out with a view to be painted. They are the writer's own:
 * the sentences of the scene that have nobody in them and nothing said aloud,
 * then what else is in view and how the light falls. A sentence with a person
 * in it stays at home.
 */
import { findMentions } from "../../story/names";
import { firstStop, onWall } from "../build";
import { contains, turnBetween } from "../geometry";
import { findWords } from "../page";
import { flameOf, footprint } from "../pieces";
import { capital, listed, the } from "../say";
import type { Now, Stage } from "../stage";
import { skyLight } from "../sun";
import { project, type Camera } from "../view";

/** More than this is a chapter, not a caption. */
export const MOST_WORDS = 2_000;
const ENOUGH = 900;

const SOMEBODY =
  /(?<![\p{L}’'])(?:I|me|my|mine|myself|we|us|our|ours|you|your|yours|he|him|his|himself|she|her|hers|herself|they|them|their|theirs|themselves|who|whom|whose|somebody|someone|everybody|everyone|anybody|anyone)(?!\p{L})/iu;

/** Doors and windows in the frame with nothing in front of a good part of them. */
function openingsIn(now: Now, camera: Camera): string[] {
  const { set } = now;
  return set.plan.openings.flatMap((opening) => {
    const foot = set.feet.get(opening.wall);
    if (!foot || opening.kind === "gap") return [];
    const mine = new Set([opening.id, opening.wall]);
    const shows = [-0.35, 0, 0.35].some((off) => {
      const at = {
        ...onWall(foot, opening.at + off * opening.width),
        z: (opening.sill + opening.head) / 2,
      };
      const p = project(camera, at);
      return (
        p.z > 0.2 &&
        p.x > 0 &&
        p.y > 0 &&
        p.x < camera.width &&
        p.y < camera.height &&
        !firstStop(set.solids, camera.at, at, mine)
      );
    });
    return shows ? [opening.id] : [];
  });
}

function lightIn(stage: Stage, now: Now, camera: Camera | null): string {
  const { set, sun } = now;
  const lit = set.plan.pieces
    .filter(
      (piece) =>
        (set.staging.lamps[piece.id] ?? piece.lit) && flameOf(piece) !== null,
    )
    .map((piece) => the(stage.called(piece.id)));
  const lamps = lit.length ? `, lit by ${listed([...new Set(lit)])}` : "";
  const sky = skyLight(sun.altitude);
  if (sky === "night") return `Night${lamps || ", with hardly any light"}.`;
  if (sky === "last light" || sky === "twilight")
    return `${now.clock < 12 * 60 ? "Before sunrise" : "After sunset"}, the sky still pale${lamps}.`;
  const off = camera ? turnBetween(camera.heading, now.toward) : 0;
  const side = !camera
    ? ""
    : Math.abs(off) < 45
      ? " from straight ahead"
      : Math.abs(off) > 135
        ? " from behind the viewer"
        : off > 0
          ? " from the right"
          : " from the left";
  return sky === "low sun"
    ? `Low sun${side}, with long shadows.`
    : camera
      ? `Daylight, the sun${side}.`
      : "Daylight.";
}

/** "the desk with the letter and the ledger, the stove" */
function inView(stage: Stage, now: Now, ids: readonly string[]): string {
  const { pieces } = now.set.plan;
  const called = (id: string) => the(stage.called(id));
  const shown = pieces.filter((piece) => ids.includes(piece.id));
  const under = new Map<string, string[]>();
  const small = new Set<string>();
  for (const piece of shown) {
    if (!piece.base) continue;
    const table = shown.find(
      (other) => !other.base && contains(footprint(other), piece.at),
    );
    if (!table) continue;
    small.add(piece.id);
    under.set(table.id, [...(under.get(table.id) ?? []), called(piece.id)]);
  }
  return listed([
    ...new Set(
      ids
        .filter((id) => !small.has(id))
        .map((id) =>
          under.has(id)
            ? `${called(id)} with ${listed(under.get(id)!)}`
            : called(id),
        ),
    ),
  ]);
}

/** For one view, or without one for the whole of the place. */
export function captionFor(
  stage: Stage,
  now: Now,
  shot: { camera: Camera; seen: readonly string[] } | null,
): string {
  const { lines, names, place, plan, scene } = stage;
  const persons = names.filter((name) => name.kind === "person");
  const walls = new Set(plan.walls.map((wall) => wall.id));
  const seen = shot
    ? [
        ...shot.seen.filter((id) => !walls.has(id)),
        ...openingsIn(now, shot.camera).filter((id) => !shot.seen.includes(id)),
      ]
    : [
        ...plan.pieces.map((piece) => piece.id),
        ...plan.openings
          .filter((opening) => opening.kind !== "gap")
          .map((opening) => opening.id),
      ];
  const things = [...plan.pieces, ...plan.openings].filter((thing) =>
    seen.includes(thing.id),
  );
  // Where the scene first says what each thing in view is.
  const telling = new Set(
    things.flatMap(({ words }) => {
      const found = words[0] && findWords(lines, words[0]);
      return found?.exact ? [found.line] : [];
    }),
  );
  let room = ENOUGH;
  const sentences = lines.flatMap((line) => {
    const text = line.text.trim();
    if (
      (line.n > now.line && !telling.has(line.n)) ||
      line.text !== line.narration ||
      !text ||
      text.length > room ||
      SOMEBODY.test(text) ||
      findMentions(text, persons).length
    )
      return [];
    room -= text.length;
    return [/[.!?…]$/u.test(text) ? text : `${text}.`];
  });
  const told = sentences.join(" ").toLocaleLowerCase();
  const rest = seen.filter((id) => {
    const thing = things.find((one) => one.id === id);
    return thing && !told.includes(thing.name.toLocaleLowerCase());
  });
  const state = place?.states.find(({ id }) => id === scene.stateId)?.name;
  const where = place?.name ? capital(the(place.name)) : "The place";
  const also = inView(stage, now, rest);
  return [
    `${where}${state ? `, ${state}` : ""}.`,
    ...sentences,
    also && `${sentences.length ? "Also in view" : "In view"}: ${also}.`,
    lightIn(stage, now, shot?.camera ?? null),
    "Nobody is there.",
  ]
    .filter(Boolean)
    .join(" ")
    .slice(0, MOST_WORDS);
}
