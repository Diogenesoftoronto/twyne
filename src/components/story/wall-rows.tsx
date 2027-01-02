import { component$, Slot, useContext, type JSXOutput } from "@qwik.dev/core";
import { fallsWith } from "../../utils/story/causes";
import type { Learning } from "../../utils/story/knowledge";
import { brokenIn } from "../../utils/story/laws";
import {
  labelOf,
  nameOf,
  peopleOf,
  sayList,
  sayScene,
  type PlacedTelling,
  type Story,
} from "../../utils/story/model";
import type { StoryQuery } from "../../utils/story/queries";
import { suspicionOf, verdictOn } from "../../utils/story/suspicion";
import { sayWhen } from "../../utils/story/time";
import type { StoryItem } from "../../utils/story/types";
import {
  cascade,
  clockPeople,
  knowRows,
  lawRows,
  nameRows,
  stepsOf,
  tagSpot,
  threadRows,
  type KnowMark,
} from "../../utils/story/wall";
import { Icon } from "../ui/icon";
import { HowMark, KindSort, sayHow, some } from "./parts";
import {
  bookOf,
  clockOf,
  initialsOf,
  litItems,
  readerPlace,
  shapeOf,
  shown,
  TAGS,
  WallContext,
  windowOf,
  type WallState,
} from "./wall-state";

const worst = (queries: readonly StoryQuery[]): StoryQuery | undefined =>
  [...queries].sort((a, b) => b.weight - a.weight)[0];

/** The word for what is wrong, set on the line where it is wrong. */
const Tag = (
  query: StoryQuery | undefined,
  x: number,
  side: "after" | "before" | "end",
) =>
  query && (
    <em
      class={`wall-tag is-${side}`}
      style={side === "end" ? undefined : { left: `${x}px` }}
      title={query.why}
    >
      {TAGS[query.kind]}
    </em>
  );

/** The same word, wherever these marks leave it room. */
const FitTag = (
  query: StoryQuery | undefined,
  marks: readonly number[],
  width: number,
) => {
  const spot = query && tagSpot(marks, TAGS[query.kind].length * 6 + 10, width);
  return spot ? Tag(query, spot.x, spot.side) : null;
};

const ToldMark = (t: PlacedTelling, x: number, title: string) => (
  <span
    key={t.telling.id}
    class="wall-told"
    data-tell={t.telling.id}
    title={title}
    style={{ transform: `translateX(${x}px)` }}
  >
    <HowMark how={t.telling.how} />
  </span>
);

interface RowProps {
  id: string;
  pick: string;
  top: number;
  height: number;
  say: string;
  label: JSXOutput;
  children: JSXOutput;
  class?: string;
  /** The height of the line itself, when something is set below it. */
  head?: number;
  below?: JSXOutput;
}
const Row = (wall: WallState, lit: boolean, props: RowProps) => (
  <div
    key={props.id}
    id={`wall-row-${props.id}`}
    role="option"
    aria-selected={wall.pick === props.pick}
    aria-label={props.say}
    class={[
      "wall-row",
      lit ? "is-lit" : "",
      wall.pick === props.pick ? "is-picked" : "",
      props.class ?? "",
    ]}
    data-pick={props.pick}
    data-lit={props.pick}
    style={{
      top: `${props.top}px`,
      height: `${props.height}px`,
      ...(props.head ? { "--head": `${props.head}px` } : {}),
    }}
  >
    <span class="wall-row__label">{props.label}</span>
    <div class="wall-row__track">{props.children}</div>
    {props.below}
  </div>
);

/** What the reader has not come to yet lies under tracing paper. */
const Veil = (wall: WallState, story: Story) => {
  if (wall.reader === null) return null;
  const x = bookOf(wall, story).x(readerPlace(wall, story));
  return (
    <div class="wall-veil" style={{ left: `${x}px` }} aria-hidden="true" />
  );
};

const activeRow = (wall: WallState, prefix = "item") =>
  wall.lit?.startsWith(`${prefix}:`)
    ? `wall-row-${wall.lit.slice(prefix.length + 1)}`
    : undefined;

