import { $, component$, type PropFunction } from "@qwik.dev/core";
import {
  readHours,
  sayHours,
  sayOnlookers,
  sayTimes,
} from "../../utils/story/laws";
import {
  filedWhen,
  readCount,
  readWhenText,
  sayReading,
} from "../../utils/story/time";
import type { LawLimits, StoryItem, StoryWhen } from "../../utils/story/types";
import { Word } from "./fields";
import { mark } from "./parts";
import { storyTable } from "./story-desk";

export type EditItem = PropFunction<
  (say: string, set: Partial<StoryItem>, day1?: string) => void
>;

interface ItemSentenceProps {
  item: StoryItem;
  /** Only what the line itself is likely to know. */
  brief?: boolean;
  readOnly?: boolean;
  /** The calendar on trial, where that is not the one filed. */
  day1?: string;
  onEdit$: EditItem;
}

const sayIds = (ids: readonly string[] | undefined, spoken = ", ") => {
  const shelf = storyTable()?.shelf;
  return (ids ?? [])
    .map(
      (id) =>
        shelf?.names.find((n) => n.id === id)?.name ??
        shelf?.file.items.find((i) => i.id === id)?.label ??
        "",
    )
    .filter(Boolean)
    .join(spoken);
};

/** The reading under a time, when it says more than the words do. */
const readingOf = (when: StoryWhen | undefined, day1?: string) => {
  if (!when?.text) return "";
  const reading = sayReading(when, day1);
  return reading && reading !== when.text ? reading : "";
};

/**
 * A filed thing said as a sentence. Every part that can be changed is a word
 * to press; nothing has to be filled in for the sentence to stand.
 */
