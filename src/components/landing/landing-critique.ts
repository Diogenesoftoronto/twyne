/**
 * A taste of the room, run entirely in the visitor's browser.
 *
 * The landing page asks for the piece in one sentence (the interview's first
 * question) and lets the visitor watch the five editors mark that sentence up
 * as they scroll. The real editors are models reading against a brief; this
 * is a deterministic stand-in built from the same instincts (absolutes for
 * the Sceptic, filler for the Copy Chief, long breaths for the Reader) so the
 * preview is instant, offline, private and never wrong in a way that
 * embarrasses the product. Nothing here leaves the page.
 *
 * Notes come back as landing-dictionary ids plus parameters, so the page
 * translates them like the rest of its copy. The detectors read English;
 * in other languages the editors fall back to their general notes.
 */

export type LandingPersonaId =
  | "devil"
  | "angel"
  | "scholar"
  | "editor"
  | "reader";

export interface LandingPersona {
  id: LandingPersonaId;
  /** The editors' names are proper names and are never translated. */
  name: string;
  color: string;
}

/** Same names and ink as the cast in `utils/personas.ts`, in arrival order. */
export const LANDING_PERSONAS: LandingPersona[] = [
  {
    id: "devil",
    name: "Mlle. Sceptique",
    color: "var(--color-persona-devil)",
  },
  {
    id: "angel",
    name: "Sœur Encourageante",
    color: "var(--color-persona-angel)",
  },
  {
    id: "scholar",
    name: "Professeur Athenæum",
    color: "var(--color-persona-scholar)",
  },
  {
    id: "editor",
    name: "M. Le Stylo",
    color: "var(--color-persona-editor)",
  },
  {
    id: "reader",
    name: "Le Lecteur",
    color: "var(--color-persona-reader)",
  },
];

export interface CritiqueMark {
  start: number;
  end: number;
  /** A strike is the Copy Chief's rule through a word; the rest highlight. */
  kind: "highlight" | "strike";
  /**
   * A whole-sentence mark an editor falls back on when nothing smaller
   * caught their eye. It gives way wherever another editor marked a word.
   */
  broad?: boolean;
}

export interface CritiqueNote {
  persona: LandingPersona;
  /** Index into LANDING_PERSONAS; also the order the editors arrive in. */
  order: number;
  /** Landing dictionary id, under `try.note`. */
  key: string;
  params: Record<string, string | number>;
  mark: CritiqueMark | null;
}

export interface RubricScores {
  thesis: number;
  structure: number;
  style: number;
  evidence: number;
}

export interface Critique {
  words: number;
  sentences: number;
  notes: CritiqueNote[];
  scores: RubricScores;
}

export interface ProofSegment {
  text: string;
  /** Persona order of the mark covering this run, or -1 for plain text. */
  order: number;
  kind: CritiqueMark["kind"] | null;
}

/** Sample pitches, each with something for every editor to catch. */
export const LANDING_SAMPLE_IDS = ["sample1", "sample2", "sample3"] as const;

const ABSOLUTES =
  /\b(always|never|everyone|everybody|nobody|no one|all|every|clearly|obviously|undeniably|certainly|only|must)\b/i;
const FILLER =
  /\b(very|really|just|quite|actually|basically|literally|simply|somewhat|in order to|kind of|sort of)\b/i;
const PASSIVE = /\b(is|are|was|were|be|been|being)\s+[a-z]+ed\b/i;
const SOURCEY =
  /\b(studies|study|research|data|science|experts|statistics|percent|according)\b|%/i;
/** A figure, without the comma or full stop that may follow it. */
const NUMBER = /\b\d+(?:[.,]\d+)*%?/;
const CLAIM =
  /\b(is|are|was|were|should|must|will|won't|can't|isn't|aren't|means|proves|killed|matters|argues|shows)\b/i;
const TURN = /\b(because|so|therefore|but|yet|although|which means)\b/i;

interface Span {
  text: string;
  start: number;
  end: number;
}

function sentencesOf(text: string): Span[] {
  const out: Span[] = [];
  const re = /[^.!?]+[.!?]*/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const raw = m[0];
    const lead = raw.length - raw.trimStart().length;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const start = m.index + lead;
    out.push({ text: trimmed, start, end: start + trimmed.length });
  }
  return out;
}

