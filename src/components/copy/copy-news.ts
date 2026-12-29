import { useSignal, useVisibleTask$, type Signal } from "@qwik.dev/core";
import { COPY_DESK, type CopyNews } from "./copy-desk";

/** Qwik rebuilds whatever follows an empty list, and the focus with it. */
export const some = <T>(
  list: readonly T[] | false | null | undefined,
): T[] | null => (list && list.length > 0 ? (list as T[]) : null);

/**
 * Re-render when the desk moves. The caret and a reading under way move often,
 * so they only count for whoever names them.
 */
export function useCopyNews(kinds: CopyNews[]): Signal<number> {
  const news = useSignal(0);
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(
    ({ cleanup }) => {
      const hear = (event: Event) => {
        if (kinds.includes((event as CustomEvent<CopyNews>).detail))
          news.value++;
      };
      window.addEventListener(COPY_DESK, hear);
      news.value++;
      cleanup(() => window.removeEventListener(COPY_DESK, hear));
    },
    { strategy: "document-ready" },
  );
  return news;
}
