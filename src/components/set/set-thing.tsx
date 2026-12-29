import { component$, useSignal, type NoSerialize } from "@qwik.dev/core";
import {
  comesIn,
  goesOut,
  putMark,
  putOpeningAs,
  putPerson,
  putPiece,
  putPlan,
  putScene,
  setLight,
  takeAway,
} from "../../utils/set/changes";
import { seatUnder } from "../../utils/set/build";
import type { SetDesk } from "../../utils/set/desk";
import { renamed } from "../../utils/set/edit";
import { turned } from "../../utils/set/geometry";
import { facingTo } from "../../utils/set/here";
import type {
  Leaf,
  PageWords,
  Pose,
  Pronoun,
  SetWall,
} from "../../utils/set/model";
import { findWords } from "../../utils/set/page";
import { KINDS } from "../../utils/set/pieces";
import { capital, measure, the, type Units } from "../../utils/set/say";
import { setLeaf } from "../../utils/set/staging";
import type { Stage } from "../../utils/set/stage";
import { Icon } from "../ui/icon";
import { NumberField } from "../ui/numeric-stepper";
import { Glyph, type GlyphName } from "./glyph";
import { looking, refocus, type PartProps } from "./ui";

const FOOT = 0.3048;
const shown = (metres: number, units: Units): number =>
  units === "feet"
    ? Math.round((metres / FOOT) * 10) / 10
    : Math.round(metres * 100) / 100;
const meant = (typed: number | null, units: Units): number | null => {
  if (typed === null || typed < 0) return null;
  return Math.round((units === "feet" ? typed * FOOT : typed) * 1000) / 1000;
};

type Sized =
  | "w"
  | "d"
  | "h"
  | "width"
  | "sill"
  | "head"
  | "thick"
  | "height"
  | "tall";

interface SizeProps {
  desk: NoSerialize<SetDesk>;
  order: number;
  id: string;
  of: "piece" | "opening" | "wall" | "person";
  field: Sized;
  label: string;
  metres: number;
  units: Units;
  readOnly: boolean;
}

/** One measure of one thing, in the writer's units. */
const Size = component$<SizeProps>((props) => (
  <label class="set-size">
    <span>{props.label}</span>
    <NumberField
      min={0}
      step={props.units === "feet" ? 0.5 : 0.05}
      value={shown(props.metres, props.units)}
      disabled={props.readOnly}
      onCommit$={(typed) => {
        const { desk, order, id, of, field } = props;
        const metres = meant(typed, props.units);
        const stage = desk?.stage(order);
        if (
          !desk ||
          !stage ||
          metres === null ||
          (metres < 0.02 && field !== "sill" && field !== "h")
        )
          return shown(props.metres, props.units);
        const label = `Measured ${the(stage.called(id))}`;
        if (of === "person")
          putPerson(desk, id, label, {
            height: Math.max(0.4, Math.min(2.6, metres)),
          });
        else if (of === "opening")
          putOpeningAs(desk, order, id, { [field]: metres }, label);
        else if (of === "piece")
          putPiece(desk, order, id, { [field]: metres }, label);
        else
          putPlan(desk, order, label, {
            ...stage.plan,
            walls: stage.plan.walls.map(
              (wall): SetWall =>
                wall.id === id ? { ...wall, [field]: metres } : wall,
            ),
          });
      }}
    />
    <i>{props.units === "feet" ? "ft" : "m"}</i>
  </label>
));

const POSES: [Pose, GlyphName][] = [
  ["standing", "standing"],
  ["sitting", "sitting"],
  ["kneeling", "kneeling"],
  ["lying", "lying"],
];
const PRONOUNS: Pronoun[] = ["she", "he", "they", "I"];
const LEAVES: Leaf[] = ["open", "ajar", "shut"];

/** The first of these words that this scene still has. */
function foundIn(
  stage: Stage,
  words: readonly PageWords[],
): { line: number; quote: string } | null {
  for (const entry of words) {
    if (entry.folioId !== stage.scene.folioId) continue;
    const found = findWords(stage.lines, entry);
    if (found?.exact)
      return { line: found.line, quote: stage.lines[found.line].text };
  }
  return null;
}

