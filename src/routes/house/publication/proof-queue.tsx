import { component$, type QRL } from "@qwik.dev/core";
import { Icon } from "../../../components/ui/icon";

export const ProofProgress = component$<{ applied: number; total: number }>(
  ({ applied, total }) => (
    <>
      <p class="hg-proof-counts" role="status" aria-atomic="true">
        {applied !== total && (
          <span>
            <Icon name="edit" />
            {total - applied} open
          </span>
        )}
        <span class="hg-done">
          <Icon name="check-circle" />
          {applied === total ? "Proof complete" : applied + " applied"}
        </span>
      </p>
      <progress max={total} value={applied} aria-label="Corrections applied" />
    </>
  ),
);

export const ProofEntry = component$<{
  number: number;
  title: string;
  detail: string;
  applied: boolean;
  selected: boolean;
  noteId: string;
  ruleIndex?: number;
  onSelect$: QRL<() => void>;
}>((props) => (
  <li>
    <button
      type="button"
      class="hg-queue-entry"
      data-rule={props.ruleIndex}
      data-applied={props.applied}
      aria-pressed={props.selected}
      aria-controls={props.noteId}
      onClick$={props.onSelect$}
    >
      <span class="hg-entry-number">{props.number}</span>
      <span class="hg-entry-copy">
        <strong>{props.title}</strong>
        <small>{props.detail}</small>
      </span>
      <span class="hg-entry-state" title={props.applied ? "Applied" : "Open"}>
        <Icon name={props.applied ? "check-circle" : "edit"} />
        <span class="sr-only">{props.applied ? "Applied" : "Open"}</span>
      </span>
    </button>
  </li>
));
