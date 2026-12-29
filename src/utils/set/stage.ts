/**
 * One scene, opened: the plan, the people and the hour at every sentence, and
 * what each sentence says set beside what the plan says.
 */
import { bearing, distance, gapTo, turnBetween } from "./geometry";
import {
  buildSet,
  firstStop,
  onWall,
  type BuiltSet,
  type Place3,
  type Stop,
} from "./build";
import {
  claimsIn,
  hoursIn,
  saysOnPage,
  type Claim,
  type PageHour,
  type Ref,
} from "./claims";
import { hears, type Earshot } from "./hear";
import { sunHeading, sunlit, sunOn } from "./light";
import {
  emptyPlan,
  planIn,
  type Leaf,
  type Point,
  type Pronoun,
  type SetMark,
  type SetPerson,
  type SetPlace,
  type SetPlan,
  type SetScene,
} from "./model";
import type { PageLine } from "./page";
import { footprint } from "./pieces";
import { capital, hour, listed, measure, steps, the, type Units } from "./say";
import { look, nearestView, type Look } from "./sight";
import { gapBetween, markBy } from "./spots";
import { placedMoments, stagingAt, type SceneNow } from "./staging";
import { compass, daylight, sunAt, type Sun } from "./sun";
import { routeTo, moveBetween, stepsIn, type Route } from "./walk";
import { findMentions, type StoryName } from "../story/names";

export type Fix =
  | { do: "mark"; label: string; person: string; mark: SetMark }
  | { do: "leaf"; label: string; id: string; leaf: Leaf }
  | { do: "clock"; label: string; clock: number };

const goes = (claim: Claim): number =>
  Number(claim.kind === "at" && claim.moves);

export interface Reading {
  /** Stays the same until the words change, so leaving it is remembered. */
  key: string;
  kind: Claim["kind"];
  line: number;
  /** The words it was read from, within the sentence. */
  from: number;
  to: number;
  /** False when the plan says otherwise, null when it cannot say. */
  agrees: boolean | null;
  /** What the page says and what the plan says, side by side. */
  page: string;
  plan: string;
  who?: string;
  what?: string;
  /** To draw on the plan: the line of sight or of a voice, and what stops it. */
  line3?: { from: Place3; to: Place3; stop: Stop | null };
  way?: Route;
  fixes: Fix[];
  /** Nobody here is known to be called this yet. */
  asks?: { says: Pronoun; of: string[] };
}

export interface Now extends SceneNow {
  line: number;
  set: BuiltSet;
  clock: number;
  sun: Sun;
  /** Where the sun is, as a heading on the sheet. */
  toward: number;
}

export interface StageInput {
  scene: SetScene;
  place: SetPlace | null;
  lines: readonly PageLine[];
  names: readonly StoryName[];
  people: Readonly<Record<string, SetPerson>>;
  units?: Units;
}

export interface Stage extends StageInput {
  plan: SetPlan;
  says: ReadonlyMap<string, Pronoun>;
  /** Everybody staged or named in the scene. */
  cast: string[];
  units: Units;
  at: (line: number) => Now;
  readings: (line: number) => Reading[];
  called: (id: string) => string;
}

