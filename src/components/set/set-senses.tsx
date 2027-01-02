import { component$, useSignal } from "@qwik.dev/core";
import { putScene } from "../../utils/set/changes";
import { newId, SENSES, type SetSense } from "../../utils/set/model";
import {
  givenTo,
  LONGEST_IDEA,
  MOST_IDEAS,
  SENSE_NAMES,
  withIdea,
  withoutIdea,
} from "../../utils/set/senses";
import { Icon } from "../ui/icon";
import { Glyph, type GlyphName } from "./glyph";
import type { PartProps } from "./ui";

export const SENSE_MARKS: Record<SetSense, GlyphName> = {
  light: "sun",
  sound: "ear",
  smell: "nose",
  touch: "hand",
  movement: "feet",
  place: "pin",
  time: "clock",
  tension: "taut",
};

/**
 * What the scene gives each sense, marked on the page itself, and beside it
 * the writer's own ideas, which are not on the page and never look as if.
 */
export const SetSenses = component$<PartProps>((props) => {
  void props.version;
  const { ui } = props;
  const draft = useSignal("");
  const stage = props.desk?.stage(ui.order);
  if (!stage) return null;
  const given = givenTo(stage.lines);
  const all = props.desk!.ideas(ui.order);
  const sense = ui.sense;
  const ideas = all.filter((idea) => idea.sense === sense);
  const name = sense && SENSE_NAMES[sense];
  return (
    <section class="set-senses" aria-label="What the scene gives each sense">
      <div class="set-senses__keys" role="group" aria-label="Senses">
        {SENSES.map((each) => {
          const [there, mine] = [
            given[each].length,
            all.filter((idea) => idea.sense === each).length,
          ];
          const says = `${SENSE_NAMES[each]}: ${there ? `${there} on the page` : "nothing found on the page"}${mine ? `, ${mine} of your ideas` : ""}`;
          return (
            <button
              key={each}
              type="button"
              class="tool-btn"
              aria-pressed={sense === each}
              aria-label={says}
              title={says}
              data-none={there ? undefined : ""}
              onClick$={() => {
                ui.sense = ui.sense === each ? null : each;
              }}
            >
              <Glyph name={SENSE_MARKS[each]} size={18} />
              {mine > 0 && <i aria-hidden="true">{mine}</i>}
            </button>
          );
        })}
      </div>
      {sense && (
        <div class="set-senses__open">
          <p>
            <b>{name}.</b>{" "}
            {given[sense].length
              ? "Marked in the words above."
              : "Nothing was found in the words, though something may be there."}
          </p>
          <ul>
            {ideas.map((idea) => (
              <li key={idea.id}>
                {idea.text}
                {!props.readOnly && (
                  <button
                    type="button"
                    class="icon-btn"
                    aria-label={`Let this idea go: ${idea.text.slice(0, 40)}`}
                    title="Let this idea go. One step back brings it back"
                    onClick$={() => {
                      if (props.desk)
                        putScene(
                          props.desk,
                          ui.order,
                          "Let an idea go",
                          (scene) => withoutIdea(scene, idea.id),
                        );
                    }}
                  >
                    <Icon name="close-circle" size={14} />
                  </button>
                )}
              </li>
            ))}
          </ul>
          {!props.readOnly && all.length < MOST_IDEAS && (
            <form
              preventdefault:submit
              onSubmit$={(_, form) => {
                // The field itself: quick fingers are ahead of the signal.
                const input = form.querySelector("input")!;
                const text = input.value.trim();
                input.focus();
                if (!text || !props.desk || !ui.sense) return;
                const idea = { id: newId("idea"), sense: ui.sense, text };
                putScene(props.desk, ui.order, "Kept an idea", (scene) =>
                  withIdea(scene, idea),
                );
                input.value = draft.value = "";
              }}
            >
              <input
                type="text"
                class="field-input"
                aria-label={`An idea of your own for the ${name!.toLowerCase()}`}
                placeholder="an idea of your own"
                maxLength={LONGEST_IDEA}
                value={draft.value}
                onInput$={(_, input) => {
                  draft.value = input.value;
                }}
              />
              <button
                type="submit"
                class="set-word-key focus-ring"
                data-consequence="local"
                title="Kept with the scene, on this device. It does not go into the manuscript"
              >
                Keep
              </button>
            </form>
          )}
        </div>
      )}
    </section>
  );
});
