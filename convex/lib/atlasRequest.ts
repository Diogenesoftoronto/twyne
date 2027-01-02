/** What may be asked of World Labs' Atlas, checked before it goes there. */
import { v, type Infer } from "convex/values";
import type {
  AtlasAsset,
  AtlasRequests,
  AtlasTask,
} from "../../src/utils/set/atlas/contract";

const asset = v.object({ assetId: v.string() });
const camera = v.object({
  intrinsics: v.object({
    fx: v.number(),
    fy: v.number(),
    cx: v.number(),
    cy: v.number(),
    width: v.number(),
    height: v.number(),
  }),
  extrinsics: v.object({
    position: v.array(v.number()),
    quaternion: v.array(v.number()),
    coordinateSystem: v.literal("rub"),
  }),
});
const seeded = v.object({ seed: v.number() });
const withDepth = v.object({
  imageAsset: asset,
  camera,
  depth: v.object({ depthAsset: asset }),
});

export const atlasJob = v.union(
  v.object({
    task: v.literal("atlasChisel"),
    request: v.object({
      targetFrames: v.array(
        v.object({
          camera,
          depth: v.object({
            logDepthAsset: asset,
            zMin: v.number(),
            zMax: v.number(),
          }),
        }),
      ),
      contextFrames: v.array(v.object({ imageAsset: asset, camera })),
      prompt: v.string(),
      enhancePrompt: v.boolean(),
      returnDepth: v.boolean(),
      modelParameters: seeded,
    }),
  }),
  v.object({
    task: v.literal("images2PosedRGBD"),
    request: v.object({
      frames: v.array(v.object({ imageAsset: asset })),
      targetResolution: v.array(v.number()),
    }),
  }),
  v.object({
    task: v.literal("atlasGenerate"),
    request: v.object({
      contextFrames: v.array(withDepth),
      targetCameras: v.array(camera),
      prompt: v.string(),
      enhancePrompt: v.boolean(),
      returnDepth: v.boolean(),
      modelParameters: seeded,
    }),
  }),
  v.object({
    task: v.literal("posedImages2Splats"),
    request: v.object({
      posedFrames: v.array(withDepth),
      refine: v.boolean(),
    }),
  }),
);
export type AtlasJob = Infer<typeof atlasJob>;

const file = v.object({
  assetId: v.string(),
  url: v.union(v.string(), v.null()),
});
export const atlasOperation = v.object({
  id: v.string(),
  done: v.boolean(),
  fault: v.union(v.string(), v.null()),
  result: v.union(
    v.object({
      frames: v.array(
        v.object({ image: file, camera, depth: v.union(file, v.null()) }),
      ),
      words: v.union(v.string(), v.null()),
      splats: v.union(file, v.null()),
    }),
    v.null(),
  ),
});

/** The room's own types have to fit what is checked here. */
type Fits<A extends B, B> = A;
export type AtlasJobFits = Fits<
  {
    [T in AtlasTask]: { task: T; request: AtlasRequests<AtlasAsset>[T] };
  }[AtlasTask],
  AtlasJob
>;
