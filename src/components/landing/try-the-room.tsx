import {
  $,
  component$,
  useSignal,
  type PropFunction,
  type Signal,
} from "@qwik.dev/core";
import { useTranslate } from "gt-qwik";
import {
  LANDING_SAMPLE_IDS,
  critiqueLine,
  overallScore,
  proofSegments,
  type LandingPersonaId,
  type RubricScores,
} from "./landing-critique";
import { scrollSceneTo } from "./scroll-scenes";
import { OPENING_MAX_LENGTH } from "../../utils/brief-opening";

interface TryTheRoomProps {
  /** The working title from the hero, tidied; empty until one is set. */
  title: string;
  /**
   * The visitor's own sentence: the same answer the hero's composer holds,
   * so writing in either place writes in both.
   */
  opening: Signal<string>;
  /** Which sample is on the sheet, or -1 for the visitor's own sentence. */
  sample: Signal<number>;
  onSend$: PropFunction<() => void>;
}

/** Stage 0 is writing, 1 to 5 are the editors, 6 is the rubric. */
const STAGES = 7;
const RUBRIC: (keyof RubricScores)[] = [
  "thesis",
  "structure",
  "style",
  "evidence",
];
const ROLE_KEY: Record<LandingPersonaId, string> = {
  devil: "try.roleDevil",
  angel: "try.roleAngel",
  scholar: "try.roleScholar",
  editor: "try.roleEditor",
  reader: "try.roleReader",
};

/**
 * "Your turn": the interview's first question, asked on a manuscript sheet.
 * The visitor tells the piece in one sentence, and as they scroll through
 * the pinned stage the five editors arrive one by one, each marking the
 * sentence where it argues with it, until the rubric grades it. The sentence
 * then opens the brief, exactly as an answer in the hero would.
 *
 * The marks are drawn on a proof layer behind a transparent textarea, set
 * glyph-for-glyph in the same type, so they follow the words live while
 * the visitor keeps typing. Without scripting, with reduced motion, or on a
 * screen too short to hold the stage, nothing is pinned and every note reads
 * in order.
 */