/* ── Threads ───────────────────────────────────────────────────────────── */

/**
 * Set as the contents page of a book: a name, leaders running on, and the
 * place where it comes out. A thread nobody pays runs on into nothing.
 */
export const ThreadRows = component$(() => {
  const wall = useContext(WallContext);
  const now = shown(wall);
  if (!now || wall.width < 40) return null;
  const { story, queries } = now;
  const { rows } = threadRows(story, queries);
  const book = bookOf(wall, story);
  const { row } = shapeOf(wall.narrow);
  const { tops, total, first, last } = windowOf(
    rows.map(() => row),
    wall,
  );
  const lit = litItems(wall, queries);
  if (!rows.length)
    return (
      <Nothing>
        A thread starts with a clue, a lie, or something the text only hints at.
        File one in the manuscript, or set it in the line below.
      </Nothing>
    );
  return (
    <div
      class="wall-rows"
      role="listbox"
      tabIndex={0}
      aria-label="Threads, the loose ones first"
      aria-activedescendant={activeRow(wall)}
      data-group="rows"
      style={{ height: `${total}px` }}
    >
      {some(
        rows.slice(first, last).map((r, i) => {
          const { item, marks, loose } = r;
          const x0 = loose === "start" ? 0 : book.x(r.from);
          const x1 = loose === "end" ? wall.width : book.x(r.to);
          const query = worst(r.queries);
          return Row(wall, lit.has(item.id), {
            id: item.id,
            pick: `item:${item.id}`,
            top: tops[first + i],
            height: row,
            say: `${item.label}. ${marks
              .map(
                (t) =>
                  `${sayScene(story, t.scene)} ${sayHow(item.kind, t.telling.how)}`,
              )
              .join("; ")}${query ? `. ${query.say}` : ""}`,
            label: (
              <>
                <KindSort kind={item.kind} />
                <b title={item.label}>{item.label}</b>
              </>
            ),
            children: (
              <>
                <i
                  class={["wall-leader", loose ? `is-loose-${loose}` : ""]}
                  style={{
                    left: `${x0}px`,
                    width: `${Math.max(0, x1 - x0)}px`,
                  }}
                />
                {some(
                  marks.map((t) =>
                    ToldMark(
                      t,
                      book.x(t.at),
                      `${sayScene(story, t.scene)} ${sayHow(item.kind, t.telling.how)}`,
                    ),
                  ),
                )}
                {loose === "start"
                  ? Tag(query, 0, "after")
                  : loose === "end"
                    ? Tag(query, 0, "end")
                    : FitTag(
                        query,
                        marks.map((t) => book.x(t.at)),
                        wall.width,
                      )}
              </>
            ),
          });
        }),
      )}
      <div class="wall-over">{Veil(wall, story)}</div>
    </div>
  );
});

/* ── Who knows ─────────────────────────────────────────────────────────── */

const HOLDS: Record<Learning["by"] | "acts" | "reader", string> = {
  did: "did it",
  saw: "saw it",
  sees: "sees it",
  told: "is told",
  "works out": "works it out",
  "lied to": "is lied to",
  said: "says so",
  acts: "acts on it",
  reader: "learns of it",
};

