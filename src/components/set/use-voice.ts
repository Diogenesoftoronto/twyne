import { useSignal, useVisibleTask$, type Signal } from "@qwik.dev/core";
import { resolveFeatureConfig } from "../../utils/ai-client";
import { getCachedAiSettings } from "../../utils/ai-orchestrator";
import {
  hasAuthenticatedConvexIdentity,
  useAuth,
} from "../../utils/auth-context";
import type { Consequence } from "../../utils/consequence";
import { useConvexClient } from "../../utils/convex-context";

/** Who reads aloud, and where the words go for it. Null when nobody can. */
export interface Voice {
  to: Consequence;
  where: string;
  /** This device could read, once it has fetched the voice. */
  absent?: boolean;
}

export function useVoice(props: {
  active: boolean;
}): Readonly<Signal<Voice | null>> {
  const auth = useAuth();
  const client = useConvexClient();
  const voice = useSignal<Voice | null>(null);
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(
    ({ track, cleanup }) => {
      const signedIn = track(
        () => hasAuthenticatedConvexIdentity(auth.value) && !!client.value,
      );
      if (!track(() => props.active)) return;
      let gone = false;
      const read = async () => {
        const narrator = resolveFeatureConfig(
          await getCachedAiSettings(),
          "voice-narration",
        );
        const own = narrator?.provider.type === "supertonic";
        const absent =
          own &&
          !(await import("../../utils/supertonic-tts")
            .then(({ isSupertonicReady }) => isSupertonicReady())
            .catch(() => false));
        if (gone) return;
        voice.value = own
          ? { to: "local", where: "on this device, without a charge", absent }
          : narrator
            ? {
                to: "provider",
                where: `by ${narrator.provider.name}. The scene’s words go there, and it may charge you for them`,
              }
            : signedIn
              ? {
                  to: "credit",
                  where:
                    "by Twyne’s own voice. The scene’s words go to it, and it draws on your credit",
                }
              : null;
      };
      const again = () => void read();
      again();
      window.addEventListener("twyne:ai-settings-saved", again);
      cleanup(() => {
        gone = true;
        window.removeEventListener("twyne:ai-settings-saved", again);
      });
    },
    { strategy: "document-ready" },
  );
  return voice;
}
