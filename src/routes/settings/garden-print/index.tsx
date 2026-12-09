import {
  $,
  component$,
  useSignal,
  useVisibleTask$,
  type QRL,
} from "@qwik.dev/core";
import type { DocumentHead } from "@qwik.dev/router";
import { HeroArtwork } from "~/components/landing/hero-artwork";
import {
  DEFAULT_GARDEN_SETTINGS,
  GARDEN_SETTING_LIMITS,
  normalizeGardenSettings,
  readGardenSettings,
  saveGardenSettings,
  type GardenEffect,
  type GardenPrintSettings,
} from "~/components/landing/garden-print-settings";
import {
  motionLevel,
  onMotionLevelChange,
  REDUCED_MOTION_QUERY,
} from "~/utils/motion";
import "~/components/landing/landing-artwork.css";
import "./studio.css";

type Dial = keyof typeof GARDEN_SETTING_LIMITS;

const effectLabels: Record<GardenEffect, string> = {
  registration: "Colour registration",
  scatter: "Scattered type",
  halftone: "Halftone dots",
};

const hoverDials: { name: Dial; label: string }[] = [
  { name: "radius", label: "Lens size" },
  { name: "randomness", label: "Size variation" },
  { name: "velocity", label: "Speed response" },
  { name: "strength", label: "Hover strength" },
  { name: "depth", label: "Depth shift" },
  { name: "ripple", label: "Ripple" },
  { name: "flecks", label: "Type flecks" },
  { name: "settleMs", label: "Fade on exit" },
];

interface SliderProps {
  name: Dial;
  label: string;
  value: number;
  onValue$: QRL<(name: Dial, value: number) => void>;
}

const Slider = component$<SliderProps>(({ name, label, value, onValue$ }) => {
  const [min, max] = GARDEN_SETTING_LIMITS[name];
  const step = name === "cycleSeconds" ? 1 : name === "settleMs" ? 10 : 0.01;
  const reading =
    name === "cycleSeconds"
      ? `${value} s`
      : name === "settleMs"
        ? `${value} ms`
        : `${Math.round(value * 100)}%`;
  return (
    <label class="garden-studio__dial">
      <span class="garden-studio__dial-name">{label}</span>
      <span class="garden-studio__reading" aria-hidden="true">
        {reading}
      </span>
      <input
        type="range"
        name={name}
        min={min}
        max={max}
        step={step}
        value={value}
        aria-valuetext={reading}
        style={{ "--fill": `${(100 * (value - min)) / (max - min)}%` }}
        onInput$={(_, input) => onValue$(name, input.valueAsNumber)}
      />
    </label>
  );
});

function readPreset(hash: string): GardenPrintSettings | undefined {
  if (!hash.startsWith("#preset=")) return;
  if (hash.length > 4096) throw new Error("Oversized preset");
  const value = JSON.parse(decodeURIComponent(hash.slice(8)));
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    !Object.keys(DEFAULT_GARDEN_SETTINGS).some((field) =>
      Object.hasOwn(value, field),
    )
  ) {
    throw new Error("Invalid preset");
  }
  return normalizeGardenSettings(value);
}