export function openStage(input: StageInput): Stage {
  const { scene, place, lines, names, people } = input;
  const plan = place ? planIn(place, scene.stateId) : emptyPlan();
  const says = new Map(saysOnPage(lines, names));
  for (const person of Object.values(people))
    if (person.says) says.set(person.id, person.says);
  const persons = names.filter((name) => name.kind === "person");
  const cast = [
    ...new Set([
      ...scene.moments.flatMap((moment) => Object.keys(moment.marks)),
      ...lines.flatMap((line) =>
        findMentions(line.text, persons).map(({ id }) => id),
      ),
      ...persons
        .filter((name) => says.get(name.id) === "I")
        .map((name) => name.id),
    ]),
  ].filter((id) => persons.some((name) => name.id === id));
  const changes = placedMoments(scene, lines).map((placed) => placed.line);
  const sets = new Map<number, BuiltSet>();
  const read = new Map<number, Reading[]>();
  const stage: Stage = {
    ...input,
    plan,
    says,
    cast,
    units: input.units ?? "metres",
    at(line) {
      const now = stagingAt(scene, lines, line);
      // Nothing changes between moments, so neither does what is built.
      const since = changes.filter((at) => at <= line).length;
      let set = sets.get(since);
      if (!set) sets.set(since, (set = buildSet(plan, now.staging, people)));
      const sky = place?.sky ?? { latitude: 51.5 };
      const sun = sunAt(sky, scene.day, now.staging.clock);
      return {
        ...now,
        line,
        set,
        clock: now.staging.clock,
        sun,
        toward: sunHeading({ north: place?.north ?? 0 }, sun),
      };
    },
    readings(line) {
      let known = read.get(line);
      if (!known)
        read.set(
          line,
          (known = claimsIn(lines, line, {
            names,
            says,
            people: new Set(cast),
            plan,
          })
            // Where somebody has gone decides what they can see from there.
            .sort((p, q) => goes(q) - goes(p) || p.from - q.from)
            .flatMap((claim) => check(stage, claim) ?? [])),
        );
      return known;
    },
    called(id) {
      const name = names.find((entry) => entry.id === id);
      if (name) return name.name;
      const thing = [...plan.pieces, ...plan.openings].find(
        (item) => item.id === id,
      );
      return thing
        ? the(thing.name)
        : plan.walls.some((wall) => wall.id === id)
          ? "the wall"
          : "something";
    },
  };
  return stage;
}

/** Something held in the hand and not yet put down. */
export interface Trial {
  plan?: SetPlan;
  marks?: Record<string, SetMark>;
  clock?: number;
}

/** The same moment, with what is being tried in it. */
export function tried(
  stage: Stage,
  now: Now,
  trial: Trial | null | undefined,
): Now {
  if (!trial) return now;
  const staging = {
    ...now.staging,
    marks: { ...now.staging.marks, ...trial.marks },
    clock: trial.clock ?? now.clock,
  };
  const sun =
    trial.clock === undefined
      ? now.sun
      : sunAt(
          stage.place?.sky ?? { latitude: 51.5 },
          stage.scene.day,
          trial.clock,
        );
  return {
    ...now,
    staging,
    set:
      trial.plan || trial.marks
        ? buildSet(trial.plan ?? stage.plan, staging, stage.people)
        : now.set,
    clock: staging.clock,
    sun,
    toward: sunHeading({ north: stage.place?.north ?? 0 }, sun),
  };
}

/** What the page and the plan disagree about, unless the writer has let it be. */
export function contradictions(stage: Stage, line?: number): Reading[] {
  const left = new Set(stage.scene.left);
  const which = line === undefined ? stage.lines.map((_, n) => n) : [line];
  return which
    .flatMap((n) => stage.readings(n))
    .filter((reading) => reading.agrees === false && !left.has(reading.key));
}

/* ── Said and so ────────────────────────────────────────────────── */

const PART: Record<string, string> = {
  head: "face",
  hands: "hands",
  chest: "body",
  legs: "feet",
};

export function sunSaid(stage: Stage, now: Now): string {
  const clock = hour(now.clock);
  if (now.sun.altitude > -0.833)
    return `At ${clock} the sun is ${Math.max(0, Math.round(now.sun.altitude))}° up in the ${compass(now.sun.azimuth)}`;
  const day = daylight(stage.place?.sky ?? { latitude: 51.5 }, stage.scene.day);
  if (day.rise === null && day.set === null)
    return `At ${clock} the sun is down, and does not rise that day`;
  if (day.set !== null && now.clock >= day.set)
    return `At ${clock} the sun has been down since ${hour(day.set)}`;
  return `At ${clock} the sun is not up until ${hour(day.rise ?? 0)}`;
}

