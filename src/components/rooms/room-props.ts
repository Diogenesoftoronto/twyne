import type { NoSerialize, QRL } from "@qwik.dev/core";
import type { Editor } from "@tiptap/core";
import type { Folio, ProjectBrief } from "../../types";

/** A stretch of the manuscript, in ProseMirror positions. */
export interface RoomPassage {
  from: number;
  to: number;
}

/** What the frame hands every working room. */
export interface RoomProps {
  /**
   * On screen now. A room stays mounted once visited so its state survives,
   * so when this is false it must stop its timers, audio and drawing.
   */
  active: boolean;
  folioId: string;
  folio: Folio | null;
  /** The live manuscript. It stays mounted, and hidden, under the room. */
  editor: NoSerialize<Editor> | undefined;
  brief: ProjectBrief | null;
  readOnly: boolean;
  /** What to open on. Changes when a mark or a link asks for something. */
  focus?: string;
  /** Rises on every request, so asking twice for the same thing still works. */
  request: number;
  /** Leave the room and put the writer on this passage. */
  onPassage$: QRL<(passage: RoomPassage) => void>;
  /** Leave the room and put the caret back where it was. */
  onLeave$: QRL<() => void>;
}
