import {
  $,
  component$,
  useSignal,
  useVisibleTask$,
  type QRL,
} from "@qwik.dev/core";
import {
  addState,
  goToPlace,
  likelyPlace,
  putPlace,
  putPlan,
  removePlace,
  startPlace,
  type Shape,
} from "../../utils/set/changes";
import { buildSet } from "../../utils/set/build";
import { CM, drawPlan } from "../../utils/set/drawing";
import {
  newId,
  newOpening,
  newRoom,
  WALL,
  type SetPlan,
} from "../../utils/set/model";
import { capital, the } from "../../utils/set/say";
import { Icon } from "../ui/icon";
import { NumberField } from "../ui/numeric-stepper";
import { looking, refocus, type PartProps } from "./ui";

/** Where another time gets its name. It takes the keyboard as it opens. */
const TimeName = component$<{
  name: string;
  onName$: QRL<(name: string | null) => void>;
}>((props) => {
  const field = useSignal<HTMLInputElement>();
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(
    () => {
      field.value?.focus();
      field.value?.select();
    },
    { strategy: "document-ready" },
  );
  return (
    <input
      ref={field}
      class="set-states__field"
      value={props.name}
      placeholder="after the fire"
      aria-label="What to call the place at this time"
      data-own=""
      onKeyDown$={(event, input) => {
        if (event.key !== "Enter" && event.key !== "Escape") return;
        void props.onName$(event.key === "Enter" ? input.value : null);
        refocus('.set-states__one[aria-pressed="true"]');
      }}
      onBlur$={(_, input) => props.onName$(input.value)}
    />
  );
});

/** In the corner of the sheet: what the place is called, and at what time. */
export const SetCartouche = component$<PartProps>((props) => {
  const here = looking(props);
  const naming = useSignal<string | null>(null);
  const { ui } = props;
  const place = here?.stage.place;
  if (!here || !place) return null;
  const { stateId } = here.stage.scene;
  const nameIt = $((text: string | null) => {
    const name = text?.trim();
    const desk = props.desk;
    const was = naming.value;
    naming.value = null;
    if (!name || !desk || was === null) return;
    const place = desk.stage(ui.order)?.place;
    if (!place) return;
    if (was === "new") addState(desk, ui.order, name);
    else
      putPlace(desk, place.id, `Called it “${name}”`, {
        states: place.states.map((state) =>
          state.id === was ? { ...state, name } : state,
        ),
      });
  });
  return (
    <div class="set-cartouche">
      <div class="set-cartouche__title">
        <input
          class="set-cartouche__name"
          value={place.name}
          size={Math.max(8, Math.min(26, place.name.length + 1))}
          disabled={props.readOnly}
          aria-label="Name of the place"
          onChange$={(_, input) => {
            const name = input.value.trim();
            if (name && props.desk)
              putPlace(props.desk, place.id, `Called it ${the(name)}`, {
                name,
              });
            else input.value = place.name;
          }}
        />
        <button
          type="button"
          class="tool-btn"
          aria-expanded={ui.placeOpen}
          aria-label="About this place"
          title="Ceiling, other places near it, and throwing the plan away"
          onClick$={() => {
            ui.placeOpen = !ui.placeOpen;
            ui.selected = null;
          }}
        >
          <Icon name="settings" size={16} />
        </button>
      </div>
      <div
        class="set-states"
        role="group"
        aria-label="The place at other times"
      >
        <button
          type="button"
          class="set-states__one focus-ring"
          aria-pressed={stateId === null}
          onClick$={() => {
            if (props.desk && !props.readOnly)
              goToPlace(props.desk, ui.order, place.id, null);
          }}
        >
          {place.states.length ? "at first" : "as it stands"}
        </button>
        <span class="set-lot">
          {place.states.map((state) =>
            naming.value === state.id ? (
              <TimeName key={state.id} name={state.name} onName$={nameIt} />
            ) : (
              <button
                key={state.id}
                type="button"
                class="set-states__one focus-ring"
                aria-pressed={stateId === state.id}
                title={
                  stateId === state.id
                    ? "Press again to call it something else"
                    : undefined
                }
                onClick$={() => {
                  if (!props.desk || props.readOnly) return;
                  if (stateId === state.id) naming.value = state.id;
                  else goToPlace(props.desk, ui.order, place.id, state.id);
                }}
              >
                {state.name}
              </button>
            ),
          )}
        </span>
        {naming.value === "new" ? (
          <TimeName key="new" name="" onName$={nameIt} />
        ) : (
          !props.readOnly && (
            <button
              type="button"
              class="set-states__add focus-ring"
              aria-label="The same place at another time"
              title="The same place at another time, such as after the fire. What you change then stays in that time"
              onClick$={() => {
                naming.value = "new";
              }}
            >
              <Icon name="add" size={13} />
            </button>
          )
        )}
      </div>
    </div>
  );
});