export const ItemSentence = component$<ItemSentenceProps>((props) => {
  const { item, brief, readOnly } = props;
  const label = item.label;
  const calendar = props.day1 ?? storyTable()?.shelf.file.day1;
  const setWhen = $((_: string[], text: string) => {
    if (!text)
      return props.onEdit$(`Time taken off ${label}`, { when: undefined });
    // A bare "at nine" belongs to the scene the thing was filed in.
    const { day1, when } = filedWhen(
      readWhenText(text, {
        day1: calendar,
        ...(item.when?.from !== undefined
          ? { day: Math.floor((item.when.from - 300) / 1440) + 1 }
          : {}),
      }),
    );
    const { after, before } = item.when ?? {};
    return props.onEdit$(
      `${label}: ${text}`,
      {
        when: {
          ...when,
          ...(after ? { after } : {}),
          ...(before ? { before } : {}),
        },
      },
      day1,
    );
  });
  const who = (
    <Word
      label={item.kind === "claim" ? "Whom it places there" : "Who took part"}
      ask="who?"
      pick="person"
      many
      chosen={item.who}
      text={sayIds(item.who)}
      disabled={readOnly}
      onSet$={(ids) =>
        props.onEdit$(`Who, in ${label}`, { who: ids.length ? ids : undefined })
      }
    />
  );
  const where = (
    <Word
      label="Where"
      ask="where?"
      pick="place"
      chosen={item.where ? [item.where] : undefined}
      text={sayIds(item.where ? [item.where] : [])}
      disabled={readOnly}
      onSet$={([id]) => props.onEdit$(`Where, in ${label}`, { where: id })}
    />
  );
  const reading = readingOf(item.when, calendar);
  const when = (
    <>
      <Word
        label="When"
        ask="when?"
        when
        day1={calendar}
        text={item.when?.text ?? sayReading(item.when ?? {}, calendar)}
        disabled={readOnly}
        onSet$={setWhen}
      />
      {reading && !brief && (
        <>
          {" "}
          <small class="story-said__reading">{reading}</small>
        </>
      )}
    </>
  );

  if (item.kind === "happening")
    return (
      <p class="story-said">
        {who}
        {mark(item.who?.length, ",")} {where}
        {mark(item.where, ",")} {when}
        {mark(item.when, ".")}
        {!brief && (
          <>
            {" "}
            Seen by{" "}
            <Word
              label="Who saw it"
              ask="nobody"
              pick="person"
              many
              chosen={item.saw}
              text={sayIds(item.saw)}
              disabled={readOnly}
              onSet$={(ids) =>
                props.onEdit$(`Who saw ${label}`, {
                  saw: ids.length ? ids : undefined,
                })
              }
            />
            . Because{" "}
            {item.chance ? (
              <button
                type="button"
                class="story-word__face"
                title="It has no cause. Press to give it one"
                disabled={readOnly}
                onClick$={() =>
                  props.onEdit$(`${label} has a cause`, { chance: undefined })
                }
              >
                it simply happens
              </button>
            ) : (
              <>
                <Word
                  label="What brought it about"
                  ask="of what?"
                  pick="item"
                  kinds={["happening"]}
                  many
                  leaveOut={item.id}
                  chosen={item.causes}
                  text={sayIds(item.causes, "; and ")}
                  disabled={readOnly}
                  onSet$={(ids) =>
                    props.onEdit$(`The cause of ${label}`, {
                      causes: ids.length ? ids : undefined,
                    })
                  }
                />
                {!item.causes?.length && !readOnly && (
                  <>
                    {" or "}
                    <button
                      type="button"
                      class="story-word__face is-asked"
                      title="Weather, luck, an accident: it asks for no cause"
                      onClick$={() =>
                        props.onEdit$(`${label} simply happens`, {
                          chance: true,
                        })
                      }
                    >
                      it simply happens
                    </button>
                  </>
                )}
              </>
            )}
            .
          </>
        )}
      </p>
    );

  if (item.kind === "claim")
    return (
      <p class="story-said">
        <Word
          label="Who says so"
          ask="Who?"
          pick="person"
          chosen={item.speaker ? [item.speaker] : undefined}
          text={sayIds(item.speaker ? [item.speaker] : [])}
          disabled={readOnly}
          onSet$={([id]) =>
            props.onEdit$(`Who says ${label}`, {
              speaker: id,
              // The speaker places themselves until the writer says otherwise.
              ...(item.where &&
              (!item.who ||
                (item.who.length === 1 && item.who[0] === item.speaker))
                ? { who: id ? [id] : undefined }
                : {}),
            })
          }
        />{" "}
        puts {who} at {where}
        {mark(item.where, ",")} {when}
        {mark(item.when, ".")} It is{" "}
        <Word
          label="Whether it is so"
          ask="not settled"
          options={[
            { id: "true", label: "true" },
            { id: "false", label: "a lie" },
            { id: "", label: "not settled" },
          ]}
          text={
            item.truth === "true"
              ? "true"
              : item.truth === "false"
                ? "a lie"
                : ""
          }
          disabled={readOnly}
          onSet$={([truth]) =>
            props.onEdit$(`Whether ${label} is so`, {
              truth: truth === "true" || truth === "false" ? truth : undefined,
            })
          }
        />
        {item.truth === "false" && !brief && (
          <>
            , to cover{" "}
            <Word
              label="What it covers up"
              ask="what?"
              pick="item"
              kinds={["happening"]}
              chosen={item.against ? [item.against] : undefined}
              text={sayIds(item.against ? [item.against] : [])}
              disabled={readOnly}
              onSet$={([id]) =>
                props.onEdit$(`What ${label} covers`, { against: id })
              }
            />
          </>
        )}
        .
      </p>
    );

  if (item.kind === "fact")
    return (
      <p class="story-said">
        <Word
          label="Whom it is about"
          ask="Whose?"
          pick="person"
          chosen={item.about ? [item.about] : undefined}
          text={sayIds(item.about ? [item.about] : [])}
          disabled={readOnly}
          onSet$={([id]) =>
            props.onEdit$(`Whom ${label} is about`, { about: id })
          }
        />
        {mark(item.about, ":")}{" "}
        <Word
          label="Which feature: eyes, age, hand, trade"
          ask="what of them?"
          text={item.aspect}
          disabled={readOnly}
          onSet$={(_, text) =>
            props.onEdit$(`What ${label} is about`, {
              aspect: text || undefined,
            })
          }
        />
        {mark(item.aspect, ",")}{" "}
        <Word
          label="What the text says of it"
          ask="which is?"
          text={item.value}
          disabled={readOnly}
          onSet$={(_, text) =>
            props.onEdit$(`What ${label} says`, { value: text || undefined })
          }
        />
        {mark(item.value, ".")}
      </p>
    );

  if (item.kind === "law") {
    if (brief)
      return (
        <p class="story-said">
          {item.limits ? "" : "It "}
          <Word
            label="Its limit, in words"
            ask="stops where?"
            text={item.limits}
            long
            disabled={readOnly}
            onSet$={(_, text) =>
              props.onEdit$(`The limit of ${label}`, {
                limits: text || undefined,
              })
            }
          />
        </p>
      );
    return <LawSentence {...props} />;
  }

  return (
    <p class="story-said">
      Left by{" "}
      <Word
        label="The happening that left it"
        ask="what happening?"
        pick="item"
        kinds={["happening"]}
        chosen={item.from ? [item.from] : undefined}
        text={sayIds(item.from ? [item.from] : [])}
        disabled={readOnly}
        onSet$={([id]) => props.onEdit$(`What left ${label}`, { from: id })}
      />
      {mark(item.from, ".")} It points{" "}
      <Word
        label="Whether it is fair"
        ask="fairly"
        options={[
          { id: "", label: "fairly", hint: "It means what it seems to" },
          {
            id: "wrong",
            label: "the wrong way, on purpose",
            hint: "A false trail",
          },
        ]}
        text={item.misleads ? "the wrong way, on purpose" : "fairly"}
        disabled={readOnly}
        onSet$={([way]) =>
          props.onEdit$(`Which way ${label} points`, {
            misleads: way === "wrong" ? true : undefined,
          })
        }
      />
      .
    </p>
  );
});

