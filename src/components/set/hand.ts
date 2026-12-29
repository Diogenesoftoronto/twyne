/**
 * The hand at the sheet: what a press, a drag, a pinch or a key does to the
 * plan. Everything tried is held in `trial` and drawn from there, so a wall
 * being pushed is already in the way of somebody's eyes. It is kept when the
 * hand lets go.
 */
import { noSerialize } from "@qwik.dev/core";
import { onWall } from "../../utils/set/build";
import {
  putDown,
  putMark,
  putPersonDown,
  putPlan,
  takeAway,
  waiting,
} from "../../utils/set/changes";
import type { SetDesk } from "../../utils/set/desk";
import { CM, sheetOf } from "../../utils/set/drawing";
import {
  addRoom,
  addWall,
  changePiece,
  moveJoint,
  moveOpening,
  moveWall,
  nearestWall,
  newPiece,
  putOpening,
  settle,
  snapEnd,
  tidyPoint,
} from "../../utils/set/edit";
import {
  add,
  bearing,
  contains,
  distance,
  dot,
  rectangle,
  rightOf,
  rotate,
  scale,
  sub,
  turned,
  unit,
} from "../../utils/set/geometry";
import type {
  OpeningKind,
  PieceKind,
  Point,
  SetMark,
  SetPlan,
} from "../../utils/set/model";
import { footprint, KINDS } from "../../utils/set/pieces";
import { measure } from "../../utils/set/say";
import type { Stage, Trial } from "../../utils/set/stage";
import type { SetUi, SheetView, TrialSignal } from "./ui";

export interface Hold {
  desk: SetDesk;
  ui: SetUi;
  sheet: SheetView;
  trial: TrialSignal;
  readOnly: () => boolean;
  /** Open the slip about what is selected, with the keyboard in it. */
  inspect: () => void;
}

/** What a thing not yet put down is called, so its strokes hold still. */
const HELD = "held";
const PAD = { top: 58, side: 26, bottom: 46 };
/** On a phone the tools have a row of their own over the sheet. */
const NARROW = { width: 520, top: 84, side: 10 };
const [CLOSEST, FURTHEST] = [0.04, 5];

/** The plan and every mark in the scene, so nothing jumps from line to line. */
export function groundOf(stage: Stage, line: number) {
  const box = sheetOf(stage.at(line).set, 0.35);
  for (const moment of stage.scene.moments)
    for (const mark of Object.values(moment.marks))
      if (mark) {
        box.x0 = Math.min(box.x0, mark.at.x - 0.6);
        box.y0 = Math.min(box.y0, mark.at.y - 0.6);
        box.x1 = Math.max(box.x1, mark.at.x + 0.6);
        box.y1 = Math.max(box.y1, mark.at.y + 0.6);
      }
  return box;
}

const padOf = (width: number) => (width < NARROW.width ? NARROW : PAD);

/** What can be seen of the paper round the plan when all of it is on the sheet. */
export function paperOf(stage: Stage, line: number, width: number, px: number) {
  const box = groundOf(stage, line);
  const [x, y] = [padOf(width).side * px, PAD.bottom * px];
  return { x0: box.x0 - x, y0: box.y0 - y, x1: box.x1 + x, y1: box.y1 + y };
}

export function fit(sheet: SheetView, stage: Stage, line: number): void {
  if (!sheet.width || !sheet.height) return;
  const box = groundOf(stage, line);
  const [wide, deep] = [(box.x1 - box.x0) * CM, (box.y1 - box.y0) * CM];
  const { top, side } = padOf(sheet.width);
  const room = {
    x: Math.max(80, sheet.width - side * 2),
    y: Math.max(80, sheet.height - top - PAD.bottom),
  };
  sheet.scale = Math.max(CLOSEST, Math.min(1.7, room.x / wide, room.y / deep));
  sheet.x = ((box.x0 + box.x1) / 2) * CM - sheet.width / 2 / sheet.scale;
  sheet.y = ((box.y0 + box.y1) / 2) * CM - (top + room.y / 2) / sheet.scale;
}

