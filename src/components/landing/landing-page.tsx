import {
  $,
  component$,
  useComputed$,
  useSignal,
  useVisibleTask$,
  type PropFunction,
} from "@qwik.dev/core";
import { Link, useLocation } from "@qwik.dev/router";
import { useTranslate } from "gt-qwik";
import { HERO_ARTWORKS, HeroArtwork, readHeroProof } from "./hero-artwork";
import { WorkspaceTour } from "./workspace-tour";
import { LaunchFilm } from "./launch-film";
import { JourneyWalkthrough } from "./journey-walkthrough";
import { LandingI18n } from "./landing-i18n";
import { ChatComposer } from "../ui/chat-composer";
import "./landing-artwork.css";
import "./landing-headline.css";
import "./landing-journey.css";
import { AccountMenu } from "../auth/account-menu";
import { useAuth } from "../../utils/auth-context";
import { GriffinMoment } from "../brand/griffin-moment";
import ImgApprovalStamp from "~/media/approval-stamp.svg?jsx";
import type { LandingCtaLocation } from "../../utils/product-analytics";
import { tidyTitle, TITLE_MAX_LENGTH } from "../../utils/brief-opening";
import { followPointer } from "../../utils/pointer-follow";
import { TryTheRoom } from "./try-the-room";
import { LandingDock } from "./landing-dock";
import { LANDING_PERSONAS, wordCount } from "./landing-critique";
import { startScrollScenes } from "./scroll-scenes";
import "./landing-scroll.css";

interface LandingPageProps {
  /**
   * Opens the brief. `title` is what the visitor called their piece and
   * `opening` their answer to the interview's first question, both given in
   * the hero; the interview continues from them.
   */
  onStartBrief$: PropFunction<
    (location: LandingCtaLocation, opening?: string, title?: string) => void
  >;
  onSkipToEditor$?: PropFunction<(location: LandingCtaLocation) => void>;
}

/** Where the desktop builds live on this site (first-party downloads). */
const DESKTOP_DOWNLOAD_URL = "/downloads/";

/**
 * What the visitor has written on the page (title and sentence), kept for
 * this tab so a sign-in round trip or a reload never costs them their words.
 * The brief's own hand-off (`utils/brief-opening`) takes over on send.
 */
const DRAFT_KEY = "twyne.landing.draft";

const ARTWORK_HOLD_MS = 12_000;
const ARTWORK_FADE_MS = 800;

/**
 * Split text into per-word, per-character spans for the CSS keystroke reveal
 * used by the section headings. Words are what wrap, so a line break never
 * lands mid-word, and the spaces stay real text nodes so the heading still
 * copies as plain prose.
 */
const typedSpans = (text: string) => {
  const words = text.split(" ");
  let index = 0;
  return words.map((word, wordIndex) => {
    const chars = [...word].map((char) => ({ char, i: index++ }));
    const gap = wordIndex < words.length - 1;
    if (gap) index++; // the space keeps its slot in the keystroke rhythm
    return [
      <span class="landing-typed__word" key={`word-${wordIndex}`}>
        {chars.map(({ char, i }) => (
          <span class="landing-typed__char" key={i} style={`--i: ${i}`}>
            {char}
          </span>
        ))}
      </span>,
      gap ? " " : null,
    ];
  });
};

const HERO_AUDIENCES = ["essay", "report", "book"] as const;

// Interleave audiences on autoplay. Manual navigation stays with the chosen audience.
const HERO_EXAMPLES = [
  { audience: "essay", copy: "essay", mark: "replace" },
  { audience: "report", copy: "report", mark: "type" },
  { audience: "book", copy: "book", mark: "margin" },
  { audience: "essay", copy: "sources", mark: "footnote" },
  { audience: "report", copy: "board", mark: "move" },
  { audience: "book", copy: "scene", mark: "pencil" },
  { audience: "essay", copy: "objection", mark: "insert" },
  { audience: "report", copy: "grant", mark: "highlight" },
  { audience: "book", copy: "dialogue", mark: "delete" },
] as const;

function exampleHref(url: URL, example: (typeof HERO_EXAMPLES)[number]) {
  const params = new URLSearchParams(url.search);
  params.set("for", example.copy);
  return `${url.pathname}?${params}`;
}

/** One card per audience; each opens the walkthrough that follows it. */
const AUDIENCES = [
  { copy: "a1", walk: "fieldnote" },
  { copy: "a2", walk: "marsh-lane" },
  { copy: "a3", walk: "orchard" },
];

export const LandingPage = component$<LandingPageProps>((props) => (
  <LandingI18n>
    <LandingContent {...props} />
  </LandingI18n>
));

