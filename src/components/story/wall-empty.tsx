import { component$, useContext } from "@qwik.dev/core";
import { Icon } from "../ui/icon";
import { KindSort } from "./parts";
import { PencilNames } from "./pencil-names";
import { lendTable, storyTable } from "./story-desk";
import { askLine, WallContext } from "./wall-state";

/** Nothing is filed yet: three ways in, none of them a form. */
export const EmptyWall = component$(() => {
  const wall = useContext(WallContext);
  void wall.rev;
  const readOnly = storyTable()?.readOnly;
  return (
    <div class="wall-empty">
      <h3>Start with one thing you know</h3>
      <ol>
        <li>
          <KindSort kind="happening" />
          <button
            type="button"
            class="wall-empty__way"
            onClick$={() => askLine(wall, "happening")}
          >
            Say something that happened
          </button>
          <span>
            in the line below, the way you would tell a friend. Who, where and
            when are read out of it.
          </span>
        </li>
        <li>
          <KindSort kind="clue" />
          <b>Or select words in the manuscript</b>
          <span>
            and press{" "}
            <kbd>
              {/Mac|iP/.test(navigator.platform) ? "⌘ ⌥ K" : "Ctrl Alt K"}
            </kbd>
            . They are filed where they stand, and you keep writing.
          </span>
        </li>
        <li>
          <Icon name="eye" size={14} />
          <button
            type="button"
            class="wall-empty__way"
            onClick$={async () => {
              const { ExampleTable } = await import("./example-table");
              lendTable(new ExampleTable());
              wall.pick = null;
            }}
          >
            Or look at a finished one
          </button>
          <span>
            a short mystery with a real solution, two false alibis, and one hole
            of every kind.
          </span>
        </li>
      </ol>
      {!readOnly && <PencilNames rev={wall.rev} />}
    </div>
  );
});
