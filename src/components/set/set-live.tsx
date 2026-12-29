import { $, component$, useSignal, useVisibleTask$ } from "@qwik.dev/core";
import { getCachedAiSettings } from "../../utils/ai-orchestrator";
import {
  hasAuthenticatedConvexIdentity,
  useAuth,
} from "../../utils/auth-context";
import { useConvexClient } from "../../utils/convex-context";
import type { ScenePicture, SceneProposal } from "../../utils/scene-bench";
import {
  describeSceneWorld,
  finishSceneWorldSession,
  startSceneWorldSession,
  type SceneWorldCapability,
} from "../../utils/scene-world";
import { openSceneWorldDock } from "../../utils/scene-world-dock";
import { soFar } from "../../utils/set/reader";
import { leaveWorkingRoom } from "../../utils/working-rooms";
import { SceneWorldStage } from "../instruments/scene-world-stage";
import { Glyph } from "./glyph";
import type { ReadProps } from "./use-reader";

/** A world made as the writer walks in it, from the scene as far as this line. */
export const SetLive = component$<ReadProps>((props) => {
  const { ui } = props;
  const auth = useAuth();
  const client = useConvexClient();
  const terms = useSignal<SceneWorldCapability>();
  const told = useSignal("");

  const find = $(async () => {
    terms.value = await describeSceneWorld(await getCachedAiSettings(), {
      client: client.value ?? null,
      signedIn: hasAuthenticatedConvexIdentity(auth.value),
    });
  });
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(
    ({ track, cleanup }) => {
      track(() => hasAuthenticatedConvexIdentity(auth.value));
      const again = () => void find();
      again();
      window.addEventListener("twyne:ai-settings-saved", again);
      cleanup(() =>
        window.removeEventListener("twyne:ai-settings-saved", again),
      );
    },
    { strategy: "document-ready" },
  );

  void props.version;
  void props.readings;
  const page = props.desk?.pages[ui.order];
  if (!page) return null;
  const passage = soFar(props.desk!.folioId, page, ui.line);
  const proposals = props.desk!.ideas(ui.order).map(({ sense, text }) => ({
    dimension: sense as SceneProposal["dimension"],
    text,
    origin: "writer" as const,
  }));
  const picture = props.reader?.of(props.desk!.pages, ui.order).at(-1)?.picture;
  return (
    <div class="set-live">
      <button
        type="button"
        class="tool-btn"
        aria-label="Back to the drawing"
        title="Back to the drawing (Esc). A world that is running stops"
        data-rest
        onClick$={() => {
          ui.under = null;
        }}
      >
        <Glyph name="narrow" size={18} />
      </button>
      {/* Off the screen it is gone, and with it whatever it would cost. */}
      {props.active && (
        <SceneWorldStage
          passage={passage}
          proposals={proposals}
          referencePicture={picture ?? null}
          capability={terms.value}
          onStartSession$={async ({ preview }) =>
            startSceneWorldSession({
              settings: await getCachedAiSettings(),
              client: client.value ?? null,
              preview,
            })
          }
          onFinishSession$={async (report) => {
            await finishSceneWorldSession({
              ...report,
              client: client.value ?? null,
            });
            if (report.token.source === "twyne") await find();
          }}
          onSnapshot$={async (taken: ScenePicture) => {
            told.value = (await props.reader?.take(taken))
              ? "Kept with the pictures of this scene."
              : "There was no room on this device to keep it.";
          }}
          onUndock$={async (payload) => {
            // It goes on beside the manuscript, so the room is left for it.
            openSceneWorldDock(payload);
            leaveWorkingRoom();
          }}
        />
      )}
      <p role="status">{told.value}</p>
    </div>
  );
});
