import {
  $,
  useSignal,
  useVisibleTask$,
  type PropFunction,
} from "@qwik.dev/core";
import type { ProjectInterviewAnswers } from "../../types";
import type { InterviewMessage } from "../../utils/ai-client";
import {
  LIVE_BRIEF_CLOSE_EVENT,
  LIVE_BRIEF_TRANSCRIPT_EVENT,
  openBriefVoice,
  type BriefVoiceTranscript,
} from "../../utils/live-voice-workspace";

export function useBriefVoice(
  onReview$: PropFunction<(messages: InterviewMessage[]) => void>,
) {
  const id = useSignal("");
  // The owner is the currently mounted brief surface, even during navigation.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(
    ({ cleanup }) => {
      const receive = (event: Event) => {
        const transcript = (event as CustomEvent<BriefVoiceTranscript>).detail;
        if (!id.value || transcript?.id !== id.value) return;
        id.value = "";
        void onReview$(transcript.messages);
      };
      window.addEventListener(LIVE_BRIEF_TRANSCRIPT_EVENT, receive);
      cleanup(() => {
        window.removeEventListener(LIVE_BRIEF_TRANSCRIPT_EVENT, receive);
        if (id.value)
          window.dispatchEvent(
            new CustomEvent(LIVE_BRIEF_CLOSE_EVENT, { detail: id.value }),
          );
      });
    },
    { strategy: "document-ready" },
  );

  return $(
    (context: {
      mode: "first-run" | "refine";
      question: string;
      answers: Partial<ProjectInterviewAnswers>;
      messages?: InterviewMessage[];
      material?: string;
    }) => {
      id.value ||= crypto.randomUUID();
      openBriefVoice({
        id: id.value,
        context: JSON.stringify({
          mode: context.mode,
          question: context.question.slice(0, 500),
          answers: Object.fromEntries(
            Object.entries(context.answers).map(([key, value]) => [
              key,
              value?.slice(0, 450),
            ]),
          ),
          messages: context.messages
            ?.slice(-6)
            .map(({ author, text }) => ({ author, text: text.slice(0, 350) })),
          manuscriptExcerpt: context.material?.slice(0, 1500),
        }),
      });
    },
  );
}
