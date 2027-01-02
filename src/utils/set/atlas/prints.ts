/**
 * Pictures of a place, the worlds built from them, and the jobs that are out
 * to get more. All of it is on this device.
 */
import type { SceneReading } from "../../scene-bench";
import type { StoryScope } from "../../story/names";
import { RAD } from "../geometry";
import { newId, readDay, SENSES, type SetDay } from "../model";
import { fileKey } from "../store";
import { posed, unposed, type Camera, type PosedCamera } from "../view";
import {
  FRAME,
  readCamera,
  type AtlasAsset,
  type AtlasFault,
  type AtlasRequests,
  type AtlasResult,
  type AtlasTask,
} from "./contract";
import type { Shot } from "./shot";

export interface Taken {
  camera: Camera;
  /** Its depths, very small, to tell when the plan has changed there. */
  shape: string;
}

export interface Print {
  id: string;
  placeId: string;
  stateId: string | null;
  /** Painted from the plan, a photograph of a real place, or seen past one. */
  from: "plan" | "photograph" | "beyond";
  file: string;
  camera: Camera;
  /** Null when it does not follow the plan. */
  shape: string | null;
  words: string;
  /** Whose eyes it was seen through. */
  who: string | null;
  clock: number;
  day: SetDay;
  /** The set of views it was painted with. */
  round: string | null;
  /** Where World Labs has it, its depth, and its place in that depth's world. */
  held: { image: string; depth: string; camera: PosedCamera } | null;
  madeAt: number;
  /** What it was found to have from the page, and the page as it was then. */
  reading?: SceneReading & { page: string };
}

export interface World {
  id: string;
  placeId: string;
  stateId: string | null;
  file: string;
  bytes: number;
  draft: boolean;
  /** The views it was built from. */
  round: string;
  taken: Taken[];
  words: string;
  madeAt: number;
}

/** A file still on this device, where a request will want one of World Labs' own. */
export interface OnHand {
  file: string;
}
type Request = AtlasRequests<AtlasAsset | OnHand>[AtlasTask];

export type JobKind = "view" | "round" | "world" | "lens" | "beyond";

export interface Job {
  id: string;
  kind: JobKind;
  placeId: string;
  stateId: string | null;
  who: string | null;
  clock: number;
  day: SetDay;
  words: string;
  /** One for each frame that will come back, in order. */
  taken: Taken[];
  /** The photograph, or the set of views, it works from. */
  of: string | null;
  draft: boolean;
  task: AtlasTask;
  request: Request;
  /** The same for as long as it is the same job, so it is only charged once. */
  sendKey: string;
  /** Files that are only here until it is done. */
  spare: string[];
  askedAt: number;
  /** Written down before it goes, so a job is never sent and forgotten. */
  sentAt: number | null;
  operationId: string | null;
  result: AtlasResult | null;
  fault: AtlasFault | null;
  /** The writer wants it stopped. */
  stopKey: string | null;
}

export interface Shelf {
  prints: Print[];
  worlds: World[];
  jobs: Job[];
}

type Loose = Record<string, unknown>;
const loose = (value: unknown): Loose =>
  value && typeof value === "object" ? (value as Loose) : {};
const text = (value: unknown): string =>
  typeof value === "string" ? value : "";
const number = (value: unknown, other = 0): number =>
  typeof value === "number" && Number.isFinite(value) ? value : other;

function readView(value: unknown): Camera | null {
  const { at, heading, pitch, fov, width, height } = loose(value);
  const { x, y, z } = loose(at);
  const all = [x, y, z, heading, pitch, fov, width, height];
  return all.every((n) => typeof n === "number" && Number.isFinite(n))
    ? (value as Camera)
    : null;
}

const readTaken = (value: unknown): Taken[] =>
  (Array.isArray(value) ? value : []).flatMap((entry) => {
    const camera = readView(loose(entry).camera);
    return camera ? [{ camera, shape: text(loose(entry).shape) }] : [];
  });

