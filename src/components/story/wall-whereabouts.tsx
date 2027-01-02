import { component$, useContext } from "@qwik.dev/core";
import { nameOf, sayScene, type Story } from "../../utils/story/model";
import { sayClock, sayWhen } from "../../utils/story/time";
import {
  besidePoint,
  clockPeople,
  strandLayout,
  type Box,
  type Knot,
  type Link,
} from "../../utils/story/wall";
import { placesAt } from "../../utils/story/whereabouts";
import { some } from "./parts";
import {
  clockOf,
  clockPlace,
  initialsOf,
  litItems,
  shown,
  WallContext,
} from "./wall-state";

const midway = (l: Link) => {
  const x0 = l.from.x1;
  const x1 = l.to.x0;
  return { x: (x0 + x1) / 2, y: (l.from.y + l.to.y) / 2 };
};
/** Along a place, then over to the next one, as late as the road allows. */
const strand = (l: Link) => {
  const x0 = l.from.x1;
  const x1 = l.to.x0;
  if (Math.abs(l.from.y - l.to.y) < 1) return `M${x0} ${l.from.y}H${x1}`;
  const turn = Math.min(26, Math.max(0, x1 - x0));
  return `M${x0} ${l.from.y}H${x1 - turn}L${x1} ${l.to.y}`;
};

/** What a knot is about: a filed thing, or the scene it was read from. */
const pickOfKnot = (story: Story, k: Knot) => {
  if (k.placement.source !== "scene") return `item:${k.placement.id}`;
  const scene = story.scenes.find((s) => s.key === k.placement.id);
  return scene ? `scene:${scene.chapter}@${scene.from}` : "";
};

/**
 * Places as staves, people as strands through them, against the clock. A true
 * movement is a solid line and a claimed one is dashed, side by side; where
 * nobody could have got from one to the other in time, the line is broken and
 * says by how much.
 */
