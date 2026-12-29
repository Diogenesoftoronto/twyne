import {
  component$,
  useSignal,
  useVisibleTask$,
  type NoSerialize,
  type Signal,
} from "@qwik.dev/core";
import type { DesignLayer } from "../../utils/design/livery";
import type { Changes, Design } from "../../utils/design/model";
import {
  isSet,
  offered,
  pathsIn,
  type Group,
  type Option,
  type SlipSize,
} from "../../utils/design/options";
import type { SlipSample } from "../../utils/design/samples";
import type { Composer, ComposerView } from "./composer";
import { Provenance } from "./provenance";

/** Width of the small sheet in points; the drawer prints it to scale. */
const WIDTH: Record<SlipSize, number> = {
  row: 310,
  half: 178,
  third: 150,
  sort: 60,
};

interface SlipProps {
  composer: Signal<NoSerialize<Composer> | undefined>;
  view: ComposerView;
  label: string;
  note?: string;
  size: SlipSize;
  sample: SlipSample | null;
  width?: number;
  height: number;
  changes?: Changes;
  design?: DesignLayer;
  chosen: boolean;
  disabled?: boolean;
  share?: number;
}

/**
 * One choice, set in the writer's own words. The drawer listens for the
 * pointer and the keys: see `listenToSlips`.
 */
export const Slip = component$<SlipProps>((props) => {
  const url = useSignal("");
  const said = !props.sample;

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    track(() => props.view.edition);
    const composer = track(props.composer);
    const choice = track(() => props.design ?? props.changes);
    if (!composer || !choice || !props.sample) return;
    let gone = false;
    cleanup(() => {
      gone = true;
    });
    composer
      .slip(
        props.sample,
        { width: props.width ?? WIDTH[props.size], height: props.height },
        choice,
      )
      .then(
        (address) => {
          if (!gone) url.value = address;
        },
        () => {},
      );
  });

  return (
    <button
      type="button"
      class={[
        "set-slip focus-ring",
        `set-slip--${props.size}`,
        { "set-slip--said": said },
      ]}
      data-sample={props.sample ?? undefined}
      data-label={props.label}
      data-changes={props.changes && JSON.stringify(props.changes)}
      data-design={props.design && JSON.stringify(props.design)}
      aria-pressed={props.chosen}
      aria-disabled={props.disabled || undefined}
      title={props.note}
      style={props.share ? { "--share": String(props.share) } : undefined}
    >
      {!said && (
        <span class="set-slip__paper">
          {url.value ? (
            <>
              <img src={url.value} alt="" draggable={false} />
              {props.sample === "heads" && (
                <img src={url.value} alt="" draggable={false} />
              )}
            </>
          ) : (
            <span
              class="set-slip__blank"
              style={{
                aspectRatio: props.height
                  ? `${props.width ?? WIDTH[props.size]} / ${props.height}`
                  : "2 / 3",
              }}
            />
          )}
        </span>
      )}
      <span class="set-slip__name">{props.label}</span>
    </button>
  );
});

interface SlipsProps {
  composer: Signal<NoSerialize<Composer> | undefined>;
  view: ComposerView;
  group: Group;
  readOnly: boolean;
  /** The section around it already says what this is. */
  bare?: boolean;
}

/** One decision: every way it can go, and where the present one comes from. */
export const Slips = component$<SlipsProps>(
  ({ composer, view, group, readOnly, bare }) => {
    if (!view.look || !view.inherited) return null;
    const design: Design = view.look.design;
    const options: Option[] = offered(
      group,
      design,
      view.inherited.design,
      view.inherited.name,
    );
    const paths = pathsIn(group);
    const Frame = bare ? "div" : "section";
    return (
      <Frame
        class={!bare && "set-slips"}
        aria-label={bare ? undefined : group.label}
      >
        {!bare && (
          <header class="set-slips__head">
            <h3>{group.label}</h3>
            <Provenance
              composer={composer}
              view={view}
              paths={paths}
              label={group.label}
            />
          </header>
        )}
        <div
          class={`set-slips__rack set-slips__rack--${group.size}`}
          role="group"
          aria-label={group.label}
        >
          {options.map((option) => (
            <Slip
              key={option.id}
              composer={composer}
              view={view}
              label={option.label}
              note={option.note}
              size={group.size}
              sample={group.sample}
              width={group.width}
              height={group.height}
              changes={option.changes}
              share={option.share}
              chosen={isSet(design, option.changes)}
              disabled={readOnly || composer.value?.isFixed(option.changes)}
            />
          ))}
        </div>
      </Frame>
    );
  },
);

/**
 * Try a slip on the pages while the pointer or the focus rests on it, and set
 * it when it is pressed. Native listeners: a choice must not wait for its
 * handler to load, and leaving must never arrive before entering.
 */
export function listenToSlips(
  root: HTMLElement,
  composer: () => Composer | undefined,
): () => void {
  let on: HTMLElement | null = null;
  let [x, y] = [NaN, NaN];
  const slipOf = (target: EventTarget | null) =>
    target instanceof Element
      ? target.closest<HTMLElement>(".set-slip:not([aria-disabled])")
      : null;
  const read = (slip: HTMLElement) => ({
    label: slip.dataset.label ?? "",
    changes: slip.dataset.changes
      ? (JSON.parse(slip.dataset.changes) as Changes)
      : null,
    design: slip.dataset.design
      ? (JSON.parse(slip.dataset.design) as DesignLayer)
      : null,
  });
  const enter = (slip: HTMLElement | null) => {
    if (slip === on) return;
    on = slip;
    const made = composer();
    if (!made) return;
    if (!slip || slip.getAttribute("aria-pressed") === "true")
      return made.stopTrying();
    const { label, changes, design } = read(slip);
    if (design) made.tryDesign(design, label);
    else if (changes) made.tryOut(changes, label);
  };
  // Only a hand that moves is pointing. A slip that slides under a resting
  // pointer, when the drawer scrolls or its list grows shorter, is not tried.
  const over = (event: PointerEvent) => {
    if (event.pointerType === "touch") return;
    if (event.clientX === x && event.clientY === y) return;
    [x, y] = [event.clientX, event.clientY];
    enter(slipOf(event.target));
  };
  const leave = () => enter(null);
  const focus = (event: FocusEvent) => {
    const slip = slipOf(event.target);
    if (slip?.matches(":focus-visible")) enter(slip);
  };
  const blur = (event: FocusEvent) => {
    if (!slipOf(event.relatedTarget)) enter(null);
  };
  const press = (event: MouseEvent) => {
    const slip = slipOf(event.target);
    const made = composer();
    if (!slip || !made || slip.getAttribute("aria-pressed") === "true") return;
    const { label, changes, design } = read(slip);
    if (design) void made.setDesign(design, label);
    else if (changes) void made.set(changes, label);
  };
  root.addEventListener("pointermove", over);
  root.addEventListener("pointerleave", leave);
  root.addEventListener("focusin", focus);
  root.addEventListener("focusout", blur);
  root.addEventListener("click", press);
  return () => {
    root.removeEventListener("pointermove", over);
    root.removeEventListener("pointerleave", leave);
    root.removeEventListener("focusin", focus);
    root.removeEventListener("focusout", blur);
    root.removeEventListener("click", press);
  };
}
