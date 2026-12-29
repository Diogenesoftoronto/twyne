import { component$, useContext } from "@qwik.dev/core";
import {
  nameOf,
  sayList,
  sayScene,
  toldIn,
  type Story,
} from "../../utils/story/model";
import type { ClockScale } from "../../utils/story/scale";
import { sayClock, sayDay, sayWhen, dayOf } from "../../utils/story/time";
import {
  carriedIn,
  queriesByItem,
  reachOf,
  setFlags,
} from "../../utils/story/wall";
import { HowMark, sayHow, some } from "./parts";
import { shorten } from "./passage";
import { storyDesk } from "./story-desk";
import {
  bookOf,
  askLine,
  byClock,
  clockOf,
  clockPlace,
  LANE,
  litItems,
  readerPlace,
  sceneId,
  shapeOf,
  shown,
  WallContext,
} from "./wall-state";

/** Roughly how wide a label is in the wall's small type. */
const wideOf = (label: string) => Math.min(176, 14 + label.length * 5.9);

/** The minute a filed thing hangs from on the clock, if it has one. */
function hourOf(story: Story, clock: ClockScale, id: string): number | null {
  const item = story.items.get(id);
  if (!item) return null;
  const source =
    item.kind === "clue"
      ? item.from
      : item.kind === "fact" || item.kind === "law"
        ? undefined
        : id;
  const time = source ? story.times.get(source) : undefined;
  return (time && clock.mark(time)?.x) ?? null;
}

/**
 * The head of the sheet: what happened, by the clock, and how it is told, by
 * the book, with a hairline from every hour to each passage that tells it.
 * Whichever one the rows go by lies next to them.
 */
