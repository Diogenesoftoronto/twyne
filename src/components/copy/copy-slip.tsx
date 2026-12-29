import {
  $,
  component$,
  sync$,
  useSignal,
  useStore,
  useStyles$,
  useVisibleTask$,
} from "@qwik.dev/core";
import { proofLines } from "../../utils/copy-desk/notes";
import { pencilOf } from "../../utils/copy-desk/signs";
import type { SlipPlace } from "../editor/beside-line";
import { Icon } from "../ui/icon";
import { COPY_SLIP, copyDesk, takeCopySlip } from "./copy-desk";
import panel from "./copy-panel.css?inline";
import { useCopyNews } from "./copy-news";
import styles from "./copy-slip.css?inline";
import { Decide } from "./decide";
import { Sign } from "./marks";
import marks from "./marks.css?inline";

const WIDTHS = { wide: 308, narrow: 252 };

/**
 * The slip beside the line: one mark, and what can be done about it. It opens
 * on a mark that is pressed, or on the next one with F7; writing on lets it go.
 */
export const CopySlip = component$(() => {
  useStyles$(marks);
  useStyles$(panel);
  useStyles$(styles);
  const root = useSignal<HTMLElement>();
  const news = useCopyNews(["notes", "here"]);
  const state = useStore<{
    note: number | null;
    place: SlipPlace | null;
    leaving: boolean;
    /** Opened from the keyboard: it stays for the next note. */
    keys: boolean;
  }>({ note: null, place: null, leaving: false, keys: false });

  const place = $(() => {
    const desk = copyDesk();
    const rect = state.note === null ? null : desk?.rectOf(state.note);
    if (desk && rect) state.place = desk.beside(rect, WIDTHS);
  });

  const close = $((back: boolean) => {
    const { note } = state;
    if (note === null) return;
    const had = root.value?.contains(document.activeElement);
    state.note = null;
    state.place = null;
    const desk = copyDesk();
    if (back || had) {
      if (back && state.keys) desk?.enter(note);
      else desk?.focusLine();
    }
    desk?.lookAt(null, false);
  });

  /** Into the slip, once it is drawn. */
  const enter = $(() => {
    const into = (tries: number) => {
      if (root.value) root.value.focus({ preventScroll: true });
      else if (tries) requestAnimationFrame(() => into(tries - 1));
    };
    into(20);
  });

  const step = $(async (by: 1 | -1) => {
    const next = copyDesk()?.step(by);
    if (!next) return close(true);
    state.note = next.id;
    // The page may have scrolled under it.
    requestAnimationFrame(() => void place());
  });

  /** Decide, and go on to the next one when the keys are being used. */
  const act = $(async (what: string, which = 0) => {
    const desk = copyDesk();
    const id = state.note;
    const note = desk?.note(id);
    if (!desk || id === null || !note) return;
    const { from } = note;
    if (what === "stand") await desk.stand(id);
    else if (what === "keep") await desk.keepWord(note);
    else {
      const all = proofLines(desk.notes).find(({ notes }) =>
        notes.some((one) => one.id === id),
      );
      const ids = what === "all" ? all?.notes.map((one) => one.id) : [id];
      if (!desk.take(ids ?? [id], which)) return;
    }
    if (!state.keys) return close(false);
    const next = desk.after(from);
    if (!next) return close(true);
    desk.lookAt(next.id);
    state.note = next.id;
    requestAnimationFrame(() => void place());
    void enter();
  });

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    const show = () => {
      const request = takeCopySlip();
      if (!request) return;
      state.note = request.note;
      state.keys = !!request.focus;
      state.leaving = false;
      requestAnimationFrame(() => {
        void place();
        if (request.focus) void enter();
      });
    };
    show();
    window.addEventListener(COPY_SLIP, show);
    cleanup(() => window.removeEventListener(COPY_SLIP, show));
  });

  // While it is out: writing on lets it go, a press elsewhere or Escape puts it
  // away, and it stays beside its words when the page scrolls.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    if (track(() => state.note) === null) return;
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
      const typing =
        !inside(event.target) &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        (event.key.length === 1 ||
          /^(Enter|Backspace|Delete)$/.test(event.key));
      if (typing && !state.leaving) {
        state.leaving = true;
        timer = window.setTimeout(() => void close(false), 600);
      }
    };
    const onPointer = (event: PointerEvent) => {
      // A press on another mark opens it there; this one need not close first.
      if (!inside(event.target)) void close(false);
    };
    const follow = () => void place();
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onPointer);
    window.addEventListener("resize", follow);
    document.addEventListener("scroll", follow, true);
    cleanup(() => {
      clearTimeout(timer);
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("resize", follow);
      document.removeEventListener("scroll", follow, true);
    });
  });

  // Taken from the board, or written over: there is nothing left to say.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track }) => {
    track(news);
    if (state.note !== null && !copyDesk()?.note(state.note) && !state.keys)
      void close(false);
  });

  void news.value;
  const desk = copyDesk();
  const note = desk?.note(state.note);
  const at = state.place;
  if (!desk || !note || !at) return null;
  const same = proofLines(desk.notes).find(({ notes }) =>
    notes.some(({ id }) => id === note.id),
  );

  return (
    <>
      {at.leader && (
        <svg
          class="copy-slip-leader"
          data-pencil={pencilOf(note.pass)}
          aria-hidden="true"
        >
          <path d={at.leader} />
        </svg>
      )}
      <aside
        ref={root}
        key="slip"
        tabIndex={-1}
        class={[
          "copy-slip press-arrive",
          at.sheet ? "is-sheet" : "",
          state.leaving ? "is-leaving" : "",
        ]}
        data-pencil={pencilOf(note.pass)}
        style={
          at.sheet
            ? undefined
            : {
                left: `${at.left}px`,
                top: at.top === null ? "auto" : `${at.top}px`,
                bottom: at.bottom === null ? "auto" : `${at.bottom}px`,
                maxHeight: `${at.maxH}px`,
                width: `${at.width}px`,
              }
        }
        role="dialog"
        aria-label={note.title}
        onClick$={(event) => {
          const key = (event.target as Element).closest<HTMLElement>(
            "[data-do]",
          );
          if (key) return act(key.dataset.do!, Number(key.dataset.which ?? 0));
        }}
        onKeyDown$={[
          sync$((event: KeyboardEvent) => {
            if (event.ctrlKey || event.metaKey || event.altKey) return;
            const on = (event.target as Element).closest("button, summary");
            if (
              /^(s|m|n|p|j|k|Arrow\w+|[1-9])$/.test(event.key) ||
              (event.key === "Enter" && !on)
            )
              event.preventDefault();
          }),
          $((event: KeyboardEvent) => {
            if (event.ctrlKey || event.metaKey || event.altKey) return;
            const { key } = event;
            const on = (event.target as Element).closest("button, summary");
            if (/^(n|j|ArrowRight|ArrowDown)$/.test(key)) return step(1);
            if (/^(p|k|ArrowLeft|ArrowUp)$/.test(key)) return step(-1);
            if (key === "s") return act("stand");
            if (key === "m") return act("keep");
            if (/^[1-9]$/.test(key)) return act("take", Number(key) - 1);
            if (key === "Enter" && !on) return act("take");
          }),
        ]}
      >
        <header class="copy-slip__head">
          <Sign note={note} />
          <h3>{note.title}</h3>
          <button
            type="button"
            class="icon-btn"
            title="The next one (N, or F7)"
            aria-label="The next one"
            onClick$={() => step(1)}
          >
            <Icon name="arrow-down" size={15} />
          </button>
          <button
            type="button"
            class="icon-btn"
            title="Put the slip away (Esc)"
            aria-label="Put the slip away"
            onClick$={() => close(true)}
          >
            <Icon name="close-circle" size={15} />
          </button>
        </header>
        <Decide
          note={note}
          places={same?.notes.length ?? 1}
          readOnly={desk.readOnly}
        />
      </aside>
    </>
  );
});
