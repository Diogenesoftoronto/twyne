import { DestinationTag } from "../ui/destination-tag";
import { loadAiConsequence } from "../../utils/consequence";
import {
  $,
  Slot,
  component$,
  useStore,
  useSignal,
  useVisibleTask$,
  useTask$,
  type PropFunction,
} from "@qwik.dev/core";
import { steerBackgroundResearch } from "../../utils/background-research";
import { ChatComposer } from "../ui/chat-composer";
import { Icon } from "../ui/icon";
import type { ActivityCounts, PanelId } from "../../utils/panel-activity";

export interface EditorialBoardTab {
  id: PanelId;
  numeral: string;
  label: string;
  kicker: string;
  accent: string;
}

interface EditorialBoardOverlayProps {
  open: boolean;
  activeContext: PanelId;
  activity: ActivityCounts;
  tabs: EditorialBoardTab[];
  onContext$: PropFunction<(panel: PanelId) => void>;
  onClose$: PropFunction<() => void>;
}

interface OverlayStore {
  /** The board has the whole workspace, for a long argument. */
  wide: boolean;
  steeringCollapsed: boolean;
  steeringDraft: string;
  steeringBusy: boolean;
  steeringNotice: string | null;
  steeringError: string | null;
}

/**
 * The Editorial Board as furniture on the manuscript rather than another
 * application rail. Its children remain mounted while closed so searches,
 * streams, replies, and error recovery continue without losing state.
 */