const LandingContent = component$<LandingPageProps>(
  ({ onStartBrief$, onSkipToEditor$ }) => {
    const t = useTranslate();
    const auth = useAuth();
    const signedIn = !!auth.value.user;
    const root = useSignal<HTMLElement>();
    const location = useLocation();
    const staticArtwork = readHeroProof(location.url);
    const artworkIndex = useSignal(0);
    const pauseArtwork = useSignal(false);
    const artworkLoading = useSignal(false);
    const leavingArtwork = useSignal<{
      url: string;
      changesPaper: boolean;
      original: boolean;
    }>();
    const [artworkId, galleryArtwork] = HERO_ARTWORKS[artworkIndex.value];
    const heroProof = staticArtwork ?? galleryArtwork;

    const advanceArtwork = $(async (automatic: boolean) => {
      const hero = root.value?.querySelector<HTMLElement>(".landing-hero");
      if (
        !hero ||
        artworkLoading.value ||
        leavingArtwork.value ||
        readHeroProof(location.url)
      )
        return;

      const quiet = () =>
        window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
        document.documentElement.dataset.motion === "still";
      const canAutoplay = () => {
        const rect = hero.getBoundingClientRect();
        return (
          !pauseArtwork.value &&
          !quiet() &&
          !document.hidden &&
          rect.bottom > 0 &&
          rect.top < window.innerHeight &&
          !hero.matches(":focus-within")
        );
      };
      if (automatic && !canAutoplay()) return;
      artworkLoading.value = true;
      try {
        const nextIndex = (artworkIndex.value + 1) % HERO_ARTWORKS.length;
        const next = HERO_ARTWORKS[nextIndex][1];
        const image = new Image();
        image.src = next.artworkUrl;
        await image.decode();
        if (
          !hero.isConnected ||
          readHeroProof(location.url) ||
          (automatic && !canAutoplay())
        )
          return;
        if (!quiet()) {
          const current = HERO_ARTWORKS[artworkIndex.value][1];
          const frame = hero.querySelector<HTMLCanvasElement>(
            ".hero-engraving__type > canvas",
          );
          leavingArtwork.value = {
            url: frame?.toDataURL("image/webp", 0.86) || current.artworkUrl,
            changesPaper: Boolean(current.paper) !== Boolean(next.paper),
            original: !!current.original,
          };
          window.setTimeout(() => {
            if (hero.isConnected) leavingArtwork.value = undefined;
          }, ARTWORK_FADE_MS);
        }
        artworkIndex.value = nextIndex;
      } catch {
        // Keep displaying the current artwork if the next plate cannot load.
      } finally {
        artworkLoading.value = false;
      }
    });

    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(({ cleanup }) => {
      const timer = window.setInterval(
        () => void advanceArtwork(true),
        ARTWORK_HOLD_MS,
      );
      cleanup(() => window.clearInterval(timer));
    });
    const rotatingExample = useSignal(0);
    const linkedExample = useComputed$(() => {
      const target = location.url.searchParams.get("for");
      return HERO_EXAMPLES.findIndex((example) => example.copy === target);
    });
    const heroExample = useComputed$(() =>
      linkedExample.value >= 0 ? linkedExample.value : rotatingExample.value,
    );
    const currentExample = HERO_EXAMPLES[heroExample.value];
    const audienceExamples = HERO_EXAMPLES.filter(
      (example) => example.audience === currentExample.audience,
    );
    const nextExample =
      audienceExamples[
        (audienceExamples.indexOf(currentExample) + 1) % audienceExamples.length
      ];
    // Let visitors keep the audience they choose. Reduced motion starts static.
    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(({ cleanup }) => {
      const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
      const timer = window.setInterval(() => {
        if (
          motion.matches ||
          document.documentElement.dataset.motion === "still" ||
          document.hidden ||
          linkedExample.value >= 0
        )
          return;
        const hero = root.value?.querySelector(".landing-hero");
        if (
          hero &&
          hero.getBoundingClientRect().bottom > 0 &&
          !hero.matches(":focus-within")
        ) {
          rotatingExample.value =
            (rotatingExample.value + 1) % HERO_EXAMPLES.length;
        }
      }, 9375);
      cleanup(() => window.clearInterval(timer));
    });
    // The hero starts the visitor's own piece: a title, set on the page as
    // they type it, then the interview's first question about that title.
    const castQuote = useSignal("");
    const title = useSignal("");
    const titled = useSignal(false);
    const opening = useSignal("");
    const retitling = useSignal(false);
    // Which sample sentence the try-it sheet shows, or -1 for the visitor's
    // own. It opens on a sample so the editors have something to say on the
    // first scroll; anything the visitor writes replaces it.
    const sample = useSignal(0);
    // Set while a saved draft is put back, so restoring does not move focus.
    const restoring = useSignal(false);
    const sending = useSignal(false);
    const setTitle = $(() => {
      title.value = tidyTitle(title.value);
      if (title.value) titled.value = true;
    });
    // Once the question is on the page it takes the caret, so the next thing
    // typed answers it; going back to the title selects it for retyping.
    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(({ track }) => {
      const asked = track(() => titled.value);
      const el = root.value;
      if (!el) return;
      if (restoring.value) {
        restoring.value = false;
        return;
      }
      if (asked) {
        el.querySelector<HTMLElement>(".landing-opener .composer-input")?.focus(
          { preventScroll: true },
        );
      } else if (retitling.value) {
        retitling.value = false;
        el.querySelector<HTMLInputElement>("#landing-working-title")?.select();
      }
    });
    const sendOpening = $(() => {
      const text = opening.value.trim();
      if (text) void onStartBrief$("hero", text, title.value || undefined);
    });
    const startWithTitle = $(() => {
      if (title.value) void onStartBrief$("hero", undefined, title.value);
    });
    /**
     * Every other way into the brief carries whatever the visitor has
     * written so far: a set title, their own sentence, or both. A second tap
     * while the first is navigating does nothing.
     */
    const startFrom = $((location: LandingCtaLocation) => {
      if (sending.value) return;
      sending.value = true;
      setTimeout(() => (sending.value = false), 1500);
      const text = opening.value.trim() || undefined;
      const working = (titled.value && tidyTitle(title.value)) || undefined;
      void onStartBrief$(location, text, working);
    });

    // Keep the title and sentence for this tab. The first run puts back a
    // saved draft; every later run saves the current one.
    const restored = useSignal(false);
    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(({ track }) => {
      const draft = {
        title: track(() => title.value),
        titled: track(() => titled.value),
        opening: track(() => opening.value),
      };
      let storage: Storage | null = null;
      try {
        storage = window.sessionStorage;
      } catch {
        return; /* storage refused: the draft lives for this visit */
      }
      if (!restored.value) {
        restored.value = true;
        try {
          const saved = JSON.parse(storage.getItem(DRAFT_KEY) ?? "null") as {
            title?: unknown;
            titled?: unknown;
            opening?: unknown;
          } | null;
          if (!saved) return;
          const savedTitle = tidyTitle(saved.title);
          const savedOpening =
            typeof saved.opening === "string" ? saved.opening : "";
          if (savedTitle && !draft.title) title.value = savedTitle;
          if (savedOpening && !draft.opening) {
            opening.value = savedOpening;
            sample.value = -1;
          }
          if (saved.titled === true && savedTitle && !draft.titled) {
            restoring.value = true;
            titled.value = true;
          }
        } catch {
          /* a corrupt draft is simply dropped */
        }
        return;
      }
      try {
        if (draft.title.trim() || draft.opening.trim()) {
          storage.setItem(DRAFT_KEY, JSON.stringify(draft));
        } else {
          storage.removeItem(DRAFT_KEY);
        }
      } catch {
        /* quota or privacy mode: nothing to do */
      }
    });

    // Scroll choreography. `data-scroll-ready` is what turns on the pinned
    // stages and scrubbed transforms in landing-scroll.css; without it, and
    // always under reduced motion, the page is a plain, legible document.
    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(({ cleanup }) => {
      const el = root.value;
      if (!el) return;
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      el.setAttribute("data-scroll-ready", "");
      const stop = startScrollScenes(el);
      cleanup(() => {
        stop();
        el.removeAttribute("data-scroll-ready");
      });
    });

    const ownWords = wordCount(opening.value.trim());
    const workingTitle = titled.value ? tidyTitle(title.value) : "";

    // Slips lean toward the pointer and the hero's lamp follows it.
    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(({ cleanup }) => {
      if (root.value) cleanup(followPointer(root.value));
    });

    // Scroll reveal for the photo essay.
    //
    // The hidden start state is scoped to [data-reveal-ready], and only this
    // task ever sets it. If JS never runs — or the browser has no
    // IntersectionObserver, or the reader asked for reduced motion — nothing
    // is hidden and the server-rendered page reads in full. Every reveal
    // target sits below the fold, so setting the attribute can't flash
    // already-visible content.
    // eslint-disable-next-line qwik/no-use-visible-task
    useVisibleTask$(({ cleanup }) => {
      const el = root.value;
      if (!el) return;

      const targets = Array.from(
        el.querySelectorAll<HTMLElement>("[data-reveal]"),
      );
      if (!targets.length) return;

      if (
        !("IntersectionObserver" in window) ||
        window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ) {
        return;
      }

      el.setAttribute("data-reveal-ready", "");

      const observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            entry.target.classList.add("is-revealed");
            observer.unobserve(entry.target);
          }
        },
        { rootMargin: "0px 0px -12% 0px", threshold: 0.12 },
      );
      for (const target of targets) observer.observe(target);

      cleanup(() => observer.disconnect());
    });

    return (
      <div class="landing-page" ref={root}>
        <div class="landing-shell pb-20">
          {/* ── Masthead ── */}
          {/* Phones: wordmark above the actions, centred. Wider: wordmark on
              the leading edge, actions on the trailing edge. From 72.5rem (1160px) the
              links fit beside a centred wordmark in every language (French
              is the longest), so they appear there. */}
          <header class="grid items-center gap-x-6 gap-y-3 border-b border-[rgba(31,27,22,0.16)] py-5 max-sm:justify-items-center sm:grid-cols-[auto_1fr] min-[72.5rem]:grid-cols-[1fr_auto_1fr]">
            <nav class="hidden items-center gap-6 whitespace-nowrap min-[72.5rem]:flex">
              <a class="landing-nav-link" href="#walkthroughs">
                {t("nav.walkthroughs")}
              </a>
              <Link class="landing-nav-link" href={DESKTOP_DOWNLOAD_URL}>
                {t("nav.desktop")}
              </Link>
              <Link class="landing-nav-link" href="/pricing/">
                {t("nav.pricing")}
              </Link>
            </nav>
            <div class="landing-brand flex items-center gap-3">
              <GriffinMoment
                motion="shake"
                class="landing-brand__seal h-8 w-8"
              />
              <span class="landing-masthead ink-bleed">TWYNE</span>
            </div>
            <div class="flex flex-wrap items-center justify-end gap-x-5 gap-y-3 whitespace-nowrap max-sm:justify-center sm:flex-nowrap">
              {signedIn ? (
                <AccountMenu />
              ) : (
                <Link
                  href="/signin/"
                  class="landing-signin-link text-[0.7rem] uppercase tracking-[0.18em]"
                  style="font-family: var(--font-typewriter);"
                >
                  {t("nav.signIn")}
                </Link>
              )}
              <button
                onClick$={() => startFrom("header")}
                class="broadsheet-cta"
              >
                {signedIn ? t("nav.openDesk") : t("nav.startWriting")}
              </button>
            </div>
          </header>

          {/* ── Hero: the problem, set on the desk itself ── */}
          <section
            id="landing-hero"
            class={{
              "landing-hero landing-hero--garden paper-foxed": true,
              "landing-hero--proof": !heroProof.original,
              "landing-hero--proof-paper": !!heroProof.paper,
            }}
            style={{
              "--proof-paper": heroProof.paper,
              "--artwork-fade": `${ARTWORK_FADE_MS}ms`,
            }}
            data-artwork={
              staticArtwork ? location.url.searchParams.get("hero") : artworkId
            }
            data-lamp
            data-scene="exit"
          >
            {/* A pool of lamplight under the pointer, over the desk. */}
            <div class="landing-hero__lamp" aria-hidden="true" />
            <HeroArtwork key={heroProof.artworkUrl} proof={heroProof} />
            {!staticArtwork && leavingArtwork.value && (
              <>
                <img
                  class={{
                    "landing-hero__photo landing-hero__outgoing": true,
                    "landing-hero__outgoing--original":
                      leavingArtwork.value.original,
                  }}
                  src={leavingArtwork.value.url}
                  alt=""
                  aria-hidden="true"
                />
                {leavingArtwork.value.changesPaper && (
                  <div
                    class="landing-hero__paper-crossfade"
                    aria-hidden="true"
                  />
                )}
              </>
            )}
            <div class="landing-hero__inner mx-auto max-w-3xl text-center">
              <div class="landing-hero-audiences">
                {HERO_AUDIENCES.map((kind) => (
                  <Link
                    key={kind}
                    href={exampleHref(
                      location.url,
                      HERO_EXAMPLES.find(
                        (example) => example.audience === kind,
                      )!,
                    )}
                    scroll={false}
                    class={{ "is-current": currentExample.audience === kind }}
                  >
                    {t(`hero.${kind}Audience`)}
                  </Link>
                ))}
                <Link
                  href={exampleHref(location.url, nextExample)}
                  scroll={false}
                  title={t("hero.nextReason")}
                  aria-label={t("hero.nextReason")}
                >
                  →
                </Link>
                <a
                  href={exampleHref(location.url, currentExample)}
                  title={t("hero.permalink")}
                  aria-label={t("hero.permalink")}
                >
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.6"
                    stroke-linecap="round"
                    aria-hidden="true"
                  >
                    <path d="m9 15 6-6m-5-2 2-2a4.25 4.25 0 0 1 6 6l-3 3m-1 3-2 2a4.25 4.25 0 0 1-6-6l3-3" />
                  </svg>
                </a>
              </div>
              <h1 class="landing-title ink-bleed landing-hero__title">
                <span class="landing-headlines landing-headlines--lead">
                  {HERO_EXAMPLES.map((example, index) => (
                    <span
                      key={example.copy}
                      data-active={heroExample.value === index ? "" : undefined}
                    >
                      {t(`hero.${example.copy}Lead`)}
                    </span>
                  ))}
                </span>{" "}
                <span class="landing-headlines">
                  {HERO_EXAMPLES.map((example, index) => {
                    const line = t(`hero.${example.copy}`);
                    const insertion =
                      example.mark === "insert"
                        ? t("hero.objectionInsert")
                        : "";
                    const at = insertion ? line.indexOf(insertion) : -1;
                    return (
                      <span
                        key={example.copy}
                        data-mark={example.mark}
                        data-active={
                          heroExample.value === index ? "" : undefined
                        }
                      >
                        {example.mark === "replace" && (
                          <em class="hero-draft" aria-hidden="true">
                            <del>{t("hero.essayDraft")}</del>
                          </em>
                        )}
                        {example.mark === "delete" && (
                          <em class="hero-draft" aria-hidden="true">
                            <del>{t("hero.dialogueFiller")}</del> {line}
                          </em>
                        )}
                        <em class="hero-reading">
                          {at >= 0 ? (
                            <>
                              {line.slice(0, at)}
                              <span class="hero-insertion">{insertion}</span>
                              {line.slice(at + insertion.length)}
                            </>
                          ) : (
                            line
                          )}
                          {example.mark === "footnote" && (
                            <sup aria-hidden="true" class="hero-footnote">
                              [1]
                            </sup>
                          )}
                        </em>
                      </span>
                    );
                  })}
                </span>
              </h1>
              <div class="landing-hero-benefits landing-deck mx-auto mt-6 max-w-2xl text-base sm:text-lg">
                {HERO_EXAMPLES.map((example, index) => (
                  <p
                    key={example.copy}
                    data-active={heroExample.value === index ? "" : undefined}
                  >
                    {t(`hero.${example.copy}Benefit`)}
                  </p>
                ))}
              </div>
              {/* The brief begins here, with the visitor's own piece. Its
                  title is set on a page as they type it; then the interview's
                  first question is asked about that title. Both go with the
                  visitor into the brief, which replies to them. */}
              <div
                class={[
                  "landing-rise-3 landing-opener",
                  { "is-titled": titled.value },
                ]}
              >
                <div
                  class={[
                    "landing-titlepage",
                    { "is-blank": !title.value.trim() },
                  ]}
                  aria-hidden="true"
                >
                  <span class="landing-titlepage__kicker">
                    {t("hero.titleKicker")}
                  </span>
                  <p class="landing-titlepage__title">
                    {title.value.trim() || "\u00a0"}
                  </p>
                  <span class="landing-titlepage__ornament">✦</span>
                </div>
                {titled.value ? (
                  <div class="landing-opener__ask">
                    <p class="landing-opener__question">
                      <GriffinMoment
                        motion="proof"
                        class="landing-opener__mark landing-opener__proof"
                      />
                      <span>
                        {t("hero.askQuestionTitled", { title: title.value })}
                      </span>
                    </p>
                    <ChatComposer
                      value={opening.value}
                      onValueChange$={$((value: string) => {
                        opening.value = value;
                        sample.value = -1;
                      })}
                      onSend$={sendOpening}
                      allowVoice={false}
                      label={t("hero.askQuestionTitled", {
                        title: title.value,
                      })}
                      placeholder={t("hero.askPlaceholder")}
                      sendLabel={t("hero.askSend")}
                    />
                    <p class="landing-opener__note">{t("hero.askNote")}</p>
                    <p class="landing-opener__ways">
                      <button
                        type="button"
                        class="landing-opener__way"
                        onClick$={startWithTitle}
                      >
                        {t("hero.titleOnly")} <span aria-hidden="true">→</span>
                      </button>
                      <button
                        type="button"
                        class="landing-opener__way"
                        onClick$={() => {
                          retitling.value = true;
                          titled.value = false;
                        }}
                      >
                        {t("hero.titleChange")}
                      </button>
                    </p>
                  </div>
                ) : (
                  <form
                    class="landing-titleform"
                    preventdefault:submit
                    onSubmit$={setTitle}
                  >
                    <label
                      class="landing-opener__question"
                      for="landing-working-title"
                    >
                      <picture
                        class="landing-titleform__griffin"
                        aria-hidden="true"
                      >
                        <source
                          media="(prefers-reduced-motion: reduce)"
                          srcset="/assets/griffin-mark.svg"
                        />
                        <img
                          src="/assets/landing/griffin-arrival.svg"
                          width={336}
                          height={198}
                          alt=""
                        />
                      </picture>
                      <span>{t("hero.titleQuestion")}</span>
                    </label>
                    <div class="landing-titleform__row">
                      <input
                        id="landing-working-title"
                        class="landing-titleform__input"
                        type="text"
                        value={title.value}
                        maxLength={TITLE_MAX_LENGTH}
                        placeholder={t("hero.titlePlaceholder")}
                        autocomplete="off"
                        autoCapitalize="words"
                        enterKeyHint="next"
                        onInput$={(_, input) => {
                          title.value = input.value;
                        }}
                      />
                      <button
                        type="submit"
                        class="btn-press landing-titleform__set"
                        disabled={!title.value.trim()}
                      >
                        {t("hero.titleSet")}
                      </button>
                    </div>
                  </form>
                )}
              </div>
              <p class="landing-hero__alts">
                <a href="#try" class="landing-hero__alt">
                  {t("hero.ctaTry")} <span aria-hidden="true">↓</span>
                </a>
                <a href="#walkthroughs" class="landing-hero__alt">
                  {t("hero.ctaWalk")} <span aria-hidden="true">→</span>
                </a>
              </p>
            </div>
            {!staticArtwork && (
              <div class="landing-hero__artwork-controls">
                <button
                  type="button"
                  aria-label={t("hero.pauseArtwork")}
                  title={t("hero.pauseArtwork")}
                  aria-pressed={pauseArtwork.value}
                  onClick$={() => {
                    pauseArtwork.value = !pauseArtwork.value;
                  }}
                >
                  <span aria-hidden="true">
                    {pauseArtwork.value ? "▶" : "Ⅱ"}
                  </span>
                </button>
                <button
                  type="button"
                  aria-label={t("hero.nextArtwork")}
                  title={t("hero.nextArtwork")}
                  onClick$={() => advanceArtwork(false)}
                >
                  <span aria-hidden="true">→</span>
                </button>
              </div>
            )}
            <a
              class="landing-scroll-cue"
              href="#try"
              aria-hidden="true"
              tabIndex={-1}
            >
              <span>{t("hero.scrollCue")}</span>
              <i />
            </a>
          </section>

          {/* ── The film, straight after the question ── */}
          <section
            class="landing-film mx-auto mt-14 max-w-4xl md:mt-20"
            data-scene="enter"
          >
            <LaunchFilm minimal />
            <p class="landing-turn__film-note">{t("turn.filmNote")}</p>
          </section>

          {/* ── The problem, in the visitor's terms ── */}
          <section
            id="problem"
            class="landing-problem mx-auto mt-16 max-w-6xl scroll-mt-8 md:mt-24"
            aria-labelledby="problem-title"
          >
            <div class="landing-section-head" data-reveal>
              <h2 id="problem-title" class="landing-title landing-h2">
                {t("problem.title")}
              </h2>
              <p class="landing-deck landing-lede">{t("problem.lede")}</p>
            </div>
            <ul class="landing-slips" data-reveal>
              {[1, 2, 3, 4].map((n) => (
                <li key={n} class="landing-slip" data-tilt style={`--n: ${n}`}>
                  <p class="landing-slip__label">
                    {t(`problem.slip${n}Label`)}
                  </p>
                  <p class="landing-slip__body">{t(`problem.slip${n}Body`)}</p>
                </li>
              ))}
            </ul>
            <figure class="landing-case paper-sheet" data-reveal>
              <blockquote class="landing-case__body">
                {t("problem.caseBody")}
              </blockquote>
              <figcaption class="landing-case__note">
                {t("problem.caseNote")}
              </figcaption>
            </figure>
          </section>

          <div
            class="ornament-divider my-16 md:my-24"
            style="font-family: var(--font-display);"
            aria-hidden="true"
          >
            ❦
          </div>

          <div id="editors" class="landing-marquee" data-scene="pass">
            <div class="landing-cast__viewport" data-cast-strip>
              <div class="landing-marquee__row landing-cast__row">
                {LANDING_PERSONAS.map((persona) => (
                  <span class="landing-cast__entry" key={persona.id}>
                    <button
                      type="button"
                      class="landing-cast__face"
                      aria-label={persona.name}
                      aria-describedby={
                        castQuote.value === persona.id
                          ? "cast-quote"
                          : undefined
                      }
                      onPointerEnter$={(event) => {
                        if (event.pointerType === "mouse")
                          castQuote.value = persona.id;
                      }}
                      onPointerLeave$={(event, button) => {
                        if (
                          event.pointerType === "mouse" &&
                          !button.matches(":focus-visible")
                        )
                          castQuote.value = "";
                      }}
                      onFocus$={(_, button) => {
                        if (button.matches(":focus-visible"))
                          castQuote.value = persona.id;
                      }}
                      onBlur$={() => {
                        castQuote.value = "";
                      }}
                      onClick$={() => {
                        castQuote.value = persona.id;
                      }}
                      onKeyDown$={(event) => {
                        if (event.key === "Escape") castQuote.value = "";
                      }}
                    >
                      <img
                        src={`/assets/manual/editors/${persona.id}.webp`}
                        alt=""
                        width={56}
                        height={56}
                        loading="lazy"
                        decoding="async"
                      />
                    </button>
                    {persona.name}
                  </span>
                ))}
              </div>
            </div>
            <div class="landing-cast__caption">
              <p
                aria-hidden="true"
                class="landing-marquee__row landing-marquee__row--back"
                style={{ visibility: castQuote.value ? "hidden" : "visible" }}
              >
                {[0, 1, 2].map((repeat) =>
                  [
                    "thesis",
                    "structure",
                    "style",
                    "evidence",
                    "citations",
                    "marginalia",
                  ].map((term) => (
                    <span key={`${repeat}-${term}`}>{t(`try.${term}`)} ·</span>
                  )),
                )}
              </p>
              {castQuote.value && (
                <p id="cast-quote" class="landing-cast__quote">
                  “{t(`try.note.${castQuote.value}Waiting`)}”
                </p>
              )}
            </div>
          </div>

          {/* ── Your turn: the editors read the visitor's own sentence ── */}
          <TryTheRoom
            title={workingTitle}
            opening={opening}
            sample={sample}
            onSend$={() => startFrom("try_it")}
          />

          {/* ── Who it is for ── */}
          <section
            id="audiences"
            class="landing-audiences mx-auto mt-20 max-w-6xl scroll-mt-8 md:mt-28"
            aria-labelledby="audiences-title"
          >
            <div class="landing-section-head" data-reveal>
              <h2 id="audiences-title" class="sr-only">
                {t("audiences.title")}
              </h2>
            </div>
            <ul class="landing-audience-grid">
              {AUDIENCES.map((audience, index) => (
                <li
                  key={audience.copy}
                  class="landing-audience paper-sheet"
                  data-reveal
                  style={`--reveal-delay: ${index * 90}ms`}
                >
                  <h3 class="landing-audience__title">
                    {t(`audiences.${audience.copy}Kicker`)}
                  </h3>
                  <p class="landing-audience__body">
                    {t(`audiences.${audience.copy}Body`)}
                  </p>
                  <p class="landing-status is-today">
                    {t(`audiences.${audience.copy}Status`)}
                  </p>
                  <a
                    class="landing-audience__link"
                    href={`#walk-${audience.walk}`}
                  >
                    {t(`audiences.${audience.copy}Link`)}{" "}
                    <span aria-hidden="true">→</span>
                  </a>
                </li>
              ))}
            </ul>
          </section>

          {/* ── Walkthroughs ── */}
          <section
            id="walkthroughs"
            class="landing-walkthroughs mt-20 scroll-mt-8 md:mt-28"
            aria-labelledby="walkthroughs-title"
          >
            <div class="mx-auto max-w-6xl">
              <div class="landing-section-head">
                <h2 id="walkthroughs-title" class="landing-title landing-h2">
                  {t("walk.title")}
                </h2>
                <p class="landing-deck landing-lede">{t("walk.lede")}</p>
              </div>
            </div>
            <div class="mx-auto mt-10 max-w-6xl">
              <JourneyWalkthrough />
            </div>
          </section>

          <div
            class="ornament-divider my-16 md:my-24"
            style="font-family: var(--font-display);"
            aria-hidden="true"
          >
            ❦
          </div>

          {/* ── Open today: the room, working ── */}
          <section
            id="editorial-room"
            class="scroll-mt-8"
            aria-labelledby="room-title"
          >
            <div class="mx-auto max-w-6xl">
              <div class="landing-section-head">
                <h2 id="room-title" class="landing-title landing-h2">
                  {t("room.title")}
                </h2>
                <p class="landing-deck landing-lede">{t("room.lede")}</p>
              </div>
            </div>
            <div id="workspace-preview" class="mt-10 scroll-mt-8">
              <WorkspaceTour />
            </div>
          </section>

          <nav
            id="how-it-works"
            class="landing-manual-links mx-auto max-w-6xl"
            aria-label={t("footer.docs")}
          >
            <strong>{t("footer.docs")}</strong>
            {["dossier", "the-piece", "marginalia", "apparatus"].map(
              (chapter, index) => (
                <a key={chapter} href={`/docs/#${chapter}`}>
                  {t(`room.p${index + 1}Title`)} ↗
                </a>
              ),
            )}
          </nav>

          {/* ── Closing scene: the visitor's piece, approved for the desk ── */}
          <section
            id="landing-closing"
            class="landing-closing mt-8 md:mt-28"
            data-scene="enter"
          >
            <div class="landing-closing-artwork paper-sheet paper-foxed relative overflow-hidden px-6 py-14 text-center sm:px-8 md:px-14 md:py-20">
              {/* Letterpress impression washed into the original aged-paper surface. */}
              <img
                src="/assets/landing/options-2026-09/option-05-1536.avif"
                srcset="/assets/landing/options-2026-09/option-05-768.avif 768w, /assets/landing/options-2026-09/option-05-1536.avif 1536w"
                sizes="(min-width: 768px) 64rem, 100vw"
                width={1536}
                height={1024}
                alt=""
                aria-hidden="true"
                loading="lazy"
                decoding="async"
                class="landing-closing-photo"
              />
              <div class="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2">
                <ImgApprovalStamp
                  class="h-40 w-40 opacity-[0.06]"
                  aria-hidden="true"
                />
              </div>
              <div class="relative z-10" data-reveal>
                <GriffinMoment motion="hop" class="mx-auto h-11 w-11" />
                <h2
                  key={ownWords > 0 ? "own" : "open"}
                  class="landing-title ink-bleed landing-typed-reveal mt-5 text-3xl leading-tight sm:text-4xl"
                  aria-label={
                    ownWords > 0 ? t("finale.title") : t("close.title")
                  }
                >
                  {typedSpans(
                    ownWords > 0 ? t("finale.title") : t("close.title"),
                  )}
                </h2>
                {/* The visitor's piece as they left it, and the stamp
                    coming down on it as the scene scrolls in. */}
                <figure
                  class={[
                    "landing-closing__sheet",
                    { "is-empty": ownWords === 0 },
                  ]}
                >
                  {workingTitle && (
                    <p class="landing-closing__title">{workingTitle}</p>
                  )}
                  <blockquote>
                    {opening.value.trim() || t("finale.empty")}
                  </blockquote>
                  <figcaption>
                    {ownWords > 0 && (
                      <>{t("try.words", { count: ownWords })} · </>
                    )}
                    {t("finale.caption")}
                  </figcaption>
                  <ImgApprovalStamp
                    class="landing-closing__stamp"
                    aria-hidden="true"
                  />
                </figure>
                <p class="landing-deck mx-auto mt-8 max-w-md text-base">
                  {ownWords > 0 ? t("finale.body") : t("close.body")}
                </p>
                <div class="mt-9 flex flex-wrap justify-center gap-3">
                  <button
                    onClick$={() => startFrom("footer")}
                    class="broadsheet-cta"
                  >
                    {ownWords > 0 ? t("try.send") : t("close.ctaStart")}
                  </button>
                  {onSkipToEditor$ && (
                    <button
                      onClick$={() => onSkipToEditor$("footer")}
                      class="broadsheet-cta secondary"
                    >
                      {t("close.ctaSkip")}
                    </button>
                  )}
                </div>
                {!signedIn && (
                  <p class="landing-closing__signin">
                    {t("finale.signinPrefix")}{" "}
                    <Link href="/signin/">{t("nav.signIn")}</Link>.{" "}
                    {t("finale.signinSuffix")}
                  </p>
                )}
                <p
                  class="mt-6 text-[0.9rem] text-[var(--color-ink-light)]"
                  style="font-family: var(--font-serif);"
                >
                  {t("close.desktopPrefix")}{" "}
                  <Link
                    class="landing-download-link underline decoration-[var(--color-vermilion)] decoration-1 underline-offset-4 hover:text-[var(--color-ink)]"
                    href={DESKTOP_DOWNLOAD_URL}
                  >
                    {t("close.desktopLink")}
                  </Link>{" "}
                  {t("close.desktopSuffix")}
                </p>
              </div>
            </div>
          </section>

          <details id="journey" class="landing-roadmap mx-auto mt-16 max-w-3xl">
            <summary>
              {t("turn.desk")}{" "}
              <span class="landing-status is-today">{t("turn.ready")}</span>
            </summary>
            <ul>
              {["s4", "s5", "s6", "s7"].map((stage) => (
                <li key={stage}>
                  <strong>{t(`turn.${stage}Title`)}</strong>
                  <p>{t(`turn.${stage}Body`)}</p>
                </li>
              ))}
            </ul>
            <a href="/house/publication/" class="underline">
              {t("turn.desk")} →
            </a>
            {" · "}
            <a href="/docs/#publication-desk" class="underline">
              {t("turn.guide")}
            </a>
          </details>

          {/* ── Colophon ── */}
          <footer class="mt-20 text-center md:mt-28">
            <div data-reveal>
              <GriffinMoment motion="bow" class="mx-auto h-9 w-9" />
            </div>
            <p class="landing-masthead-grand ink-bleed mt-4">TWYNE</p>
            <p
              class="mt-4 text-[0.95rem] text-[var(--color-ink-light)]"
              style="font-family: var(--font-serif); font-style: italic;"
            >
              {t("footer.motto")}
            </p>
            <nav
              class="mt-6 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-[0.72rem] uppercase tracking-[0.16em] text-[var(--color-ink-light)]"
              style="font-family: var(--font-typewriter);"
              aria-label={t("footer.label")}
            >
              <a href="/blog/" class="hover:text-[var(--color-ink)]">
                {t("footer.blog")}
              </a>
              <a href="/docs/" class="hover:text-[var(--color-ink)]">
                {t("footer.docs")}
              </a>
              <a href="/faq/" class="hover:text-[var(--color-ink)]">
                {t("footer.faq")}
              </a>
              <a href="/downloads/" class="hover:text-[var(--color-ink)]">
                {t("footer.downloads")}
              </a>
              <a href="/terms/" class="hover:text-[var(--color-ink)]">
                {t("footer.terms")}
              </a>
              <a
                href="/landing-artwork-credits.html"
                class="hover:text-[var(--color-ink)]"
              >
                {t("footer.artworkCredits")}
              </a>
              <a href="/privacy/" class="hover:text-[var(--color-ink)]">
                {t("footer.privacy")}
              </a>
              <a href="/pricing/" class="hover:text-[var(--color-ink)]">
                {t("footer.pricing")}
              </a>
            </nav>
          </footer>
        </div>
        <LandingDock
          signedIn={signedIn}
          title={workingTitle}
          opening={opening}
          sample={sample}
          onStart$={() => startFrom("dock")}
        />
      </div>
    );
  },
);
