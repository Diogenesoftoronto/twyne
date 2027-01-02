import { $, component$, useSignal, useVisibleTask$ } from "@qwik.dev/core";
import { folioNumeral } from "../../utils/editorial-format";
import type { PanelId } from "../../utils/panel-activity";
import { scrollSceneTo } from "./scroll-scenes";
import {
  WorkspacePreview,
  type RoomMoment,
  type RoomPane,
} from "./workspace-preview";
import "./landing-tour.css";

/** What changes halfway through a stop: the second beat of its scene. */
export interface TourReveal {
  folioId?: string;
  moments?: RoomMoment[];
  /** Where the spotlight moves once the beat lands. */
  target?: string[];
  /** The column a phone shows once the beat lands. */
  pane?: RoomPane;
}

export interface TourStop {
  id: string;
  /** Short label for the stop, shown in the narration and the index. */
  tag: string;
  /** One or two sentences explaining this part of the room. */
  note: string;
  accent: string;
  /** Board tab the room shows at this stop. */
  tab: PanelId;
  /** Folio the manuscript shows at this stop. */
  folioId: string;
  /** Rails open at this stop. */
  drawer: boolean;
  panel: boolean;
  /** The column a phone shows: phones fit one at a time. */
  pane: RoomPane;
  /** Story moments already on show when the stop arrives. */
  moments: RoomMoment[];
  /**
   * What the spotlight frames: `data-room-target` names inside the room.
   * The tour slides long columns so the target is in view.
   */
  target: string[];
  reveal?: TourReveal;
}

const READ: RoomMoment[] = ["marks"];

/**
 * The stops of the room tour. To explain a new part of the interface, add
 * an entry here: the narration, the index, the spotlight, the scroll length
 * and the room's state all follow from this one list.
 */
export const TOUR_STOPS: TourStop[] = [
  {
    id: "manuscript",
    tag: "The Manuscript",
    note: "A serious long-form editor that stays out of the way: real pages, a ruler, an illuminated opening. Your words hold the centre, and the room keeps to the edges until you call it.",
    accent: "var(--color-ink)",
    tab: "personas",
    folioId: "folio-1",
    drawer: false,
    panel: false,
    pane: "page",
    moments: [],
    target: ["page"],
  },
  {
    id: "dossier",
    tag: "The Dossier",
    note: "The brief every tool in the room reads (audience, purpose, what good looks like) is filed in the drawer beside the draft, so no page starts cold.",
    accent: "var(--color-cobalt)",
    tab: "personas",
    folioId: "folio-1",
    drawer: true,
    panel: false,
    pane: "drawer",
    moments: [],
    target: ["dossier"],
  },
  {
    id: "folios",
    tag: "The Folios",
    note: "Draft, research notes, outlines: every piece keeps its folios in one drawer. Open one and the manuscript follows.",
    accent: "var(--color-vermilion)",
    tab: "personas",
    folioId: "folio-1",
    drawer: true,
    panel: false,
    pane: "drawer",
    moments: [],
    target: ["folios"],
    reveal: { folioId: "folio-2", target: ["folios", "page"], pane: "page" },
  },
  {
    id: "cast",
    tag: "The Cast",
    note: "Five editors read along against your brief. Each one marks the line it argues with, and its note opens right there on the page.",
    accent: "var(--color-persona-devil)",
    tab: "personas",
    folioId: "folio-1",
    drawer: true,
    panel: true,
    pane: "page",
    moments: READ,
    target: ["page"],
    reveal: { moments: ["note"], target: ["mark-active", "note"] },
  },
  {
    id: "rubric",
    tag: "The Rubric",
    note: "Thesis, structure, evidence and sufficiency are each scored out of ten, and capped whenever a draft drifts off its subject.",
    accent: "var(--color-cobalt)",
    tab: "rubric",
    folioId: "folio-1",
    drawer: true,
    panel: true,
    pane: "board",
    moments: READ,
    target: ["rubric"],
    reveal: { moments: ["graded"] },
  },
  {
    id: "marginalia",
    tag: "The Marginalia",
    note: "Every note is anchored to the passage it argues with: a medallion in the margin of the page, a thread on the board, never lost in a chat log.",
    accent: "var(--color-mustard)",
    tab: "comments",
    folioId: "folio-1",
    drawer: true,
    panel: true,
    pane: "board",
    moments: [...READ, "graded"],
    target: ["marginalia"],
    reveal: { moments: ["anchors"], target: ["page"], pane: "page" },
  },
  {
    id: "apparatus",
    tag: "The Apparatus",
    note: "URLs, DOIs and footnotes are caught as you cite them, then checked against the source. A quotation that doesn't match is flagged before a reader finds it.",
    accent: "var(--color-periwinkle)",
    tab: "citations",
    folioId: "folio-1",
    drawer: true,
    panel: true,
    pane: "board",
    moments: [...READ, "graded", "anchors"],
    target: ["sources"],
    reveal: { moments: ["verified"] },
  },
  {
    id: "tools",
    tag: "Writing Tools",
    note: "The copy desk reads for slips, grammar and style on your device. Its marks sit on the words they are about: set the correction, or let it stand.",
    accent: "var(--color-vermilion-2)",
    tab: "tools",
    folioId: "folio-1",
    drawer: true,
    panel: true,
    pane: "board",
    moments: [...READ, "graded", "anchors", "verified"],
    target: ["tools"],
    reveal: { moments: ["copy"], target: ["copy"], pane: "page" },
  },
  {
    id: "versions",
    tag: "The Versions",
    note: "Every revision is kept with its word count and its reason: the draft's memory, filed like everything else.",
    accent: "var(--color-sage)",
    tab: "history",
    folioId: "folio-1",
    drawer: true,
    panel: true,
    pane: "board",
    moments: [...READ, "graded", "anchors", "verified"],
    target: ["versions"],
  },
];

