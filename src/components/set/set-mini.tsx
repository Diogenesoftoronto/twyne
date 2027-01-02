import { component$, useStyles$, type NoSerialize } from "@qwik.dev/core";
import { onWall } from "../../utils/set/build";
import { distance } from "../../utils/set/geometry";
import type { SetDesk } from "../../utils/set/desk";
import {
  CM,
  drawLine,
  drawPlan,
  drawSteps,
  drawSun,
  sheetOf,
} from "../../utils/set/drawing";
import { KINDS } from "../../utils/set/pieces";
import { capital, hour, listed, the } from "../../utils/set/say";
import type { Now, Reading, Stage } from "../../utils/set/stage";
import { sunSaid } from "../../utils/set/stage";
import { compass } from "../../utils/set/sun";
import { moveBetween } from "../../utils/set/walk";
import { bodiesOn } from "./bodies";
import styles from "./set.css?inline";

const POSE = {
  standing: "stands",
  sitting: "sits",
  kneeling: "kneels",
  lying: "lies",
} as const;

/** The drawing in words, for whoever cannot see it. */
export function planSaid(stage: Stage, now: Now): string {
  if (!stage.place) return "No plan is drawn for this scene yet.";
  const north = stage.place.north;
  const marks = [
    ...stage.plan.pieces.filter((piece) => !KINDS[piece.kind].small),
    ...stage.plan.openings.flatMap(({ name, wall, at }) => {
      const foot = now.set.feet.get(wall);
      return foot ? [{ name, at: onWall(foot, at) }] : [];
    }),
  ];
  const people = [...now.set.bodies.values()].map((body) => {
    const near = marks
      .map((item) => ({ ...item, away: distance(item.at, body.at) }))
      .sort((p, q) => p.away - q.away)[0];
    const pose = POSE[now.staging.marks[body.id]?.pose ?? "standing"];
    return `${stage.called(body.id)} ${pose}${near && near.away < 2.5 ? ` by ${the(near.name)}` : ""}, facing ${compass(body.facing - north)}`;
  });
  return `Plan of ${the(stage.place.name)} at ${hour(now.clock)}. ${people.length ? `${listed(people)}.` : "Nobody is on it."}`;
}

interface SetMiniProps {
  desk: NoSerialize<SetDesk>;
  version: number;
  order: number;
  line: number;
  /** The reading to draw across it. */
  reading?: string | null;
}

/** The plan as it stands at one sentence, small enough to sit by the line. */
export const SetMini = component$<SetMiniProps>((props) => {
  useStyles$(styles);
  void props.version;
  const stage = props.desk?.stage(props.order);
  if (!stage?.place) return null;
  const now = stage.at(props.line);
  const box = sheetOf(now.set, 0.25);
  const [wide, deep] = [box.x1 - box.x0, box.y1 - box.y0];
  // As big as it is likely to be drawn, so strokes keep their weight.
  const grain = Math.max((wide * CM) / 300, (deep * CM) / 220);
  const reading: Reading | undefined = stage
    .readings(props.line)
    .find((entry) => entry.key === props.reading);
  const lines =
    (reading?.line3
      ? drawLine(
          reading.line3.from,
          reading.line3.to,
          reading.line3.stop?.at ?? null,
          grain,
        )
      : "") +
    now.moves
      .flatMap(({ from, to }) => {
        const way = from && to ? moveBetween(now.set, from.at, to.at) : null;
        return way
          ? [drawSteps(way.points, grain, Math.max(0.62, grain / 6))]
          : [];
      })
      .join("");
  const spot = (x: number, y: number) => ({
    left: `${((x - box.x0) / wide) * 100}%`,
    top: `${((y - box.y0) / deep) * 100}%`,
  });
  return (
    <figure class="set-mini">
      <div class="set-mini__sheet" style={{ "--shape": `${wide} / ${deep}` }}>
        <svg
          class="set-drawing"
          viewBox={`${box.x0 * CM} ${box.y0 * CM} ${wide * CM} ${deep * CM}`}
          role="img"
          aria-label={planSaid(stage, now)}
        >
          <g
            dangerouslySetInnerHTML={
              drawSun(now.set, now.toward, now.sun.altitude, grain) +
              drawPlan(now.set, grain, true) +
              lines
            }
          />
          {bodiesOn(now, grain)}
        </svg>
        {[...now.set.bodies.values()].map((body) => (
          <span
            key={body.id}
            class="set-mini__name"
            aria-hidden="true"
            style={spot(body.at.x, body.at.y)}
          >
            {stage.called(body.id)}
          </span>
        ))}
      </div>
      <figcaption class="set-mini__caption">
        <b>{capital(stage.place.name)}</b>
        <span class="set-mini__light">{sunSaid(stage, now)}</span>
      </figcaption>
    </figure>
  );
});
