import {
  $,
  component$,
  useSignal,
  useStore,
  useVisibleTask$,
  type PropFunction,
} from "@qwik.dev/core";
import type { Persona, ProjectBrief } from "../../types";
import type { AppError } from "../../types/application-errors";
import { useAuth } from "../../utils/auth-context";
import { readDeskFloor, speakAtDesk } from "../../utils/brief-room";
import { useConvexClient } from "../../utils/convex-context";
import { referenceNoteForInterview } from "../../utils/reference-intake";
import { withoutMentions, yieldsTo } from "../../utils/room-floor";
import {
  appendRoomLog,
  clearRoomLog,
  loadRoomLog,
  ROOM_LOG_EVENT,
  WRITER_ID,
  type RoomLogLine,
} from "../../utils/room-log";
import { RoomLineItem, RoomLinePending } from "../brief/room-thread";
import { ApplicationNotice } from "../ui/application-notice";
import { ChatComposer } from "../ui/chat-composer";
import { HoldToConfirm } from "../ui/hold-to-confirm";
import { Icon } from "../ui/icon";

interface RoomTalkProps {
  folioId: string;
  cast: Persona[];
  brief: ProjectBrief | null;
  /** The draft as the panel last saw it; the editor is asked again on send. */
  manuscript: string;
  /** False while the stream shows notes only: the line stays, the talk goes. */
  showThread: boolean;
  /** The writer said something, so the talk has to be on screen. */
  onSaid$?: PropFunction<() => void>;
}

/** As much of the room as an editor is shown before answering. */
const THREAD_CONTEXT = 6;

/** The draft as the editor holds it right now, or "" when no editor answers. */
function readDraftText(): string {
  let text = "";
  const receive = (event: Event) => {
    const detail = (event as CustomEvent).detail;
    if (typeof detail === "string") text = detail;
  };
  window.addEventListener("twyne:draft-text", receive);
  window.dispatchEvent(new CustomEvent("twyne:request-draft"));
  window.removeEventListener("twyne:draft-text", receive);
  return text;
}

/**
 * The room beside the manuscript: one line to speak on, and the thread of
 * what was said, which began when the brief was written.
 *
 * Whatever the writer puts here is an ask, so somebody answers. An `@name`
 * goes to that editor; otherwise System One picks whose remit fits, and with
 * no judgement to be had the room takes turns. The editor who answers may
 * hand the rest to one colleague, once.
 *
 * A note is pinned to a passage and lives in the feed above. This is the
 * talk around them, and it is the same composer as everywhere else, so a
 * question can be spoken as readily as typed.
 */
