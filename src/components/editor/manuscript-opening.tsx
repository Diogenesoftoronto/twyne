import { component$, useStyles$ } from "@qwik.dev/core";
import styles from "./manuscript-opening.css?inline";

export const WorkspaceLoading = component$<{
  label: string;
  manuscript?: boolean;
}>((props) => {
  useStyles$(styles);
  return (
    <div
      class={{
        "workspace-loading": true,
        "workspace-loading--page": props.manuscript,
      }}
      role="status"
    >
      <span>{props.label}</span>
      <div class="workspace-loading__lines" aria-hidden="true">
        <span />
        <span />
        <span />
        {props.manuscript && <span />}
      </div>
    </div>
  );
});

export const ManuscriptOpening = component$<{
  shell?: boolean;
  label?: string;
}>((props) => {
  useStyles$(styles);
  return (
    <div class={{ "manuscript-opening-shell": props.shell }}>
      {props.shell && (
        <nav class="manuscript-opening-nav" aria-label="Writing desk">
          <a href="/desk/">My Desk</a>
          <span>Twyne</span>
        </nav>
      )}
      <WorkspaceLoading
        label={props.label ?? "Opening manuscript…"}
        manuscript
      />
    </div>
  );
});
