import {
  $,
  component$,
  useSignal,
  useStore,
  useStyles$,
  useVisibleTask$,
  type NoSerialize,
} from "@qwik.dev/core";
import type { Editor } from "@tiptap/core";
import type { Folio, ProjectBrief } from "../../types";
import {
  LEAVE_WORKING_ROOM_EVENT,
  WORKING_ROOM_EVENT,
  WORKING_ROOMS,
  isWorkingRoomId,
  parseRoomParam,
  placeInLine,
  takeWorkingRoomRequest,
  workingRoom,
  type WorkingRoomId,
  type WorkingRoomRequest,
} from "../../utils/working-rooms";
import { Icon } from "../ui/icon";
import { ComposingRoom } from "./composing-room";
import type { RoomPassage, RoomProps } from "./room-props";
import { SceneRoom } from "./scene-room";
import { StoryRoom } from "./story-room";
import styles from "./working-rooms.css?inline";

interface WorkingRoomsProps {
  folioId: string;
  folio: Folio | null;
  editor: NoSerialize<Editor> | undefined;
  brief: ProjectBrief | null;
  readOnly: boolean;
  /** The page's own `?room=` value, read once when the manuscript is ready. */
  link: string | null;
}

interface RoomsStore {
  open: WorkingRoomId | null;
  visited: Record<WorkingRoomId, boolean>;
  focus: Record<WorkingRoomId, string | undefined>;
  request: number;
  place: { before: string; after: string } | null;
}

/** Popovers and dialogs inside a room answer Escape before the room does. */
const OWN_ESCAPE =
  '[role="menu"], [role="dialog"], [role="alertdialog"], [role="listbox"], [role="combobox"], dialog[open], select, [aria-expanded="true"][aria-haspopup], [data-own-escape]';

/**
 * The frame around the composing room, the story wall and the set.
 *
 * It covers the workspace without unmounting it: the manuscript keeps its
 * scroll, caret, undo history and running saves, and is `inert` until the
 * writer comes back. The way back quotes the words around the caret.
 */
