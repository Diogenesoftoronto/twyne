import {
  component$,
  useSignal,
  useVisibleTask$,
  type Signal,
} from "@qwik.dev/core";
import type { StoryKind, TellingHow } from "../../utils/story/types";
import { STORY_DESK, type DeskNews } from "./story-desk";

/** Qwik rebuilds whatever follows an empty list, and the focus with it. */
export const some = <T,>(
  list: readonly T[] | false | null | undefined,
): T[] | null => (list && list.length > 0 ? (list as T[]) : null);

/** Each kind of filing has its own sort, so none is told by colour alone. */
export const KIND_SORTS: Record<
  StoryKind | "question",
  { sort: string; name: string; hint: string }
> = {
  happening: {
    sort: "●",
    name: "Happening",
    hint: "Something that takes place in the story",
  },
  clue: {
    sort: "*",
    name: "Clue",
    hint: "Something to be noticed, and paid later",
  },
  claim: {
    sort: "“",
    name: "Claim",
    hint: "Somebody’s word, true or not",
  },
  fact: {
    sort: "=",
    name: "Fact",
    hint: "Something that is so: eyes, age, a trade",
  },
  law: {
    sort: "§",
    name: "Law",
    hint: "A rule the world goes by",
  },
  question: {
    sort: "?",
    name: "Question",
    hint: "Something the reader is meant to wonder about",
  },
};

export const KindSort = component$<{
  kind: StoryKind | "question";
  class?: string;
}>(({ kind, class: extra }) => (
  <span class={["story-sort", `story-sort--${kind}`, extra]} aria-hidden="true">
    {KIND_SORTS[kind].sort}
  </span>
));

/** Punctuation follows what is said; a question already has its own. */
export const mark = (said: unknown, sign: string): string => (said ? sign : "");

/** What a passage does with the thing it is about. */
export const HOW_WORDS: Record<TellingHow, { name: string; hint: string }> = {
  shows: { name: "shows it", hint: "The reader sees it plainly" },
  hints: { name: "hints at it", hint: "It is there for a careful reader" },
  says: { name: "says it", hint: "Somebody says so" },
  hides: { name: "looks away", hint: "The text looks away from it on purpose" },
  pays: { name: "pays it", hint: "What it meant comes out here" },
  uses: {
    name: "acts on it",
    hint: "Somebody acts on it, or the text leans on it",
  },
  breaks: { name: "breaks it", hint: "The text goes against it" },
};
const LAW_HOW_WORDS: Partial<Record<TellingHow, string>> = {
  shows: "states it",
  uses: "leans on it",
  breaks: "goes against it",
};
export const sayHow = (kind: StoryKind, how: TellingHow): string =>
  (kind === "law" && LAW_HOW_WORDS[how]) || HOW_WORDS[how].name;

export const HowMark = component$<{ how: TellingHow; class?: string }>(
  ({ how, class: extra }) => (
    <i class={["story-how", `story-how--${how}`, extra]} aria-hidden="true" />
  ),
);

/**
 * Re-render when the live story moves. The caret alone moves far more often
 * than the wall does, so it only counts for whoever asks.
 */
export function useDeskNews(withCaret = false): Signal<number> {
  const news = useSignal(0);
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(
    ({ cleanup }) => {
      const hear = (event: Event) => {
        const what = (event as CustomEvent<DeskNews>).detail;
        if (what !== "caret" || withCaret) news.value++;
      };
      window.addEventListener(STORY_DESK, hear);
      news.value++;
      cleanup(() => window.removeEventListener(STORY_DESK, hear));
    },
    { strategy: "document-ready" },
  );
  return news;
}
