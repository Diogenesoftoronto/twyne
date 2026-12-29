import {
  $,
  component$,
  useSignal,
  useVisibleTask$,
  type NoSerialize,
  noSerialize,
} from "@qwik.dev/core";
import type { Press } from "../../utils/set/atlas/press";
import type { Print } from "../../utils/set/atlas/prints";
import { distance, turned } from "../../utils/set/geometry";
import type { Now, Stage } from "../../utils/set/stage";
import {
  drawView,
  EYE_FOV,
  type Camera,
  type DrawnView,
  type ViewLabel,
} from "../../utils/set/view";
import { cameraOf, fixed, stepOut, underneath, walkOn } from "./eyes";
import { SetPicture } from "./set-picture";
import { SetWorld } from "./set-world";
import { looking, type PartProps } from "./ui";

/** Whose head the camera is in, so it is not drawn from the inside. */
const inside = (now: Now, camera: Camera): string =>
  [...now.set.bodies.values()].find(
    (body) => distance(body.eye, camera.at) < 0.35,
  )?.id ?? "";

const FORWARD: Record<string, [number, number]> = {
  arrowup: [1, 0],
  w: [1, 0],
  arrowdown: [-1, 0],
  s: [-1, 0],
  q: [0, -1],
  e: [0, 1],
};
const TURN: Record<string, number> = {
  arrowleft: -1,
  a: -1,
  arrowright: 1,
  d: 1,
};
interface SetViewProps extends PartProps {
  active: boolean;
  /** The big one, in the sheet's place. */
  wide?: boolean;
  press?: NoSerialize<Press>;
  /** Rises when the prints change. */
  prints?: number;
}

const called = (stage: Stage, id: string) =>
  stage.called(id).replace(/^the /, "");

/** Names one above another where they would run together; the furthest go without. */
function apart(
  labels: readonly ViewLabel[],
  text: (id: string) => string,
  /** The size of a letter, in the drawing's own units. */
  letter: number,
): ViewLabel[] {
  const kept: { label: ViewLabel; half: number }[] = [];
  const tall = letter * 2.1;
  for (const label of [...labels].sort(
    (p, q) => Number(q.person) - Number(p.person) || p.away - q.away,
  )) {
    const half = (text(label.id).length * letter) / 2;
    const free = (y: number) =>
      kept.every(
        (other) =>
          Math.abs(other.label.y - y) >= tall ||
          Math.abs(other.label.x - label.x) >= other.half + half + letter,
      );
    const y = [0, -1, 1, -2, 2]
      .map((by) => label.y + by * tall)
      .find((at) => at > 0 && free(at));
    if (y !== undefined) kept.push({ label: { ...label, y }, half });
  }
  return kept.map(({ label }) => label);
}

/** The size it is drawn at. A print keeps its own shape. */
const sizeOf = (wide: boolean, print?: Print): [number, number] =>
  !wide
    ? [640, 360]
    : print
      ? [1120, Math.round((1120 * print.camera.height) / print.camera.width)]
      : [1120, 630];

/**
 * The set from somebody's eyes, drawn from the plan itself. A print or a world
 * is laid under the people, who stay in pen: a picture is not to settle their
 * faces.
 */
