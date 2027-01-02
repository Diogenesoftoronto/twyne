import {
  $,
  component$,
  sync$,
  useSignal,
  useStore,
  useStyles$,
  useVisibleTask$,
} from "@qwik.dev/core";
import { openWorkingRoom } from "../../utils/working-rooms";
import {
  STORY_KINDS,
  type StoryKind,
  type TellingHow,
} from "../../utils/story/types";
import { cutItem, setItem, untell } from "../../utils/story/filing";
import { howsFor, type Again } from "../../utils/story/guess";
import type { SlipPlace } from "../editor/beside-line";
import { Icon } from "../ui/icon";
import { Word } from "./fields";
import { ItemSentence } from "./item-sentence";
import {
  HOW_WORDS,
  HowMark,
  KIND_SORTS,
  KindSort,
  sayHow,
  useDeskNews,
} from "./parts";
import { STORY_SLIP, storyDesk, takeSlip } from "./story-desk";
import parts from "./story-parts.css?inline";
import styles from "./story-slip.css?inline";

/** The slip is as wide as the margin allows, between these. */
const WIDTHS = { wide: 332, narrow: 272 };

interface SlipState extends SlipPlace {
  item: string | null;
  telling: string;
  fresh: boolean;
  again: Again[];
  leaving: boolean;
}

/**
 * The slip beside the line: what was just filed, already filed. Everything on
 * it is a second thought. Typing on lets it go, and the filing stands.
 */