export const RoomTalk = component$<RoomTalkProps>((props) => {
  const clientSig = useConvexClient();
  const auth = useAuth();
  const end = useSignal<HTMLElement>();
  const talk = useStore<{
    lines: RoomLogLine[];
    draft: string;
    busy: { speakerId?: string } | null;
    lastSpeakerId: string | null;
    error: AppError | null;
    /** Bumped to drop a reply the writer stopped waiting for. */
    generation: number;
  }>({
    lines: [],
    draft: "",
    busy: null,
    lastSpeakerId: null,
    error: null,
    generation: 0,
  });

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(async ({ track, cleanup }) => {
    const folioId = track(() => props.folioId);
    const onLog = (event: Event) => {
      const detail = (
        event as CustomEvent<{ folioId: string; lines: RoomLogLine[] }>
      ).detail;
      if (detail?.folioId === folioId) talk.lines = detail.lines;
    };
    window.addEventListener(ROOM_LOG_EVENT, onLog);
    cleanup(() => window.removeEventListener(ROOM_LOG_EVENT, onLog));
    talk.lines = await loadRoomLog(folioId);
    talk.lastSpeakerId =
      [...talk.lines].reverse().find((line) => line.speakerId !== WRITER_ID)
        ?.speakerId ?? null;
  });

  // Keep the newest line in view while the room is being talked to.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track }) => {
    const count = track(() => talk.lines.length);
    const waiting = track(() => talk.busy?.speakerId);
    if (!props.showThread || (count === 0 && !waiting)) return;
    if (talk.generation === 0) return;
    end.value?.scrollIntoView({ block: "nearest" });
  });

  const send = $(async () => {
    const text = talk.draft.trim();
    if (!text || talk.busy) return;
    talk.draft = "";
    talk.error = null;
    const generation = ++talk.generation;
    const current = () => generation === talk.generation;
    const folioId = props.folioId;
    const cast = props.cast;
    const lineId = () =>
      `desk-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const nameOf = (id: string) =>
      cast.find((editor) => editor.id === id)?.name ?? "Writer";
    const earlier = talk.lines.slice(-THREAD_CONTEXT).map((line) => ({
      speaker: nameOf(line.speakerId),
      text: line.text,
    }));

    talk.busy = {};
    talk.lines = await appendRoomLog(folioId, [
      { id: lineId(), speakerId: WRITER_ID, text, at: Date.now() },
    ]);
    await props.onSaid$?.();

    const decision = await readDeskFloor(clientSig.value, {
      text,
      cast: cast.map(({ id, name, role, focus }) => ({
        id,
        name,
        role,
        focus,
      })),
      lastSpeakerId: talk.lastSpeakerId,
    });
    if (!current()) return;
    const speaker = cast.find((editor) => editor.id === decision?.speaker.id);
    if (!decision || !speaker) {
      talk.busy = null;
      return;
    }

    talk.busy = { speakerId: speaker.id };
    const signedIn = !!auth.value.user;
    const said = withoutMentions(text) || text;
    const shared = {
      said,
      answers: props.brief?.answers ?? null,
      manuscript: readDraftText() || props.manuscript,
      reference: referenceNoteForInterview(props.brief?.attachments ?? []),
    };
    const first = await speakAtDesk(clientSig.value, signedIn, {
      ...shared,
      speaker,
      intent: "answer",
      thread: earlier,
      colleagues: cast.filter((editor) => editor.id !== speaker.id),
    });
    if (!current()) return;
    if (!first.ok || !first.value.trim()) {
      talk.busy = null;
      talk.error = first.ok ? null : first.error;
      return;
    }
    const reply = first.value.trim();
    talk.lines = await appendRoomLog(folioId, [
      {
        id: lineId(),
        speakerId: speaker.id,
        text: reply,
        why: decision.reason,
        at: Date.now(),
      },
    ]);
    talk.lastSpeakerId = speaker.id;

    // One hand-off a turn: the colleague named at the close adds their part.
    const next = yieldsTo(reply, cast, speaker.id);
    if (next && current()) {
      talk.busy = { speakerId: next.id };
      const followed = await speakAtDesk(clientSig.value, signedIn, {
        ...shared,
        speaker: next,
        intent: "follow",
        thread: [...earlier, { speaker: speaker.name, text: reply }],
      });
      if (!current()) return;
      if (followed.ok && followed.value.trim()) {
        talk.lines = await appendRoomLog(folioId, [
          {
            id: lineId(),
            speakerId: next.id,
            text: followed.value.trim(),
            why: `${speaker.name} handed this on.`,
            at: Date.now(),
          },
        ]);
        talk.lastSpeakerId = next.id;
      }
    }
    talk.busy = null;
  });

  const stop = $(() => {
    talk.generation++;
    talk.busy = null;
  });

  const clear = $(async () => {
    talk.generation++;
    talk.busy = null;
    talk.error = null;
    await clearRoomLog(props.folioId);
  });

  const speaking = talk.busy?.speakerId
    ? props.cast.find((editor) => editor.id === talk.busy?.speakerId)
    : undefined;
  const lines = talk.lines.map((line) => (
    <RoomLineItem
      key={line.id}
      scope={`room-${props.folioId}`}
      line={line}
      editor={props.cast.find((editor) => editor.id === line.speakerId)}
      showField
    />
  ));
  const shown = props.showThread && (lines.length > 0 || !!talk.busy);

  return (
    <section class="room-talk" aria-label="Talk with the room">
      {shown && (
        <div class="room-talk__thread">
          {lines.length > 0 && (
            <div class="room-talk__head">
              <span
                class="room-talk__count"
                title="Lines said between you and the editors, from the brief on"
              >
                <Icon name="chat" size={13} />
                {lines.length}
              </span>
              <HoldToConfirm
                onConfirm$={clear}
                consequence="erase"
                label="Clear the talk. Notes stay."
                hint="hold to erase"
                class="room-talk__clear focus-ring"
              >
                <Icon name="trash" size={13} />
              </HoldToConfirm>
            </div>
          )}
          <ol role="log" aria-live="polite" aria-label="The room">
            {lines.length > 0 ? lines : null}
            {speaking && <RoomLinePending editor={speaking} />}
          </ol>
          {talk.busy && !speaking && (
            <p class="room-thread__reading" role="status">
              <span class="sr-only">The room is deciding who answers</span>
              <span aria-hidden="true" />
            </p>
          )}
          <span ref={end} aria-hidden="true" />
        </div>
      )}
      <div class="room-talk__line">
        {talk.error && (
          <ApplicationNotice
            error={talk.error}
            compact
            recoveryLabel="Open AI settings"
            recoveryHref="/settings/"
            onDismiss$={() => {
              talk.error = null;
            }}
          />
        )}
        <ChatComposer
          value={talk.draft}
          onValueChange$={$((value: string) => {
            talk.draft = value;
          })}
          onSend$={send}
          busy={!!talk.busy}
          onStop$={stop}
          label="Say something to the room"
          sendLabel="Ask"
          placeholder="Ask the room, or @ an editor…"
          transcriptionHint={[
            props.brief?.answers.workingTitle,
            ...props.cast.map((editor) => editor.name),
          ]
            .filter(Boolean)
            .join(", ")}
        />
      </div>
    </section>
  );
});