export const WhereaboutRows = component$(() => {
  const wall = useContext(WallContext);
  const now = shown(wall);
  if (!now || wall.width < 40) return null;
  const { story, base, queries } = now;
  const clock = clockOf(wall, base);
  const people =
    wall.people ?? clockPeople(story, queries, wall.narrow ? 4 : 6);
  const { bands, knots, links, height } = strandLayout(story, clock, people);
  const letters = initialsOf(story);
  const lit = litItems(wall, queries);
  const day1 = story.file.day1;
  if (!bands.length)
    return (
      <p class="wall-nothing">
        Give a happening a time and a place, or file what somebody says about
        where they were, and everybody’s way through the hours is drawn here.
      </p>
    );
  const litWho = wall.lit?.startsWith("who:") ? wall.lit.slice(4) : undefined;
  const minute = clockPlace(wall, story, clock);
  const here = placesAt(story, minute);
  const standing = new Map<string, string[]>();
  for (const [person, { filed, said }] of here) {
    const at = filed ?? said;
    if (at) standing.set(at.place, [...(standing.get(at.place) ?? []), person]);
  }
  const broken = links.filter((l) => l.meeting.holds === "no");
  const whole = links.filter((l) => l.meeting.holds !== "no");
  const isDim = (person: string) => litWho !== undefined && litWho !== person;
  const boxes: Box[] = knots.map((k) => ({
    x: (k.x0 + k.x1) / 2 - 11,
    y: k.y - 11,
    wide: 22,
    high: 22,
  }));
  const roads = broken
    .filter((l) => !isDim(l.person))
    .map((l) => {
      const { road, short } = l.meeting;
      const has = road ? Math.max(0, Math.round(road - short)) : 0;
      const words =
        road && has ? `needs ${road}, has ${has}` : "at the same time";
      const spot = besidePoint(
        midway(l),
        { wide: words.length * 5.5 + 4, high: 16 },
        boxes,
        wall.width,
      );
      boxes.push(spot);
      const why =
        road && has
          ? `${nameOf(story, l.person)} would need ${road} minutes from ${nameOf(story, l.since.place)} to ${nameOf(story, l.to.placement.place)}, and has ${has}`
          : `${nameOf(story, l.person)} is in two places at the same time`;
      return { key: l.key, words, why, spot };
    });

  const say = (k: Knot) => {
    const { placement: p } = k;
    const when =
      p.source === "scene"
        ? sayWhen(story.scenes.find((s) => s.key === p.id)?.note?.when, day1)
        : sayWhen(story.items.get(p.id)?.when, day1);
    const what =
      p.source === "scene"
        ? sayScene(
            story,
            story.scenes.findIndex((s) => s.key === p.id),
          )
        : story.items.get(p.id)?.label;
    return `${nameOf(story, p.person)}, ${nameOf(story, p.place)}, ${when}${
      k.claimed
        ? `. Only ${p.by ? `${nameOf(story, p.by)}’s word` : "said"}`
        : ""
    }: ${what}`;
  };

  return (
    <div class="wall-rows is-staves" style={{ height: `${height}px` }}>
      {some(
        bands.map((band) => (
          <div
            key={band.place}
            class={["wall-stave", band.within ? "is-within" : ""]}
            data-place={band.place}
            style={{ top: `${band.y0}px`, height: `${band.y1 - band.y0}px` }}
          >
            <button
              type="button"
              class="wall-row__label"
              data-pick={`name:${band.place}`}
              data-lit={`name:${band.place}`}
              title={`${nameOf(story, band.place)}. Press for the roads from it`}
            >
              <b>{nameOf(story, band.place)}</b>
              {standing.has(band.place) && (
                <small title={`At ${sayClock(minute)}`}>
                  {standing
                    .get(band.place)!
                    .map((id) => letters.get(id))
                    .join(" ")}
                </small>
              )}
            </button>
          </div>
        )),
      )}
      <div class="wall-over is-under">
        <svg
          class="wall-strands"
          width={wall.width}
          height={height}
          aria-hidden="true"
        >
          <path
            d={whole
              .filter((l) => !l.claimed && !isDim(l.person))
              .map(strand)
              .join("")}
          />
          <path
            class="is-claimed"
            d={whole
              .filter((l) => l.claimed && !isDim(l.person))
              .map(strand)
              .join("")}
          />
          <path
            class="is-dim"
            d={links
              .filter((l) => isDim(l.person))
              .map(strand)
              .join("")}
          />
          <path
            class="is-broken"
            d={broken
              .filter((l) => !isDim(l.person))
              .map((l) => {
                const { x, y } = midway(l);
                return `${strand(l)}M${x - 4} ${y - 4}l8 8M${x + 4} ${y - 4}l-8 8`;
              })
              .join("")}
          />
        </svg>
      </div>
      <div
        class="wall-over"
        role="listbox"
        tabIndex={0}
        aria-label="Where everybody was, by the clock"
        aria-activedescendant={
          knots.some((k) => `knot:${k.key}` === wall.lit)
            ? `wall-knot-${wall.lit!.slice(5)}`
            : undefined
        }
        data-group="knots"
      >
        {some(
          [...knots]
            .sort((a, b) => a.x - b.x)
            .map((k) => {
              const pick = pickOfKnot(story, k);
              const wide = Math.max(0, k.x1 - k.x0);
              return (
                <div
                  key={k.key}
                  id={`wall-knot-${k.key}`}
                  role="option"
                  aria-selected={wall.pick === pick}
                  aria-label={say(k)}
                  title={say(k)}
                  class={[
                    "wall-knot",
                    k.claimed ? "is-claimed" : "",
                    k.placement.source === "scene" ? "is-scene" : "",
                    lit.has(k.placement.id) || wall.lit === `knot:${k.key}`
                      ? "is-lit"
                      : "",
                    isDim(k.placement.person) ? "is-dim" : "",
                    minute >= k.placement.lo && minute <= k.placement.hi
                      ? "is-now"
                      : "",
                  ]}
                  data-pick={pick}
                  data-lit={pick}
                  data-knot={k.key}
                  data-drag={
                    k.placement.source === "scene"
                      ? undefined
                      : `knot:${k.placement.id}`
                  }
                  style={{ transform: `translate(${k.x0}px, ${k.y}px)` }}
                >
                  {wide > 8 && (
                    <i class="wall-knot__stay" style={{ width: `${wide}px` }} />
                  )}
                  <b style={{ left: `${wide / 2}px` }}>
                    {letters.get(k.placement.person)}
                  </b>
                </div>
              );
            }),
        )}
        {roads.map(({ key, words, why, spot }) => (
          <em
            key={key}
            class="wall-tag is-road"
            style={{ transform: `translate(${spot.x}px, ${spot.y}px)` }}
            title={why}
          >
            {words}
          </em>
        ))}
      </div>
    </div>
  );
});
