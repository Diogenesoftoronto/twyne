import {
  $,
  component$,
  noSerialize,
  useSignal,
  useStore,
  useStyles$,
  useVisibleTask$,
  type NoSerialize,
} from "@qwik.dev/core";
import type { Editor } from "@tiptap/core";
import type { LayoutSettings } from "../../types";
import type { InHand, LineOption, LineView } from "../../utils/design/line";
import type { Level } from "../../utils/design/livery";
import type { TwyneIconName } from "../../utils/icon-system";
import { openWorkingRoom } from "../../utils/working-rooms";
import { Icon } from "../ui/icon";
import styles from "./line-slip.css?inline";
import { takeRequest, TYPESET_HERE, typesetHere } from "./typeset-here";

const WIDE = 332;
const NARROW = 272;
const GAP = 12;
/** Size of a diagram on its small sheet. */
const CROP = 0.72;
const FROM: Record<Level, TwyneIconName> = {
  template: "layout",
  house: "house",
  collection: "folder",
  piece: "document-text",
};

interface LineSlipProps {
  folioId: string;
  layout: LayoutSettings;
  kit: string;
  editor?: NoSerialize<Editor>;
  readOnly?: boolean;
}

const copy = (layout: LayoutSettings) =>
  JSON.parse(JSON.stringify(layout)) as LayoutSettings;
const elementAt = (editor: Editor, pos: number) => {
  const node = editor.isDestroyed ? null : editor.view.nodeDOM(pos);
  return node instanceof HTMLElement ? node : null;
};
function scrollerOf(element: HTMLElement): HTMLElement {
  for (let el = element.parentElement; el; el = el.parentElement)
    if (/auto|scroll/.test(getComputedStyle(el).overflowY)) return el;
  return document.documentElement;
}

/** The line stays where the writer is looking while the sheet is set again. */
function holdLine(
  editor: Editor,
  pos: number,
  slip: () => HTMLElement | undefined,
  moved: () => void,
) {
  const top = elementAt(editor, pos)?.getBoundingClientRect().top;
  if (top === undefined) return;
  const scroller = scrollerOf(editor.view.dom);
  const watch = new ResizeObserver(() => {
    const now = elementAt(editor, pos)?.getBoundingClientRect().top;
    if (now !== undefined && Math.abs(now - top) > 1)
      scroller.scrollBy({ top: now - top, behavior: "instant" });
    moved();
  });
  const stop = (event?: Event) => {
    if (event && slip()?.contains(event.target as Node)) return;
    watch.disconnect();
    clearTimeout(timer);
    for (const type of MOVES) window.removeEventListener(type, stop, true);
  };
  const timer = window.setTimeout(stop, 2500);
  watch.observe(editor.view.dom);
  for (const type of MOVES)
    window.addEventListener(type, stop, { capture: true, passive: true });
}
const MOVES = ["wheel", "touchmove", "keydown", "pointerdown"] as const;

/**
 * The first depth of the composing room: a slip in the margin with the ways
 * the heading, figure or passage in hand could be set, in its own words.
 */
