import {
  noSerialize,
  useSignal,
  useVisibleTask$,
  type NoSerialize,
  type Signal,
} from "@qwik.dev/core";
import { setDesk, type SetDesk } from "../../utils/set/desk";

export interface OpenDesk {
  desk: Signal<NoSerialize<SetDesk>>;
  /** Rises whenever anything on the desk changes. Read it to draw again. */
  version: Signal<number>;
}

/** The folio's sets, shared by the room, the slip and the plan by the page. */
export function useSetDesk(props: { folioId: string }): OpenDesk {
  const desk = useSignal<NoSerialize<SetDesk>>();
  const version = useSignal(0);
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(
    ({ track, cleanup }) => {
      const found = setDesk(track(() => props.folioId));
      desk.value = noSerialize(found);
      version.value++;
      cleanup(found.listen(() => version.value++));
      void found.open();
    },
    { strategy: "document-ready" },
  );
  return { desk, version };
}
