import { component$ } from "@qwik.dev/core";
import type { SceneReading } from "../../utils/scene-bench";
import { putScene } from "../../utils/set/changes";
import { newId } from "../../utils/set/model";
import { lineOf, type ReadAs } from "../../utils/set/reader";
import {
  LONGEST_IDEA,
  MOST_IDEAS,
  SENSE_NAMES,
  withIdea,
} from "../../utils/set/senses";
import { Glyph } from "./glyph";
import { SENSE_MARKS } from "./set-senses";
import { SENTENCE, type PartProps } from "./ui";

const COLUMNS: { as: ReadAs; name: string; none: string }[] = [
  {
    as: "contradicted",
    name: "Against the page",
    none: "Nothing was found that goes against it.",
  },
  {
    as: "invented",
    name: "Left to the reader",
    none: "Nothing was added to it.",
  },
  {
    as: "sourced",
    name: "From the page",
    none: "Nothing in it was found on the page.",
  },
];

/** A picture read back against the words: what it got wrong, added and kept. */
export const SetReading = component$<PartProps & { reading: SceneReading }>(
  (props) => {
    const { ui, reading } = props;
    void props.version;
    const lines = props.desk?.stage(ui.order)?.lines ?? [];
    const ideas = props.desk?.ideas(ui.order) ?? [];
    const room = !props.readOnly && ideas.length < MOST_IDEAS;
    return (
      <div class="set-reading" role="group" aria-label="Read against the page">
        {COLUMNS.map(({ as, name, none }) => {
          const items = reading.items.filter(({ status }) => status === as);
          return (
            <section key={as} data-as={as}>
              <h4>
                {name}
                {items.length > 0 && <small> {items.length}</small>}
              </h4>
              <span class="set-lot">
                {items.map(({ dimension, detail, source }) => (
                  <div key={detail} class="set-reading__one">
                    <span
                      class="set-reading__sense"
                      title={SENSE_NAMES[dimension]}
                    >
                      <Glyph name={SENSE_MARKS[dimension]} size={15} />
                      <span class="sr-only">{SENSE_NAMES[dimension]}:</span>
                    </span>
                    <p>
                      {detail}
                      {source && lineOf(lines, source) !== null && (
                        <button
                          key="source"
                          type="button"
                          class="set-reading__source focus-ring"
                          title="Go to these words"
                          onClick$={() => {
                            const at = lineOf(
                              props.desk?.stage(ui.order)?.lines ?? [],
                              source,
                            );
                            if (at === null) return;
                            ui.line = at;
                            document
                              .querySelector(SENTENCE)
                              ?.scrollIntoView({ block: "nearest" });
                          }}
                        >
                          “{source}”
                        </button>
                      )}
                      {source && lineOf(lines, source) === null && (
                        <q key="gone">{source}</q>
                      )}
                      {as === "invented" &&
                        (ideas.some(({ text }) => text === detail) ? (
                          <em key="kept">kept as an idea</em>
                        ) : (
                          room && (
                            <button
                              key="keep"
                              type="button"
                              class="set-word-key set-word-key--quiet focus-ring"
                              data-consequence="local"
                              title="With your own ideas for this scene. The manuscript stays as it is"
                              onClick$={() => {
                                const idea = {
                                  id: newId("idea"),
                                  sense: dimension,
                                  text: detail.slice(0, LONGEST_IDEA),
                                };
                                if (props.desk)
                                  putScene(
                                    props.desk,
                                    ui.order,
                                    "Kept an idea",
                                    (scene) => withIdea(scene, idea),
                                  );
                              }}
                            >
                              Keep it as an idea
                            </button>
                          )
                        ))}
                    </p>
                  </div>
                ))}
              </span>
              {!items.length && <p class="set-note__small">{none}</p>}
            </section>
          );
        })}
      </div>
    );
  },
);