/** People as they are set on the wall: two letters, and the name to press. */
export const CastLine = component$<{ many?: boolean }>(({ many }) => {
  const wall = useContext(WallContext);
  const now = shown(wall);
  if (!now) return null;
  const { story } = now;
  const letters = initialsOf(story);
  const people = peopleOf(story);
  if (people.length < 2) return null;
  const chosen = many
    ? (wall.people ?? clockPeople(story, now.queries, wall.narrow ? 4 : 6))
    : wall.person
      ? [wall.person]
      : [];
  const drawn = new Set(chosen);
  // A whole village would fill the wall: those who matter first, the rest on asking.
  const most = wall.narrow ? 6 : 12;
  const first = new Set(
    [...chosen, ...clockPeople(story, now.queries, most)].slice(0, most),
  );
  const listed =
    wall.everybody || people.length <= most + 2
      ? people
      : people.filter((p) => first.has(p.id));
  return (
    <div
      class="wall-cast"
      role="group"
      aria-label={
        many ? "Whom the clock is drawn for" : "Whose knowledge to follow"
      }
    >
      {some(
        listed.map(({ id, name }) => (
          <button
            key={id}
            type="button"
            class="wall-cast__one"
            data-lit={`who:${id}`}
            aria-pressed={drawn.has(id)}
            title={
              many
                ? drawn.has(id)
                  ? `Leave ${name} out`
                  : `Draw ${name} too`
                : drawn.has(id)
                  ? "Everybody again"
                  : `Only what ${name} comes to know`
            }
            onClick$={() => {
              if (!many) wall.person = wall.person === id ? null : id;
              else
                wall.people = chosen.includes(id)
                  ? chosen.filter((x) => x !== id)
                  : [...chosen, id];
            }}
          >
            <i aria-hidden="true">{letters.get(id)}</i>
            {name}
          </button>
        )),
      )}
      {listed.length < people.length && (
        <button
          type="button"
          class="wall-cast__one is-rest"
          onClick$={() => {
            wall.everybody = true;
          }}
        >
          {people.length - listed.length} more
        </button>
      )}
    </div>
  );
});

export const KnowRows = component$(() => {
  const wall = useContext(WallContext);
  const now = shown(wall);
  if (!now || wall.width < 40) return null;
  const { story, queries } = now;
  const rows = knowRows(story, queries, wall.person ?? undefined);
  const book = bookOf(wall, story);
  const { row } = shapeOf(wall.narrow);
  const { tops, total, first, last } = windowOf(
    rows.map(() => row),
    wall,
  );
  const lit = litItems(wall, queries);
  const letters = initialsOf(story);
  if (!rows.length)
    return (
      <Nothing>
        Say who took part in a happening, who saw it, or who is told in a
        passage, and this shows where everybody comes to know it.
      </Nothing>
    );
  return (
    <div
      class="wall-rows"
      role="listbox"
      tabIndex={0}
      aria-label="What is known, and by whom"
      aria-activedescendant={activeRow(wall)}
      data-group="rows"
      style={{ height: `${total}px` }}
    >
      {some(
        rows.slice(first, last).map((r, i) => {
          const { item } = r;
          const query = worst(r.queries);
          // Letters that would lie on each other stand side by side.
          let edge = 10;
          const placed = r.marks.map((mark) => {
            const x = Math.max(book.x(mark.at), edge);
            edge = x + 21;
            return { mark, x };
          });
          const over = edge - 10 - wall.width;
          if (over > 0)
            for (
              let k = placed.length - 1, limit = wall.width - 10;
              k >= 0;
              k--
            ) {
              placed[k].x = Math.min(placed[k].x, limit);
              limit = placed[k].x - 21;
            }
          const holders = placed.filter(
            ({ mark }) =>
              mark.person && mark.by !== "acts" && mark.by !== "lied to",
          );
          const sayMark = (m: KnowMark) =>
            `${m.person ? nameOf(story, m.person) : "The reader"} ${HOLDS[m.by]}${
              m.telling ? `, in ${sayScene(story, m.telling.scene)}` : ""
            }`;
          return Row(wall, lit.has(item.id), {
            id: item.id,
            pick: `item:${item.id}`,
            top: tops[first + i],
            height: row,
            say: `${item.label}. ${r.marks.map(sayMark).join("; ")}${query ? `. ${query.say}` : ""}`,
            label: (
              <>
                <KindSort kind={item.kind} />
                <b title={item.label}>{item.label}</b>
              </>
            ),
            children: (
              <>
                {/* It thickens with everybody who comes to know it. */}
                {some(
                  holders.map(({ x }, k) => (
                    <i
                      key={k}
                      class="wall-spread"
                      style={{
                        left: `${x}px`,
                        width: `${Math.max(0, (holders[k + 1]?.x ?? wall.width) - x)}px`,
                        height: `${Math.min(14, 1 + k * 2)}px`,
                      }}
                    />
                  )),
                )}
                {some(
                  placed.map(({ mark, x }, k) => (
                    <span
                      key={`${mark.person}-${mark.by}-${k}`}
                      class={[
                        "wall-who",
                        mark.person === null
                          ? "is-reader"
                          : `is-${mark.by.replace(" ", "-")}`,
                        mark.early ? "is-early" : "",
                      ]}
                      data-tell={mark.telling?.telling.id}
                      title={sayMark(mark)}
                      style={{ transform: `translateX(${x}px)` }}
                    >
                      {mark.person === null ? (
                        <Icon name="eye" size={13} />
                      ) : (
                        letters.get(mark.person)
                      )}
                    </span>
                  )),
                )}
                {FitTag(
                  query,
                  placed.map((p) => p.x + 6),
                  wall.width,
                )}
              </>
            ),
          });
        }),
      )}
      <div class="wall-over">{Veil(wall, story)}</div>
    </div>
  );
});

