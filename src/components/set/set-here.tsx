import { component$, type NoSerialize } from "@qwik.dev/core";
import type { Press } from "../../utils/set/atlas/press";
import { putScene } from "../../utils/set/changes";
import { about, fromHere, type Seen } from "../../utils/set/here";
import type { Voice } from "../../utils/set/hear";
import type { Noise } from "../../utils/set/model";
import { capital, measure } from "../../utils/set/say";
import { comeBack, lastLook, standAs, underneath } from "./eyes";
import { Glyph } from "./glyph";
import { SetView } from "./set-view";
import { looking, type PartProps } from "./ui";

const HEARS: Record<Voice, string> = {
  whisper: "hears a whisper",
  murmur: "hears a murmur",
  talk: "hears talk",
  raised: "hears a raised voice",
  shout: "hears a shout",
  step: "hears a step",
};

const NOISES: [Noise, string][] = [
  ["still", "dead still"],
  ["room", "a quiet room"],
  ["busy", "full of talk"],
  ["street", "a busy street"],
  ["storm", "a storm"],
];

interface SetHereProps extends PartProps {
  active: boolean;
  /** In the room, where there is space to see it large and to have it painted. */
  press?: NoSerialize<Press>;
  prints?: number;
}

/** What one person sees from where they stand, who hears them, and the light. */
export const SetHere = component$<SetHereProps>((props) => {
  const here = looking(props);
  const { ui } = props;
  if (!here?.stage.place) return null;
  const { stage, now } = here;
  const on = [...now.set.bodies.keys()];
  if (!on.length)
    return (
      <section class="set-here" aria-label="From here">
        <p class="set-here__none">
          Put somebody on the plan, and this shows what they see from there, who
          would hear them, and where the light falls.
        </p>
      </section>
    );
  // Away from everybody's eyes there is only what the large view shows.
  void props.prints;
  const { print } = underneath(props.press, ui.under);
  const apart = ui.wide && !!(ui.feet || print);
  const who = !apart && ui.eyes && on.includes(ui.eyes) ? ui.eyes : null;
  const facts = who ? fromHere(stage, now, who) : null;
  const target =
    who && ui.target && ui.target !== who
      ? about(stage, now, who, ui.target, !props.trial.value)
      : null;
  const layer = {
    desk: props.desk,
    version: props.version,
    ui,
    trial: props.trial,
    readOnly: props.readOnly,
  };
  /** A comma after a button would otherwise be free to start the next line. */
  const press = (
    item: Pick<Seen, "id" | "name" | "note" | "person">,
    after: string,
  ) => (
    <span key={item.id} class="set-said">
      <button
        type="button"
        class={["set-word focus-ring", { "set-word--person": item.person }]}
        aria-pressed={ui.target === item.id}
        title={
          item.note
            ? `${capital(item.note)}. Press to draw the line`
            : "Press to draw the line"
        }
        onClick$={() => {
          ui.reading = null;
          ui.walking = false;
          ui.target = ui.target === item.id ? null : item.id;
        }}
      >
        {item.name}
      </button>
      {after}
    </span>
  );
  const word = (
    item: Pick<Seen, "id" | "name" | "note" | "person" | "with">,
    last: boolean,
  ) => (
    <li key={item.id}>
      {press(item, last || item.note || item.with ? "" : ",")}
      {item.note && <small> {item.note}</small>}
      {item.note && !item.with && !last && ","}
      {item.with && (
        <span class="set-with">
          {" "}
          with{" "}
          {item.with.flatMap((one, i) => {
            const left = item.with!.length - 1 - i;
            return [
              i ? (left ? " " : " and ") : "",
              press(one, left > 1 || (!left && !last) ? "," : ""),
            ];
          })}
        </span>
      )}
    </li>
  );
  const row = (label: string, items: Seen[]) =>
    items.length > 0 && (
      <div key={label}>
        <dt>{label}</dt>
        <dd>
          <ul>{items.map((item, i) => word(item, i === items.length - 1))}</ul>
        </dd>
      </div>
    );
  return (
    <section class="set-here" aria-label="From here">
      <div class="set-here__who" role="group" aria-label="Whose eyes">
        {on.map((id) => (
          <button
            key={id}
            type="button"
            class="set-here__name focus-ring"
            aria-pressed={who === id}
            title={`Stand where ${stage.called(id)} is`}
            onClick$={() => {
              const { print } = underneath(props.press, ui.under);
              const again = ui.eyes === id && !ui.feet && !print;
              standAs(ui, again && !ui.wide ? null : id);
              if (ui.target === id) ui.target = null;
            }}
          >
            {stage.called(id)}
          </button>
        ))}
      </div>
      {!who && (
        <p class="set-here__none">
          {!apart
            ? "Press a name to stand where they are."
            : print
              ? "This is a picture. Press a name to stand where they are, and see what is true from there."
              : "You are on your own feet. Press a name to stand where they are, and see what is true from there."}
        </p>
      )}
      {who && facts && (
        <>
          {!ui.wide && <SetView {...layer} active={props.active} />}
          <div class="set-here__keys">
            {!ui.wide && (
              <>
                <button
                  type="button"
                  class="tool-btn"
                  aria-label="Look left"
                  title="Look left"
                  onClick$={() => {
                    ui.turn = ((ui.turn - 20 + 540) % 360) - 180;
                  }}
                >
                  <Glyph name="left" size={18} />
                </button>
                <button
                  type="button"
                  class="tool-btn"
                  aria-label="Look right"
                  title="Look right"
                  onClick$={() => {
                    ui.turn = ((ui.turn + 20 + 540) % 360) - 180;
                  }}
                >
                  <Glyph name="right" size={18} />
                </button>
              </>
            )}
            {(ui.turn !== 0 || ui.pitch !== 0) && (
              <button
                type="button"
                class="set-word-key set-word-key--quiet focus-ring"
                onClick$={() => {
                  ui.turn = 0;
                  ui.pitch = 0;
                }}
              >
                look ahead
              </button>
            )}
            {!ui.wide && props.press && !props.readOnly && (
              <button
                type="button"
                class="tool-btn set-here__wide"
                aria-label="Have this view painted…"
                title="Have this view painted… Everything that goes to World Labs is shown first"
                onClick$={() => {
                  const now = looking(props);
                  ui.wide = true;
                  ui.docket = {
                    kind: "view",
                    words: null,
                    look: now && lastLook(props.press, now.stage),
                  };
                }}
              >
                <Glyph name="brush" size={18} />
              </button>
            )}
            {!ui.wide && props.press && (
              <button
                type="button"
                class={["tool-btn", { "set-here__wide": props.readOnly }]}
                aria-label="Look at it large, and walk about"
                title="Look at it large, and walk about"
                onClick$={() => {
                  ui.wide = true;
                }}
              >
                <Glyph name="wide" size={18} />
              </button>
            )}
            {ui.wide && (
              <button
                type="button"
                class="tool-btn set-here__wide"
                aria-label="Back to the plan"
                title="Back to the plan (Esc)"
                onClick$={() => comeBack(ui)}
              >
                <Glyph name="narrow" size={18} />
              </button>
            )}
          </div>
          {target && (
            <div class="set-about">
              <h3>{capital(target.name)}</h3>
              <p>{target.sight}.</p>
              {target.walk && (
                <p>
                  <button
                    type="button"
                    class="set-word focus-ring"
                    aria-pressed={ui.walking}
                    title="Draw the way there"
                    onClick$={() => {
                      ui.walking = !ui.walking;
                    }}
                  >
                    {target.walk}
                  </button>
                  .
                </p>
              )}
              {target.step !== null && (
                <p class="set-about__step">
                  From {measure(target.step, stage.units)} away the line is
                  clear.
                </p>
              )}
            </div>
          )}
          <dl class="set-facts" data-of="eye">
            {row("In front", facts.ahead)}
            {row("Behind", facts.behind)}
            {row("Hidden", facts.hidden)}
          </dl>
          {facts.heard.length > 0 && (
            <dl class="set-facts" data-of="ear">
              {facts.heard.map(({ voice, ids }) => (
                <div key={voice ?? "none"}>
                  <dt>{voice ? HEARS[voice] : "out of earshot"}</dt>
                  <dd>
                    <ul>
                      {ids.map((id, i) =>
                        word(
                          { id, name: stage.called(id), person: true },
                          i === ids.length - 1,
                        ),
                      )}
                    </ul>
                  </dd>
                </div>
              ))}
              <div>
                <dt>
                  <label for="set-noise">it is</label>
                </dt>
                <dd>
                  <select
                    id="set-noise"
                    disabled={props.readOnly}
                    title="How loud the place is. Earshot is an estimate: 6 decibels less for each doubling of the distance"
                    onChange$={(_, select) => {
                      if (props.desk)
                        putScene(
                          props.desk,
                          ui.order,
                          "Changed the noise",
                          (scene) => ({
                            ...scene,
                            noise: select.value as Noise,
                            updatedAt: Date.now(),
                          }),
                        );
                    }}
                  >
                    {NOISES.map(([noise, name]) => (
                      <option
                        key={noise}
                        value={noise}
                        selected={noise === stage.scene.noise}
                      >
                        {name}
                      </option>
                    ))}
                  </select>
                </dd>
              </div>
            </dl>
          )}
          {facts.light.length > 0 && (
            <ul class="set-facts set-facts--light" data-of="sun">
              {facts.light.map((text) => (
                <li key={text}>{text}.</li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
});