/** Which tour stop explains a board tab the visitor opened themselves. */
const STOP_FOR_TAB: Record<PanelId, string> = {
  personas: "cast",
  rubric: "rubric",
  comments: "marginalia",
  citations: "apparatus",
  history: "versions",
  tools: "tools",
  // Only pieces with something on their story wall have this tab.
  story: "manuscript",
  // Nor this one, before a place is drawn.
  set: "manuscript",
};

/** How far into a stop (0 → 1) its second beat lands while scrolling. */
const BEAT_AT = 0.42;
/** How long a clicked stop holds its first beat before the second lands. */
const BEAT_MS = 1100;

const stopIndexOf = (id: string) =>
  Math.max(
    0,
    TOUR_STOPS.findIndex((stop) => stop.id === id),
  );

/**
 * Frame the stop's targets: slide each long column of the room so its
 * target is in view, then return the union of the targets' boxes at their
 * settled positions, relative to the room, or null when none is visible
 * (a phone showing another column).
 */
function frameTargets(room: HTMLElement, ids: string[]) {
  const frame = room.getBoundingClientRect();
  const els = ids.flatMap((id) =>
    Array.from(
      room.querySelectorAll<HTMLElement>(`[data-room-target~="${id}"]`),
    ),
  );
  const moved = new Map<HTMLElement, number>();
  for (const region of room.querySelectorAll<HTMLElement>(
    "[data-room-scroll]",
  )) {
    const inner = region.querySelector<HTMLElement>("[data-room-inner]");
    if (!inner) continue;
    const now = -new DOMMatrixReadOnly(getComputedStyle(inner).transform).m42;
    const inside = els.filter((el) => region.contains(el));
    let next = 0;
    if (inside.length) {
      const top0 = region.getBoundingClientRect().top - now;
      const top = Math.min(
        ...inside.map((el) => el.getBoundingClientRect().top - top0),
      );
      const bottom = Math.max(
        ...inside.map((el) => el.getBoundingClientRect().bottom - top0),
      );
      const view = region.clientHeight;
      const max = Math.max(0, inner.offsetHeight - view);
      if (bottom > view - 12)
        next = Math.min(max, Math.max(0, top - Math.min(40, view * 0.1)));
    }
    inner.style.setProperty("--room-shift", `${-next}px`);
    moved.set(region, now - next);
  }

  let box: { l: number; t: number; r: number; b: number } | null = null;
  for (const el of els) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    let dy = 0;
    for (const [region, delta] of moved) if (region.contains(el)) dy = delta;
    const t = r.top + dy;
    const b = r.bottom + dy;
    if (
      r.right <= frame.left + 8 ||
      r.left >= frame.right - 8 ||
      b <= frame.top + 8 ||
      t >= frame.bottom - 8
    )
      continue;
    box = box
      ? {
          l: Math.min(box.l, r.left),
          t: Math.min(box.t, t),
          r: Math.max(box.r, r.right),
          b: Math.max(box.b, b),
        }
      : { l: r.left, t, r: r.right, b };
  }
  if (!box) return null;
  const pad = 6;
  const l = Math.max(3, box.l - frame.left - pad);
  const t = Math.max(3, box.t - frame.top - pad);
  const r = Math.min(frame.width - 3, box.r - frame.left + pad);
  const b = Math.min(frame.height - 3, box.b - frame.top + pad);
  return { x: l, y: t, w: Math.max(24, r - l), h: Math.max(24, b - t) };
}

