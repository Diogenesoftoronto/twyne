import {
  $,
  component$,
  useSignal,
  useStore,
  useVisibleTask$,
  type QRL,
} from "@qwik.dev/core";
import { onWall, wallLength } from "../../utils/set/build";
import { putPlace } from "../../utils/set/changes";
import {
  CM,
  drawField,
  drawGhost,
  drawHidden,
  drawLine,
  drawPlan,
  drawRing,
  drawSteps,
  drawSun,
  labelSpots,
  scaleBar,
} from "../../utils/set/drawing";
import {
  add,
  bearing,
  distance,
  heading,
  rotate,
  turned,
} from "../../utils/set/geometry";
import type { Point, SetPiece } from "../../utils/set/model";
import { KINDS } from "../../utils/set/pieces";
import { measure } from "../../utils/set/say";
import { eyesOf, look } from "../../utils/set/sight";
import type { Now, Stage } from "../../utils/set/stage";
import { compass } from "../../utils/set/sun";
import { moveBetween, routeTo } from "../../utils/set/walk";
import { Icon } from "../ui/icon";
import { bodiesOn } from "./bodies";
import { Glyph } from "./glyph";
import { fit, groundOf, handOn, paperOf, zoom } from "./hand";
import { planSaid } from "./set-mini";
import { looking, type PartProps, type SetUi, type SheetView } from "./ui";

interface LayerProps extends PartProps {
  grain: number;
}

const SunLayer = component$<LayerProps>((props) => {
  const here = looking(props);
  return (
    <g
      dangerouslySetInnerHTML={
        here?.stage.place && props.ui.sun
          ? drawSun(
              here.now.set,
              here.now.toward,
              here.now.sun.altitude,
              props.grain,
            )
          : ""
      }
    />
  );
});

const HiddenLayer = component$<LayerProps>((props) => {
  const here = looking(props);
  const eyes = props.ui.eyes && here && eyesOf(here.now.set, props.ui.eyes);
  return (
    <g
      dangerouslySetInnerHTML={
        eyes && props.ui.hidden
          ? drawHidden(here.now.set, eyes, props.grain)
          : ""
      }
    />
  );
});

const PlanLayer = component$<LayerProps>((props) => {
  const here = looking(props);
  return (
    <g
      dangerouslySetInnerHTML={here ? drawPlan(here.now.set, props.grain) : ""}
    />
  );
});

/** Sight-lines, footprints and the pencil ring round what is selected. */
const LineLayer = component$<LayerProps>((props) => {
  const here = looking(props);
  const { ui, grain } = props;
  let drawn = "";
  if (here?.stage.place) {
    const { stage, now } = here;
    const reading = stage
      .readings(ui.line)
      .find((entry) => entry.key === ui.reading);
    const eyes = ui.eyes ? eyesOf(now.set, ui.eyes) : null;
    if (eyes) drawn += drawField(eyes, 1.5, grain);
    for (const { id, from, to } of now.moves) {
      const at = now.set.bodies.get(id)?.at;
      const way = from && to && at ? moveBetween(now.set, from.at, at) : null;
      if (way) drawn += drawSteps(way.points, grain);
    }
    if (reading) {
      if (reading.way) drawn += drawSteps(reading.way.points, grain);
      if (reading.line3)
        drawn += drawLine(
          reading.line3.from,
          reading.line3.to,
          reading.line3.stop?.at ?? null,
          grain,
        );
    } else if (eyes && ui.target) {
      const seen = look(now.set, eyes.id, ui.target);
      if (seen?.mirror)
        drawn +=
          drawLine(seen.from, seen.mirror.at, null, grain) +
          drawLine(seen.mirror.at, seen.to, null, grain);
      else if (seen)
        drawn += drawLine(
          seen.from,
          seen.to,
          seen.clear === "none" ? (seen.stop?.at ?? null) : null,
          grain,
        );
      const way = ui.walking
        ? routeTo(now.set, now.set.bodies.get(eyes.id)!.at, ui.target)
        : null;
      if (way) drawn += drawSteps(way.points, grain);
    }
    if (ui.selected) drawn += drawRing(now.set, ui.selected, grain);
    if (ui.carrying)
      drawn += drawRing(now.set, ui.carrying.id ?? "held", grain);
    else if (ui.tool !== "move") drawn += drawRing(now.set, "held", grain);
  }
  if (ui.from && ui.pen)
    drawn += drawGhost(ui.from, ui.pen, ui.tool === "room", grain);
  return <g dangerouslySetInnerHTML={drawn} />;
});

