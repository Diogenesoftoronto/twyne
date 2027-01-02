/**
 * The scene under the caret, and everything the wall has to say about it.
 */
import { comingInto, type ComingIn } from "./knowledge";
import {
  toldIn,
  type PlacedTelling,
  type SceneView,
  type Story,
} from "./model";
import {
  pencilClaims,
  pencilScene,
  type PencilClaim,
  type PencilScene,
} from "./pencil";
import { longAgo, type StoryQuery } from "./queries";
import type { StoryItem } from "./types";

export interface Overdue {
  item: StoryItem;
  last: PlacedTelling;
  /** Words since the reader last heard of it. */
  gap: number;
  /** Where it comes out later on, when it does. */
  paid?: PlacedTelling;
}

export interface BesideScene {
  scene: SceneView;
  present: { id: string; coming: ComingIn }[];
  /** Filed passages of this scene, in the order they are read. */
  here: { item: StoryItem; telling: PlacedTelling }[];
  queries: StoryQuery[];
  overdue: Overdue[];
  pencil: PencilScene;
  claims: PencilClaim[];
}

/** The scene an offset of a chapter falls in. */
export function sceneAt(
  story: Story,
  folio: string,
  offset: number,
): SceneView | undefined {
  const chapter = story.chapters.findIndex((c) => c.folio === folio);
  // At the very end of a scene, or in the break after it, one is still in it.
  const near = ({ from }: SceneView) => (from <= offset ? from : -1 - from);
  let at: SceneView | undefined;
  for (const scene of story.scenes)
    if (scene.chapter === chapter && (!at || near(scene) > near(at)))
      at = scene;
  return at;
}

const PLANT = new Set(["shows", "hints", "says", "uses"]);

export function besideScene(
  story: Story,
  queries: readonly StoryQuery[],
  index: number,
): BesideScene | null {
  const scene = story.scenes[index];
  if (!scene) return null;
  const end = scene.start + scene.words;
  const here: BesideScene["here"] = [];
  const overdue: Overdue[] = [];
  const long = longAgo(story.words) / 2;
  for (const item of story.items.values()) {
    const told = toldIn(story, item.id);
    const inScene = told.filter((t) => t.scene === index);
    for (const telling of inScene) here.push({ item, telling });
    if (
      item.kind !== "clue" &&
      !(item.kind === "claim" && item.truth === "false")
    )
      continue;
    if (inScene.length) continue;
    const before = told.filter((t) => t.at < scene.start);
    const last = before[before.length - 1];
    if (!last || !PLANT.has(last.telling.how)) continue;
    if (before.some((t) => t.telling.how === "pays")) continue;
    const gap = scene.start - last.at;
    if (gap < long) continue;
    overdue.push({
      item,
      last,
      gap,
      paid: told.find((t) => t.at >= end && t.telling.how === "pays"),
    });
  }
  const ids = new Set(here.map(({ telling }) => telling.telling.id));
  return {
    scene,
    present: scene.present.map((id) => ({
      id,
      coming: comingInto(story, id, index),
    })),
    here: here.sort((a, b) => a.telling.at - b.telling.at),
    queries: queries.filter(
      (q) => !q.meant && q.passages.some((p) => ids.has(p.telling.id)),
    ),
    overdue: overdue.sort((a, b) => b.gap - a.gap),
    pencil: pencilScene(story, index),
    claims: pencilClaims(story, story.file.rubbed).filter(
      (c) => c.scene === index,
    ),
  };
}