export const StorySlip = component$(() => {
  useStyles$(parts);
  useStyles$(styles);
  const root = useSignal<HTMLElement>();
  const news = useDeskNews();
  const state = useStore<SlipState>({
    item: null,
    telling: "",
    fresh: false,
    again: [],
    left: 0,
    width: WIDTHS.wide,
    top: null,
    bottom: null,
    maxH: 420,
    leader: "",
    sheet: false,
    leaving: false,
  });

  const close = $((back: boolean) => {
    if (!state.item) return;
    storyDesk()?.light([]);
    const had = root.value?.contains(document.activeElement);
    state.item = null;
    if (back || had) storyDesk()?.focusLine();
  });

  const rename = $(async (text: string) => {
    const desk = storyDesk();
    const item = desk?.shelf.file.items.find((i) => i.id === state.item);
    const label = text.replace(/\s+/g, " ").trim();
    if (item && label && label !== item.label)
      await desk!.changeItem(item.id, `Renamed: ${label}`, { label });
  });

  const place = $(() => {
    const at = state.telling
      ? storyDesk()?.beside(state.telling, WIDTHS)
      : null;
    if (at) Object.assign(state, at);
  });

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    const show = () => {
      const request = takeSlip();
      if (!request) return;
      const open =
        state.item === request.item && state.telling === request.telling;
      state.item = request.item;
      state.telling = request.telling;
      state.fresh = !!request.fresh;
      state.again = request.again ?? [];
      state.leaving = false;
      storyDesk()?.light([request.telling]);
      void place().then(() => {
        // Asked for twice, the second time is to go into it, once it is there.
        const enter = (tries: number) => {
          const kind = root.value?.querySelector<HTMLElement>(
            '[role="radio"][aria-checked="true"]',
          );
          if (kind) kind.focus();
          else if (tries) requestAnimationFrame(() => enter(tries - 1));
        };
        if (request.focus && (open || !request.fresh))
          requestAnimationFrame(() => enter(20));
      });
    };
    show();
    window.addEventListener(STORY_SLIP, show);
    cleanup(() => window.removeEventListener(STORY_SLIP, show));
  });

  // While it is out: writing on lets it go, Escape puts it away, and it stays
  // beside its words when the page scrolls.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    if (!track(() => state.item)) return;
    let timer = 0;
    const inside = (target: EventTarget | null) =>
      !!root.value?.contains(target as Node);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) {
        // An open word of the sentence has an Escape of its own.
        if ((event.target as Element).closest?.(".story-word__field")) return;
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
        (event.key.length === 1 || event.key === "Enter");
      if (typing && !state.leaving) {
        state.leaving = true;
        timer = window.setTimeout(() => void close(false), 900);
      }
    };
    const onPointer = (event: PointerEvent) => {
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

  // Arrow keys change the kind in place, as on any row of radio buttons.
  const setKind = $(async (kind: StoryKind) => {
    const desk = storyDesk();
    if (!desk || !state.item) return;
    const item = desk.shelf.file.items.find((i) => i.id === state.item);
    if (!item || item.kind === kind) return;
    await desk.refile(item.id, state.telling, kind);
    requestAnimationFrame(() =>
      root.value
        ?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]')
        ?.focus(),
    );
  });

  void news.value;
  const desk = storyDesk();
  const item = state.item
    ? desk?.shelf.file.items.find((i) => i.id === state.item)
    : undefined;
  if (!desk || !item) return null;
  const telling = item.tellings.find((t) => t.id === state.telling);
  const others = item.tellings.length - 1;

  return (
    <>
      {state.leader && (
        <svg class="story-slip-leader" aria-hidden="true">
          <path d={state.leader} />
        </svg>
      )}
      <aside
        ref={root}
        class={[
          "story-slip press-arrive",
          state.sheet ? "is-sheet" : "",
          state.leaving ? "is-leaving" : "",
        ]}
        style={
          state.sheet
            ? undefined
            : {
                left: `${state.left}px`,
                top: state.top === null ? "auto" : `${state.top}px`,
                bottom: state.bottom === null ? "auto" : `${state.bottom}px`,
                maxHeight: `${state.maxH}px`,
                width: `${state.width}px`,
              }
        }
        role="dialog"
        aria-label={`${state.fresh ? "Filed" : "On the story wall"}: ${item.label}`}
      >
        <div class="story-slip__case">
          <div
            class="story-slip__kinds"
            role="radiogroup"
            aria-label="Filed as"
          >
            {STORY_KINDS.map((kind) => {
              const on = kind === item.kind;
              return (
                <button
                  key={kind}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  tabIndex={on ? 0 : -1}
                  title={`${KIND_SORTS[kind].name}: ${KIND_SORTS[kind].hint}`}
                  aria-label={KIND_SORTS[kind].name}
                  class="story-slip__kind"
                  disabled={desk.readOnly}
                  onClick$={() => setKind(kind)}
                  onKeyDown$={[
                    sync$((event: KeyboardEvent) => {
                      if (event.key.startsWith("Arrow")) event.preventDefault();
                    }),
                    $((event: KeyboardEvent) => {
                      const by =
                        event.key === "ArrowRight" || event.key === "ArrowDown"
                          ? 1
                          : event.key === "ArrowLeft" || event.key === "ArrowUp"
                            ? -1
                            : 0;
                      if (!by) return;
                      const at = STORY_KINDS.indexOf(kind);
                      return setKind(
                        STORY_KINDS[
                          (at + by + STORY_KINDS.length) % STORY_KINDS.length
                        ],
                      );
                    }),
                  ]}
                >
                  <KindSort kind={kind} />
                </button>
              );
            })}
          </div>
          <span class="story-slip__kindname">{KIND_SORTS[item.kind].name}</span>
          <span class="story-slip__tools">
            <button
              type="button"
              class="story-tool"
              title="Open it on the story wall"
              aria-label="Open it on the story wall"
              onClick$={() => {
                const id = state.item;
                void close(false);
                openWorkingRoom("story", `item-${id}`);
              }}
            >
              <Icon name="diagram" size={15} />
            </button>
            {!desk.readOnly && (
              <button
                type="button"
                class="story-tool"
                title={
                  state.fresh
                    ? "Take it back"
                    : others
                      ? "Take these words off it"
                      : "Take it off the wall"
                }
                aria-label={
                  state.fresh
                    ? "Take it back"
                    : others
                      ? "Take these words off it"
                      : "Take it off the wall"
                }
                onClick$={async () => {
                  const { item: id, telling: at, fresh } = state;
                  if (!id) return;
                  const kept = await storyDesk()?.change(
                    "Taken off the wall",
                    ({ file }) => {
                      const known = file.items.find((i) => i.id === id);
                      const whole =
                        fresh || !known?.tellings.some((t) => t.id !== at);
                      return {
                        file: whole ? cutItem(file, id) : untell(file, at),
                      };
                    },
                  );
                  if (kept) await close(true);
                }}
              >
                <Icon name={state.fresh ? "undo" : "trash"} size={15} />
              </button>
            )}
            <button
              type="button"
              class="story-tool"
              title="Put the slip away (Esc)"
              aria-label="Put the slip away"
              onClick$={() => close(true)}
            >
              <Icon name="close-circle" size={15} />
            </button>
          </span>
        </div>

        <textarea
          class="story-slip__label"
          aria-label="What it is called on the wall"
          rows={1}
          value={item.label}
          readOnly={desk.readOnly}
          onChange$={(_, el) => rename(el.value)}
          onKeyDown$={[
            sync$((event: KeyboardEvent) => {
              if (event.key === "Enter") event.preventDefault();
            }),
            $(async (event: KeyboardEvent, el: HTMLTextAreaElement) => {
              if (event.key !== "Enter") return;
              await rename(el.value);
              void close(true);
            }),
          ]}
        />

        <ItemSentence
          item={item}
          brief
          readOnly={desk.readOnly}
          onEdit$={(say, set, day1) => {
            const id = state.item;
            if (id)
              void storyDesk()?.change(say, ({ file }) => ({
                file: setItem(file, id, set, day1),
              }));
          }}
        />

        {telling && (
          <p class="story-slip__how">
            <HowMark how={telling.how} />
            This passage{" "}
            <Word
              label="What this passage does with it"
              ask="show it"
              text={sayHow(item.kind, telling.how)}
              options={howsFor(item.kind).map((how) => ({
                id: how,
                label: sayHow(item.kind, how),
                hint: HOW_WORDS[how].hint,
              }))}
              disabled={desk.readOnly}
              onSet$={([how]) =>
                storyDesk()?.changeItem(
                  item.id,
                  `How it is told: ${item.label}`,
                  (i) => ({
                    ...i,
                    tellings: i.tellings.map((t) =>
                      t.id === state.telling
                        ? { ...t, how: how as TellingHow }
                        : t,
                    ),
                  }),
                )
              }
            />
            {others > 0 && (
              <span class="story-slip__others">
                , one of {others + 1} passages
              </span>
            )}
          </p>
        )}

        {state.fresh && state.again.length > 0 && (
          <div class="story-slip__again">
            <span>The same thing as</span>
            {state.again.map((again) => {
              const known = desk.shelf.file.items.find(
                (i) => i.id === again.item,
              );
              return (
                known && (
                  <button
                    key={again.item}
                    type="button"
                    title={`File these words on it instead: they ${sayHow(known.kind, again.how).replace(/^(\w+?)s\b/, "$1")}`}
                    onClick$={async () => {
                      const from = state.item;
                      if (!from) return;
                      await storyDesk()?.joinTo(from, state.telling, again);
                      state.item = again.item;
                      state.fresh = false;
                      state.again = [];
                    }}
                  >
                    <KindSort kind={known.kind} />
                    {known.label}
                  </button>
                )
              );
            })}
          </div>
        )}
      </aside>
    </>
  );
});
