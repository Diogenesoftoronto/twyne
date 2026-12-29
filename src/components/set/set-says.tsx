import { component$, type NoSerialize, type QRL } from "@qwik.dev/core";
import { posAtOffset } from "../../utils/living-desk/segment";
import { applyFix, leave, putPerson } from "../../utils/set/changes";
import type { SetDesk } from "../../utils/set/desk";
import { capital } from "../../utils/set/say";
import type { Reading, Stage } from "../../utils/set/stage";
import type { RoomPassage } from "../rooms/room-props";
import { Icon } from "../ui/icon";
import { refocus, SENTENCE, type SetUi } from "./ui";

interface SetSaysProps {
  desk: NoSerialize<SetDesk>;
  version: number;
  ui: Pick<SetUi, "order" | "line" | "reading">;
  readOnly: boolean;
  /** Go to the words, to change them. */
  onPassage$: QRL<(passage: RoomPassage) => void>;
}

/** Readings of one sentence that ask something of the writer, worst first. */
export function askingOn(stage: Stage, line: number): Reading[] {
  const left = new Set(stage.scene.left);
  const open = stage.readings(line).filter((reading) => !left.has(reading.key));
  return [
    ...open.filter((reading) => reading.agrees === false),
    ...open.filter((reading) => reading.agrees === null && reading.asks),
    ...open.filter(
      (reading) =>
        reading.agrees === null && !reading.asks && reading.fixes.length,
    ),
  ];
}

/** The next question's first key. */
const NEXT = ".set-dispute__ways button";

const at = (stage: Stage, reading: Reading): RoomPassage => {
  const line = stage.lines[reading.line];
  return {
    from: posAtOffset(line.block, line.offset + reading.from),
    to: posAtOffset(line.block, line.offset + reading.to, true),
  };
};

/** What the sentence says that the plan bears out, each to be drawn at a press. */
const SetAgreed = component$<SetSaysProps>((props) => {
  void props.version;
  const { ui } = props;
  const stage = props.desk?.stage(ui.order);
  if (!stage?.place) return null;
  const agreed = stage
    .readings(Math.min(ui.line, stage.lines.length - 1))
    .filter((entry) => entry.agrees);
  if (!agreed.length) return null;
  return (
    <ul class="set-agreed" aria-label="The page and the plan agree">
      {agreed.map((entry) => (
        <li key={entry.key}>
          <button
            type="button"
            class="set-word focus-ring"
            aria-pressed={ui.reading === entry.key}
            title={entry.line3 || entry.way ? "Draw it on the plan" : undefined}
            onClick$={() => {
              ui.reading = ui.reading === entry.key ? null : entry.key;
            }}
          >
            <Icon name="check" size={13} />
            {entry.page}
          </button>
          <span>{entry.plan}</span>
        </li>
      ))}
    </ul>
  );
});

/**
 * What the sentence says beside what the plan says. The writer decides which
 * one is wrong, or that neither is.
 */
export const SetSays = component$<SetSaysProps>((props) => {
  void props.version;
  const { ui } = props;
  const stage = props.desk?.stage(ui.order);
  if (!stage?.place) return null;
  const line = Math.min(ui.line, stage.lines.length - 1);
  const asking = askingOn(stage, line);
  const reading = asking.find((entry) => entry.key === ui.reading) ?? asking[0];
  if (!reading) return <SetAgreed {...props} />;

  const { text } = stage.lines[line];
  const asked = reading.asks?.of ?? [];
  const differs = reading.agrees === false;
  return (
    <div
      class={["set-dispute", { "set-dispute--ask": !differs }]}
      role="group"
      aria-label={
        differs
          ? "The page and the plan disagree"
          : reading.asks
            ? "Somebody to be named"
            : "What the page says of the plan"
      }
    >
      <div class="set-dispute__page">
        <h3>
          {differs
            ? "The page"
            : reading.asks
              ? `Who is “${reading.asks.says}” here?`
              : reading.plan}
        </h3>
        <p>
          <q>
            {text.slice(0, reading.from)}
            <mark>{text.slice(reading.from, reading.to)}</mark>
            {text.slice(reading.to)}
          </q>
        </p>
      </div>
      {differs && (
        <div class="set-dispute__plan">
          <h3>The plan</h3>
          <p>{capital(reading.plan)}.</p>
        </div>
      )}
      <div class="set-dispute__ways">
        {differs && (
          <button
            type="button"
            class="set-word-key focus-ring"
            disabled={props.readOnly}
            onClick$={() => {
              const now = props.desk?.stage(ui.order);
              const found = now
                ?.readings(ui.line)
                .find((entry) => entry.key === reading.key);
              if (now && found) void props.onPassage$(at(now, found));
            }}
          >
            Change the words
          </button>
        )}
        <span class="set-lot">
          {asked.map((id) => (
            <button
              key={id}
              type="button"
              class="set-word-key focus-ring"
              disabled={props.readOnly}
              onClick$={() => {
                const says = props.desk
                  ?.stage(ui.order)
                  ?.readings(ui.line)
                  .find((entry) => entry.key === reading.key)?.asks?.says;
                if (props.desk && says)
                  putPerson(props.desk, id, `${says} is somebody`, { says });
                refocus(NEXT, SENTENCE);
              }}
            >
              {stage.called(id)}
            </button>
          ))}
        </span>
        <span class="set-lot">
          {reading.fixes.map((fix, i) => (
            <button
              key={fix.label}
              type="button"
              class="set-word-key focus-ring"
              disabled={props.readOnly}
              onClick$={() => {
                const found = props.desk
                  ?.stage(ui.order)
                  ?.readings(ui.line)
                  .find((entry) => entry.key === reading.key)?.fixes[i];
                if (props.desk && found)
                  applyFix(props.desk, ui.order, ui.line, found);
                refocus(NEXT, SENTENCE);
              }}
            >
              {fix.label}
            </button>
          ))}
        </span>
        <button
          type="button"
          class="set-word-key set-word-key--quiet focus-ring"
          disabled={props.readOnly}
          title="The words stay as they are, and this is not asked again"
          onClick$={() => {
            if (props.desk) leave(props.desk, ui.order, reading.key);
            ui.reading = null;
            refocus(NEXT, SENTENCE);
          }}
        >
          Leave it
        </button>
        {asking.length > 1 && (
          <button
            type="button"
            class="set-word-key set-word-key--quiet focus-ring"
            onClick$={() => {
              const now = props.desk?.stage(ui.order);
              const all = now ? askingOn(now, ui.line) : [];
              const here = all.findIndex((entry) => entry.key === reading.key);
              ui.reading = all[(here + 1) % all.length]?.key ?? null;
            }}
          >
            {asking.indexOf(reading) + 1} of {asking.length}, next
          </button>
        )}
      </div>
    </div>
  );
});