export function stopSaid(stage: Stage, seen: Look): string {
  if (!seen.stop) return "";
  const from = distance(seen.from, seen.stop.at);
  return `${the(stage.called(seen.stop.id))} is in the way, ${measure(from, stage.units)} from ${stage.called(seen.viewer)}`;
}

export function earshotSaid(
  stage: Stage,
  heard: Earshot,
  metres: number,
): string {
  const by = heard.by.length
    ? ` by way of ${listed(heard.by.map(stage.called))}`
    : "";
  const past = heard.through.length
    ? `, through ${listed(heard.through.map(stage.called))}`
    : "";
  return `${measure(metres, stage.units)}${by}${past}`;
}

function partAt(
  part: NonNullable<PageHour["part"]>,
  clock: number,
  sun: Sun,
): boolean {
  const from = (minutes: number, slack: number) =>
    Math.min(Math.abs(clock - minutes), 1440 - Math.abs(clock - minutes)) <=
    slack;
  switch (part) {
    case "dawn":
      return clock < 720 && sun.altitude > -9 && sun.altitude < 7;
    case "morning":
      return clock >= 270 && clock <= 725;
    case "noon":
      return from(720, 45);
    case "afternoon":
      return clock >= 715 && clock <= 1110;
    case "evening":
      return clock >= 1000 && clock <= 1400;
    case "dusk":
      return clock > 720 && sun.altitude > -9 && sun.altitude < 5;
    case "night":
      return sun.altitude < -4 || clock >= 1260 || clock < 300;
    case "midnight":
      return from(0, 45);
  }
}

/** The clock time a page's words would set, near the hour the scene has. */
export function clockFor(
  said: PageHour,
  place: SetPlace | null,
  scene: Pick<SetScene, "day">,
  near: number,
): number {
  if (said.at !== undefined) {
    if (said.at >= 1440) return said.at - 1440;
    const [a, b] = [said.at, (said.at + 720) % 1440];
    if (said.at > 720) return said.at;
    const off = (at: number) =>
      Math.min(Math.abs(at - near), 1440 - Math.abs(at - near));
    return off(a) <= off(b) ? a : b;
  }
  const day = () => daylight(place?.sky ?? { latitude: 51.5 }, scene.day);
  switch (said.part) {
    case "dawn":
      return day().rise ?? 360;
    case "morning":
      return 540;
    case "afternoon":
      return 900;
    case "evening":
      return 1140;
    case "dusk":
      return Math.min(1439, (day().set ?? 1080) + 12);
    case "night":
      return 1380;
    case "midnight":
      return 0;
    default:
      return 720;
  }
}

/** The first hour the scene gives, to set its clock by before anybody has. */
export function clockOnPage(
  lines: readonly PageLine[],
  place: SetPlace | null,
  day: SetScene["day"],
): number | null {
  for (const line of lines) {
    const [first] = hoursIn(line.narration);
    if (first) return clockFor(first, place, { day }, 900);
  }
  return null;
}

function at(set: BuiltSet, id: string): Point | null {
  const body = set.bodies.get(id);
  if (body) return body.at;
  const piece = set.plan.pieces.find((item) => item.id === id);
  if (piece) return piece.at;
  const opening = set.plan.openings.find((item) => item.id === id);
  const foot = opening && set.feet.get(opening.wall);
  return opening && foot ? onWall(foot, opening.at) : null;
}

const plain = new WeakMap<PageLine, string>();
const bare = (text: string): string =>
  ` ${text
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()} `;
function bareLine(line: PageLine): string {
  let text = plain.get(line);
  if (text === undefined) plain.set(line, (text = bare(line.text)));
  return text;
}

/** How many times the scene has said the same thing in the same words before. */
function saidBefore({ lines }: Stage, { line, from, to }: Claim): number {
  const words = bare(lines[line].text.slice(from, to));
  const times = (text: string) => text.split(words).length - 1;
  return lines
    .slice(0, line)
    .reduce(
      (sum, earlier) => sum + times(bareLine(earlier)),
      times(bare(lines[line].text.slice(0, from))),
    );
}

