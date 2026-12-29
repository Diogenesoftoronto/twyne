import { component$, useSignal, useVisibleTask$ } from "@qwik.dev/core";
import { SCENE_PICTURE_MODES } from "../../utils/scene-bench";
import {
  lowCreditWarning,
  SCENE_CREDIT_WARNING,
} from "../../utils/scene-media-credit";
import { reduced } from "../../utils/set/atlas/photograph";
import { around, base64Of, soFar } from "../../utils/set/reader";
import { DestinationTag } from "../ui/destination-tag";
import { underneath } from "./eyes";
import { SetPicture } from "./set-picture";
import { looking } from "./ui";
import type { ReadProps } from "./use-reader";

const words = (text: string) => text.match(/[\p{L}\p{N}’']+/gu)?.length ?? 0;

/** What is about to go to an image model, before any of it does. */
export const SetAsk = component$<ReadProps>((props) => {
  const { ui, terms } = props;
  const slip = useSignal<HTMLElement>();
  const trouble = useSignal("");
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(
    () => {
      slip.value?.focus({ preventScroll: true });
      slip.value?.scrollIntoView({ block: "nearest" });
    },
    { strategy: "document-ready" },
  );
  const { asking } = ui;
  void props.prints;
  void props.readings;
  const here = looking(props);
  const page = props.desk?.pages[ui.order];
  if (!asking || !here || !page) return null;
  const { folioId } = props.desk!;
  const reading = asking.what === "reading";
  const passage = reading
    ? around(folioId, page, ui.line)
    : soFar(folioId, page, ui.line);
  const { print } = underneath(props.press, asking.of);
  const ideas =
    asking.mode === "imagined" && !reading
      ? props.desk!.ideas(ui.order).length
      : 0;
  const low =
    terms?.availableMicros === undefined
      ? null
      : lowCreditWarning(terms.availableMicros);
  const ready = !!terms?.enabled && terms.available;
  const to = terms?.source === "provider" ? "provider" : "credit";
  return (
    <section
      ref={slip}
      class="set-docket set-docket--ask"
      tabIndex={-1}
      aria-label={
        reading ? "Read it against the page" : "A picture from the words alone"
      }
    >
      <header>
        <h3>
          {reading
            ? "Read it against the page"
            : "A picture from the words alone"}
        </h3>
        <p>
          {reading
            ? "What comes back is a list: what the picture has from the page, what it made up, and what goes against your words."
            : "What a reader may have in mind by the sentence you are on. It knows nothing of the plan, and is then read against the page to show what was left to them."}
        </p>
      </header>
      {reading ? (
        <div key="picture" class="set-docket__goes">
          <h4>What goes</h4>
          <div class="set-docket__pictures">
            {(print || props.reader?.find(asking.of)) && (
              <SetPicture
                active={props.active}
                press={print ? props.press : props.reader}
                file={print ? print.file : asking.of!}
              />
            )}
          </div>
        </div>
      ) : (
        <fieldset key="modes" class="set-docket__goes set-ask__modes">
          <legend>
            <h4>How it is made</h4>
          </legend>
          {SCENE_PICTURE_MODES.map((mode) => (
            <label key={mode.id}>
              <input
                type="radio"
                name="set-ask-mode"
                value={mode.id}
                checked={asking.mode === mode.id}
                onChange$={() => {
                  if (ui.asking) ui.asking = { ...ui.asking, mode: mode.id };
                }}
              />
              <span>
                {mode.label}
                <small>{mode.hint}</small>
              </span>
            </label>
          ))}
        </fieldset>
      )}
      <div class="set-docket__words">
        <h4>
          {reading ? "The picture, and these words" : "The words that go"},{" "}
          {words(passage.text)}
        </h4>
        <blockquote tabIndex={0} aria-label="The words that go">
          {passage.text}
        </blockquote>
        {ideas > 0 && (
          <p class="set-note__small">
            And your {ideas === 1 ? "one idea" : `${ideas} ideas`} for this
            scene.
          </p>
        )}
      </div>
      <div class="set-docket__send">
        <p class="set-note__small" role="status">
          {!terms ? (
            "Finding out where it goes…"
          ) : !terms.enabled ? (
            <>
              Pictures by an image model are off. Each one spends credit, or
              your provider charges for it, so you turn them on yourself, in{" "}
              <a href="/settings/#scene-pictures">Settings</a>.
            </>
          ) : !terms.available ? (
            <>
              {terms.unavailableReason}{" "}
              <a href="/settings/#scene-pictures">Settings</a>
            </>
          ) : (
            <>
              {terms.costLabel.replace(/\.?$/, ".")}{" "}
              {terms.source === "twyne" && !reading && SCENE_CREDIT_WARNING}
              {low && (
                <>
                  {" "}
                  {low} <a href="/pricing/">Add credit</a>
                </>
              )}
            </>
          )}
        </p>
        {trouble.value && (
          <p class="set-note__trouble" role="alert">
            {trouble.value}
          </p>
        )}
        <div class="set-docket__keys">
          <button
            type="button"
            class="btn-press"
            data-consequence={to}
            disabled={!ready || !!props.reader?.busy || props.readOnly}
            onClick$={async () => {
              const { asking } = ui;
              const { desk, reader, press } = props;
              const page = desk?.pages[ui.order];
              if (!asking || !reader || !page || reader.busy) return;
              const ideas = desk.ideas(ui.order);
              const model = await props.model$();
              if (!model) return;
              if (asking.what === "picture") {
                ui.asking = null;
                ui.under = null;
                const id = await reader.draw(
                  model,
                  soFar(desk.folioId, page, ui.line),
                  asking.mode,
                  ideas,
                );
                // Unless something else was picked while it was made.
                if (id && ui.wide && !ui.under && !ui.docket) ui.under = id;
                return;
              }
              const { print } = underneath(press, asking.of);
              const passage = around(desk.folioId, page, ui.line);
              if (!print) {
                ui.asking = null;
                if (asking.of) await reader.readMade(model, asking.of);
                return;
              }
              const whole = await press?.picture(print.file);
              const small = whole && (await reduced(whole));
              if (!small) {
                trouble.value = "This picture is not on this device any more.";
                return;
              }
              ui.asking = null;
              const reading = await reader.read(model, print.id, {
                passage,
                mode: "imagined",
                mediaType: small.blob.type,
                base64: await base64Of(small.blob),
                destination: "",
                model: "",
                createdAt: print.madeAt,
                reading: null,
              });
              if (reading)
                await press?.alterPrint(print.id, {
                  reading: { ...reading, page: passage.text },
                });
            }}
          >
            Send it
          </button>
          {terms && (
            <DestinationTag
              to={to}
              label={terms.destination}
              description={`Goes to ${terms.destination}`}
            />
          )}
          <button
            type="button"
            class="set-word-key set-word-key--quiet focus-ring"
            onClick$={() => {
              ui.asking = null;
            }}
          >
            Not now
          </button>
        </div>
      </div>
    </section>
  );
});
