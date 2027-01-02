import { component$ } from "@qwik.dev/core";
import { hour } from "../../utils/set/say";
import { comeBack, underneath, walkOn } from "./eyes";
import { Glyph, type GlyphName } from "./glyph";
import { SetAsk } from "./set-ask";
import { SetDocket } from "./set-docket";
import { SetKey } from "./set-key";
import { SetLive } from "./set-live";
import { SetPicture } from "./set-picture";
import { SetPrintNote } from "./set-print";
import { SetRail } from "./set-rail";
import { SetView } from "./set-view";
import { LIVE, looking } from "./ui";
import { handedOn, type ReadProps } from "./use-reader";

/** One press is a step of 70 centimetres, or a turn of a twelfth. */
const WAYS: [GlyphName, string, number, number, number][] = [
  ["left", "Turn left", 0, -1, 0.4],
  ["ahead", "A step forward", 1, 0, 0.52],
  ["back", "A step back", -1, 0, 0.52],
  ["right", "Turn right", 0, 1, 0.4],
];

/** The view as large as it goes, and everything there is to lay under it. */
export const SetWide = component$<ReadProps>((props) => {
  const { ui } = props;
  const here = looking(props);
  void props.prints;
  void props.readings;
  if (!here?.stage.place) return null;
  const { stage, now } = here;
  const { print, world } = underneath(props.press, ui.under);
  const imagined = props.reader?.find(ui.under);
  const part = handedOn(props);
  if (ui.under === LIVE)
    return (
      <div class="set-wide">
        <SetLive {...part} />
      </div>
    );
  const at = print?.clock ?? now.clock;
  const says = imagined
    ? "What the words alone may give a reader"
    : world
      ? "In the room"
      : print?.from === "photograph"
        ? "The photograph, and the plan over it"
        : print
          ? `Painted${print.who ? `, as ${stage.called(print.who)} sees it` : ""}`
          : ui.feet || !ui.eyes
            ? "On your own feet"
            : `What ${stage.called(ui.eyes)} sees`;
  return (
    <div
      class="set-wide"
      data-asking={ui.docket || ui.asking || ui.keying ? "" : undefined}
      data-read={(imagined?.picture ?? print)?.reading ? "" : undefined}
    >
      <div class="set-wide__view">
        {imagined ? (
          <div key={imagined.id} class="set-view set-view--wide set-imagined">
            <SetPicture
              active={props.active}
              press={props.reader}
              file={imagined.id}
            />
          </div>
        ) : (
          <SetView
            key="view"
            desk={props.desk}
            version={props.version}
            ui={ui}
            trial={props.trial}
            readOnly={props.readOnly}
            active={props.active}
            press={props.press}
            prints={props.prints}
            wide
          />
        )}
      </div>
      <div class="set-wide__foot">
        <p>
          {imagined || print?.from === "photograph"
            ? says
            : `${says}, ${hour(at)}`}
        </p>
        {!imagined && (
          <div role="group" aria-label="Walk about">
            {WAYS.map(([name, label, ahead, turn, seconds]) => (
              <button
                key={name}
                type="button"
                class="tool-btn"
                aria-label={label}
                title={`${label}. With the view in focus, the arrow keys do this too`}
                onClick$={() => walkOn(props, ahead, 0, turn, seconds)}
              >
                <Glyph name={name} size={18} />
              </button>
            ))}
          </div>
        )}
        {(print || world) && (
          <button
            type="button"
            class="tool-btn"
            aria-pressed={ui.lines}
            aria-label="Draw the plan over it"
            title="Draw the plan over it"
            onClick$={() => {
              ui.lines = !ui.lines;
            }}
          >
            <Glyph name="pen" size={18} />
          </button>
        )}
        <button
          type="button"
          class="tool-btn"
          aria-label="Back to the plan"
          title="Back to the plan (Esc)"
          onClick$={() => comeBack(ui)}
        >
          <Glyph name="narrow" size={18} />
        </button>
      </div>
      {ui.keying ? (
        <section key="key" class="set-docket set-docket--key">
          <SetKey standing={props.standing} ask$={props.ask$} />
          <button
            type="button"
            class="set-word-key set-word-key--quiet focus-ring"
            onClick$={() => {
              ui.keying = false;
            }}
          >
            Done
          </button>
        </section>
      ) : ui.docket ? (
        <SetDocket key="docket" {...part} />
      ) : ui.asking ? (
        <SetAsk key="ask" {...part} />
      ) : (
        <div key="prints" class="set-wide__prints">
          <SetRail {...part} />
          <SetPrintNote {...part} />
        </div>
      )}
    </div>
  );
});