/* ── Suspicion ─────────────────────────────────────────────────────────── */

export const SuspicionRows = component$(() => {
  const wall = useContext(WallContext);
  const now = shown(wall);
  if (!now || wall.width < 40) return null;
  const { story, queries } = now;
  const book = bookOf(wall, story);
  const { row } = shapeOf(wall.narrow);
  const questions = story.file.questions;
  if (!questions.length)
    return (
      <Nothing>
        Ask what the reader should be wondering, and who it might have been.
        Then every clue can say whom it points to, and whom it lets off.
      </Nothing>
    );
  const heights = questions.map((q) => 40 + (row + 4) * q.answers.length + 14);
  const sum = (list: number[]) => list.reduce((n, height) => n + height, 0);
  return (
    <div
      class="wall-rows"
      role="listbox"
      tabIndex={0}
      aria-label="What the reader can suspect"
      aria-activedescendant={
        activeRow(wall, "question") ?? activeRow(wall, "answer")
      }
      data-group="rows"
      style={{ height: `${sum(heights)}px` }}
    >
      {some(
        questions.map((question, nth) => {
          const suspicion = suspicionOf(story, question);
          const verdict = verdictOn(story, suspicion);
          const query = worst(
            queries.filter((q) => q.question === question.id && !q.meant),
          );
          const revealAt =
            suspicion.reveal === null ? null : book.x(suspicion.reveal);
          const place =
            wall.reader === null ? suspicion.end - 1 : readerPlace(wall, story);
          return (
            <div
              key={question.id}
              class="wall-question"
              style={{ top: `${sum(heights.slice(0, nth))}px` }}
            >
              <div
                id={`wall-row-${question.id}`}
                role="option"
                aria-selected={wall.pick === `question:${question.id}`}
                aria-label={`${question.text} ${query?.say ?? (verdict.kind === "fair" ? "Fairly settled" : "Not enough is filed to say")}`}
                class={[
                  "wall-question__head",
                  wall.pick === `question:${question.id}` ? "is-picked" : "",
                  wall.lit === `question:${question.id}` ? "is-lit" : "",
                ]}
                data-pick={`question:${question.id}`}
                data-lit={`question:${question.id}`}
              >
                <KindSort kind="question" />
                <b>{question.text}</b>
                <em class={query ? "wall-tag" : "wall-note"}>
                  {query
                    ? TAGS[query.kind]
                    : verdict.kind === "fair"
                      ? "a careful reader can get there"
                      : verdict.kind === "no truth"
                        ? "the true answer is not filed"
                        : "nothing filed bears on it yet"}
                </em>
              </div>
              {some(
                suspicion.tracks.map((track, i) => {
                  const key = `answer:${question.id}/${track.answer.id}`;
                  const here = stepsOf(track, suspicion.end).find(
                    (s) => place >= s.from && place < s.to,
                  );
                  const points = here?.points ?? 0;
                  return (
                    <div
                      key={track.answer.id}
                      id={`wall-row-${question.id}/${track.answer.id}`}
                      role="option"
                      aria-selected={false}
                      aria-label={`${track.answer.text}${track.true ? ", the true answer" : ""}: ${
                        here?.stands === false
                          ? "ruled out"
                          : points
                            ? `${points} ${points > 1 ? "things point" : "thing points"} there`
                            : "nothing points there"
                      }`}
                      class={[
                        "wall-row is-answer",
                        track.true ? "is-true" : "",
                        wall.lit === key ? "is-lit" : "",
                      ]}
                      data-pick={`question:${question.id}`}
                      data-lit={key}
                      style={{
                        top: `${40 + i * (row + 4)}px`,
                        height: `${row + 4}px`,
                      }}
                    >
                      <span class="wall-row__label">
                        <b title={track.answer.text}>{track.answer.text}</b>
                        <small>
                          {here?.stands === false
                            ? "ruled out"
                            : points
                              ? points > 1
                                ? `${points} point there`
                                : "one points there"
                              : "stands"}
                        </small>
                      </span>
                      <div class="wall-row__track">
                        {some(
                          stepsOf(track, suspicion.end).map((step) => {
                            const x0 = book.x(step.from);
                            return (
                              <i
                                key={step.from}
                                class={[
                                  "wall-doubt",
                                  step.stands ? "" : "is-out",
                                ]}
                                style={{
                                  left: `${x0}px`,
                                  width: `${Math.max(1, book.x(step.to) - x0)}px`,
                                  height: step.stands
                                    ? `${Math.min(24, 2 + step.points * 5)}px`
                                    : undefined,
                                }}
                              />
                            );
                          }),
                        )}
                        {track.weights
                          .filter((w) => w.from < suspicion.end)
                          .map((w, k) => (
                            <span
                              key={k}
                              class={[
                                "wall-weight",
                                w.way === "for" ? "is-for" : "is-against",
                              ]}
                              data-pick={
                                story.items.has(w.source)
                                  ? `item:${w.source}`
                                  : undefined
                              }
                              data-tell={w.telling?.telling.id}
                              title={`${
                                story.items.has(w.source)
                                  ? labelOf(story, w.source)
                                  : sayScene(
                                      story,
                                      story.scenes.findIndex(
                                        (s) => s.key === w.source,
                                      ),
                                    )
                              }: ${w.way === "for" ? "points to" : "rules out"} ${track.answer.text}`}
                              style={{
                                transform: `translateX(${book.x(w.from)}px)`,
                              }}
                            >
                              {w.way === "for" ? "+" : "×"}
                            </span>
                          ))}
                      </div>
                    </div>
                  );
                }),
              )}
              {revealAt !== null && (
                <div class="wall-over" style={{ top: "34px" }}>
                  <span
                    class="wall-reveal"
                    style={{
                      left: `${revealAt}px`,
                      height: `${(row + 4) * question.answers.length + 6}px`,
                    }}
                    title={`The answer comes out in ${sayScene(
                      story,
                      story.scenes.findIndex(
                        (s) =>
                          suspicion.reveal! >= s.start &&
                          suspicion.reveal! < s.start + s.words,
                      ),
                    )}`}
                  >
                    <i class={revealAt > wall.width - 90 ? "is-left" : ""}>
                      the answer
                    </i>
                  </span>
                </div>
              )}
            </div>
          );
        }),
      )}
      <div class="wall-over">{Veil(wall, story)}</div>
    </div>
  );
});