const segmenter =
  typeof Intl !== "undefined" && "Segmenter" in Intl
    ? new Intl.Segmenter(undefined, { granularity: "word" })
    : null;

/**
 * Words as a reader counts them. The segmenter also counts Chinese and
 * Japanese, which put no spaces between words; whitespace is the fallback.
 */
export function wordCount(text: string): number {
  if (!segmenter) return (text.match(/\S+/g) ?? []).length;
  let count = 0;
  for (const part of segmenter.segment(text)) if (part.isWordLike) count++;
  return count;
}

function find(text: string, re: RegExp): Span | null {
  const m = re.exec(text);
  if (!m) return null;
  return { text: m[0], start: m.index, end: m.index + m[0].length };
}

/** A capitalised word that doesn't open its sentence: a name, a place. */
function properNoun(text: string, sentences: Span[]): Span | null {
  const starts = new Set(sentences.map((s) => s.start));
  const re = /\b[A-Z][a-zà-ÿ]{2,}(?:\s+[A-Z][a-zà-ÿ]+)*/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (starts.has(m.index)) continue;
    return { text: m[0], start: m.index, end: m.index + m[0].length };
  }
  return null;
}

function longestWord(text: string): Span | null {
  let best: Span | null = null;
  const re = /[\p{L}'-]{7,}/gu;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (!best || m[0].length > best.text.length) {
      best = { text: m[0], start: m.index, end: m.index + m[0].length };
    }
  }
  return best;
}

const clampScore = (n: number) => Math.max(1, Math.min(10, Math.round(n)));
/** A short excerpt for a note to quote. The note supplies the quote marks. */
const excerpt = (s: string) => (s.length > 48 ? `${s.slice(0, 46)}…` : s);