export const WorkingRooms = component$<WorkingRoomsProps>((props) => {
  useStyles$(styles);
  const frame = useSignal<HTMLElement>();
  const linkFollowed = useSignal(false);
  const state = useStore<RoomsStore>({
    open: null,
    visited: { composing: false, story: false, scene: false },
    focus: { composing: undefined, story: undefined, scene: undefined },
    request: 0,
    place: null,
  });

  const leave = $((passage?: RoomPassage) => {
    if (!state.open) return;
    state.open = null;
    const editor = props.editor;
    // Wait for the workspace to stop being inert before it takes focus.
    requestAnimationFrame(() => {
      if (!editor || editor.isDestroyed) return;
      if (passage) {
        const end = editor.state.doc.content.size;
        editor
          .chain()
          .setTextSelection({
            from: Math.max(0, Math.min(passage.from, end)),
            to: Math.max(0, Math.min(passage.to, end)),
          })
          .scrollIntoView()
          .focus(undefined, { scrollIntoView: true })
          .run();
      } else {
        editor.commands.focus(undefined, { scrollIntoView: false });
      }
    });
  });

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(
    ({ track, cleanup }) => {
      track(() => props.folioId);
      state.open = null;
      state.visited = { composing: false, story: false, scene: false };

      const enter = (request: WorkingRoomRequest | null | undefined) => {
        if (!request || !isWorkingRoomId(request.room)) return;
        const editor = props.editor;
        if (!state.open && editor && !editor.isDestroyed) {
          const { $head } = editor.state.selection;
          state.place = placeInLine(
            $head.parent.textBetween(0, $head.parent.content.size, " ", " "),
            $head.parentOffset,
          );
        }
        state.focus[request.room] = request.focus;
        state.visited[request.room] = true;
        state.request++;
        state.open = request.room;
      };
      const onEnter = () => enter(takeWorkingRoomRequest());
      const onLeave = () => void leave();
      window.addEventListener(WORKING_ROOM_EVENT, onEnter);
      window.addEventListener(LEAVE_WORKING_ROOM_EVENT, onLeave);
      enter(
        takeWorkingRoomRequest() ??
          (linkFollowed.value ? null : parseRoomParam(props.link)),
      );
      linkFollowed.value = true;
      cleanup(() => {
        window.removeEventListener(WORKING_ROOM_EVENT, onEnter);
        window.removeEventListener(LEAVE_WORKING_ROOM_EVENT, onLeave);
      });
    },
    { strategy: "document-ready" },
  );

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    const open = track(() => state.open);
    const workspace = document.querySelector<HTMLElement>(
      ".editor-workspace-shell",
    );
    workspace?.toggleAttribute("inert", !!open);
    if (open) frame.value?.focus({ preventScroll: true });
    cleanup(() => workspace?.removeAttribute("inert"));
  });

  const current = state.open ? workingRoom(state.open) : null;
  const room = (id: WorkingRoomId): RoomProps => ({
    active: state.open === id,
    folioId: props.folioId,
    folio: props.folio,
    editor: props.editor,
    brief: props.brief,
    readOnly: props.readOnly,
    focus: state.focus[id],
    request: state.request,
    onPassage$: leave,
    onLeave$: $(() => leave()),
  });

  return (
    <section
      ref={frame}
      class="working-rooms"
      hidden={!state.open}
      tabIndex={-1}
      aria-label={current?.title}
      style={{ "--room-accent": current?.accent }}
      onKeyDown$={(event, element) => {
        if (event.key !== "Escape" || event.defaultPrevented) return;
        const target = event.target as Element | null;
        if (!target || !element.contains(target)) return;
        if (target.closest(OWN_ESCAPE)) return;
        void leave();
      }}
      document:onKeyDown$={(event) => {
        // A button that vanished under the writer leaves the focus on the page.
        if (
          state.open &&
          event.key === "Escape" &&
          !event.defaultPrevented &&
          event.target === document.body
        )
          void leave();
      }}
    >
      <header class="working-rooms__head">
        <button
          type="button"
          class="working-rooms__back focus-ring"
          aria-label="Back to the manuscript"
          title="Back to the manuscript (Esc)"
          onClick$={() => leave()}
        >
          <Icon name="arrow-left" size={16} />
          {state.place ? (
            <span class="working-rooms__place" aria-hidden="true">
              {state.place.before}
              <i />
              {state.place.after}
            </span>
          ) : (
            <span class="working-rooms__place">Back to the page</span>
          )}
        </button>
        <h1 class="working-rooms__title">{current?.title}</h1>
        <nav class="working-rooms__doors" aria-label="Working rooms">
          {WORKING_ROOMS.map((place) => (
            <button
              key={place.id}
              type="button"
              class="working-rooms__door focus-ring"
              style={{ "--room-accent": place.accent }}
              aria-pressed={state.open === place.id}
              aria-label={place.title}
              title={`${place.title}: ${place.purpose}`}
              onClick$={() => {
                state.visited[place.id] = true;
                state.open = place.id;
              }}
            >
              <Icon name={place.icon} size={18} />
            </button>
          ))}
        </nav>
      </header>
      {state.visited.composing && (
        <div class="working-rooms__room" hidden={state.open !== "composing"}>
          <ComposingRoom key={props.folioId} {...room("composing")} />
        </div>
      )}
      {state.visited.story && (
        <div class="working-rooms__room" hidden={state.open !== "story"}>
          <StoryRoom key={props.folioId} {...room("story")} />
        </div>
      )}
      {state.visited.scene && (
        <div class="working-rooms__room" hidden={state.open !== "scene"}>
          <SceneRoom key={props.folioId} {...room("scene")} />
        </div>
      )}
    </section>
  );
});