/* ── Because, therefore ────────────────────────────────────────────────── */

/** A staircase down the clock: each happening under what brought it about. */
export const CauseRows = component$(() => {
  const wall = useContext(WallContext);
  const now = shown(wall);
  if (!now || wall.width < 40) return null;
  const { story, base, queries } = now;
  const rows = cascade(story);
  const clock = clockOf(wall, base);
  const { row } = shapeOf(wall.narrow);
  const { tops, total, first, last } = windowOf(
    rows.map(() => row),
    wall,
  );
  const lit = litItems(wall, queries);
  const day1 = story.file.day1;
  if (!rows.length)
    return (
      <Nothing>
        Set down what happened, one line at a time. Each happening can say what
        brought it about, and this shows what would fall without it.
      </Nothing>
    );
  const xOf = (id: string) => clock.mark(story.times.get(id)!)?.x ?? null;
  const at = new Map(
    rows.map((r, i) => [r.id, { y: tops[i] + row / 2, x: xOf(r.id) }]),
  );
  const pick = wall.pick?.startsWith("item:") ? wall.pick.slice(5) : undefined;
  const falls = new Map(
    pick && story.items.has(pick)
      ? fallsWith(story, pick).map((f) => [f.id, f.how])
      : [],
  );
  const elbow = (from: string, to: string) => {
    const a = at.get(from);
    const b = at.get(to);
    if (!a || !b) return "";
    const x0 = a.x ?? 6;
    const x1 = b.x ?? 6;
    return `M${x0} ${a.y + (b.y > a.y ? 6 : -6)}V${b.y}H${x1 > x0 ? x1 - 7 : x1 + 7}`;
  };
  const asked = new Map(
    queries.flatMap((q) =>
      q.lens === "causes" && !q.meant && q.kind !== "times"
        ? q.items.map((id) => [id, q])
        : [],
    ),
  );
  const chain = pick
    ? rows.filter(
        (r) => falls.has(r.id) && (r.via === pick || falls.has(r.via ?? "")),
      )
    : [];
  return (
    <div
      class="wall-rows"
      role="listbox"
      tabIndex={0}
      aria-label="What brought what about"
      aria-activedescendant={activeRow(wall)}
      data-group="rows"
      style={{ height: `${total}px` }}
    >
      <div class="wall-over is-under">
        <svg
          class="wall-elbows"
          width={wall.width}
          height={total}
          aria-hidden="true"
        >
          <path
            d={rows.map((r) => (r.via ? elbow(r.via, r.id) : "")).join("")}
          />
          <path
            class="is-also"
            d={rows.flatMap((r) => r.also.map((c) => elbow(c, r.id))).join("")}
          />
          <path
            class="is-lit"
            d={chain.map((r) => elbow(r.via!, r.id)).join("")}
          />
        </svg>
      </div>
      {rows.slice(first, last).map((r, i) => {
        const item = story.items.get(r.id)!;
        const x = at.get(r.id)!.x;
        const px = x ?? 6;
        const fall = falls.get(r.id);
        const query = asked.get(r.id);
        const left = px > wall.width - 40 - item.label.length * 6.6;
        const causes = [...(r.via ? [r.via] : []), ...r.also];
        const when = sayWhen(item.when, day1);
        return Row(wall, lit.has(item.id), {
          id: item.id,
          pick: `item:${item.id}`,
          top: tops[first + i],
          height: row,
          class: fall ? `is-${fall}` : "",
          say: `${item.label}${when ? `, ${when}` : ""}. ${
            causes.length
              ? `Because ${sayList(causes.map((c) => labelOf(story, c)))}`
              : item.chance
                ? "It simply happens"
                : "No cause filed"
          }${fall === "falls" ? ". Falls without the one picked" : fall ? ". Stands on less without the one picked" : ""}`,
          label: (
            <span class="wall-row__when">
              {when || "no time yet"}
              {fall && (
                <small>{fall === "falls" ? "falls" : "stands on less"}</small>
              )}
            </span>
          ),
          children: (
            <span
              class={[
                "wall-step",
                left ? "is-left" : "",
                item.chance ? "is-chance" : "",
              ]}
              style={{ transform: `translateX(${px}px)` }}
            >
              <i class="wall-mark__dot" />
              <span>
                {item.label}
                {query && <em class="wall-tag">{TAGS[query.kind]}</em>}
              </span>
            </span>
          ),
        });
      })}
    </div>
  );
});

