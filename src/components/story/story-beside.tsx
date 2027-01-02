import {
  component$,
  useSignal,
  useStyles$,
  useVisibleTask$,
} from "@qwik.dev/core";
import { openInstrumentDock } from "../../utils/instrument-dock";
import { openWorkingRoom } from "../../utils/working-rooms";
import { sayScene } from "../../utils/story/model";
import { Icon } from "../ui/icon";
import { useDeskNews } from "./parts";
import { PencilNames } from "./pencil-names";
import { SceneSheet } from "./scene-sheet";
import { storyDesk } from "./story-desk";
import parts from "./story-parts.css?inline";
import styles from "./story-beside.css?inline";

/**
 * Beside the line: the wall's page for the scene the caret is in. It follows
 * the caret, says what is filed about this scene and what the text still owes
 * the reader, and offers in pencil whatever it could find for itself.
 */
export const StoryBeside = component$<{ active: boolean }>((props) => {
  useStyles$(parts);
  useStyles$(styles);
  const news = useDeskNews(true);
  const index = useSignal(-1);
  const rev = useSignal(0);

  // The whole book is read once, the first time somebody looks.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track }) => {
    const active = track(() => props.active);
    track(news);
    const desk = storyDesk();
    if (!active || !desk) return;
    if (!desk.whole) void desk.readAll();
    index.value = desk.caret().scene?.index ?? -1;
    rev.value++;
  });

  void rev.value;
  const desk = storyDesk();
  if (!desk || index.value < 0)
    return (
      <section class="story-beside">
        <p class="story-beside__quiet">
          Once there is something on the page, this follows the caret and keeps
          the scene’s time, place and company beside it.
        </p>
      </section>
    );
  const chapter = desk.story().scenes[index.value]?.chapter ?? 0;
  // Said here: worked out from the desk inside the JSX, it would never change.
  const [marked, marksHint] = desk.marks
    ? [true, "Put the marks in the text away"]
    : [false, "Show what is filed as quiet marks in the text"];

  return (
    <section class="story-beside" aria-label="The scene at the caret">
      <header class="story-beside__head">
        <h3>{sayScene(desk.story(), index.value)}</h3>
        <span class="story-beside__tools">
          <button
            type="button"
            class="story-tool"
            aria-pressed={marked}
            aria-label="Marks in the text"
            title={marksHint}
            onClick$={() => {
              const live = storyDesk();
              live?.showMarks(!live.marks);
            }}
          >
            <Icon name="eye" size={15} />
          </button>
          <button
            type="button"
            class="story-tool"
            aria-label="Everybody and everything named in this piece"
            title="Everybody and everything named in this piece"
            onClick$={() => openInstrumentDock("entities")}
          >
            <Icon name="user" size={15} />
          </button>
          <button
            type="button"
            class="story-tool"
            aria-label="Open the story wall here"
            title="Open the story wall here"
            onClick$={() => openWorkingRoom("story", `scene-${index.value}`)}
          >
            <Icon name="diagram" size={15} />
          </button>
        </span>
      </header>

      <SceneSheet index={index.value} rev={rev.value} />

      {!desk.readOnly && <PencilNames chapter={chapter} rev={rev.value} />}
      {!desk.readOnly && (
        <p class="story-beside__quiet">
          Select words and press{" "}
          <kbd>
            {/Mac|iP/.test(navigator.platform) ? "⌘ ⌥ K" : "Ctrl Alt K"}
          </kbd>{" "}
          to file them.
        </p>
      )}
    </section>
  );
});