function readReading(value: unknown): Print["reading"] {
  const { items, page } = loose(value);
  if (!Array.isArray(items) || !text(page)) return undefined;
  return {
    page: text(page),
    items: items.flatMap((entry): SceneReading["items"] => {
      const { dimension, detail, status, source } = loose(entry);
      const [sense, as] = [text(dimension), text(status)];
      return text(detail) &&
        (SENSES as readonly string[]).includes(sense) &&
        ["sourced", "invented", "contradicted"].includes(as)
        ? [
            {
              dimension: sense as SceneReading["items"][number]["dimension"],
              detail: text(detail),
              status: as as SceneReading["items"][number]["status"],
              ...(text(source) && { source: text(source) }),
            },
          ]
        : [];
    }),
  };
}

function readPrint(value: unknown): Print | null {
  const print = loose(value);
  const camera = readView(print.camera);
  if (!text(print.id) || !text(print.placeId) || !text(print.file) || !camera)
    return null;
  const held = loose(print.held);
  const pose = readCamera(held.camera);
  const reading = readReading(print.reading);
  return {
    id: text(print.id),
    placeId: text(print.placeId),
    stateId: text(print.stateId) || null,
    from:
      print.from === "photograph" || print.from === "beyond"
        ? print.from
        : "plan",
    file: text(print.file),
    camera,
    shape: text(print.shape) || null,
    words: text(print.words),
    who: text(print.who) || null,
    clock: number(print.clock, 12 * 60),
    day: readDay(print.day),
    round: text(print.round) || null,
    held:
      text(held.image) && text(held.depth) && pose
        ? { image: text(held.image), depth: text(held.depth), camera: pose }
        : null,
    madeAt: number(print.madeAt),
    ...(reading && { reading }),
  };
}

function readWorld(value: unknown): World | null {
  const world = loose(value);
  if (!text(world.id) || !text(world.placeId) || !text(world.file)) return null;
  return {
    id: text(world.id),
    placeId: text(world.placeId),
    stateId: text(world.stateId) || null,
    file: text(world.file),
    bytes: number(world.bytes),
    draft: world.draft === true,
    round: text(world.round),
    taken: readTaken(world.taken),
    words: text(world.words),
    madeAt: number(world.madeAt),
  };
}

function readJob(value: unknown): Job | null {
  const job = loose(value);
  return text(job.id) &&
    text(job.placeId) &&
    text(job.task) &&
    text(job.sendKey) &&
    job.request &&
    typeof job.request === "object"
    ? (value as Job)
    : null;
}

export function readShelf(value: unknown): Shelf {
  const all = <T>(from: unknown, read: (entry: unknown) => T | null): T[] =>
    Array.isArray(from) ? from.flatMap((entry) => read(entry) ?? []) : [];
  const shelf = loose(value);
  return {
    prints: all(shelf.prints, readPrint),
    worlds: all(shelf.worlds, readWorld),
    jobs: all(shelf.jobs, readJob),
  };
}

/* ── Jobs ───────────────────────────────────────────────────────── */

export interface NewJob {
  job: Job;
  files: { key: string; blob: Blob }[];
}

/** Where and when a job is for. */
export interface For {
  scope: StoryScope;
  placeId: string;
  stateId: string | null;
  who: string | null;
  clock: number;
  day: SetDay;
}

const anySeed = () => Math.floor(Math.random() * 2 ** 31);

function newJob(
  at: For,
  over: Pick<Job, "kind" | "task" | "request"> & Partial<Job>,
): Job {
  return {
    id: newId("job"),
    placeId: at.placeId,
    stateId: at.stateId,
    who: at.who,
    clock: at.clock,
    day: at.day,
    words: "",
    taken: [],
    of: null,
    draft: false,
    sendKey: newId("twyne"),
    spare: [],
    askedAt: Date.now(),
    sentAt: null,
    operationId: null,
    result: null,
    fault: null,
    stopKey: null,
    ...over,
  };
}