const PeopleLayer = component$<LayerProps>((props) => {
  const here = looking(props);
  return <g>{here && bodiesOn(here.now, props.grain, props.ui.eyes)}</g>;
});

/* ── Names, and something to take hold of ───────────────────────── */

const on = ({ x, y }: Point) => ({
  left: `calc(${x.toFixed(3)} * var(--m))`,
  top: `calc(${y.toFixed(3)} * var(--m))`,
});

const POSE = {
  standing: "standing",
  sitting: "sitting",
  kneeling: "kneeling",
  lying: "lying down",
} as const;

/** Everything on the plan as something to press, push and move with the keys. */
const Grips = component$<PartProps & { grain: number; wide: number }>(
  (props) => {
    const here = looking(props);
    if (!here?.stage.place) return null;
    const { ui, grain } = props;
    const { stage, now } = here;
    const { plan } = now.set;
    const { units } = stage;
    const close = grain < 2.6;
    const walls =
      ui.selected && plan.walls.some((wall) => wall.id === ui.selected)
        ? [ui.selected]
        : [];
    const drawing = ui.tool === "wall";
    const picked = plan.pieces.find((piece) => piece.id === ui.selected);
    const body = ui.selected ? now.set.bodies.get(ui.selected) : undefined;
    const handle = (at: Point, way: number, reach: number) => ({
      left: `calc(${at.x.toFixed(3)} * var(--m) + ${heading(way).x.toFixed(4)} * max(${reach} * var(--m), 2.6rem))`,
      top: `calc(${at.y.toFixed(3)} * var(--m) + ${heading(way).y.toFixed(4)} * max(${reach} * var(--m), 2.6rem))`,
    });
    const things = plan.pieces.filter((piece) => piece.id !== "held");
    const people = [...now.set.bodies.values()];
    const loose = !props.readOnly && ui.tool === "move";

    const plain = (piece: SetPiece) =>
      ["chair", "stool", "lamp", "rug"].includes(piece.kind) ||
      (KINDS[piece.kind].small ?? false);
    const spots = labelSpots(
      now.set,
      grain,
      (piece) => close && !plain(piece),
      stage.called,
      paperOf(stage, ui.line, props.wide, grain / CM),
    );

    // One list: a list of its own for each kind would let one emptying take the focus from the next.
    const all = [
      ...things.map((piece) => {
        const spot = spots.get(piece.id)!;
        const shown =
          ui.selected === piece.id ||
          ui.target === piece.id ||
          (close && !plain(piece) && !spot.crowded);
        return (
          <span
            key={`name-${piece.id}`}
            class={["set-name", { "set-name--on": shown }]}
            data-of={piece.id}
            aria-hidden="true"
            style={{ ...on(spot.at), "--turn": `${spot.turn}deg` }}
          >
            {piece.name}
          </span>
        );
      }),
      ...plan.walls.map((wall) => (
        <button
          key={wall.id}
          type="button"
          class="set-grip set-grip--wall"
          data-grip={`wall:${wall.id}`}
          aria-current={ui.selected === wall.id ? "true" : undefined}
          aria-label={`Wall, ${measure(wallLength(wall), units)}`}
          aria-describedby="set-keys"
          style={{
            ...on({
              x: (wall.a.x + wall.b.x) / 2,
              y: (wall.a.y + wall.b.y) / 2,
            }),
            "--w": wallLength(wall).toFixed(3),
            "--d": wall.thick,
            "--turn": `${bearing(wall.a, wall.b) - 90}deg`,
          }}
        />
      )),
      ...plan.openings.flatMap((opening) => {
        const foot = now.set.feet.get(opening.wall);
        if (!foot || opening.id === "held") return [];
        const leaf = now.staging.leaves[opening.id] ?? opening.leaf;
        return [
          <button
            key={opening.id}
            type="button"
            class="set-grip set-grip--opening"
            data-grip={`opening:${opening.id}`}
            data-name={opening.name}
            aria-current={ui.selected === opening.id ? "true" : undefined}
            aria-label={`${opening.name}, ${opening.kind === "gap" ? "always open" : leaf}`}
            aria-describedby="set-keys"
            style={{
              ...on(onWall(foot, opening.at)),
              "--w": opening.width,
              "--d": Math.max(0.3, foot.wall.thick),
              "--turn": `${bearing({ x: 0, y: 0 }, foot.along) - 90}deg`,
            }}
          />,
        ];
      }),
      ...[...things]
        .sort((p, q) => q.w * q.d - p.w * p.d)
        .map((piece) => (
          <button
            key={piece.id}
            type="button"
            class={[
              "set-grip",
              "set-grip--piece",
              { "set-grip--small": KINDS[piece.kind].small },
            ]}
            data-grip={`piece:${piece.id}`}
            data-name={piece.name}
            aria-current={ui.selected === piece.id ? "true" : undefined}
            aria-label={`${piece.name}, ${measure(piece.w, units)} by ${measure(piece.d, units)}`}
            aria-describedby="set-keys"
            style={{
              ...on(piece.at),
              "--w": piece.w,
              "--d": piece.d,
              "--turn": `${piece.turn}deg`,
            }}
          />
        )),
      ...people.map((person) => (
        <button
          key={person.id}
          type="button"
          class="set-grip set-grip--person"
          data-grip={`person:${person.id}`}
          aria-current={ui.selected === person.id ? "true" : undefined}
          aria-label={`${stage.called(person.id)}, ${POSE[now.staging.marks[person.id]?.pose ?? "standing"]}, facing ${compass(person.facing - stage.place!.north)}`}
          aria-describedby="set-keys"
          title={
            ui.selected === person.id && ui.eyes !== person.id
              ? "Press again to look from here"
              : undefined
          }
          style={on(person.at)}
        />
      )),
      ...people.map((person) => (
        <span
          key={`name-${person.id}`}
          class={[
            "set-name set-name--person set-name--on",
            {
              "set-name--eyes": person.id === ui.eyes,
              "set-name--picked": person.id === ui.selected,
            },
          ]}
          aria-hidden="true"
          style={on(person.at)}
        >
          {stage.called(person.id)}
        </span>
      )),
      ...plan.walls
        .filter((wall) => drawing || walls.includes(wall.id))
        .flatMap((wall) =>
          (["a", "b"] as const).map((end) => (
            <button
              key={`${wall.id}.${end}`}
              type="button"
              class="set-grip set-grip--joint"
              data-grip={`joint:${wall.id}.${end}`}
              aria-label="Corner"
              aria-describedby="set-keys"
              style={on(wall[end])}
            />
          )),
        ),
    ];
    if (loose && body)
      all.push(
        <button
          key="turn"
          type="button"
          class="set-grip set-grip--turn"
          data-grip={`turn:${body.id}`}
          aria-label={`Turn ${stage.called(body.id)}`}
          title={`Turn ${stage.called(body.id)}`}
          style={{
            ...handle(body.at, body.facing, 0.82),
            "--turn": `${body.facing}deg`,
          }}
        />,
      );
    if (loose && picked)
      all.push(
        <button
          key="turn-piece"
          type="button"
          class="set-grip set-grip--turn"
          data-grip={`turn:${picked.id}`}
          aria-label={`Turn ${stage.called(picked.id)}`}
          title={`Turn ${stage.called(picked.id)}`}
          style={{
            ...handle(picked.at, picked.turn + 180, picked.d / 2 + 0.36),
            "--turn": `${turned(picked.turn + 180)}deg`,
          }}
        />,
        <button
          key="size"
          type="button"
          class="set-grip set-grip--size"
          data-grip={`size:${picked.id}`}
          aria-label={`Size of ${stage.called(picked.id)}`}
          title="Pull to a new size"
          style={on(
            add(
              picked.at,
              rotate({ x: picked.w / 2, y: picked.d / 2 }, picked.turn),
            ),
          )}
        />,
      );
    return <>{all}</>;
  },
);