export default component$(() => {
  const settings = useSignal<GardenPrintSettings>(
    normalizeGardenSettings(DEFAULT_GARDEN_SETTINGS),
  );
  const paused = useSignal(false);
  const replay = useSignal(0);
  const reduced = useSignal(false);
  const notice = useSignal("");
  const manualLink = useSignal("");

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(
    ({ cleanup }) => {
      const load = () => {
        try {
          const preset = readPreset(location.hash);
          settings.value = preset ?? readGardenSettings();
          notice.value = preset ? "Shared preset loaded into the preview." : "";
        } catch {
          settings.value = readGardenSettings();
          notice.value =
            "This preset link could not be read. Your browser settings are loaded.";
        }
        manualLink.value = "";
      };
      load();
      const media = window.matchMedia(REDUCED_MOTION_QUERY);
      const syncMotion = () => {
        reduced.value = motionLevel() !== "full" || media.matches;
      };
      syncMotion();
      const stopMotion = onMotionLevelChange(syncMotion);
      media.addEventListener("change", syncMotion);
      window.addEventListener("hashchange", load);
      cleanup(() => {
        stopMotion();
        media.removeEventListener("change", syncMotion);
        window.removeEventListener("hashchange", load);
      });
    },
    { strategy: "document-ready" },
  );

  const setNumber = $((name: Dial, value: number) => {
    settings.value = { ...settings.value, [name]: value };
    notice.value = "";
    manualLink.value = "";
  });
  const toggle = $((name: "loop" | "hover", enabled: boolean) => {
    settings.value = { ...settings.value, [name]: enabled };
    notice.value = "";
    manualLink.value = "";
  });
  const move = $((effect: GardenEffect, offset: number) => {
    const order = [...settings.value.order];
    const index = order.indexOf(effect);
    const target = index + offset;
    if (index === -1 || target < 0 || target >= order.length) return;
    [order[index], order[target]] = [order[target], order[index]];
    settings.value = { ...settings.value, order };
    notice.value = `${effectLabels[effect]} is now effect ${target + 1} of ${order.length}.`;
    manualLink.value = "";
  });
  const copy = $(async () => {
    const url = new URL(location.href);
    url.hash = `preset=${encodeURIComponent(JSON.stringify(settings.value))}`;
    try {
      await navigator.clipboard.writeText(url.href);
      manualLink.value = "";
      notice.value = "Preset link copied. It opens this mix in the editor.";
    } catch {
      manualLink.value = url.href;
      notice.value = "Select and copy the preset link below.";
    }
  });

  return (
    <main class="garden-studio">
      <header class="garden-studio__mast">
        <a href="/" class="garden-studio__brand" aria-label="Twyne homepage">
          <img src="/assets/griffin-mark.svg" width={30} height={30} alt="" />
          Twyne
        </a>
        <h1>Garden print editor</h1>
      </header>
      <div class="garden-studio__workbench">
        <figure class="garden-studio__preview">
          <div
            class="garden-studio__frame landing-page"
            role="img"
            aria-label="Garden engraving with the current print effects"
          >
            <div class="landing-hero landing-hero--garden">
              <HeroArtwork
                settings={settings.value}
                paused={paused.value}
                replay={replay.value}
              />
            </div>
          </div>
          <figcaption class="garden-studio__transport">
            <span class="garden-studio__caption">Print preview</span>
            <div class="garden-studio__actions">
              <button
                type="button"
                disabled={reduced.value}
                onClick$={() => {
                  paused.value = !paused.value;
                }}
              >
                {paused.value ? "Resume" : "Pause"}
              </button>
              <button
                type="button"
                disabled={reduced.value}
                onClick$={() => {
                  paused.value = false;
                  replay.value++;
                }}
              >
                Replay
              </button>
            </div>
          </figcaption>
          {reduced.value && (
            <p class="garden-studio__note">
              Your motion preference displays a still print.
            </p>
          )}
        </figure>
        <div class="garden-studio__controls">
          <section
            class="garden-studio__section"
            aria-labelledby="garden-playback"
          >
            <div class="garden-studio__section-head">
              <h2 id="garden-playback">Playback</h2>
              <label class="garden-studio__switch">
                <input
                  type="checkbox"
                  checked={settings.value.loop}
                  onChange$={(_, input) => toggle("loop", input.checked)}
                />
                Loop
              </label>
            </div>
            <div class="garden-studio__dials">
              <Slider
                name="cycleSeconds"
                label="Cycle length"
                value={settings.value.cycleSeconds}
                onValue$={setNumber}
              />
              <Slider
                name="transition"
                label="Crossfade"
                value={settings.value.transition}
                onValue$={setNumber}
              />
            </div>
          </section>
          <section
            class="garden-studio__section"
            aria-labelledby="garden-sequence"
          >
            <div class="garden-studio__section-head">
              <h2 id="garden-sequence">Effect sequence</h2>
            </div>
            <ol class="garden-studio__sequence">
              {settings.value.order.map((effect, index, order) => (
                <li key={effect}>
                  <span class="garden-studio__ordinal" aria-hidden="true">
                    {index + 1}
                  </span>
                  <Slider
                    name={effect}
                    label={effectLabels[effect]}
                    value={settings.value[effect]}
                    onValue$={setNumber}
                  />
                  <div class="garden-studio__order">
                    <button
                      type="button"
                      aria-label={`Move ${effectLabels[effect]} earlier`}
                      title="Move earlier"
                      disabled={index === 0}
                      onClick$={() => move(effect, -1)}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      aria-label={`Move ${effectLabels[effect]} later`}
                      title="Move later"
                      disabled={index === order.length - 1}
                      onClick$={() => move(effect, 1)}
                    >
                      ↓
                    </button>
                  </div>
                </li>
              ))}
            </ol>
          </section>
          <section
            class="garden-studio__section"
            aria-labelledby="garden-cursor"
          >
            <div class="garden-studio__section-head">
              <h2 id="garden-cursor">Cursor lens</h2>
              <label class="garden-studio__switch">
                <input
                  type="checkbox"
                  checked={settings.value.hover}
                  onChange$={(_, input) => toggle("hover", input.checked)}
                />
                Enable hover
              </label>
            </div>
            <fieldset
              class="garden-studio__dials"
              disabled={!settings.value.hover}
              aria-labelledby="garden-cursor"
            >
              {hoverDials.map(({ name, label }) => (
                <Slider
                  key={name}
                  name={name}
                  label={label}
                  value={settings.value[name]}
                  onValue$={setNumber}
                />
              ))}
            </fieldset>
          </section>
          <section
            class="garden-studio__section"
            aria-labelledby="garden-preset"
          >
            <div class="garden-studio__section-head">
              <h2 id="garden-preset">Your preset</h2>
              <button
                type="button"
                class="garden-studio__text-button"
                onClick$={() => {
                  settings.value = normalizeGardenSettings(
                    DEFAULT_GARDEN_SETTINGS,
                  );
                  replay.value++;
                  manualLink.value = "";
                  notice.value = "Default settings restored in the preview.";
                }}
              >
                Reset to defaults
              </button>
            </div>
            <p class="garden-studio__note">
              Save this mix for the <a href="/">Twyne homepage</a> in this
              browser, or share a link to the editor.
            </p>
            <div class="garden-studio__actions">
              <button
                type="button"
                class="garden-studio__save"
                onClick$={() => {
                  notice.value = saveGardenSettings(settings.value)
                    ? "Saved for the homepage in this browser."
                    : "Your browser could not save this mix. Copy a preset link to keep it.";
                }}
              >
                Save for homepage
              </button>
              <button type="button" onClick$={copy}>
                Copy preset link
              </button>
            </div>
            <p role="status" class="garden-studio__notice">
              {notice.value}
            </p>
            {manualLink.value && (
              <input
                class="garden-studio__link"
                type="url"
                aria-label="Preset link"
                readOnly
                value={manualLink.value}
                onFocus$={(_, input) => input.select()}
              />
            )}
          </section>
        </div>
      </div>
    </main>
  );
});

export const head: DocumentHead = {
  title: "Garden print editor · Twyne",
  meta: [{ name: "robots", content: "noindex" }],
};