function placeSpot(room: HTMLElement, ids: string[]) {
  const spot = frameTargets(room, ids);
  if (!spot) {
    room.setAttribute("data-spot", "off");
    return;
  }
  room.setAttribute("data-spot", spot.y < 12 ? "inside" : "on");
  const set = (name: string, value: number) =>
    room.style.setProperty(name, `${Math.round(value)}px`);
  set("--sx", spot.x);
  set("--sy", spot.y);
  set("--sw", spot.w);
  set("--sh", spot.h);
  // The pointer rests inside the frame, low and to the right, like a hand
  // that has just pointed at the thing.
  set("--cx", spot.x + Math.min(spot.w - 18, Math.max(18, spot.w * 0.78)));
  set("--cy", spot.y + Math.min(spot.h - 14, Math.max(14, spot.h * 0.66)));
}

interface WorkspaceTourProps {
  /** Which stop the tour opens on. Defaults to the first stop. */
  initialStopId?: string;
}

/**
 * The room, working: a guided tour of the writing room driven by the page
 * scroll.
 *
 * With scroll motion the stage pins and each stretch of scrolling is one
 * stop: the room changes state (a folio opens, the board switches, an
 * editor's note appears, the rubric fills, a source checks out), a
 * spotlight and pointer frame the part being explained, and the narration
 * beside it changes. Every stop has two beats, so the room keeps moving
 * within a stop as well as between them.
 *
 * Without motion (reduced motion, no scripting, a window too short to hold
 * the stage) nothing pins and the same tour works by clicking: the index,
 * the arrows, and the room's own tabs and folios. In pinned mode those
 * controls scroll to their stop instead, so scroll and state always agree.
 */
