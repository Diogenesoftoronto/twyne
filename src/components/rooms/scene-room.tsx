import {
  $,
  component$,
  useSignal,
  useStore,
  useStyles$,
  useVisibleTask$,
  type NoSerialize,
} from "@qwik.dev/core";
import { doneSaid } from "../../utils/set/atlas/terms";
import { placeOnPage } from "../../utils/set/page";
import type { Trial } from "../../utils/set/stage";
import { comeBack } from "../set/eyes";
import atlasStyles from "../set/set-atlas.css?inline";
import setStyles from "../set/set.css?inline";
import { SetHere } from "../set/set-here";
import { SetPage } from "../set/set-page";
import { SetBegin, SetCartouche, SetPlaceSlip } from "../set/set-place";
import roomStyles from "../set/set-room.css?inline";
import { leftBy, pick, SetOut } from "../set/set-rail";
import { SetSays } from "../set/set-says";
import { SetSheet } from "../set/set-sheet";
import { SetSky } from "../set/set-sky";
import { SetThing } from "../set/set-thing";
import {
  chooseTool,
  SetStore,
  SetTools,
  SetTray,
  slipsOf,
  takeHold,
} from "../set/set-tray";
import { SetWide } from "../set/set-wide";
import { LIVE, newUi, type SetUi, type Tool } from "../set/ui";
import { useAtlas } from "../set/use-atlas";
import { useQuestion } from "../set/use-caret";
import { useSetDesk } from "../set/use-desk";
import { useReader } from "../set/use-reader";
import type { RoomProps } from "./room-props";

const KEYS: Record<string, Tool> = {
  v: "move",
  r: "room",
  w: "wall",
  d: "door",
  n: "window",
  o: "gap",
};
const WRITING =
  "input:not([type=range]), textarea, select, [contenteditable=true]";

/** Let go of whatever is held or open, one thing at a time. False when nothing was. */
function letGo(ui: SetUi): boolean {
  if (ui.carrying || ui.from) {
    ui.carrying = null;
    ui.from = null;
    ui.said = "Put back";
  } else if (ui.keying) ui.keying = false;
  else if (ui.docket) ui.docket = null;
  else if (ui.asking) ui.asking = null;
  else if (ui.wide && ui.under === LIVE) ui.under = null;
  else if (ui.wide) comeBack(ui);
  else if (ui.tool !== "move") chooseTool(ui, "move");
  else if (ui.store) ui.store = false;
  else if (ui.placeOpen) ui.placeOpen = false;
  else if (ui.selected) {
    const { selected } = ui;
    if (document.activeElement?.closest(".set-thing")) takeHold(selected);
    ui.selected = null;
  } else return false;
  return true;
}

/**
 * The set: the scene's own words on the left, the place they happen in drawn to
 * scale in the middle, and what is true from where somebody stands on the right.
 */
