import {
  $,
  component$,
  useSignal,
  useStore,
  useStyles$,
  useVisibleTask$,
  type QRL,
} from "@qwik.dev/core";
import type { Editor } from "@tiptap/core";
import { posAtOffset } from "../../utils/living-desk/segment";
import type { SetDesk } from "../../utils/set/desk";
import { openWorkingRoom } from "../../utils/working-rooms";
import type { RoomPassage } from "../rooms/room-props";
import { Icon } from "../ui/icon";
import styles from "./set-beside.css?inline";
import { SetLead } from "./set-lead";
import { planSaid, SetMini } from "./set-mini";
import { askingOn, SetSays } from "./set-says";
import type { SetLineProps } from "./set-line";
import { useCaretScene } from "./use-caret";

/** Where the sentence is on the screen. */
function sentenceAt(
  editor: Editor,
  desk: SetDesk,
  order: number,
  n: number,
): { left: number; top: number; bottom: number } | null {
  const line = desk.pages[order]?.lines[n];
  if (!line || editor.isDestroyed) return null;
  try {
    const [first, last] = [
      editor.view.coordsAtPos(posAtOffset(line.block, line.offset)),
      editor.view.coordsAtPos(
        posAtOffset(line.block, line.offset + line.text.length, true),
        -1,
      ),
    ];
    return {
      left: last.top > first.top ? Math.min(first.left, last.left) : first.left,
      top: first.top,
      bottom: last.bottom,
    };
  } catch {
    return null;
  }
}

interface Laid {
  left: number;
  width: number;
  top: number | null;
  bottom: number | null;
  maxH: number;
}

/** Clear of the line at the foot of the window. */
const FOOT = 44;

/** In the margin beside the sentence, or else under it, or over it low on the page. */
export function laid(
  rect: { left: number; top: number; bottom: number },
  page: { left: number; right: number },
  tall: number,
  { innerWidth: vw, innerHeight: vh } = window,
): Laid {
  const gap = 14;
  const [right, left] = [vw - page.right - gap * 2, page.left - gap * 2];
  if (Math.max(right, left) >= 280) {
    const onRight = right >= 280;
    const width = Math.min(360, onRight ? right : left);
    const maxH = vh - 64 - FOOT;
    return {
      left: onRight ? page.right + gap : page.left - gap - width,
      width,
      top: Math.max(
        64,
        Math.min(rect.top - 24, vh - Math.min(tall, maxH) - FOOT),
      ),
      bottom: null,
      maxH,
    };
  }
  const width = Math.min(360, vw - gap * 2);
  const below = vh - rect.bottom - gap - FOOT;
  const under = below >= Math.min(tall, 340) || below >= rect.top - 64;
  return {
    left: Math.max(gap, Math.min(rect.left - gap, vw - width - gap)),
    width,
    top: under ? rect.bottom + gap : null,
    bottom: under ? null : vh - rect.top + gap,
    maxH: under ? below : rect.top - 64 - gap,
  };
}

/**
 * In the line: the plan as it stands at this sentence, and what the two do not
 * agree on. Writing on lets it go, and nothing in the manuscript moves.
 */
export const SetSlip = component$<
  SetLineProps & { active: boolean; asked: number; onClose$: QRL<() => void> }