/** A place belongs to the whole book, so this says who else would miss it. */
const ThrowPlan = component$<PartProps & { placeId: string }>((props) => {
  const chapters = useSignal(0);
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(
    async () => {
      chapters.value = (await props.desk?.elsewhere(props.placeId)) ?? 0;
    },
    { strategy: "document-ready" },
  );
  const scenes =
    props.desk?.state.scenes.filter(({ placeId }) => placeId === props.placeId)
      .length ?? 0;
  return (
    <button
      type="button"
      class="set-word-key focus-ring"
      data-consequence="local"
      disabled={props.readOnly}
      title={
        scenes > 1
          ? `${scenes} scenes in this folio play here. One step takes it back`
          : "One step takes it back"
      }
      onClick$={() => {
        if (props.desk) removePlace(props.desk, props.placeId);
        props.ui.placeOpen = false;
      }}
    >
      Throw the plan away
      {chapters.value > 0 &&
        `, for ${chapters.value === 1 ? "another chapter" : `${chapters.value} other chapters`} too`}
    </button>
  );
});

/** The slip about the place itself. */
export const SetPlaceSlip = component$<PartProps>((props) => {
  const here = looking(props);
  const { ui } = props;
  const place = here?.stage.place;
  if (!here || !place || !ui.placeOpen) return null;
  const { plan } = here.stage;
  const desk = props.desk!;
  const others = desk.state.places.filter((other) => other.id !== place.id);
  const state = place.states.find(
    (entry) => entry.id === here.stage.scene.stateId,
  );
  return (
    <section class="set-thing" aria-label={`About ${the(place.name)}`}>
      <header class="set-thing__head">
        <h3>{capital(the(place.name))}</h3>
        <span class="set-thing__ends">
          <button
            type="button"
            class="tool-btn"
            aria-label="Put the slip away"
            title="Put the slip away (Esc)"
            onClick$={() => {
              ui.placeOpen = false;
            }}
          >
            <Icon name="close-circle" size={16} />
          </button>
        </span>
      </header>
      <div class="set-thing__body">
        <div class="set-thing__row" role="group" aria-label="Overhead">
          <span>Overhead</span>
          {(["a ceiling", "open sky"] as const).map((roof) => (
            <button
              key={roof}
              type="button"
              class="set-word focus-ring"
              aria-pressed={(plan.roof === null) === (roof === "open sky")}
              disabled={props.readOnly}
              onClick$={() => {
                const stage = props.desk?.stage(ui.order);
                if (stage)
                  putPlan(
                    props.desk!,
                    ui.order,
                    roof === "open sky"
                      ? "Took the roof off"
                      : "Put a ceiling on",
                    {
                      ...stage.plan,
                      roof:
                        roof === "open sky"
                          ? null
                          : (stage.plan.walls[0]?.height ?? WALL.height),
                    },
                  );
              }}
            >
              {roof}
            </button>
          ))}
        </div>
        {others.length > 0 && (
          <div class="set-ways">
            <p>On foot from here</p>
            {others.map((other) => {
              const way = desk.state.ways.find(
                (entry) =>
                  (entry.from === place.id && entry.to === other.id) ||
                  (entry.to === place.id && entry.from === other.id),
              );
              return (
                <label key={other.id} class="set-size set-size--wide">
                  <span>to {the(other.name)}</span>
                  <NumberField
                    min={0}
                    step={1}
                    value={way?.minutes}
                    placeholder="?"
                    disabled={props.readOnly}
                    onCommit$={(minutes) => {
                      const desk = props.desk;
                      if (!desk) return;
                      const known = desk.state.ways.find(
                        (entry) =>
                          (entry.from === place.id && entry.to === other.id) ||
                          (entry.to === place.id && entry.from === other.id),
                      );
                      if (minutes === null || minutes < 0) {
                        if (known)
                          desk.commit("Forgot the way", { gone: [known.id] });
                        return;
                      }
                      desk.commit(`${minutes} minutes to ${the(other.name)}`, {
                        ways: [
                          {
                            ...(known ?? {
                              id: newId("way"),
                              from: place.id,
                              to: other.id,
                              words: [],
                            }),
                            minutes,
                          },
                        ],
                      });
                    }}
                  />
                  <i>min</i>
                </label>
              );
            })}
          </div>
        )}
        <div class="set-thing__row">
          {state && (
            <button
              type="button"
              class="set-word-key focus-ring"
              data-consequence="local"
              disabled={props.readOnly}
              onClick$={() => {
                const desk = props.desk;
                const now = desk?.stage(ui.order)?.place;
                if (!desk || !now) return;
                desk.commit(`Threw away “${state.name}”`, {
                  places: [
                    {
                      ...now,
                      states: now.states.filter(
                        (entry) => entry.id !== state.id,
                      ),
                      updatedAt: Date.now(),
                    },
                  ],
                  scenes: desk.state.scenes
                    .filter((scene) => scene.stateId === state.id)
                    .map((scene) => ({
                      ...scene,
                      stateId: null,
                      updatedAt: Date.now(),
                    })),
                });
              }}
            >
              Throw “{state.name}” away
            </button>
          )}
          <ThrowPlan {...props} key={place.id} placeId={place.id} />
        </div>
      </div>
    </section>
  );
});

