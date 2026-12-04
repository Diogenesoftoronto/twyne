import {
  $,
  component$,
  useSignal,
  useVisibleTask$,
  type Component,
} from "@qwik.dev/core";
import { useGT, useTranslate } from "gt-qwik";
import { translate } from "gt-qwik/runtime";
import type { TwyneIconName } from "../../utils/icon-system";
import { Icon } from "../ui/icon";
import {
  FieldnoteArrival,
  FieldnoteDesk,
  FieldnoteRelease,
  FieldnoteReleaseCheck,
  MarshDomain,
  MarshPublications,
  MarshReview,
  MarshStyleBook,
  OrchardKdp,
  OrchardReaderNotes,
  OrchardReaders,
  OrchardReadiness,
  type JourneyViewProps,
} from "./journey-views";
import { allowsMotion } from "../../utils/motion";
import { scrollSceneTo } from "./scroll-scenes";
import "./landing-journey.css";

export interface Journey {
  /** Anchor and DOM id suffix: `#walk-<id>` opens this walkthrough. */
  id: string;
  /** Key under `walk.` in the landing dictionary. */
  copy: "fieldnote" | "marsh" | "orchard";
  /**
   * Whether what the walkthrough shows can be used today. Every journey here
   * is Twyne Publishing work from the publishing lab, so all are "coming".
   */
  availability: "today" | "coming";
  /** Marks the tab, and the audience card that links to it. */
  icon: TwyneIconName;
  views: Component<JourneyViewProps>[];
}

/**
 * The three walkthroughs, one per audience. Each step's narration lives at
 * `walk.<copy>.s<n>Title|Body`; the view at the same index is the
 * product screen for that step.
 */
export const JOURNEYS: Journey[] = [
  {
    id: "fieldnote",
    copy: "fieldnote",
    availability: "coming",
    icon: "feather",
    views: [
      FieldnoteArrival,
      FieldnoteDesk,
      FieldnoteReleaseCheck,
      FieldnoteRelease,
    ],
  },
  {
    id: "marsh-lane",
    copy: "marsh",
    availability: "coming",
    icon: "buildings",
    views: [MarshStyleBook, MarshReview, MarshPublications, MarshDomain],
  },
  {
    id: "orchard",
    copy: "orchard",
    availability: "coming",
    icon: "book-open",
    views: [OrchardReadiness, OrchardReaders, OrchardReaderNotes, OrchardKdp],
  },
];

type Device = "desktop" | "mobile";

/** Where each journey's first step falls among all the steps, in order. */
const OFFSETS = JOURNEYS.map((_, ji) =>
  JOURNEYS.slice(0, ji).reduce((sum, j) => sum + j.views.length, 0),
);
const TOTAL_STEPS = JOURNEYS.reduce((sum, j) => sum + j.views.length, 0);

/** The journey and step a point on the pinned scroll belongs to. */
const stepAt = (p: number) => {
  const g = Math.min(TOTAL_STEPS - 1, Math.max(0, Math.floor(p * TOTAL_STEPS)));
  let journey = JOURNEYS.length - 1;
  while (journey > 0 && OFFSETS[journey] > g) journey--;
  return { journey, step: g - OFFSETS[journey] };
};

const wait = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * The demonstration pointer's moves, shared by the Show me demonstration
 * and the scroll-driven walkthrough. Its position lives on the element, so
 * either can pick it up where the other left it.
 */
