import { component$, useSignal, useVisibleTask$ } from "@qwik.dev/core";
import printUrl from "~/media/hero-garden-type.webp?url";
import { MOTION_CHANGE_EVENT, REDUCED_MOTION_QUERY } from "~/utils/motion";
import { readGardenSettings } from "./garden-print-settings";
import type { GardenPrintControls } from "./garden-print-timeline";

/** The same printed plate underlies the live artwork and its static reading. */
export const HeroArtwork = component$((props: Partial<GardenPrintControls>) => {
  const plate = useSignal<HTMLDivElement>();
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(
    async ({ cleanup }) => {
      const el = plate.value;
      const print = el?.querySelector("img");
      const layer = el?.querySelector<HTMLElement>(".hero-engraving__type");
      if (!el || !print || !layer) return;
      const lifetime = new AbortController();
      cleanup(() => lifetime.abort());
      try {
        await print.decode();
      } catch {
        return;
      }
      if (lifetime.signal.aborted || !el.isConnected) return;
      el.setAttribute("data-developed", "");
      if (!("IntersectionObserver" in window)) return;

      const reduced = window.matchMedia(REDUCED_MOTION_QUERY);
      let inView = false;
      let running: AbortController | undefined;
      const saved = readGardenSettings();
      const controls = (): GardenPrintControls => ({
        settings: props.settings ?? saved,
        paused: props.paused ?? false,
        replay: props.replay ?? 0,
      });
      const head = { progress: 0, replay: props.replay ?? 0 };

      const start = async (session: AbortController) => {
        try {
          const { animateGardenPrint } = await import("./garden-print-sketch");
          if (!session.signal.aborted) {
            animateGardenPrint(layer, print, session.signal, controls, head);
          }
        } catch {
          session.abort(); // The server-rendered print stays in place.
        }
      };
      const sync = () => {
        if (
          !inView ||
          document.hidden ||
          reduced.matches ||
          document.documentElement.dataset.motion !== "full"
        ) {
          running?.abort();
          running = undefined;
        } else if (!running && !lifetime.signal.aborted) {
          running = new AbortController();
          void start(running);
        }
      };
      const observer = new IntersectionObserver((entries) => {
        inView = entries[entries.length - 1].isIntersecting;
        sync();
      });
      observer.observe(el);
      const { signal } = lifetime;
      window.addEventListener(MOTION_CHANGE_EVENT, sync, { signal });
      reduced.addEventListener("change", sync, { signal });
      document.addEventListener("visibilitychange", sync, { signal });
      signal.addEventListener(
        "abort",
        () => {
          observer.disconnect();
          running?.abort();
        },
        { once: true },
      );
    },
    { strategy: "document-ready" },
  );

  return (
    <div
      ref={plate}
      class="landing-hero__photo hero-engraving"
      aria-hidden="true"
      style={{ "--engraving": `url("${printUrl}")` }}
    >
      <img
        src={printUrl}
        width={1200}
        height={800}
        alt=""
        fetchPriority="high"
        decoding="async"
      />
      <span class="hero-engraving__type" />
    </div>
  );
});