/** How long the wall in the hand is, beside the pen. */
const Reach = component$<PartProps>((props) => {
  const { from, pen, tool } = props.ui;
  if (!pen || (tool !== "wall" && tool !== "room")) return null;
  const units = props.desk?.units ?? "metres";
  return (
    <>
      <i class="set-pen" style={on(pen)} aria-hidden="true" />
      {from && (
        <output class="set-reach" style={on(pen)}>
          {tool === "room"
            ? `${measure(Math.abs(pen.x - from.x), units)} × ${measure(Math.abs(pen.y - from.y), units)}`
            : measure(distance(from, pen), units)}
        </output>
      )}
    </>
  );
});

/* ── Scale and north ────────────────────────────────────────────── */

const Scale = component$<PartProps & { m: number }>((props) => {
  void props.version;
  const feet = props.desk?.units === "feet";
  const bar = scaleBar(props.m, feet ? 0.3048 : 1);
  return (
    <button
      type="button"
      class="set-scale focus-ring"
      title={feet ? "Measure in metres" : "Measure in feet"}
      onClick$={() =>
        props.desk?.setUnits(props.desk.units === "feet" ? "metres" : "feet")
      }
    >
      <svg
        width={bar.pixels + 6}
        height="12"
        viewBox={`-3 0 ${bar.pixels + 6} 12`}
        aria-hidden="true"
      >
        <path
          d={`M0 2.500V10.500M${bar.pixels / 2} 5V10.500M${bar.pixels} 2.500V10.500M-1.500 10.500 ${bar.pixels + 1.5} 10.200`}
        />
      </svg>
      {bar.count} {feet ? "ft" : "m"}
    </button>
  );
});

