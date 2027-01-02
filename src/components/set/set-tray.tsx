import { $, component$, useSignal, useVisibleTask$ } from "@qwik.dev/core";
import {
  leave,
  putAllDown,
  putDown,
  putPersonLikely,
  trayKey,
  waiting,
} from "../../utils/set/changes";
import type { SetDesk } from "../../utils/set/desk";
import { drawAlone } from "../../utils/set/drawing";
import { headOf, likelyPeople, type Mention } from "../../utils/set/tray";
import { kindOfNoun, type Nouned } from "../../utils/set/pieces";
import type { Stage } from "../../utils/set/stage";
import { Icon } from "../ui/icon";
import { Glyph, type GlyphName } from "./glyph";
import {
  refocus,
  SENTENCE,
  type Carrying,
  type PartProps,
  type SetUi,
  type Tool,
} from "./ui";

/** A thing as the plan draws it, small enough for a slip or a key. */
export const Alone = component$<{
  kind: Nouned | "person";
  name?: string;
  size?: number;
}>((props) => {
  const size = props.size ?? 34;
  const drawn = drawAlone(props.kind, props.name ?? props.kind, size);
  return (
    <svg
      class="set-drawing set-alone"
      viewBox={drawn.box}
      style={{ width: `${size}px`, height: `${size}px` }}
      aria-hidden="true"
      dangerouslySetInnerHTML={drawn.svg}
    />
  );
});