export const EditorialBoardOverlay = component$<EditorialBoardOverlayProps>(
  (props) => {
    const store = useStore<OverlayStore>({
      wide: false,
      steeringCollapsed: true,
      steeringDraft: "",
      steeringBusy: false,
      steeringNotice: null,
      steeringError: null,
    });

    const destination = useSignal<"provider" | "credit">("credit");
    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(async () => { destination.value = await loadAiConsequence(); });

    const submitSteering = $(async () => {
      const direction = store.steeringDraft.trim();
      if (!direction || store.steeringBusy) return;
      store.steeringBusy = true;
      store.steeringError = null;
      store.steeringNotice = null;
      const result = await steerBackgroundResearch(direction);
      store.steeringBusy = false;
      if (!result.ok) {
        store.steeringError =
          result.message ?? "The Apparatus could not start.";
        return;
      }
      store.steeringNotice = "Direction added to the next research pass.";
      store.steeringDraft = "";
    });

    const activeTab =
      props.tabs.find((tab) => tab.id === props.activeContext) ?? props.tabs[0];

    return (
      <aside
        class={[
          "editorial-overlay",
          {
            "editorial-overlay--apparatus": props.activeContext === "citations",
            "editorial-overlay--closed": !props.open,
            "editorial-overlay--wide": store.wide,
          },
        ]}
        aria-label="The Editorial Board"
        aria-hidden={!props.open}
        onKeyDown$={(event, el) => {
          if (event.key !== "Escape" || event.defaultPrevented) return;
          const target = event.target as Element | null;
          // Only act while focus is inside the board, and leave open menus,
          // dialogs, and pickers to handle their own Escape.
          if (!target || !el.contains(target)) return;
          if (
            target.closest(
              '[role="menu"], [role="dialog"], [role="alertdialog"], [role="listbox"], [role="combobox"], dialog[open], select, [aria-expanded="true"][aria-haspopup]',
            )
          ) {
            return;
          }
          props.onClose$();
          document
            .querySelector<HTMLElement>(
              '[aria-label="Toggle the editorial board panel"]',
            )
            ?.focus();
        }}
      >
        <div class="editorial-overlay__topline">
          <p class="dept-label">The Editorial Board</p>
          <span class="editorial-overlay__keys">
            <button
              type="button"
              class="editorial-overlay__close focus-ring"
              onClick$={() => {
                store.wide = !store.wide;
              }}
              aria-pressed={store.wide}
              aria-label={store.wide ? "Narrow the board" : "Widen the board"}
              title={
                store.wide
                  ? "Back beside the manuscript"
                  : "Give the board the whole page"
              }
            >
              <Icon
                name={store.wide ? "sidebar-right" : "fullscreen"}
                size={15}
              />
            </button>
            <button
              type="button"
              class="editorial-overlay__close focus-ring"
              onClick$={props.onClose$}
              aria-label="Close the Editorial Board"
            >
              ×
            </button>
          </span>
        </div>

        <section
          class="editorial-overlay-card editorial-board-card"
          style={{ "--board-accent": activeTab.accent }}
        >
          <header class="editorial-board-card__head">
            <nav class="editorial-board-contexts" aria-label="Board context" style={{ "--room-tab-index": Math.max(0, props.tabs.findIndex((tab) => tab.id === props.activeContext)), "--room-tab-count": props.tabs.length }}>
              <span class="room-tab-indicator" aria-hidden="true" />
              {props.tabs.map((tab) => {
                const active = tab.id === props.activeContext;
                const unread = props.activity[tab.id] ?? 0;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    class={[
                      "editorial-board-context focus-ring",
                      { "editorial-board-context--active": active },
                    ]}
                    style={{ "--context-accent": tab.accent }}
                    onClick$={() => props.onContext$(tab.id)}
                    aria-pressed={active}
                    aria-label={
                      unread > 0 ? `${tab.label}, ${unread} new` : tab.label
                    }
                  >
                    <span aria-hidden="true">{tab.numeral}</span>
                    <strong>{tab.label}</strong>
                    <UnreadBadge count={unread} active={active} />
                  </button>
                );
              })}
            </nav>
          </header>
          {props.activeContext === "citations" && (
            <section class="editorial-steering-card">
              <button
                type="button"
                class="editorial-overlay-card__head focus-ring"
                title="Steer the next research pass"
                onClick$={() => {
                  store.steeringCollapsed = !store.steeringCollapsed;
                }}
                aria-expanded={!store.steeringCollapsed}
                aria-label={
                  store.steeringCollapsed
                    ? "Expand research steering"
                    : "Collapse research steering"
                }
              >
                <Icon name="search" size={16} />
                <span class="dept-label">Steer search</span>
                <span class="steering-hint">
                  {store.steeringCollapsed &&
                    (store.steeringDraft || "Prefer primary sources, trace the original…")}
                </span>
                <span aria-hidden="true">
                  {store.steeringCollapsed ? "▸" : "▾"}
                </span>
              </button>
              {!store.steeringCollapsed && (
                <div class="editorial-steering-card__body" data-consequence={destination.value}>
                  <DestinationTag to={destination.value} />
                  {/* The same composer the rest of the room writes into: the
                      Steer key sits under the box instead of beside it, and a
                      direction can be spoken as readily as typed. */}
                  <ChatComposer
                    value={store.steeringDraft}
                    onValueChange$={$((value: string) => {
                      store.steeringDraft = value;
                      store.steeringError = null;
                      store.steeringNotice = null;
                    })}
                    onSend$={submitSteering}
                    busy={store.steeringBusy}
                    label="Research direction"
                    sendLabel="Steer"
                    placeholder="Prefer primary sources, trace the original quotation…"
                  />
                  {(store.steeringError || store.steeringNotice) && (
                    <p
                      class={
                        store.steeringError
                          ? "editorial-steering-card__error"
                          : "editorial-steering-card__notice"
                      }
                      role="status"
                    >
                      {store.steeringError ?? store.steeringNotice}
                    </p>
                  )}
                </div>
              )}
            </section>
          )}
          <div class="board-panel editorial-board-card__body">
            <Slot />
          </div>
        </section>
      </aside>
    );
  },
);

const UnreadBadge = component$<{ count: number; active: boolean }>((props) => {
  const previous = useSignal(props.count);
  const impression = useSignal(0);
  const animating = useSignal(false);
  useTask$(({ track }) => {
    const count = track(() => props.count);
    if (count > previous.value && !props.active) { impression.value++; animating.value = true; }
    previous.value = count;
  });
  return props.count > 0 && !props.active ? (
    <small key={impression.value} class={animating.value ? "room-unread-impress" : undefined} onAnimationEnd$={() => { animating.value = false; }} aria-hidden="true">
      {props.count > 9 ? "9+" : props.count}
    </small>
  ) : null;
});
