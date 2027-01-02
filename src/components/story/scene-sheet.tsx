import {
  $,
  component$,
  type JSXOutput,
  type PropFunction,
} from "@qwik.dev/core";
import { openWorkingRoom } from "../../utils/working-rooms";
import { besideScene } from "../../utils/story/beside";
import {
  inkBreak,
  inkClaim,
  readSceneWhen,
  rubOut,
} from "../../utils/story/filing";
import { readerAt, type Learning } from "../../utils/story/knowledge";
import {
  labelOf,
  nameOf,
  sayList,
  sayScene,
  type Story,
} from "../../utils/story/model";
import { pencilBreaks } from "../../utils/story/pencil";
import { sayWords, type StoryQuery } from "../../utils/story/queries";
import { filedWhen, sayReading, sayWhen } from "../../utils/story/time";
import { Word } from "./fields";
import { HowMark, KindSort, mark, sayHow, some } from "./parts";
import { goToTelling, PencilLine, Quoted, shorten } from "./passage";
import { openSlip, storyTable } from "./story-desk";

export const BY_WORDS: Record<Learning["by"], string> = {
  did: "was in it",
  saw: "saw it",
  sees: "saw it",
  told: "was told",
  "works out": "worked it out",
  "lied to": "was lied to",
  said: "said so",
};

/** "Knows 3, has been told 1 and believes 1 that is not so." */
export const sayHolds = (knows: number, told: number, fooled: number): string =>
  sayList(
    [
      knows && `knows ${knows}`,
      told && `has been told ${told}`,
      fooled && `believes ${fooled} that ${fooled > 1 ? "are" : "is"} not so`,
    ].filter((x): x is string => !!x),
  ) || "comes in knowing nothing filed";

interface SceneSheetProps {
  index: number;
  /** Rises when the story has moved. */
  rev: number;
  /** On the wall itself, where things are picked rather than opened. */
  wall?: boolean;
  onPick$?: PropFunction<(pick: string) => void>;
}

/**
 * One scene as the wall has it: when and where, who is there and what each of
 * them brings, what it does for the story, and what it could still be told.
 */
