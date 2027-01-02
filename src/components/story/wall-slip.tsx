import {
  $,
  component$,
  useContext,
  useSignal,
  useTask$,
  type JSXOutput,
  type QRL,
} from "@qwik.dev/core";
import { fallsWith, restingOn } from "../../utils/story/causes";
import {
  bearsOn,
  cutItem,
  dropQuestion,
  nameFirstDay,
  setQuestion,
  turnBearing,
  untell,
} from "../../utils/story/filing";
import { gapsOf } from "../../utils/story/gaps";
import { howsFor } from "../../utils/story/guess";
import { comingInto, whoLearns } from "../../utils/story/knowledge";
import { brokenIn, usesOf } from "../../utils/story/laws";
import {
  isTimed,
  labelOf,
  nameOf,
  revealOf,
  sayList,
  sayScene,
  type PlacedTelling,
  type Story,
} from "../../utils/story/model";
import type { StoryQuery } from "../../utils/story/queries";
import { forgetName } from "../../utils/story/shelf";
import {
  suspicionOf,
  verdictOn,
  type Verdict,
} from "../../utils/story/suspicion";
import { readFirstDay, sayFirstDay, sayWhen } from "../../utils/story/time";
import {
  said,
  type StoryItem,
  type StoryProfile,
  type TellingHow,
} from "../../utils/story/types";
import type { Break } from "../../utils/story/what-if";
import {
  brokenBy,
  opportunityFor,
  type Opportunity,
  type Placement,
} from "../../utils/story/whereabouts";
import { Icon } from "../ui/icon";
import { NumericStepper } from "../ui/numeric-stepper";
import { Title, Word } from "./fields";
import { ItemSentence } from "./item-sentence";
import {
  HOW_WORDS,
  HowMark,
  KIND_SORTS,
  KindSort,
  mark,
  sayHow,
  some,
} from "./parts";
import { Quoted } from "./passage";
import { BY_WORDS, sayHolds, SceneSheet } from "./scene-sheet";
import { storyDesk, storyTable } from "./story-desk";
import {
  changeThing,
  keepTrial,
  LENSES,
  onlyOrder,
  pickOf,
  putBack,
  readerPlace,
  sceneId,
  setAside,
  setTrial,
  shown,
  triesOf,
  tryAnswer,
  tryChange,
  WallContext,
  type Shown,
  type WallState,
} from "./wall-state";

const WEIGHTS: [StoryQuery["weight"], string, string][] = [
  [3, "Does not hold", "The story as filed cannot be so"],
  [
    2,
    "Short-changes the reader",
    "It holds, but the reader is not dealt with fairly",
  ],
  [1, "Worth a look", "It may well be meant"],
];

/** A stretch of the slip under its own small heading. */
const Part = (title: string, body: JSXOutput, hint?: string) => (
  <section class="slip-part">
    <h3 title={hint}>{title}</h3>
    {body}
  </section>
);

/** Something on the wall, named so that it can be pressed. */
const Thing = component$<{ id: string; note?: string }>(({ id, note }) => {
  const wall = useContext(WallContext);
  const item = shown(wall)?.story.items.get(id);
  if (!item) return null;
  return (
    <button
      type="button"
      class="slip-thing"
      data-lit={`item:${id}`}
      onClick$={() => {
        wall.pick = `item:${id}`;
        wall.tell = null;
      }}
    >
      <KindSort kind={item.kind} />
      <span>
        {item.label}
        {note && <small>{note}</small>}
      </span>
    </button>
  );
});

/* ── Queries ───────────────────────────────────────────────────────────── */

const QueryLine = component$<{ id: string }>(({ id }) => {
  const wall = useContext(WallContext);
  const query = shown(wall)?.queries.find((q) => q.id === id);
  if (!query) return null;
  return (
    <button
      type="button"
      class="slip-query"
      data-lit={`query:${id}`}
      onClick$={() => {
        wall.pick = `query:${id}`;
      }}
    >
      <b>{query.say}</b>
      <span>{query.why}</span>
    </button>
  );
});

/** The days get their names from the first one, and a wrong one is put right here. */
const FirstDay = component$(() => {
  const now = shown(useContext(WallContext));
  if (!now) return null;
  const { times, scenes, file } = now.story;
  if (![...times.values(), ...scenes.map((s) => s.time)].some(isTimed))
    return null;
  const { day1 } = file;
  return (
    <p class="slip-part slip-quiet is-foot">
      The first day is{" "}
      <Word
        label="What the first day is"
        ask="which date?"
        measure="day"
        text={day1 ? sayFirstDay(day1) : ""}
        disabled={now.table.readOnly || !!now.tried}
        onSet$={(_, text) =>
          storyTable()?.change("What the first day is", ({ file }) => ({
            file: nameFirstDay(file, readFirstDay(text)),
          }))
        }
      />
      .
    </p>
  );
});