/** Which way is north. Turning it turns the sun, not the plan. */
const North = component$<PartProps>((props) => {
  const here = looking(props);
  const dial = useSignal<HTMLElement>();
  const held = useSignal<number | null>(null);
  const north = here?.stage.place?.north ?? 0;

  const point = $((event: PointerEvent, commit: boolean) => {
    const box = dial.value!.getBoundingClientRect();
    const way =
      Math.round(
        turned(
          (Math.atan2(
            event.clientX - box.left - box.width / 2,
            box.top + box.height / 2 - event.clientY,
          ) *
            180) /
            Math.PI,
        ) / 5,
      ) * 5;
    const place = props.desk?.stage(props.ui.order)?.place;
    if (commit && place) {
      held.value = null;
      putPlace(props.desk!, place.id, "Turned north", { north: way % 360 });
    } else held.value = way % 360;
  });

  if (!here?.stage.place) return null;
  const way = held.value ?? north;
  return (
    <button
      ref={dial}
      type="button"
      class="set-north focus-ring"
      role="slider"
      disabled={props.readOnly}
      aria-label="North on the plan"
      aria-valuemin={0}
      aria-valuemax={359}
      aria-valuenow={Math.round(way)}
      aria-valuetext={`${Math.round(way)} degrees clockwise from the top`}
      title="Which way is north. Turn it with a drag or the arrow keys"
      onPointerDown$={(event, element) => {
        element.setPointerCapture(event.pointerId);
        void point(event, false);
      }}
      onPointerMove$={(event) => {
        if (held.value !== null) void point(event, false);
      }}
      onPointerUp$={(event) => {
        if (held.value !== null) void point(event, true);
      }}
      onKeyDown$={(event) => {
        const by = { ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5 }[
          event.key
        ];
        const place = props.desk?.stage(props.ui.order)?.place;
        if (by && place)
          putPlace(
            props.desk!,
            place.id,
            "Turned north",
            { north: turned(place.north + by) },
            "north",
          );
      }}
    >
      <svg viewBox="-24 -24 48 48" width="48" height="48" aria-hidden="true">
        <g transform={`rotate(${way})`}>
          <path d="M0 -14 5.500 11.500 0.200 7.200 -5.300 11.700Z" />
          <path class="set-north__dark" d="M0 -14 0.200 7.200 -5.300 11.700Z" />
          <text y="-16" transform={`rotate(${-way} 0 -18.500)`}>
            N
          </text>
        </g>
      </svg>
    </button>
  );
});

/* ── The sheet ──────────────────────────────────────────────────── */

interface SetSheetProps extends PartProps {
  active: boolean;
  /** Put the keyboard into the slip about what is selected. */
  onInspect$: QRL<() => void>;
}

const inView = (sheet: SheetView, stage: Stage, line: number): boolean => {
  const box = groundOf(stage, line);
  return (
    box.x0 * CM >= sheet.x &&
    box.y0 * CM >= sheet.y &&
    box.x1 * CM <= sheet.x + sheet.width / sheet.scale &&
    box.y1 * CM <= sheet.y + sheet.height / sheet.scale
  );
};

const said = (stage: Stage, now: Now, ui: SetUi) =>
  `${planSaid(stage, now)}${ui.tool === "move" && !ui.carrying ? "" : " Arrow keys move the pen; Enter puts it down; Escape lets go."}`;