export const WallRulers = component$(() => {
  const wall = useContext(WallContext);
  const now = shown(wall);
  if (!now || wall.width < 40) return null;
  const { base, story, queries, table, tried } = now;
  const clock = clockOf(wall, base);
  const bare = clock.bands.length === 0;
  const shape = {
    ...shapeOf(wall.narrow),
    ...(bare ? { clock: 44, line: 34, loom: 24 } : {}),
  };
  const turned = byClock(wall.lens);
  const clockTop = turned ? shape.book + shape.loom : 0;
  const bookTop = turned ? 0 : shape.clock + shape.loom;
  const book = bookOf(wall, story);
  const day1 = story.file.day1;
  const lit = litItems(wall, queries);
  const loud = queriesByItem(queries);
  const { width } = wall;

  /* ── The clock ─────────────────────────────────────────────────────── */
  const marks = story.order.flatMap((id) => {
    const mark = clock.mark(story.times.get(id)!);
    return mark ? [{ id, item: story.items.get(id)!, ...mark }] : [];
  });
  const flags = setFlags(
    marks.map((m) => ({
      x: m.x,
      wide: wideOf(m.item.label),
      rank: lit.has(m.id)
        ? 9
        : (loud.get(m.id)?.length ? 2 : 0) + (m.item.causes?.length ? 1 : 0),
    })),
    shape.lanes,
    width,
  );
  const reach = reachOf(
    marks.map((m) => m.x),
    11,
  );
  const crowded =
    reach.filter((r) => r.left + r.right < 9).length > marks.length / 2;
  const line = shape.line;
  const ghosts = tried
    ? marks.flatMap((m) => {
        const filed = base.times.get(m.id);
        const was = filed ? clock.mark(filed) : null;
        return was && Math.abs(was.x - m.x) > 1
          ? [{ id: m.id, from: was.x, to: m.x }]
          : [];
      })
    : [];
  const lineFor = (id: string) => {
    const x = hourOf(story, clock, id);
    if (x === null) return "";
    const y0 = turned ? clockTop + line : line;
    return toldIn(story, id)
      .map((t) => {
        const to = book.x(t.at);
        return turned
          ? `M${to.toFixed(1)} ${shape.cells + 16}L${x.toFixed(1)} ${y0 - 5}`
          : `M${x.toFixed(1)} ${y0 + 5}L${to.toFixed(1)} ${bookTop + shape.cells}`;
      })
      .join("");
  };
  const faint: string[] = [];
  const drawn: string[] = [];
  for (const id of story.items.keys())
    (lit.has(id) ? drawn : faint).push(lineFor(id));

  /* ── The book ──────────────────────────────────────────────────────── */
  const caret =
    table === storyDesk() ? storyDesk()?.caret().scene?.index : undefined;
  const passages = [...story.tellings.values()].flat().filter((t) => !t.lost);
  const shownPassages = [...lit].flatMap((id) => toldIn(story, id));
  const moved = tried
    ? carriedIn(
        base.scenes.map((s) => s.key),
        story.scenes.map((s) => s.key),
      )
    : new Set<string>();
  const hand = turned
    ? clock.x(clockPlace(wall, story, clock))
    : book.x(readerPlace(wall, story));
  const handAt = turned
    ? clockPlace(wall, story, clock)
    : readerPlace(wall, story);

  return (
    <div
      class={["wall-head", turned ? "is-turned" : ""]}
      style={{ height: `${shape.clock + shape.loom + shape.book}px` }}
    >
      {/* What is not on the clock yet waits beside its name. */}
      <div
        class="wall-title"
        style={{
          transform: `translateY(${clockTop + (wall.narrow ? 0 : line - 21)}px)`,
        }}
      >
        <h2 title="Every happening, in the order the world lived it">
          What happened
        </h2>
        {story.undated.length > 0 && (
          <div class="wall-undated">
            <span title="Drag one onto the clock, or give it a time in its slip">
              no time yet
            </span>
            {some(
              story.undated
                .slice(0, 12)
                .map((id) => (
                  <button
                    key={id}
                    type="button"
                    class={["wall-loose", lit.has(id) ? "is-lit" : ""]}
                    data-pick={`item:${id}`}
                    data-lit={`item:${id}`}
                    data-drag={`hour:${id}`}
                    title={story.items.get(id)!.label}
                    aria-label={`${story.items.get(id)!.label}, no time yet`}
                  />
                )),
            )}
            {story.undated.length > 12 && (
              <span>+{story.undated.length - 12}</span>
            )}
          </div>
        )}
      </div>
      <div
        class="wall-title is-book"
        style={{
          transform: `translateY(${bookTop + (wall.narrow ? 0 : shape.cells - 4)}px)`,
        }}
      >
        <h2 title="Every scene, as wide as it is long, in the order it is read">
          How it is told
        </h2>
      </div>

      <div class="wall-field">
        <svg
          class="wall-loom"
          width={width}
          height={shape.clock + shape.loom + shape.book}
          aria-hidden="true"
        >
          <path class="wall-loom__all" d={faint.join("")} />
          <path class="wall-loom__lit" d={drawn.join("")} />
        </svg>

        <div
          class="wall-clock"
          style={{
            height: `${shape.clock}px`,
            transform: `translateY(${clockTop}px)`,
          }}
        >
          {bare && (
            <button
              type="button"
              class="wall-bare"
              onClick$={() => {
                const first = shown(wall)?.story.undated[0];
                if (first) {
                  wall.pick = `item:${first}`;
                  wall.slip = true;
                } else askLine(wall, "happening", null);
              }}
            >
              {story.undated.length
                ? "Give one of these a time, and the clock begins"
                : "Nothing has an hour yet. File something that happened, and when"}
            </button>
          )}
          <svg
            class="wall-ink"
            width={width}
            height={shape.clock}
            aria-hidden="true"
          >
            <path
              class="wall-ink__line"
              stroke-dasharray={bare ? "2 5" : undefined}
              d={
                bare
                  ? `M0 ${line}H${width}`
                  : clock.bands.map((b) => `M${b.x0} ${line}H${b.x1}`).join("")
              }
            />
            <path
              class="wall-ink__breaks"
              d={clock.bands
                .slice(1)
                .map((b, i) => {
                  const x = (clock.bands[i].x1 + b.x0) / 2;
                  return `M${x - 4} ${line + 5}L${x} ${line - 5}M${x + 1} ${line + 5}L${x + 5} ${line - 5}`;
                })
                .join("")}
            />
            <path
              class="wall-ink__ticks"
              d={clock.bands
                .flatMap((b) =>
                  b.ticks.map((t) => `M${t.x} ${line}v${t.label ? 6 : 4}`),
                )
                .join("")}
            />
            <path
              class="wall-ink__stems"
              d={marks
                .map((m, i) =>
                  flags[i]
                    ? `M${m.x} ${line - 5}V${line - 13 - flags[i]!.lane * LANE}`
                    : "",
                )
                .join("")}
            />
            <path
              class="wall-ink__ghosts"
              d={ghosts
                .map(
                  (g) =>
                    `M${g.from - 4} ${line}a4 4 0 1 0 8 0a4 4 0 1 0 -8 0M${g.from + Math.sign(g.to - g.from) * 6} ${line - 9}Q${(g.from + g.to) / 2} ${line - 20} ${g.to - Math.sign(g.to - g.from) * 5} ${line - 9}`,
                )
                .join("")}
            />
          </svg>
          {some(
            clock.bands.map((band) => {
              const wide = band.x1 - band.x0;
              const label = band.goesOn
                ? ""
                : wide > band.label.length * 6.4
                  ? band.label
                  : wide > band.short.length * 6.2
                    ? band.short
                    : "";
              return (
                <button
                  key={band.id}
                  type="button"
                  class="wall-band"
                  data-band={band.id}
                  aria-pressed={wall.band === band.id}
                  title={`${band.label}. ${wall.band === band.id ? "Close it up again" : "Open it up"}`}
                  aria-label={`${band.label}: ${wall.band === band.id ? "close it up" : "open it up"}`}
                  style={{
                    left: `${band.x0}px`,
                    width: `${wide}px`,
                    top: `${line + 16}px`,
                  }}
                >
                  {label}
                </button>
              );
            }),
          )}
          {some(
            clock.bands.flatMap((band) =>
              band.ticks.flatMap((tick) =>
                tick.label
                  ? [
                      <span
                        key={`${band.id}${tick.at}`}
                        class="wall-tick"
                        style={{
                          // Narrow, the first of them would run off the sheet.
                          left: `${wall.narrow ? Math.max(tick.x, tick.label.length * 2.9 - 12) : tick.x}px`,
                          top: `${line + 6}px`,
                        }}
                        aria-hidden="true"
                      >
                        {tick.label}
                      </span>,
                    ]
                  : [],
              ),
            ),
          )}
          <div
            class={["wall-line", crowded ? "is-crowded" : ""]}
            role="listbox"
            tabIndex={0}
            aria-label="What happened, in order"
            aria-orientation="horizontal"
            aria-activedescendant={
              marks.some((m) => wall.lit === `item:${m.id}`)
                ? `wall-hour-${wall.lit!.slice(5)}`
                : undefined
            }
            data-group="clock"
          >
            {marks.map((m, i) => {
              const flag = flags[i];
              const { item } = m;
              const when = sayWhen(item.when, day1);
              return (
                <div
                  key={m.id}
                  id={`wall-hour-${m.id}`}
                  role="option"
                  aria-selected={wall.pick === `item:${m.id}`}
                  aria-label={`${item.label}. ${sayList([
                    ...(when ? [when] : []),
                    ...(item.where ? [nameOf(story, item.where)] : []),
                  ])}. Told ${toldIn(story, m.id).length} times`}
                  title={[
                    item.label,
                    when,
                    item.where && nameOf(story, item.where),
                  ]
                    .filter(Boolean)
                    .join("\n")}
                  class={[
                    "wall-mark",
                    lit.has(m.id) ? "is-lit" : "",
                    m.vague ? "is-vague" : "",
                    wall.pick === `item:${m.id}` ? "is-picked" : "",
                  ]}
                  data-pick={`item:${m.id}`}
                  data-lit={`item:${m.id}`}
                  data-drag={`hour:${m.id}`}
                  style={{
                    transform: `translate(${m.x}px, ${line - reach[i].lift * 8}px)`,
                  }}
                >
                  <i
                    class="wall-mark__hit"
                    style={{
                      left: `${11 - reach[i].left}px`,
                      right: `${11 - reach[i].right}px`,
                      top: reach[i].lift ? "7px" : "0px",
                      bottom: reach[i].lift ? "7px" : "0px",
                    }}
                  />
                  {m.vague && m.x1 - m.x0 > 12 && (
                    <i
                      class="wall-mark__reach"
                      style={{
                        left: `${m.x0 - m.x}px`,
                        width: `${m.x1 - m.x0}px`,
                      }}
                    />
                  )}
                  <i class="wall-mark__dot" />
                  {flag && (
                    <span
                      class={["wall-mark__label", flag.left ? "is-left" : ""]}
                      style={{
                        // Its row stays put, however high its dot is stacked.
                        top: `${reach[i].lift * 8 - 18 - flag.lane * LANE}px`,
                      }}
                    >
                      {item.label}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div
          class="wall-book"
          style={{
            height: `${shape.book}px`,
            transform: `translateY(${bookTop}px)`,
          }}
        >
          {some(
            book.parts.map((part, i) => {
              const wide = part.x1 - part.x0;
              return (
                <button
                  key={`${part.part}-${i}`}
                  type="button"
                  class="wall-part"
                  data-part={part.part}
                  aria-pressed={wall.part === part.part}
                  title={`${part.title}. ${wall.part === part.part ? "Close it up again" : "Open it up"}`}
                  aria-label={`${part.title}: ${wall.part === part.part ? "close it up" : "open it up"}`}
                  style={{ left: `${part.x0}px`, width: `${wide}px` }}
                >
                  {wide > Math.min(64, part.title.length * 5.6)
                    ? part.title
                    : wide > 12
                      ? part.part + 1
                      : ""}
                </button>
              );
            }),
          )}
          <div
            class="wall-line"
            role="listbox"
            tabIndex={0}
            aria-label="How it is told, scene by scene"
            aria-orientation="horizontal"
            aria-activedescendant={
              wall.lit?.startsWith("scene:")
                ? `wall-scene-${wall.lit.slice(6)}`
                : undefined
            }
            data-group="book"
          >
            {book.cells.map((cell) => {
              const scene = story.scenes[cell.scene];
              const say = sayScene(story, cell.scene);
              const when = sayWhen(scene.note?.when, day1);
              return (
                <div
                  key={scene.key}
                  id={`wall-scene-${sceneId(scene)}`}
                  role="option"
                  aria-selected={wall.pick === `scene:${sceneId(scene)}`}
                  aria-label={`${say}${when ? `. ${when}` : ""}${scene.place ? `, ${nameOf(story, scene.place)}` : ""}${cell.scene === caret ? ". You are writing here" : ""}`}
                  title={[
                    say,
                    [when, scene.place && nameOf(story, scene.place)]
                      .filter(Boolean)
                      .join(", "),
                    `“${shorten(scene.opening, 60)}”`,
                  ]
                    .filter(Boolean)
                    .join("\n")}
                  class={[
                    "wall-scene",
                    wall.lit === `scene:${sceneId(scene)}` ? "is-lit" : "",
                    wall.pick === `scene:${sceneId(scene)}` ? "is-picked" : "",
                    moved.has(story.scenes[cell.scene].key) ? "is-moved" : "",
                    cell.scene === caret ? "is-here" : "",
                  ]}
                  data-pick={`scene:${sceneId(scene)}`}
                  data-lit={`scene:${sceneId(scene)}`}
                  data-drag={`scene:${sceneId(scene)}`}
                  style={{
                    transform: `translateX(${cell.x0}px)`,
                    width: `${Math.max(2, cell.x1 - cell.x0)}px`,
                    top: `${shape.cells}px`,
                  }}
                />
              );
            })}
          </div>
          {wall.gap !== null && (
            <i
              class="wall-gap"
              style={{
                left: `${wall.gap < book.cells.length ? book.cells[wall.gap].x0 : book.width}px`,
                top: `${shape.cells - 6}px`,
              }}
            />
          )}
          <svg
            class="wall-ink"
            width={width}
            height={shape.book}
            aria-hidden="true"
          >
            <path
              class="wall-ink__passages"
              d={passages
                .map((t) => `M${book.x(t.at).toFixed(1)} ${shape.cells + 4}v8`)
                .join("")}
            />
          </svg>
          {shownPassages.map((t) => (
            <span
              key={t.telling.id}
              class="wall-told"
              style={{
                transform: `translate(${book.x(t.at)}px, ${shape.cells + 8}px)`,
              }}
              title={sayHow(
                story.items.get(t.owner)?.kind ?? "clue",
                t.telling.how,
              )}
            >
              <HowMark how={t.telling.how} />
            </span>
          ))}
        </div>

        <div
          class="wall-hand"
          role="slider"
          tabIndex={0}
          data-drag="hand"
          data-group="hand"
          aria-label={
            turned ? "The minute looked at" : "How far the reader has got"
          }
          aria-valuemin={0}
          aria-valuemax={
            turned ? Math.max(0, clock.bands.length - 1) : story.scenes.length
          }
          aria-valuenow={turned ? 0 : book.sceneAt(hand)}
          aria-valuetext={
            turned
              ? `${sayDay(dayOf(handAt), day1)}, ${sayClock(handAt)}`
              : wall.reader === null
                ? "All that is written"
                : sayScene(story, book.sceneAt(hand))
          }
          title={
            turned
              ? "The clock’s hand. Drag it to see who is where at any minute"
              : "The reader’s place. Drag it back to see only what they have been told by then"
          }
          style={{
            transform: `translate(${hand}px, ${(turned ? clockTop + line : bookTop + shape.cells) - 4}px)`,
          }}
        >
          <i />
          {(turned ? wall.minute !== null : wall.reader !== null) && (
            <span class={hand > width - 150 ? "is-left" : ""}>
              {turned
                ? sayClock(handAt)
                : sayScene(story, book.sceneAt(hand - 0.5))}
            </span>
          )}
        </div>
      </div>
    </div>
  );
});
