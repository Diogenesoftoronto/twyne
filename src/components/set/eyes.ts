/** Where the writer is looking from, and what is laid under the drawing. */
import type { NoSerialize } from "@qwik.dev/core";
import type { Press } from "../../utils/set/atlas/press";
import type { Print, World } from "../../utils/set/atlas/prints";
import { add, heading, scale, turned } from "../../utils/set/geometry";
import { strolled } from "../../utils/set/spots";
import type { Now, Stage } from "../../utils/set/stage";
import { EYE_FOV, type Camera } from "../../utils/set/view";
import { PACE } from "../../utils/set/walk";
import { looking, type PartProps, type SetUi } from "./ui";

/** From somebody's eyes, or on one's own feet. */
export function cameraOf(
  now: Now,
  ui: Pick<SetUi, "eyes" | "turn" | "pitch" | "feet">,
  width: number,
  height: number,
): Camera | null {
  const { feet } = ui;
  if (feet)
    return {
      at: { ...feet.at, z: feet.up },
      heading: feet.heading,
      pitch: ui.pitch,
      fov: feet.lens ?? EYE_FOV,
      width,
      height,
    };
  const body = ui.eyes ? now.set.bodies.get(ui.eyes) : undefined;
  return body
    ? {
        at: body.eye,
        heading: turned(body.facing + ui.turn),
        pitch: Math.max(-60, Math.min(60, ui.pitch - 4)),
        fov: EYE_FOV,
        width,
        height,
      }
    : null;
}

export function underneath(
  press: NoSerialize<Press>,
  id: string | null,
): { print?: Print; world?: World } {
  if (!press || !id) return {};
  return {
    print: press.shelf.prints.find((print) => print.id === id),
    world: press.shelf.worlds.find((world) => world.id === id),
  };
}

/** The views of a room that were painted together. */
export const roundOf = (press: NoSerialize<Press>, round: string): Print[] =>
  press?.shelf.prints.filter((print) => print.round === round) ?? [];

/** The place is to look the same from wherever it is painted. */
export function lastLook(
  press: NoSerialize<Press>,
  { place, scene }: Pick<Stage, "place" | "scene">,
): string | null {
  const last = press?.shelf.prints
    .filter(
      (print) =>
        print.from === "plan" &&
        print.placeId === place?.id &&
        print.stateId === scene.stateId,
    )
    .at(-1);
  return last?.round ? roundOf(press, last.round)[0].id : (last?.id ?? null);
}

/** One look, taken where it was taken. A photograph is matched by walking. */
export const fixed = (print: Print | undefined): print is Print =>
  !!print && print.from !== "photograph";

/** Let go of the picture and walk on from where it was taken. */
export function stepOut(ui: SetUi, camera: Camera): void {
  ui.feet = {
    at: { x: camera.at.x, y: camera.at.y },
    up: camera.at.z,
    heading: camera.heading,
  };
  ui.pitch = camera.pitch;
  ui.under = null;
}

/** Degrees in a second. */
const SPIN = 75;

/**
 * Some seconds on one's own feet, at a walk: ahead, to the right, and turning
 * to the right, each from −1 to 1. Walls and furniture are walked along.
 */
export function walkOn(
  props: Pick<PartProps, "desk" | "version" | "ui" | "trial"> & {
    press?: NoSerialize<Press>;
  },
  ahead: number,
  aside: number,
  turn: number,
  seconds: number,
): void {
  const { ui } = props;
  const here = looking(props);
  const { print } = underneath(props.press, ui.under);
  const camera = fixed(print)
    ? print.camera
    : here && cameraOf(here.now, ui, 16, 9);
  if (!here || !camera) return;
  if (fixed(print)) ui.under = null;
  const facing = turned(camera.heading + turn * SPIN * seconds);
  const way = heading(facing);
  const far = PACE.walk * seconds;
  ui.pitch = camera.pitch;
  ui.feet = {
    ...(ui.feet ?? { up: camera.at.z }),
    at: strolled(
      here.now.set,
      { x: camera.at.x, y: camera.at.y },
      add(scale(way, ahead * far), scale({ x: -way.y, y: way.x }, aside * far)),
    ),
    heading: facing,
  };
}

/** Stand where somebody stands again, with nothing laid under it. */
export function standAs(ui: SetUi, id: string | null): void {
  ui.eyes = id;
  ui.turn = 0;
  ui.pitch = 0;
  ui.feet = null;
  ui.under = null;
}

/** Leave the large view as it was found. */
export function comeBack(ui: SetUi): void {
  ui.wide = false;
  ui.feet = null;
  ui.under = null;
  ui.docket = null;
  ui.asking = null;
  ui.keying = false;
  ui.pitch = 0;
}
