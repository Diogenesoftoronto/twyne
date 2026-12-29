import type { NoSerialize, Signal } from "@qwik.dev/core";
import type { ScenePictureMode } from "../../utils/scene-bench";
import type { JobKind } from "../../utils/set/atlas/prints";
import type { SetDesk } from "../../utils/set/desk";
import type { Point, SetSense } from "../../utils/set/model";
import type { Nouned } from "../../utils/set/pieces";
import { tried, type Now, type Stage, type Trial } from "../../utils/set/stage";

export type Tool = "move" | "room" | "wall" | "door" | "window" | "gap";

/** Picked up from the tray or the store room, and on its way to the plan. */
export interface Carrying {
  kind: Nouned | "person";
  name: string;
  /** A person's entry in the list of names. */
  id?: string;
  /** The tray slip it came from. */
  tray?: string;
  /** Where the finger went down on it. */
  down?: Point;
  /** Being pulled across the plan, not only pressed. */
  out?: boolean;
}

/** Where the writer stands when they walk through the set themselves. */
export interface Feet {
  at: Point;
  /** Of the eyes, off the ground. */
  up: number;
  heading: number;
  /** How much they take in, from top to bottom, when it is not an eye's. */
  lens?: number;
}

/** A job for World Labs before it is sent: what of, and what words with it. */
export interface DocketFor {
  kind: JobKind;
  /** The photograph or the set of views it works from. */
  of?: string;
  /** A world: quickly, or as well as it can be done. */
  draft?: boolean;
  /** Null for the ones the page gives, for as long as they are left as they are. */
  words: string | null;
  /** A picture whose look is to be kept. */
  look: string | null;
}

/** Something for an image model, before it is asked. */
export interface AskFor {
  what: "picture" | "reading";
  mode: ScenePictureMode;
  /** The picture to be read. */
  of: string | null;
}

/** Laid in the place of the drawing: a world that is made as one walks in it. */
export const LIVE = "live";

/** What the writer is looking at in the room. None of it is kept. */
export interface SetUi {
  order: number;
  line: number;
  selected: string | null;
  /** Just set down from the tray, which stays open for the next one. */
  fresh: string | null;
  /** Whose eyes. */
  eyes: string | null;
  /** What they are looking at. */
  target: string | null;
  /** Draw the way there on foot as well. */
  walking: boolean;
  /** The disagreement being shown. */
  reading: string | null;
  tool: Tool;
  carrying: Carrying | null;
  /** Where the pen is, in metres, and where the line it is drawing began. */
  pen: Point | null;
  from: Point | null;
  store: boolean;
  placeOpen: boolean;
  sun: boolean;
  hidden: boolean;
  /** How far the head is turned from where they face. */
  turn: number;
  pitch: number;
  wide: boolean;
  /** Walking about on one's own feet, away from anybody's eyes. */
  feet: Feet | null;
  /** The print, the world or the job that was picked from the row. */
  under: string | null;
  /** The whole drawing over it, and not only the people. */
  lines: boolean;
  /** What is being got ready to send. */
  docket: DocketFor | null;
  asking: AskFor | null;
  /** The slip for the writer's key is open. */
  keying: boolean;
  /** The last finished job that was looked at. */
  looked: string | null;
  /** What is marked on the page: the words that give something to this sense. */
  sense: SetSense | null;
  /** The scene is being run through, line after line. */
  running: "quiet" | "aloud" | null;
  /** Said aloud to a screen reader. */
  said: string;
}

export const newUi = (): SetUi => ({
  order: 0,
  line: 0,
  selected: null,
  fresh: null,
  eyes: null,
  target: null,
  walking: false,
  reading: null,
  tool: "move",
  carrying: null,
  pen: null,
  from: null,
  store: false,
  placeOpen: false,
  sun: true,
  hidden: true,
  turn: 0,
  pitch: 0,
  wide: false,
  feet: null,
  under: null,
  lines: false,
  docket: null,
  asking: null,
  keying: false,
  looked: null,
  sense: null,
  running: null,
  said: "",
});

/** The part of the ground the sheet shows: centimetres, and pixels to each. */
export interface SheetView {
  x: number;
  y: number;
  scale: number;
  width: number;
  height: number;
  /** The whole plan is in view and stays so. */
  fitted: boolean;
  /** Something is in the hand. */
  moving: boolean;
}

export type TrialSignal = Signal<NoSerialize<Trial> | undefined>;

/** What every part of the room is handed. */
export interface PartProps {
  desk: NoSerialize<SetDesk>;
  version: number;
  ui: SetUi;
  trial: TrialSignal;
  readOnly: boolean;
}

/** The scene as it stands, with whatever is in the hand put where it is held. */
export function looking(
  props: Pick<PartProps, "desk" | "version" | "ui" | "trial">,
): {
  stage: Stage;
  now: Now;
} | null {
  void props.version;
  const stage = props.desk?.stage(props.ui.order);
  if (!stage) return null;
  const line = Math.min(props.ui.line, stage.lines.length - 1);
  const trial = props.trial.value;
  const held = (id: string) =>
    trial?.plan?.pieces.find((piece) => piece.id === id)?.name;
  return {
    stage: trial?.plan
      ? { ...stage, called: (id) => held(id) ?? stage.called(id) }
      : stage,
    now: tried(stage, stage.at(line), trial),
  };
}

/** The sentence being looked at, in the words on the left. */
export const SENTENCE = '.set-line[aria-current="true"]';

/**
 * A key that has done its work goes, and takes the focus with it. The first of
 * these that is there gets it, so the keyboard is never left on nothing.
 */
export function refocus(...finds: string[]): void {
  const home =
    document.activeElement?.closest(
      ".scene-room, .set-line-slip, .set-beside",
    ) ?? document;
  let frames = 0;
  const look = () => {
    if (document.activeElement && document.activeElement !== document.body) {
      if (++frames < 30) requestAnimationFrame(look);
      return;
    }
    for (const find of [...finds, "[data-rest]"]) {
      const found = home.querySelector<HTMLElement>(find);
      if (found) return found.focus({ preventScroll: true });
    }
  };
  requestAnimationFrame(look);
}