export function critiqueLine(input: string): Critique {
  const text = input;
  const words = wordCount(text);
  const sentences = sentencesOf(text);
  const [devil, angel, scholar, editor, reader] = LANDING_PERSONAS;

  const note = (
    persona: LandingPersona,
    order: number,
    key: string,
    mark: CritiqueMark | null = null,
    params: Record<string, string | number> = {},
  ): CritiqueNote => ({ persona, order, key, params, mark });

  if (words < 3) {
    return {
      words,
      sentences: sentences.length,
      notes: [
        note(devil, 0, "devilWaiting"),
        note(angel, 1, "angelWaiting"),
        note(scholar, 2, "scholarWaiting"),
        note(editor, 3, "editorWaiting"),
        note(reader, 4, "readerWaiting"),
      ],
      scores: { thesis: 1, structure: 1, style: 1, evidence: 1 },
    };
  }

  const notes: CritiqueNote[] = [];
  const hl = (s: Span): CritiqueMark => ({
    start: s.start,
    end: s.end,
    kind: "highlight",
  });
  const broad = (s: Span | undefined): CritiqueMark | null =>
    s ? { ...hl(s), broad: true } : null;

  // The Sceptic goes for the biggest claim in the room.
  const absolute = find(text, ABSOLUTES);
  notes.push(
    absolute
      ? note(devil, 0, "devilAbsolute", hl(absolute), {
          quote: excerpt(absolute.text),
        })
      : note(devil, 0, "devilObjection", broad(sentences[0])),
  );

  // The Patron keeps the most specific thing on the page.
  const specific =
    find(text, NUMBER) ?? properNoun(text, sentences) ?? longestWord(text);
  notes.push(
    specific
      ? note(angel, 1, "angelSpecific", hl(specific), {
          quote: excerpt(specific.text),
        })
      : note(angel, 1, "angelVoice"),
  );

  // The Scholar wants the record: a different figure than the one the
  // Patron praised, if there is one.
  const otherNumber = (() => {
    const re = new RegExp(NUMBER.source, "g");
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      const span = { text: m[0], start: m.index, end: m.index + m[0].length };
      if (!specific || span.end <= specific.start || span.start >= specific.end)
        return span;
    }
    return null;
  })();
  const sourcey = find(text, SOURCEY) ?? otherNumber ?? find(text, NUMBER);
  notes.push(
    sourcey
      ? note(scholar, 2, "scholarSource", hl(sourcey), {
          quote: excerpt(sourcey.text),
        })
      : note(scholar, 2, "scholarCite", broad(sentences[sentences.length - 1])),
  );

  // The Copy Chief takes the pencil to filler, then to the passive voice.
  const filler = find(text, FILLER);
  const passive = find(text, PASSIVE);
  notes.push(
    filler
      ? note(
          editor,
          3,
          "editorStrike",
          { start: filler.start, end: filler.end, kind: "strike" },
          { quote: excerpt(filler.text) },
        )
      : passive
        ? note(editor, 3, "editorPassive", hl(passive), {
            quote: excerpt(passive.text),
          })
        : note(editor, 3, "editorClean"),
  );

  // The Reader reports where attention ran out.
  const longest = sentences.reduce<Span | null>(
    (best, s) => (!best || wordCount(s.text) > wordCount(best.text) ? s : best),
    null,
  );
  const longestWords = longest ? wordCount(longest.text) : 0;
  notes.push(
    longest && longestWords > 28
      ? note(reader, 4, "readerLong", broad(longest), { count: longestWords })
      : words < 12
        ? note(reader, 4, "readerShort")
        : note(reader, 4, "readerHooked"),
  );

  const firstWords = sentences[0] ? wordCount(sentences[0].text) : 0;
  const fillerCount = (text.match(new RegExp(FILLER, "gi")) ?? []).length;
  const passiveCount = (text.match(new RegExp(PASSIVE, "gi")) ?? []).length;
  const avg = words / Math.max(1, sentences.length);

  const scores: RubricScores = {
    thesis: clampScore(
      3 +
        (CLAIM.test(text) ? 2 : 0) +
        (firstWords >= 8 && firstWords <= 30 ? 2 : 0) +
        (TURN.test(text) ? 1.5 : 0) -
        (absolute ? 0.5 : 0),
    ),
    structure: clampScore(
      (sentences.length <= 1 ? 5 : sentences.length === 2 ? 6.5 : 7.5) +
        (TURN.test(text) ? 1 : 0) -
        (longestWords > 28 ? 1.5 : 0),
    ),
    style: clampScore(
      9 - fillerCount * 1.5 - passiveCount - (avg > 26 ? 2 : 0),
    ),
    evidence: clampScore(
      2.5 +
        (NUMBER.test(text) ? 3 : 0) +
        (properNoun(text, sentences) ? 1.5 : 0) +
        (SOURCEY.test(text) ? 1 : 0),
    ),
  };

  return { words, sentences: sentences.length, notes, scores };
}

/** Rubric average on a hundred-point scale, as the card shows it. */
export function overallScore(scores: RubricScores): number {
  const values = Object.values(scores);
  return Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10);
}

/**
 * Cut the text into runs for the proof layer drawn behind the textarea.
 * Every character belongs to at most one mark, so the two layers stay
 * glyph-for-glyph. Word-level marks are laid first, in arrival order; a
 * broad sentence mark then fills only the characters still unmarked, so it
 * never hides another editor's word.
 */
export function proofSegments(
  text: string,
  notes: CritiqueNote[],
): ProofSegment[] {
  const owner = new Array<number>(text.length).fill(-1);
  const kinds = new Map<number, CritiqueMark["kind"]>();
  const marked = notes.filter(
    (n): n is CritiqueNote & { mark: CritiqueMark } => !!n.mark,
  );
  const lay = (broad: boolean) => {
    for (const n of marked) {
      if (!!n.mark.broad !== broad) continue;
      kinds.set(n.order, n.mark.kind);
      const end = Math.min(n.mark.end, text.length);
      for (let i = Math.max(0, n.mark.start); i < end; i++) {
        if (owner[i] === -1) owner[i] = n.order;
      }
    }
  };
  lay(false);
  lay(true);

  const out: ProofSegment[] = [];
  let start = 0;
  for (let i = 1; i <= text.length; i++) {
    if (i < text.length && owner[i] === owner[start]) continue;
    const order = owner[start];
    out.push({
      text: text.slice(start, i),
      order,
      kind: order < 0 ? null : (kinds.get(order) ?? "highlight"),
    });
    start = i;
  }
  return out;
}