/* ── Laws ──────────────────────────────────────────────────────────────── */

const LAW_LINE = 19;
const lawWords = (law: StoryItem): [lead: string, text: string][] =>
  (
    [
      ["Allows", law.allows],
      ["Costs", law.cost],
      ["Stops at", law.limits],
      ["Except", law.except],
    ] as const
  ).flatMap(([lead, text]) =>
    text?.trim() ? [[lead, text.trim().replace(/[.;,\s]+$/, "")]] : [],
  );

/** How tall each law stands: its name, and the lines its words take. */
export function lawHeights(
  wall: WallState,
  laws: readonly StoryItem[],
): number[] {
  const { row } = shapeOf(wall.narrow);
  return laws.map((law) => {
    const { length } = lawWords(law)
      .map((x) => x.join(" "))
      .join(" ");
    const lines = Math.min(
      wall.narrow ? 3 : 2,
      Math.ceil((length * 6.4) / wall.width),
    );
    return lines ? row + lines * LAW_LINE + 8 : row;
  });
}

export const LawRows = component$(() => {
  const wall = useContext(WallContext);
  const now = shown(wall);
  if (!now || wall.width < 40) return null;
  const { story, queries } = now;
  const rows = lawRows(story, queries);
  const book = bookOf(wall, story);
  const { row } = shapeOf(wall.narrow);
  const heights = lawHeights(
    wall,
    rows.map((r) => r.law),
  );
  const { tops, total, first, last } = windowOf(heights, wall);
  const lit = litItems(wall, queries);
  if (!rows.length)
    return (
      <Nothing>
        A law is anything the world keeps to: a tide, a spell and its price, the
        entail on a house, how the police must take a statement. Give it limits
        and the happenings under it are checked against them.
      </Nothing>
    );
  return (
    <div
      class="wall-rows"
      role="listbox"
      tabIndex={0}
      aria-label="Laws, where they are told and where they are leaned on"
      aria-activedescendant={activeRow(wall)}
      data-group="rows"
      style={{ height: `${total}px` }}
    >
      {some(
        rows.slice(first, last).map((r, i) => {
          const query = worst(r.queries);
          const height = heights[first + i];
          const uses = r.uses.filter((use) => use.telling);
          const own = r.told.map((t) => ({
            key: t.telling.id,
            x: book.x(t.at),
            how: t.telling.how,
            tell: t.telling.id,
            say: `${sayScene(story, t.scene)} ${sayHow("law", t.telling.how)}`,
          }));
          const under = uses.map((use) => ({
            key: `use-${use.id}`,
            x: book.x(use.telling!.at),
            how: brokenIn(use).length ? ("breaks" as const) : ("uses" as const),
            tell: use.telling!.telling.id,
            say: `${labelOf(story, use.id)}: ${
              use.excused
                ? "an exception you allow"
                : brokenIn(use).length
                  ? "goes against it"
                  : "keeps to it"
            }`,
          }));
          const marks = [...own, ...under].sort((a, b) => a.x - b.x);
          const end = marks[marks.length - 1]?.x ?? 0;
          return Row(wall, lit.has(r.law.id), {
            id: r.law.id,
            pick: `item:${r.law.id}`,
            top: tops[first + i],
            height,
            head: row,
            below:
              height > row ? (
                <p
                  class="wall-law"
                  style={{
                    WebkitLineClamp: Math.floor((height - row) / LAW_LINE),
                  }}
                >
                  {lawWords(r.law).map(([lead, text]) => (
                    <span key={lead}>
                      <i>{lead}</i> {text}.{" "}
                    </span>
                  ))}
                </p>
              ) : null,
            say: `${r.law.label}. ${marks.map((m) => m.say).join("; ")}${query ? `. ${query.say}` : ""}`,
            label: (
              <>
                <KindSort kind="law" />
                <b title={r.law.label}>{r.law.label}</b>
              </>
            ),
            children: (
              <>
                {marks.length > 1 && (
                  <i
                    class="wall-leader is-solid"
                    style={{
                      left: `${marks[0].x}px`,
                      width: `${end - marks[0].x}px`,
                    }}
                  />
                )}
                {some(
                  marks.map((m) => (
                    <span
                      key={m.key}
                      class={[
                        "wall-told",
                        m.how === "breaks" ? "is-broken" : "",
                      ]}
                      data-tell={m.tell}
                      title={m.say}
                      style={{ transform: `translateX(${m.x}px)` }}
                    >
                      <HowMark how={m.how} />
                    </span>
                  )),
                )}
                {marks.length ? (
                  FitTag(
                    query,
                    marks.map((m) => m.x),
                    wall.width,
                  )
                ) : (
                  <em class="wall-note is-after" style={{ left: "0px" }}>
                    not told anywhere yet
                  </em>
                )}
              </>
            ),
          });
        }),
      )}
      <div class="wall-over">{Veil(wall, story)}</div>
    </div>
  );
});

