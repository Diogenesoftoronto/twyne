import { drawPerson, CM } from "../../utils/set/drawing";
import { turnBetween } from "../../utils/set/geometry";
import type { Now } from "../../utils/set/stage";

/** Everybody on the plan. They walk from mark to mark when the line changes. */
export const bodiesOn = (now: Now, grain: number, eyes?: string | null) =>
  [...now.set.bodies.values()].map((body) => (
    <g
      key={body.id}
      class={["set-body", { "set-body--eyes": body.id === eyes }]}
      style={{
        transform: `translate(${body.at.x * CM}px, ${body.at.y * CM}px) rotate(${turnBetween(0, body.facing)}deg)`,
      }}
      dangerouslySetInnerHTML={drawPerson(
        body.id,
        now.staging.marks[body.id]?.pose ?? "standing",
        grain,
      )}
    />
  ));