/** Closer or further, about a point on the sheet that stays where it is. */
export function zoom(sheet: SheetView, by: number, at?: Point): void {
  const on = at ?? { x: sheet.width / 2, y: sheet.height / 2 };
  const next = Math.max(CLOSEST, Math.min(FURTHEST, sheet.scale * by));
  sheet.x += on.x / sheet.scale - on.x / next;
  sheet.y += on.y / sheet.scale - on.y / next;
  sheet.scale = next;
  sheet.fitted = false;
}

type Grab =
  | { do: "pan"; x: number; y: number }
  | {
      do: "piece" | "person" | "opening" | "wall" | "joint" | "turn" | "size";
      id: string;
      off: Point;
      at: Point;
    }
  | { do: "draw"; began: boolean };

/** Sat down on, when they are let go over a chair; up again when taken off it. */
function seated(stage: Stage, plan: SetPlan, mark: SetMark): SetMark {
  const seat = [...plan.pieces]
    .reverse()
    .find(
      (piece) => KINDS[piece.kind].seat && contains(footprint(piece), mark.at),
    );
  if (!seat || mark.pose === "lying" || mark.pose === "kneeling")
    return !seat && mark.pose === "sitting"
      ? { ...mark, pose: "standing" }
      : mark;
  const across = rotate({ x: 1, y: 0 }, seat.turn);
  const room = Math.max(0, seat.w / 2 - 0.25);
  const along = Math.max(
    -room,
    Math.min(room, dot(sub(mark.at, seat.at), across)),
  );
  return {
    at: tidyPoint(add(seat.at, scale(across, along)), 0.01),
    facing: turned(seat.turn + 180),
    pose: "sitting",
  };
}