/* ── People, places and things ─────────────────────────────────────────── */

const NAME_SORT = { person: "user", place: "map-point", thing: "key" } as const;

export const PeopleRows = component$(() => {
  const wall = useContext(WallContext);
  const now = shown(wall);
  if (!now || wall.width < 40) return null;
  const { story, queries } = now;
  const rows = nameRows(story, queries);
  const book = bookOf(wall, story);
  const { row } = shapeOf(wall.narrow);
  const { tops, total, first, last } = windowOf(
    rows.map(() => row),
    wall,
  );
  if (!rows.length)
    return (
      <Nothing>
        Nobody is on the list yet. Set a name in the line below, or ink one of
        those found in your text.
      </Nothing>
    );
  const middle = wall.narrow ? 12 : row / 2;
  return (
    <div
      class="wall-rows"
      role="listbox"
      tabIndex={0}
      aria-label="People, places and things"
      aria-activedescendant={activeRow(wall, "name")}
      data-group="rows"
      style={{ height: `${total}px` }}
    >
      {some(
        rows.slice(first, last).map((r, i) => {
          const { name, scenes, facts } = r;
          const query = worst(r.queries);
          let there = "";
          let spoken = "";
          book.cells.forEach((cell) => {
            const x0 = cell.x0 + 0.5;
            const x1 = Math.max(x0 + 1, cell.x1 - 1);
            if (scenes[cell.scene] === 2)
              there += `M${x0} ${middle - 3}H${x1}V${middle + 3}H${x0}Z`;
            else if (scenes[cell.scene] === 1)
              spoken += `M${x0} ${middle + 0.5}H${x1}`;
          });
          const count = scenes.filter((s) => s === 2).length;
          return Row(wall, wall.lit === `name:${name.id}`, {
            id: name.id,
            pick: `name:${name.id}`,
            top: tops[first + i],
            height: row,
            say: `${name.name}, a ${name.kind}. ${
              count
                ? `In ${count} of ${scenes.length} scenes`
                : "In no scene yet"
            }, named ${r.times} times${facts.length ? `; ${facts.length} facts` : ""}${query ? `. ${query.say}` : ""}`,
            label: (
              <>
                <Icon name={NAME_SORT[name.kind]} size={13} />
                <b title={name.note || name.name}>{name.name}</b>
              </>
            ),
            children: (
              <>
                <svg
                  width={wall.width}
                  height={wall.narrow ? 24 : row}
                  aria-hidden="true"
                >
                  <path class="wall-there" d={there} />
                  <path class="wall-spoken" d={spoken} />
                </svg>
                {some(
                  facts.flatMap((fact) =>
                    (story.tellings.get(fact.id) ?? [])
                      .filter((t) => !t.lost)
                      .map((t) => (
                        <span
                          key={t.telling.id}
                          class="wall-told is-fact"
                          data-pick={`item:${fact.id}`}
                          data-tell={t.telling.id}
                          title={fact.label}
                          style={{ transform: `translateX(${book.x(t.at)}px)` }}
                        >
                          =
                        </span>
                      )),
                  ),
                )}
                {Tag(query, 0, "end")}
              </>
            ),
          });
        }),
      )}
      <div class="wall-over">{Veil(wall, story)}</div>
    </div>
  );
});

const Nothing = component$(() => (
  <p class="wall-nothing">
    <Slot />
  </p>
));