export const LineSlip = component$<LineSlipProps>((props) => {
  useStyles$(styles);
  const root = useSignal<HTMLElement>();
  const hand = useSignal<NoSerialize<InHand>>();
  const view = useSignal<NoSerialize<LineView>>();
  const drawings = useSignal<Record<string, string>>({});
  const past = useSignal<LayoutSettings[]>([]);
  const state = useStore({
    /** One for every reading, so that a late one is not shown. */
    turn: 0,
    left: 0,
    width: WIDE,
    top: 0,
    maxH: 420,
    leader: "",
    sheet: false,
    /** Beside a selected diagram, which has no tools of its own. */
    mark: null as { left: number; top: number } | null,
  });

  const close = $((back: boolean) => {
    if (!hand.value) return;
    const had = root.value?.contains(document.activeElement);
    hand.value = undefined;
    view.value = undefined;
    past.value = [];
    drawings.value = {};
    delete document.documentElement.dataset.lineSlip;
    if (back || had)
      props.editor?.commands.focus(null, { scrollIntoView: false });
  });

  /** `still`: only the line moved; the slip stays under the hand using it. */
  const place = $((still = false) => {
    const editor = props.editor;
    const element = editor && hand.value && elementAt(editor, hand.value.pos);
    if (!element) return;
    const { dom } = editor.view;
    const scroller = scrollerOf(dom);
    const desk = scroller.getBoundingClientRect();
    const edge = Math.min(window.innerWidth, desk.left + scroller.clientWidth);
    const ceiling = Math.max(GAP, desk.top + GAP);
    const floor = Math.min(window.innerHeight, desk.bottom) - GAP;
    const page = (dom.closest(".page-canvas") ?? dom).getBoundingClientRect();
    state.sheet = window.innerWidth < 640;
    state.leader = "";
    if (state.sheet) return;
    const box = element.getBoundingClientRect();
    // A short heading leaves room beside it that its box does not know of.
    const words = document.createRange();
    words.selectNodeContents(element);
    const ink = element.textContent?.trim()
      ? words.getBoundingClientRect()
      : box;
    // Other tools for the same thing keep the place they have.
    const taken = document
      .querySelector("[data-image-inspector]")
      ?.getBoundingClientRect();
    const wall = taken ? Math.min(edge, taken.left) : edge;
    const right = wall - ink.right - GAP * 2;
    const left = ink.left - GAP * 2;
    const onRight = right >= NARROW || right >= left;
    const room = onRight ? right : left;
    const tall = Math.min(root.value?.scrollHeight ?? 420, floor - ceiling);
    const point = () => {
      const from = Math.min(ink.bottom, ink.top + 26);
      const gone = onRight
        ? state.left < ink.right + GAP
        : state.left + state.width > ink.left - GAP;
      if (gone || from < ceiling || from > floor) return;
      const x1 = onRight ? ink.right + 2 : ink.left - 2;
      const x2 = onRight ? state.left - 1 : state.left + state.width + 1;
      const bend = onRight ? x2 - GAP * 1.6 : x2 + GAP * 1.6;
      const to = Math.max(
        state.top + 18,
        Math.min(from, state.top + tall - 18),
      );
      state.leader = `M${x1} ${from} L${bend} ${from} L${x2} ${to}`;
    };
    if (still) return point();
    if (room < NARROW) {
      const under = floor - box.bottom - 10;
      const over = box.top - ceiling - 10;
      const least = Math.min(tall, 300);
      if (Math.max(under, over) < least) {
        // It fills the desk. The slip lies on it, at the edge.
        state.width = WIDE;
        state.left = Math.max(GAP, wall - WIDE - GAP);
        state.top = Math.max(ceiling, Math.min(box.top + GAP, floor - tall));
        state.maxH = floor - state.top;
        return;
      }
      const below = under >= least || under >= over;
      state.width = WIDE;
      state.left = Math.max(GAP, Math.min(ink.left, wall - WIDE - GAP));
      state.top = below
        ? box.bottom + 10
        : Math.max(ceiling, box.top - 10 - tall);
      state.maxH = below ? under : over;
      return;
    }
    state.width = Math.min(WIDE, room);
    state.left = onRight
      ? Math.min(
          Math.max(page.right, ink.right) + GAP,
          wall - GAP - state.width,
        )
      : Math.max(Math.min(page.left, ink.left) - GAP - state.width, GAP);
    state.top = Math.max(ceiling, Math.min(ink.top - 14, floor - tall));
    state.maxH = floor - state.top;
    point();
  });

  const read = $(async () => {
    const found = hand.value;
    if (!found) return;
    const turn = ++state.turn;
    const current = () => hand.value === found && state.turn === turn;
    const [{ lineView }, { showFace, showSigns }] = await Promise.all([
      import("../../utils/design/line"),
      import("../../utils/design/web-faces"),
    ]);
    const made = await lineView(
      found,
      props.folioId,
      copy(props.layout),
      props.kit,
    );
    if (!current()) return;
    showSigns();
    for (const face of made.faces) showFace(face);
    view.value = noSerialize(made);
    if (!found.source) return;
    const { drawMermaid, inRoom } = await import("../editor/mermaid-theme");
    for (const { key, design } of made.groups.flatMap(
      ({ options }) => options,
    )) {
      const drawn = await drawMermaid(found.source, {
        design: inRoom(design),
        own: made.own,
      }).catch(() => "");
      if (!current()) return;
      drawings.value = { ...drawings.value, [key]: drawn };
    }
  });

  const open = $(async () => {
    const editor = props.editor;
    if (!editor || props.readOnly) return;
    const { inHand } = await import("./in-hand");
    const found = inHand(editor.state);
    if (!found) return;
    await close(false);
    hand.value = noSerialize(found);
    document.documentElement.dataset.lineSlip = "";
    await place();
    await read();
    if (hand.value !== found) return;
    // Its height is known now, and a slip low on the page may have to rise.
    await place();
    const box = elementAt(editor, found.pos)?.getBoundingClientRect();
    const covered = root.value?.getBoundingClientRect().top ?? Infinity;
    if (state.sheet && box && box.bottom > covered) {
      const scroller = scrollerOf(editor.view.dom);
      const ceiling = Math.max(0, scroller.getBoundingClientRect().top);
      scroller.scrollBy({ top: box.top - ceiling - 24, behavior: "instant" });
    }
    requestAnimationFrame(() =>
      (
        root.value?.querySelector<HTMLElement>(
          '.line-set [aria-pressed="true"]',
        ) ?? root.value?.querySelector<HTMLElement>("button")
      )?.focus({ preventScroll: true }),
    );
  });

  const lay = $((layout: LayoutSettings) => {
    const { editor, folioId } = props;
    if (editor && hand.value)
      holdLine(
        editor,
        hand.value.pos,
        () => root.value,
        () => void place(true),
      );
    window.dispatchEvent(
      new CustomEvent("twyne:set-layout", { detail: { folioId, layout } }),
    );
  });
  const set = $(async (option: LineOption) => {
    const made = view.value;
    if (!made || option.chosen) return;
    const { setInPiece } = await import("../../utils/design/line");
    const before = copy(props.layout);
    past.value = [...past.value, before];
    await lay(setInPiece(before, made.above, option.changes));
  });
  const undo = $(async () => {
    const before = past.value.at(-1);
    if (!before) return;
    past.value = past.value.slice(0, -1);
    await lay(before);
  });

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    const answer = () => {
      if (takeRequest()) void open();
    };
    answer();
    window.addEventListener(TYPESET_HERE, answer);
    cleanup(() => {
      window.removeEventListener(TYPESET_HERE, answer);
      delete document.documentElement.dataset.lineSlip;
    });
  });

  // The sheet was set again, here or elsewhere: so are the slips.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track }) => {
    track(() => props.layout);
    track(() => props.kit);
    if (hand.value && view.value) void read();
  });

  // A diagram made to fit would show neither its lines nor its corners, so a
  // piece of it is shown at one scale: its first box, and what leaves it.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track }) => {
    track(drawings);
    if (hand.value?.kind !== "diagram") return;
    // They are on the page once this turn is over.
    requestAnimationFrame(() => {
      for (const paper of root.value?.querySelectorAll(
        ".line-set__paper--drawing",
      ) ?? []) {
        const svg = paper.querySelector("svg");
        if (!svg) continue;
        const { width, height } = svg.viewBox.baseVal;
        svg.style.width = `${width * CROP}px`;
        svg.style.height = `${height * CROP}px`;
        svg.style.maxWidth = "none";
        const box = svg
          .querySelector(".node, .actor, .entityBox, rect")
          ?.getBoundingClientRect();
        const at = paper.getBoundingClientRect();
        if (!box) continue;
        paper.scrollLeft += box.left - at.left - 12;
        paper.scrollTop += box.top + box.height / 2 - at.top - at.height / 2;
      }
    });
  });

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    if (!track(hand)) return;
    const editor = props.editor;
    const inside = (target: EventTarget | null) =>
      target instanceof Node && !!root.value?.contains(target);
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        void close(true);
        return;
      }
      if (!inside(event.target)) return;
      const back = (event.ctrlKey || event.metaKey) && !event.shiftKey;
      if (back && event.key.toLowerCase() === "z") {
        event.preventDefault();
        event.stopPropagation();
        void undo();
        return;
      }
      const by = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[
        event.key
      ];
      const names = Array.from(
        root.value!.querySelectorAll<HTMLElement>(".line-set__name"),
      );
      const at = names.indexOf(event.target as HTMLElement);
      if (!by || at < 0) return;
      event.preventDefault();
      names[(at + by + names.length) % names.length].focus();
    };
    const onPointer = (event: PointerEvent) => {
      if (!inside(event.target)) void close(false);
    };
    const onWriting = ({
      transaction,
    }: {
      transaction: { docChanged: boolean };
    }) => {
      if (transaction.docChanged) void close(false);
    };
    const follow = () => void place();
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onPointer);
    window.addEventListener("resize", follow);
    document.addEventListener("scroll", follow, true);
    editor?.on("transaction", onWriting);
    cleanup(() => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("resize", follow);
      document.removeEventListener("scroll", follow, true);
      editor?.off("transaction", onWriting);
    });
  });

  // A diagram is drawn from words the writer does not see, so a click only
  // selects it. The mark at its corner is the way to how it is set.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    const editor = track(() => props.editor);
    if (!editor || track(() => props.readOnly)) return;
    const look = () => {
      const { selection } = editor.state;
      const at =
        "node" in selection &&
        (selection.node as { type: { name: string } }).type.name ===
          "mermaidDiagram"
          ? elementAt(editor, selection.from)
          : null;
      const drawn = (at?.querySelector("svg") ?? at)?.getBoundingClientRect();
      if (drawn) state.mark = { left: drawn.right, top: drawn.top };
      else if (state.mark) state.mark = null;
    };
    const follow = () => {
      if (state.mark) look();
    };
    look();
    editor.on("selectionUpdate", look);
    window.addEventListener("resize", follow);
    document.addEventListener("scroll", follow, true);
    cleanup(() => {
      editor.off("selectionUpdate", look);
      window.removeEventListener("resize", follow);
      document.removeEventListener("scroll", follow, true);
    });
  });

  const found = hand.value;
  if (!found)
    return (
      <>
        {state.mark && (
          <button
            type="button"
            class="line-mark focus-ring"
            style={{ left: `${state.mark.left}px`, top: `${state.mark.top}px` }}
            aria-label="How diagrams are set"
            title="How diagrams are set (Shift F9)"
            preventdefault:mousedown
            onClick$={() => typesetHere()}
          >
            <Icon name="type" size={16} />
          </button>
        )}
      </>
    );

  const made = view.value;
  const { byHand, captioned, count, counters, kind } = found;
  return (
    <>
      {state.leader && (
        <svg class="line-slip-leader" aria-hidden="true">
          <path d={state.leader} />
        </svg>
      )}
      <aside
        ref={root}
        class={[
          "line-slip press-arrive",
          `line-slip--${kind}`,
          state.sheet && "is-sheet",
        ]}
        style={
          state.sheet
            ? undefined
            : {
                left: `${state.left}px`,
                top: `${state.top}px`,
                maxHeight: `${state.maxH}px`,
                width: `${state.width}px`,
              }
        }
        role="dialog"
        aria-label={
          made ? `How it is set: ${made.name.toLowerCase()}` : "How it is set"
        }
        aria-busy={!made}
        // The words in hand stay selected while the slip is used.
        preventdefault:mousedown
      >
        {made && <style dangerouslySetInnerHTML={made.css} />}
        <header class="line-slip__head">
          <h2>{made?.name ?? "How it is set"}</h2>
          {count > 1 && kind !== "paragraph" && kind !== "words" && (
            <span>{count} in this piece</span>
          )}
          <span class="line-slip__tools">
            {past.value.length > 0 && (
              <button
                type="button"
                class="line-slip__tool focus-ring"
                aria-label="Undo the last setting"
                title="Undo the last setting (Ctrl/⌘ Z)"
                onClick$={undo}
              >
                <Icon name="undo" size={15} />
              </button>
            )}
            <button
              type="button"
              class="line-slip__tool focus-ring"
              aria-label="Everything else, in the composing room"
              title="Everything else, in the composing room"
              onClick$={() => {
                const part = view.value?.part;
                void close(false);
                openWorkingRoom("composing", part);
              }}
            >
              <Icon name="type" size={15} />
            </button>
            <button
              type="button"
              class="line-slip__tool focus-ring"
              aria-label="Put the slip away"
              title="Put the slip away (Esc)"
              onClick$={() => close(true)}
            >
              <Icon name="close-circle" size={15} />
            </button>
          </span>
        </header>
        {made && (
          <p class="line-slip__from">
            <Icon name={FROM[made.level]} size={13} />
            {made.level === "piece"
              ? "Set for this piece"
              : `From ${made.level === "template" ? `the ${made.from} template` : made.from.replace(/^The /, "the ")}`}
          </p>
        )}
        {made && !made.asked && (
          <p class="line-slip__note">
            The sheet has worn no design so far. With the first setting it takes
            up its typefaces and paragraphs too.
          </p>
        )}
        {made && byHand && (
          <p class="line-slip__note">
            This table has a style of its own.
            <button
              type="button"
              class="focus-ring"
              onClick$={() => {
                const { editor } = props;
                void close(true);
                editor?.commands.updateAttributes("table", {
                  tableStyle: null,
                });
              }}
            >
              Let it follow the design
            </button>
          </p>
        )}
        {made && kind === "picture" && !captioned && (
          <p class="line-slip__note">
            This picture has no caption yet. One would look like this.
          </p>
        )}
        <div>
          {made?.groups.map((group) => (
            <section
              key={group.id}
              class="line-slip__group"
              aria-label={group.label}
            >
              {group.label !== made.name && <h3>{group.label}</h3>}
              {group.fixed && (
                <p class="line-slip__from">
                  <Icon name="lock" size={13} />
                  The House keeps this the same everywhere.
                </p>
              )}
              <div class={`line-slip__rack line-slip__rack--${group.id}`}>
                {group.options.map((option) => (
                  <div
                    key={option.key}
                    class={["line-set", { "is-said": group.shown === "words" }]}
                  >
                    {group.shown !== "words" && (
                      <div
                        class={[
                          "line-set__paper",
                          `line-set__paper--${group.shown}`,
                        ]}
                        aria-hidden="true"
                        inert
                      >
                        <div
                          data-set={option.key}
                          style={{ counterReset: counters }}
                          dangerouslySetInnerHTML={
                            group.shown === "drawing"
                              ? (drawings.value[option.key] ?? "")
                              : option.html
                          }
                        />
                      </div>
                    )}
                    <button
                      type="button"
                      class="line-set__name focus-ring"
                      aria-pressed={option.chosen}
                      aria-disabled={group.fixed || undefined}
                      title={option.note}
                      onClick$={() => set(option)}
                    >
                      {option.label}
                    </button>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      </aside>
    </>
  );
});
