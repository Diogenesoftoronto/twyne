import { component$, useSignal, useVisibleTask$ } from "@qwik.dev/core";
import {
  hasAuthenticatedConvexIdentity,
  useAuth,
} from "../../utils/auth-context";
import { useConvexClient } from "../../utils/convex-context";
import { lineAt, paragraphs, stays } from "../../utils/set/run";
import { speakQueue, stopSpeech } from "../../utils/speech";
import { useSpeechPlayer } from "../../utils/use-speech-player";
import { Glyph } from "./glyph";
import type { PartProps } from "./ui";
import { useVoice } from "./use-voice";

/** The room's own reading, among whatever else is read aloud in the app. */
const OWNER = "set-run";

/**
 * Run the scene: the page goes by as fast as it is read, and the people on the
 * plan with it. Quietly, or with a voice.
 */
export const SetRun = component$<PartProps & { active: boolean }>((props) => {
  const { ui } = props;
  const auth = useAuth();
  const client = useConvexClient();
  const { state: speech } = useSpeechPlayer();
  const voice = useVoice(props);
  const trouble = useSignal<"nobody" | "absent" | "failed" | null>(null);
  /** The voice was heard to begin, so its silence now means it is done. */
  const heard = useSignal(false);

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(
    ({ track, cleanup }) => {
      const running = track(() => ui.running);
      const line = track(() => ui.line);
      if (!track(() => props.active)) {
        ui.running = null;
        return;
      }
      if (running !== "quiet") return;
      const lines = props.desk?.stage(ui.order)?.lines ?? [];
      const wait = setTimeout(
        () => {
          if (line < lines.length - 1) ui.line = line + 1;
          else ui.running = null;
        },
        stays(lines[line]?.text ?? ""),
      );
      cleanup(() => clearTimeout(wait));
    },
    { strategy: "document-ready" },
  );

  // Another scene is another run.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(
    ({ track }) => {
      track(() => ui.order);
      ui.running = null;
    },
    { strategy: "document-ready" },
  );

  // The voice leads, and the page follows it.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(
    ({ track }) => {
      const aloud = track(() => ui.running) === "aloud";
      const { ownerId, status, queueIndex, currentTime, duration } = track(
        () => ({ ...speech }),
      );
      const ours = ownerId === OWNER;
      if (!aloud) {
        if (ours && heard.value) stopSpeech();
        heard.value = false;
        return;
      }
      if (ours && status === "error") trouble.value = "failed";
      if (ours && status !== "error") heard.value = true;
      else if (heard.value || trouble.value) {
        heard.value = false;
        ui.running = null;
        return;
      }
      if (!ours || status !== "playing") return;
      const now = paragraphs(props.desk?.stage(ui.order)?.lines ?? [])[
        queueIndex
      ];
      if (now) ui.line = lineAt(now, duration ? currentTime / duration : 0);
    },
    { strategy: "document-ready" },
  );

  const [quiet, aloud] = [ui.running === "quiet", ui.running === "aloud"];
  return (
    <div class="set-run">
      <button
        type="button"
        class="tool-btn"
        aria-pressed={quiet}
        aria-label={quiet ? "Stop here" : "Run the scene"}
        title={
          quiet
            ? "Stop here"
            : "Run the scene. The page goes by as fast as it is read, and everybody moves with it"
        }
        onClick$={() => {
          const last = (props.desk?.stage(ui.order)?.lines.length ?? 1) - 1;
          if (ui.running === "quiet") ui.running = null;
          else {
            if (ui.line >= last) ui.line = 0;
            ui.running = "quiet";
          }
        }}
      >
        <Glyph name={quiet ? "halt" : "run"} size={17} />
      </button>
      <button
        type="button"
        class="tool-btn"
        data-consequence={voice.value?.to}
        aria-pressed={aloud}
        aria-label={aloud ? "Stop reading" : "Run it aloud"}
        title={
          aloud
            ? "Stop reading"
            : `Run it aloud${voice.value ? `, read ${voice.value.where}` : ""}`
        }
        onClick$={() => {
          trouble.value = null;
          if (ui.running === "aloud") {
            ui.running = null;
            return;
          }
          if (!voice.value || voice.value.absent) {
            trouble.value = voice.value ? "absent" : "nobody";
            return;
          }
          const all = paragraphs(props.desk?.stage(ui.order)?.lines ?? []);
          const from = all.findIndex(({ lines }) =>
            lines.some(({ n }) => n === ui.line),
          );
          const signedIn = hasAuthenticatedConvexIdentity(auth.value);
          ui.running = "aloud";
          void speakQueue(
            all.map(({ text }, n) => ({
              text,
              id: `${OWNER}:${n}`,
              label: "The scene",
              client: client.value,
              signedIn,
            })),
            { startIndex: Math.max(0, from), ownerId: OWNER },
          );
        }}
      >
        <Glyph name={aloud ? "halt" : "voice"} size={17} />
      </button>
      <p role="status">
        {trouble.value === "nobody" ? (
          <>
            To hear it, choose a voice in <a href="/settings/">Settings</a>.
          </>
        ) : trouble.value === "absent" ? (
          <>
            This device can read it to you once the voice has been downloaded,
            in <a href="/settings/">Settings</a>.
          </>
        ) : trouble.value === "failed" ? (
          "The voice did not answer. The scene still runs without it."
        ) : null}
      </p>
    </div>
  );
});
