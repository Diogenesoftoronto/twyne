import { component$ } from "@qwik.dev/core";
import { likelyPlace, putAllDown, startPlace } from "../../utils/set/changes";
import { listed, the } from "../../utils/set/say";
import { slipsOf } from "./set-tray";
import { refocus, type PartProps } from "./ui";

/** Beside the line, where there is no plan yet or the page mentions more than it shows. */
export const SetLead = component$<PartProps>((props) => {
  void props.version;
  const { ui } = props;
  const stage = props.desk?.stage(ui.order);
  if (!stage) return null;
  const likely = stage.place
    ? null
    : likelyPlace(stage, props.desk!.pages[ui.order]?.heading);
  const { items, strangers } = stage.place
    ? slipsOf(stage)
    : { items: [], strangers: [] };
  const [left, fresh] = [items.length, strangers.slice(0, 4)];
  if (stage.place && !left && !fresh.length) return null;
  const names = listed(fresh.map((person) => person.name));
  return (
    <p class="set-lead">
      <span>
        {!stage.place
          ? likely
            ? `This happens in ${the(likely.name)}, which nobody has drawn yet.`
            : "Nobody has drawn where this happens yet."
          : fresh.length
            ? `${names} ${fresh.length === 1 ? "is" : "are"} on the page, and not on the plan.`
            : `${left} ${left === 1 ? "thing" : "things"} on the page ${left === 1 ? "is" : "are"} not on the plan.`}
      </span>
      <button
        type="button"
        class="set-word-key focus-ring"
        data-consequence="local"
        disabled={props.readOnly}
        title={
          fresh.length
            ? `${names} will be on the story’s list of people too`
            : "Drawn from the words, on this device. In the set you can move everything"
        }
        onClick$={async () => {
          const { desk } = props;
          const now = desk?.stage(ui.order);
          if (!desk || !now) return;
          if (!now.place) {
            const guess = likelyPlace(now, desk.pages[ui.order]?.heading);
            startPlace(
              desk,
              ui.order,
              guess?.name ?? "room",
              guess?.shape ?? "room",
              guess?.nameId,
            );
          }
          for (const { name } of fresh) await desk.addName("person", name);
          putAllDown(desk, ui.order, ui.line);
          refocus(".set-dispute__ways button");
        }}
      >
        {!stage.place
          ? `Draw ${likely ? the(likely.name) : "a room"} from the words`
          : fresh.length
            ? `Put ${fresh.length === 1 ? names : "them"} on the plan`
            : left === 1
              ? "Set it down"
              : `Set all ${left} down`}
      </button>
    </p>
  );
});
