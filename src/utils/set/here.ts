/** What is true from where somebody stands: what they see, who hears them, the light. */
import { bearing, contains, distance } from "./geometry";
import type { BodyPart } from "./build";
import { hears, type Voice } from "./hear";
import { againstLight, sunOn } from "./light";
import type { Pronoun, SetPlan } from "./model";
import { footprint, KINDS } from "./pieces";
import { capital, lasting, listed, measure, steps, the } from "./say";
import { lampsOn, look, nearestView, type Look } from "./sight";
import { middleOf } from "./build";
import type { Now, Stage } from "./stage";
import { routeTo, stepsIn, walkSeconds } from "./walk";

export interface Seen {
  id: string;
  name: string;
  person: boolean;
  /** Anything short of the whole of it in plain sight. */
  note?: string;
  /** Small things lying on it. */
  with?: Seen[];
}

export interface FromHere {
  who: string;
  /** Without turning round. */
  ahead: Seen[];
  behind: Seen[];
  hidden: Seen[];
  /** The quietest voice of theirs that each other person would follow. */
  heard: { voice: Voice | null; ids: string[] }[];
  light: string[];
}

const FORMS: Record<Pronoun, [string, string, string]> = {
  she: ["she", "her", "her"],
  he: ["he", "him", "his"],
  they: ["they", "them", "their"],
  it: ["it", "it", "its"],
  I: ["I", "me", "my"],
};

/** How a person is spoken of: she, her, her. Their name when nobody has said. */
export function wordsOf(
  stage: Stage,
  id: string,
): { subject: string; object: string; own: string } {
  const says = stage.says.get(id);
  if (says) {
    const [subject, object, own] = FORMS[says];
    return { subject, object, own };
  }
  const name = stage.called(id);
  return { subject: name, object: name, own: `${name}’s` };
}

const PART: Record<BodyPart, string> = {
  head: "head",
  chest: "shoulders",
  hands: "hands",
  legs: "legs",
};

function noteOn(stage: Stage, seen: Look): string | undefined {
  if (seen.mirror) return `in ${stage.called(seen.mirror.id)}`;
  const by = seen.stop && the(stage.called(seen.stop.id));
  if (seen.clear === "none") return by ? `behind ${by}` : undefined;
  if (seen.clear === "all") return undefined;
  // A ledger hides nothing worth saying of the desk it lies on.
  const small = stage.plan.pieces.some(
    (piece) => piece.id === seen.stop?.id && KINDS[piece.kind].small,
  );
  if (small && !seen.shows.length) return undefined;
  if (seen.shows.length && seen.shows.length < 4)
    return `only the ${listed(seen.shows.map((part) => PART[part]))}${by ? `, past ${by}` : ""}`;
  return by ? `partly behind ${by}` : undefined;
}

/** Everything on a plan with a name worth looking for. */
const things = (plan: SetPlan): string[] => [
  ...plan.pieces
    .filter((piece) => !KINDS[piece.kind].flat)
    .map((piece) => piece.id),
  ...plan.openings
    .filter((opening) => opening.kind !== "gap")
    .map((opening) => opening.id),
];

const VOICES: Voice[] = ["whisper", "talk", "raised", "shout"];

export function fromHere(stage: Stage, now: Now, who: string): FromHere | null {
  const { set } = now;
  const body = set.bodies.get(who);
  if (!body) return null;
  const others = [...set.bodies.keys()].filter((id) => id !== who);
  const out: FromHere = {
    who,
    ahead: [],
    behind: [],
    hidden: [],
    heard: [],
    light: [],
  };
  const away = (id: string) => distance(body.at, middleOf(set, id) ?? body.at);
  const names = new Map<string, number>();
  const all = [
    ...others,
    ...things(set.plan).sort((p, q) => away(p) - away(q)),
  ];
  for (const id of all)
    names.set(stage.called(id), (names.get(stage.called(id)) ?? 0) + 1);
  const said = new Set<string>();
  for (const id of all) {
    const seen = look(set, who, id);
    if (!seen) continue;
    const name = stage.called(id);
    // Six chairs are said once, by the nearest.
    if (said.has(name) && (names.get(name) ?? 0) > 1) continue;
    said.add(name);
    const note = noteOn(stage, seen);
    const entry: Seen = {
      id,
      name,
      person: set.bodies.has(id),
      ...(note ? { note } : {}),
    };
    (seen.clear === "none" && !seen.mirror
      ? out.hidden
      : seen.field === "behind"
        ? out.behind
        : out.ahead
    ).push(entry);
  }
  const reached = new Map<Voice | null, string[]>();
  for (const id of others) {
    const ear = set.bodies.get(id)!.at;
    const voice =
      VOICES.find(
        (each) =>
          hears(set, body.at, ear, each, stage.scene.noise).heard === "words",
      ) ?? null;
    reached.set(voice, [...(reached.get(voice) ?? []), id]);
  }
  for (const list of [out.ahead, out.behind, out.hidden]) {
    const lying = (item: Seen) => {
      const piece = set.plan.pieces.find((one) => one.id === item.id);
      return piece?.base
        ? list.find((under) => {
            const table = set.plan.pieces.find((one) => one.id === under.id);
            return (
              !!table && !table.base && contains(footprint(table), piece.at)
            );
          })
        : undefined;
    };
    for (const item of [...list]) {
      const under = lying(item);
      if (!under) continue;
      (under.with ??= []).push(item);
      list.splice(list.indexOf(item), 1);
    }
  }
  out.heard = [...VOICES, null].flatMap((voice) => {
    const ids = reached.get(voice);
    return ids ? [{ voice, ids }] : [];
  });
  out.light = lightOn(stage, now, who);
  return out;
}

