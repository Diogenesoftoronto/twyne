import { component$ } from "@qwik.dev/core";
import "./griffin-moment.css";

const mark = "/assets/griffin-mark.svg";

export const GriffinMoment = component$<{
  motion: "idle" | "hop" | "proof" | "shake" | "turn" | "bow";
  class: string;
}>((props) => (
  <svg
    viewBox="0 0 150 150"
    aria-hidden="true"
    focusable="false"
    fill="#9f1c1f"
    class={["griffin-moment", props.class]}
    data-motion={props.motion}
  >
    {props.motion === "hop" && (
      <ellipse class="griffin-moment__shadow" cx="72" cy="145" rx="49" ry="4" />
    )}
    {props.motion === "proof" && (
      <path
        class="griffin-moment__proof"
        pathLength="1"
        d="M-13 135q3 5 8 9 7-12 17-18"
        fill="none"
        stroke="currentColor"
        stroke-width="6"
        stroke-linecap="round"
      />
    )}
    {props.motion === "turn" && (
      <g
        class="griffin-moment__folio"
        fill="none"
        stroke="currentColor"
        stroke-width="3"
        stroke-linejoin="round"
      >
        <path d="M-14 139l23 1 24-5-2 5-22 5-23-2Z" />
        <path
          class="griffin-moment__leaf"
          fill="var(--color-paper, #f8eed8)"
          d="M9 140q10-6 24-5l2-16q-14 1-26 21Z"
        />
      </g>
    )}
    <g class="griffin-moment__lift">
      <g class="griffin-moment__body">
        <g class="griffin-moment__wing">
          <use href={mark + "#wing-edge"} />
          <use
            class="griffin-moment__feathers"
            href={mark + "#wing-feathers"}
          />
        </g>
        <use href={mark + "#torso"} />
        <use class="griffin-moment__head" href={mark + "#head"} />
        <use class="griffin-moment__foreleg" href={mark + "#foreleg"} />
        <use class="griffin-moment__paws" href={mark + "#paws"} />
      </g>
    </g>
  </svg>
));