export const SceneSheet = component$<SceneSheetProps>((props) => {
  const { index } = props;
  void props.rev;
  const table = storyTable();
  const story: Story | undefined = table?.story();
  const queries: StoryQuery[] = table?.queries() ?? [];
  const view = story && besideScene(story, queries, index);

  const setPresent = $((ids: string[]) =>
    storyTable()?.changeScene(index, "Who is in this scene", {
      present: ids.length ? ids : undefined,
    }),
  );
  const pick = $(async (item: string, telling?: string) => {
    if (props.wall) return props.onPick$?.(`item:${item}`);
    if (!telling) return;
    if (await goToTelling(telling)) openSlip({ item, telling });
  });

  if (!table || !story || !view) return null;
  const { scene, pencil } = view;
  const { file } = table.shelf;
  const day1 = file.day1;
  const { readOnly } = table;
  const when = scene.note?.when;
  const reading = when?.text ? sayReading(when, day1) : "";
  const readerHas = [...story.items.values()].filter(
    (i) => readerAt(story, i.id, scene.start) !== "nothing",
  ).length;
  const breaks = readOnly
    ? []
    : pencilBreaks(story, file.rubbed).filter((b) => b.scene === index);
  const hasPencil =
    !readOnly &&
    (!!pencil.when ||
      !!pencil.where ||
      pencil.present.length > 0 ||
      view.claims.length > 0 ||
      breaks.length > 0);

  const part = (title: string, body: JSXOutput, extra = "", hint?: string) => (
    <div class={["story-beside__part", extra]}>
      <h4 title={hint}>{title}</h4>
      {body}
    </div>
  );

  return (
    <>
      <p class="story-said story-beside__when">
        <Word
          label="Where this scene is"
          ask="Where?"
          pick="place"
          chosen={scene.place ? [scene.place] : undefined}
          text={scene.place ? nameOf(story, scene.place) : ""}
          disabled={readOnly}
          onSet$={([id]) =>
            storyTable()?.changeScene(index, "Where this scene is", {
              where: id,
            })
          }
        />
        {mark(scene.place, ",")}{" "}
        <Word
          label="When this scene is"
          ask="when?"
          when
          text={sayWhen(when, day1)}
          disabled={readOnly}
          onSet$={(_, text) => {
            const live = storyTable();
            if (!live) return;
            const read = readSceneWhen(live.story(), index, text);
            void live.changeScene(
              index,
              "When this scene is",
              { when: read.when },
              read.day1,
            );
          }}
        />
        {reading && reading !== when?.text && (
          <>
            {" "}
            <small class="story-said__reading">{reading}</small>
          </>
        )}
      </p>

      {part(
        "Here",
        <>
          <ul class="story-beside__cast">
            {some(
              view.present.map(({ id, coming }) => {
                const early = view.queries.some(
                  (q) =>
                    q.kind === "early" &&
                    q.passages[0]?.telling.who?.includes(id),
                );
                return (
                  <li key={id}>
                    <details>
                      <summary>
                        <b>{nameOf(story, id)}</b>
                        <span>
                          {sayHolds(
                            coming.knows.length,
                            coming.told.length,
                            coming.fooled.length,
                          )}
                        </span>
                        {early && (
                          <em class="story-beside__warn">acts too early</em>
                        )}
                      </summary>
                      <ul>
                        {[...coming.knows, ...coming.told, ...coming.fooled]
                          .slice(-12)
                          .map((learning) => (
                            <li
                              key={learning.item}
                              class={
                                learning.by === "lied to" ? "is-fooled" : ""
                              }
                            >
                              {labelOf(story, learning.item)}
                              <small>{BY_WORDS[learning.by]}</small>
                            </li>
                          ))}
                      </ul>
                    </details>
                  </li>
                );
              }),
            )}
            <li class="story-beside__reader">
              <b>The reader</b>
              <span>
                {readerHas
                  ? `has met ${readerHas} of the ${story.items.size} things filed`
                  : "comes in knowing nothing filed"}
              </span>
            </li>
          </ul>
          {!readOnly && (
            <p class="story-said story-beside__company">
              <Word
                label="Who is in this scene"
                ask={scene.present.length ? "Somebody else?" : "Who is in it?"}
                pick="person"
                many
                chosen={scene.present}
                onSet$={setPresent}
              />
            </p>
          )}
        </>,
      )}

      {view.here.length > 0 &&
        part(
          "In this scene",
          <ul class="story-beside__told">
            {view.here.map(({ item, telling }) => {
              const id = item.id;
              const at = telling.telling.id;
              return (
                <li key={at}>
                  <span
                    class="story-beside__how"
                    title={sayHow(item.kind, telling.telling.how)}
                  >
                    <HowMark how={telling.telling.how} />
                  </span>
                  <button
                    type="button"
                    class="story-beside__thing"
                    title={
                      props.wall
                        ? "Look at it"
                        : "Open its slip beside the words"
                    }
                    onClick$={() => pick(id, at)}
                    onMouseEnter$={() => storyTable()?.light([at])}
                    onMouseLeave$={() => storyTable()?.light([])}
                  >
                    <KindSort kind={item.kind} />
                    {item.label}
                  </button>
                  <small>{sayHow(item.kind, telling.telling.how)}</small>
                </li>
              );
            })}
          </ul>,
        )}

      {view.queries.length > 0 &&
        part(
          "Queries here",
          <ul class="story-beside__queries">
            {view.queries.map((query) => {
              const id = `query:${query.id}`;
              return (
                <li key={query.id}>
                  <button
                    type="button"
                    title="Look at it on the wall"
                    onClick$={() =>
                      props.wall
                        ? props.onPick$?.(id)
                        : openWorkingRoom("story", id.replace(":", "-"))
                    }
                  >
                    {query.say}
                  </button>
                  <p>{query.why}</p>
                </li>
              );
            })}
          </ul>,
        )}

      {view.overdue.length > 0 &&
        part(
          "Not heard of for a while",
          <ul class="story-beside__owed">
            {view.overdue.slice(0, 5).map(({ item, last, gap, paid }) => (
              <li key={item.id}>
                <span>
                  <KindSort kind={item.kind} />
                  {item.label}
                </span>
                <small>
                  {sayWords(gap)} back
                  {paid
                    ? `; comes out in ${sayScene(story, paid.scene)}`
                    : "; not paid so far"}
                </small>
                <Quoted passage={last} limit={64} />
              </li>
            ))}
          </ul>,
        )}

      {hasPencil &&
        part(
          "In pencil",
          <>
            {(pencil.when || pencil.where || pencil.present.length > 0) && (
              <p>
                {pencil.when && (
                  <PencilLine
                    words={pencil.when.text ?? ""}
                    hint={sayReading(pencil.when, pencil.when.day1 ?? day1)}
                    onInk$={() => {
                      const live = storyTable();
                      const found =
                        live &&
                        besideScene(live.story(), [], index)?.pencil.when;
                      if (!live || !found) return;
                      const { day1: calendar, when } = filedWhen(found);
                      void live.changeScene(
                        index,
                        "When this scene is",
                        { when },
                        calendar,
                      );
                    }}
                  />
                )}
                {pencil.where && (
                  <PencilLine
                    words={nameOf(story, pencil.where)}
                    hint="This scene is there"
                    onInk$={() => {
                      const live = storyTable();
                      const found =
                        live &&
                        besideScene(live.story(), [], index)?.pencil.where;
                      if (found)
                        void live.changeScene(index, "Where this scene is", {
                          where: found,
                        });
                    }}
                  />
                )}
                {pencil.present.map((id) => (
                  <PencilLine
                    key={id}
                    words={`${nameOf(story, id)} is here`}
                    onInk$={() => {
                      const here =
                        storyTable()?.story().scenes[index]?.present ?? [];
                      return setPresent([...here, id]);
                    }}
                  />
                ))}
              </p>
            )}
            {view.claims.length > 0 && (
              <p>
                {view.claims.map((claim) => {
                  const who = claim.speaker
                    ? nameOf(story, claim.speaker)
                    : "Somebody";
                  const { key } = claim;
                  const label = `${who}: ${shorten(claim.words, 40)}`;
                  return (
                    <PencilLine
                      key={key}
                      words={`${who}: “${shorten(claim.words, 60)}”`}
                      hint="An alibi: it says where somebody was"
                      onInk$={() => {
                        const live = storyTable();
                        const found =
                          live &&
                          besideScene(live.story(), [], index)?.claims.find(
                            (c) => c.key === key,
                          );
                        if (found)
                          void live.change(`Filed: ${label}`, ({ file }) => ({
                            file: inkClaim(file, found, label),
                          }));
                      }}
                      onRub$={() =>
                        storyTable()?.change("Rubbed out", ({ file }) => ({
                          file: rubOut(file, key),
                        }))
                      }
                    />
                  );
                })}
              </p>
            )}
            {breaks.map(({ key, opening }) => (
              <p key={key}>
                <PencilLine
                  words={`A new scene at “${shorten(opening, 40)}”`}
                  onInk$={() => {
                    const live = storyTable();
                    const found =
                      live &&
                      pencilBreaks(live.story(), live.shelf.file.rubbed).find(
                        (b) => b.key === key,
                      );
                    if (found)
                      void live.change("A new scene", ({ file }) => ({
                        file: inkBreak(file, found),
                      }));
                  }}
                  onRub$={() =>
                    storyTable()?.change("Rubbed out", ({ file }) => ({
                      file: rubOut(file, key),
                    }))
                  }
                />
              </p>
            ))}
          </>,
          "is-pencil",
          "Found in your text by rule, on this device. Nothing in pencil counts until you ink it.",
        )}
    </>
  );
});
