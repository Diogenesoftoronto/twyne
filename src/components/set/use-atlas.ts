import {
  $,
  noSerialize,
  useSignal,
  useVisibleTask$,
  type NoSerialize,
  type QRL,
  type Signal,
} from "@qwik.dev/core";
import {
  hasAuthenticatedConvexIdentity,
  useAuth,
} from "../../utils/auth-context";
import { useConvexClient } from "../../utils/convex-context";
import {
  readAccess,
  throughTwyne,
  type AtlasAccess,
} from "../../utils/set/atlas/line";
import { pressFor, type Press } from "../../utils/set/atlas/press";
import type { SetDesk } from "../../utils/set/desk";
import type { PartProps } from "./ui";

/** Who may send what: the account and its key, or why there is none. */
export type Standing =
  | { is: "unasked" }
  | { is: "asking" }
  | { is: "signed-out" }
  /** Twyne's server does not answer. */
  | { is: "away" }
  | { is: "known"; access: AtlasAccess };

/** What the parts of the large view are handed. */
export interface PrintProps extends PartProps {
  active: boolean;
  press?: NoSerialize<Press>;
  /** Rises when a print or a job changes. */
  prints: number;
  standing: Standing;
  ask$: QRL<() => Promise<void>>;
}

export interface OpenPress {
  press: Signal<NoSerialize<Press>>;
  /** Rises whenever a print or a job changes. Read it to draw again. */
  version: Signal<number>;
  standing: Signal<Standing>;
  /** Ask the server about the key. Nothing does until the writer wants to paint. */
  ask: QRL<() => Promise<void>>;
}

/** The place's pictures, and the jobs that are out for more. */
export function useAtlas(
  props: { active: boolean },
  desk: Signal<NoSerialize<SetDesk>>,
  /** Rises when the desk changes; its scope is only known once it is open. */
  deskVersion: Signal<number>,
): OpenPress {
  const client = useConvexClient();
  const auth = useAuth();
  const press = useSignal<NoSerialize<Press>>();
  const version = useSignal(0);
  const standing = useSignal<Standing>({ is: "unasked" });

  const ask = $(async () => {
    if (!hasAuthenticatedConvexIdentity(auth.value) || !client.value) {
      standing.value = { is: auth.value.loading ? "asking" : "signed-out" };
      return;
    }
    if (standing.value.is !== "known") standing.value = { is: "asking" };
    try {
      const access = await readAccess(client.value);
      standing.value = access ? { is: "known", access } : { is: "signed-out" };
    } catch {
      standing.value = { is: "away" };
    }
  });

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    const open = track(() => props.active);
    const scope = track(() => {
      void deskVersion.value;
      return desk.value?.ready ? desk.value.scope : null;
    });
    const signedIn = track(() => hasAuthenticatedConvexIdentity(auth.value));
    const line = track(() => client.value);
    if (!open || !scope || !desk.value) return;
    const found = pressFor(scope);
    press.value = noSerialize(found);
    const forget = found.listen(() => version.value++);
    let left = false;
    cleanup(() => {
      left = true;
      forget();
      found.rest();
    });
    void found.load().then(() => {
      if (left) return;
      found.start(signedIn && line ? throughTwyne(line) : null);
      if (found.shelf.jobs.length || standing.value.is !== "unasked")
        void ask();
    });
  });

  return { press, version, standing, ask };
}
