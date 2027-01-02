import { $, component$, type PropFunction } from "@qwik.dev/core";
import type { PlacedTelling } from "../../utils/story/model";
import { leaveWorkingRoom } from "../../utils/working-rooms";
import { Icon } from "../ui/icon";
import { storyDesk, storyTable } from "./story-desk";

/**
 * Go to a filed passage, whichever chapter it is in and whatever is open. True
 * once the caret is on it; another chapter takes the caret when it opens.
 */
export const goToTelling = $(async (telling: string): Promise<boolean> => {
  const desk = storyTable();
  if (!desk) return false;
  const placed = [
    ...[...desk.story().tellings.values()].flat(),
    ...desk.story().reveals.values(),
  ].find((t) => t.telling.id === telling);
  if (!placed || placed.lost) return false;
  const folio = placed.telling.anchor.folio;
  const tie = desk.goTo({ from: placed.from, to: placed.to, folio });
  if (!tie) return false;
  leaveWorkingRoom();
  // The workspace has to stop being inert before it can take the caret.
  await new Promise((done) =>
    requestAnimationFrame(() => requestAnimationFrame(done)),
  );
  desk.select(tie);
  desk.light([telling]);
  setTimeout(() => desk.light([]), 1600);
  return true;
});

export const shorten = (words: string, limit = 90) => {
  const line = words.replace(/\s+/g, " ").trim();
  if (line.length <= limit) return line;
  const cut = line.slice(0, limit);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), limit - 20))}…`;
};

/** The manuscript's own words, as a way back to them. */
export const Quoted = component$<{ passage: PlacedTelling; limit?: number }>(
  ({ passage, limit }) => {
    const id = passage.telling.id;
    const example = storyTable() !== storyDesk();
    return (
      <button
        type="button"
        class={["story-quoted", passage.lost ? "is-lost" : ""]}
        title={
          passage.lost
            ? "These words are no longer in the text"
            : example
              ? "The example’s own words"
              : "Go to these words"
        }
        disabled={!!passage.lost || example}
        onClick$={() => goToTelling(id)}
        onMouseEnter$={() => storyTable()?.light([id])}
        onMouseLeave$={() => storyTable()?.light([])}
        onFocus$={() => storyTable()?.light([id])}
        onBlur$={() => storyTable()?.light([])}
      >
        “{shorten(passage.quote, limit)}”
      </button>
    );
  },
);

interface PencilLineProps {
  words: string;
  hint?: string;
  onInk$: PropFunction<() => void>;
  onRub$?: PropFunction<() => void>;
}

/** Something found in the text by rule. Pressed, it is inked; or rubbed out. */
export const PencilLine = component$<PencilLineProps>((props) => (
  <span class="story-pencil">
    <button
      type="button"
      class="story-pencil__words"
      title={`In pencil: found in your text on this device. Press to ink it${props.hint ? `. ${props.hint}` : ""}`}
      onClick$={props.onInk$}
    >
      {props.words}
    </button>
    {props.onRub$ && (
      <button
        type="button"
        class="story-pencil__rub"
        title="Rub it out"
        aria-label={`Rub out: ${props.words}`}
        onClick$={props.onRub$}
      >
        <Icon name="eraser" size={13} />
      </button>
    )}
  </span>
));
