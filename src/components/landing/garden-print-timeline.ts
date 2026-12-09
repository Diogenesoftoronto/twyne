import type { GardenPrintSettings } from "./garden-print-settings";

export interface GardenPrintControls {
  settings: GardenPrintSettings;
  paused: boolean;
  replay: number;
}

export interface GardenPlayhead {
  progress: number;
  replay: number;
}

export function advanceGardenPlayhead(
  head: GardenPlayhead,
  { settings, paused, replay }: GardenPrintControls,
  elapsedMs: number,
) {
  if (head.replay !== replay) {
    head.replay = replay;
    head.progress = 0;
  } else if (!paused) {
    const next = head.progress + elapsedMs / (1000 * settings.cycleSeconds);
    head.progress = settings.loop ? next % 1 : Math.min(1, next);
  }
  return head.progress;
}

/** At a full dissolve, the three cosine ink weights match the original print. */
export function gardenInkWeights(
  progress: number,
  settings: GardenPrintSettings,
) {
  const { order, loop, transition } = settings;
  const count = order.length;
  const position = progress * (loop ? count : count - 1);
  const step = Math.floor(position);
  const fraction = position - step;
  const blend =
    transition === 0
      ? Number(fraction >= 0.5)
      : Math.max(0, Math.min(1, (fraction - 0.5) / transition + 0.5));
  const from = step % count;
  const to = (step + 1) % count;

  return order.map((effect, index) => {
    const cut = (index === from ? 1 - blend : 0) + (index === to ? blend : 0);
    const wave = 1 + Math.cos(((step + blend - index) * Math.PI * 2) / count);
    const dissolve = 0.05 + (0.85 * wave * wave) / 4.5;
    return settings[effect] * (cut + transition * (dissolve - cut));
  });
}