/** Give the keyboard what has just been put on the plan. */
export function takeHold(id: string | null): void {
  if (!id) return;
  let tries = 0;
  const look = () => {
    const grip = [
      ...document.querySelectorAll<HTMLElement>("[data-grip]"),
    ].find((each) => each.dataset.grip!.endsWith(`:${id}`));
    if (grip) grip.focus({ preventScroll: true });
    else if (++tries < 40) requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
}

/** Something off the tray or a shelf, for as long as the finger is down on it. */
const pickUp = (ui: SetUi, event: PointerEvent, carrying: Carrying): void => {
  ui.tool = "move";
  ui.from = null;
  ui.selected = null;
  ui.carrying = { ...carrying, down: { x: event.clientX, y: event.clientY } };
};

/** Let go where it was: it goes where the words have it, ready to be moved. */
async function setOut(desk: SetDesk, ui: SetUi, taken: Carrying) {
  ui.carrying = null;
  ui.store = false;
  if (taken.kind === "person") {
    const person = taken.id ?? (await desk.addName("person", taken.name));
    putPersonLikely(desk, ui.order, ui.line, person);
    ui.selected = person;
  } else {
    const stage = desk.stage(ui.order);
    const item = stage && waiting(stage).find((one) => one.key === taken.tray);
    const { kind, name } = taken;
    ui.selected = putDown(
      desk,
      ui.order,
      item ?? { kind, name, count: 1, mentions: [] },
    );
  }
  ui.fresh = ui.selected;
  ui.said = ui.selected
    ? `${taken.name} is on the plan. The arrow keys move it`
    : "There is no wall yet to put it in";
  takeHold(ui.selected);
}

/** The words it was found in, with a little on either side. */
function around(
  stage: Stage,
  { line, from, to }: Mention,
): { before: string; said: string; after: string } {
  const { text } = stage.lines[line];
  const start = Math.max(
    0,
    text.lastIndexOf(" ", Math.max(0, from - 16)) + (from > 16 ? 1 : 0),
  );
  const stop = text.indexOf(" ", to + 14);
  return {
    before: `${start > 0 ? "…" : ""}${text.slice(start, from)}`,
    said: text.slice(from, to),
    after: `${text.slice(to, stop < 0 ? undefined : stop)}${stop < 0 ? "" : "…"}`,
  };
}

/** What the page mentions that is not on the plan yet, and names nobody has listed. */
export function slipsOf(stage: Stage) {
  const items = waiting(stage);
  const strangers = likelyPeople(stage.lines, stage.names).filter(
    (person) => !stage.scene.left.includes(trayKey({ key: person.name })),
  );
  return { items, strangers, count: items.length + strangers.length };
}

export const SetTray = component$<PartProps>((props) => {
  void props.version;
  const { ui } = props;
  const stage = props.desk?.stage(ui.order);
  if (!stage?.place) return null;
  const { items, strangers } = slipsOf(stage);
  if (!items.length && !strangers.length)
    return (
      <p class="set-tray set-tray--empty">
        Everything the page mentions is on the plan.
      </p>
    );
  const slip = (
    key: string,
    kind: Nouned | "person",
    name: string,
    mention: Mention,
    count: number,
    id: string | undefined,
    stranger: boolean,
  ) => {
    const words = around(stage, mention);
    return (
      <li key={key} class="set-slip">
        <button
          type="button"
          class="set-slip__take focus-ring"
          disabled={props.readOnly}
          title={
            stranger
              ? `Put ${name} on the plan, and on the story’s list of people`
              : "Press to set it down where it is likely to be, or drag it there"
          }
          onPointerDown$={(event) => {
            if (event.button || !props.desk) return;
            pickUp(ui, event, { kind, name, tray: key, ...(id ? { id } : {}) });
          }}
          onClick$={() => {
            if (props.desk)
              void setOut(props.desk, ui, {
                ...{ kind, name, tray: key },
                ...(id ? { id } : {}),
              });
          }}
        >
          <Alone kind={kind} name={name} />
          <span class="set-slip__words">
            <b>
              {name}
              {count > 1 && <small> ×{count}</small>}
            </b>
            <q>
              {words.before}
              <em>{words.said}</em>
              {words.after}
            </q>
          </span>
        </button>
        <button
          type="button"
          class="set-slip__drop focus-ring"
          disabled={props.readOnly}
          aria-label={`${name} is not part of the set`}
          title="Not part of the set"
          onClick$={() => {
            if (props.desk)
              leave(
                props.desk,
                ui.order,
                trayKey({ key }),
                `Left ${name} off the plan`,
              );
            refocus(".set-slip__drop", SENTENCE);
          }}
        >
          <Icon name="close-circle" size={14} />
        </button>
      </li>
    );
  };
  return (
    <section class="set-tray" aria-label="On the page, and not on the plan yet">
      <header class="set-tray__head">
        <h2>On the page</h2>
        {items.length > 1 && (
          <button
            type="button"
            class="set-word-key focus-ring"
            disabled={props.readOnly}
            title="Everything goes where the words have it, as near as they say. One step takes it back"
            onClick$={() => {
              if (props.desk) putAllDown(props.desk, ui.order, ui.line);
              refocus(".set-slip__take", SENTENCE);
            }}
          >
            Set all {items.length} down
          </button>
        )}
      </header>
      <ul class="set-tray__slips">
        {[
          ...items
            .filter((item) => item.kind === "person")
            .map((item) =>
              slip(
                item.key,
                "person",
                item.name,
                item.mentions[0],
                1,
                item.nameId,
                false,
              ),
            ),
          ...strangers.map((person) =>
            slip(
              person.name,
              "person",
              person.name,
              person.mentions[0],
              1,
              undefined,
              true,
            ),
          ),
          ...items.flatMap((item) =>
            item.kind === "person"
              ? []
              : [
                  slip(
                    item.key,
                    item.kind as Nouned,
                    item.name,
                    item.mentions[0],
                    item.count,
                    undefined,
                    false,
                  ),
                ],
          ),
        ]}
      </ul>
    </section>
  );
});

/* ── Tools ──────────────────────────────────────────────────────── */

const TOOLS: {
  id: Tool;
  key: string;
  title: string;
  glyph: GlyphName;
}[] = [
  { id: "move", key: "V", title: "Take hold of things", glyph: "arrow" },
  { id: "room", key: "R", title: "Draw a room", glyph: "room" },
  { id: "wall", key: "W", title: "Draw a wall", glyph: "wall" },
  { id: "door", key: "D", title: "Put in a door", glyph: "door" },
  { id: "window", key: "N", title: "Put in a window", glyph: "window" },
  { id: "gap", key: "O", title: "Leave an opening in a wall", glyph: "gap" },
];

export function chooseTool(ui: SetUi, tool: Tool): void {
  ui.tool = tool;
  ui.carrying = null;
  ui.from = null;
  ui.pen = null;
  ui.selected = null;
  ui.store = false;
}

export const SetTools = component$<PartProps>((props) => {
  void props.version;
  const { ui } = props;
  if (!props.desk?.stage(ui.order)?.place) return null;
  const undo = props.desk.canUndo;
  const redo = props.desk.canRedo;
  return (
    <div class="set-tools" role="toolbar" aria-label="Drawing the plan">
      {TOOLS.map((tool) => (
        <button
          key={tool.id}
          type="button"
          class="tool-btn"
          aria-pressed={ui.tool === tool.id && !ui.carrying}
          aria-label={tool.title}
          aria-keyshortcuts={tool.key}
          title={`${tool.title} (${tool.key})`}
          disabled={props.readOnly && tool.id !== "move"}
          onClick$={() => chooseTool(ui, tool.id)}
        >
          <Glyph name={tool.glyph} />
        </button>
      ))}
      <button
        type="button"
        class="tool-btn"
        aria-expanded={ui.store}
        aria-haspopup="dialog"
        aria-label="Store room: people and things"
        aria-keyshortcuts="F"
        title="Store room: people and things (F)"
        disabled={props.readOnly}
        onClick$={() => {
          ui.store = !ui.store;
        }}
      >
        <Glyph name="chair" />
      </button>
      <i class="set-tools__rule" aria-hidden="true" />
      <button
        type="button"
        class="tool-btn"
        disabled={!undo || props.readOnly}
        aria-label={undo ? `Take back: ${undo}` : "Nothing to take back"}
        title={undo ? `Take back: ${undo} (Ctrl Z)` : "Nothing to take back"}
        onClick$={() => props.desk?.undo()}
      >
        <Icon name="undo" size={17} />
      </button>
      <button
        type="button"
        class="tool-btn"
        disabled={!redo || props.readOnly}
        aria-label={redo ? `Do again: ${redo}` : "Nothing to do again"}
        title={
          redo ? `Do again: ${redo} (Ctrl Shift Z)` : "Nothing to do again"
        }
        onClick$={() => props.desk?.redo()}
      >
        <Icon name="redo" size={17} />
      </button>
      <i class="set-tools__rule" aria-hidden="true" />
      <button
        type="button"
        class="tool-btn"
        aria-pressed={ui.sun}
        aria-label="Pencil in where the sun falls"
        title="Pencil in where the sun falls"
        onClick$={() => {
          ui.sun = !ui.sun;
        }}
      >
        <Glyph name="sun" />
      </button>
      <button
        type="button"
        class="tool-btn"
        aria-pressed={ui.hidden}
        aria-label="Pencil over what they cannot see"
        title="Pencil over what they cannot see"
        onClick$={() => {
          ui.hidden = !ui.hidden;
        }}
      >
        <Glyph name="eye" />
      </button>
    </div>
  );
});

/* ── The store room ─────────────────────────────────────────────── */

const SHELVES: [Nouned, string][] = [
  ["table", "table"],
  ["table", "round table"],
  ["desk", "desk"],
  ["counter", "counter"],
  ["chair", "chair"],
  ["chair", "armchair"],
  ["stool", "stool"],
  ["bench", "bench"],
  ["sofa", "sofa"],
  ["bed", "bed"],
  ["shelf", "bookcase"],
  ["shelf", "wardrobe"],
  ["chest", "chest"],
  ["hearth", "fireplace"],
  ["lamp", "lamp"],
  ["mirror", "mirror"],
  ["screen", "curtain"],
  ["sink", "sink"],
  ["bath", "bath"],
  ["piano", "piano"],
  ["rug", "rug"],
  ["pillar", "pillar"],
  ["stairs", "stairs"],
  ["platform", "stage"],
  ["statue", "statue"],
  ["well", "well"],
  ["tree", "tree"],
  ["hedge", "hedge"],
  ["water", "pond"],
  ["car", "car"],
  ["boat", "boat"],
];

/** People and things there are, and a line to name one there is not. */
export const SetStore = component$<PartProps>((props) => {
  void props.version;
  const { ui } = props;
  const field = useSignal<HTMLInputElement>();
  const typed = useSignal("");
  const stage = props.desk?.stage(ui.order);

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track }) => {
    track(() => field.value)?.focus({ preventScroll: true });
  });

  const name = $(async () => {
    const desk = props.desk;
    const input = field.value;
    const text = (input?.value ?? "").trim().replace(/^(?:the|an?)\s+/i, "");
    if (!text) input?.focus();
    if (!input || !text || !desk) return;
    const person = desk.names.find(
      (entry) =>
        entry.kind === "person" &&
        [entry.name, ...entry.aliases].some((form) => form === text),
    );
    const kind = kindOfNoun(headOf(text.split(/\s+/).pop() ?? ""));
    input.value = typed.value = "";
    // A capital and no noun the store knows: that is somebody.
    if (person || (!kind && /^\p{Lu}/u.test(text)))
      await setOut(desk, ui, {
        kind: "person",
        name: text,
        ...(person ? { id: person.id } : {}),
      });
    else await setOut(desk, ui, { kind: kind ?? "thing", name: text });
  });

  if (!stage) return null;
  const staged = new Set(Object.keys(stage.at(ui.line).staging.marks));
  const people = stage.names.filter(
    (entry) => entry.kind === "person" && !staged.has(entry.id),
  );
  return (
    <div class="set-store" role="dialog" aria-label="Store room">
      <form class="set-store__ask" preventdefault:submit onSubmit$={name}>
        <label class="field-label" for="set-store-name">
          Name it, and it is drawn to size
        </label>
        <div>
          <input
            ref={field}
            id="set-store-name"
            class="field-input"
            autocomplete="off"
            placeholder="long oak table"
            value={typed.value}
            onInput$={(_, input) => {
              typed.value = input.value;
            }}
          />
          <button type="submit" class="btn-paper">
            Take it
          </button>
        </div>
      </form>
      {people.length > 0 && (
        <ul class="set-store__people" aria-label="People">
          {people.map((person) => (
            <li key={person.id}>
              <button
                type="button"
                class="set-store__one focus-ring"
                onPointerDown$={(event) => {
                  const { id, name } = person;
                  if (!event.button)
                    pickUp(ui, event, { kind: "person", name, id });
                }}
                onClick$={() => {
                  const { id, name } = person;
                  if (props.desk)
                    void setOut(props.desk, ui, { kind: "person", name, id });
                }}
              >
                <Alone kind="person" size={28} />
                {person.name}
              </button>
            </li>
          ))}
        </ul>
      )}
      <ul class="set-store__things" aria-label="Things">
        {SHELVES.map(([kind, called]) => (
          <li key={called}>
            <button
              type="button"
              class="set-store__one set-store__one--thing focus-ring"
              onPointerDown$={(event) => {
                if (!event.button) pickUp(ui, event, { kind, name: called });
              }}
              onClick$={() => {
                if (props.desk)
                  void setOut(props.desk, ui, { kind, name: called });
              }}
            >
              <Alone kind={kind} name={called} size={40} />
              {called}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
});
