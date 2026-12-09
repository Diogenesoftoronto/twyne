import type { GardenPrintSettings } from "./garden-print-settings";

/** Position and radius in the sketch's source-image pixels, before CSS cropping. */
export interface PrintPointer {
  x: number;
  y: number;
  radius: number;
  strength: number;
}

export function createPrintPointer(
  host: HTMLElement,
  width: number,
  height: number,
  signal: AbortSignal,
  stretchWide = false,
): (deltaMs: number, settings: GardenPrintSettings) => PrintPointer {
  const pointer: PrintPointer = { x: 0, y: 0, radius: 1, strength: 0 };
  const hero = host.closest<HTMLElement>(".landing-hero");
  if (!hero || signal.aborted || width <= 0 || height <= 0)
    return () => pointer;

  const compact = window.matchMedia("(max-width: 600px)");
  let client: { x: number; y: number; radiusScale: number } | null = null;
  let frameDistance = 0;
  let travelPhase = 0;
  let activation = 0;
  const leave = () => {
    client = null;
    frameDistance = 0;
    travelPhase = 0;
  };
  const update = (event: PointerEvent) => {
    const hoveringPen =
      event.pointerType === "pen" &&
      event.buttons === 0 &&
      event.pressure === 0;
    if (event.pointerType !== "mouse" && !hoveringPen) {
      leave();
      return;
    }
    if (client) {
      frameDistance += Math.hypot(
        event.clientX - client.x,
        event.clientY - client.y,
      );
      client.x = event.clientX;
      client.y = event.clientY;
    } else {
      client = {
        x: event.clientX,
        y: event.clientY,
        radiusScale: 0.55 + Math.random() * 0.85,
      };
    }
  };
  const options = { passive: true, signal };
  hero.addEventListener("pointerenter", update, options);
  hero.addEventListener("pointermove", update, options);
  hero.addEventListener("pointerdown", update, options);
  hero.addEventListener("pointerleave", leave, options);
  hero.addEventListener("pointercancel", leave, options);
  window.addEventListener("blur", leave, options);

  return (deltaMs, settings) => {
    if (signal.aborted || !settings.hover) {
      activation = 0;
      pointer.strength = 0;
      frameDistance = 0;
      travelPhase = 0;
      return pointer;
    }
    let overInk = false;
    if (client) {
      // Use cursor path length in CSS pixels, so a turn within one frame still counts.
      const speed = frameDistance / Math.max(1, deltaMs);
      travelPhase =
        (travelPhase + (frameDistance * 2 * Math.PI) / 360) % (2 * Math.PI);
      frameDistance = 0;
      // Read once per rendered frame so a stationary cursor stays aligned on scroll.
      const box = host.getBoundingClientRect();
      const x = client.x - box.left;
      const y = client.y - box.top;
      if (x >= 0 && x < box.width && y >= 0 && y < box.height) {
        const fit = compact.matches ? Math.min : Math.max;
        let scale = fit(box.width / width, box.height / height);
        let left = (box.width - width * scale) / 2;
        let top = box.height - height * scale;
        if (compact.matches) {
          // Match the upper botanical masks and auto/80%-height prints in landing-artwork.css.
          const right = x > box.width / 2;
          const edgeDistance = right ? box.width - x : x;
          const maskDistance = Math.hypot(
            edgeDistance / (0.26 * box.width),
            (y - 0.12 * box.height) / (0.57 * box.height),
          );
          if (
            maskDistance < 1 &&
            y < 0.8 * box.height &&
            (y < top || maskDistance < 0.6)
          ) {
            scale = (0.8 * box.height) / height;
            left = right ? box.width - width * scale : 0;
            top = 0;
          }
        }
        const stretch = stretchWide && !compact.matches;
        const imageX = stretch ? (x / box.width) * width : (x - left) / scale;
        const imageY = stretch ? (y / box.height) * height : (y - top) / scale;
        overInk =
          imageX >= 0 && imageX <= width && imageY >= 0 && imageY <= height;
        if (overInk) {
          const ease = activation === 0 ? 1 : 1 - Math.exp(-deltaMs / 68);
          const radiusEase =
            activation === 0
              ? 1
              : 1 - Math.exp(-deltaMs / (settings.settleMs * 0.4));
          // A fast sweep opens the lens; sustained travel gently varies its reach.
          const motionScale =
            1 +
            Math.min(1, speed / 1.4) *
              (0.6 * settings.velocity +
                0.16 * settings.ripple * Math.sin(travelPhase));
          const randomScale =
            1 + (client.radiusScale - 1) * settings.randomness;
          const radius =
            (Math.min(140, Math.max(95, box.width * 0.14)) *
              settings.radius *
              randomScale *
              motionScale) /
            scale;
          pointer.x += (imageX - pointer.x) * ease;
          pointer.y += (imageY - pointer.y) * ease;
          pointer.radius += (radius - pointer.radius) * radiusEase;
        }
      }
    }
    const target = overInk ? 1 : 0;
    activation +=
      (target - activation) *
      (1 -
        Math.exp(-Math.max(0, deltaMs) / (overInk ? 115 : settings.settleMs)));
    if (activation < 0.001) activation = 0;
    pointer.strength = Math.min(1, activation) * settings.strength;
    return pointer;
  };
}