/** The slip about whatever is in hand: its name, its measures, its words. */
export const SetThing = component$<PartProps>((props) => {
  const here = looking(props);
  const { ui } = props;
  const facing = useSignal("");
  const id = ui.selected;
  if (!here?.stage.place || !id) return null;
  const { stage, now } = here;
  const { units } = stage;
  const { plan } = now.set;
  const piece = plan.pieces.find((item) => item.id === id);
  const opening = plan.openings.find((item) => item.id === id);
  const wall = plan.walls.find((item) => item.id === id);
  const mark = now.staging.marks[id];
  const floored =
    mark?.pose === "sitting" &&
    stage.plan.roof &&
    !seatUnder(stage.plan.pieces, mark);
  if (!piece && !opening && !wall && !mark) return null;
  const own = {
    desk: props.desk,
    order: ui.order,
    id,
    units,
    readOnly: props.readOnly,
  };
  const words = (piece ?? opening ?? wall)?.words ?? [];
  const said = foundIn(stage, words);
  const elsewhere = !said && words[0]?.quote;
  const leaf = opening && (now.staging.leaves[id] ?? opening.leaf);
  const lit =
    piece && KINDS[piece.kind].flame !== undefined
      ? (now.staging.lamps[id] ?? piece.lit ?? false)
      : null;
  const others = mark
    ? [
        ...[...now.set.bodies.keys()].filter((other) => other !== id),
        ...plan.openings.map((item) => item.id),
        ...plan.pieces
          .filter((item) => !KINDS[item.kind].flat)
          .map((item) => item.id),
      ]
    : [];
  const known = props.desk?.person(id);
  const enters = stage.lines.length > 1 && ui.line > 0;
  return (
    <section class="set-thing" aria-label={`About ${stage.called(id)}`}>
      <header class="set-thing__head">
        {mark ? (
          <h3>{stage.called(id)}</h3>
        ) : wall ? (
          <h3>
            Wall,{" "}
            {measure(
              Math.hypot(wall.b.x - wall.a.x, wall.b.y - wall.a.y),
              units,
            )}
          </h3>
        ) : (
          <input
            class="set-thing__name"
            value={(piece ?? opening)!.name}
            disabled={props.readOnly}
            aria-label="What it is called"
            onChange$={(_, input) => {
              const name = input.value.trim();
              const stage = props.desk?.stage(ui.order);
              if (!props.desk || !stage || !name) return;
              const thing = stage.plan.pieces.find((item) => item.id === id);
              if (thing)
                putPiece(
                  props.desk,
                  ui.order,
                  id,
                  renamed(thing, name),
                  `Called it ${the(name)}`,
                );
              else
                putOpeningAs(
                  props.desk,
                  ui.order,
                  id,
                  { name },
                  `Called it ${the(name)}`,
                );
            }}
          />
        )}
        <span class="set-thing__ends">
          <button
            type="button"
            class="tool-btn"
            data-consequence="local"
            disabled={props.readOnly}
            aria-label={`Take ${stage.called(id)} off the plan`}
            title={`Take ${stage.called(id)} off the plan (Delete)`}
            onClick$={() => {
              if (props.desk) takeAway(props.desk, ui.order, id);
              ui.selected = null;
              refocus(".set-sheet__ground");
              if (ui.eyes === id) ui.eyes = null;
            }}
          >
            <Icon name="trash" size={16} />
          </button>
          <button
            type="button"
            class="tool-btn"
            aria-label="Put the slip away"
            title="Put the slip away (Esc)"
            onClick$={() => {
              ui.selected = null;
              refocus(`[data-grip$=":${id}"]`, ".set-sheet__ground");
            }}
          >
            <Icon name="close-circle" size={16} />
          </button>
        </span>
      </header>

      {said && (
        <button
          type="button"
          class="set-thing__said focus-ring"
          title="Go to these words"
          onClick$={() => {
            ui.line = said.line;
          }}
        >
          <q>{said.quote}</q>
        </button>
      )}
      {elsewhere && <p class="set-thing__said">{elsewhere}</p>}
      {mark && enters && (
        <div class="set-thing__comings">
          <button
            type="button"
            class="set-word-key focus-ring"
            disabled={props.readOnly}
            title="Not here before this sentence"
            onClick$={() => {
              if (props.desk) comesIn(props.desk, ui.order, ui.line, id);
            }}
          >
            <Glyph name="in" size={17} /> Comes in here
          </button>
          <button
            type="button"
            class="set-word-key focus-ring"
            disabled={props.readOnly}
            title="Gone from this sentence on"
            onClick$={() => {
              if (props.desk) goesOut(props.desk, ui.order, ui.line, id);
              ui.selected = null;
            }}
          >
            <Glyph name="out" size={17} /> Goes out here
          </button>
        </div>
      )}
      <div class="set-thing__body">
        {mark && (
          <>
            <div class="set-thing__row">
              <button
                type="button"
                class="set-word-key focus-ring"
                aria-pressed={ui.eyes === id}
                onClick$={() => {
                  ui.eyes = id;
                  ui.turn = 0;
                  ui.pitch = 0;
                }}
              >
                Stand here
              </button>
              <span class="set-thing__keys" role="group" aria-label="Pose">
                {POSES.map(([pose, glyph]) => (
                  <button
                    key={pose}
                    type="button"
                    class="tool-btn"
                    aria-pressed={mark.pose === pose}
                    aria-label={capital(pose)}
                    title={capital(pose)}
                    disabled={props.readOnly}
                    onClick$={() => {
                      const at = props.desk?.stage(ui.order)?.at(ui.line)
                        .staging.marks[id];
                      if (at)
                        putMark(
                          props.desk!,
                          ui.order,
                          ui.line,
                          id,
                          { ...at, pose },
                          pose,
                        );
                    }}
                  >
                    <Glyph name={glyph} size={19} />
                  </button>
                ))}
              </span>
              <span
                class="set-thing__words"
                role="group"
                aria-label="On the page they are"
              >
                {PRONOUNS.map((says) => (
                  <button
                    key={says}
                    type="button"
                    class="set-word focus-ring"
                    aria-pressed={stage.says.get(id) === says}
                    title={`On the page ${stage.called(id)} is “${says}”`}
                    disabled={props.readOnly}
                    onClick$={() => {
                      if (props.desk)
                        putPerson(props.desk, id, `${says} is somebody`, {
                          says,
                        });
                    }}
                  >
                    {says}
                  </button>
                ))}
              </span>
            </div>
            <div class="set-thing__row">
              <label class="set-size set-size--wide">
                <span>Face</span>
                <select
                  value={facing.value}
                  disabled={props.readOnly}
                  onChange$={(_, select) => {
                    const now = props.desk?.stage(ui.order)?.at(ui.line);
                    const way = now && facingTo(now, id, select.value);
                    if (way !== null && way !== undefined)
                      putMark(props.desk!, ui.order, ui.line, id, {
                        ...now!.staging.marks[id],
                        facing: way,
                      });
                    select.value = "";
                  }}
                >
                  <option value="">towards…</option>
                  {others.map((other) => (
                    <option key={other} value={other}>
                      {stage.called(other)}
                    </option>
                  ))}
                </select>
              </label>
              <Size
                {...own}
                of="person"
                field="tall"
                label="Tall"
                metres={known?.height ?? 1.7}
              />
              {floored && (
                <button
                  type="button"
                  class="set-word focus-ring"
                  aria-pressed={!!mark.low}
                  title="On the floor itself, not on a chair nobody has drawn"
                  disabled={props.readOnly}
                  onClick$={() => {
                    const at = props.desk?.stage(ui.order)?.at(ui.line).staging
                      .marks[id];
                    if (at)
                      putMark(
                        props.desk!,
                        ui.order,
                        ui.line,
                        id,
                        { ...at, low: !at.low },
                        at.low ? "on a chair" : "on the floor",
                      );
                  }}
                >
                  On the floor
                </button>
              )}
            </div>
          </>
        )}

        {opening && (
          <>
            {opening.kind !== "gap" && (
              <div
                class="set-thing__row"
                role="group"
                aria-label="From this sentence on it is"
              >
                <span>From here on</span>
                {LEAVES.map((each) => (
                  <button
                    key={each}
                    type="button"
                    class="set-word focus-ring"
                    aria-pressed={leaf === each}
                    disabled={props.readOnly}
                    onClick$={() => {
                      if (props.desk)
                        putScene(
                          props.desk,
                          ui.order,
                          `Left it ${each}`,
                          (scene, lines) =>
                            setLeaf(scene, lines, ui.line, id, each),
                        );
                    }}
                  >
                    {each}
                  </button>
                ))}
              </div>
            )}
            <div class="set-thing__row">
              <Size
                {...own}
                of="opening"
                field="width"
                label="Wide"
                metres={opening.width}
              />
              {opening.kind !== "door" && (
                <Size
                  {...own}
                  of="opening"
                  field="sill"
                  label="From"
                  metres={opening.sill}
                />
              )}
              <Size
                {...own}
                of="opening"
                field="head"
                label="Up to"
                metres={opening.head}
              />
              {opening.kind === "door" && (
                <span class="set-thing__keys">
                  <button
                    type="button"
                    class="tool-btn"
                    aria-label="Hinges on the other side"
                    title="Hinges on the other side"
                    disabled={props.readOnly}
                    onClick$={() => {
                      const door = props.desk
                        ?.stage(ui.order)
                        ?.plan.openings.find((item) => item.id === id);
                      if (door)
                        putOpeningAs(
                          props.desk!,
                          ui.order,
                          id,
                          { hinge: door.hinge === "a" ? "b" : "a" },
                          "Moved the hinges",
                        );
                    }}
                  >
                    <Glyph name="hinge" size={19} />
                  </button>
                  <button
                    type="button"
                    class="tool-btn"
                    aria-label="Swing it the other way"
                    title="Swing it the other way"
                    disabled={props.readOnly}
                    onClick$={() => {
                      const door = props.desk
                        ?.stage(ui.order)
                        ?.plan.openings.find((item) => item.id === id);
                      if (door)
                        putOpeningAs(
                          props.desk!,
                          ui.order,
                          id,
                          { side: door.side === 1 ? -1 : 1 },
                          "Hung it the other way",
                        );
                    }}
                  >
                    <Glyph name="swing" size={19} />
                  </button>
                </span>
              )}
            </div>
          </>
        )}

        {piece && (
          <>
            <div class="set-thing__row">
              <Size
                {...own}
                of="piece"
                field="w"
                label="Wide"
                metres={piece.w}
              />
              <Size
                {...own}
                of="piece"
                field="d"
                label="Deep"
                metres={piece.d}
              />
              <Size
                {...own}
                of="piece"
                field="h"
                label="High"
                metres={piece.h}
              />
            </div>
            <div class="set-thing__row">
              <span class="set-thing__keys">
                {([-15, 15] as const).map((by) => (
                  <button
                    key={by}
                    type="button"
                    class="tool-btn"
                    aria-label={by < 0 ? "Turn it left" : "Turn it right"}
                    title={by < 0 ? "Turn it left ([)" : "Turn it right (])"}
                    disabled={props.readOnly}
                    onClick$={() => {
                      const thing = props.desk
                        ?.stage(ui.order)
                        ?.plan.pieces.find((item) => item.id === id);
                      if (thing)
                        putPiece(
                          props.desk!,
                          ui.order,
                          id,
                          { turn: turned(thing.turn + by) },
                          `Turned ${the(thing.name)}`,
                          `turn:${id}`,
                        );
                    }}
                  >
                    <Glyph name={by < 0 ? "left" : "right"} size={18} />
                  </button>
                ))}
              </span>
              {piece.base > 0 && (
                <span class="set-thing__note">
                  {measure(piece.base, units)} off the floor
                </span>
              )}
              {lit !== null && (
                <button
                  type="button"
                  class="set-word-key focus-ring"
                  disabled={props.readOnly}
                  onClick$={() => {
                    if (props.desk)
                      setLight(props.desk, ui.order, ui.line, id, !lit);
                  }}
                >
                  {lit ? "Put it out here" : "Light it here"}
                </button>
              )}
            </div>
          </>
        )}

        {wall && (
          <div class="set-thing__row">
            <Size
              {...own}
              of="wall"
              field="height"
              label="High"
              metres={wall.height}
            />
            <Size
              {...own}
              of="wall"
              field="thick"
              label="Thick"
              metres={wall.thick}
            />
          </div>
        )}
      </div>
    </section>
  );
});