>((props) => {
  useStyles$(styles);
  const { desk, version, ui, trial } = useCaretScene(props);
  const root = useSignal<HTMLElement>();
  const at = useStore<Laid & { placed: boolean; leaving: boolean }>({
    left: 0,
    width: 320,
    top: 0,
    bottom: null,
    maxH: 520,
    placed: false,
    leaving: false,
  });

  const close = $((back: boolean) => {
    const held = root.value?.contains(document.activeElement);
    void props.onClose$();
    if (back || held)
      props.editor?.commands.focus(undefined, { scrollIntoView: false });
  });

  const place = $(() => {
    const { editor } = props;
    if (!editor || !desk.value) return;
    const rect = sentenceAt(editor, desk.value, ui.order, ui.line);
    if (!rect) return;
    const { dom } = editor.view;
    const page = (dom.closest(".page-canvas") ?? dom).getBoundingClientRect();
    const tall = root.value?.offsetHeight ?? 420;
    Object.assign(at, laid(rect, page, tall), { placed: true });
  });

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track }) => {
    track(() => [ui.order, ui.line, version.value]);
    void place();
  });

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track }) => {
    if (track(() => props.asked) > 1)
      root.value?.querySelector<HTMLElement>("button:not(:disabled)")?.focus();
  });

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    let timer = 0;
    const inside = (target: EventTarget | null) =>
      !!root.value?.contains(target as Node);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) {
        event.preventDefault();
        event.stopPropagation();
        void close(true);
        return;
      }
      const writing =
        !inside(event.target) &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        (event.key.length === 1 || event.key === "Enter");
      if (!writing || at.leaving) return;
      at.leaving = true;
      timer = window.setTimeout(() => void close(false), 700);
    };
    const onPointer = (event: PointerEvent) => {
      if (!inside(event.target)) void close(false);
    };
    const follow = () => void place();
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onPointer);
    window.addEventListener("resize", follow);
    document.addEventListener("scroll", follow, true);
    const grown = new ResizeObserver(follow);
    if (root.value) grown.observe(root.value);
    cleanup(() => {
      grown.disconnect();
      clearTimeout(timer);
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("resize", follow);
      document.removeEventListener("scroll", follow, true);
    });
  });

  const part = {
    desk: desk.value,
    version: version.value,
    ui,
    trial,
    readOnly: props.readOnly,
  };
  const stage = desk.value?.ready ? desk.value.stage(ui.order) : undefined;
  const now = stage?.place ? stage.at(ui.line) : null;
  const wrong =
    stage?.place &&
    askingOn(stage, ui.line).find((reading) => reading.agrees === false);
  return (
    <aside
      ref={root}
      class={["set-line-slip", { "is-leaving": at.leaving }]}
      role="dialog"
      aria-label="The set at this line"
      style={{
        width: `${at.width}px`,
        left: `${at.left}px`,
        top: at.top === null ? "auto" : `${at.top}px`,
        bottom: at.bottom === null ? "auto" : `${at.bottom}px`,
        maxHeight: `${at.maxH}px`,
        visibility: at.placed && desk.value?.ready ? "visible" : "hidden",
      }}
    >
      {now && (
        <SetMini
          desk={desk.value}
          version={version.value}
          order={ui.order}
          line={ui.line}
          reading={ui.reading}
        />
      )}
      {desk.value?.ready && !stage && (
        <p class="set-lead">
          Write a sentence or two of the scene, and the place it happens in can
          be drawn from here.
        </p>
      )}
      <SetLead {...part} />
      {now && (
        <SetSays
          {...part}
          onPassage$={(passage: RoomPassage) => {
            const { editor } = props;
            void props.onClose$();
            editor?.chain().setTextSelection(passage).focus().run();
          }}
        />
      )}
      <footer class="set-line-slip__foot">
        <button
          type="button"
          class="set-word-key focus-ring"
          data-rest=""
          onClick$={async () => {
            await close(false);
            openWorkingRoom("scene");
          }}
        >
          <Icon name="clapperboard" size={16} /> Open the set
        </button>
        <button
          type="button"
          class="icon-btn"
          aria-label="Keep it beside the page"
          title="Keep it beside the page, where it follows the caret"
          onClick$={async () => {
            await close(true);
            await props.onBeside$();
          }}
        >
          <Icon name="sidebar-right" size={16} />
        </button>
      </footer>
      <p class="sr-only" role="status">
        {stage && now
          ? `${planSaid(stage, now)}${wrong ? ` The plan disagrees with this sentence: ${wrong.plan}.` : ""}`
          : ""}
      </p>
    </aside>
  );
});