/** The wall or the shut door between a hand and what it would touch. */
function walledOff(set: BuiltSet, from: Point, what: string): Stop | null {
  const other = set.bodies.get(what);
  const piece = set.plan.pieces.find((item) => item.id === what);
  const to = other?.at ?? piece?.at;
  if (!to) return null;
  const z = (other?.floor ?? 0) + 1.1;
  const stop = firstStop(
    set.solids.filter(({ of }) => of === "wall" || of === "leaf"),
    { ...from, z },
    { ...to, z },
  );
  // What is set into a wall can be touched all the same.
  return stop && piece && gapTo(stop.at, footprint(piece)) < 0.05 ? null : stop;
}

function check(stage: Stage, claim: Claim): Reading | null {
  const { line, from, to, kind } = claim;
  const text = stage.lines[line].text.slice(from, to);
  const now = stage.at(line);
  const { set } = now;
  const units = stage.units;
  const refs: Ref[] = [];
  if ("who" in claim) refs.push(claim.who);
  if ("what" in claim) refs.push(claim.what);
  const again = saidBefore(stage, claim);
  const base = {
    key: [
      kind,
      ...refs.map((ref) => ref.id ?? "?"),
      bare(text).trim(),
      ...(again ? [again + 1] : []),
    ].join("|"),
    kind,
    line,
    from,
    to,
    fixes: [] as Fix[],
  };
  const asking = refs.find((ref) => ref.asks);
  if (asking?.asks) {
    const known = refs.flatMap((ref) => ref.id ?? []);
    const of = stage.cast.filter(
      (id) => !stage.says.has(id) && !known.includes(id),
    );
    if (!of.length) return null;
    return {
      ...base,
      agrees: null,
      page: text,
      plan: `Nobody in this scene is called “${asking.asks}” yet`,
      asks: { says: asking.asks, of },
    };
  }
  if (refs.some((ref) => !ref.id)) return null;
  const [who, what] = refs.map((ref) => ref.id!);
  const called = stage.called;
  const missing = refs.find((ref) => ref.person && !set.bodies.has(ref.id!));
  const reading = (
    agrees: boolean | null,
    page: string,
    plan: string,
    over: Partial<Reading> = {},
  ): Reading => ({
    ...base,
    agrees,
    page: capital(page),
    plan: capital(plan),
    who,
    ...(what ? { what } : {}),
    ...over,
  });

  if (claim.kind === "at") {
    const target = refs[1];
    if (target.person && missing && missing.id === target.id) return null;
    const pose = claim.pose;
    const place = (): Fix[] => {
      const mark = markBy(
        set,
        who,
        what,
        pose ?? "standing",
        /\bbehind\b/.test(text)
          ? "behind"
          : /\bin the\b/.test(text)
            ? "in"
            : "by",
      );
      return mark
        ? [
            {
              do: "mark",
              label: `Put ${called(who)} at ${called(what)}`,
              person: who,
              mark,
            },
          ]
        : [];
    };
    const page = `${called(who)} is at ${called(what)}`;
    if (!set.bodies.has(who))
      return reading(null, page, `${called(who)} has no mark yet`, {
        fixes: place(),
      });
    const gap = gapBetween(set, who, what);
    if (gap === null) return null;
    const limit = target.person ? Math.max(claim.near, 2.2) : claim.near;
    const way =
      gap > limit ? routeTo(set, set.bodies.get(who)!.at, what) : null;
    return gap <= limit
      ? reading(true, page, `${called(who)} is there`)
      : reading(
          false,
          page,
          `${called(who)} is ${measure(gap, units)} from ${called(what)}`,
          {
            fixes: place(),
            ...(way ? { way } : {}),
          },
        );
  }
  if (missing) return null;

  switch (claim.kind) {
    case "sees":
    case "unseen": {
      const seen = look(set, who, what);
      if (!seen) return null;
      const part = claim.what.part;
      const shown =
        seen.clear !== "none" &&
        (!part || !set.bodies.has(what) || seen.shows.includes(part));
      const clear = shown || !!seen.mirror;
      const object = part ? `${called(what)}’s ${PART[part]}` : called(what);
      const line3 = {
        from: seen.from,
        to: seen.to,
        stop: clear ? null : seen.stop,
      };
      if (claim.kind === "unseen") {
        const hidden = !clear || seen.field === "behind";
        return reading(
          hidden,
          `${called(who)} cannot see ${object}`,
          hidden
            ? clear
              ? `${object} is behind ${called(who)}`
              : stopSaid(stage, seen)
            : seen.mirror && !shown
              ? `${called(seen.mirror.id)} shows ${object}`
              : `Nothing is in the way: ${measure(seen.metres, units)}, in plain sight`,
          { line3 },
        );
      }
      const page = `${called(who)} sees ${object}`;
      if (clear)
        return reading(
          true,
          page,
          seen.mirror
            ? `Only in ${called(seen.mirror.id)}`
            : `A clear line, ${measure(seen.metres, units)}`,
          { line3 },
        );
      const step = nearestView(set, who, what, part);
      const body = set.bodies.get(who)!;
      return reading(
        false,
        page,
        seen.clear === "part" && part
          ? `${stopSaid(stage, seen)}; only ${called(what)}’s ${listed(seen.shows.map((name) => PART[name]))} can be seen`
          : stopSaid(stage, seen),
        {
          line3: { ...line3, stop: seen.stop },
          fixes: step
            ? [
                {
                  do: "mark",
                  label: `Move ${called(who)} ${measure(step.metres, units)}, to where the line is clear`,
                  person: who,
                  mark: {
                    pose:
                      body.floor > 0.1
                        ? "standing"
                        : (now.staging.marks[who]?.pose ?? "standing"),
                    at: step.at,
                    facing: bearing(step.at, at(set, what)!),
                  },
                },
              ]
            : [],
        },
      );
    }
    case "hears":
    case "unheard": {
      const source = at(set, what);
      const ear = set.bodies.get(who)!.at;
      if (!source) return null;
      const voice = claim.kind === "hears" ? claim.voice : "talk";
      const heard = hears(set, source, ear, voice, stage.scene.noise);
      const metres = distance(source, ear);
      const eye = (point: Point): Place3 => ({ ...point, z: 1.4 });
      const line3 = {
        from: eye(source),
        to: eye(ear),
        stop: heard.through.length
          ? firstStop(set.solids, eye(source), eye(ear), new Set([who, what]))
          : null,
      };
      const said =
        voice === "step"
          ? "footsteps"
          : voice === "talk"
            ? "a voice"
            : `a ${voice}`;
      if (claim.kind === "unheard")
        return reading(
          heard.heard !== "words",
          `${called(who)} cannot hear ${called(what)}`,
          heard.heard === "words"
            ? `${earshotSaid(stage, heard, metres)}: an ordinary voice carries that far`
            : `${earshotSaid(stage, heard, metres)}: too far to follow`,
          { line3 },
        );
      const enough = claim.words
        ? heard.heard === "words"
        : heard.heard !== "nothing";
      return reading(
        enough,
        `${called(who)} hears ${called(what)}`,
        enough
          ? `${earshotSaid(stage, heard, metres)}: within earshot`
          : `${earshotSaid(stage, heard, metres)}: ${said} does not carry that far${stage.scene.noise === "still" || stage.scene.noise === "room" ? "" : " over the noise"}`,
        { line3 },
      );
    }
    case "reaches": {
      const gap = gapBetween(set, who, what);
      if (gap === null) return null;
      const near = gap <= (claim.what.person ? 1.3 : 1.05);
      const page = `${called(who)} is within reach of ${called(what)}`;
      const at1 = set.bodies.get(who)!.at;
      const between = near ? walledOff(set, at1, what) : null;
      if (near && !between) return reading(true, page, measure(gap, units));
      const beside = markBy(set, who, what);
      const mark = beside && !walledOff(set, beside.at, what) ? beside : null;
      return reading(
        false,
        page,
        between
          ? `${the(called(between.id))} is between them`
          : `They are ${measure(gap, units)} apart, and an arm is about ${measure(0.7, units)}`,
        {
          line3: {
            from: { ...at1, z: 1 },
            to: { ...at(set, what)!, z: 1 },
            stop: between,
          },
          fixes: mark
            ? [
                {
                  do: "mark",
                  label: `Bring ${called(who)} to ${called(what)}`,
                  person: who,
                  mark,
                },
              ]
            : [],
        },
      );
    }
    case "distance":
    case "crossed": {
      let way: Route | null = null;
      let page = "";
      const said = claim.steps;
      const metres = claim.kind === "distance" ? (claim.metres ?? 0) : 0;
      if (claim.kind === "crossed") {
        const move = now.moves.find((entry) => entry.id === who);
        if (!move?.from || !move.to) return null;
        const before = stage.at(line - 1).set;
        way = moveBetween(before, move.from.at, move.to.at);
        page = `${called(who)} crosses in ${Math.round(claim.steps)} steps`;
      } else {
        const start = at(set, who);
        way =
          start &&
          (set.bodies.has(what) || !set.bodies.has(who)
            ? null
            : routeTo(set, start, what));
        const apart =
          start && at(set, what) ? distance(start, at(set, what)!) : null;
        if (!way && apart !== null)
          way = { points: [start!, at(set, what)!], metres: apart, doors: [] };
        page = `${called(who)} is ${said ? steps(Math.round(said)) : measure(metres, units)} from ${called(what)}`;
      }
      if (!way) return null;
      const tall = stage.people[who]?.height ?? 1.7;
      const count = stepsIn(way.metres, tall);
      const agrees = said
        ? Math.abs(count - said) <= Math.max(1.5, said * 0.35)
        : Math.abs(way.metres - metres) <= Math.max(0.7, metres * 0.35);
      return reading(
        agrees,
        page,
        `${steps(count)}, ${measure(way.metres, units)}`,
        { way },
      );
    }
    case "side": {
      const body = set.bodies.get(who);
      const target = at(set, what);
      if (!body || !target) return null;
      const line = bearing(body.at, target);
      const turn = turnBetween(body.facing, line);
      const agrees = {
        left: turn < -18 && turn > -162,
        right: turn > 18 && turn < 162,
        behind: Math.abs(turn) >= 92,
        front: Math.abs(turn) <= 75,
      }[claim.side];
      const place =
        Math.abs(turn) <= 30
          ? "in front of"
          : Math.abs(turn) >= 150
            ? "behind"
            : turn < 0
              ? "left"
              : "right";
      const said = (side: string) =>
        side === "left" || side === "right"
          ? `${called(what)} is on ${called(who)}’s ${side}`
          : `${called(what)} is ${side === "front" ? "in front of" : side} ${called(who)}`;
      const facing = {
        left: line + 90,
        right: line - 90,
        behind: line + 180,
        front: line,
      }[claim.side];
      return reading(agrees, said(claim.side), said(place), {
        line3: {
          from: { ...body.at, z: 1 },
          to: { ...target, z: 1 },
          stop: null,
        },
        fixes: agrees
          ? []
          : [
              {
                do: "mark",
                label: `Turn ${called(who)}`,
                person: who,
                mark: {
                  ...now.staging.marks[who],
                  facing: Math.round(((facing % 360) + 360) % 360),
                },
              },
            ],
      });
    }
    case "sun in eyes": {
      const how = sunOn(set, who, now.toward, now.sun.altitude);
      const agrees = how === "in their eyes" || how === "on their face";
      const body = set.bodies.get(who)!;
      const reached = sunlit(
        set,
        now.toward,
        now.sun.altitude,
        body.eye,
        new Set([who]),
      );
      return reading(
        agrees,
        `The sun is in ${called(who)}’s eyes`,
        `${sunSaid(stage, now)}${agrees || now.sun.altitude < 0 ? "" : reached ? `, and ${called(who)} faces away from it` : `, and does not reach ${called(who)}`}`,
        {
          fixes:
            !agrees && reached
              ? [
                  {
                    do: "mark",
                    label: `Turn ${called(who)} to the sun`,
                    person: who,
                    mark: {
                      ...now.staging.marks[who],
                      facing: Math.round(((now.toward % 360) + 360) % 360),
                    },
                  },
                ]
              : [],
        },
      );
    }
    case "sun on": {
      const lit = sunReaches(set, now, who);
      return reading(
        lit,
        `The sun falls on ${called(who)}`,
        `${sunSaid(stage, now)}${lit || now.sun.altitude < 0 ? "" : `, and does not reach ${called(who)}`}`,
        { who: undefined, what: who },
      );
    }
    case "hour": {
      const wanted = clockFor(claim.hour, stage.place, stage.scene, now.clock);
      const off = Math.min(
        Math.abs(wanted - now.clock),
        1440 - Math.abs(wanted - now.clock),
      );
      const agrees = claim.hour.part
        ? partAt(claim.hour.part, now.clock, now.sun)
        : off <= 25;
      return reading(
        agrees,
        `“${claim.hour.label}”`,
        `The clock here says ${hour(now.clock)}`,
        {
          fixes: agrees
            ? []
            : [
                {
                  do: "clock",
                  label: `Set it to ${hour(wanted)}`,
                  clock: wanted,
                },
              ],
        },
      );
    }
    case "leaf": {
      const opening = stage.plan.openings.find((item) => item.id === who);
      if (!opening) return null;
      const leaf = now.staging.leaves[who] ?? opening.leaf;
      const agrees = (leaf === "shut") === (claim.leaf === "shut");
      return reading(
        agrees,
        `${called(who)} is ${claim.leaf}`,
        `It stands ${leaf} on the plan`,
        {
          who: undefined,
          what: who,
          fixes: agrees
            ? []
            : [
                {
                  do: "leaf",
                  label:
                    claim.leaf === "shut" ? "Shut it here" : "Open it here",
                  id: who,
                  leaf: claim.leaf,
                },
              ],
        },
      );
    }
  }
}

