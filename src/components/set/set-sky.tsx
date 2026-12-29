import { component$, noSerialize } from "@qwik.dev/core";
import { putPlace, putScene } from "../../utils/set/changes";
import type { SetDay } from "../../utils/set/model";
import { Pen } from "../../utils/set/pen";
import { hour } from "../../utils/set/say";
import { setClock } from "../../utils/set/staging";
import type { Stage } from "../../utils/set/stage";
import { compass, daylight, sunAt, TOWNS } from "../../utils/set/sun";
import { NumberField } from "../ui/numeric-stepper";
import { looking, type PartProps } from "./ui";

const WIDE = 1000;
const TALL = 120;
const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

let last: { key: string; drawn: ReturnType<typeof draw> } | null = null;

/** The sun's way over this place on this day, from midnight to midnight. */
function skyOf(stage: Stage) {
  const { sky } = stage.place!;
  const { day } = stage.scene;
  const key = JSON.stringify([sky, day]);
  if (last?.key !== key) last = { key, drawn: draw(stage) };
  return last.drawn;
}

function draw(stage: Stage) {
  const { sky } = stage.place!;
  const { day } = stage.scene;
  const high = daylight(sky, day).highest;
  const top = Math.max(30, high + 9);
  const low = -top * 0.42;
  const y = (altitude: number) =>
    ((top - Math.max(low, altitude)) / (top - low)) * TALL;
  const horizon = y(0);
  const pen = new Pen(`sky:${sky.latitude}`, 1);
  const curve = Array.from({ length: 73 }, (_, i) => {
    const at = sunAt(sky, day, Math.min(1439, i * 20));
    return { x: (i / 72) * WIDE, y: y(at.altitude), up: at.altitude > -0.8 };
  });
  let night = "";
  for (let x = 4; x < WIDE; x += 8) {
    const down = sunAt(sky, day, (x / WIDE) * 1440).altitude;
    if (down < -0.8)
      night += pen.hatch([
        { x: x + 5, y: horizon + 2 },
        {
          x: x - 4,
          y: Math.min(
            TALL - 2,
            horizon + 4 + (TALL - horizon) * Math.min(1, -down / 14) * 0.94,
          ),
        },
      ]);
  }
  const hours = Array.from({ length: 25 }, (_, i) => {
    const x = (i / 24) * WIDE;
    return pen.line({ x, y: horizon }, { x, y: horizon - (i % 6 ? 4 : 8) });
  }).join("");
  return {
    top,
    low,
    y,
    horizon,
    curve: pen.curve(curve, 0.2),
    ground: pen.line({ x: 0, y: horizon }, { x: WIDE, y: horizon }),
    night,
    hours,
    light: daylight(sky, day),
  };
}

const daysIn = (month: number) =>
  new Date(Date.UTC(2024, month, 0)).getUTCDate();

const shifted = (day: SetDay, change: Partial<SetDay>): SetDay => {
  const month = change.month ?? day.month;
  return {
    ...day,
    month,
    day: Math.max(1, Math.min(daysIn(month), change.day ?? day.day)),
  };
};

