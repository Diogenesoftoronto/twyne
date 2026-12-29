import {
  component$,
  useStyles$,
  type NoSerialize,
  type QRL,
} from "@qwik.dev/core";
import type { Editor } from "@tiptap/core";
import { openWorkingRoom } from "../../utils/working-rooms";
import type { RoomPassage } from "../rooms/room-props";
import { Icon } from "../ui/icon";
import styles from "./set-beside.css?inline";
import { SetHere } from "./set-here";
import { SetLead } from "./set-lead";
import { SetMini } from "./set-mini";
import roomStyles from "./set-room.css?inline";
import { SetSays } from "./set-says";
import { useCaretScene } from "./use-caret";

/**
 * Beside the line: the plan on the board. It follows the caret, keeps still
 * while the writer types, and says what is true from where somebody stands.
 */
export const SetBeside = component$<{
  active: boolean;
  folioId: string;
  editor: NoSerialize<Editor> | undefined;
  readOnly: boolean;
  onPassage$: QRL<(passage: RoomPassage) => void>;
}>((props) => {
  useStyles$(roomStyles);
  useStyles$(styles);
  const { desk, version, ui, trial } = useCaretScene(props);
  const part = {
    desk: desk.value,
    version: version.value,
    ui,
    trial,
    readOnly: props.readOnly,
  };
  const stage = desk.value?.ready ? desk.value.stage(ui.order) : undefined;
  return (
    <section class="set-beside" aria-label="The set at the caret">
      <header class="set-beside__head">
        <h3>
          {stage
            ? `Scene ${ui.order + 1} of ${desk.value!.pages.length}`
            : "The set"}
        </h3>
        <button
          type="button"
          class="icon-btn"
          data-rest=""
          aria-label="Open the set here"
          title="Open the set here"
          onClick$={() => openWorkingRoom("scene")}
        >
          <Icon name="clapperboard" size={16} />
        </button>
      </header>
      {desk.value?.ready && !stage && (
        <p class="set-lead">
          Once there is something on the page, this follows the caret and shows
          where everybody stands.
        </p>
      )}
      {stage?.place && (
        <SetMini
          desk={desk.value}
          version={version.value}
          order={ui.order}
          line={ui.line}
          reading={ui.reading}
        />
      )}
      <SetLead {...part} />
      {stage?.place && (
        <>
          <SetSays {...part} onPassage$={props.onPassage$} />
          <SetHere {...part} active={props.active} />
        </>
      )}
    </section>
  );
});