/** What each beginning gives you, drawn with the same pen as the plan. */
const samples = new Map<Shape, { box: string; svg: string }>();
function sample(shape: Shape): { box: string; svg: string } {
  const known = samples.get(shape);
  if (known) return known;
  const walls =
    shape === "room" ? newRoom({ x: 0, y: 0 }, { x: 5.4, y: 4 }) : [];
  const stands = (
    kind: "tree" | "bench",
    x: number,
    y: number,
    size: number,
  ) => ({
    ...{ id: `${kind}${x}`, kind, name: kind, at: { x, y }, turn: 0, base: 0 },
    ...(kind === "tree" ? { w: size, d: size } : { w: size, d: 0.45 }),
    ...{ h: 1, words: [] },
  });
  const plan: SetPlan = {
    walls,
    openings: walls.length
      ? [
          newOpening("door", walls[2], 1.5, { id: "door", leaf: "open" }),
          newOpening("window", walls[0], 3.4, { id: "window" }),
        ]
      : [],
    pieces: walls.length
      ? []
      : [
          stands("tree", 1.5, 1.4, 2.1),
          stands("tree", 4.4, 2.9, 1.5),
          stands("bench", 3.5, 0.9, 1.5),
        ],
    roof: null,
  };
  const drawn = {
    box: `${-0.3 * CM} ${-0.3 * CM} ${6 * CM} ${4.6 * CM}`,
    svg: drawPlan(buildSet(plan), 3, true),
  };
  samples.set(shape, drawn);
  return drawn;
}

const SHAPES: { shape: Shape; label: string; title: string }[] = [
  {
    shape: "room",
    label: "Four walls",
    title: "A room to push about until it is right",
  },
  {
    shape: "ground",
    label: "Open ground",
    title: "A street, a field, a quay: nothing overhead",
  },
];

/** Before there is a plan: where does this happen? */
export const SetBegin = component$<PartProps>((props) => {
  void props.version;
  const { ui } = props;
  const stage = props.desk?.stage(ui.order);
  const name = useSignal<string | null>(null);
  const begin = $((wanted: Shape | null) => {
    const desk = props.desk;
    const now = desk?.stage(ui.order);
    if (!desk || !now || props.readOnly) return;
    const guess = likelyPlace(now, desk.pages[ui.order]?.heading);
    const shape = wanted ?? guess?.shape ?? "room";
    const called =
      (name.value ?? guess?.name ?? "").trim() ||
      (shape === "room" ? "room" : "open ground");
    startPlace(
      desk,
      ui.order,
      called,
      shape,
      called === guess?.name ? guess?.nameId : undefined,
    );
    name.value = null;
    ui.said = `A plan of ${the(called)} is begun`;
  });
  if (!stage || stage.place) return null;
  const likely = likelyPlace(stage, props.desk!.pages[ui.order]?.heading);
  const kept = props.desk!.state.places;
  return (
    <div class="set-begin">
      <label class="set-begin__name">
        <span>Where does this happen?</span>
        <input
          value={name.value ?? likely?.name ?? ""}
          placeholder="the kitchen"
          disabled={props.readOnly}
          autocomplete="off"
          onInput$={(_, input) => {
            name.value = input.value;
          }}
          onKeyDown$={(event) => {
            if (event.key === "Enter") void begin(null);
          }}
        />
      </label>
      <div class="set-begin__shapes">
        {SHAPES.map(({ shape, label, title }) => {
          const drawn = sample(shape);
          return (
            <button
              key={shape}
              type="button"
              class="set-begin__shape focus-ring"
              data-consequence="local"
              disabled={props.readOnly}
              title={title}
              onClick$={() => begin(shape)}
            >
              <svg
                class="set-drawing"
                viewBox={drawn.box}
                aria-hidden="true"
                dangerouslySetInnerHTML={drawn.svg}
              />
              <span>{label}</span>
            </button>
          );
        })}
      </div>
      {kept.length > 0 && (
        <p class="set-begin__kept">
          or go back to{" "}
          <span class="set-lot">
            {kept.map((place) => (
              <button
                key={place.id}
                type="button"
                class="set-word-key focus-ring"
                disabled={props.readOnly}
                onClick$={() => {
                  if (props.desk) goToPlace(props.desk, ui.order, place.id);
                }}
              >
                {the(place.name)}
              </button>
            ))}
          </span>
        </p>
      )}
    </div>
  );
});