export const WorkspaceTour = component$<WorkspaceTourProps>(
  ({ initialStopId }) => {
    const first = stopIndexOf(initialStopId ?? TOUR_STOPS[0].id);
    const start = TOUR_STOPS[first];
    const section = useSignal<HTMLElement>();
    const room = useSignal<HTMLElement>();
    const stopIndex = useSignal(first);
    // Server-rendered (and therefore no-JS) stops show their second beat:
    // the settled state is the complete one.
    const beat = useSignal(1);
    const pinned = useSignal(false);
    const tab = useSignal<PanelId>(start.tab);
    const folioId = useSignal(start.reveal?.folioId ?? start.folioId);
    const drawer = useSignal(start.drawer);
    const panel = useSignal(start.panel);
    const pane = useSignal<RoomPane>(start.reveal?.pane ?? start.pane);
    // Sceptique opens the cast's notes; after that, whichever editor the
    // visitor last picked stays open.
    const personaId = useSignal("devil");

    const stop = TOUR_STOPS[stopIndex.value] ?? TOUR_STOPS[0];
    const revealed = beat.value === 1 && !!stop.reveal;
    const moments = revealed
      ? [...stop.moments, ...(stop.reveal?.moments ?? [])]
      : stop.moments;
    const n = TOUR_STOPS.length;

    /** Put the room in a stop's state, at its first or second beat. */
    const apply = $((index: number, nextBeat: number) => {
      const s = TOUR_STOPS[index];
      const second = nextBeat === 1 && !!s.reveal;
      stopIndex.value = index;
      beat.value = nextBeat;
      tab.value = s.tab;
      folioId.value = (second && s.reveal?.folioId) || s.folioId;
      drawer.value = s.drawer;
      panel.value = s.panel;
      pane.value = (second && s.reveal?.pane) || s.pane;
    });

    /** Go to a stop: by scrolling when pinned, directly otherwise. */
    const goTo = $(async (index: number) => {
      const next = Math.min(n - 1, Math.max(0, index));
      if (pinned.value && section.value) {
        scrollSceneTo(section.value, (next + BEAT_AT * 0.6) / n);
        return;
      }
      await apply(next, 0);
    });

    // Scroll drives the tour while the stage is pinned.
    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(
      ({ cleanup }) => {
        const el = section.value;
        if (!el) return;
        const follow = (p: number, isPinned: boolean) => {
          pinned.value = isPinned;
          if (!isPinned) return;
          const raw = p * n;
          const index = Math.min(n - 1, Math.floor(raw));
          const nextBeat = raw - index >= BEAT_AT || p >= 1 ? 1 : 0;
          if (index !== stopIndex.value || nextBeat !== beat.value)
            void apply(index, nextBeat);
        };
        const onProgress = (event: Event) => {
          const { p, pinned: isPinned } = (
            event as CustomEvent<{ p: number; pinned: boolean }>
          ).detail;
          follow(p, isPinned);
        };
        el.addEventListener("scene:progress", onProgress);
        // The scroll engine may have started before this listener did.
        if (
          el.closest("[data-scroll-ready]") &&
          !el.hasAttribute("data-scene-static") &&
          el.style.getPropertyValue("--p")
        )
          follow(Number(el.style.getPropertyValue("--p")) || 0, true);
        else void apply(stopIndex.value, beat.value);
        cleanup(() => el.removeEventListener("scene:progress", onProgress));
      },
      { strategy: "document-ready" },
    );

    // A clicked stop lands its second beat after a moment, as scrolling
    // would; with reduced motion it lands at once.
    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(({ track, cleanup }) => {
      const index = track(() => stopIndex.value);
      const current = track(() => beat.value);
      const isPinned = track(() => pinned.value);
      if (isPinned || current === 1) return;
      const reduce = window.matchMedia(
        "(prefers-reduced-motion: reduce)",
      ).matches;
      const timer = window.setTimeout(
        () => {
          if (stopIndex.value === index && !pinned.value) void apply(index, 1);
        },
        reduce ? 0 : BEAT_MS,
      );
      cleanup(() => window.clearTimeout(timer));
    });

    // The spotlight and pointer follow the room's state, then settle once
    // the rails and panes have finished moving.
    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(({ track, cleanup }) => {
      const index = track(() => stopIndex.value);
      const second = track(() => beat.value) === 1;
      track(() => tab.value);
      track(() => folioId.value);
      track(() => drawer.value);
      track(() => panel.value);
      track(() => pane.value);
      track(() => personaId.value);
      const el = room.value;
      if (!el) return;
      const s = TOUR_STOPS[index];
      const ids = (second && s.reveal?.target) || s.target;
      const place = () => placeSpot(el, ids);
      let frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(place);
      });
      const settle = window.setTimeout(place, 560);
      const ro = new ResizeObserver(place);
      ro.observe(el);
      cleanup(() => {
        cancelAnimationFrame(frame);
        window.clearTimeout(settle);
        ro.disconnect();
      });
    });

    return (
      <section
        ref={section}
        class="walk"
        data-scene="pin"
        data-scene-emit
        style={{ "--n": n }}
        aria-label="A guided tour of the writing room"
      >
        <div class="walk__stage" data-scene-stage>
          <div class="walk__grid" style={{ "--accent": stop.accent }}>
            <div class="walk__story">
              <p class="walk__kicker">
                <span>A tour of the room</span>
                <span class="walk__count">
                  {String(stopIndex.value + 1).padStart(2, "0")} /{" "}
                  {String(n).padStart(2, "0")}
                </span>
              </p>
              <div class="walk__card" key={stop.id} aria-live="polite">
                <span class="walk__numeral" aria-hidden="true">
                  {folioNumeral(stopIndex.value)}
                </span>
                <h3 class="walk__tag">{stop.tag}</h3>
                <p class="walk__note">{stop.note}</p>
              </div>

              <nav
                class="walk__nav"
                aria-label="Tour stops"
                style={{ "--done": (stopIndex.value + 1) / n }}
              >
                <ol class="walk__index">
                  {TOUR_STOPS.map((candidate, index) => (
                    <li key={candidate.id}>
                      <button
                        type="button"
                        class={[
                          "walk__stop focus-ring",
                          {
                            "is-active": index === stopIndex.value,
                            "is-past": index < stopIndex.value,
                          },
                        ]}
                        style={{ "--stop-accent": candidate.accent }}
                        aria-current={
                          index === stopIndex.value ? "step" : undefined
                        }
                        onClick$={() => goTo(index)}
                      >
                        <span class="walk__stop-num" aria-hidden="true">
                          {folioNumeral(index)}
                        </span>
                        <span class="walk__stop-tag">{candidate.tag}</span>
                      </button>
                    </li>
                  ))}
                </ol>
                <div class="walk__controls">
                  <button
                    type="button"
                    class="walk__arrow focus-ring"
                    aria-label="Previous tour stop"
                    disabled={stopIndex.value === 0}
                    onClick$={() => goTo(stopIndex.value - 1)}
                  >
                    ←
                  </button>
                  <span class="walk__hint">
                    {pinned.value ? "Scroll to walk the room" : "Pick a stop"}
                  </span>
                  <button
                    type="button"
                    class="walk__arrow focus-ring"
                    aria-label="Next tour stop"
                    disabled={stopIndex.value === n - 1}
                    onClick$={() => goTo(stopIndex.value + 1)}
                  >
                    →
                  </button>
                </div>
              </nav>
            </div>

            <div class="walk__room" ref={room} data-spot="off">
              <WorkspacePreview
                tab={tab.value}
                folioId={folioId.value}
                drawer={drawer.value}
                panel={panel.value}
                pane={pane.value}
                moments={moments}
                personaId={personaId.value}
                onTabChange$={(next) => {
                  tab.value = next;
                  pane.value = "board";
                  void goTo(stopIndexOf(STOP_FOR_TAB[next]));
                }}
                onFolioChange$={(next) => {
                  // A folio is the visitor's to open at any stop; settle the
                  // stop so its own second beat doesn't open another.
                  folioId.value = next;
                  if (!pinned.value) beat.value = 1;
                }}
                onDrawerChange$={(next) => {
                  drawer.value = next;
                  pane.value = next ? "drawer" : "page";
                }}
                onPanelChange$={(next) => {
                  panel.value = next;
                  pane.value = next ? "board" : "page";
                }}
                onPersonaChange$={async (next) => {
                  personaId.value = next;
                  // The note opens at the Cast stop; picking an editor
                  // elsewhere goes there.
                  if (stop.id === "cast") {
                    if (!pinned.value) beat.value = 1;
                    return;
                  }
                  const cast = stopIndexOf("cast");
                  if (pinned.value && section.value)
                    scrollSceneTo(section.value, (cast + 0.7) / n);
                  else await apply(cast, 1);
                }}
              />
              <div class="walk__spot" aria-hidden="true">
                <span class="walk__spot-label">
                  {folioNumeral(stopIndex.value)} · {stop.tag}
                </span>
              </div>
              <div class="walk__cursor" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="26" height="26">
                  <path
                    d="M5 3l14 8.2-6.3 1.4 3.6 6.6-2.6 1.4-3.6-6.6L5 18.6z"
                    fill="var(--color-ink)"
                    stroke="var(--color-paper)"
                    stroke-width="1.4"
                    stroke-linejoin="round"
                  />
                </svg>
                {revealed && <span class="walk__tap" key={`${stop.id}-tap`} />}
              </div>
            </div>
          </div>
        </div>
      </section>
    );
  },
);
