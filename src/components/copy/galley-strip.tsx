import {
  $,
  component$,
  useSignal,
  useStore,
  useVisibleTask$,
  type QRL,
} from "@qwik.dev/core";
import {
  barAt,
  barOf,
  barsOf,
  ENDS,
  LENSES,
  onScale,
  sayEase,
  sayMinutes,
  sayPlace,
  sayWords,
  sentenceOf,
  type Bar,
  type Lens,
} from "../../utils/copy-desk/strip";
import { SENTENCE_SIZE, sentenceAt } from "../../../packages/corrector/src";
import type { DeskNote } from "../../utils/copy-desk/notes";
import type { Pencil } from "../../utils/copy-desk/signs";
import { copyDesk } from "./copy-desk";
import { useCopyNews } from "./copy-news";

const HIGH = 44;
/** Sentences longer than this all reach the top. */
const LONG = 46;

const LENS_WORDS: Record<Lens, { name: string; hint: string }> = {
  length: { name: "Rhythm", hint: "Rhythm: how long the sentences are" },
  manner: { name: "Manner", hint: "Manner: from plain to formal" },
  warmth: { name: "Warmth", hint: "Warmth: from cool to warm" },
  sight: { name: "Sight", hint: "Sight: from what is thought to what is seen" },
};

const box = (x: number, y: number, w: number, h: number) =>
  `M${x.toFixed(1)} ${y.toFixed(1)}h${w.toFixed(1)}v${h.toFixed(1)}h${(-w).toFixed(1)}z`;

/** The bars as few paths: what is told, what is spoken, and the highest peaks. */
function drawn(bars: readonly Bar[], lens: Lens) {
  let [told, spoken, peaks] = ["", "", ""];
  for (const { x, w, value, peak, speech } of bars) {
    if (lens === "length") {
      const h = (v: number) => Math.max(2, Math.min(1, v / LONG) * HIGH);
      const bar = box(x, HIGH - h(value), w, h(value));
      if (speech) spoken += bar;
      else told += bar;
      if (peak > value + 3) peaks += box(x, HIGH - h(peak), w, h(peak));
    } else {
      const h = Math.max(1.5, Math.abs(value) * (HIGH / 2));
      const bar = box(x, value > 0 ? HIGH / 2 - h : HIGH / 2, w, h);
      if (speech) spoken += bar;
      else told += bar;
    }
  }
  return { told, spoken, peaks };
}

/** Where each note falls on the strip, as one path. */
function ticks(
  notes: readonly DeskNote[],
  bars: readonly Bar[],
  sentences: Int32Array,
  blocks: ReadonlyMap<number, number>,
): string {
  const seen = new Set<Bar>();
  for (const note of notes) {
    const block = blocks.get(note.from - note.at);
    if (block === undefined) continue;
    const sentence = sentenceOf(sentences, block, note.at);
    const bar = sentence === null ? null : barOf(bars, sentence);
    if (bar) seen.add(bar);
  }
  return [...seen].map(({ x, w }) => box(x, 0, Math.max(2, w), 3)).join("");
}

/**
 * The piece in one line: a bar for every sentence. Pointing at one reads it
 * out, pressing goes to it.
 */
