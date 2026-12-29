import {
  $,
  component$,
  noSerialize,
  useStore,
  useVisibleTask$,
  type NoSerialize,
} from "@qwik.dev/core";
import {
  atHand,
  layCase,
  sayCell,
  sayKin,
  type Upwards,
} from "../../utils/copy-desk/case";
import type { Choice } from "../../../packages/corrector/src";
import { Icon } from "../ui/icon";
import { COPY_DESK, copyDesk, type CopyNews, type OpenCase } from "./copy-desk";
import { some } from "./copy-news";

const OPEN_KEY = "twyne:type-case";

/**
 * The type case at the foot of the desk: the word at the caret, and the words
 * that could be set in its place. Opened, they lie by how they sound beside it.
 */
export const TypeCase = component$<{ active: boolean; readOnly: boolean }>(
  (props) => {
    const state = useStore<{
      at: NoSerialize<OpenCase> | null;
      open: boolean;
      up: Upwards;
    }>({ at: null, open: false, up: "manner" });

    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(({ track, cleanup }) => {
      if (!track(() => props.active)) return;
      try {
        state.open = localStorage.getItem(OPEN_KEY) === "open";
      } catch {
        /* It starts shut. */
      }
      let timer = 0;
      let turn = 0;
      const look = async () => {
        const mine = ++turn;
        const found = await copyDesk()?.caseAt();
        // Between two words the last one stays, so nothing flickers.
        if (mine === turn && found?.choices.length)
          state.at = noSerialize(found);
      };
      const hear = (event: Event) => {
        const news = (event as CustomEvent<CopyNews>).detail;
        if (news !== "caret" && news !== "notes") return;
        clearTimeout(timer);
        // While the hand is moving the case stays as it is.
        const wait = document.documentElement.hasAttribute("data-typing")
          ? 900
          : 120;
        timer = window.setTimeout(look, wait);
      };
      window.addEventListener(COPY_DESK, hear);
      if (copyDesk()?.state === "read") void look();
      cleanup(() => {
        clearTimeout(timer);
        turn++;
        window.removeEventListener(COPY_DESK, hear);
      });
    });

    const set = $((choice: Choice) => {
      const desk = copyDesk();
      if (!desk || !state.at) return;
      desk.setWord(state.at as OpenCase, choice);
      desk.focusLine();
    });

    const { at, open, up } = state;
    if (!at) return null;
    const sort = (choice: Choice) => (
      <button
        key={choice.word}
        type="button"
        class="type-sort"
        disabled={props.readOnly}
        title={sayKin(choice.kin, at.word)}
        onClick$={() => set(choice)}
      >
        {choice.word}
      </button>
    );

    return (
      <section
        class={["type-case", open ? "is-open" : ""]}
        aria-label="Type case"
      >
        <div class="type-case__stick">
          <button
            type="button"
            class="type-case__word"
            aria-expanded={open}
            title={
              open ? "Shut the type case" : "Open the type case at this word"
            }
            onClick$={() => {
              state.open = !state.open;
              try {
                localStorage.setItem(OPEN_KEY, state.open ? "open" : "shut");
              } catch {
                /* It holds for this visit. */
              }
            }}
          >
            <Icon name="chevron-down" size={13} />
            <span>{at.word}</span>
          </button>
          {open ? (
            <span
              class="type-case__ways"
              role="radiogroup"
              aria-label="What lies further up"
            >
              {(["manner", "sight"] as const).map((way) => (
                <button
                  key={way}
                  type="button"
                  role="radio"
                  aria-checked={up === way}
                  title={
                    way === "manner"
                      ? "Up is more formal, down is plainer"
                      : "Up is easier to see, down is more thought"
                  }
                  onClick$={() => {
                    state.up = way;
                  }}
                >
                  {way === "manner" ? "manner" : "sight"}
                </button>
              ))}
            </span>
          ) : (
            <span class="type-case__hand">
              {atHand(at.choices, 6).map(sort)}
            </span>
          )}
        </div>
        {open && (
          <div class="type-case__tray">
            <span class="type-case__up">
              {up === "manner" ? "formal" : "seen"}
            </span>
            <span class="type-case__down">
              {up === "manner" ? "plain" : "thought"}
            </span>
            <span class="type-case__left">cool</span>
            <span class="type-case__right">warm</span>
            <div class="type-case__cells">
              {layCase(at, up).map((cell, n) => (
                <div
                  key={n}
                  class="type-case__cell"
                  role="group"
                  aria-label={sayCell(cell, up)}
                  title={sayCell(cell, up)}
                >
                  {n === 4 && (
                    <span class="type-sort is-itself">{at.word}</span>
                  )}
                  {some(cell.choices)?.map(sort)}
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    );
  },
);