export const SetView = component$<SetViewProps>((props) => {
  const { ui } = props;
  const drawn = useSignal<NoSerialize<DrawnView>>();
  /** Where that was drawn from, so a world under it moves when the people do. */
  const from = useSignal<Camera | null>(null);
  const frame = useSignal<HTMLElement>();
  const pull = useSignal<{
    x: number;
    y: number;
    turn: number;
    pitch: number;
  } | null>(null);

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    if (!track(() => props.active)) return;
    track(() => [
      props.version,
      props.prints,
      ui.order,
      ui.line,
      ui.eyes,
      ui.turn,
      ui.pitch,
      ui.feet,
      ui.under,
      props.wide,
    ]);
    const trying = track(() => props.trial.value);
    // A moment's rest, so a sentence passed over on the way is not drawn.
    const wait = setTimeout(
      () => {
        const here = looking(props);
        const { print } = props.wide
          ? underneath(props.press, ui.under)
          : { print: undefined };
        const [width, height] = sizeOf(!!props.wide, print);
        const camera = fixed(print)
          ? { ...print.camera, width, height }
          : here && cameraOf(here.now, ui, width, height);
        drawn.value =
          here && camera
            ? noSerialize(
                drawView(
                  here.now.set,
                  camera,
                  {
                    toward: here.now.toward,
                    altitude: here.now.sun.altitude,
                  },
                  inside(here.now, camera),
                ),
              )
            : undefined;
        from.value = camera;
      },
      trying || ui.feet ? 16 : 30,
    );
    cleanup(() => clearTimeout(wait));
  });

  // Walking about: a key moves one step at once, and goes on while it is held.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    const box = track(() => frame.value);
    if (!track(() => props.active) || !props.wide || !box) return;
    box.focus({ preventScroll: true });
    box.scrollIntoView({ block: "nearest" });
    const held = new Set<string>();
    let [last, since, beat] = [0, 0, 0];
    const go = (seconds: number) => {
      let [ahead, aside, turn] = [0, 0, 0];
      for (const key of held) {
        ahead += FORWARD[key]?.[0] ?? 0;
        aside += FORWARD[key]?.[1] ?? 0;
        turn += TURN[key] ?? 0;
      }
      walkOn(props, ahead, aside, turn, seconds);
    };
    const tick = (now: number) => {
      if (!held.size) return void (beat = 0);
      // The first step has been taken. Go on once the key is plainly held.
      if (now - since > 260 && now - last > 55) {
        go(Math.min(0.12, (now - last) / 1000));
        last = now;
      }
      beat = requestAnimationFrame(tick);
    };
    const down = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (!FORWARD[key] && !TURN[key]) return;
      event.preventDefault();
      if (held.has(key)) return;
      held.add(key);
      go(0.2);
      last = since = performance.now();
      if (!beat) beat = requestAnimationFrame(tick);
    };
    const up = (event: KeyboardEvent) => {
      held.delete(event.key.toLowerCase());
    };
    const drop = () => held.clear();
    box.addEventListener("keydown", down);
    box.addEventListener("keyup", up);
    box.addEventListener("blur", drop);
    cleanup(() => {
      drop();
      cancelAnimationFrame(beat);
      box.removeEventListener("keydown", down);
      box.removeEventListener("keyup", up);
      box.removeEventListener("blur", drop);
    });
  });

  const look = $((turn: number, pitch: number) => {
    if (ui.feet) ui.feet = { ...ui.feet, heading: turned(turn) };
    else ui.turn = turned(turn + 180) - 180;
    ui.pitch = Math.max(-45, Math.min(45, pitch));
  });

  const here = looking(props);
  void props.prints;
  const { print, world } = props.wide
    ? underneath(props.press, ui.under)
    : { print: undefined, world: undefined };
  const seen =
    here && (print || cameraOf(here.now, ui, 16, 9)) ? here : undefined;
  const view = drawn.value;
  const [width, height] = sizeOf(!!props.wide, print);
  const under = !!(print || world);
  const bare = under && !ui.lines;
  const shown =
    seen &&
    view &&
    apart(
      view.labels.filter(
        (label) =>
          label.person ||
          (!bare && (label.id === ui.target || (props.wide && label.y > 14))),
      ),
      (id) => called(seen.stage, id),
      props.wide ? 9 : 13,
    );
  const whose =
    ui.eyes && !ui.feet && !print
      ? `What ${seen?.stage.called(ui.eyes)} sees`
      : print
        ? "The picture"
        : "The view from here";
  return !seen ? null : (
    <div
      ref={frame}
      class={[
        "set-view",
        { "set-view--wide": props.wide, "set-view--laid": under },
      ]}
      style={{ "--ratio": `${width / height}` }}
      tabIndex={props.wide ? 0 : undefined}
      role={props.wide ? "group" : undefined}
      aria-label={
        props.wide
          ? "Walk about: up and down go forward and back, left and right turn"
          : undefined
      }
      onPointerDown$={(event, element) => {
        const { print } = props.wide
          ? underneath(props.press, ui.under)
          : { print: undefined };
        element.setPointerCapture(event.pointerId);
        pull.value = {
          x: event.clientX,
          y: event.clientY,
          turn: fixed(print)
            ? print.camera.heading
            : ui.feet
              ? ui.feet.heading
              : ui.turn,
          pitch: fixed(print) ? print.camera.pitch : ui.pitch,
        };
      }}
      onPointerMove$={(event, element) => {
        const start = pull.value;
        if (!start) return;
        const [dx, dy] = [event.clientX - start.x, event.clientY - start.y];
        const { print } = underneath(props.press, ui.under);
        if (props.wide && fixed(print)) {
          // A print is one look. Turn your head and you are back in the drawing.
          if (Math.hypot(dx, dy) < 8) return;
          stepOut(ui, print.camera);
        }
        const each = ((ui.feet?.lens ?? EYE_FOV) * 1.78) / element.clientWidth;
        void look(start.turn - dx * each, start.pitch + dy * each);
      }}
      onPointerUp$={() => {
        pull.value = null;
      }}
      onPointerCancel$={() => {
        pull.value = null;
      }}
    >
      {print && (
        <SetPicture
          key={print.file}
          class="set-view__under"
          active={props.active}
          press={props.press}
          file={print.file}
        />
      )}
      {world && (
        <SetWorld
          key={world.id}
          active={props.active}
          press={props.press}
          file={world.file}
          from={from.value}
        />
      )}
      <svg
        class="set-drawing"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`${whose}${
          shown?.length
            ? `: ${shown.map((label) => called(seen.stage, label.id)).join(", ")}`
            : ""
        }`}
        dangerouslySetInnerHTML={
          !view
            ? ""
            : under
              ? `${
                  bare
                    ? ""
                    : `<path class="set-view__halo" d="${view.line}${view.heavy}"/><path class="set-view__over" d="${view.line}${view.heavy}"/>`
                }<path class="set-view__figures" d="${view.figures}"/><path class="set-view__people" d="${view.people}"/>`
              : `<path class="set-view__sun" d="${view.sun}"/><path class="set-view__shade" d="${view.shade}"/><path class="set-view__fine" d="${view.fine}"/><path class="set-view__line" d="${view.line}"/><path class="set-view__heavy" d="${view.heavy}"/><path class="set-view__people" d="${view.people}"/>`
        }
      />
      {shown?.map((label) => (
        <span
          key={label.id}
          class={["set-view__name", { "set-view__name--person": label.person }]}
          aria-hidden="true"
          style={{
            left: `${(label.x / width) * 100}%`,
            top: `${Math.max(4, (label.y / height) * 100)}%`,
          }}
        >
          {called(seen.stage, label.id)}
        </span>
      ))}
    </div>
  );
});
