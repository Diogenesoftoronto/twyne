import { component$, type PropFunction } from "@qwik.dev/core";
import { Link } from "@qwik.dev/router";
import { FolioBinder } from "../house/folio-binder";
import { Icon } from "../ui/icon";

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

/**
 * Interview actions stay above the folio's navigation.
 *
 * They are icons a writer already knows, each named in full on hover and to
 * assistive technology. The bar used to be a word that opened a menu, which
 * said which surface was showing but hid everything it could do.
 */
export const DossierTopBar = component$((props: DossierTopBarProps) => {
  const form = props.mode === "form";
  return (
    <div class="brief-folder-edge">
      <div
        class="brief-folder-tools"
        role="group"
        aria-label="Brief options"
        data-mode={props.mode}
        aria-busy={props.loading}
      >
        <button
          type="button"
          class="brief-folder-key"
          disabled={props.loading}
          aria-label={form ? "Use conversation" : "Use form"}
          title={
            form
              ? "Talk the whole brief through with the room"
              : "Back to the questions, one at a time"
          }
          onClick$={props.onSwitch$}
        >
          <Icon name={form ? "chat" : "checklist"} size={17} />
        </button>
        {props.onTalkLive$ && (
          <button
            type="button"
            class="brief-folder-key"
            disabled={props.loading || props.liveDisabled}
            aria-label="Talk live"
            title="Talk the whole brief through in a live call"
            onClick$={props.onTalkLive$}
          >
            <Icon name="headphones" size={17} />
          </button>
        )}
        {props.showStartOver && (
          <button
            type="button"
            class="brief-folder-key"
            disabled={props.loading}
            aria-label="Start over"
            title="Start this brief over"
            onClick$={props.onStartOver$}
          >
            <Icon name="restart" size={17} />
          </button>
        )}
        {!props.folioId && (
          <Link
            class="brief-folder-key"
            href={props.backHref}
            aria-label={props.backLabel}
            title={props.backLabel}
          >
            <Icon name="arrow-left" size={17} />
          </Link>
        )}
      </div>
      <FolioBinder
        current="brief"
        folioId={props.folioId ?? null}
        hasBrief={props.showStartOver}
      />
    </div>
  );
});