/** One day's sky. Draw the sun along it and the light on the plan follows. */
export const SetSky = component$<PartProps>((props) => {
  const here = looking(props);
  const { ui } = props;
  if (!here?.stage.place) return null;
  const { stage, now } = here;
  const { sky } = stage.place!;
  const { day } = stage.scene;
  const drawn = skyOf(stage);
  const { rise, set } = drawn.light;
  const where =
    sky.town ?? `${Math.abs(sky.latitude)}° ${sky.latitude < 0 ? "S" : "N"}`;
  return (
    <section class="set-sky" aria-label="The sky">
      <output class="set-sky__clock" for="set-clock">
        {hour(now.clock)}
      </output>
      <div class="set-sky__arc">
        <svg
          class="set-drawing"
          viewBox={`0 0 ${WIDE} ${TALL}`}
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <path class="set-hidden" d={drawn.night} />
          <path class="set-fine" d={drawn.hours} />
          <path class="set-sun" d={drawn.curve} />
          <path class="set-ink" d={drawn.ground} />
        </svg>
        <span
          class="set-sky__sun"
          data-down={now.sun.altitude < -0.8 ? "" : undefined}
          aria-hidden="true"
          style={{
            left: `${(now.clock / 1440) * 100}%`,
            top: `${(drawn.y(now.sun.altitude) / TALL) * 100}%`,
          }}
        />
        {rise !== null && (
          <span
            class="set-sky__when"
            style={{
              left: `${(rise / 1440) * 100}%`,
              top: `${(drawn.horizon / TALL) * 100}%`,
            }}
          >
            {hour(rise)}
          </span>
        )}
        {set !== null && (
          <span
            class="set-sky__when"
            style={{
              left: `${(set / 1440) * 100}%`,
              top: `${(drawn.horizon / TALL) * 100}%`,
            }}
          >
            {hour(set)}
          </span>
        )}
        <input
          id="set-clock"
          class="set-sky__hand"
          type="range"
          min={0}
          max={1435}
          step={5}
          value={now.clock}
          disabled={props.readOnly}
          aria-label="The hour, from this sentence on"
          aria-valuetext={`${hour(now.clock)}, the sun ${
            now.sun.altitude < -0.8
              ? "down"
              : `${Math.round(now.sun.altitude)} degrees up in the ${compass(now.sun.azimuth)}`
          }`}
          onInput$={(_, input) => {
            props.trial.value = noSerialize({ clock: Number(input.value) });
          }}
          onChange$={(_, input) => {
            props.trial.value = undefined;
            const clock = Number(input.value);
            if (props.desk)
              putScene(
                props.desk,
                ui.order,
                `Set the clock to ${hour(clock)}`,
                (scene, lines) => setClock(scene, lines, ui.line, clock),
                "clock",
              );
          }}
        />
      </div>
      <div class="set-sky__when-where">
        <span class="set-sky__day">
          <NumberField
            min={1}
            max={daysIn(day.month)}
            value={day.day}
            disabled={props.readOnly}
            ariaLabel="Day of the month"
            onCommit$={(typed) => {
              const next = shifted(day, {
                day: typed === null ? day.day : Math.round(typed),
              });
              if (props.desk)
                putScene(
                  props.desk,
                  ui.order,
                  "Changed the day",
                  (scene) => ({ ...scene, day: next }),
                  "day",
                );
              return next.day;
            }}
          />
          <select
            disabled={props.readOnly}
            aria-label="Month"
            onChange$={(_, select) => {
              const next = shifted(day, { month: Number(select.value) });
              if (props.desk)
                putScene(
                  props.desk,
                  ui.order,
                  "Changed the day",
                  (scene) => ({ ...scene, day: next }),
                  "day",
                );
            }}
          >
            {MONTHS.map((name, i) => (
              <option
                key={name}
                value={String(i + 1)}
                selected={i + 1 === day.month}
              >
                {name}
              </option>
            ))}
          </select>
        </span>
        <input
          class="set-sky__town"
          {...{ list: "set-towns" }}
          value={where}
          disabled={props.readOnly}
          aria-label="Where on earth: a town, or a latitude"
          title="Where on earth: a town, or a latitude such as 54 N"
          onFocus$={(_, input) => input.select()}
          onChange$={(_, input) => {
            const desk = props.desk;
            const place = desk?.stage(ui.order)?.place;
            if (!desk || !place) return;
            const said = input.value.trim();
            const town = TOWNS.find(
              (entry) =>
                entry.town.toLocaleLowerCase() === said.toLocaleLowerCase(),
            );
            const degrees = /^(-?\d+(?:\.\d+)?)\s*°?\s*([NnSs])?/.exec(said);
            const latitude = degrees
              ? Math.max(
                  -89,
                  Math.min(
                    89,
                    Number(degrees[1]) * (/s/i.test(degrees[2] ?? "") ? -1 : 1),
                  ),
                )
              : null;
            if (town)
              putPlace(desk, place.id, `Moved it to ${town.town}`, {
                sky: { ...town },
              });
            else if (latitude !== null)
              putPlace(desk, place.id, `Moved it to ${Math.abs(latitude)}°`, {
                sky: { latitude },
              });
            else {
              input.value = where;
              ui.said = `${said} is not one of the towns here. A latitude works too`;
            }
          }}
        />
        <datalist id="set-towns">
          {TOWNS.map((town) => (
            <option key={town.town} value={town.town} />
          ))}
        </datalist>
      </div>
    </section>
  );
});
