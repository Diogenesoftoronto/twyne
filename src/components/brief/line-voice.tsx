import {
  $,
  component$,
  noSerialize,
  useSignal,
  useStore,
  useVisibleTask$,
  type NoSerialize,
  type PropFunction,
} from "@qwik.dev/core";
import type { Persona } from "../../types";
import type { AppError } from "../../types/application-errors";
import { normalizeApplicationError } from "../../utils/application-errors";
import { useAuth } from "../../utils/auth-context";
import { useConvexClient } from "../../utils/convex-context";
import {
  createPauseDetector,
  spokenCommand,
  type LineOutcome,
  type VoiceCommand,
  type VoiceEntry,
  type VoicePlace,
} from "../../utils/line-voice";
import type { RoomLogLine } from "../../utils/room-log";
import {
  speakToEnd,
  speechState,
  stopSpeech,
  unlockSpeechPlayback,
  type SpeakRequest,
} from "../../utils/speech";
import {
  canRecord,
  startRecording,
  transcribeRecording,
  type RecorderHandle,
} from "../../utils/voice-notes";
import { ApplicationNotice } from "../ui/application-notice";
import { Icon } from "../ui/icon";
import { roomSpeechId } from "./room-thread";

interface LineVoiceProps {
  /** The editors who may speak, for their voices. */
  cast: Persona[];
  /** The brief's questions by name, for "go to the reader". */
  entries: VoiceEntry[];
  /** The question at hand, so a turn in flight notices the page being turned. */
  step: number;
  /** The question at hand takes one line of words. */
  speakable: boolean;
  disabled?: boolean;
  /** Where the writer is now. Asked each turn, since the form moves on. */
  where$: PropFunction<() => VoicePlace>;
  /** Dictated words, for the line. The writer reads them before committing. */
  onDictated$: PropFunction<(heard: string) => void>;
  /** Words spoken hands-free: committed as a typed line would be. */
  onSpoken$: PropFunction<(heard: string) => Promise<LineOutcome>>;
  onCommand$: PropFunction<(command: VoiceCommand) => void>;
}

type VoiceMode = "off" | "dictate" | "hands-free";
type VoicePhase =
  | "idle"
  /** The question is being read aloud. */
  | "asking"
  /** The microphone is open and nobody has spoken yet. */
  | "listening"
  /** The writer is talking. */
  | "hearing"
  /** The recording is being set down as words. */
  | "setting"
  /** The room has the line. */
  | "reading"
  /** An editor is answering aloud. */
  | "speaking";

interface VoiceStore {
  mode: VoiceMode;
  phase: VoicePhase;
  level: number;
  /** The last thing heard, shown until the next turn. */
  heard: string;
  /** Who is speaking, while an editor is. */
  speaker: string;
  /** Why nothing is read aloud, when it cannot be. Hands-free carries on. */
  silent: string;
  error: AppError | null;
  /** Bumped to retire whatever turn is in flight. */
  run: number;
  /** A reading this component started is sounding. */
  voicing: boolean;
  handle: NoSerialize<RecorderHandle> | null;
  abort: NoSerialize<AbortController> | null;
}

const TICK_MS = 100;
/** Two recordings in a row with no words in them: the microphone is given back. */
const BLANKS = 2;

const HANDS_FREE =
  "Hands-free: each question is read aloud and you answer out loud. Say “next”, “go back”, “repeat”, “scratch that” or “stop”, or call an editor by name.";

const PHASES: Record<VoicePhase, string> = {
  idle: "",
  asking: "Reading the question aloud",
  listening: "Listening",
  hearing: "Listening",
  setting: "Setting down what you said",
  reading: "The room is reading",
  speaking: "An editor is speaking",
};

/**
 * Follow the microphone until the writer pauses, nobody speaks, the question
 * changes under a writer who has not started, or it is called off.
 */
