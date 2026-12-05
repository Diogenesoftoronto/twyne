const STORAGE_KEY = "twyne.garden-print.v1";

export const GARDEN_SETTING_LIMITS = {
  cycleSeconds: [3, 60],
  transition: [0, 1],
  registration: [0, 1],
  scatter: [0, 1],
  halftone: [0, 1],
  radius: [0.4, 2],
  randomness: [0, 1],
  velocity: [0, 2],
  ripple: [0, 2],
  strength: [0, 2],
  depth: [0, 2],
  flecks: [0, 2],
  settleMs: [50, 800],
} as const;

export type GardenEffect = "registration" | "scatter" | "halftone";
type NumericSetting = keyof typeof GARDEN_SETTING_LIMITS;

export interface GardenPrintSettings extends Record<NumericSetting, number> {
  loop: boolean;
  hover: boolean;
  order: GardenEffect[];
}

export const DEFAULT_GARDEN_SETTINGS: GardenPrintSettings = {
  cycleSeconds: 12,
  transition: 1,
  loop: true,
  order: ["registration", "scatter", "halftone"],
  registration: 1,
  scatter: 1,
  halftone: 1,
  hover: true,
  radius: 1,
  randomness: 1,
  velocity: 1,
  ripple: 1,
  strength: 1,
  depth: 1,
  flecks: 1,
  settleMs: 170,
};

export function normalizeGardenSettings(raw: unknown): GardenPrintSettings {
  const defaults = DEFAULT_GARDEN_SETTINGS;
  const settings = { ...defaults, order: [...defaults.order] };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return settings;
  const input = raw as Record<string, unknown>;

  for (const key of Object.keys(GARDEN_SETTING_LIMITS) as NumericSetting[]) {
    const value = input[key];
    if (typeof value !== "number" || !Number.isFinite(value)) continue;
    const [min, max] = GARDEN_SETTING_LIMITS[key];
    settings[key] = Math.max(min, Math.min(value, max));
  }
  if (typeof input.loop === "boolean") settings.loop = input.loop;
  if (typeof input.hover === "boolean") settings.hover = input.hover;
  if (Array.isArray(input.order)) {
    const order = new Set<GardenEffect>();
    for (const effect of input.order) {
      if (defaults.order.includes(effect)) order.add(effect);
    }
    for (const effect of defaults.order) order.add(effect);
    settings.order = [...order];
  }
  return settings;
}

export function readGardenSettings(): GardenPrintSettings {
  if (typeof window !== "undefined") {
    try {
      const stored = window.localStorage.getItem(STORAGE_KEY);
      if (stored) return normalizeGardenSettings(JSON.parse(stored));
    } catch {
      // Storage can be blocked or contain an incomplete preset.
    }
  }
  return normalizeGardenSettings(null);
}

export function saveGardenSettings(settings: GardenPrintSettings): boolean {
  if (typeof window === "undefined") return false;
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(normalizeGardenSettings(settings)),
    );
    return true;
  } catch {
    return false;
  }
}