function pointerMoves(root: HTMLElement, pointer: HTMLElement) {
  const at = {
    x: Number(pointer.dataset.x ?? root.clientWidth / 2),
    y: Number(pointer.dataset.y ?? root.clientHeight / 2),
  };
  const put = () => {
    pointer.dataset.x = String(at.x);
    pointer.dataset.y = String(at.y);
    pointer.style.transform = `translate(${at.x}px, ${at.y}px)`;
  };
  const glide = async (target: Element) => {
    const frame = root.getBoundingClientRect();
    const box = target.getBoundingClientRect();
    const to = {
      x: box.left + box.width / 2 - frame.left,
      y: box.top + box.height / 2 - frame.top,
    };
    const far = Math.hypot(to.x - at.x, to.y - at.y);
    const motion = pointer.animate(
      [
        { transform: `translate(${at.x}px, ${at.y}px)` },
        { transform: `translate(${to.x}px, ${to.y}px)` },
      ],
      {
        duration: Math.max(380, Math.min(1100, far * 2.2)),
        easing: "cubic-bezier(0.45, 0, 0.2, 1)",
      },
    );
    await motion.finished.catch(() => undefined);
    at.x = to.x;
    at.y = to.y;
    put();
  };
  const press = async (target: HTMLElement, alive: () => boolean) => {
    pointer.dataset.pressing = "";
    await wait(240);
    delete pointer.dataset.pressing;
    if (alive()) target.click();
  };
  // Bring a control into its own screen's view without moving the page.
  const reveal = async (view: HTMLElement, target: HTMLElement) => {
    const frame = view.getBoundingClientRect();
    const box = target.getBoundingClientRect();
    if (box.top >= frame.top + 8 && box.bottom <= frame.bottom - 8) return;
    view.scrollTo({
      top:
        view.scrollTop +
        (box.top - frame.top) -
        (frame.height - box.height) / 2,
      behavior: "smooth",
    });
    await wait(450);
  };
  const stop = () => {
    for (const motion of pointer.getAnimations()) motion.cancel();
    delete pointer.dataset.pressing;
  };
  return { put, glide, press, reveal, stop };
}

const usable = (control: HTMLElement) =>
  control.getClientRects().length > 0 &&
  !(control as HTMLButtonElement).disabled;

/**
 * What the active screen is about: its first marked control. A screen whose
 * only marked control moves the walkthrough on gets pointed at, not pressed,
 * since pinned the scroll is what moves it on.
 */
const demoTarget = (panel: HTMLElement) => {
  const view = panel.querySelector<HTMLElement>(".jw-view.is-active");
  if (!view) return null;
  const marked = Array.from(
    view.querySelectorAll<HTMLElement>("[data-demo]"),
  ).filter(usable);
  const action = marked.find((c) => c.dataset.demo !== "next");
  if (action) return { view, target: action, press: true };
  const next = marked.find((c) => c.dataset.demo === "next");
  return next ? { view, target: next, press: false } : null;
};

