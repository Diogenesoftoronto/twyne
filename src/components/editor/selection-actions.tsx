import {
  component$,
  useSignal,
  useStore,
  useTask$,
  useVisibleTask$,
  type PropFunction,
} from "@qwik.dev/core";
import type { Persona } from "../../types";
import { loadPersonasFromIdb } from "../../utils/idb";
import { PERSONAS as DEFAULT_PERSONAS } from "../../utils/personas";
import {
  CONSEQUENCE_LABELS,
  loadSelectionConsequences,
  type Consequence,
} from "../../utils/consequence";
import { DestinationTag } from "../ui/destination-tag";
import { Icon } from "../ui/icon";
import type { TwyneIconName } from "../../utils/icon-system";
import { allowsMotion } from "../../utils/motion";
import type { SelectionActionState } from "./editor-state";

/** Move keyboard focus from the manuscript into the actions (Alt+F10). */
export const FOCUS_SELECTION_ACTIONS_EVENT = "twyne:focus-selection-actions";

type Menu = "persona" | "more";

interface SelectionActionsProps {
  selection: SelectionActionState | null;
  disabled?: boolean;
  /** Lock the selection and browse replacements of about its length. */
  onAlternatives$?: PropFunction<() => void>;
  onSentenceBench$?: PropFunction<() => void>;
  onHear$?: PropFunction<() => void>;
  onThreads$?: PropFunction<() => void>;
  onTaskDesk$?: PropFunction<() => void>;
  /** The plan as it stands at this sentence. */
  onSet$?: PropFunction<() => void>;
  onGetSources$: PropFunction<() => void>;
  onAddMargin$: PropFunction<() => void>;
  /** The ways this heading, figure or passage could be set. */
  onTypeset$?: PropFunction<() => void>;
  /** File the passage on the story wall. */
  onStory$?: PropFunction<() => void>;
  onSendToPersona$: PropFunction<
    (personaId: string, personaName: string) => void
  >;
  onClose$: PropFunction<() => void>;
}

interface SelectionActionsStore {
  personas: Persona[];
  /** Where an editor's reading and a source search go with saved settings. */
  ai: Extract<Consequence, "provider" | "credit">;
  research: Extract<Consequence, "provider" | "credit">;
  menu: Menu | null;
  /** A menu opened from the keyboard takes focus at this end. */
  menuFocus: "first" | "last" | null;
  /** The selected text the open menu belongs to. */
  menuFor: string;
}

