import {
  $,
  component$,
  useSignal,
  useStyles$,
  useVisibleTask$,
} from "@qwik.dev/core";
import type { LayoutSettings } from "../../types";
import type { DesignChoices } from "../../utils/design/choose";
import { openWorkingRoom } from "../../utils/working-rooms";
import { Icon } from "../ui/icon";
import styles from "./design-choice.css?inline";

interface DesignChoiceProps {
  folioId: string;
  layout: LayoutSettings;
  kit: string;
  readOnly?: boolean;
}

const copy = (layout: LayoutSettings) =>
  JSON.parse(JSON.stringify(layout)) as LayoutSettings;

/** The piece's design by name, beside the manuscript, and the way to the rest. */
export const DesignChoice = component$<DesignChoiceProps>((props) => {
  useStyles$(styles);
  const choices = useSignal<DesignChoices>();

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    const { folioId, layout, kit } = track(() => ({
      folioId: props.folioId,
      layout: props.layout,
      kit: props.kit,
    }));
    let gone = false;
    const read = async () => {
      const { designChoices } = await import("../../utils/design/choose");
      const found = await designChoices(folioId, copy(layout), kit);
      if (!gone) choices.value = found;
    };
    void read();
    window.addEventListener("twyne:livery-changed", read);
    window.addEventListener("twyne:house-changed", read);
    cleanup(() => {
      gone = true;
      window.removeEventListener("twyne:livery-changed", read);
      window.removeEventListener("twyne:house-changed", read);
    });
  });

  const choose = $(async (value: string) => {
    const { folioId, kit } = props;
    const { chooseDesign } = await import("../../utils/design/choose");
    const layout = await chooseDesign(folioId, copy(props.layout), kit, value);
    window.dispatchEvent(
      new CustomEvent("twyne:set-layout", { detail: { folioId, layout } }),
    );
  });

  const now = choices.value;
  return (
    <span class="design-choice">
      <select
        class="design-choice__names focus-ring"
        aria-label="Design"
        title="How this piece is typeset"
        disabled={props.readOnly || !now}
        onChange$={(_, select) => choose(select.value)}
      >
        {now ? (
          <>
            {now.designs.map(({ value, label }) => (
              <option key={value} value={value} selected={now.value === value}>
                {label}
              </option>
            ))}
            {now.kept.length > 0 && (
              <optgroup label="Your designs">
                {now.kept.map(({ value, label }) => (
                  <option
                    key={value}
                    value={value}
                    selected={now.value === value}
                  >
                    {label}
                  </option>
                ))}
              </optgroup>
            )}
          </>
        ) : (
          <option>Reading the design…</option>
        )}
      </select>
      <button
        type="button"
        class="design-choice__room focus-ring"
        aria-label="Change the design in the composing room"
        title="Change the design in the composing room"
        onClick$={() => openWorkingRoom("composing")}
      >
        <Icon name="type" size={16} />
      </button>
    </span>
  );
});