export const JourneyWalkthrough = component$(() => {
  const t = useTranslate();
  const gt = useGT();
  const journeyIndex = useSignal(0);
  // Each walkthrough remembers its own step, so switching tabs and back
  // returns to where the visitor left it.
  const steps = useSignal<number[]>(JOURNEYS.map(() => 0));
  const device = useSignal<Device>("desktop");
  const announcement = useSignal("");
  const stage = useSignal<HTMLElement>();
  // A demonstration pointer walks the current journey: it glides to the
  // control each screen is about, presses it, and moves on to the next step.
  const playing = useSignal(false);
  const root = useSignal<HTMLElement>();
  // On wide screens with motion allowed, the walkthrough is a pinned scene:
  // scrolling the page walks every journey step by step, and every control
  // that changes the step scrolls the page there instead.
  const pinned = useSignal(false);

  const announce = $((journey: number, step: number) => {
    const j = JOURNEYS[journey];
    // Handlers capture the serializable GT state, never the render-only `t`.
    announcement.value = translate(gt, "walk.announce", {
      journey: translate(gt, `walk.${j.copy}.tab`),
      current: step + 1,
      total: j.views.length,
      title: translate(gt, `walk.${j.copy}.s${step + 1}Title`),
    });
  });

  /** Scroll the pinned scene to the middle of a step's stretch. */
  const seek = $(
    (journey: number, step: number, behavior: ScrollBehavior = "smooth") => {
      if (!root.value) return;
      scrollSceneTo(
        root.value,
        (OFFSETS[journey] + step + 0.5) / TOTAL_STEPS,
        behavior,
      );
    },
  );

  const goToStep = $((journey: number, step: number) => {
    const clamped = Math.max(
      0,
      Math.min(JOURNEYS[journey].views.length - 1, step),
    );
    if (pinned.value) {
      void seek(journey, clamped);
      return;
    }
    const next = [...steps.value];
    next[journey] = clamped;
    steps.value = next;
    void announce(journey, clamped);
  });

  const selectJourney = $((index: number, focus = false) => {
    const next = (index + JOURNEYS.length) % JOURNEYS.length;
    if (pinned.value) {
      void seek(next, 0);
    } else {
      journeyIndex.value = next;
      void announce(next, steps.value[next]);
    }
    if (focus) {
      document
        .getElementById(`walk-tab-${JOURNEYS[next].id}`)
        ?.focus({ preventScroll: pinned.value });
    }
  });

  // The scroll engine reports where the page is in the pinned scene; the
  // step on screen follows it. Without pinning nothing arrives and the
  // walkthrough is driven by its own controls.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    const el = root.value;
    if (!el) return;
    let first = true;
    const onProgress = (event: Event) => {
      const { p, pinned: isPinned } = (
        event as CustomEvent<{ p: number; pinned: boolean }>
      ).detail;
      pinned.value = isPinned;
      if (!isPinned) return;
      if (first) {
        first = false;
        // A `#walk-<id>` link landed on the stacked panels: go to its journey.
        const match = JOURNEYS.findIndex(
          (journey) => location.hash === `#walk-${journey.id}`,
        );
        if (match > 0) {
          void seek(match, 0, "auto");
          return;
        }
      }
      const at = stepAt(p);
      if (journeyIndex.value !== at.journey) journeyIndex.value = at.journey;
      if (steps.value[at.journey] !== at.step) {
        const next = [...steps.value];
        next[at.journey] = at.step;
        steps.value = next;
      }
    };
    el.addEventListener("scene:progress", onProgress);
    cleanup(() => el.removeEventListener("scene:progress", onProgress));
  });

  // `#walk-<id>` links (from the audience cards, or shared) open that
  // walkthrough. The anchor itself is the tab panel, so the browser has
  // already scrolled to it.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    const fromHash = () => {
      const match = JOURNEYS.findIndex(
        (journey) => location.hash === `#walk-${journey.id}`,
      );
      if (match < 0) return;
      if (pinned.value) void seek(match, 0, "auto");
      else journeyIndex.value = match;
    };
    fromHash();
    window.addEventListener("hashchange", fromHash);
    cleanup(() => window.removeEventListener("hashchange", fromHash));
  });

  // The demonstration starts by itself the first time the walkthrough is
  // properly on screen, where ambient motion is welcome, and stops for good
  // once it scrolls away. The Show me button plays it again.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    const el = stage.value;
    if (!el || !("IntersectionObserver" in window)) return;
    let started = false;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.6) {
            // Pinned, the scroll is the demonstration: never move the page
            // by itself.
            // Read from the page: the first progress event can arrive after
            // this does.
            const pinnedNow =
              pinned.value ||
              (!!el.closest("[data-scroll-ready]") &&
                !el.closest(".jw")?.hasAttribute("data-scene-static"));
            if (!started && allowsMotion("ambient") && !pinnedNow)
              playing.value = true;
            started = true;
          } else if (!entry.isIntersecting) playing.value = false;
        }
      },
      { threshold: [0, 0.6] },
    );
    observer.observe(el);
    cleanup(() => observer.disconnect());
  });

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    const on = track(() => playing.value);
    const frame = stage.value;
    const pointer = frame?.querySelector<HTMLElement>(".jw-pointer");
    if (!frame || !pointer) return;
    if (!on) {
      pointer.hidden = true;
      return;
    }
    if (!allowsMotion("feedback")) {
      playing.value = false;
      return;
    }
    let alive = true;
    const moves = pointerMoves(frame, pointer);
    const { put, glide, reveal } = moves;
    const press = (target: HTMLElement) => moves.press(target, () => alive);
    const run = async () => {
      put();
      pointer.hidden = false;
      await wait(600);
      while (alive) {
        const panel = frame.querySelector<HTMLElement>(".jw-panel.is-active");
        if (!panel) break;
        const views = Array.from(
          panel.querySelectorAll<HTMLElement>(".jw-view"),
        );
        const step = () =>
          views.findIndex((view) => view.classList.contains("is-active"));
        const index = step();
        const view = views[index];
        if (!view) break;
        // What the screen is about first, then whatever moves it on.
        const marked = Array.from(
          view.querySelectorAll<HTMLElement>("[data-demo]"),
        ).filter(usable);
        const targets = [
          ...marked.filter((c) => c.dataset.demo !== "next").slice(0, 1),
          ...marked.filter((c) => c.dataset.demo === "next").slice(0, 1),
        ];
        for (const target of targets) {
          await reveal(view, target);
          if (!alive) return;
          await glide(target);
          if (!alive) return;
          await press(target);
          await wait(1200);
          if (!alive) return;
          if (step() !== index) break;
        }
        if (step() !== index) continue;
        // The last screen of a journey is where the demonstration ends.
        if (index >= views.length - 1) break;
        const next = panel.querySelector<HTMLElement>(".jw-button--primary");
        if (!next) break;
        await glide(next);
        if (!alive) return;
        await press(next);
        await wait(900);
        // Pinned, "next" scrolls the page there: wait for the step to land.
        for (let tries = 0; alive && step() === index && tries < 30; tries++)
          await wait(100);
      }
      if (alive) playing.value = false;
    };
    void run();
    // The visitor takes over the moment they touch anything themselves.
    const takeOver = (event: Event) => {
      if (!event.isTrusted) return;
      if ((event.target as Element | null)?.closest?.(".jw-demo")) return;
      playing.value = false;
    };
    const walkthrough = frame.closest<HTMLElement>(".jw") ?? frame;
    walkthrough.addEventListener("pointerdown", takeOver, true);
    walkthrough.addEventListener("keydown", takeOver, true);
    // Pinned, the demonstration scrolls the page; the visitor scrolling
    // themselves takes over too.
    window.addEventListener("wheel", takeOver, { passive: true });
    window.addEventListener("touchmove", takeOver, { passive: true });
    cleanup(() => {
      alive = false;
      moves.stop();
      pointer.hidden = true;
      walkthrough.removeEventListener("pointerdown", takeOver, true);
      walkthrough.removeEventListener("keydown", takeOver, true);
      window.removeEventListener("wheel", takeOver);
      window.removeEventListener("touchmove", takeOver);
    });
  });

  // Pinned, each step the scroll arrives at is shown the same way the
  // demonstration shows it: once the page settles on a step, the pointer
  // glides to what the screen is about and presses it. Scrolling on before
  // it gets there cancels it.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    const isPinned = track(() => pinned.value);
    const journey = track(() => journeyIndex.value);
    track(() => steps.value[journey]);
    const busy = track(() => playing.value);
    const frame = stage.value;
    const pointer = frame?.querySelector<HTMLElement>(".jw-pointer");
    if (!frame || !pointer || busy) return;
    if (!isPinned || !allowsMotion("feedback")) {
      pointer.hidden = true;
      return;
    }
    let alive = true;
    const moves = pointerMoves(frame, pointer);
    const timer = setTimeout(async () => {
      const panel = frame.querySelector<HTMLElement>(".jw-panel.is-active");
      const demo = panel ? demoTarget(panel) : null;
      if (!demo || !alive) return;
      moves.put();
      pointer.hidden = false;
      await moves.reveal(demo.view, demo.target);
      if (!alive) return;
      await moves.glide(demo.target);
      if (!alive || !demo.press) return;
      await moves.press(demo.target, () => alive);
    }, 650);
    cleanup(() => {
      alive = false;
      clearTimeout(timer);
      moves.stop();
    });
  });

  return (
    <div
      class="jw"
      ref={root}
      data-device={device.value}
      data-scene="pin"
      data-scene-emit
      data-scene-media="(min-width: 1024px)"
      style={`--journeys: ${JOURNEYS.length}; --steps: ${TOTAL_STEPS}`}
    >
      <div class="jw-pin" data-scene-stage>
        <div class="jw-controls">
          <div class="jw-tabs" role="tablist" aria-label={t("walk.tabsLabel")}>
            {JOURNEYS.map((journey, index) => {
              const selected = index === journeyIndex.value;
              return (
                <button
                  key={journey.id}
                  type="button"
                  role="tab"
                  id={`walk-tab-${journey.id}`}
                  class="jw-tab"
                  aria-selected={selected}
                  aria-controls={`walk-${journey.id}`}
                  tabIndex={selected ? 0 : -1}
                  onClick$={() => selectJourney(index)}
                  onKeyDown$={(event) => {
                    if (event.key === "ArrowRight")
                      selectJourney(index + 1, true);
                    else if (event.key === "ArrowLeft")
                      selectJourney(index - 1, true);
                    else if (event.key === "Home") selectJourney(0, true);
                    else if (event.key === "End")
                      selectJourney(JOURNEYS.length - 1, true);
                  }}
                >
                  <span class="jw-tab__icon">
                    <Icon
                      name={journey.icon}
                      size={20}
                      weight={selected ? "Filled" : "Outline"}
                    />
                  </span>
                  <span class="jw-tab__name">
                    {t(`walk.${journey.copy}.tab`)}
                  </span>
                  <span class="jw-tab__sub">
                    {t(`walk.${journey.copy}.tabSub`)}
                  </span>
                  {/* Pinned: how far the scroll has carried this piece. */}
                  <span
                    class="jw-tab__track"
                    style={`--k: ${index}; --n: ${journey.views.length}; --o: ${OFFSETS[index]}`}
                    aria-hidden="true"
                  >
                    <i />
                  </span>
                </button>
              );
            })}
          </div>
          <div class="jw-tools">
            <button
              type="button"
              class="jw-demo"
              aria-pressed={playing.value}
              onClick$={() => {
                // Asked for at the end of a journey, it plays from the start.
                const journey = journeyIndex.value;
                if (
                  !playing.value &&
                  steps.value[journey] >= JOURNEYS[journey].views.length - 1
                )
                  void goToStep(journey, 0);
                playing.value = !playing.value;
              }}
            >
              <Icon name={playing.value ? "pause" : "play"} />
              {playing.value ? t("walk.demoPause") : t("walk.demoPlay")}
            </button>
            <div
              class="jw-device"
              role="group"
              aria-label={t("walk.viewLabel")}
            >
              {(["desktop", "mobile"] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  class="jw-device__option"
                  aria-pressed={device.value === option}
                  onClick$={() => (device.value = option)}
                >
                  <Icon name={option === "desktop" ? "monitor" : "mobile"} />
                  {t(`walk.${option}`)}
                </button>
              ))}
            </div>
          </div>
        </div>

        <p class="jw-note">
          <Icon name="info-circle" />
          <span>{t("walk.note")}</span>
        </p>

        <div class="jw-stage" ref={stage}>
          {/* The demonstration pointer. It is only a picture of a cursor: the
            controls it presses are the same ones the visitor can press. */}
          <span class="jw-pointer" aria-hidden="true" hidden>
            <svg viewBox="0 0 24 24" width="24" height="24">
              <path d="M5 3l14 7.6-6.1 1.5 3.5 6.5-2.6 1.4-3.5-6.6L6 18.2z" />
            </svg>
          </span>
          {JOURNEYS.map((journey, ji) => {
            const active = ji === journeyIndex.value;
            const current = steps.value[ji];
            const total = journey.views.length;
            const last = current === total - 1;
            const nextJourney = JOURNEYS[ji + 1];
            return (
              <section
                key={journey.id}
                id={`walk-${journey.id}`}
                role="tabpanel"
                aria-labelledby={`walk-tab-${journey.id}`}
                class={["jw-panel", active ? "is-active" : ""]}
                inert={!active}
              >
                <div class="jw-narration">
                  <div class="jw-stack">
                    {journey.views.map((_, si) => (
                      <div
                        key={si}
                        class={["jw-step", si === current ? "is-active" : ""]}
                        inert={si !== current}
                      >
                        <h3 class="jw-step__title">
                          <span class="jw-step__numeral" aria-hidden="true">
                            {["I", "II", "III", "IV", "V", "VI"][si]}
                          </span>{" "}
                          {t(`walk.${journey.copy}.s${si + 1}Title`)}
                        </h3>
                        <p class="jw-step__body">
                          {t(`walk.${journey.copy}.s${si + 1}Body`)}
                        </p>
                      </div>
                    ))}
                  </div>
                  <div class="jw-nav">
                    <ol class="jw-dots" aria-label={t("walk.stepsLabel")}>
                      {journey.views.map((_, si) => (
                        <li key={si}>
                          <button
                            type="button"
                            class="jw-dot"
                            aria-current={si === current ? "step" : undefined}
                            aria-label={t("walk.stepButton", {
                              number: si + 1,
                              title: t(`walk.${journey.copy}.s${si + 1}Title`),
                            })}
                            onClick$={() => goToStep(ji, si)}
                          />
                        </li>
                      ))}
                    </ol>
                    <div class="jw-buttons">
                      <button
                        type="button"
                        class="jw-button jw-button--icon"
                        aria-label={t("walk.back")}
                        disabled={current === 0}
                        onClick$={() => goToStep(ji, current - 1)}
                      >
                        <Icon name="arrow-left" size={18} />
                      </button>
                      {!last ? (
                        <button
                          type="button"
                          class="jw-button jw-button--primary"
                          onClick$={() => goToStep(ji, current + 1)}
                        >
                          {t("walk.next")}
                          <Icon name="arrow-right" size={18} />
                        </button>
                      ) : nextJourney ? (
                        <button
                          type="button"
                          class="jw-button jw-button--primary"
                          onClick$={() => selectJourney(ji + 1, true)}
                        >
                          {t("walk.nextJourney", {
                            name: t(`walk.${nextJourney.copy}.tab`),
                          })}
                          <Icon name="arrow-right" size={18} />
                        </button>
                      ) : (
                        <button
                          type="button"
                          class="jw-button jw-button--primary"
                          onClick$={() => goToStep(ji, 0)}
                        >
                          <Icon name="refresh" size={18} />
                          {t("walk.restart")}
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div class="jw-product">
                  <div class="jw-frame">
                    <div class="jw-screen">
                      {journey.views.map((View, si) => {
                        const shown = si === current;
                        return (
                          <div
                            key={si}
                            class={["jw-view", shown ? "is-active" : ""]}
                            inert={!shown}
                            role="region"
                            tabIndex={shown && active ? 0 : -1}
                            aria-label={t("walk.screenLabel", {
                              title: t(`walk.${journey.copy}.s${si + 1}Title`),
                            })}
                          >
                            <View
                              onAdvance$={
                                si < total - 1
                                  ? $(() => goToStep(ji, si + 1))
                                  : undefined
                              }
                            />
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </section>
            );
          })}
        </div>
      </div>

      <p class="sr-only" aria-live="polite">
        {announcement.value}
      </p>
    </div>
  );
});