function lightOn(stage: Stage, now: Now, who: string): string[] {
  const { set } = now;
  const { object, own } = wordsOf(stage, who);
  const out: string[] = [];
  const sun = sunOn(set, who, now.toward, now.sun.altitude);
  if (sun)
    out.push(
      {
        "in their eyes": `The sun is in ${own} eyes`,
        "on their face": `The sun is on ${own} face`,
        "from the left": `The sun comes from ${own} left`,
        "from the right": `The sun comes from ${own} right`,
        "behind them": `The sun is behind ${object}`,
      }[sun],
    );
  const lamps = lampsOn(set, who);
  if (lamps.length && (!sun || now.sun.altitude < 6))
    out.push(
      `${capital(listed(lamps.map((id) => the(stage.called(id)))))} ${lamps.length > 1 ? "light" : "lights"} ${object}`,
    );
  for (const other of set.bodies.keys()) {
    if (other === who) continue;
    const seen = look(set, who, other);
    if (!seen || seen.clear === "none" || seen.field === "behind") continue;
    const against = againstLight(set, who, other, now.toward, now.sun);
    if (against)
      out.push(
        `${stage.called(other)} is against ${against === "sun" ? "the sun" : the(stage.called(against))}: a shape, not a face`,
      );
  }
  if (!out.length && now.sun.altitude < -6 && !lamps.length)
    out.push(`No light reaches ${object}`);
  return out;
}

export interface About {
  id: string;
  name: string;
  /** Where it is and whether it shows. */
  sight: string;
  /** How far on foot. */
  walk: string | null;
  /** The nearest spot with a clear view, when there is none from here. */
  step: number | null;
  look: Look;
}

const SIDE = {
  ahead: "in front of",
  left: "left",
  right: "right",
  behind: "behind",
} as const;

/** One thing or person, from here: how it is seen, how far, how long to walk. */
export function about(
  stage: Stage,
  now: Now,
  who: string,
  id: string,
  settled = true,
): About | null {
  const { set } = now;
  const body = set.bodies.get(who);
  const seen = who === id ? null : look(set, who, id);
  if (!body || !seen) return null;
  const { object, own } = wordsOf(stage, who);
  const far = measure(seen.metres, stage.units);
  const side =
    seen.side === "left" || seen.side === "right"
      ? `to ${own} ${seen.side}`
      : `${SIDE[seen.side]} ${object}`;
  const note = noteOn(stage, seen);
  const sight =
    seen.clear === "none" && !seen.mirror
      ? `Out of sight, ${note ?? "with something in the way"}. ${capital(far)} ${side}`
      : `${capital(far)} ${side}, ${note ?? "in plain sight"}`;
  const way = routeTo(set, body.at, id);
  const tall = stage.people[who]?.height ?? 1.7;
  const count = way ? stepsIn(way.metres, tall) : 0;
  const doors = way?.doors.map((door) => the(stage.called(door))) ?? [];
  return {
    id,
    name: stage.called(id),
    sight,
    walk: !way
      ? `There is no way through to ${stage.called(id)}`
      : count < 1
        ? "Within reach"
        : `${capital(steps(count))}, ${lasting(walkSeconds(way))} at a walk${doors.length ? `, through ${listed(doors)}` : ""}`,
    // A search in every direction: not while something is still in the hand.
    step:
      settled && seen.clear === "none"
        ? (nearestView(set, who, id)?.metres ?? null)
        : null,
    look: seen,
  };
}

/** Which way to turn to face something, for a mark. */
export function facingTo(now: Now, who: string, id: string): number | null {
  const from = now.set.bodies.get(who)?.at;
  const to = middleOf(now.set, id);
  return from && to ? Math.round(bearing(from, to)) % 360 : null;
}
