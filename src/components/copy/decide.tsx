import {
  component$,
  noSerialize,
  useSignal,
  useVisibleTask$,
  type NoSerialize,
} from "@qwik.dev/core";
import { atHand, sayKin } from "../../utils/copy-desk/case";
import type { DeskNote } from "../../utils/copy-desk/notes";
import { asksForWords, isKeepable } from "../../utils/copy-desk/signs";
import { Icon } from "../ui/icon";
import { copyDesk, type OpenCase } from "./copy-desk";
import { some } from "./copy-news";
import { said, Stet } from "./marks";

/**
 * What can be done about one note: what is said of it, the words offered, and
 * the keys. Whoever shows it hears `data-do` from any key that is pressed.
 */
export const Decide = component$<{
  note: DeskNote;
  /** Places where the same words get the same correction. */
  places: number;
  readOnly: boolean;
}>(({ note, places, readOnly }) => {
  const near = useSignal<NoSerialize<OpenCase>>();

  // A word that is worn or repeated: the type case has others.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(async ({ track, cleanup }) => {
    const [id, from, code] = [
      track(() => note.id),
      track(() => note.from),
      note.code,
    ];
    near.value = undefined;
    if (readOnly || note.fixes.length || !asksForWords(code)) return;
    let gone = false;
    cleanup(() => {
      gone = true;
    });
    const found = await copyDesk()?.caseAt(from + 1);
    if (!gone && found && copyDesk()?.note(id)) near.value = noSerialize(found);
  });

  const words = near.value;
  return (
    <div class="decide">
      <p class="decide__say">{said(note.say)}</p>
      {!readOnly && note.fixes.length > 0 && (
        <div class="decide__fixes">
          {note.fixes.map((fix, which) => (
            <button
              key={which}
              type="button"
              class="type-sort"
              data-do="take"
              data-which={which}
              title={
                which ? `Set this instead (${which + 1})` : "Set this (Enter)"
              }
            >
              {fix || "take it out"}
            </button>
          ))}
        </div>
      )}
      {words && (
        <div class="decide__fixes">
          {some(atHand(words.choices, 7))?.map((choice) => (
            <button
              key={choice.word}
              type="button"
              class="type-sort"
              title={sayKin(choice.kin, words.word)}
              onClick$={() => {
                copyDesk()?.setWord(words, choice);
              }}
            >
              {choice.word}
            </button>
          ))}
        </div>
      )}
      <div class="decide__keys">
        <button
          type="button"
          class="decide__key"
          data-do="stand"
          title="Let it stand here (S)"
        >
          <Stet />
        </button>
        {isKeepable(note) && (
          <button
            type="button"
            class="decide__key"
            data-do="keep"
            title="A word of mine: keep it, here and everywhere (M)"
            aria-label="Keep this word"
          >
            <Icon name="book" size={15} />
          </button>
        )}
        {!readOnly && places > 1 && note.fixes.length > 0 && (
          <button
            type="button"
            class="decide__key"
            data-do="all"
            title={`Set it in all ${places} places at once`}
          >
            <Icon name="check" size={15} />
            all {places}
          </button>
        )}
        <details class="decide__why">
          <summary title="Why" aria-label="Why">
            <Icon name="info-circle" size={15} />
          </summary>
          <p>{said(note.why)}</p>
        </details>
      </div>
    </div>
  );
});