/** A compact, manuscript-anchored action card for a selected passage. */
export const SelectionActions = component$<SelectionActionsProps>((props) => {
  const root = useSignal<HTMLDivElement>();
  const store = useStore<SelectionActionsStore>({
    personas: DEFAULT_PERSONAS,
    ai: "credit",
    research: "credit",
    menu: null,
    menuFocus: null,
    menuFor: "",
  });

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(async () => {
    const [custom, routes] = await Promise.all([
      loadPersonasFromIdb(),
      loadSelectionConsequences(),
    ]);
    if (custom?.length) store.personas = custom;
    store.ai = routes.ai;
    store.research = routes.research;
  });

  // A new passage slides the card up off its line, like a slip pushed across
  // the desk. Played as a Web Animation so the toolbar is never re-mounted
  // (keyboard focus lives in it), and only when the passage itself changes.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track }) => {
    const passage = track(() =>
      props.selection ? `${props.selection.from}:${props.selection.to}` : "",
    );
    const placement = track(() => props.selection?.placement);
    const el = root.value;
    if (!passage || !el || !allowsMotion("feedback")) return;
    const styles = getComputedStyle(el);
    const lift = placement === "above" ? "6px" : "-6px";
    el.animate(
      [
        { opacity: 0, translate: `0 ${lift}` },
        { opacity: 1, translate: "0 0" },
      ],
      {
        duration:
          Number.parseFloat(styles.getPropertyValue("--dur-arrive")) || 240,
        easing: styles.getPropertyValue("--ease-slip").trim() || "ease-out",
      },
    );
  });

  // A menu belongs to the selection it was opened for. The selection state is
  // rebuilt on every editor transaction, so compare the text itself, or any
  // background update would close an open menu.
  useTask$(({ track }) => {
    const text = track(() => props.selection?.text ?? "");
    if (text === store.menuFor) return;
    store.menuFor = text;
    store.menu = null;
  });

  // Escape closes an open menu first. The listener is in the capture phase so
  // the editor's global Escape handler never sees it and the toolbar stays.
  // If the menu had focus, focus goes back to the button that opened it.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    const menu = track(() => store.menu);
    if (!menu) return;
    const onKeydown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      event.preventDefault();
      const hadFocus = !!root.value?.contains(document.activeElement);
      store.menu = null;
      if (hadFocus)
        root.value
          ?.querySelector<HTMLElement>(`[data-menu-trigger="${menu}"]`)
          ?.focus();
    };
    window.addEventListener("keydown", onKeydown, true);
    cleanup(() => window.removeEventListener("keydown", onKeydown, true));
  });

  // A menu opened from the keyboard puts focus on its first or last item.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track }) => {
    const menu = track(() => store.menu);
    const end = track(() => store.menuFocus);
    if (!menu || !end) return;
    requestAnimationFrame(() => {
      const items = root.value?.querySelectorAll<HTMLElement>(
        '[role="menu"] [role="menuitem"]:not([disabled])',
      );
      if (!items?.length) return;
      (end === "first" ? items[0] : items[items.length - 1])?.focus();
      store.menuFocus = null;
    });
  });

  // Keyboard use, as a toolbar: Alt+F10 moves in from the manuscript, the
  // arrow keys move along the row and through an open menu, and Escape goes
  // back to the text with the selection intact. Native listeners, because
  // a lazily loaded handler cannot stop the key in time. The document hears
  // the key before the editor's window-level Escape, which would close us.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    const rowButtons = (el: HTMLElement) =>
      Array.from(
        el.querySelectorAll<HTMLElement>(
          ".selection-actions__row > button:not([disabled])",
        ),
      );
    const focusRow = () => {
      const el = root.value;
      if (el?.isConnected) rowButtons(el)[0]?.focus();
    };
    const step = (list: HTMLElement[], from: number, key: string) => {
      if (key === "Home") return 0;
      if (key === "End") return list.length - 1;
      const delta = key === "ArrowRight" || key === "ArrowDown" ? 1 : -1;
      return (from + delta + list.length) % list.length;
    };
    const onKeydown = (event: KeyboardEvent) => {
      const el = root.value;
      const target = event.target as HTMLElement;
      if (!el?.isConnected || !el.contains(target)) return;
      const menu = target.closest('[role="menu"]');
      if (menu) {
        if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key))
          return;
        const items = Array.from(
          menu.querySelectorAll<HTMLElement>(
            '[role="menuitem"]:not([disabled])',
          ),
        );
        event.preventDefault();
        event.stopPropagation();
        items[step(items, items.indexOf(target), event.key)]?.focus();
        return;
      }
      const row = rowButtons(el);
      const index = row.indexOf(target);
      if (index < 0) return;
      const trigger = target.dataset.menuTrigger as Menu | undefined;
      if (["ArrowRight", "ArrowLeft", "Home", "End"].includes(event.key)) {
        event.preventDefault();
        event.stopPropagation();
        store.menu = null;
        row[step(row, index, event.key)]?.focus();
      } else if (trigger && ["ArrowDown", "ArrowUp"].includes(event.key)) {
        // Enter and Space arrive as a click; see the triggers below.
        event.preventDefault();
        event.stopPropagation();
        store.menuFocus = event.key === "ArrowUp" ? "last" : "first";
        store.menu = trigger;
      } else if (event.key === "Escape") {
        // Back to the manuscript; the toolbar stays for the selection.
        event.preventDefault();
        event.stopPropagation();
        document
          .querySelector<HTMLElement>("#twyne-editor-mount .ProseMirror")
          ?.focus({ preventScroll: true });
      }
    };
    window.addEventListener(FOCUS_SELECTION_ACTIONS_EVENT, focusRow);
    document.addEventListener("keydown", onKeydown);
    cleanup(() => {
      window.removeEventListener(FOCUS_SELECTION_ACTIONS_EVENT, focusRow);
      document.removeEventListener("keydown", onKeydown);
    });
  });

  const selection = props.selection;
  if (!selection) return null;

  const multiWord = /\s/.test(selection.text.trim());
  const moreItems: {
    id: "threads" | "scene" | "task";
    label: string;
    icon: TwyneIconName;
  }[] = [];
  if (props.onThreads$ && multiWord)
    moreItems.push({ id: "threads", label: "Threads", icon: "diagram" });
  if (props.onSet$)
    moreItems.push({
      id: "scene",
      label: "The set at this line",
      icon: "clapperboard",
    });
  if (props.onTaskDesk$)
    moreItems.push({ id: "task", label: "Task desk", icon: "checklist" });

  return (
    <div
      ref={root}
      class={["selection-actions", `selection-actions--${selection.placement}`]}
      // Changes only when the passage does, so a new selection slides in
      // again while a background update to the same one leaves it be.
      data-passage={`${selection.from}:${selection.to}`}
      style={{ left: `${selection.x}px`, top: `${selection.y}px` }}
      role="toolbar"
      aria-label={`Actions for “${selection.text.slice(0, 70)}”`}
      title={selection.text.slice(0, 200)}
      // This must be declarative: a Qwik onMouseDown$ handler runs after the
      // browser has already collapsed the ProseMirror range. Keeping the
      // range lets every action act on the passage the writer just selected.
      preventdefault:mousedown
    >
      <div class="selection-actions__row">
        {props.onHear$ && (
          <button
            type="button"
            title="Listen to this selection and ask questions as you go"
            onClick$={() => {
              store.menu = null;
              props.onHear$?.();
            }}
            disabled={props.disabled}
          >
            <Icon name="headphones" size={14} />
            Read Along
          </button>
        )}
        {props.onAlternatives$ && (
          <button
            type="button"
            title={
              multiWord
                ? "Lock this passage and browse rewordings of about the same length (Shift+F7)"
                : "Lock this word and browse synonyms, antonyms and words that fit (Shift+F7)"
            }
            aria-keyshortcuts="Shift+F7"
            onClick$={props.onAlternatives$}
            disabled={props.disabled}
          >
            <Icon name="arrow-swap-horizontal" size={14} />
            Alternatives
          </button>
        )}
        {props.onSentenceBench$ && (
          <button
            type="button"
            title="Write your own revision of this sentence and compare it with the original"
            onClick$={props.onSentenceBench$}
            disabled={props.disabled}
          >
            <Icon name="edit" size={14} />
            Compare a revision
          </button>
        )}
        <button
          type="button"
          onClick$={props.onGetSources$}
          disabled={props.disabled}
          data-consequence={store.research}
          title={`Find sources: ${CONSEQUENCE_LABELS[store.research].long.toLowerCase()}`}
        >
          <Icon name="search" size={14} />
          Find sources
          <span class="selection-actions__route" aria-hidden="true" />
          <span class="sr-only">
            {` (${CONSEQUENCE_LABELS[store.research].long})`}
          </span>
        </button>
        <button
          type="button"
          onClick$={props.onAddMargin$}
          disabled={props.disabled}
          data-consequence="local"
        >
          <Icon name="comment-add" size={14} />
          Comment
        </button>
        {props.onTypeset$ && (
          <button
            type="button"
            aria-label="How this is typeset"
            aria-keyshortcuts="Shift+F9"
            title="How this is typeset: other settings for it, right beside it (Shift F9)"
            onClick$={props.onTypeset$}
            disabled={props.disabled}
          >
            <Icon name="type" size={14} />
          </button>
        )}
        {props.onStory$ && (
          <button
            type="button"
            aria-label="File on the story wall"
            aria-keyshortcuts="Control+Alt+K Meta+Alt+K"
            title="File on the story wall: a clue, a happening, somebody’s word (Ctrl/⌘ Alt K)"
            onClick$={props.onStory$}
            disabled={props.disabled}
            data-consequence="local"
          >
            <Icon name="diagram" size={14} />
          </button>
        )}
        <button
          type="button"
          aria-haspopup="menu"
          aria-expanded={store.menu === "persona"}
          data-menu-trigger="persona"
          data-consequence={store.ai}
          title={`Ask an editor: ${CONSEQUENCE_LABELS[store.ai].long.toLowerCase()}`}
          onClick$={(event) => {
            store.menu = store.menu === "persona" ? null : "persona";
            // A click with no pointer behind it came from Enter or Space.
            if (store.menu && event.detail === 0) store.menuFocus = "first";
          }}
          disabled={props.disabled}
        >
          <Icon name="user" size={14} />
          Ask an editor
          <span class="selection-actions__route" aria-hidden="true" />
          <span class="sr-only">
            {` (${CONSEQUENCE_LABELS[store.ai].long})`}
          </span>
          <Icon name="chevron-down" size={12} />
        </button>
        {moreItems.length > 0 && (
          <button
            type="button"
            aria-haspopup="menu"
            aria-expanded={store.menu === "more"}
            data-menu-trigger="more"
            onClick$={(event) => {
              store.menu = store.menu === "more" ? null : "more";
              if (store.menu && event.detail === 0) store.menuFocus = "first";
            }}
            disabled={props.disabled}
          >
            More
            <Icon name="chevron-down" size={12} />
          </button>
        )}
        <button
          type="button"
          class="selection-actions__close"
          onClick$={props.onClose$}
          aria-label="Dismiss selection actions"
        >
          ×
        </button>
      </div>
      {selection.error && (
        <p class="selection-actions__error" role="status">
          {selection.error}
        </p>
      )}
      {store.menu === "persona" && (
        <div
          class="selection-actions__personas"
          role="menu"
          aria-label="Ask an editor"
        >
          <p class="selection-actions__menu-head">
            Request a reading from
            <DestinationTag to={store.ai} quiet />
          </p>
          {store.personas.map((persona) => (
            <button
              key={persona.id}
              type="button"
              role="menuitem"
              onClick$={() => {
                store.menu = null;
                props.onSendToPersona$(persona.id, persona.name);
              }}
            >
              <span
                class="selection-actions__persona-mark"
                style={{ color: persona.color }}
                aria-hidden="true"
              >
                {persona.icon}
              </span>
              <span>
                <strong>{persona.name}</strong>
                <small>{persona.role}</small>
              </span>
            </button>
          ))}
        </div>
      )}
      {store.menu === "more" && moreItems.length > 0 && (
        <div
          class="selection-actions__personas selection-actions__more"
          role="menu"
          aria-label="More tools"
        >
          {moreItems.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              disabled={props.disabled}
              onClick$={() => {
                store.menu = null;
                if (item.id === "threads") props.onThreads$?.();
                else if (item.id === "scene") props.onSet$?.();
                else props.onTaskDesk$?.();
              }}
            >
              <Icon name={item.icon} size={15} />
              <strong>{item.label}</strong>
            </button>
          ))}
        </div>
      )}
    </div>
  );
});
