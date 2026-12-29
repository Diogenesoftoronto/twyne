import {
  $,
  noSerialize,
  useSignal,
  useVisibleTask$,
  type NoSerialize,
  type QRL,
  type Signal,
} from "@qwik.dev/core";
import { getCachedAiSettings } from "../../utils/ai-orchestrator";
import {
  hasAuthenticatedConvexIdentity,
  useAuth,
} from "../../utils/auth-context";
import { useConvexClient } from "../../utils/convex-context";
import {
  describeScenePictures,
  type ScenePictureCapability,
} from "../../utils/scene-media";
import type { SetDesk } from "../../utils/set/desk";
import {
  chosenModel,
  readerFor,
  type Model,
  type Reader,
} from "../../utils/set/reader";
import type { SetUi } from "./ui";
import type { PrintProps } from "./use-atlas";

/** What the parts of the large view are handed. */
export interface ReadProps extends PrintProps {
  reader?: NoSerialize<Reader>;
  /** Rises when a picture from the words, or a reading of one, changes. */
  readings: number;
  terms: ScenePictureCapability | null;
  model$: OpenReader["model"];
}

/** All of it again, for a part of a part. */
export const handedOn = (props: ReadProps): ReadProps => ({
  desk: props.desk,
  version: props.version,
  ui: props.ui,
  trial: props.trial,
  readOnly: props.readOnly,
  active: props.active,
  press: props.press,
  prints: props.prints,
  standing: props.standing,
  ask$: props.ask$,
  reader: props.reader,
  readings: props.readings,
  terms: props.terms,
  model$: props.model$,
});

export interface OpenReader {
  reader: Signal<NoSerialize<Reader>>;
  /** Rises whenever a picture or a reading of one changes. */
  version: Signal<number>;
  /** Where a picture would go and what it costs, once somebody wants to know. */
  terms: Signal<ScenePictureCapability | null>;
  model: QRL<() => Promise<NoSerialize<Model>>>;
}

/** Pictures from the words alone, and the reading of any picture. */
export function useReader(
  props: { active: boolean },
  desk: Signal<NoSerialize<SetDesk>>,
  ui: SetUi,
): OpenReader {
  const client = useConvexClient();
  const auth = useAuth();
  const reader = useSignal<NoSerialize<Reader>>();
  const version = useSignal(0);
  const terms = useSignal<ScenePictureCapability | null>(null);

  const model = $(async () =>
    noSerialize(chosenModel(await getCachedAiSettings(), client.value ?? null)),
  );

  // The pictures are large: nothing brings them out before the large view does.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    const folioId = track(() => desk.value?.folioId);
    if (!track(() => props.active && ui.wide) || !folioId) return;
    const found = readerFor(folioId);
    reader.value = noSerialize(found);
    cleanup(found.listen(() => version.value++));
    void found.load();
  });

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    const what = track(() => ui.asking?.what);
    const signedIn = track(() => hasAuthenticatedConvexIdentity(auth.value));
    if (!what) return;
    let left = false;
    const read = async () => {
      const settings = await getCachedAiSettings();
      const said = await describeScenePictures(settings, {
        client: client.value ?? null,
        signedIn,
        readOnly: what === "reading",
      });
      if (!left) terms.value = said;
    };
    const again = () => void read();
    terms.value = null;
    again();
    window.addEventListener("twyne:ai-settings-saved", again);
    cleanup(() => {
      left = true;
      window.removeEventListener("twyne:ai-settings-saved", again);
    });
  });

  return { reader, version, terms, model };
}
