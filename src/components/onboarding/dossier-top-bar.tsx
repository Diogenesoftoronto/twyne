import { component$, useSignal, type PropFunction } from "@qwik.dev/core";
import { Link } from "@qwik.dev/router";
import { FolioBinder } from "../house/folio-binder";

interface DossierTopBarProps {
  folioId?: string | null;
  backHref: string;
  backLabel: string;
  mode: "form" | "conversational";
  showStartOver: boolean;
  onSwitch$: PropFunction<() => void>;
  onStartOver$: PropFunction<() => void>;
  onTalkLive$?: PropFunction<() => void>;
  liveDisabled?: boolean;
  loading?: boolean;
}

/** The folder dividers occupy the old back-link slot. Interview actions stay
 * with the current writing mode, outside the navigation between leaves. */
export const DossierTopBar = component$((props: DossierTopBarProps) => {
  const menu = useSignal<HTMLDetailsElement>();
  const form = props.mode === "form";
  return (
    <div class="brief-folder-edge">
      <FolioBinder
        current="brief"
        folioId={props.folioId ?? null}
        hasBrief={props.showStartOver}
      />
      {props.loading ? (
        <span class="brief-folder-mode">{form ? "Form" : "Conversation"}</span>
      ) : (
        <details
          class="brief-folder-tools"
          ref={menu}
          onFocusout$={(event, el) => {
            if (
              !el.contains((event as FocusEvent).relatedTarget as Node | null)
            )
              el.open = false;
          }}
          onKeyDown$={(event, el) => {
            if (event.key === "Escape" && el.open) {
              el.open = false;
              el.querySelector("summary")?.focus();
            }
          }}
        >
          <summary
            aria-label={`Brief options, current mode ${form ? "Form" : "Conversation"}`}
          >
            {form ? "Form" : "Conversation"}
          </summary>
          <div class="brief-folder-tools__sheet">
            <button
              type="button"
              onClick$={() => {
                if (menu.value) menu.value.open = false;
                return props.onSwitch$();
              }}
            >
              {form ? "Use conversation" : "Use form"}
            </button>
            {props.onTalkLive$ && (
              <button
                type="button"
                disabled={props.liveDisabled}
                onClick$={() => {
                  if (menu.value) menu.value.open = false;
                  return props.onTalkLive$?.();
                }}
              >
                Talk live
              </button>
            )}
            {props.showStartOver && (
              <button
                type="button"
                onClick$={() => {
                  if (menu.value) menu.value.open = false;
                  return props.onStartOver$();
                }}
              >
                Start over
              </button>
            )}
            {!props.folioId && (
              <Link href={props.backHref}>{props.backLabel}</Link>
            )}
          </div>
        </details>
      )}
    </div>
  );
});