/** Paint what is seen from one place, or, from enough of them, a whole room. */
export function paintJob(
  at: For,
  shots: readonly Shot[],
  words: string,
  looks: readonly Print[] = [],
): NewJob {
  const id = newId("job");
  const round = shots.length > 1;
  const files = shots.map((shot, n) => ({
    key: fileKey(at.scope, `${id}.depth.${n}`),
    blob: new Blob([shot.depth.png], { type: "image/png" }),
  }));
  return {
    files,
    job: newJob(at, {
      id,
      kind: round ? "round" : "view",
      who: round ? null : at.who,
      words,
      taken: shots.map(({ camera, shape }) => ({ camera, shape })),
      spare: files.map(({ key }) => key),
      task: "atlasChisel",
      request: {
        targetFrames: shots.map((shot, n) => ({
          camera: posed(shot.camera),
          depth: {
            logDepthAsset: { file: files[n].key },
            zMin: shot.depth.zMin,
            zMax: shot.depth.zMax,
          },
        })),
        contextFrames: looks.map((look) => ({
          imageAsset: { file: look.file },
          camera: posed(look.camera),
        })),
        prompt: words,
        // The writer has read these words. Nobody adds to them on the way.
        enhancePrompt: false,
        returnDepth: round,
        modelParameters: { seed: anySeed() },
      },
    }),
  };
}

/** Build a world out of a room that has been painted from all sides. */
export function worldJob(
  at: For,
  prints: readonly Print[],
  draft: boolean,
): NewJob | null {
  const frames = prints.flatMap((print) =>
    print.held ? [{ print, held: print.held }] : [],
  );
  if (frames.length < 2 || !frames[0].print.round) return null;
  return {
    files: [],
    job: newJob(at, {
      kind: "world",
      who: null,
      of: frames[0].print.round,
      words: frames[0].print.words,
      draft,
      taken: frames.map(({ print }) => ({
        camera: print.camera,
        shape: print.shape ?? "",
      })),
      task: "posedImages2Splats",
      request: {
        posedFrames: frames.map(({ held }) => ({
          imageAsset: { assetId: held.image },
          camera: held.camera,
          depth: { depthAsset: { assetId: held.depth } },
        })),
        refine: !draft,
      },
    }),
  };
}

/** What a telephone takes in from top to bottom, held either way. */
const LENS = { across: 53, upright: 67 };

/** A photograph of a real place, set up where the writer is standing. */
export function photographAt(
  at: For,
  from: Camera,
  { width, height }: Pick<Camera, "width" | "height">,
): Print {
  const id = newId("photograph");
  return {
    id,
    placeId: at.placeId,
    stateId: at.stateId,
    from: "photograph",
    file: fileKey(at.scope, id),
    camera: {
      ...from,
      pitch: 0,
      fov: width < height ? LENS.upright : LENS.across,
      width,
      height,
    },
    shape: null,
    words: "",
    who: null,
    clock: at.clock,
    day: at.day,
    round: null,
    held: null,
    madeAt: Date.now(),
  };
}

/** The sizes a photograph can come back in. */
const GRIDS: [number, number][] = [
  [1280, 720],
  [960, 720],
  [528, 704],
  [720, 1280],
];
function gridFor({ width, height }: Camera): [number, number] {
  const off = ([w, h]: [number, number]) =>
    Math.abs(Math.log(w / h / (width / height)));
  return GRIDS.reduce((best, grid) => (off(grid) < off(best) ? grid : best));
}

/** Work out a photograph's lens, its tilt, and how far everything in it is. */
export function lensJob(at: For, photograph: Print): NewJob {
  return {
    files: [],
    job: newJob(at, {
      kind: "lens",
      who: null,
      of: photograph.id,
      task: "images2PosedRGBD",
      request: {
        frames: [{ imageAsset: { file: photograph.file } }],
        targetResolution: gridFor(photograph.camera),
      },
    }),
  };
}

type Turn = [number, number, number, number];
const times = ([ax, ay, az, aw]: Turn, [bx, by, bz, bw]: Turn): Turn => [
  aw * bx + ax * bw + ay * bz - az * by,
  aw * by - ax * bz + ay * bw + az * bx,
  aw * bz + ax * by - ay * bx + az * bw,
  aw * bw - ax * bx - ay * by - az * bz,
];

/**
 * A camera of ours in the photograph's own world: as far from where it was
 * taken, and turned as much, as it is on the plan. Both worlds stand level, so
 * one is only turned about the upright to meet the other.
 */
