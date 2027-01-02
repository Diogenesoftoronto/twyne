import {
  $,
  component$,
  sync$,
  useId,
  useSignal,
  useVisibleTask$,
  type PropFunction,
} from "@qwik.dev/core";
import { sayMeasure, type Measure } from "../../utils/story/laws";
import type { StoryNameKind } from "../../utils/story/names";
import {
  readFirstDay,
  readWhenText,
  sayFirstDay,
  sayReading,
} from "../../utils/story/time";
import { storyId, type StoryKind } from "../../utils/story/types";
import { Icon } from "../ui/icon";
import { KIND_SORTS, some } from "./parts";
import { storyTable } from "./story-desk";

interface Option {
  id: string;
  label: string;
  hint?: string;
}

interface WordProps {
  /** What it answers, for the tooltip and for screen readers. */
  label: string;
  /** Shown while nothing is said. */
  ask: string;
  /** The value in words. */
  text?: string;
  pick?: StoryNameKind | "item";
  /** For items: which kinds to offer. */
  kinds?: StoryKind[];
  many?: boolean;
  chosen?: string[];
  /** Fixed choices instead of names. */
  options?: Option[];
  /** Words are read as a time, and the reading shown. */
  when?: boolean;
  /** Against this calendar, where that is not the one filed. */
  day1?: string;
  /** Words are read as a limit or as one day, and are only kept when they can be. */
  measure?: Measure | "day";
  /** Longer writing gets a taller field. */
  long?: boolean;
  leaveOut?: string;
  disabled?: boolean;
  onSet$: PropFunction<(value: string[], text: string) => void>;
}

const MEASURED: Record<Measure | "day", [ask: string, example: string]> = {
  day: ["Say one day", "“4 November 1924”, “4 November”, “Tuesday”"],
  hours: ["Say from when until when", "“from dusk until dawn”, “9 pm to 1 am”"],
  times: ["Say how many times", "“once”, “three times”"],
  people: ["Say how many people", "“two people”"],
};

const sayMeasured = (measure: Measure | "day", words: string): string => {
  if (measure !== "day") return sayMeasure(measure, words);
  const day1 = readFirstDay(words);
  return day1 ? sayFirstDay(day1) : "";
};

function choicesFor(props: WordProps, query: string): Option[] {
  const find = query.trim().toLocaleLowerCase();
  const chosen = new Set(props.chosen ?? []);
  if (props.options)
    return props.options.filter((o) =>
      o.label.toLocaleLowerCase().includes(find),
    );
  const desk = storyTable();
  if (!desk || !props.pick) return [];
  if (props.pick === "item")
    return desk.shelf.file.items
      .filter(
        (item) =>
          item.id !== props.leaveOut &&
          !chosen.has(item.id) &&
          (!props.kinds || props.kinds.includes(item.kind)) &&
          item.label.toLocaleLowerCase().includes(find),
      )
      .slice(0, 8)
      .map((item) => ({
        id: item.id,
        label: item.label,
        hint: KIND_SORTS[item.kind].name,
      }));
  return desk.shelf.names
    .filter(
      (name) =>
        name.kind === props.pick &&
        !chosen.has(name.id) &&
        [name.name, ...name.aliases].some((form) =>
          form.toLocaleLowerCase().includes(find),
        ),
    )
    .slice(0, 8)
    .map((name) => ({ id: name.id, label: name.name, hint: name.note }));
}

const labelOfChosen = (props: WordProps, id: string): string => {
  const shelf = storyTable()?.shelf;
  return (
    props.options?.find((o) => o.id === id)?.label ??
    shelf?.names.find((n) => n.id === id)?.name ??
    shelf?.file.items.find((i) => i.id === id)?.label ??
    ""
  );
};

/**
 * A word in a sentence that can be pressed and changed where it stands. The
 * same one asks for people, places, filed things, a time or plain writing.
 */