const QueriesPage = component$(() => {
  const wall = useContext(WallContext);
  const now = shown(wall);
  if (!now) return null;
  const { story, queries, table } = now;
  const own = queries.filter((q) => q.lens === wall.lens);
  const open = own.filter((q) => !q.meant);
  const meant = own.filter((q) => q.meant);
  const gaps = gapsOf(story, wall.lens);
  const lens = LENSES.find((l) => l.id === wall.lens)!;
  const { whatIfs } = table.shelf.file;
  return (
    <>
      <header class="slip-head">
        <h2>{open.length ? "Queries" : "Nothing to query"}</h2>
        <p>{lens.hint}.</p>
      </header>
      {some(
        WEIGHTS.map(([weight, title, hint]) => {
          const list = open.filter((q) => q.weight === weight);
          return (
            list.length > 0 && (
              <section key={weight} class="slip-part">
                <h3 title={hint}>{title}</h3>
                {list.map((q) => (
                  <QueryLine key={q.id} id={q.id} />
                ))}
              </section>
            )
          );
        }),
      )}
      {gaps.length > 0 && (
        <section class="slip-part">
          <h3 title="Nothing is guessed: what is not filed is not checked">
            Not known
          </h3>
          <ul class="slip-gaps">
            {gaps.map((gap) => (
              <li key={gap}>{gap}</li>
            ))}
          </ul>
        </section>
      )}
      {meant.length > 0 && (
        <details class="slip-part slip-meant">
          <summary>Meant, {meant.length}</summary>
          {meant.map((q) => (
            <QueryLine key={q.id} id={q.id} />
          ))}
        </details>
      )}
      {whatIfs.length > 0 && !wall.trial && (
        <section class="slip-part">
          <h3 title="Another truth, or another order, put by to come back to">
            Set aside
          </h3>
          <ul class="slip-ifs">
            {whatIfs.map(({ id, name }) => (
              <li key={id}>
                <button
                  type="button"
                  class="slip-thing"
                  title="Lay it over the wall again"
                  onClick$={() => {
                    const found = storyTable()?.shelf.file.whatIfs.find(
                      (w) => w.id === id,
                    );
                    if (found) setTrial(wall, found);
                  }}
                >
                  <Icon name="branch" size={14} />
                  <span>{name}</span>
                </button>
                <button
                  type="button"
                  class="story-tool"
                  title="Rub it out"
                  aria-label={`Rub out: ${name}`}
                  onClick$={() =>
                    storyTable()?.change(`Rubbed out: ${name}`, ({ file }) => ({
                      file: {
                        ...file,
                        whatIfs: file.whatIfs.filter((w) => w.id !== id),
                      },
                    }))
                  }
                >
                  <Icon name="eraser" size={14} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {wall.dropped && !wall.trial && (
        <p class="slip-quiet">
          Put back.{" "}
          <button
            type="button"
            class="story-word__none"
            onClick$={() => {
              if (wall.dropped) setTrial(wall, wall.dropped);
            }}
          >
            Try it again
          </button>
        </p>
      )}
      <FirstDay />
    </>
  );
});

const QueryPage = component$<{ id: string }>(({ id }) => {
  const wall = useContext(WallContext);
  const now = shown(wall);
  const query = now?.queries.find((q) => q.id === id);
  if (!now || !query)
    return (
      <header class="slip-head">
        <h2>That is settled</h2>
        <p>What it asked about has changed since.</p>
      </header>
    );
  const { meant } = query;
  return (
    <>
      <header class="slip-head">
        <p class="slip-kind">
          {WEIGHTS.find(([weight]) => weight === query.weight)![1]}
        </p>
        <h2>{query.say}</h2>
        <p>{query.why}</p>
      </header>
      {query.passages.length > 0 &&
        Part(
          "In the text",
          <Passages passages={query.passages} story={now.story} />,
        )}
      {(query.items.length > 0 || query.question) &&
        Part(
          "On the wall",
          <>
            {some(query.items.map((item) => <Thing key={item} id={item} />))}
            {query.question && (
              <button
                type="button"
                class="slip-thing"
                onClick$={() => {
                  wall.pick = `question:${query.question}`;
                }}
              >
                <KindSort kind="question" />
                <span>
                  {
                    now.story.file.questions.find(
                      (q) => q.id === query.question,
                    )?.text
                  }
                </span>
              </button>
            )}
          </>,
        )}
      {!now.table.readOnly && !now.tried && (
        <p class="slip-do">
          <button
            type="button"
            class="btn-paper"
            aria-pressed={meant}
            title={
              meant
                ? "Ask it again"
                : "Say it is on purpose, and it is not asked again"
            }
            onClick$={() =>
              storyTable()?.change(
                meant ? "Asked again" : `Meant: ${query.say}`,
                ({ file }) => ({
                  file: {
                    ...file,
                    meant: meant
                      ? file.meant.filter((x) => x !== id)
                      : [...file.meant, id],
                  },
                }),
              )
            }
          >
            <Icon name={meant ? "undo" : "check"} size={14} />
            {meant ? "Ask again" : "It is meant"}
          </button>
        </p>
      )}
    </>
  );
});

/** Passages in the manuscript's own words, each saying where it stands. */
const Passages = component$<{ passages: PlacedTelling[]; story: Story }>(
  ({ passages, story }) => (
    <ol class="slip-passages">
      {passages.map((t) => (
        <li key={t.telling.id}>
          <small>
            {t.lost ? "no longer in the text" : sayScene(story, t.scene)}
          </small>
          <Quoted passage={t} limit={150} />
        </li>
      ))}
    </ol>
  ),
);

/* ── A filed thing ─────────────────────────────────────────────────────── */

const placeWords = (story: Story, p: Placement) =>
  `${nameOf(story, p.place)}, ${sayWhen(
    p.source === "scene"
      ? story.scenes.find((s) => s.key === p.id)?.note?.when
      : story.items.get(p.id)?.when,
    story.file.day1,
  )}`;

const STANDS: Record<Opportunity["stands"], string> = {
  there: "was there",
  could: "could have been",
  "could not": "could not",
  "not known": "not known",
};
const sayChance = (story: Story, o: Opportunity) =>
  [
    o.because && o.stands !== "there"
      ? `${o.stands === "could not" ? "at" : "last filed at"} ${placeWords(story, o.because)}`
      : o.stands === "not known"
        ? "nothing is filed of them near the time"
        : "",
    o.word ? `by their own account at ${placeWords(story, o.word)}` : "",
  ]
    .filter(Boolean)
    .join("; ");

const ItemPage = component$<{ id: string }>(({ id }) => {
  const wall = useContext(WallContext);
  const now = shown(wall);
  const item = now?.story.items.get(id);
  if (!now || !item) return <Gone />;
  const { story, queries, table, tried } = now;
  const { readOnly } = table;
  const { kind, label } = item;
  const told = story.tellings.get(id) ?? [];
  const about = queries.filter((q) => !q.meant && q.items.includes(id));
  const questions = story.file.questions.filter((q) => q.answers.length);
  const falls = fallsWith(story, id);
  const brings = restingOn(story, id);
  const chances = kind === "happening" ? opportunityFor(story, id) : [];
  const given = kind === "claim" ? brokenBy(story, id) : [];
  const uses = kind === "law" ? usesOf(story, item) : [];
  const learnt = kind === "law" ? [] : whoLearns(story, id);
  const live = table === storyDesk();
  const selected =
    live && !readOnly ? (storyDesk()?.selectedWords() ?? "") : "";
  const place = readerPlace(wall, story);

  return (
    <>
      <header class="slip-head">
        <p class="slip-kind">
          <KindSort kind={kind} />
          {KIND_SORTS[kind].name}
          <span class="slip-tools">
            {!readOnly && !tried && (
              <button
                type="button"
                class="story-tool"
                title={
                  falls.length
                    ? `See what goes without it (${falls.length})`
                    : "See the wall without it"
                }
                aria-label="See the wall without it"
                onClick$={() => tryChange(wall, [{ do: "cut", item: id }])}
              >
                <Icon name="branch" size={15} />
              </button>
            )}
            {!readOnly && (
              <button
                type="button"
                class="story-tool"
                title="Take it off the wall. Undo brings it back"
                aria-label="Take it off the wall"
                onClick$={async () => {
                  await storyTable()?.change(
                    `Taken off: ${label}`,
                    ({ file }) => ({
                      file: cutItem(file, id),
                    }),
                  );
                  wall.pick = null;
                }}
              >
                <Icon name="trash" size={15} />
              </button>
            )}
          </span>
        </p>
        <Title
          label="What it is called"
          text={label}
          readOnly={readOnly}
          onSet$={(next) =>
            void changeThing(wall, id, `Renamed: ${next}`, { label: next })
          }
        />
        <ItemSentence
          item={item}
          readOnly={readOnly}
          day1={story.file.day1}
          onEdit$={(say, set, day1) =>
            void changeThing(wall, id, say, set, day1)
          }
        />
      </header>

      {about.length > 0 && (
        <section class="slip-part is-asked">
          {about.map((q) => (
            <QueryLine key={q.id} id={q.id} />
          ))}
        </section>
      )}

      {Part(
        "Told",
        <>
          {told.length > 0 && (
            <ol class="slip-passages">
              {told.map((t) => {
                const at = t.telling.id;
                const { how, who, mend } = t.telling;
                return (
                  <li key={at} class={wall.tell === at ? "is-asked" : ""}>
                    <p class="slip-how">
                      <HowMark how={how} />
                      <span>
                        {t.lost
                          ? "No longer in the text; it"
                          : `${sayScene(story, t.scene)}`}{" "}
                        <Word
                          label="What this passage does with it"
                          ask="shows it"
                          text={sayHow(kind, how)}
                          options={howsFor(kind).map((h) => ({
                            id: h,
                            label: sayHow(kind, h),
                            hint: HOW_WORDS[h].hint,
                          }))}
                          disabled={readOnly}
                          onSet$={([next]) =>
                            changeTelling(id, at, `How it is told: ${label}`, {
                              how: next as TellingHow,
                            })
                          }
                        />
                        {how !== "hides" && how !== "breaks" && (
                          <>
                            {how === "uses" ? "; acted on by " : "; learnt by "}
                            <Word
                              label={
                                how === "uses"
                                  ? "Who acts on it here"
                                  : "Who in the scene comes to know it here"
                              }
                              ask="nobody said"
                              pick="person"
                              many
                              chosen={who}
                              text={sayList(
                                (who ?? []).map((p) => nameOf(story, p)),
                              )}
                              disabled={readOnly}
                              onSet$={(ids) =>
                                changeTelling(id, at, `Who learns: ${label}`, {
                                  who: ids.length ? ids : undefined,
                                })
                              }
                            />
                          </>
                        )}
                      </span>
                      {!readOnly && (
                        <button
                          type="button"
                          class="story-tool is-small"
                          title="Take this passage off it"
                          aria-label={`Take this passage off: ${t.quote.slice(0, 40)}`}
                          onClick$={() =>
                            storyTable()?.change(
                              `A passage taken off: ${label}`,
                              ({ file }) => ({ file: untell(file, at) }),
                            )
                          }
                        >
                          <Icon name="close-circle" size={14} />
                        </button>
                      )}
                    </p>
                    <Quoted passage={t} limit={190} />
                    {mend && (
                      <p class="slip-mend">
                        {mend}{" "}
                        {!readOnly && (
                          <button
                            type="button"
                            class="story-word__none"
                            onClick$={() =>
                              changeTelling(id, at, `Mended: ${label}`, {
                                mend: undefined,
                              })
                            }
                          >
                            it is mended
                          </button>
                        )}
                      </p>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
          {!told.length && (
            <p class="slip-quiet">
              Not tied to any words yet, so nothing can be said about the
              reader.
            </p>
          )}
          {selected && (
            <button
              type="button"
              class="slip-tie"
              title="Tie the words selected in the manuscript to this"
              onClick$={() => storyDesk()?.tieSelection(id, howsFor(kind)[0])}
            >
              <Icon name="link" size={14} />
              <span>
                Tie “{selected.slice(0, 44)}
                {selected.length > 44 ? "…" : ""}”
              </span>
            </button>
          )}
        </>,
      )}

      {some(
        kind !== "law" &&
          questions.map((q) =>
            Part(
              q.text,
              <div class="slip-bears" key={q.id}>
                {q.answers.map((a) => {
                  const way = bearsOn(item, a.id);
                  return (
                    <button
                      key={a.id}
                      type="button"
                      class={["slip-bear", way ? `is-${way}` : ""]}
                      disabled={readOnly}
                      title={
                        way === "for"
                          ? "Points there. Press if it rules them out"
                          : way === "against"
                            ? "Rules them out. Press if it says nothing"
                            : "Says nothing of them. Press if it points there"
                      }
                      onClick$={() =>
                        changeThing(wall, id, `What ${label} says`, (i) =>
                          turnBearing(i, q.id, a.id),
                        )
                      }
                    >
                      <i aria-hidden="true">
                        {way === "for" ? "+" : way === "against" ? "×" : ""}
                      </i>
                      <span>{a.text}</span>
                      <small>
                        {way === "for"
                          ? "points there"
                          : way === "against"
                            ? "rules out"
                            : ""}
                      </small>
                    </button>
                  );
                })}
              </div>,
              "What it says to a reader weighing the answers. Press through the three ways",
            ),
          ),
      )}

      {(brings.length > 0 || falls.length > 0) &&
        Part(
          "Rests on it",
          <>
            {falls.map((f) => (
              <Thing
                key={f.id}
                id={f.id}
                note={
                  f.how === "falls"
                    ? "falls without it"
                    : "stands on less without it"
                }
              />
            ))}
          </>,
        )}

      {chances.length > 0 &&
        Part(
          "Who could have been there",
          <ul class="slip-chances">
            {chances.map((o) => (
              <li key={o.person} class={`is-${o.stands.replace(" ", "-")}`}>
                <b>{nameOf(story, o.person)}</b> <span>{STANDS[o.stands]}</span>
                {sayChance(story, o) && <small>{sayChance(story, o)}</small>}
              </li>
            ))}
          </ul>,
          "From where everybody is filed near that hour, and the time the road takes",
        )}

      {given.length > 0 &&
        Part(
          "What gives it away",
          <>
            {given.map(({ a, b, meeting }) => {
              const other = a.id === id ? b : a;
              return other.source === "scene" ? (
                <p key={other.id} class="slip-quiet">
                  {nameOf(story, other.person)} at {placeWords(story, other)}
                </p>
              ) : (
                <Thing
                  key={other.id}
                  id={other.id}
                  note={`${nameOf(story, other.person)} at ${placeWords(story, other)}${meeting.road ? `; the road takes ${meeting.road} minutes` : ""}`}
                />
              );
            })}
          </>,
        )}

      {uses.length > 0 &&
        Part(
          "Goes by it",
          <>
            {uses.map((use) => (
              <Thing
                key={use.id}
                id={use.id}
                note={
                  use.excused
                    ? "an exception you allow"
                    : brokenIn(use).length
                      ? `against its ${sayList(brokenIn(use).map((c) => LIMIT_WORDS[c.limit]))}`
                      : use.checks.some((c) => c.holds === "not known")
                        ? "not enough filed to check"
                        : use.checks.length
                          ? "keeps to it"
                          : "the law has no limits to check"
                }
              />
            ))}
          </>,
        )}
      {kind === "happening" && !brief(item, readOnly) && (
        <LawsOver id={id} item={item} readOnly={readOnly} />
      )}

      {learnt.length > 0 &&
        Part(
          "Who knows",
          <ul class="slip-chances">
            {learnt.map(({ person, learning }) => (
              <li
                key={person}
                class={learning.at && learning.at.at > place ? "is-later" : ""}
              >
                <b>{nameOf(story, person)}</b>{" "}
                <span>{BY_WORDS[learning.by]}</span>
                {learning.at && (
                  <small>{sayScene(story, learning.at.scene)}</small>
                )}
              </li>
            ))}
          </ul>,
        )}

      {(!readOnly || item.note) &&
        Part(
          "Note",
          <p class="story-said">
            <Word
              label="A note to yourself"
              ask="something to remember"
              text={item.note}
              long
              disabled={readOnly}
              onSet$={(_, text) =>
                storyTable()?.changeItem(id, `Note on ${label}`, {
                  note: text || undefined,
                })
              }
            />
          </p>,
        )}
    </>
  );
});

const LIMIT_WORDS = {
  who: "people",
  where: "places",
  hours: "hours",
  times: "number of times",
  witnesses: "witnesses",
} as const;

/** Whether there is anything to say of laws at all. */
const brief = (item: StoryItem, readOnly: boolean) =>
  !item.under?.length &&
  (readOnly || !storyTable()?.shelf.file.items.some((i) => i.kind === "law"));

const LawsOver = component$<{ id: string; item: StoryItem; readOnly: boolean }>(
  ({ id, item, readOnly }) => {
    const wall = useContext(WallContext);
    const story = shown(wall)?.story;
    if (!story) return null;
    const { label } = item;
    const broken = (item.under ?? []).filter((law) => {
      const over = story.items.get(law);
      const use = over && usesOf(story, over).find((u) => u.id === id);
      return use && (use.excused || brokenIn(use).length > 0);
    });
    return (
      <section class="slip-part">
        <h3>Goes by</h3>
        <p class="story-said">
          <Word
            label="The laws it happens under"
            ask="which law?"
            pick="item"
            kinds={["law"]}
            many
            chosen={item.under}
            text={sayList((item.under ?? []).map((law) => labelOf(story, law)))}
            disabled={readOnly}
            onSet$={(ids) =>
              changeThing(wall, id, `The laws over ${label}`, {
                under: ids.length ? ids : undefined,
              })
            }
          />
        </p>
        {broken.map((law) => {
          const excused = !!item.excused?.includes(law);
          return (
            <p key={law} class="slip-quiet">
              {excused ? "An exception to " : "Goes against "}
              {labelOf(story, law)}.{" "}
              {!readOnly && (
                <button
                  type="button"
                  class="story-word__none"
                  onClick$={() =>
                    changeThing(
                      wall,
                      id,
                      excused ? "No exception" : "An exception",
                      (i) => {
                        const rest = (i.excused ?? []).filter((x) => x !== law);
                        const next = excused ? rest : [...rest, law];
                        return { excused: next.length ? next : undefined };
                      },
                    )
                  }
                >
                  {excused ? "Hold it to the law" : "Allow it as an exception"}
                </button>
              )}
            </p>
          );
        })}
      </section>
    );
  },
);

const changeTelling = $(
  (
    item: string,
    telling: string,
    say: string,
    set: Partial<StoryItem["tellings"][number]>,
  ) =>
    storyTable()?.changeItem(item, say, (i) => ({
      ...i,
      tellings: i.tellings.map((t) =>
        t.id === telling ? said({ ...t, ...set }) : t,
      ),
    })),
);

/* ── A question ────────────────────────────────────────────────────────── */

const sayVerdict = (verdict: Verdict): string => {
  switch (verdict.kind) {
    case "no truth":
      return "Say which answer is the true one, and this can tell whether a reader could reach it.";
    case "nothing told":
      return "Nothing told so far says anything about the answers.";
    case "ruled out":
      return "Something the reader has been told still rules the true answer out.";
    case "unpointed":
      return "Nothing the reader has been told points to the true answer.";
    case "too easy":
      return "Only the true answer is left standing, and long before it comes out.";
    case "not settled":
      return `${sayList(verdict.others.map((a) => a.text))} could be the answer just as well.`;
    case "fair":
      return "A careful reader can get there, and not too soon.";
  }
};

const QuestionPage = component$<{ id: string }>(({ id }) => {
  const wall = useContext(WallContext);
  const now = shown(wall);
  const question = now?.story.file.questions.find((q) => q.id === id);
  if (!now || !question) return <Gone />;
  const { story, table, queries } = now;
  const { readOnly } = table;
  const suspicion = suspicionOf(story, question);
  const verdict = verdictOn(story, suspicion);
  const about = queries.filter((q) => q.question === id && !q.meant);
  const reveal = revealOf(story, question);
  const selected =
    !readOnly && table === storyDesk()
      ? (storyDesk()?.selectedWords() ?? "")
      : "";
  const change = $((say: string, set: Partial<typeof question>) =>
    storyTable()?.change(say, ({ file }) => ({
      file: setQuestion(file, id, (q) => ({ ...q, ...set })),
    })),
  );
  return (
    <>
      <header class="slip-head">
        <p class="slip-kind">
          <KindSort kind="question" />
          Question
          <span class="slip-tools">
            {!readOnly && (
              <button
                type="button"
                class="story-tool"
                title="Take the question off the wall. Undo brings it back"
                aria-label="Take the question off the wall"
                onClick$={async () => {
                  await storyTable()?.change(
                    "A question taken off",
                    ({ file }) => ({
                      file: dropQuestion(file, id),
                    }),
                  );
                  wall.pick = null;
                }}
              >
                <Icon name="trash" size={15} />
              </button>
            )}
          </span>
        </p>
        <Title
          label="The question"
          text={question.text}
          readOnly={readOnly}
          onSet$={(text) => void change(`Asked: ${text}`, { text })}
        />
        <p class="story-said">
          About{" "}
          <Word
            label="The happening it asks about"
            ask="what happening?"
            pick="item"
            kinds={["happening"]}
            chosen={question.about ? [question.about] : undefined}
            text={question.about ? labelOf(story, question.about) : ""}
            disabled={readOnly}
            onSet$={([about]) => change("What a question is about", { about })}
          />
          {mark(question.about, ".")}
        </p>
      </header>
      {about.length ? (
        <section class="slip-part is-asked">
          {about.map((q) => (
            <QueryLine key={q.id} id={q.id} />
          ))}
        </section>
      ) : (
        <p class="slip-verdict">{sayVerdict(verdict)}</p>
      )}
      {Part(
        "The answers",
        <>
          <ul class="slip-answers">
            {question.answers.map((a) => {
              const right = question.truth === a.id;
              return (
                <li key={a.id} class={right ? "is-true" : ""}>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={right}
                    class="slip-truth"
                    disabled={readOnly || right}
                    title={
                      right
                        ? wall.trial
                          ? "The answer being tried"
                          : "The true answer"
                        : wall.trial
                          ? `Try ${a.text} instead`
                          : `Say the true answer is ${a.text}`
                    }
                    aria-label={`The true answer is ${a.text}`}
                    onClick$={() =>
                      wall.trial
                        ? tryAnswer(wall, id, a.id)
                        : void change(`The answer: ${a.text}`, { truth: a.id })
                    }
                  >
                    <i />
                  </button>
                  <span>{a.text}</span>
                  {!right && question.truth && !readOnly && !wall.trial && (
                    <button
                      type="button"
                      class="slip-if"
                      title={`Try it: what would break if it was ${a.text}?`}
                      onClick$={() => tryAnswer(wall, id, a.id)}
                    >
                      What if?
                    </button>
                  )}
                  {!readOnly && !right && !wall.trial && (
                    <button
                      type="button"
                      class="story-tool is-small"
                      title={`Take ${a.text} out`}
                      aria-label={`Take ${a.text} out`}
                      onClick$={() =>
                        change(`${a.text} taken out`, {
                          answers: question.answers.filter(
                            (x) => x.id !== a.id,
                          ),
                        })
                      }
                    >
                      <Icon name="close-circle" size={14} />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          {!readOnly && (
            <p class="story-said">
              <Word
                label="Somebody else it could have been"
                ask="Who else could it have been?"
                pick="person"
                leaveOut={id}
                onSet$={([who]) => {
                  const name = storyTable()?.shelf.names.find(
                    (n) => n.id === who,
                  );
                  if (!name || question.answers.some((a) => a.who === who))
                    return;
                  return change(`It could have been ${name.name}`, {
                    answers: [
                      ...question.answers,
                      { id: who, text: name.name, who },
                    ],
                    ...(question.truth
                      ? {}
                      : question.answers.length
                        ? {}
                        : { truth: who }),
                  });
                }}
              />
            </p>
          )}
        </>,
        "The filled one is true. The others are what a reader might think",
      )}
      {Part(
        "The answer comes out",
        <>
          {reveal ? (
            <Passages passages={[reveal]} story={story} />
          ) : (
            <p class="slip-quiet">
              Nowhere yet. Until it does, everything written is taken to come
              before it.
            </p>
          )}
          {selected && (
            <button
              type="button"
              class="slip-tie"
              title="The words selected in the manuscript give the answer away"
              onClick$={() => storyDesk()?.revealAtSelection(id)}
            >
              <Icon name="link" size={14} />
              <span>
                At “{selected.slice(0, 44)}
                {selected.length > 44 ? "…" : ""}”
              </span>
            </button>
          )}
        </>,
      )}
    </>
  );
});

/* ── A person, a place or a thing ──────────────────────────────────────── */

const NamePage = component$<{ id: string }>(({ id }) => {
  const wall = useContext(WallContext);
  const now = shown(wall);
  const name = now?.story.names.get(id);
  if (!now || !name) return <Gone />;
  const { story, table, queries } = now;
  const { readOnly, shelf } = table;
  const profile: StoryProfile = story.profiles.get(id) ?? { id };
  const facts = [...story.items.values()].filter(
    (i) => i.kind === "fact" && i.about === id,
  );
  const asked = queries.filter(
    (q) =>
      q.lens === "people" &&
      !q.meant &&
      q.items.some((x) => facts.some((f) => f.id === x)),
  );
  const place = readerPlace(wall, story);
  const scene =
    story.scenes.find((s) => place < s.start + s.words) ??
    story.scenes[story.scenes.length - 1];
  const coming =
    name.kind === "person" && scene ? comingInto(story, id, scene.index) : null;
  const tell = $((say: string, set: Partial<StoryProfile>) =>
    storyTable()?.change(say, ({ file }) => {
      const known = file.profiles.find((p) => p.id === id);
      const next = said({ ...(known ?? { id }), ...set });
      const bare = Object.keys(next).length < 2;
      return {
        file: {
          ...file,
          profiles: [
            ...file.profiles.filter((p) => p.id !== id),
            ...(bare ? [] : [next]),
          ],
        },
      };
    }),
  );
  const rename = $(
    (set: { name?: string; aliases?: string[]; note?: string }) =>
      storyTable()?.change(`Changed: ${name.name}`, ({ names }) => ({
        names: names.map((n) =>
          n.id === id ? { ...n, ...set, updatedAt: Date.now() } : n,
        ),
      })),
  );
  const words = (
    key: "wants" | "secret" | "speaks",
    lead: string,
    ask: string,
  ) => (
    <div key={key}>
      <dt>{lead}</dt>
      <dd>
        <Word
          label={`${name.name}: ${lead.toLowerCase()}`}
          ask={ask}
          text={profile[key]}
          long
          disabled={readOnly}
          onSet$={(_, text) =>
            tell(`${name.name}: ${lead.toLowerCase()}`, {
              [key]: text || undefined,
            })
          }
        />
      </dd>
    </div>
  );
  const others = shelf.names.filter((n) => n.kind === "place" && n.id !== id);
  const roads = story.file.travel.filter((t) => t.a === id || t.b === id);
  return (
    <>
      <header class="slip-head">
        <p class="slip-kind">
          {name.kind === "person"
            ? "Somebody"
            : name.kind === "place"
              ? "Somewhere"
              : "Something"}
          <span class="slip-tools">
            {!readOnly && (
              <button
                type="button"
                class="story-tool"
                title="Take the name off every list. Undo brings it back"
                aria-label={`Take ${name.name} off every list`}
                onClick$={async () => {
                  await storyTable()?.change(
                    `Taken off: ${name.name}`,
                    ({ file, names }) => ({
                      file: forgetName(file, id),
                      names: names.filter((n) => n.id !== id),
                    }),
                  );
                  wall.pick = null;
                }}
              >
                <Icon name="trash" size={15} />
              </button>
            )}
          </span>
        </p>
        <Title
          label="The name"
          text={name.name}
          readOnly={readOnly}
          onSet$={(next) => void rename({ name: next })}
        />
        <p class="story-said">
          <Word
            label="Other names the text uses, with commas between"
            ask="Any other names?"
            text={name.aliases.length ? `also ${name.aliases.join(", ")}` : ""}
            disabled={readOnly}
            onSet$={(_, text) =>
              rename({
                aliases: text
                  .replace(/^also\s+/i, "")
                  .split(",")
                  .map((x) => x.trim())
                  .filter(Boolean),
              })
            }
          />
          {mark(name.aliases.length, ".")}{" "}
          <Word
            label="A line about them"
            ask="Who or what is it?"
            text={name.note}
            long
            disabled={readOnly}
            onSet$={(_, text) => rename({ note: text || undefined })}
          />
        </p>
      </header>

      {asked.length > 0 && (
        <section class="slip-part is-asked">
          {asked.map((q) => (
            <QueryLine key={q.id} id={q.id} />
          ))}
        </section>
      )}

      {name.kind === "person" && (
        <dl class="story-law__words slip-self">
          {words("wants", "Wants", "what, more than anything?")}
          {words("secret", "Hides", "what, and from whom?")}
          {words("speaks", "Talks", "how? short, sweet, in questions")}
          {some(
            (profile.ties ?? []).map((tie, i) => (
              <div key={`${tie.to}-${i}`}>
                <dt>Tied</dt>
                <dd>
                  to {nameOf(story, tie.to)}:{" "}
                  <Word
                    label={`What ${name.name} is to ${nameOf(story, tie.to)}`}
                    ask="how?"
                    text={tie.what}
                    disabled={readOnly}
                    onSet$={(_, text) =>
                      tell(`${name.name} and ${nameOf(story, tie.to)}`, {
                        ties: (profile.ties ?? [])
                          .map((t, k) => (k === i ? { ...t, what: text } : t))
                          .filter((t) => t.what),
                      })
                    }
                  />
                </dd>
              </div>
            )),
          )}
          {!readOnly && (
            <div>
              <dt>{profile.ties?.length ? "" : "Tied"}</dt>
              <dd>
                <Word
                  label="Somebody they are tied to"
                  ask={
                    profile.ties?.length ? "and to somebody else?" : "to whom?"
                  }
                  pick="person"
                  onSet$={([to]) =>
                    to &&
                    to !== id &&
                    tell(`${name.name} is tied to somebody`, {
                      ties: [...(profile.ties ?? []), { to, what: "…" }],
                    })
                  }
                />
              </dd>
            </div>
          )}
          {(profile.members?.length || !readOnly) && (
            <div>
              <dt title="A family, a household, a police station: a law that names it holds for all of them">
                A group of
              </dt>
              <dd>
                <Word
                  label="The people in it, if it is a group"
                  ask="nobody: just one person"
                  pick="person"
                  many
                  chosen={profile.members}
                  text={sayList(
                    (profile.members ?? []).map((m) => nameOf(story, m)),
                  )}
                  disabled={readOnly}
                  onSet$={(ids) =>
                    tell(`Who belongs to ${name.name}`, {
                      members: ids.length
                        ? ids.filter((m) => m !== id)
                        : undefined,
                    })
                  }
                />
              </dd>
            </div>
          )}
        </dl>
      )}

      {name.kind === "place" && (
        <>
          <p class="story-said">
            Inside{" "}
            <Word
              label="A larger place it is part of"
              ask="no larger place"
              pick="place"
              chosen={profile.within ? [profile.within] : undefined}
              text={profile.within ? nameOf(story, profile.within) : ""}
              disabled={readOnly}
              onSet$={([within]) =>
                tell(`Where ${name.name} is`, {
                  within: within === id ? undefined : within,
                })
              }
            />
            .
          </p>
          {others.length > 0 &&
            Part(
              "How long the road takes",
              <ul class="slip-roads">
                {some(
                  roads.map((road) => {
                    const to = road.a === id ? road.b : road.a;
                    return (
                      <li key={to}>
                        <span>to {nameOf(story, to)}</span>
                        <Road
                          from={id}
                          to={to}
                          minutes={road.minutes}
                          readOnly={readOnly}
                        />
                      </li>
                    );
                  }),
                )}
                {!readOnly && (
                  <li>
                    <Word
                      label="Another place, to say how far it is"
                      ask={roads.length ? "and to?" : "to where?"}
                      pick="place"
                      onSet$={([to]) => {
                        if (!to || to === id) return;
                        return storyTable()?.change(
                          `A road from ${name.name}`,
                          ({ file }) =>
                            file.travel.some(
                              (t) =>
                                (t.a === id && t.b === to) ||
                                (t.b === id && t.a === to),
                            )
                              ? null
                              : {
                                  file: {
                                    ...file,
                                    travel: [
                                      ...file.travel,
                                      { a: id, b: to, minutes: 10 },
                                    ],
                                  },
                                },
                        );
                      }}
                    />
                  </li>
                )}
              </ul>,
              "In minutes. Two alibis are held against it",
            )}
        </>
      )}

      {facts.length > 0 &&
        Part(
          "What the text says",
          <ul class="slip-facts">
            {facts.map((fact) => (
              <li key={fact.id}>
                <Thing
                  id={fact.id}
                  note={[fact.aspect, fact.value].filter(Boolean).join(": ")}
                />
                {(story.tellings.get(fact.id) ?? []).slice(0, 2).map((t) => (
                  <Quoted key={t.telling.id} passage={t} limit={110} />
                ))}
              </li>
            ))}
          </ul>,
        )}

      {coming &&
        coming.knows.length + coming.told.length + coming.fooled.length > 0 &&
        Part(
          `By ${sayScene(story, scene.index)}`,
          <>
            <p class="slip-quiet">
              {sayHolds(
                coming.knows.length,
                coming.told.length,
                coming.fooled.length,
              ).replace(/^./, (c) => c.toUpperCase())}
              .
            </p>
            {[...coming.fooled, ...coming.told, ...coming.knows]
              .slice(0, 14)
              .map((l) => (
                <Thing key={l.item} id={l.item} note={BY_WORDS[l.by]} />
              ))}
          </>,
          "Drag the reader’s place on the ruler to ask about another scene",
        )}
    </>
  );
});

const Road = component$<{
  from: string;
  to: string;
  minutes: number;
  readOnly: boolean;
}>((props) => {
  // Ahead of what is filed while it is being saved, so a second press counts.
  const typed = useSignal<number | null>(props.minutes);
  useTask$(({ track }) => {
    typed.value = track(() => props.minutes);
  });
  return (
    <NumericStepper
      density="compact"
      ariaLabel="Minutes on the road"
      title="Leave it empty to take the road off"
      value={typed.value}
      min={0}
      suffix="min"
      disabled={props.readOnly}
      onValue$={(next) => {
        typed.value = next;
      }}
      onCommit$={async (next) => {
        const { from, to, minutes } = props;
        const kept = await storyTable()?.change(
          "How long a road takes",
          ({ file }) => {
            const road = file.travel.find(
              (t) =>
                (t.a === from && t.b === to) || (t.a === to && t.b === from),
            );
            if (!road || road.minutes === next) return null;
            return {
              file: {
                ...file,
                travel: file.travel.flatMap((t) =>
                  t !== road
                    ? [t]
                    : next === null
                      ? []
                      : [{ ...t, minutes: next }],
                ),
              },
            };
          },
        );
        if (!kept) typed.value = minutes;
      }}
    />
  );
});

/* ── A scene ───────────────────────────────────────────────────────────── */

const ScenePage = component$<{ id: string }>(({ id }) => {
  const wall = useContext(WallContext);
  const now = shown(wall);
  if (!now) return null;
  const index = now.base.scenes.findIndex((s) => sceneId(s) === id);
  if (index < 0) return <Gone />;
  const { opening } = now.base.scenes[index];
  return (
    <>
      <header class="slip-head">
        <p class="slip-kind">Scene</p>
        <h2>{sayScene(now.base, index)}</h2>
        {opening && <p class="slip-opening">“{opening}”</p>}
      </header>
      <div class="story-beside is-wall">
        <SceneSheet
          index={index}
          rev={wall.rev}
          wall
          onPick$={(pick) => {
            wall.pick = pick;
          }}
        />
      </div>
    </>
  );
});

/* ── Trying something ──────────────────────────────────────────────────── */

const Breaks = component$<{ list: Break[]; passages?: boolean }>(
  ({ list, passages }) => (
    <ol class="slip-passages">
      {list.map((b, i) => (
        <li key={i} data-lit={b.item ? `item:${b.item}` : undefined}>
          <span class="slip-say">{b.say}</span>
          {passages && b.passage && <Quoted passage={b.passage} limit={120} />}
        </li>
      ))}
    </ol>
  ),
);

const TrialPage = component$(() => {
  const wall = useContext(WallContext);
  const now = shown(wall);
  const { trial } = wall;
  if (!now?.tried || !trial) return null;
  const { tried, table } = now;
  const order = onlyOrder(trial);
  const tries = triesOf(now, trial);
  const quiet =
    !tried.passages.length && !tried.things.length && !tried.raised.length;
  return (
    <section class="slip-trial" aria-label="Trying">
      <p class="slip-kind">
        <Icon name="branch" size={14} />
        Trying
      </p>
      <Title
        label="What this try is called"
        text={trial.name}
        onSet$={(name) => {
          if (wall.trial) setTrial(wall, { ...wall.trial, name });
        }}
      />
      <p class="slip-quiet">
        {order
          ? "The manuscript keeps its own order. Move the scene there once you are sure."
          : "Nothing is filed yet, and the manuscript is not touched."}
      </p>
      <p class="slip-do">
        {!order && !table.readOnly && (
          <button
            type="button"
            class="btn-press"
            title="Make it the truth. Passages that tell it the old way are marked to mend"
            onClick$={() => keepTrial(wall)}
          >
            Keep it
          </button>
        )}
        {!table.readOnly && (
          <button
            type="button"
            class="btn-paper"
            title="Put it by under its own name"
            onClick$={() => setAside(wall)}
          >
            Set it aside
          </button>
        )}
        <button
          type="button"
          class="btn-paper"
          title="Everything as it was filed (Esc)"
          onClick$={() => setTrial(wall, null)}
        >
          Put it back
        </button>
      </p>
      {tries.length > 1 &&
        Part(
          `On trial, ${tries.length}`,
          <ul class="slip-ifs">
            {tries.map(({ at, name, kind, label, note, pick }) => {
              const words = (
                <>
                  {kind ? (
                    <KindSort kind={kind} />
                  ) : (
                    <Icon name="branch" size={14} />
                  )}
                  <span>
                    {label}
                    {note && <small>{note}</small>}
                  </span>
                </>
              );
              return (
                <li key={name}>
                  {pick ? (
                    <button
                      type="button"
                      class="slip-thing"
                      data-lit={pick}
                      onClick$={() => {
                        wall.pick = pick;
                        wall.tell = null;
                      }}
                    >
                      {words}
                    </button>
                  ) : (
                    <span class="slip-thing">{words}</span>
                  )}
                  <button
                    type="button"
                    class="story-tool"
                    title="Put only this back"
                    aria-label={`Put back: ${label}`}
                    onClick$={() => putBack(wall, at)}
                  >
                    <Icon name="undo" size={14} />
                  </button>
                </li>
              );
            })}
          </ul>,
        )}
      {quiet && <p class="slip-verdict">Nothing that is filed breaks.</p>}
      {tried.passages.length > 0 &&
        Part(
          `Passages that tell it the old way, ${tried.passages.length}`,
          <Breaks list={tried.passages} passages />,
        )}
      {tried.things.length > 0 &&
        Part(
          `What stops working, ${tried.things.length}`,
          <Breaks list={tried.things} />,
        )}
      {tried.raised.length > 0 &&
        Part(
          `New queries, ${tried.raised.length}`,
          <>
            {tried.raised.map((q) => (
              <QueryLine key={q.id} id={q.id} />
            ))}
          </>,
        )}
      {tried.settled.length > 0 &&
        Part(
          `Settled by it, ${tried.settled.length}`,
          <ul class="slip-gaps">
            {tried.settled.map((q) => (
              <li key={q.id}>{q.say}</li>
            ))}
          </ul>,
        )}
    </section>
  );
});

/* ── The slip ──────────────────────────────────────────────────────────── */

const Gone = component$(() => (
  <header class="slip-head">
    <h2>No longer on the wall</h2>
    <p>It was taken off, or belongs to another story.</p>
  </header>
));

const back: QRL<(wall: WallState) => void> = $((wall: WallState) => {
  wall.pick = null;
  wall.tell = null;
});

/** Beside the wall: what is queried, or everything about the one thing picked. */
export const WallSlip = component$(() => {
  const wall = useContext(WallContext);
  const now: Shown | null = shown(wall);
  if (!now) return null;
  const pick = pickOf(wall.pick);
  return (
    <aside
      class={["wall-slip", wall.slip ? "is-out" : ""]}
      aria-label={pick ? "What is picked" : "Queries"}
    >
      <button
        type="button"
        class="wall-slip__pull"
        aria-expanded={wall.slip}
        onClick$={() => {
          wall.slip = !wall.slip;
        }}
      >
        {wall.slip
          ? "Put the slip away"
          : `Queries, ${now.queries.filter((q) => !q.meant && q.lens === wall.lens).length}`}
      </button>
      <div class="wall-slip__in" tabIndex={-1}>
        {wall.trial && <TrialPage />}
        {pick && (
          <button type="button" class="slip-back" onClick$={() => back(wall)}>
            <Icon name="arrow-left" size={14} />
            All queries
          </button>
        )}
        {pick?.kind === "item" && <ItemPage key={wall.pick!} id={pick.id} />}
        {pick?.kind === "query" && <QueryPage key={wall.pick!} id={pick.id} />}
        {pick?.kind === "question" && (
          <QuestionPage key={wall.pick!} id={pick.id} />
        )}
        {pick?.kind === "name" && <NamePage key={wall.pick!} id={pick.id} />}
        {pick?.kind === "scene" && <ScenePage key={wall.pick!} id={pick.id} />}
        {!pick && !wall.trial && <QueriesPage key={wall.lens} />}
      </div>
    </aside>
  );
});
