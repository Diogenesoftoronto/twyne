import { component$, useSignal, type PropFunction } from "@qwik.dev/core";
import type { Persona } from "../../types";
import type { BriefRoomLine } from "../../utils/brief-room";
import { DOSSIER_FIELD_LABELS } from "../../utils/house-model";
import { WRITER_ID } from "../../utils/room-log";
import { SpeakerFace } from "../editor/card-parts";
import { Icon } from "../ui/icon";
import { SpeakButton } from "../ui/speak-button";

export interface RoomThreadBusy {
  phase: "reading" | "speaking";
  speakerId?: string;
}

/** A thread shows this many lines before the earlier ones fold away. */
const OPEN_LINES = 3;

/** `**bold**` is the one mark an editor's ruling uses; everything else is prose. */
function inline(text: string) {
  return text
    .split(/(\*\*[^*]+\*\*)/g)
    .map((part, index) =>
      part.startsWith("**") && part.endsWith("**") && part.length > 4 ? (
        <strong key={index}>{part.slice(2, -2)}</strong>
      ) : (
        part
      ),
    );
}

/** The id a line is read aloud under; also marks its text for the player. */
export const roomSpeechId = (scope: string, lineId: string) =>
  `${scope}-${lineId}`;

/**
 * One line in the room, wherever the room is sitting.
 *
 * An editor's line is a slip of paper passed across the desk, its ends cut
 * with pinking shears, pinned by their portrait. The writer's own lines are
 * typed straight onto the desk. An editor's face names them on hover, as it
 * does on the board, and the line says why that editor had the floor the same
 * way. Nothing explains itself in running text.
 */
export const RoomLineItem = component$<{
  scope: string;
  line: BriefRoomLine;
  editor?: Persona;
  /** Name the brief entry a line was said under, where that is not obvious. */
  showField?: boolean;
}>((props) => {
  const { line, editor } = props;
  const under =
    props.showField && line.field
      ? `On ${DOSSIER_FIELD_LABELS[line.field]}, in the brief`
      : "";
  if (line.speakerId === WRITER_ID || !editor) {
    return (
      <li
        class={[
          "room-line room-line--writer",
          { "room-line--gone": !editor && line.speakerId !== WRITER_ID },
        ]}
        title={under || undefined}
      >
        <p>{line.text}</p>
      </li>
    );
  }
  return (
    <li
      class="room-line"
      style={{ "--line-color": editor.color }}
      title={[line.why, under].filter(Boolean).join(" · ") || undefined}
    >
      <SpeakerFace
        name={editor.name}
        personaId={editor.id}
        imageUrl={editor.imageUrl}
        color={editor.color}
        size={30}
      />
      <div class="room-line__slip">
        <p
          class="room-line__text"
          data-speech-id={roomSpeechId(props.scope, line.id)}
        >
          {inline(line.text)}
        </p>
        <SpeakButton
          compact
          inheritColor
          id={roomSpeechId(props.scope, line.id)}
          text={line.text.replace(/\*\*/g, "")}
          voice={editor.speechVoice}
          voices={editor.speechVoices}
          instructions={editor.voice}
          label={editor.name}
        />
      </div>
    </li>
  );
});

/** An editor who has the floor and has not finished the line. */
export const RoomLinePending = component$<{ editor: Persona }>((props) => (
  <li
    class="room-line room-line--pending"
    style={{ "--line-color": props.editor.color }}
  >
    <SpeakerFace
      name={props.editor.name}
      personaId={props.editor.id}
      imageUrl={props.editor.imageUrl}
      color={props.editor.color}
      size={30}
    />
    <div class="room-line__slip">
      <p class="room-line__typing" role="status">
        <span class="sr-only">{props.editor.name} is writing</span>
        <span aria-hidden="true" />
        <span aria-hidden="true" />
        <span aria-hidden="true" />
      </p>
    </div>
  </li>
));

interface RoomThreadProps {
  /** Scopes the read-aloud ids, so two questions never share a player. */
  scope: string;
  lines: BriefRoomLine[];
  cast: Persona[];
  busy: RoomThreadBusy | null;
  /** An editor has pressed and the answer has not been filed since. */
  canFile: boolean;
  onFile$: PropFunction<() => void>;
}

/**
 * The room on one question: what an editor said when the floor went to them,
 * and anything the writer put to the room instead of answering. The question
 * above it is the context.
 */
export const RoomThread = component$<RoomThreadProps>((props) => {
  const unfolded = useSignal(false);
  const speaking =
    props.busy?.phase === "speaking"
      ? props.cast.find((editor) => editor.id === props.busy?.speakerId)
      : undefined;
  if (props.lines.length === 0 && !props.busy) return null;
  const folded = unfolded.value
    ? 0
    : Math.max(0, props.lines.length - OPEN_LINES);
  const lines = props.lines
    .slice(folded)
    .map((line) => (
      <RoomLineItem
        key={line.id}
        scope={props.scope}
        line={line}
        editor={props.cast.find((editor) => editor.id === line.speakerId)}
      />
    ));
  return (
    <div class="room-thread" aria-label="The room on this question">
      {folded > 0 && (
        <button
          type="button"
          class="room-thread__earlier"
          aria-label={`Show ${folded} earlier ${folded === 1 ? "line" : "lines"}`}
          title="Earlier on this question"
          onClick$={() => {
            unfolded.value = true;
          }}
        >
          <Icon name="history" size={14} />
          <span aria-hidden="true">{folded}</span>
        </button>
      )}
      <ol role="log" aria-live="polite">
        {lines.length > 0 ? lines : null}
        {speaking && <RoomLinePending editor={speaking} />}
      </ol>
      {props.busy?.phase === "reading" && (
        <p class="room-thread__reading" role="status">
          <span class="sr-only">Reading your answer</span>
          <span aria-hidden="true" />
        </p>
      )}
      {props.canFile && !props.busy && (
        <button
          type="button"
          class="room-thread__file"
          aria-label="File as is"
          title="File this answer as it is and move on"
          onClick$={props.onFile$}
        >
          <Icon name="check" size={16} />
        </button>
      )}
    </div>
  );
});
