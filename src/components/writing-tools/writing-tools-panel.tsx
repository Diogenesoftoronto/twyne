import {
  component$,
  useSignal,
  useVisibleTask$,
  type NoSerialize,
} from "@qwik.dev/core";
import type { Editor } from "@tiptap/core";
import { Link } from "@qwik.dev/router";
import { copyDesk } from "../copy/copy-desk";
import { CopyPanel } from "../copy/copy-panel";
import { useCopyNews } from "../copy/copy-news";
import { Kept } from "../copy/kept";
import { Icon } from "../ui/icon";
import { ReviewControls } from "./review-controls";
import { WritingTools } from "./writing-tools";

/** The Tools tab: the copy desk, and the checks that ask a model. */
export const WritingToolsPanel = component$<{
  editor: NoSerialize<Editor> | null;
  readOnly?: boolean;
  active: boolean;
}>((props) => {
  const section = useSignal<"copy" | "writing">("copy");
  const orders = useSignal(false);
  const kept = useSignal(false);
  const news = useCopyNews(["notes"]);
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(
    ({ cleanup }) => {
      const openCopy = () => {
        section.value = "copy";
      };
      window.addEventListener("twyne:open-copy-desk", openCopy);
      cleanup(() =>
        window.removeEventListener("twyne:open-copy-desk", openCopy),
      );
    },
    { strategy: "document-ready" },
  );
  void news.value;
  // Read here and not in the JSX, where Qwik would keep the first answer.
  const marks = copyDesk()?.marks;
  const copy = section.value === "copy";
  return (
    <div class="flex h-full min-h-0 flex-col bg-[var(--color-paper-2)]">
      <div class="flex justify-end px-4 pt-2">
        <Link href="/help/review/" class="review-guide-link focus-ring">
          <Icon name="page" /> Review guide
        </Link>
      </div>
      <nav class="writing-tools-tabs" aria-label="Tools sections">
        {(["copy", "writing"] as const).map((tab) => (
          <button
            type="button"
            key={tab}
            class="writing-tools-tab focus-ring"
            aria-pressed={section.value === tab}
            onClick$={() => {
              section.value = tab;
            }}
          >
            <Icon name={tab === "copy" ? "edit" : "checklist"} size={15} />
            {tab === "copy" ? "Copy desk" : "Writing checks"}
          </button>
        ))}
        <span class="writing-tools-keys">
          {copy && marks !== undefined && (
            <>
              <button
                type="button"
                class="icon-btn"
                aria-pressed={marks}
                aria-label="Mark the text while I write"
                title={
                  marks
                    ? "What is wrong is marked in the text. Press to leave the text clean."
                    : "Mark what is wrong in the text"
                }
                onClick$={() => {
                  const live = copyDesk();
                  live?.showMarks(!live.marks);
                }}
              >
                <Icon name="eye" size={16} />
              </button>
              <button
                type="button"
                class="icon-btn"
                aria-expanded={kept.value}
                aria-label="Words you keep"
                title="Words you keep, and what you let stand"
                onClick$={() => {
                  kept.value = !kept.value;
                }}
              >
                <Icon name="book" size={16} />
              </button>
            </>
          )}
          <button
            type="button"
            class="icon-btn"
            aria-expanded={orders.value}
            aria-label="Standing orders"
            title="What the room does without being asked"
            onClick$={() => {
              orders.value = !orders.value;
            }}
          >
            <Icon name="settings" size={16} />
          </button>
        </span>
      </nav>
      {orders.value && <ReviewControls />}
      {copy && kept.value && <Kept />}
      <div class={copy ? "hidden" : "min-h-0 flex-1 overflow-y-auto"}>
        <WritingTools embedded />
      </div>
      <div class={copy ? "min-h-0 flex-1" : "hidden"}>
        <CopyPanel active={props.active && copy} readOnly={!!props.readOnly} />
      </div>
    </div>
  );
});