export const Word = component$<WordProps>((props) => {
  const id = useId();
  const root = useSignal<HTMLElement>();
  const input = useSignal<HTMLInputElement | HTMLTextAreaElement>();
  const open = useSignal(false);
  const query = useSignal("");
  const active = useSignal(0);
  const lists = !!props.pick || !!props.options;

  const start = $(() => {
    query.value = lists ? "" : (props.text ?? "");
    active.value = 0;
    open.value = true;
  });
  const stop = $((back: boolean) => {
    if (!open.value) return;
    open.value = false;
    if (back)
      requestAnimationFrame(() =>
        root.value?.querySelector<HTMLElement>(".story-word__face")?.focus(),
      );
  });
  const keep = $((back: boolean) => {
    if (!open.value) return;
    const words = query.value.trim();
    const lost = props.measure && words && !sayMeasured(props.measure, words);
    if (!lists && !lost && words !== (props.text ?? "").trim())
      void props.onSet$([], words);
    void stop(back);
  });
  const choose = $(async (option: Option | null) => {
    let pick = option?.id ?? "";
    if (!option) {
      const name = query.value.trim();
      const kind = props.pick;
      const desk = storyTable();
      if (!desk || !name || !kind || kind === "item") return;
      pick = storyId();
      const kept = await desk.change(`Added ${name}`, ({ names }) => ({
        names: [
          ...names,
          { id: pick, kind, name, aliases: [], updatedAt: Date.now() },
        ],
      }));
      if (!kept) return;
    }
    const chosen = props.chosen ?? [];
    void props.onSet$(props.many ? [...chosen, pick] : [pick], "");
    query.value = "";
    active.value = 0;
    if (props.many) input.value?.focus();
    else void stop(true);
  });

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    if (!track(() => open.value)) return;
    input.value?.focus();
    input.value?.select();
    const outside = (event: PointerEvent) => {
      if (!root.value?.contains(event.target as Node)) void keep(false);
    };
    document.addEventListener("pointerdown", outside, true);
    cleanup(() => document.removeEventListener("pointerdown", outside, true));
  });

  const options = open.value && lists ? choicesFor(props, query.value) : [];
  const typed = query.value.trim();
  const fresh =
    !!typed &&
    !!props.pick &&
    props.pick !== "item" &&
    !options.some(
      (o) => o.label.toLocaleLowerCase() === typed.toLocaleLowerCase(),
    );
  const count = options.length + (fresh ? 1 : 0);
  const day1 = open.value
    ? (props.day1 ?? storyTable()?.shelf.file.day1)
    : undefined;
  const read =
    open.value && props.when && typed ? readWhenText(typed, { day1 }) : null;
  const reading = read ? sayReading(read, read.day1 ?? day1) : "";

  if (!open.value)
    return (
      <span class="story-word" ref={root}>
        {/* A real button is a box, and a box cannot run on with its sentence. */}
        <span
          role="button"
          tabIndex={props.disabled ? undefined : 0}
          class={["story-word__face", props.text ? "" : "is-asked"]}
          title={props.label}
          aria-label={`${props.label}: ${props.text || "not said"}`}
          aria-disabled={props.disabled ? "true" : undefined}
          onClick$={() => {
            if (!props.disabled) void start();
          }}
          onKeyDown$={[
            sync$((event: KeyboardEvent) => {
              if (event.key === "Enter" || event.key === " ")
                event.preventDefault();
            }),
            $((event: KeyboardEvent) => {
              if (
                (event.key === "Enter" || event.key === " ") &&
                !props.disabled
              )
                void start();
            }),
          ]}
        >
          {props.text || props.ask}
        </span>
      </span>
    );

  const Field = props.long ? "textarea" : "input";
  return (
    <span
      class={["story-word is-open", props.long ? "is-long" : ""]}
      ref={root}
    >
      {some(
        props.many &&
          (props.chosen ?? []).map((chosen) => (
            <button
              key={chosen}
              type="button"
              class="story-word__chosen"
              title="Take out"
              aria-label={`Take out ${labelOfChosen(props, chosen)}`}
              onClick$={() => {
                void props.onSet$(
                  (props.chosen ?? []).filter((x) => x !== chosen),
                  "",
                );
                input.value?.focus();
              }}
            >
              {labelOfChosen(props, chosen)}
              <Icon name="close-circle" size={12} />
            </button>
          )),
      )}
      <Field
        ref={input as never}
        class="story-word__field"
        aria-label={props.label}
        placeholder={props.ask}
        value={query.value}
        autocomplete="off"
        spellcheck={!lists}
        {...(lists
          ? {
              role: "combobox" as const,
              "aria-expanded": count > 0,
              "aria-controls": `${id}-list`,
              "aria-autocomplete": "list" as const,
              "aria-activedescendant": count
                ? `${id}-${active.value}`
                : undefined,
            }
          : {})}
        onInput$={(
          _: Event,
          element: HTMLInputElement | HTMLTextAreaElement,
        ) => {
          query.value = element.value;
          active.value = 0;
        }}
        onKeyDown$={[
          sync$((event: KeyboardEvent, element: HTMLElement) => {
            const list = element.getAttribute("role") === "combobox";
            if (
              (list && ["ArrowDown", "ArrowUp"].includes(event.key)) ||
              (event.key === "Enter" &&
                !(element.tagName === "TEXTAREA" && event.shiftKey))
            )
              event.preventDefault();
            // The room and the slip have an Escape of their own.
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
            }
          }),
          $((event: KeyboardEvent) => {
            if (event.key === "Escape") return stop(true);
            if (event.key === "Enter" && !(props.long && event.shiftKey)) {
              if (!lists) return keep(true);
              if (!typed && props.many) return stop(true);
              return choose(options[active.value] ?? null);
            }
            if (!lists) return;
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              const by = event.key === "ArrowDown" ? 1 : -1;
              active.value = count ? (active.value + by + count) % count : 0;
            } else if (
              event.key === "Backspace" &&
              !query.value &&
              props.many &&
              props.chosen?.length
            )
              void props.onSet$(props.chosen.slice(0, -1), "");
          }),
        ]}
        onFocusOut$={(event: FocusEvent) => {
          if (
            event.relatedTarget &&
            !root.value?.contains(event.relatedTarget as Node)
          )
            void keep(false);
        }}
      />
      {props.when && (
        <span class="story-word__reading" role="status">
          {typed
            ? reading || "Kept in your words; it cannot be put in order yet"
            : "“ten that night”, “before supper”, “years ago”"}
        </span>
      )}
      {props.measure && (
        <span class="story-word__reading" role="status">
          {typed
            ? sayMeasured(props.measure, typed) || MEASURED[props.measure][0]
            : MEASURED[props.measure][1]}
        </span>
      )}
      {lists && count > 0 && (
        <span
          class="story-word__list"
          role="listbox"
          id={`${id}-list`}
          aria-label={props.label}
        >
          {some(
            options.map((option, i) => (
              <span
                key={option.id}
                id={`${id}-${i}`}
                role="option"
                aria-selected={i === active.value}
                class={[
                  "story-word__option",
                  i === active.value ? "is-active" : "",
                ]}
                preventdefault:mousedown
                onClick$={() => choose(option)}
              >
                {option.label}
                {option.hint && <small>{option.hint}</small>}
              </span>
            )),
          )}
          {fresh && (
            <span
              id={`${id}-${options.length}`}
              role="option"
              aria-selected={active.value === options.length}
              class={[
                "story-word__option is-new",
                active.value === options.length ? "is-active" : "",
              ]}
              preventdefault:mousedown
              onClick$={() => choose(null)}
            >
              <Icon name="add" size={12} /> {typed}
              <small>new {props.pick}</small>
            </span>
          )}
        </span>
      )}
      {lists && !props.many && !!props.chosen?.length && !props.options && (
        <button
          type="button"
          class="story-word__none"
          onClick$={() => {
            void props.onSet$([], "");
            void stop(true);
          }}
        >
          leave unsaid
        </button>
      )}
    </span>
  );
});

/** What something is called, set large, on as many lines as it takes. */
export const Title = component$<{
  label: string;
  text: string;
  readOnly?: boolean;
  onSet$: PropFunction<(text: string) => void>;
}>(({ label, text, readOnly, onSet$ }) => (
  <textarea
    class="slip-label"
    aria-label={label}
    // Only where a field cannot take its size from its words.
    rows={Math.max(1, Math.ceil(text.length / 30))}
    data-was={text}
    value={text}
    readOnly={readOnly}
    onChange$={(_, el) => {
      const next = el.value.replace(/\s+/g, " ").trim();
      if (next && next !== text) void onSet$(next);
      else el.value = text;
    }}
    onKeyDown$={sync$((event: KeyboardEvent, el: HTMLElement) => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      el.blur();
    })}
  />
));
