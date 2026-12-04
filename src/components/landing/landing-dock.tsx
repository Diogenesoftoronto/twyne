import {
  component$,
  useSignal,
  useVisibleTask$,
  type PropFunction,
  type Signal,
} from "@qwik.dev/core";
import { Link } from "@qwik.dev/router";
import { useTranslate } from "gt-qwik";
import {
  LANDING_PERSONAS,
  critiqueLine,
  overallScore,
  wordCount,
} from "./landing-critique";
import { OPENING_MAX_LENGTH } from "../../utils/brief-opening";

interface LandingDockProps {
  signedIn: boolean;
  /** The working title, once the visitor has set one. */
  title: string;
  /** The visitor's own sentence, shared with the hero and the try-it sheet. */
  opening: Signal<string>;
  /** The try-it sheet's sample choice; writing here makes the sheet theirs. */
  sample: Signal<number>;
  onStart$: PropFunction<() => void>;
}

/**
 * The slip: the visitor's piece, travelling with them down the page.
 *
 * Once the hero has scrolled away it sits at the foot of the window like a
 * manuscript slip: the working title, their sentence, a dot for each editor
 * who marked it and the rubric's score, then sign-in and the way into the
 * brief. Pressing the slip opens it to write in, from anywhere on the page;
 * the hero, the try-it sheet and the closing scene all show the same words.
 * It steps aside in the try-it scene and at the closing scene, which make
 * the same offer full-size.
 */
export const LandingDock = component$<LandingDockProps>(
  ({ signedIn, title, opening, sample, onStart$ }) => {
    const t = useTranslate();
    const visible = useSignal(false);
    const open = useSignal(false);
    const field = useSignal<HTMLTextAreaElement>();
    const toggle = useSignal<HTMLButtonElement>();

    const own = opening.value.trim();
    const words = wordCount(own);
    const critique = words >= 3 ? critiqueLine(own) : null;
    const marked = critique
      ? new Set(critique.notes.filter((n) => n.mark).map((n) => n.persona.id))
      : new Set<string>();
    const score = critique ? overallScore(critique.scores) : null;

    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(
      ({ cleanup }) => {
        const hero = document.getElementById("landing-hero");
        const closing = document.getElementById("landing-closing");
        const tryIt = document.getElementById("try");
        if (!hero || !("IntersectionObserver" in window)) return;
        const seen = new Map<Element, boolean>();
        const update = () => {
          visible.value =
            !seen.get(hero) &&
            !(closing && seen.get(closing)) &&
            !(tryIt && seen.get(tryIt));
          if (!visible.value) open.value = false;
        };
        const note = (entries: IntersectionObserverEntry[]) => {
          for (const e of entries) seen.set(e.target, e.isIntersecting);
          update();
        };
        const edges = new IntersectionObserver(note, { threshold: 0 });
        edges.observe(hero);
        if (closing) edges.observe(closing);
        // The try-it scene asks the same question with its own sheet and
        // button: while it holds the middle of the window, the slip waits.
        const middle = new IntersectionObserver(note, {
          rootMargin: "-50% 0px -50% 0px",
        });
        if (tryIt) middle.observe(tryIt);
        cleanup(() => {
          edges.disconnect();
          middle.disconnect();
        });
      },
      // The slip starts off-screen, so the default "when visible" trigger
      // would never fire.
      { strategy: "document-ready" },
    );

    // Opening the slip puts the caret at the end of the sentence.
    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(({ track }) => {
      if (!track(() => open.value)) return;
      const el = field.value;
      if (!el) return;
      el.focus({ preventScroll: true });
      el.setSelectionRange(el.value.length, el.value.length);
    });

    return (
      <div
        class={[
          "landing-dock",
          visible.value ? "is-visible" : "",
          open.value ? "is-open" : "",
        ]}
        role="region"
        aria-label={t("dock.label")}
        aria-hidden={visible.value ? undefined : "true"}
        inert={visible.value ? undefined : true}
      >
        <div
          id="landing-dock-panel"
          class="landing-dock__panel"
          hidden={!open.value}
        >
          <label class="landing-dock__label" for="landing-dock-line">
            {t("try.label")}
          </label>
          <textarea
            id="landing-dock-line"
            ref={field}
            class="landing-dock__field"
            rows={2}
            value={opening.value}
            maxLength={OPENING_MAX_LENGTH}
            placeholder={t("try.placeholder")}
            spellcheck={false}
            onInput$={(_, el) => {
              opening.value = el.value;
              sample.value = -1;
            }}
            onKeyDown$={(event) => {
              if (event.key === "Escape") {
                open.value = false;
                toggle.value?.focus();
              }
            }}
          />
          <div class="landing-dock__foot">
            <span>{t("try.words", { count: words })}</span>
            <a
              href="#try"
              class="landing-dock__notes"
              onClick$={() => (open.value = false)}
            >
              {t("dock.notes")} <span aria-hidden="true">↑</span>
            </a>
            <button
              type="button"
              class="landing-dock__close"
              aria-label={t("dock.close")}
              onClick$={() => {
                open.value = false;
                toggle.value?.focus();
              }}
            >
              <span aria-hidden="true">×</span>
            </button>
          </div>
        </div>

        <div class="landing-dock__bar">
          <span class="landing-dock__progress" aria-hidden="true" />
          <button
            type="button"
            ref={toggle}
            class="landing-dock__slip"
            aria-expanded={open.value}
            aria-controls="landing-dock-panel"
            onClick$={() => (open.value = !open.value)}
          >
            <span class="landing-dock__kicker">
              {title || t("try.untitled")}
              {words > 0 && <> · {t("try.words", { count: words })}</>}
            </span>
            <span class={["landing-dock__line", { "is-empty": words === 0 }]}>
              {own || t("dock.prompt")}
            </span>
          </button>
          <span
            class="landing-dock__room"
            title={t("dock.marked", { count: marked.size })}
          >
            <span class="landing-dock__dots" aria-hidden="true">
              {LANDING_PERSONAS.map((persona) => (
                <i
                  key={persona.id}
                  class={marked.has(persona.id) ? "is-on" : ""}
                  style={`--c: ${persona.color}`}
                />
              ))}
            </span>
            <span class="sr-only">
              {t("dock.marked", { count: marked.size })}
            </span>
            {score !== null && (
              <b aria-label={t("dock.score", { score })}>{score}</b>
            )}
          </span>
          {!signedIn && (
            <Link class="landing-dock__signin" href="/signin/">
              {t("nav.signIn")}
            </Link>
          )}
          <button type="button" class="landing-dock__start" onClick$={onStart$}>
            {signedIn ? t("nav.openDesk") : t("nav.startWriting")}{" "}
            <span aria-hidden="true">→</span>
          </button>
        </div>
      </div>
    );
  },
);