const LawSentence = component$<ItemSentenceProps>((props) => {
  const { item, readOnly } = props;
  const { label, only } = item;
  const limit = $((set: Partial<LawLimits>) => {
    const next = { ...only, ...set };
    const kept = Object.fromEntries(
      Object.entries(next).filter(([, value]) => value !== undefined),
    );
    void props.onEdit$(`The limits of ${label}`, {
      only: Object.keys(kept).length ? kept : undefined,
    });
  });
  const words = [
    ["allows", "Allows", "what?", item.allows],
    ["cost", "Costs", "nothing said", item.cost],
    ["limits", "Stops at", "nothing said", item.limits],
    ["except", "Except", "nothing said", item.except],
  ] as const;
  return (
    <div class="story-law">
      <dl class="story-law__words">
        {words.map(([key, lead, ask, text]) => (
          <div key={key}>
            <dt>{lead}</dt>
            <dd>
              <Word
                label={`${lead}, in words`}
                ask={ask}
                text={text}
                long
                disabled={readOnly}
                onSet$={(_, value) =>
                  props.onEdit$(`${lead}, in ${label}`, {
                    [key]: value || undefined,
                  })
                }
              />
            </dd>
          </div>
        ))}
      </dl>
      <p class="story-said story-law__exact">
        <span
          class="story-law__lead"
          title="These can be checked exactly against the happenings filed under it"
        >
          Checked exactly:
        </span>{" "}
        {only?.who ? "only by" : "by"}{" "}
        <Word
          label="Only these people, or members of these groups"
          ask="anyone"
          pick="person"
          many
          chosen={only?.who}
          text={sayIds(only?.who)}
          disabled={readOnly}
          onSet$={(ids) => limit({ who: ids.length ? ids : undefined })}
        />
        , {only?.where ? "only at" : "at"}{" "}
        <Word
          label="Only in these places"
          ask="any place"
          pick="place"
          many
          chosen={only?.where}
          text={sayIds(only?.where)}
          disabled={readOnly}
          onSet$={(ids) => limit({ where: ids.length ? ids : undefined })}
        />
        ,{" "}
        <Word
          label="The hours it holds"
          ask="at any hour"
          measure="hours"
          text={sayHours(only?.hours)}
          disabled={readOnly}
          onSet$={(_, text) => limit({ hours: readHours(text) })}
        />
        ,{" "}
        <Word
          label="How often it may happen"
          ask="as often as they like"
          measure="times"
          text={sayTimes(only?.times)}
          disabled={readOnly}
          onSet$={(_, text) => limit({ times: readCount(text) })}
        />
        ,{" "}
        <Word
          label="How many people must be looking on"
          ask="seen or not"
          measure="people"
          text={sayOnlookers(only?.witnesses)}
          disabled={readOnly}
          onSet$={(_, text) => limit({ witnesses: readCount(text) })}
        />
        .
      </p>
    </div>
  );
});