/** Does the sun fall on this person or thing, or in at this window? */
export function sunReaches(
  set: BuiltSet,
  now: Pick<Now, "toward" | "sun">,
  id: string,
): boolean {
  const { toward, sun } = now;
  if (sun.altitude <= 0.2) return false;
  const body = set.bodies.get(id);
  if (body)
    return body.parts.some(({ at, z }) =>
      sunlit(set, toward, sun.altitude, { ...at, z }, new Set([id])),
    );
  const opening = set.plan.openings.find((item) => item.id === id);
  const foot = opening && set.feet.get(opening.wall);
  if (opening && foot) {
    const on = onWall(foot, opening.at);
    const away = foot.wall.thick / 2 + 0.05;
    return [1, -1].some((side) => {
      const spot = {
        x: on.x - foot.along.y * away * side,
        y: on.y + foot.along.x * away * side,
        z: (opening.sill + opening.head) / 2,
      };
      return set.indoors(spot) && sunlit(set, toward, sun.altitude, spot);
    });
  }
  const piece = set.plan.pieces.find((item) => item.id === id);
  if (!piece) return false;
  const top = piece.base + piece.h + 0.02;
  return [
    [0, 0],
    [-0.35, -0.35],
    [0.35, -0.35],
    [0.35, 0.35],
    [-0.35, 0.35],
  ].some(([x, y]) =>
    sunlit(
      set,
      toward,
      sun.altitude,
      { x: piece.at.x + x * piece.w, y: piece.at.y + y * piece.d, z: top },
      new Set([id]),
    ),
  );
}
