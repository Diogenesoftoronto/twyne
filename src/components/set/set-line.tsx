import {
  component$,
  useSignal,
  useVisibleTask$,
  type NoSerialize,
  type QRL,
} from "@qwik.dev/core";
import type { Editor } from "@tiptap/core";
import { SetSlip } from "./set-slip";

/** Asks for the plan at the caret. A second time goes into it. */
export const SET_HERE = "twyne:set-here";

export interface SetLineProps {
  folioId: string;
  editor: NoSerialize<Editor> | undefined;
  readOnly: boolean;
  /** Keep the plan on the board, where it follows the caret. */
  onBeside$: QRL<() => void>;
}

/** Waits by the line. Nothing of the set is loaded until it is asked for. */
export const SetLine = component$<SetLineProps>((props) => {
  const asked = useSignal(0);
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    const show = () => {
      asked.value++;
    };
    window.addEventListener(SET_HERE, show);
    cleanup(() => window.removeEventListener(SET_HERE, show));
  });
  return asked.value ? (
    <SetSlip
      {...props}
      active
      asked={asked.value}
      onClose$={() => {
        asked.value = 0;
      }}
    />
  ) : null;
});
