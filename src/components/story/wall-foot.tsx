import {
  $,
  component$,
  useContext,
  useSignal,
  useVisibleTask$,
} from "@qwik.dev/core";
import { askAbout, fileLine } from "../../utils/story/filing";
import { nameOf, sayList } from "../../utils/story/model";
import type { StoryNameKind } from "../../utils/story/names";
import type { StoryLens } from "../../utils/story/queries";
import { calendarFor, sayReading, sayWhen } from "../../utils/story/time";
import { said, storyId, type StoryKind } from "../../utils/story/types";
import { Icon } from "../ui/icon";
import { KIND_SORTS, KindSort } from "./parts";
import { storyTable } from "./story-desk";
import { shown, WallContext, type LineKind } from "./wall-state";

const FOR: Record<StoryLens, LineKind[]> = {
  threads: ["clue", "claim", "happening"],
  whereabouts: ["happening", "claim"],
  knows: ["happening", "clue", "fact"],
  suspicion: ["question", "clue", "claim"],
  causes: ["happening"],
  laws: ["law", "happening"],
  people: ["person", "place", "thing", "fact"],
};
const LIKE: Record<LineKind, string> = {
  happening: "Tom burns the letter in the kitchen, Tuesday at nine",
  clue: "A brass button with an anchor on it",
  claim: "Julian says he was in the library, till ten",
  fact: "Ruth is left-handed",
  law: "Nobody crosses the causeway between nine and one",
  question: "Who killed Edmund?",
  person: "Mrs Pell, the housekeeper",
  place: "The chapel, across the causeway",
  thing: "The tide table, nailed to the hall door",
};
const NAMES = ["person", "place", "thing"] as const;
const isName = (kind: LineKind): kind is StoryNameKind =>
  (NAMES as readonly string[]).includes(kind);
const isItem = (kind: LineKind): kind is StoryKind =>
  kind !== "question" && !isName(kind);
const NAME_ICON = { person: "user", place: "map-point", thing: "key" } as const;
export const nameOfKind = (kind: LineKind) =>
  isName(kind)
    ? { person: "Somebody", place: "A place", thing: "A thing" }[kind]
    : KIND_SORTS[kind].name;

/**
 * One line at the foot of the wall. Say it as you would to a friend, press
 * Enter, and who, where and when are read out of it.
 */
export const WallFoot = component$(() => {
  const wall = useContext(WallContext);
  const input = useSignal<HTMLInputElement>();
  const now = shown(wall);
  const kinds = FOR[wall.lens];
  const kind = kinds.includes(wall.lineKind) ? wall.lineKind : kinds[0];

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track }) => {
    if (!track(() => wall.lineAsks) || !input.value) return;
    input.value.focus();
    input.value.setSelectionRange(0, 0);
  });

  const set = $(async () => {
    const table = storyTable();
    // Typed and entered in one breath, the line may be ahead of the wall.
    const line = (input.value?.value ?? wall.line).trim();
    if (!table || !line) return;
    let kept;
    if (isName(kind)) {
      const [name, ...rest] = line.split(",");
      const id = storyId();
      kept = await table.change(`Added ${name.trim()}`, ({ names }) => ({
        names: [
          ...names,
          said({
            id,
            kind,
            name: name.trim(),
            aliases: [],
            note: rest.join(",").trim() || undefined,
            updatedAt: Date.now(),
          }),
        ],
      }));
      if (kept) wall.pick = `name:${id}`;
    } else if (kind === "question") {
      const about = wall.pick?.startsWith("item:")
        ? wall.pick.slice(5)
        : undefined;
      const deed =
        about && table.story().items.get(about)?.kind === "happening"
          ? about
          : undefined;
      const question = askAbout(table.story(), line, deed);
      kept = await table.change(`Asked: ${question.text}`, ({ file }) => ({
        file: { ...file, questions: [...file.questions, question] },
      }));
      if (kept) wall.pick = `question:${question.id}`;
    } else {
      const { item, day1 } = fileLine(table.shelf, line, kind, {
        ...(wall.lineMinute === null ? {} : { minute: wall.lineMinute }),
      });
      kept = await table.change(`Filed: ${item.label}`, ({ file }) => ({
        file: said({
          ...file,
          day1: calendarFor(file.day1, day1),
          items: [...file.items, item],
        }),
      }));
      if (kept) wall.pick = `item:${item.id}`;
    }
    // Not saved, the line stays to be set again; written on since, it is the next one.
    if (!kept || (input.value?.value ?? wall.line).trim() !== line) return;
    wall.line = "";
    wall.lineMinute = null;
    input.value?.focus();
  });

  if (!now || now.table.readOnly) return null;
  const typed = wall.line.trim();
  const read =
    typed && isItem(kind)
      ? fileLine(now.table.shelf, typed, kind, {
          ...(wall.lineMinute === null ? {} : { minute: wall.lineMinute }),
        })
      : null;
  const day1 = read?.day1 ?? now.story.file.day1;
  const found = read
    ? [
        sayList((read.item.who ?? []).map((id) => nameOf(now.story, id))),
        read.item.where ? nameOf(now.story, read.item.where) : "",
        read.item.when
          ? sayReading(read.item.when, day1) || sayWhen(read.item.when, day1)
          : "",
      ].filter(Boolean)
    : [];

  return (
    <form
      class="wall-foot"
      preventdefault:submit
      onSubmit$={set}
      aria-label="Set something on the wall"
    >
      <div class="story-slip__kinds" role="radiogroup" aria-label="What it is">
        {kinds.map((k) => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={k === kind}
            aria-label={nameOfKind(k)}
            title={
              isName(k)
                ? nameOfKind(k)
                : `${KIND_SORTS[k].name}: ${KIND_SORTS[k].hint}`
            }
            class="story-slip__kind"
            onClick$={() => {
              wall.lineKind = k;
              input.value?.focus();
            }}
          >
            {isName(k) ? (
              <Icon name={NAME_ICON[k]} size={14} />
            ) : (
              <KindSort kind={k} />
            )}
          </button>
        ))}
      </div>
      <input
        ref={input}
        class="wall-foot__line"
        aria-label={`${nameOfKind(kind)}, in a line`}
        placeholder={LIKE[kind]}
        value={wall.line}
        autocomplete="off"
        onInput$={(_, el) => {
          wall.line = el.value;
        }}
      />
      {found.length > 0 && (
        <span
          class="wall-foot__read"
          title="What was read out of your line"
          role="status"
        >
          {found.join(" · ")}
        </span>
      )}
      <button
        type="submit"
        class="story-tool"
        aria-disabled={!typed}
        title="Set it on the wall (Enter)"
        aria-label="Set it on the wall"
      >
        <Icon name="add" size={16} />
      </button>
    </form>
  );
});