export const GalleyStrip = component$<{
  pencil: Pencil;
  /** Places on the scales that the dossier asks for. */
  wish: Record<Exclude<Lens, "length">, number> | null;
  wishWords: string;
  onLook$?: QRL<() => void>;
}>((props) => {
  const news = useCopyNews(["notes", "sofar"]);
  const root = useSignal<HTMLElement>();
  const state = useStore<{ width: number; lens: Lens; over: number }>({
    width: 0,
    lens: "length",
    over: -1,
  });

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    const measure = () => {
      const width = Math.floor(root.value?.clientWidth ?? 0);
      if (width) state.width = width;
    };
    const watch = new ResizeObserver(measure);
    if (root.value) watch.observe(root.value);
    measure();
    cleanup(() => watch.disconnect());
  });

  void news.value;
  const desk = copyDesk();
  const reading = desk?.reading;
  const sentences = reading?.sentences ?? new Int32Array();
  const { lens } = state;
  const bars = barsOf(sentences, state.width, lens);
  const paths = drawn(bars, lens);
  const blocks = new Map(desk?.passages.map(({ pos }, n) => [pos, n]) ?? []);
  const shown =
    desk?.notes.filter(({ pencil }) => pencil === props.pencil) ?? [];
  const over = state.over >= 0 ? bars[state.over] : undefined;
  /** How far the first reading of a long piece has come. */
  const part = desk?.state === "reading" ? desk.part : 1;
  const hand =
    part < 1 ? `M${(state.width * part).toFixed(1)} 0V${HIGH + 7}` : "";

  const point = $((event: PointerEvent) => {
    const all = copyDesk()?.reading?.sentences;
    const left = root.value?.getBoundingClientRect().left;
    if (!all || left === undefined) return;
    const now = barsOf(all, state.width, state.lens);
    const bar = barAt(now, event.clientX - left);
    state.over = bar ? now.indexOf(bar) : -1;
  });

  const go = $((index: number) => {
    const live = copyDesk();
    const all = live?.reading?.sentences;
    if (!live || !all) return;
    const bar = barsOf(all, state.width, state.lens)[index];
    if (!bar) return;
    const { block, from } = sentenceAt(all, bar.first);
    const passage = live.passages[block];
    if (passage) live.goTo(passage.pos + from);
  });

  return (
    <div class="galley-strip">
      <div
        ref={root}
        class={["galley-strip__bed", over ? "is-over" : ""]}
        role="slider"
        tabIndex={bars.length ? 0 : -1}
        aria-label="The piece, a bar for every sentence"
        aria-valuemin={1}
        aria-valuemax={Math.max(1, bars.length)}
        aria-valuenow={Math.max(1, state.over + 1)}
        aria-valuetext={over ? readOut(over, lens) : "No sentence chosen"}
        onPointerMove$={point}
        onPointerLeave$={() => {
          state.over = -1;
        }}
        onClick$={() => go(state.over)}
        onKeyDown$={(event) => {
          const by =
            event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
          if (by)
            state.over = Math.max(
              0,
              Math.min(bars.length - 1, state.over + by),
            );
          else if (event.key === "Enter") return go(state.over);
        }}
        onBlur$={() => {
          state.over = -1;
        }}
      >
        <svg width={state.width} height={HIGH + 7} aria-hidden="true">
          {over && (
            <rect
              class="galley-strip__over"
              x={over.x - 1}
              y={0}
              width={over.w + 2}
              height={HIGH}
            />
          )}
          <path class="galley-strip__peaks" d={paths.peaks} />
          <path class="galley-strip__told" d={paths.told} />
          <path class="galley-strip__spoken" d={paths.spoken} />
          <path
            class="galley-strip__rule"
            d={
              lens === "length"
                ? `M0 ${HIGH + 0.5}H${state.width}`
                : `M0 ${HIGH / 2}H${state.width}`
            }
          />
          <path
            class="galley-strip__ticks"
            data-pencil={props.pencil}
            transform={`translate(0 ${HIGH + 3})`}
            d={ticks(shown, bars, sentences, blocks)}
          />
          {hand && <path class="galley-strip__hand" d={hand} />}
        </svg>
      </div>
      <div class="galley-strip__foot">
        <p class="galley-strip__read" aria-live="off">
          {over ? (
            <Sentence bar={over} lens={lens} />
          ) : lens === "length" ? (
            <Figures />
          ) : (
            <Scale lens={lens} wish={props.wish} wishWords={props.wishWords} />
          )}
        </p>
        <div
          class="galley-strip__lenses"
          role="radiogroup"
          aria-label="What the strip shows"
        >
          {LENSES.map((one) => (
            <button
              key={one}
              type="button"
              role="radio"
              aria-checked={lens === one}
              aria-label={LENS_WORDS[one].name}
              title={LENS_WORDS[one].hint}
              class="galley-strip__lens"
              onClick$={() => {
                state.lens = one;
              }}
            >
              <LensGlyph lens={one} />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
});

const readOut = (bar: Bar, lens: Lens): string => {
  const which =
    bar.first === bar.last
      ? `Sentence ${bar.first + 1}`
      : `Sentences ${bar.first + 1} to ${bar.last + 1}`;
  return lens === "length"
    ? `${which}: ${Math.round(bar.value)} words${bar.first === bar.last ? "" : " each"}`
    : `${which}: ${sayPlace(lens, bar.value)}`;
};

const Sentence = ({ bar, lens }: { bar: Bar; lens: Lens }) => {
  const desk = copyDesk();
  const all = desk?.reading?.sentences;
  if (!all || bar.first * SENTENCE_SIZE >= all.length) return null;
  const { block, from, to } = sentenceAt(all, bar.first);
  const text = desk.passages[block]?.text.slice(from, to).replace(/\s+/g, " ");
  const value =
    lens === "length"
      ? `${Math.round(bar.value)} words${bar.first === bar.last ? "" : " each"}`
      : sayPlace(lens, bar.value);
  return (
    <>
      <b>{value}</b> <q>{text}</q>
    </>
  );
};

const Figures = () => {
  const figures = copyDesk()?.reading?.figures;
  if (!figures?.words) return null;
  const ease = sayEase(figures);
  const spoken = Math.round((figures.speech / figures.words) * 100);
  return (
    <>
      <b>{sayWords(figures.words)}</b>
      <span>{sayMinutes(figures.words)}</span>
      <span title="Words in a sentence, on average">
        {Math.round(figures.mean / 100)} a sentence
      </span>
      {spoken > 0 && <span>{spoken}% spoken</span>}
      {ease && (
        <span title={`Flesch reading ease: ${ease.score} of 100`}>
          {ease.say}
        </span>
      )}
    </>
  );
};

/** One scale, with where the piece is on it and where it was meant to be. */
const Scale = ({
  lens,
  wish,
  wishWords,
}: {
  lens: Exclude<Lens, "length">;
  wish: Record<Exclude<Lens, "length">, number> | null;
  wishWords: string;
}) => {
  const figures = copyDesk()?.reading?.figures;
  if (!figures?.words) return null;
  const [low, high] = ENDS[lens];
  // A whole piece stays nearer the middle than its sentences do.
  const here = onScale(figures[lens] * 1.6);
  const at = (value: number) => `${50 + value * 46}%`;
  return (
    <span class="galley-scale" title={`This piece is ${sayPlace(lens, here)}`}>
      <span>{low}</span>
      <span class="galley-scale__rule">
        {wish && (
          <i
            class="galley-scale__wish"
            style={{ left: at(wish[lens]) }}
            title={`The dossier asks for ${wishWords}`}
          />
        )}
        <i class="galley-scale__here" style={{ left: at(here) }} />
      </span>
      <span>{high}</span>
    </span>
  );
};

/** Bars, a bow tie, a flame and an eye. */
const LensGlyph = ({ lens }: { lens: Lens }) => (
  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
    {lens === "length" ? (
      <path d="M3 13V8M6.3 13V4M9.7 13V10M13 13V6" />
    ) : lens === "manner" ? (
      <path d="M6.8 6.6 2 4v8l4.8-2.6zM9.2 6.6 14 4v8L9.2 9.4zM6.8 6.4h2.4v3.2H6.8z" />
    ) : lens === "warmth" ? (
      <path d="M8 1.8c.5 2.6 3.9 4 3.9 7.6A3.9 3.9 0 0 1 8 13.9a3.9 3.9 0 0 1-3.9-4.5c.2-1.5 1.1-2.2 1.6-3.4.8.5 1.2 1.2 1.3 2C8 6.700 8.400 4.200 8 1.800z" />
    ) : (
      <path d="M1.600 8C3 5.400 5.300 4 8 4s5 1.400 6.400 4c-1.400 2.600-3.700 4-6.400 4s-5-1.400-6.400-4zM8 6.100a1.900 1.900 0 1 0 0 3.800 1.900 1.900 0 0 0 0-3.800z" />
    )}
  </svg>
);
