/**
 * World Labs' Atlas as its public documents had it on 29 December 2026
 * (https://docs.atlas.worldlabs.ai), and no more of it than the set uses.
 *
 * The room and `convex/atlas.ts` both read it, so it holds no key, makes no
 * request and has no words for the writer.
 */
import type { PosedCamera } from "../view";

export const ATLAS_API = "https://api.atlas.worldlabs.ai/api/v2";

/** Every frame that follows a plan has this size, and so has its depth. */
export const FRAME = { width: 1280, height: 720 } as const;

/** One request holds 128 views; a frame that follows a plan counts as four. */
export const mostFollowing = (looks: number): number =>
  Math.floor((128 - looks) / 4);

/** How many frames a quick reconstruction takes. */
export const DRAFT_FRAMES = { least: 2, most: 32 } as const;

/** Files sent inside a request have to be smaller than this. */
export const MOST_BYTES = 4 * 1024 * 1024;

export interface AtlasAsset {
  assetId: string;
}

export interface AtlasRequests<A = AtlasAsset> {
  /** Paint frames that follow a plan's own depth. */
  atlasChisel: {
    targetFrames: {
      camera: PosedCamera;
      depth: { logDepthAsset: A; zMin: number; zMax: number };
    }[];
    /** Pictures whose materials and light are to be kept. */
    contextFrames: { imageAsset: A; camera: PosedCamera }[];
    prompt: string;
    enhancePrompt: boolean;
    returnDepth: boolean;
    modelParameters: { seed: number };
  };
  /** Work out the lens, the tilt and the depth of a photograph. */
  images2PosedRGBD: {
    frames: { imageAsset: A }[];
    targetResolution: [number, number];
  };
  /** See what a posed picture shows from somewhere else. */
  atlasGenerate: {
    contextFrames: {
      imageAsset: A;
      camera: PosedCamera;
      depth: { depthAsset: A };
    }[];
    targetCameras: PosedCamera[];
    prompt: string;
    enhancePrompt: boolean;
    returnDepth: boolean;
    modelParameters: { seed: number };
  };
  /** Build a world to walk through out of frames with their depth. */
  posedImages2Splats: {
    posedFrames: {
      imageAsset: A;
      camera: PosedCamera;
      depth: { depthAsset: A };
    }[];
    /** False for a draft. */
    refine: boolean;
  };
}
export type AtlasTask = keyof AtlasRequests;

export interface AtlasFile extends AtlasAsset {
  /** Good for a day. After that the asset has to be asked for a new one. */
  url: string | null;
}

export interface AtlasFrame {
  image: AtlasFile;
  camera: PosedCamera;
  depth: AtlasFile | null;
}

export interface AtlasResult {
  frames: AtlasFrame[];
  /** The words the model was given in the end. */
  words: string | null;
  splats: AtlasFile | null;
}

export interface AtlasOperation {
  id: string;
  done: boolean;
  fault: AtlasFault | null;
  result: AtlasResult | null;
}

/** Everything that can go wrong, told apart by what can be done about it. */
export const ATLAS_FAULTS = [
  /* Before anything is sent */
  "signed-out",
  "not-set-up",
  "no-key",
  "too-big",
  "too-fast",
  /* The account */
  "key",
  "scope",
  "region",
  "not-offered",
  "credit",
  "limit",
  "seat",
  /* The request */
  "content",
  "refused",
  "conflict",
  "gone",
  /* The service */
  "busy",
  "down",
  "unreachable",
  /* The work */
  "throttled",
  "slow",
  "failed",
  "stopped",
  "empty",
  "lost",
  "full",
] as const;
export type AtlasFault = (typeof ATLAS_FAULTS)[number];

type Loose = Record<string, unknown>;
const loose = (value: unknown): Loose =>
  value && typeof value === "object" ? (value as Loose) : {};
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const text = (value: unknown): string | null =>
  typeof value === "string" && value ? value : null;

