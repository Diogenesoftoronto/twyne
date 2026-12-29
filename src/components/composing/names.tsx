import { component$, type NoSerialize, type Signal } from "@qwik.dev/core";
import type { PieceWords } from "../../utils/design/livery";
import { printLook } from "../../utils/design/store";
import type { Composer, ComposerView } from "./composer";

const NAMES: Record<keyof PieceWords, { label: string; empty: string }> = {
  subtitle: { label: "Subtitle", empty: "None" },
  author: { label: "Author", empty: "Nobody named yet" },
  series: { label: "Series", empty: "None" },
  date: { label: "Date", empty: "Not printed" },
};

interface NamesProps {
  composer: Signal<NoSerialize<Composer> | undefined>;
  view: ComposerView;
  names: readonly (keyof PieceWords)[];
  readOnly: boolean;
}

/** Words the pages need and the text does not hold. */
export const PieceNames = component$<NamesProps>(
  ({ composer, view, names, readOnly }) => {
    const made = composer.value;
    if (view.edition < 1 || !made?.ladder || view.place !== "piece")
      return null;
    const own = made.piece?.words ?? {};
    // What is printed when the piece itself says nothing.
    const above = printLook(made.ladder, undefined, undefined).words;
    return (
      <section class="set-slips" aria-label="Names on this piece">
        <header class="set-slips__head">
          <h3>Names on this piece</h3>
        </header>
        {names.map((name) => {
          const { label, empty } = NAMES[name];
          return (
            <div class="set-exact__row set-exact__row--wide" key={name}>
              <label for={`name-${name}`}>{label}</label>
              <input
                id={`name-${name}`}
                type="text"
                maxLength={200}
                value={own[name] ?? ""}
                placeholder={above[name] || empty}
                disabled={readOnly}
                onChange$={(_, input) =>
                  composer.value?.setWords(
                    { [name]: input.value.trim() },
                    label,
                  )
                }
              />
            </div>
          );
        })}
      </section>
    );
  },
);
