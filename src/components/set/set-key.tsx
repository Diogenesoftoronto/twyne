import { component$, useSignal } from "@qwik.dev/core";
import { useConvexClient } from "../../utils/convex-context";
import { forgetKey, keepKey } from "../../utils/set/atlas/line";
import { FAULTS, KEYS_PAGE } from "../../utils/set/atlas/terms";
import { DestinationTag } from "../ui/destination-tag";
import type { PrintProps } from "./use-atlas";

/** The writer's own key: who has it, how to put one in, and how to be rid of it. */
export const SetKey = component$<Pick<PrintProps, "standing" | "ask$">>(
  (props) => {
    const client = useConvexClient();
    const typed = useSignal("");
    const busy = useSignal(false);
    const trouble = useSignal("");
    const another = useSignal(false);
    const { standing } = props;
    const known = standing.is === "known" ? standing.access : null;
    const kept = known?.key ?? null;
    return (
      <div class="set-key">
        {standing.is === "asking" || standing.is === "unasked" ? (
          <p role="status">Looking for your World Labs key…</p>
        ) : standing.is === "signed-out" ? (
          <p>
            World Labs is reached with a key of your own, which is kept with
            your Twyne account.{" "}
            <a class="set-word-key focus-ring" href="/account/">
              Sign in
            </a>
          </p>
        ) : standing.is === "away" ? (
          <p>
            Twyne’s server does not answer, so your key cannot be looked up.{" "}
            <button
              type="button"
              class="set-word-key focus-ring"
              onClick$={() => props.ask$()}
            >
              Ask again
            </button>
          </p>
        ) : !known?.ready ? (
          <p>{FAULTS["not-set-up"].says}</p>
        ) : kept && !another.value ? (
          <p>
            Your World Labs key <b>····{kept.lastFour}</b>{" "}
            <button
              type="button"
              class="set-word-key set-word-key--quiet focus-ring"
              onClick$={() => {
                another.value = true;
              }}
            >
              use another
            </button>{" "}
            <button
              type="button"
              class="set-word-key set-word-key--quiet focus-ring"
              data-consequence="erase"
              title="It is taken off your account. Jobs that are out wait until there is a key again"
              onClick$={async () => {
                if (!client.value) return;
                trouble.value = (await forgetKey(client.value))
                  ? ""
                  : "Twyne’s server does not answer. The key is still there.";
                await props.ask$();
              }}
            >
              forget it
            </button>
          </p>
        ) : (
          <form
            class="set-key__form"
            preventdefault:submit
            onSubmit$={async (_, form) => {
              const input = form.querySelector("input")!;
              const key = input.value.trim();
              if (!key) input.focus();
              if (!client.value || !key || busy.value) return;
              busy.value = true;
              trouble.value = "";
              const answer = await keepKey(client.value, key);
              busy.value = false;
              if (!answer.ok) {
                trouble.value = FAULTS[answer.fault].says;
                return;
              }
              input.value = typed.value = "";
              another.value = false;
              await props.ask$();
            }}
          >
            <label class="field-label" for="set-key">
              Your World Labs key
            </label>
            <div class="set-key__row">
              <input
                id="set-key"
                class="field-input"
                type="password"
                autocomplete="off"
                spellcheck={false}
                maxLength={400}
                value={typed.value}
                onInput$={(_, input) => {
                  typed.value = input.value;
                }}
              />
              <button
                type="submit"
                class="btn-paper"
                data-consequence="synced"
                disabled={busy.value}
              >
                {busy.value ? "Trying it…" : "Keep it"}
              </button>
              <DestinationTag
                to="synced"
                description="Sealed and kept with your Twyne account. It is never shown again, here or anywhere"
              />
            </div>
            <p class="set-note__small">
              Make one{" "}
              <a href={KEYS_PAGE} target="_blank" rel="noreferrer">
                at World Labs
              </a>
              , allowed to create tasks and assets, and to read operations and
              assets. Twyne tries it once, which costs nothing, seals it, and
              uses it only for what you send from here.
            </p>
          </form>
        )}
        {trouble.value && (
          <p class="set-note__trouble" role="alert">
            {trouble.value}
          </p>
        )}
      </div>
    );
  },
);