/** What an answer that was not a good one means. */
export function faultOf(status: number, code?: unknown): AtlasFault {
  switch (status) {
    case 401:
      return "key";
    case 402:
      return code === "SPEND_LIMIT_EXCEEDED"
        ? "limit"
        : code === "PAID_SEAT_REQUIRED"
          ? "seat"
          : "credit";
    case 403:
      return code === "REGION_NOT_DECLARED"
        ? "region"
        : code === "CONTENT_POLICY"
          ? "content"
          : "scope";
    case 404:
      return "gone";
    case 409:
      return "conflict";
    case 400:
    case 412:
    case 422:
      return "refused";
    case 413:
      return "too-big";
    case 429:
      return "busy";
    case 451:
      return "not-offered";
    default:
      return "down";
  }
}

/** Why an accepted piece of work ended without a result. */
function faultOfEnd(error: unknown): AtlasFault {
  const { code, details } = loose(error);
  const reason = list(details)
    .map((detail) => text(loose(detail).reason))
    .find(Boolean);
  switch (reason) {
    case "CONTENT_POLICY":
      return "content";
    case "INVALID_INPUT":
      return "refused";
    case "THROTTLED":
      return "throttled";
    case "EXECUTION_TIMEOUT":
      return "slow";
    case "EXECUTION_FAILED":
      return "failed";
  }
  switch (code) {
    case 1:
      return "stopped";
    case 3:
      return "content";
    case 4:
      return "slow";
    case 8:
      return "throttled";
    default:
      return "failed";
  }
}

function readFile(value: unknown): AtlasFile | null {
  const { assetId, url } = loose(value);
  const id = text(assetId);
  return id ? { assetId: id, url: text(url) } : null;
}

const numbers = (value: unknown, count: number): number[] | null =>
  Array.isArray(value) &&
  value.length === count &&
  value.every((n) => typeof n === "number" && Number.isFinite(n))
    ? value
    : null;

export function readCamera(value: unknown): PosedCamera | null {
  const { intrinsics, extrinsics } = loose(value);
  const lens = loose(intrinsics);
  const { fx, fy, cx, cy, width, height } = lens as Record<string, number>;
  const pose = loose(extrinsics);
  const at = numbers(pose.position, 3);
  const turn = numbers(pose.quaternion, 4);
  if (!numbers([fx, fy, cx, cy, width, height], 6) || !at || !turn) return null;
  // Right, down and forward: the same camera, turned over about its own X.
  const [x, y, z, w] =
    pose.coordinateSystem === "rdf"
      ? [turn[3], turn[2], -turn[1], -turn[0]]
      : turn;
  return {
    intrinsics: { fx, fy, cx, cy, width, height },
    extrinsics: {
      position: [at[0], at[1], at[2]],
      quaternion: [x, y, z, w],
      coordinateSystem: "rub",
    },
  };
}

function readResult(value: unknown): AtlasResult | null {
  const response = loose(value);
  const frames = list(response.frames).flatMap((entry) => {
    const frame = loose(entry);
    const image = readFile(frame.imageAsset);
    const camera = readCamera(frame.camera);
    return image && camera
      ? [{ image, camera, depth: readFile(loose(frame.depth).depthAsset) }]
      : [];
  });
  // Named by how many splats they hold. Two million is plenty for a browser.
  const refined = Object.entries(loose(response.refinedSplats))
    .map(([count, file]) => ({ count: Number(count), file: readFile(file) }))
    .filter(({ file }) => file)
    .sort((a, b) => a.count - b.count);
  const splats =
    [...refined].reverse().find(({ count }) => count <= 2_000_000)?.file ??
    refined[0]?.file ??
    readFile(response.draftSplat);
  return frames.length || splats
    ? { frames, words: text(response.promptUsed), splats }
    : null;
}

/** An operation in our own terms, or null if it was not one at all. */
export function readOperation(value: unknown): AtlasOperation | null {
  const operation = loose(value);
  const id = text(operation.id);
  if (!id || typeof operation.done !== "boolean") return null;
  if (!operation.done) return { id, done: false, fault: null, result: null };
  if (operation.error)
    return { id, done: true, fault: faultOfEnd(operation.error), result: null };
  const result = readResult(operation.response);
  return { id, done: true, fault: result ? null : "empty", result };
}