export const SceneRoom = component$<RoomProps>((props) => {
  useStyles$(setStyles);
  useStyles$(roomStyles);
  useStyles$(atlasStyles);
  const opened = useSetDesk(props);
  const { desk, version } = opened;
  const atlas = useAtlas(props, desk, version);
  const ui = useStore<SetUi>(newUi());
  const reading = useReader(props, desk, ui);
  const trial = useSignal<NoSerialize<Trial>>();
  const room = useSignal<HTMLElement>();

  // The manuscript, read when the room opens and again if somebody else writes in it.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    const editor = track(() => props.editor);
    const open = track(() => desk.value);
    if (!track(() => props.active) || !editor || !open) return;
    const read = () => open.read(editor.state.doc);
    read();
    editor.on("update", read);
    cleanup(() => {
      editor.off("update", read);
    });
  });

  // Every time the room is asked for, it opens on the sentence the caret is in.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track }) => {
    track(() => props.request);
    const editor = track(() => props.editor);
    const open = track(() => desk.value);
    if (!track(() => props.active) || !editor || !open) return;
    open.read(editor.state.doc);
    const at = placeOnPage(open.pages, editor.state.selection.from);
    ui.order = at?.scene.order ?? 0;
    ui.line = at?.line.n ?? 0;
    ui.reading = null;
  });

  useQuestion(props, opened, ui);

  // Another place: what was being looked at is not in this one.
  const place = useSignal<string | null>(null);
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track }) => {
    const now = track(() => {
      void version.value;
      return desk.value?.stage(ui.order)?.place?.id ?? null;
    });
    if (place.value && place.value !== now) comeBack(ui);
    place.value = now;
  });

  // A picture that was being waited for is laid down where it was waited for.
  const told = useSignal("");
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track }) => {
    track(() => atlas.version.value);
    const press = atlas.press.value;
    const news = press?.news;
    const key = news ? `${news.job.sendKey} ${news.end}` : "";
    if (!news || key === told.value) return;
    told.value = key;
    ui.said = news.end === "done" ? doneSaid(news.job) : "It was stopped";
    if (ui.under !== news.job.id) return;
    const left = leftBy(press, news.job);
    if (left) pick(ui, press, left);
    else ui.under = null;
    ui.looked = news.job.id;
  });

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    if (!track(() => props.active)) return;
    const key = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      // A key that has just gone leaves the focus on the page's body.
      const loose = target === document.body;
      if (!target || !(loose || room.value?.contains(target))) return;
      const writing = target.closest(WRITING);
      if (event.key === "Escape") {
        // The slip or the pen first; the room only when nothing else is open.
        if (writing && target.dataset.own !== undefined)
          return event.preventDefault();
        if (target.closest("select")) return;
        // Out of the words first, which are kept, and only then out of the slip.
        if (writing && target.closest(".set-docket")) {
          target.closest<HTMLElement>(".set-docket")?.focus();
          return event.preventDefault();
        }
        if (!letGo(ui)) return;
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (writing) return;
      const letter = event.key.toLowerCase();
      if (event.ctrlKey || event.metaKey) {
        const back = letter === "z" && !event.shiftKey;
        const again = (letter === "z" && event.shiftKey) || letter === "y";
        if ((!back && !again) || props.readOnly) return;
        if (back) desk.value?.undo();
        else desk.value?.redo();
        event.preventDefault();
        return;
      }
      if (
        event.altKey ||
        ui.wide ||
        props.readOnly ||
        !desk.value?.stage(ui.order)?.place
      )
        return;
      if (KEYS[letter]) {
        chooseTool(ui, KEYS[letter]);
        if (letter !== "v")
          room.value
            ?.querySelector<HTMLElement>(".set-sheet__ground")
            ?.focus({ preventScroll: true });
      } else if (letter === "f") ui.store = !ui.store;
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", key, true);
    cleanup(() => window.removeEventListener("keydown", key, true));
  });

  const inspect = $(() => {
    ui.fresh = null;
    requestAnimationFrame(() =>
      room.value
        ?.querySelector<HTMLElement>(
          ".set-thing input, .set-thing select, .set-thing .set-word-key, .set-thing button",
        )
        ?.focus({ preventScroll: true }),
    );
  });

  const part = {
    desk: desk.value,
    version: version.value,
    ui,
    trial,
    readOnly: props.readOnly,
  };
  const painting = {
    ...part,
    active: props.active,
    press: atlas.press.value,
    prints: atlas.version.value,
    standing: atlas.standing.value,
    ask$: atlas.ask,
  };
  const pages = desk.value?.pages.length ?? 0;
  const stage = desk.value?.stage(ui.order);
  const placed = !!stage?.place;
  const about =
    ui.selected && !(ui.fresh === ui.selected && stage && slipsOf(stage).count);
  return (
    <div
      ref={room}
      class="scene-room"
      data-placed={placed ? "" : undefined}
      data-wide={ui.wide ? "" : undefined}
      data-holding={ui.carrying?.out ? "" : undefined}
    >
      {!desk.value?.ready ? null : !pages ? (
        <p class="scene-room__blank">
          There is nothing on the page yet. Write a sentence or two of the
          scene, and the place it happens in can be drawn from here.
        </p>
      ) : (
        <>
          <SetPage
            {...part}
            active={props.active}
            onPassage$={props.onPassage$}
          />
          <div class="set-stage" data-wide={ui.wide ? "" : undefined}>
            {placed ? (
              <>
                <div class="set-stage__sheet">
                  <SetSheet
                    {...part}
                    active={props.active && !ui.wide}
                    onInspect$={inspect}
                  />
                  <div class="set-stage__top">
                    <SetCartouche {...part} />
                    <SetTools {...part} />
                  </div>
                  {ui.store && <SetStore {...part} />}
                </div>
                {ui.wide && (
                  <SetWide
                    key="wide"
                    {...painting}
                    reader={reading.reader.value}
                    readings={reading.version.value}
                    terms={reading.terms.value}
                    model$={reading.model}
                  />
                )}
                <div class="set-strip">
                  {ui.placeOpen ? (
                    <SetPlaceSlip key="place" {...part} />
                  ) : about ? (
                    <SetThing key="thing" {...part} />
                  ) : (
                    <SetTray key="tray" {...part} />
                  )}
                </div>
                <SetSky {...part} />
              </>
            ) : (
              <SetBegin {...part} />
            )}
          </div>
          {placed && (
            <aside class="set-notes" aria-label="What is true from here">
              <SetSays {...part} onPassage$={props.onPassage$} />
              {!ui.wide && <SetOut {...painting} />}
              <SetHere
                {...part}
                active={props.active}
                press={atlas.press.value}
                prints={atlas.version.value}
              />
            </aside>
          )}
        </>
      )}
      <p class="sr-only" role="status">
        {ui.said}
      </p>
      {desk.value?.trouble && (
        <p class="scene-room__trouble error-slip" role="alert">
          {desk.value.trouble}
          <button
            type="button"
            class="set-word-key focus-ring"
            onClick$={() => desk.value?.save()}
          >
            Try again
          </button>
        </p>
      )}
    </div>
  );
});