function untilPause(
  handle: RecorderHandle,
  watch: {
    alive: () => boolean;
    moved: () => boolean;
    level: (value: number) => void;
    started: () => void;
  },
): Promise<"end" | "nobody" | "moved" | "stopped"> {
  const detector = createPauseDetector({ tickMs: TICK_MS });
  return new Promise((resolve) => {
    const timer = setInterval(() => {
      if (!watch.alive()) {
        clearInterval(timer);
        resolve("stopped");
        return;
      }
      // Mid-sentence the words are kept; they go to wherever the writer is.
      if (!detector.heard() && watch.moved()) {
        clearInterval(timer);
        resolve("moved");
        return;
      }
      // Unsmoothed: the meter's own level trails off too slowly to end a turn.
      const level = handle.loudness();
      watch.level(level);
      const verdict = detector.push(level);
      if (verdict === "start") watch.started();
      else if (verdict) {
        clearInterval(timer);
        resolve(verdict);
      }
    }, TICK_MS);
  });
}

/**
 * Voice on the line the writer is already answering on.
 *
 * Two keys beside the paperclip. The microphone takes dictation: the words
 * land on the line and wait to be read and committed like anything typed.
 * The waveform is hands-free: the question is read aloud, the answer is
 * spoken, and a pause commits it. Whatever the room does next it does aloud
 * as well, each editor in their own voice.
 *
 * There is no second surface and no transcript to approve. Everything said
 * ends up where typing would have put it.
 */
