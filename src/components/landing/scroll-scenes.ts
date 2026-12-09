/**
 * Scroll scenes for the landing page.
 *
 * One passive scroll listener and one rAF per frame write a progress value,
 * `--p` (0 → 1), onto every `[data-scene]` element. All the choreography
 * (pinned stages, the horizontal plate track, scrubbed zooms and the stamp)
 * lives in CSS as functions of `--p`, so the page stays a plain document and
 * the motion is a progressive enhancement layered over it.
 *
 * Modes, set by the attribute value:
 *   pin   a tall section with a sticky stage: 0 when its top meets the
 *         viewport top, 1 when its bottom meets the viewport bottom.
 *   enter 0 as the top edge enters at the bottom, 1 when it reaches the top.
 *   exit  0 at rest at the top of the page, 1 once it has scrolled away.
 *   pass  0 entering at the bottom, 1 leaving at the top.
 *
 * A pin scene's sticky stage carries `data-scene-stage`. When the stage's
 * content cannot fit the viewport (a short laptop window, a large text
 * size), the scene gets `data-scene-static`: CSS unpins it and it reads as a
 * normal section with everything shown, rather than pushing its own title
 * and controls off-screen.
 *
 * `data-scene-media` limits a pin scene to a media query; elsewhere it is
 * static. A pin scene with `data-scene-emit` also dispatches `scene:progress`
 * (detail `{ p, pinned }`) whenever its progress or pinning changes, for a
 * component that steps through content as the page scrolls.
 *
 * `data-scene-track` inside a pin scene marks a horizontal track: its
 * overflow is measured into `--track-shift` (px) so CSS can slide it.
 *
 * The root also receives `--page-p`, overall scroll progress, for the dock.
 */
export function startScrollScenes(root: HTMLElement): () => void {
  const scenes = Array.from(root.querySelectorAll<HTMLElement>("[data-scene]"));
  const tracks = Array.from(
    root.querySelectorAll<HTMLElement>("[data-scene-track]"),
  );
  const castStrip = root.querySelector<HTMLElement>("[data-cast-strip]");
  const castScene = castStrip?.closest("[data-scene]");
  let frame = 0;
  let vh = window.innerHeight;
  const emitted = new WeakMap<HTMLElement, string>();

  const clamp = (n: number) => (n < 0 ? 0 : n > 1 ? 1 : n);

  const fit = () => {
    for (const el of scenes) {
      if (el.dataset.scene !== "pin") continue;
      const stage = el.querySelector<HTMLElement>("[data-scene-stage]");
      if (!stage) continue;
      // Measure in the pinned layout, then decide. Both happen before the
      // next paint, so a scene that does not fit never flashes pinned.
      el.removeAttribute("data-scene-static");
      const media = el.dataset.sceneMedia;
      if (
        (media && !window.matchMedia(media).matches) ||
        stage.scrollHeight > stage.clientHeight + 2
      ) {
        el.setAttribute("data-scene-static", "");
      }
    }
  };

  const measure = () => {
    vh = window.innerHeight;
    fit();
    for (const track of tracks) {
      const viewport = track.parentElement?.clientWidth ?? window.innerWidth;
      const shift = Math.max(0, track.scrollWidth - viewport);
      track.style.setProperty("--track-shift", String(shift));
    }
  };

  const update = () => {
    frame = 0;
    for (const el of scenes) {
      const r = el.getBoundingClientRect();
      let p: number;
      switch (el.dataset.scene) {
        case "pin": {
          if (el.hasAttribute("data-scene-static")) {
            p = 1;
            break;
          }
          const travel = r.height - vh;
          p = travel > 0 ? -r.top / travel : r.top < 0 ? 1 : 0;
          break;
        }
        case "enter":
          p = (vh - r.top) / vh;
          break;
        case "exit":
          p = -r.top / Math.max(1, r.height);
          break;
        default:
          p = (vh - r.top) / (vh + r.height);
      }
      const value = clamp(p).toFixed(4);
      el.style.setProperty("--p", value);
      if (
        el === castScene &&
        castStrip &&
        !castStrip.matches(":focus-within") &&
        !castStrip.querySelector("button:hover")
      ) {
        castStrip.scrollLeft =
          clamp(p) * (castStrip.scrollWidth - castStrip.clientWidth);
      }
      if (el.hasAttribute("data-scene-emit")) {
        const pinned = !el.hasAttribute("data-scene-static");
        const key = `${value}:${pinned}`;
        if (emitted.get(el) !== key) {
          emitted.set(el, key);
          el.dispatchEvent(
            new CustomEvent("scene:progress", {
              detail: { p: Number(value), pinned },
            }),
          );
        }
      }
    }
    const doc = document.documentElement;
    const max = doc.scrollHeight - vh;
    root.style.setProperty(
      "--page-p",
      (max > 0 ? clamp(window.scrollY / max) : 0).toFixed(4),
    );
  };

  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(update);
  };
  // Phones resize the viewport as the address bar slides; only a width
  // change (rotation, a desktop window) can change what fits.
  let width = window.innerWidth;
  const onResize = () => {
    if (window.innerWidth !== width || Math.abs(window.innerHeight - vh) > 120)
      measure();
    width = window.innerWidth;
    schedule();
  };
  const onTrackResize = () => {
    for (const track of tracks) {
      const viewport = track.parentElement?.clientWidth ?? window.innerWidth;
      track.style.setProperty(
        "--track-shift",
        String(Math.max(0, track.scrollWidth - viewport)),
      );
    }
    schedule();
  };

  measure();
  update();
  window.addEventListener("scroll", schedule, { passive: true });
  window.addEventListener("resize", onResize, { passive: true });
  // Fonts and lazy previews change the track width after first measure.
  const ro =
    "ResizeObserver" in window ? new ResizeObserver(onTrackResize) : undefined;
  for (const track of tracks) ro?.observe(track);
  // Webfonts can change whether a stage fits.
  void document.fonts?.ready.then(() => {
    measure();
    schedule();
  });

  return () => {
    window.removeEventListener("scroll", schedule);
    window.removeEventListener("resize", onResize);
    ro?.disconnect();
    if (frame) cancelAnimationFrame(frame);
    for (const el of scenes) {
      el.removeAttribute("data-scene-static");
      el.style.removeProperty("--p");
      if (el.hasAttribute("data-scene-emit"))
        el.dispatchEvent(
          new CustomEvent("scene:progress", {
            detail: { p: 0, pinned: false },
          }),
        );
    }
  };
}

/**
 * Scroll so a pin scene sits at a given progress, e.g. to jump straight to
 * one editor's note. Falls back to the element's top for non-pin scenes.
 */
export function scrollSceneTo(
  el: HTMLElement,
  progress: number,
  behavior: ScrollBehavior = "smooth",
): void {
  const top = el.getBoundingClientRect().top + window.scrollY;
  const pinned =
    el.dataset.scene === "pin" && !el.hasAttribute("data-scene-static");
  const travel = pinned ? Math.max(0, el.offsetHeight - window.innerHeight) : 0;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  window.scrollTo({
    top: top + travel * progress,
    behavior: reduce ? "auto" : behavior,
  });
}