export const SetSheet = component$<SetSheetProps>((props) => {
  const host = useSignal<HTMLElement>();
  const sheet = useStore<SheetView>({
    x: -80,
    y: -80,
    scale: 0.8,
    width: 0,
    height: 0,
    fitted: true,
    moving: false,
  });
  const { ui } = props;

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    const root = track(() => host.value);
    const desk = track(() => props.desk);
    if (!track(() => props.active) || !root || !desk) return;
    const { onInspect$ } = props;
    const measure = new ResizeObserver(([entry]) => {
      sheet.width = entry.contentRect.width;
      sheet.height = entry.contentRect.height;
    });
    measure.observe(root);
    const letGo = handOn(root, {
      desk,
      ui,
      sheet,
      trial: props.trial,
      readOnly: () => props.readOnly,
      inspect: () => void onInspect$(),
    });
    cleanup(() => {
      measure.disconnect();
      letGo();
    });
  });

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track }) => {
    const [width] = [track(() => sheet.width), track(() => sheet.height)];
    const order = track(() => ui.order);
    track(() => props.version);
    track(() => sheet.fitted);
    const stage = props.desk?.stage(order);
    const of = `${order}:${stage?.place?.id}:${stage?.scene.stateId}:${width}:${sheet.height}`;
    if (!stage || !width) return;
    const changed = host.value?.dataset.shows !== of;
    if (
      changed &&
      !host.value?.dataset.shows?.startsWith(`${order}:${stage.place?.id}:`)
    )
      sheet.fitted = true;
    if (host.value) host.value.dataset.shows = of;
    if (
      sheet.fitted &&
      !sheet.moving &&
      (changed || !inView(sheet, stage, ui.line) || sheet.scale < 0.001)
    )
      fit(sheet, stage, ui.line);
  });

  const here = looking(props);
  // Steps, so the pen is only cut again when the sheet is clearly closer or further.
  const grain = 1.35 ** Math.round(Math.log(1 / sheet.scale) / Math.log(1.35));
  const layer = {
    desk: props.desk,
    version: props.version,
    ui,
    trial: props.trial,
    readOnly: props.readOnly,
  };
  const holding = ui.tool !== "move" || !!ui.carrying;
  return (
    <div
      class="set-sheet"
      data-moving={sheet.moving ? "" : undefined}
      data-tool={holding ? "pen" : "hand"}
    >
      <div
        ref={host}
        class="set-sheet__ground"
        tabIndex={0}
        role="group"
        aria-label={here ? said(here.stage, here.now, ui) : "The plan"}
      >
        <svg
          class="set-drawing"
          viewBox={`${sheet.x} ${sheet.y} ${Math.max(1, sheet.width / sheet.scale)} ${Math.max(1, sheet.height / sheet.scale)}`}
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <SunLayer {...layer} grain={grain} />
          <HiddenLayer {...layer} grain={grain} />
          <PlanLayer {...layer} grain={grain} />
          <LineLayer {...layer} grain={grain} />
          <PeopleLayer {...layer} grain={grain} />
        </svg>
        <div
          class="set-sheet__over"
          style={{
            "--m": `${(sheet.scale * CM).toFixed(2)}px`,
            transform: `translate(${(-sheet.x * sheet.scale).toFixed(1)}px, ${(-sheet.y * sheet.scale).toFixed(1)}px)`,
          }}
        >
          <Grips {...layer} grain={grain} wide={sheet.width} />
          <Reach {...layer} />
        </div>
      </div>
      <p id="set-keys" class="sr-only">
        Arrow keys move it 10 centimetres, with Shift a metre. [ and ] turn it.
        Enter opens its slip. Delete takes it away.
      </p>
      <div class="set-sheet__foot">
        {here?.stage.place && <Scale {...layer} m={sheet.scale * CM} />}
        <span
          class="set-sheet__zoom"
          role="group"
          aria-label="Closer or further"
        >
          <button
            type="button"
            class="tool-btn"
            aria-label="Further off"
            title="Further off"
            onClick$={() => zoom(sheet, 1 / 1.3)}
          >
            <Icon name="section-divider" size={15} />
          </button>
          <button
            type="button"
            class="tool-btn"
            aria-label="Closer"
            title="Closer"
            onClick$={() => zoom(sheet, 1.3)}
          >
            <Icon name="add" size={15} />
          </button>
          <button
            type="button"
            class="tool-btn"
            aria-label="The whole plan"
            title="The whole plan"
            disabled={sheet.fitted}
            onClick$={() => {
              sheet.fitted = true;
              const stage = props.desk?.stage(ui.order);
              if (stage) fit(sheet, stage, ui.line);
            }}
          >
            <Glyph name="fit" size={18} />
          </button>
        </span>
        <North {...layer} />
      </div>
    </div>
  );
});