export function handOn(root: HTMLElement, hold: Hold): () => void {
  const { desk, ui, sheet, trial } = hold;
  const pointers = new Map<number, Point>();
  let pinch: { gap: number; middle: Point } | null = null;
  let grab: Grab | null = null;
  let start: Point = { x: 0, y: 0 };
  let moved = false;
  let frame = 0;
  let last: { x: number; y: number; free: boolean } | null = null;

  const stage = () => desk.stage(ui.order);
  const line = () =>
    Math.max(0, Math.min(ui.line, (stage()?.lines.length ?? 1) - 1));
  const now = () => stage()?.at(line()) ?? null;
  const reach = () => 13 / (sheet.scale * CM);
  const onSheet = (at: Point): Point => {
    const box = root.getBoundingClientRect();
    return {
      x: (sheet.x + (at.x - box.left) / sheet.scale) / CM,
      y: (sheet.y + (at.y - box.top) / sheet.scale) / CM,
    };
  };
  const hold_ = (next: Trial | null) => {
    trial.value = next ? noSerialize(next) : undefined;
  };
  const jointAt = (id: string): Point | null => {
    const [wall, end] = [id.slice(0, -2), id.slice(-1) as "a" | "b"];
    return stage()?.plan.walls.find((item) => item.id === wall)?.[end] ?? null;
  };
  const where = (kind: string, id: string): Point | null => {
    const open = now();
    if (!open) return null;
    if (kind === "person") return open.staging.marks[id]?.at ?? null;
    if (kind === "piece" || kind === "size")
      return open.set.plan.pieces.find((item) => item.id === id)?.at ?? null;
    if (kind === "joint") return jointAt(id);
    if (kind === "opening") {
      const opening = open.set.plan.openings.find((item) => item.id === id);
      const foot = opening && open.set.feet.get(opening.wall);
      return opening && foot ? onWall(foot, opening.at) : null;
    }
    return { x: 0, y: 0 };
  };

  /** `moved`: it was only being moved, so the tray stays if it has slips left. */
  const select = (id: string | null, moved = false) => {
    if (moved && ui.selected === id) return;
    ui.selected = id;
    ui.fresh = moved ? id : null;
    ui.placeOpen = false;
  };

  /* ── What is being tried ───────────────────────────────────────── */

  /** What the pen would do here: a door in the nearest wall, a chair, a person. */
  const tryAt = (at: Point): void => {
    const open = stage();
    if (!open) return;
    const { plan } = open;
    if (ui.carrying) {
      const { kind, name, id = HELD } = ui.carrying;
      if (kind === "person") {
        const mark: SetMark = {
          at: tidyPoint(at),
          facing: facingFor(open, id, at),
          pose: "standing",
        };
        return hold_({
          marks: { [id]: seated(open, plan, mark) },
        });
      }
      if (kind === "door" || kind === "window" || kind === "gap")
        return tryOpening(plan, kind, at);
      const piece = settle(plan, {
        ...newPiece(kind as PieceKind, name, tidyPoint(at)),
        id: HELD,
      });
      return hold_({ plan: { ...plan, pieces: [...plan.pieces, piece] } });
    }
    if (ui.tool === "door" || ui.tool === "window" || ui.tool === "gap")
      tryOpening(plan, ui.tool, at);
  };
  const tryOpening = (plan: SetPlan, kind: OpeningKind, at: Point) => {
    const near = nearestWall(plan, at, Math.max(0.8, reach() * 3));
    const put =
      near && putOpening(plan, kind, near.wall.id, near.at, { id: HELD });
    hold_(put ? { plan: put.plan } : null);
  };
  const facingFor = (open: Stage, person: string, at: Point): number => {
    const here = open.at(line());
    const known = here.staging.marks[person];
    if (known) return known.facing;
    const [other] = [...here.set.bodies.values()].filter(
      (body) => body.id !== person,
    );
    return other ? Math.round(bearing(at, other.at)) % 360 : 180;
  };

  const drag = (
    held: Extract<Grab, { id: string }>,
    at: Point,
    free: boolean,
  ): void => {
    const open = stage();
    const here = now();
    if (!open || !here) return;
    const { plan } = open;
    const to = sub(at, held.off);
    switch (held.do) {
      case "person": {
        const mark = here.staging.marks[held.id];
        if (mark)
          hold_({
            marks: {
              [held.id]: seated(open, plan, { ...mark, at: tidyPoint(to) }),
            },
          });
        return;
      }
      case "piece": {
        const piece = plan.pieces.find((item) => item.id === held.id);
        if (!piece) return;
        const put = { ...piece, at: tidyPoint(to) };
        const settled = free ? put : settle(plan, put, Math.max(0.12, reach()));
        // What stands on it goes with it.
        const by = sub(settled.at, piece.at);
        const top = piece.base + piece.h;
        const riding = KINDS[piece.kind].small
          ? []
          : plan.pieces.filter(
              (item) =>
                item.id !== piece.id &&
                Math.abs(item.base - top) < 0.02 &&
                contains(footprint(piece), item.at),
            );
        let next = changePiece(plan, piece.id, settled);
        for (const item of riding)
          next = changePiece(next, item.id, { at: add(item.at, by) });
        return hold_({ plan: next });
      }
      case "opening":
        return hold_({ plan: moveOpening(plan, held.id, to) });
      case "wall": {
        const wall = plan.walls.find((item) => item.id === held.id);
        if (!wall) return;
        const out = rightOf(unit(sub(wall.b, wall.a)));
        const by = Math.round(dot(sub(at, held.at), out) / 0.05) * 0.05;
        return hold_({ plan: moveWall(plan, held.id, by) });
      }
      case "joint": {
        const from = jointAt(held.id);
        if (!from) return;
        const [id, end] = [held.id.slice(0, -2), held.id.slice(-1)];
        const wall = plan.walls.find((item) => item.id === id);
        const other = wall && (end === "a" ? wall.b : wall.a);
        const rest: SetPlan = {
          ...plan,
          walls: plan.walls.filter(
            (item) =>
              distance(item.a, from) > 0.06 && distance(item.b, from) > 0.06,
          ),
        };
        return hold_({
          plan: moveJoint(
            plan,
            from,
            free || !other ? tidyPoint(to) : snapEnd(rest, to, other, reach()),
          ),
        });
      }
      case "turn": {
        const mark = here.staging.marks[held.id];
        const piece = plan.pieces.find((item) => item.id === held.id);
        const middle = mark?.at ?? piece?.at;
        if (!middle || distance(middle, at) < 0.05) return;
        const way = turned(
          Math.round(bearing(middle, at) / (free ? 1 : 5)) * (free ? 1 : 5),
        );
        if (mark)
          return hold_({ marks: { [held.id]: { ...mark, facing: way } } });
        return hold_({
          plan: changePiece(plan, held.id, { turn: turned(way + 180) }),
        });
      }
      case "size": {
        const piece = plan.pieces.find((item) => item.id === held.id);
        if (!piece) return;
        // The back left corner stays where it is.
        const [corner] = rectangle(piece.at, piece.w, piece.d, piece.turn);
        const local = rotate(sub(at, corner), -piece.turn);
        const w = Math.max(0.1, Math.round(local.x / 0.05) * 0.05);
        const d = Math.max(0.05, Math.round(local.y / 0.05) * 0.05);
        const size = {
          w: Math.round(w * 100) / 100,
          d: Math.round(d * 100) / 100,
        };
        return hold_({
          plan: changePiece(plan, held.id, {
            ...size,
            at: tidyPoint(
              add(corner, rotate({ x: size.w / 2, y: size.d / 2 }, piece.turn)),
              0.01,
            ),
          }),
        });
      }
    }
  };

  const LABEL: Record<string, string> = {
    piece: "Moved",
    opening: "Moved",
    wall: "Pushed a wall",
    joint: "Moved a corner",
    turn: "Turned",
    size: "Made a new size for",
  };

  const keep = (held: Extract<Grab, { id: string }>): void => {
    const tried = trial.value;
    const open = stage();
    hold_(null);
    if (!tried || !open) return;
    const name = open.called(held.id);
    if (tried.marks?.[held.id])
      putMark(
        desk,
        ui.order,
        line(),
        held.id,
        tried.marks[held.id],
        held.do === "turn" ? `Turned ${name}` : `Moved ${name}`,
      );
    else if (tried.plan)
      putPlan(
        desk,
        ui.order,
        held.do === "wall" || held.do === "joint"
          ? LABEL[held.do]
          : `${LABEL[held.do]} ${name}`,
        tried.plan,
      );
    tell(held.id);
  };

  /** What a screen reader hears after something has moved. */
  const tell = (id: string): void => {
    const open = stage();
    const here = now();
    if (!open || !here) return;
    const at =
      here.staging.marks[id]?.at ??
      open.plan.pieces.find((item) => item.id === id)?.at;
    if (!at) return;
    const [near] = [
      ...open.plan.pieces
        .filter((item) => item.id !== id)
        .map((item) => ({ id: item.id, away: distance(item.at, at) })),
      ...[...here.set.bodies.values()]
        .filter((body) => body.id !== id)
        .map((body) => ({ id: body.id, away: distance(body.at, at) })),
    ].sort((p, q) => p.away - q.away);
    ui.said = `${open.called(id)}${near ? `, ${measure(near.away, open.units)} from ${open.called(near.id)}` : ""}`;
  };

  /* ── Putting down ──────────────────────────────────────────────── */

  const press = (at: Point): void => {
    const open = stage();
    if (!open || hold.readOnly()) return;
    if (ui.carrying) {
      const { kind, name, id, tray } = ui.carrying;
      const tried = trial.value;
      hold_(null);
      ui.carrying = null;
      if (kind === "person") {
        const mark = tried?.marks?.[id ?? HELD];
        const put = (person: string) => {
          if (mark)
            putMark(
              desk,
              ui.order,
              line(),
              person,
              mark,
              `Put ${name} on a mark`,
            );
          else putPersonDown(desk, ui.order, line(), person, tidyPoint(at));
          select(person);
          tell(person);
        };
        // Somebody the story did not know until now.
        if (id) put(id);
        else void desk.addName("person", name).then(put);
        return;
      }
      const item = waiting(open).find((entry) => entry.key === tray) ?? {
        kind,
        name,
        count: 1,
        mentions: [],
      };
      const put = putDown(desk, ui.order, item, at);
      select(put);
      if (put) tell(put);
      else ui.said = "There is no wall here to put it in";
      return;
    }
    const { plan } = open;
    if (ui.tool === "room") {
      const to = snapEnd(plan, at, null, reach());
      if (!ui.from) ui.from = to;
      else {
        const next = addRoom(plan, ui.from, to);
        if (!next) return;
        putPlan(desk, ui.order, "Drew a room", next);
        ui.from = null;
        ui.tool = "move";
      }
    } else if (ui.tool === "wall") {
      const to = snapEnd(plan, at, ui.from, reach());
      if (!ui.from) ui.from = to;
      else {
        const next = addWall(plan, ui.from, to);
        if (!next) return;
        const closes = plan.walls.some(
          (wall) => distance(wall.a, to) < 0.06 || distance(wall.b, to) < 0.06,
        );
        putPlan(desk, ui.order, "Drew a wall", next.plan);
        // The next wall starts where this one ends, unless it met another.
        ui.from = closes ? null : to;
        select(closes ? next.id : null);
      }
    } else if (ui.tool !== "move") {
      const near = nearestWall(plan, at, Math.max(0.8, reach() * 3));
      const put = near && putOpening(plan, ui.tool, near.wall.id, near.at);
      hold_(null);
      if (!put) {
        ui.said = plan.walls.length
          ? "There is no room in the wall here"
          : "There is no wall yet to put it in";
        return;
      }
      putPlan(
        desk,
        ui.order,
        `Put in a ${ui.tool === "gap" ? "gap" : ui.tool}`,
        put.plan,
      );
      ui.tool = "move";
      select(put.id);
    }
  };

  /* ── The pointer ───────────────────────────────────────────────── */

  const down = (event: PointerEvent): void => {
    if (event.button > 1) return;
    const at = { x: event.clientX, y: event.clientY };
    pointers.set(event.pointerId, at);
    root.setPointerCapture(event.pointerId);
    if (pointers.size === 2) {
      const [p, q] = [...pointers.values()];
      pinch = {
        gap: Math.max(20, distance(p, q)),
        middle: { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 },
      };
      grab = null;
      hold_(null);
      sheet.moving = true;
      return;
    }
    start = at;
    moved = false;
    last = null;
    const on = onSheet(at);
    if (event.button === 1) {
      grab = { do: "pan", x: sheet.x, y: sheet.y };
      return;
    }
    if (ui.tool !== "move" && !hold.readOnly()) {
      root.focus({ preventScroll: true });
      const lines = ui.tool === "room" || ui.tool === "wall";
      const began = lines && !ui.from;
      if (began) press(on);
      else if (!lines) tryAt(on);
      ui.pen = on;
      grab = { do: "draw", began };
      return;
    }
    const grip = (event.target as Element).closest<HTMLElement>("[data-grip]");
    const cut = grip?.dataset.grip?.indexOf(":") ?? -1;
    if (!grip || cut < 0 || hold.readOnly()) {
      if (grip) select(grip.dataset.grip!.slice(cut + 1));
      else root.focus({ preventScroll: true });
      grab = { do: "pan", x: sheet.x, y: sheet.y };
      if (grip) grab = null;
      return;
    }
    grip.focus({ preventScroll: true });
    const kind = grip.dataset.grip!.slice(0, cut) as Extract<
      Grab,
      { id: string }
    >["do"];
    const id = grip.dataset.grip!.slice(cut + 1);
    const from = where(kind, id);
    grab = { do: kind, id, off: from ? sub(on, from) : { x: 0, y: 0 }, at: on };
  };

  const step = (): void => {
    frame = 0;
    if (!last) return;
    const at = onSheet(last);
    if (pinch) {
      const [p, q] = [...pointers.values()];
      if (!q) return;
      const box = root.getBoundingClientRect();
      const middle = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
      const gap = Math.max(20, distance(p, q));
      sheet.x -= (middle.x - pinch.middle.x) / sheet.scale;
      sheet.y -= (middle.y - pinch.middle.y) / sheet.scale;
      zoom(sheet, gap / pinch.gap, {
        x: middle.x - box.left,
        y: middle.y - box.top,
      });
      pinch = { gap, middle };
      return;
    }
    if (!grab) {
      // Nothing pressed: the pen goes where the pointer goes.
      if (ui.carrying) tryAt(at);
      else if (ui.tool === "wall" || ui.tool === "room")
        ui.pen = snapEnd(
          stage()?.plan ?? { walls: [], openings: [], pieces: [], roof: null },
          at,
          ui.tool === "wall" ? ui.from : null,
          reach(),
        );
      else if (ui.tool !== "move") tryAt(at);
      return;
    }
    if (!moved && Math.hypot(last.x - start.x, last.y - start.y) < 4) return;
    moved = true;
    sheet.moving = true;
    if (grab.do === "pan") {
      sheet.x = grab.x - (last.x - start.x) / sheet.scale;
      sheet.y = grab.y - (last.y - start.y) / sheet.scale;
      sheet.fitted = false;
    } else if (grab.do === "draw") {
      const plan = stage()?.plan;
      if (plan && (ui.tool === "room" || ui.tool === "wall"))
        ui.pen = snapEnd(
          plan,
          at,
          ui.tool === "wall" ? ui.from : null,
          reach(),
        );
      else tryAt(at);
    } else drag(grab, at, last.free);
  };

  const move = (event: PointerEvent): void => {
    if (pointers.has(event.pointerId))
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    last = { x: event.clientX, y: event.clientY, free: event.altKey };
    frame ||= requestAnimationFrame(step);
  };

  /** A wall is held by its ends, but is one thing. */
  const owner = (held: { do: string; id: string }): string =>
    held.do === "joint" ? held.id.slice(0, -2) : held.id;

  const up = (event: PointerEvent): void => {
    if (!pointers.delete(event.pointerId)) return;
    if (frame) {
      cancelAnimationFrame(frame);
      step();
    }
    if (pinch) {
      if (pointers.size < 2) pinch = null;
      sheet.moving = pointers.size > 0;
      return;
    }
    const held = grab;
    grab = null;
    sheet.moving = false;
    if (!held) return;
    const at = onSheet({ x: event.clientX, y: event.clientY });
    if (held.do === "pan") {
      if (!moved && event.button === 0) select(null);
    } else if (held.do === "draw") {
      const lines = ui.tool === "room" || ui.tool === "wall";
      if (!lines) press(at);
      else if (!held.began || moved) {
        press(at);
        // Pulled out in one stroke, so the next one starts afresh.
        if (held.began) ui.from = null;
      }
    } else if (moved) {
      keep(held);
      select(owner(held), true);
    } else {
      hold_(null);
      const id = owner(held);
      // A second press on somebody looks at the set through their eyes.
      if (held.do === "person" && ui.selected === id) ui.eyes = id;
      select(id);
    }
  };

  const lost = (event: PointerEvent): void => {
    if (!pointers.delete(event.pointerId)) return;
    grab = null;
    pinch = null;
    sheet.moving = false;
    hold_(null);
  };

  const leave = (): void => {
    if (!grab && (ui.carrying || ui.tool !== "move")) {
      hold_(null);
      ui.pen = null;
    }
  };

  /** Something pulled out of the tray with the finger still down on it. */
  const carried = (event: PointerEvent): void => {
    if (!ui.carrying || pointers.size) return;
    const box = root.getBoundingClientRect();
    const over =
      event.clientX > box.left &&
      event.clientX < box.right &&
      event.clientY > box.top &&
      event.clientY < box.bottom;
    const { down, out } = ui.carrying;
    const here = { x: event.clientX, y: event.clientY };
    if (event.type === "pointermove") {
      if (over && event.buttons && (out || !down || distance(down, here) > 8)) {
        ui.carrying.out = true;
        last = { ...here, free: false };
        frame ||= requestAnimationFrame(step);
      }
    } else if (over && out && event.type === "pointerup") {
      ui.store = false;
      press(onSheet(here));
    } else {
      ui.carrying = null;
      hold_(null);
    }
  };

  const wheel = (event: WheelEvent): void => {
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      const box = root.getBoundingClientRect();
      zoom(sheet, Math.exp(-event.deltaY * 0.0032), {
        x: event.clientX - box.left,
        y: event.clientY - box.top,
      });
    } else if (!sheet.fitted) {
      event.preventDefault();
      sheet.x += event.deltaX / sheet.scale;
      sheet.y += event.deltaY / sheet.scale;
    }
  };

  /* ── The keyboard ──────────────────────────────────────────────── */

  const ARROWS: Record<string, Point> = {
    ArrowLeft: { x: -1, y: 0 },
    ArrowRight: { x: 1, y: 0 },
    ArrowUp: { x: 0, y: -1 },
    ArrowDown: { x: 0, y: 1 },
  };

  const turnBy = (id: string, by: number): void => {
    const open = stage();
    const mark = now()?.staging.marks[id];
    const piece = open?.plan.pieces.find((item) => item.id === id);
    if (mark)
      putMark(
        desk,
        ui.order,
        line(),
        id,
        { ...mark, facing: turned(mark.facing + by) },
        `Turned ${open!.called(id)}`,
        `turn:${id}`,
      );
    else if (piece)
      putPlan(
        desk,
        ui.order,
        `Turned ${open!.called(id)}`,
        changePiece(open!.plan, id, { turn: turned(piece.turn + by) }),
        `turn:${id}`,
      );
  };

  const nudge = (kind: string, id: string, way: Point, far: boolean): void => {
    const open = stage();
    const here = now();
    if (!open || !here) return;
    const { plan } = open;
    const by = scale(way, far ? 1 : 0.1);
    const run = `move:${id}`;
    const label = `Moved ${open.called(id)}`;
    if (kind === "person") {
      const mark = here.staging.marks[id];
      if (mark)
        putMark(
          desk,
          ui.order,
          line(),
          id,
          { ...mark, at: tidyPoint(add(mark.at, by), 0.01) },
          label,
          run,
        );
    } else if (kind === "piece") {
      const piece = plan.pieces.find((item) => item.id === id);
      if (!piece) return;
      const put = { ...piece, at: tidyPoint(add(piece.at, by), 0.01) };
      putPlan(
        desk,
        ui.order,
        label,
        changePiece(
          plan,
          id,
          KINDS[piece.kind].small ? settle(plan, put) : put,
        ),
        run,
      );
    } else if (kind === "opening") {
      const from = where(kind, id);
      if (from)
        putPlan(
          desk,
          ui.order,
          label,
          moveOpening(plan, id, add(from, by)),
          run,
        );
    } else if (kind === "wall") {
      const wall = plan.walls.find((item) => item.id === id);
      if (wall)
        putPlan(
          desk,
          ui.order,
          "Pushed a wall",
          moveWall(plan, id, dot(by, rightOf(unit(sub(wall.b, wall.a))))),
          run,
        );
    } else if (kind === "joint") {
      const from = jointAt(id);
      if (from)
        putPlan(
          desk,
          ui.order,
          "Moved a corner",
          moveJoint(plan, from, tidyPoint(add(from, by), 0.01)),
          run,
        );
    } else if (kind === "turn") turnBy(id, (way.x || way.y) * (far ? 45 : 5));
    else if (kind === "size") {
      const piece = plan.pieces.find((item) => item.id === id);
      if (piece)
        putPlan(
          desk,
          ui.order,
          `Made a new size for ${open.called(id)}`,
          changePiece(plan, id, {
            w: Math.max(0.1, Math.round((piece.w + by.x) * 100) / 100),
            d: Math.max(0.05, Math.round((piece.d + by.y) * 100) / 100),
          }),
          run,
        );
    }
    tell(id);
  };

  const key = (event: KeyboardEvent): void => {
    if (event.ctrlKey || event.metaKey) return;
    const target = event.target as HTMLElement;
    const way = ARROWS[event.key];
    const grip = target.closest<HTMLElement>("[data-grip]")?.dataset.grip;
    if (grip && ui.tool === "move" && !ui.carrying) {
      if (hold.readOnly()) return;
      const cut = grip.indexOf(":");
      const [kind, id] = [grip.slice(0, cut), grip.slice(cut + 1)];
      if (way) nudge(kind, id, way, event.shiftKey);
      else if (event.key === "[" || event.key === "]")
        turnBy(id, event.key === "[" ? -15 : 15);
      else if (event.key === "Delete" || event.key === "Backspace") {
        takeAway(desk, ui.order, kind === "joint" ? id.slice(0, -2) : id);
        select(null);
        root.focus({ preventScroll: true });
      } else return;
      event.preventDefault();
      return;
    }
    const drawing = ui.tool !== "move" || !!ui.carrying;
    if (way && drawing) {
      const from = ui.pen ?? onSheet(middleOfSheet());
      ui.pen = tidyPoint(add(from, scale(way, event.shiftKey ? 1 : 0.1)), 0.1);
      if (ui.carrying || (ui.tool !== "wall" && ui.tool !== "room"))
        tryAt(ui.pen);
      follow(ui.pen);
    } else if (way) {
      sheet.x += (way.x * 48) / sheet.scale;
      sheet.y += (way.y * 48) / sheet.scale;
      sheet.fitted = false;
    } else if (drawing && (event.key === "Enter" || event.key === " ")) {
      const at = ui.pen ?? onSheet(middleOfSheet());
      if (!ui.pen) tryAt(at);
      press(at);
      if (ui.tool !== "move") ui.pen = at;
    } else return;
    event.preventDefault();
  };

  const middleOfSheet = (): Point => {
    const box = root.getBoundingClientRect();
    return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  };
  /** Keep the pen on the part of the sheet that shows. */
  const follow = (at: Point): void => {
    const x = (at.x * CM - sheet.x) * sheet.scale;
    const y = (at.y * CM - sheet.y) * sheet.scale;
    const over = (value: number, size: number) =>
      value < 30 ? value - 30 : value > size - 30 ? value - size + 30 : 0;
    const [dx, dy] = [over(x, sheet.width), over(y, sheet.height)];
    if (!dx && !dy) return;
    sheet.x += dx / sheet.scale;
    sheet.y += dy / sheet.scale;
    sheet.fitted = false;
  };

  /** Enter or Space on a thing: the pointer's presses are read above. */
  const click = (event: MouseEvent): void => {
    if (event.detail !== 0) return;
    const grip = (event.target as Element).closest<HTMLElement>("[data-grip]")
      ?.dataset.grip;
    if (!grip) return;
    const [kind, id] = [
      grip.slice(0, grip.indexOf(":")),
      grip.slice(grip.indexOf(":") + 1),
    ];
    select(owner({ do: kind, id }));
    hold.inspect();
  };
  const still = (event: Event): void => event.preventDefault();

  root.addEventListener("pointerdown", down);
  root.addEventListener("pointermove", move);
  root.addEventListener("pointerup", up);
  root.addEventListener("pointercancel", lost);
  root.addEventListener("pointerleave", leave);
  root.addEventListener("mousedown", still);
  root.addEventListener("wheel", wheel, { passive: false });
  root.addEventListener("keydown", key);
  root.addEventListener("click", click);
  document.addEventListener("pointermove", carried);
  document.addEventListener("pointerup", carried);
  document.addEventListener("pointercancel", carried);
  return () => {
    if (frame) cancelAnimationFrame(frame);
    hold_(null);
    root.removeEventListener("pointerdown", down);
    root.removeEventListener("pointermove", move);
    root.removeEventListener("pointerup", up);
    root.removeEventListener("pointercancel", lost);
    root.removeEventListener("pointerleave", leave);
    root.removeEventListener("mousedown", still);
    root.removeEventListener("wheel", wheel);
    root.removeEventListener("keydown", key);
    root.removeEventListener("click", click);
    document.removeEventListener("pointermove", carried);
    document.removeEventListener("pointerup", carried);
    document.removeEventListener("pointercancel", carried);
  };
}