export const LineVoice = component$<LineVoiceProps>((props) => {
  const clientSig = useConvexClient();
  const auth = useAuth();
  const root = useSignal<HTMLElement>();
  const ready = useSignal(false);
  const store = useStore<VoiceStore>({
    mode: "off",
    phase: "idle",
    level: 0,
    heard: "",
    speaker: "",
    silent: "",
    error: null,
    run: 0,
    voicing: false,
    handle: null,
    abort: null,
  });

  /** Give the microphone back and go quiet. Safe to call at any point. */
  const halt = $(() => {
    store.run++;
    store.handle?.cancel();
    store.handle = null;
    store.abort?.abort();
    store.abort = null;
    if (store.voicing) stopSpeech();
    store.voicing = false;
    store.mode = "off";
    store.phase = "idle";
    store.level = 0;
    store.heard = "";
    store.speaker = "";
  });

  const fail = $(async (err: unknown, operation: string) => {
    await halt();
    store.error = normalizeApplicationError(err, {
      source: operation === "record" ? "application" : "provider",
      metadata: { feature: "voice-notes", operation },
    });
  });

  const handsFree = $(async () => {
    const mine = ++store.run;
    const alive = () => store.run === mine;
    store.mode = "hands-free";
    store.phase = "asking";
    store.error = null;
    store.silent = "";
    store.heard = "";

    const say = async (request: SpeakRequest) => {
      if (store.silent) return;
      store.voicing = true;
      const read = await speakToEnd({
        ...request,
        client: clientSig.value ?? null,
        signedIn: Boolean(auth.value.user),
      });
      if (!alive()) return;
      store.voicing = false;
      if (read) return;
      // No voice to read with is not a reason to stop listening.
      store.silent =
        speechState().error?.message || "Nothing could be read aloud.";
      stopSpeech();
    };
    const voice = async (scope: string, lines: RoomLogLine[]) => {
      for (const line of lines) {
        const editor = props.cast.find((e) => e.id === line.speakerId);
        if (!editor || !alive()) continue;
        store.phase = "speaking";
        store.speaker = editor.name;
        await say({
          id: roomSpeechId(scope, line.id),
          text: line.text.replace(/\*\*/g, ""),
          voice: editor.speechVoice,
          voices: editor.speechVoices,
          instructions: editor.voice,
          label: editor.name,
          author: editor.name,
        });
      }
      store.speaker = "";
    };

    let asked = -1;
    let blanks = 0;
    /** What the room last said on the question at hand, for "say that again". */
    let last: { step: number; lines: RoomLogLine[] } | null = null;
    try {
      while (alive()) {
        const place = await props.where$();
        if (!alive()) return;
        // Particulars, pasted material and references are not one spoken line.
        if (!place.scope) break;
        if (asked !== place.step) {
          asked = place.step;
          store.phase = "asking";
          store.heard = "";
          await say({
            id: `line-voice-question-${place.step}`,
            text: place.question,
            label: "The question",
          });
          if (!alive()) return;
        }

        const handle = await startRecording();
        if (!alive()) {
          handle.cancel();
          return;
        }
        store.handle = noSerialize(handle);
        // Only once the microphone is really open does it say it is listening.
        store.phase = "listening";
        store.level = 0;
        const turn = await untilPause(handle, {
          alive,
          moved: () => props.step !== place.step,
          level: (value) => {
            store.level = value;
          },
          started: () => {
            store.phase = "hearing";
            store.heard = "";
          },
        });
        if (turn === "stopped") return;
        store.handle = null;
        if (turn === "moved") {
          // Another question came up by hand: read that one instead.
          handle.cancel();
          continue;
        }
        if (turn === "nobody") {
          handle.cancel();
          break;
        }
        const recording = await handle.stop();
        if (!alive()) return;

        store.phase = "setting";
        store.level = 0;
        const abort = new AbortController();
        store.abort = noSerialize(abort);
        const { text } = await transcribeRecording({
          blob: recording.blob,
          mimeType: recording.mimeType,
          client: clientSig.value ?? null,
          prompt: place.hint,
          signal: abort.signal,
        });
        if (!alive()) return;
        store.abort = null;
        const heard = text.trim();
        if (!heard) {
          if (++blanks >= BLANKS) break;
          continue;
        }
        blanks = 0;
        store.heard = heard;

        const command = spokenCommand(heard, props.entries);
        if (command?.kind === "stop") break;
        if (command?.kind === "repeat") {
          if (last?.step === place.step) await voice(place.scope, last.lines);
          else asked = -1;
          continue;
        }
        if (command) {
          await props.onCommand$(command);
          continue;
        }

        store.phase = "reading";
        const outcome = await props.onSpoken$(heard);
        if (!alive()) return;
        if (outcome.kind !== "said") continue;
        last = { step: place.step, lines: outcome.lines };
        await voice(place.scope, outcome.lines);
        // The editor has had their say on this question; it is not re-read.
        asked = place.step;
      }
    } catch (err) {
      if (alive()) await fail(err, "hands-free");
      return;
    }
    if (alive()) await halt();
  });

  const toggleHandsFree = $(async () => {
    if (store.mode === "hands-free") {
      await halt();
      return;
    }
    // Before any await, so the press still counts as leave to make sound.
    unlockSpeechPlayback();
    if (store.mode !== "off") await halt();
    await handsFree();
  });

  const dictate = $(async () => {
    if (store.mode === "hands-free") return;
    if (store.mode === "off") {
      const mine = ++store.run;
      store.error = null;
      store.heard = "";
      store.mode = "dictate";
      store.phase = "idle";
      try {
        const handle = await startRecording();
        if (store.run !== mine) {
          handle.cancel();
          return;
        }
        store.handle = noSerialize(handle);
        store.phase = "listening";
      } catch (err) {
        if (store.run === mine) await fail(err, "record");
      }
      return;
    }
    // A second press: stop, and put the words on the line.
    const handle = store.handle;
    if (!handle || store.phase !== "listening") return;
    const mine = store.run;
    store.handle = null;
    store.phase = "setting";
    store.level = 0;
    try {
      const recording = await handle.stop();
      const place = await props.where$();
      if (store.run !== mine) return;
      const abort = new AbortController();
      store.abort = noSerialize(abort);
      const { text } = await transcribeRecording({
        blob: recording.blob,
        mimeType: recording.mimeType,
        client: clientSig.value ?? null,
        prompt: place.hint,
        signal: abort.signal,
      });
      if (store.run !== mine) return;
      await halt();
      if (text.trim()) await props.onDictated$(text.trim());
    } catch (err) {
      if (store.run === mine) await fail(err, "transcribe");
    }
  });

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    ready.value = canRecord();
    // Leaving the brief must not leave a microphone open behind it.
    cleanup(() => {
      store.run++;
      store.handle?.cancel();
      store.abort?.abort();
      if (store.voicing) stopSpeech();
    });
  });

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    const mode = track(() => store.mode);
    if (mode === "off") return;
    // The hands-free loop meters its own turns; dictation has no loop.
    const meter =
      mode === "dictate"
        ? setInterval(() => {
            store.level = store.handle?.loudness() ?? 0;
          }, TICK_MS)
        : undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        void halt();
        return;
      }
      if (mode !== "hands-free") return;
      if (root.value?.contains(event.target as Node)) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      // Hands on the keys again: the writer has taken the line back.
      if (
        event.key.length === 1 ||
        event.key === "Enter" ||
        event.key === "Backspace" ||
        event.key === "Delete"
      )
        void halt();
    };
    document.addEventListener("keydown", onKey, true);
    cleanup(() => {
      if (meter) clearInterval(meter);
      document.removeEventListener("keydown", onKey, true);
    });
  });

  // The hands-free loop outlives any one question; a question with no line
  // to speak into ends it from inside. Disabling only blocks starting.
  const blocked = props.disabled || !props.speakable;
  const dictating = store.mode === "dictate";
  const free = store.mode === "hands-free";
  const open = store.phase === "listening" || store.phase === "hearing";
  const phase =
    store.phase === "speaking" && store.speaker
      ? `${store.speaker} is speaking`
      : PHASES[store.phase];
  const detail = [phase, store.silent].filter(Boolean).join(". ");

  return (
    <span
      ref={root}
      class="line-voice"
      data-mode={store.mode}
      data-phase={store.phase}
    >
      {ready.value && (
        <>
          <button
            type="button"
            class="line-voice__key icon-btn p-1"
            aria-pressed={dictating}
            aria-label={dictating ? "Stop dictating" : "Dictate"}
            title={
              dictating
                ? "Stop, and put the words on the line"
                : "Dictate this answer. The words land on the line for you to read."
            }
            disabled={
              free ||
              (dictating ? store.phase !== "listening" : Boolean(blocked))
            }
            onClick$={dictate}
          >
            <Icon name="microphone" size={16} />
          </button>
          <button
            type="button"
            class="line-voice__key icon-btn p-1"
            aria-pressed={free}
            aria-label={free ? "Stop hands-free" : "Hands-free"}
            title={free ? "Stop hands-free. Any key stops it too." : HANDS_FREE}
            disabled={dictating || (!free && Boolean(blocked))}
            onClick$={toggleHandsFree}
          >
            <Icon name="soundwave" size={16} />
          </button>
        </>
      )}
      {store.mode !== "off" && (
        <span class="line-voice__status" role="status" title={detail}>
          <span class="sr-only">{detail}</span>
          {open ? (
            <VoiceMeter level={store.level} />
          ) : (
            <span class="line-voice__glyph" aria-hidden="true">
              {store.phase === "asking" || store.phase === "speaking" ? (
                <Icon name="soundwave" size={14} />
              ) : (
                "✦"
              )}
            </span>
          )}
          {store.heard && <span class="line-voice__heard">{store.heard}</span>}
          {store.silent && (
            <span class="line-voice__muted" aria-hidden="true">
              <Icon name="alert-circle" size={13} />
            </span>
          )}
        </span>
      )}
      {store.error && (
        <span class="line-voice__notice">
          <ApplicationNotice
            error={store.error}
            compact
            recoveryLabel="Open AI settings"
            recoveryHref="/settings/"
            onDismiss$={$(() => {
              store.error = null;
            })}
          />
        </span>
      )}
    </span>
  );
});

function VoiceMeter({ level }: { level: number }) {
  const bars = 5;
  return (
    <span class="line-voice__meter" aria-hidden="true">
      {Array.from({ length: bars }, (_, i) => (
        <span key={i} data-lit={level * bars > i ? "true" : "false"} />
      ))}
    </span>
  );
}