export const TryTheRoom = component$<TryTheRoomProps>(
  ({ title, opening, sample, onSend$ }) => {
    const t = useTranslate();
    const section = useSignal<HTMLElement>();
    const input = useSignal<HTMLTextAreaElement>();
    const sampleId = LANDING_SAMPLE_IDS[sample.value] as string | undefined;
    const text = sampleId ? t(`try.${sampleId}`) : opening.value;
    const result = critiqueLine(text);
    const segments = proofSegments(text, result.notes);
    const overall = overallScore(result.scores);
    const own = opening.value.trim().length > 0;

    const jumpTo = $((stage: number) => {
      if (!section.value) return;
      scrollSceneTo(section.value, Math.min(1, (stage + 0.6) / STAGES));
    });

    return (
      <section
        id="try"
        ref={section}
        class="try-room"
        data-scene="pin"
        style={`--n: ${STAGES}`}
        aria-labelledby="try-title"
      >
        <div class="try-room__stage" data-scene-stage>
          <header class="try-room__head">
            <p class="try-room__kicker">{t("try.kicker")}</p>
            <h2 id="try-title" class="landing-title try-room__title">
              {title ? t("try.titleTitled", { title }) : t("try.title")}
            </h2>
          </header>

          <div class="try-room__grid">
            <div class="try-room__desk">
              <div class="try-sheet">
                <div class="try-sheet__meta">
                  <span class="try-sheet__name">
                    {title || t("try.untitled")}
                  </span>
                  <span>{t("try.words", { count: result.words })}</span>
                </div>
                <label class="sr-only" for="try-line">
                  {t("try.label")}
                </label>
                <div class="try-sheet__field">
                  <div class="try-sheet__proof" aria-hidden="true">
                    {/* Its own element, so the run list can grow and shrink
                        without Qwik recreating what follows it. */}
                    <span>
                      {segments.map((seg, k) =>
                        seg.order < 0 ? (
                          <span key={k}>{seg.text}</span>
                        ) : (
                          <mark
                            key={k}
                            class={[
                              "try-mark",
                              seg.kind === "strike" ? "try-mark--strike" : "",
                            ]}
                            style={`--i: ${seg.order + 1}; --c: ${result.notes[seg.order].persona.color}`}
                          >
                            {seg.text}
                          </mark>
                        ),
                      )}
                    </span>
                    {/* Holds the last line open when the text ends in a
                        line break, as the textarea does. */}
                    {"​"}
                  </div>
                  <textarea
                    id="try-line"
                    ref={input}
                    class="try-sheet__input"
                    value={text}
                    spellcheck={false}
                    maxLength={OPENING_MAX_LENGTH}
                    placeholder={t("try.placeholder")}
                    onInput$={(_, el) => {
                      opening.value = el.value;
                      sample.value = -1;
                    }}
                  />
                </div>
                <div
                  class="try-sheet__samples"
                  role="group"
                  aria-label={t("try.samplesLabel")}
                >
                  <button
                    type="button"
                    class={["try-chip", sample.value < 0 ? "is-active" : ""]}
                    aria-pressed={sample.value < 0}
                    onClick$={() => {
                      sample.value = -1;
                      input.value?.focus({ preventScroll: true });
                    }}
                  >
                    {t("try.own")}
                  </button>
                  {LANDING_SAMPLE_IDS.map((id, index) => (
                    <button
                      key={id}
                      type="button"
                      class={[
                        "try-chip",
                        sample.value === index ? "is-active" : "",
                      ]}
                      aria-pressed={sample.value === index}
                      onClick$={() => {
                        sample.value = index;
                      }}
                    >
                      {t(`try.${id}Label`)}
                    </button>
                  ))}
                </div>
                {sampleId && (
                  <p class="try-sheet__note">{t("try.sampleNote")}</p>
                )}
              </div>

              <div class="try-rubric" style="--i: 6">
                <div class="try-rubric__head">
                  <span>{t("try.rubric")}</span>
                  <strong>{overall}</strong>
                </div>
                <ul>
                  {RUBRIC.map((key) => (
                    <li key={key} style={`--score: ${result.scores[key]}`}>
                      <span>{t(`try.${key}`)}</span>
                      <span class="try-rubric__bar" />
                      <span class="try-rubric__num">
                        {result.scores[key]}/10
                      </span>
                    </li>
                  ))}
                </ul>
                <button
                  type="button"
                  class="broadsheet-cta try-rubric__send"
                  onClick$={onSend$}
                >
                  {own ? t("try.send") : t("close.ctaStart")}
                </button>
              </div>
            </div>

            <ol class="try-notes">
              {/* Fills the empty column until the first editor arrives. */}
              <li class="try-cue" aria-hidden="true">
                <span class="try-cue__arrow">↓</span>
                {t("try.cue")}
              </li>
              {result.notes.map((note) => (
                <li
                  key={note.persona.id}
                  class="try-note"
                  style={`--i: ${note.order + 1}; --c: ${note.persona.color}`}
                >
                  <img
                    class="try-note__portrait"
                    src={`/assets/manual/editors/${note.persona.id}.webp`}
                    width={480}
                    height={600}
                    alt=""
                    loading="lazy"
                    decoding="async"
                  />
                  <div>
                    <p class="try-note__who">
                      <strong>{note.persona.name}</strong>
                      <span>{t(ROLE_KEY[note.persona.id])}</span>
                    </p>
                    <p class="try-note__text">
                      {t(`try.note.${note.key}`, note.params)}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </div>

          <nav class="try-room__rail" aria-label={t("try.rail")}>
            <span class="contents">
              {result.notes.map((note) => (
                <button
                  key={note.persona.id}
                  type="button"
                  style={`--i: ${note.order + 1}; --c: ${note.persona.color}`}
                  onClick$={() => jumpTo(note.order + 1)}
                  aria-label={`${note.persona.name}, ${t(ROLE_KEY[note.persona.id])}`}
                >
                  <span />
                </button>
              ))}
            </span>
            <button
              type="button"
              style="--i: 6; --c: var(--color-ink)"
              onClick$={() => jumpTo(6)}
              aria-label={t("try.rubric")}
            >
              <span />
            </button>
          </nav>
          <p class="try-room__fine">{t("try.fine")}</p>
        </div>
      </section>
    );
  },
);
