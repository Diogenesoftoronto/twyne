import { component$, useSignal } from "@qwik.dev/core";
import { inkName, rubOut } from "../../utils/story/filing";
import { sayList } from "../../utils/story/model";
import { pencilNames } from "../../utils/story/pencil";
import { PencilLine } from "./passage";
import { storyTable } from "./story-desk";
import { some } from "./parts";

const FEW = 6;

const find = (chapter: number | undefined) => {
  const table = storyTable();
  if (!table) return [];
  const { chapters } = table.story();
  const read =
    chapter === undefined ? chapters : [chapters[chapter]].filter(Boolean);
  return pencilNames(read, table.shelf.names, table.shelf.file.rubbed);
};

/** Names found in the text by rule, waiting to be inked or rubbed out. */
export const PencilNames = component$<{
  /** Only this chapter; all of them when unsaid. */
  chapter?: number;
  rev: number;
}>((props) => {
  const all = useSignal(false);
  void props.rev;
  const names = find(props.chapter);
  if (!names.length) return null;
  const { chapter } = props;
  return (
    <div class="story-beside__part is-pencil">
      <h4 title="Found in your text by rule, on this device. A press inks one; only then does it count.">
        Names in pencil
      </h4>
      <p>
        {some(
          names
            .slice(0, all.value ? 24 : FEW)
            .map(({ key, name, kind, count, aliases }) => (
              <PencilLine
                key={key}
                words={name}
                hint={`A ${kind}, said ${count} times${aliases.length ? `, also as ${sayList(aliases)}` : ""}`}
                onInk$={() =>
                  storyTable()?.change(`Added ${name}`, (shelf) => {
                    const found = find(chapter).find((f) => f.key === key);
                    return found
                      ? { names: inkName(shelf.names, found) }
                      : null;
                  })
                }
                onRub$={() =>
                  storyTable()?.change("Rubbed out", ({ file }) => ({
                    file: rubOut(file, key),
                  }))
                }
              />
            )),
        )}
        {names.length > FEW && (
          <button
            type="button"
            class="story-word__none"
            onClick$={() => (all.value = !all.value)}
          >
            {all.value ? "fewer" : `${names.length - FEW} more`}
          </button>
        )}
      </p>
    </div>
  );
});