export function beside(
  photograph: { camera: Camera; held: { camera: PosedCamera } },
  camera: Camera,
): PosedCamera {
  const half =
    ((photograph.camera.heading - unposed(photograph.held.camera).heading) /
      2) *
    RAD;
  const turn: Turn = [0, Math.sin(half), 0, Math.cos(half)];
  const [ours, wanted] = [posed(photograph.camera), posed(camera)];
  const [dx, dy, dz] = wanted.extrinsics.position.map(
    (n, i) => n - ours.extrinsics.position[i],
  );
  const [x, y, z] = photograph.held.camera.extrinsics.position;
  const [s, c] = [Math.sin(half * 2), Math.cos(half * 2)];
  return {
    intrinsics: wanted.intrinsics,
    extrinsics: {
      position: [x + dx * c + dz * s, y + dy, z - dx * s + dz * c],
      quaternion: times(turn, wanted.extrinsics.quaternion),
      coordinateSystem: "rub",
    },
  };
}

/** See the place in a photograph from where somebody stands on the plan. */
export function beyondJob(
  at: For,
  photograph: Print,
  camera: Camera,
  words: string,
): NewJob | null {
  const { held } = photograph;
  if (!held) return null;
  const from = { ...camera, ...FRAME };
  return {
    files: [],
    job: newJob(at, {
      kind: "beyond",
      of: photograph.id,
      words,
      taken: [{ camera: from, shape: "" }],
      task: "atlasGenerate",
      request: {
        contextFrames: [
          {
            imageAsset: { assetId: held.image },
            camera: held.camera,
            depth: { depthAsset: { assetId: held.depth } },
          },
        ],
        targetCameras: [beside({ camera: photograph.camera, held }, from)],
        prompt: words,
        enhancePrompt: false,
        returnDepth: false,
        modelParameters: { seed: anySeed() },
      },
    }),
  };
}

/** What a finished job leaves on the shelf. `files` are its pictures, in order. */
export function settled(
  shelf: Shelf,
  job: Job,
  result: AtlasResult,
  files: readonly { key: string; bytes: number }[],
  now: number,
): Shelf {
  const rest = { ...shelf, jobs: shelf.jobs.filter(({ id }) => id !== job.id) };
  const { placeId, stateId, words, clock, day, who } = job;
  if (job.kind === "world") {
    const world: World = {
      id: job.id,
      placeId,
      stateId,
      file: files[0].key,
      bytes: files[0].bytes,
      draft: job.draft,
      round: job.of ?? "",
      taken: job.taken,
      words,
      madeAt: now,
    };
    return {
      ...rest,
      worlds: [...rest.worlds.filter(({ id }) => id !== world.id), world],
    };
  }
  if (job.kind === "lens") {
    const [frame] = result.frames;
    return {
      ...rest,
      prints: rest.prints.map((print) => {
        if (print.id !== job.of || !frame.depth) return print;
        // The lens and the tilt are its own. Where it stood is the writer's.
        const { fov, pitch, width, height } = unposed(frame.camera);
        // A grid wider than the photograph has lost its top and its bottom.
        const cut = Math.max(
          1,
          width / height / (print.camera.width / print.camera.height),
        );
        const whole = Math.atan(Math.tan((fov / 2) * RAD) * cut) / RAD;
        return {
          ...print,
          camera: { ...print.camera, fov: whole * 2, pitch },
          held: {
            image: frame.image.assetId,
            depth: frame.depth.assetId,
            camera: frame.camera,
          },
        };
      }),
    };
  }
  const prints = result.frames.slice(0, job.taken.length).map(
    (frame, n): Print => ({
      id: `${job.id}.${n}`,
      placeId,
      stateId,
      from: job.kind === "beyond" ? "beyond" : "plan",
      file: files[n].key,
      camera: job.taken[n].camera,
      shape: job.taken[n].shape || null,
      words: result.words ?? words,
      who,
      clock,
      day,
      round: job.kind === "round" ? job.id : null,
      held: frame.depth
        ? {
            image: frame.image.assetId,
            depth: frame.depth.assetId,
            camera: frame.camera,
          }
        : null,
      madeAt: now,
    }),
  );
  const made = new Set(prints.map(({ id }) => id));
  return {
    ...rest,
    prints: [...rest.prints.filter(({ id }) => !made.has(id)), ...prints],
  };
}
