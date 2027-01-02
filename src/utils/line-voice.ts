/**
 * Voice on the brief's line.
 *
 * A writer can type an answer, dictate one, or work hands-free: the question
 * is read aloud, they answer out loud, and the room behaves exactly as it
 * does for a typed line. Nothing here is a second surface. Spoken words land
 * on the same line, go through the same floor, and draw the same editors.
 *
 * This module is the part that needs no microphone: telling an instruction
 * from an answer, hearing an editor's name where no `@` can be typed, and
 * deciding when the writer has stopped talking.
 */

import { fold, type FloorEditor } from "./room-floor";
import type { RoomLogLine } from "./room-log";

/**
 * What became of a committed line, typed or spoken: filed and the next
 * question is up, said in the room and answered, or nothing to report.
 */
export type LineOutcome =
  | { kind: "filed" }
  | { kind: "said"; lines: RoomLogLine[] }
  | { kind: "idle" };

/** Where the writer is in the brief, as hands-free needs to know it. */
export interface VoicePlace {
  step: number;
  question: string;
  /**
   * The thread the room speaks in on this question, so a line read aloud
   * lights the same player a click would. Null where there is no single line
   * to speak into.
   */
  scope: string | null;
  /** Names likely to be said, for the transcriber. */
  hint: string;
}

/* ── Spoken instructions ───────────────────────────────────────── */

export type VoiceCommand =
  | { kind: "next" }
  | { kind: "back" }
  | { kind: "repeat" }
  | { kind: "scratch" }
  | { kind: "stop" }
  | { kind: "goto"; index: number };

/** A question in the brief, by every name a writer might call it. */
export interface VoiceEntry {
  index: number;
  names: readonly string[];
}

/** An instruction is short. Anything longer is an answer that happens to open like one. */
const COMMAND_WORDS = 6;

/** Said around an instruction without changing it. */
const POLITE = new Set([
  "please",
  "ok",
  "okay",
  "now",
  "thanks",
  "um",
  "uh",
  "and",
  "just",
  "so",
]);

const PHRASES: ReadonlyArray<
  [Exclude<VoiceCommand["kind"], "goto">, readonly string[]]
> = [
  [
    "next",
    [
      "next",
      "next question",
      "next one",
      "file it",
      "file that",
      "file this",
      "file as is",
      "file it as is",
      "move on",
      "skip",
      "skip it",
      "skip this",
      "skip that",
      "skip this one",
    ],
  ],
  [
    "back",
    [
      "back",
      "go back",
      "previous",
      "previous question",
      "previous one",
      "last question",
    ],
  ],
  [
    "repeat",
    [
      "repeat",
      "repeat that",
      "repeat the question",
      "again",
      "say that again",
      "say it again",
      "read that back",
      "read it back",
      "read that again",
      "what was the question",
    ],
  ],
  [
    "scratch",
    [
      "scratch that",
      "scrap that",
      "strike that",
      "delete that",
      "clear that",
      "undo",
      "undo that",
    ],
  ],
  [
    "stop",
    [
      "stop",
      "stop listening",
      "stop there",
      "that's enough",
      "that's all",
      "i'm done",
    ],
  ],
];

function spokenWords(text: string): string[] {
  return fold(text)
    .replace(/[’`]/g, "'")
    .split(/[^a-z']+/)
    .map((word) => word.replace(/^'+|'+$/g, ""))
    .filter(Boolean);
}

/**
 * The instruction an utterance is, when it is nothing else. "Next." moves
 * on; "Next, I'd say nurses" is an answer and is left alone.
 */
export function spokenCommand(
  text: string,
  entries: readonly VoiceEntry[] = [],
): VoiceCommand | null {
  const words = spokenWords(text);
  while (words.length && POLITE.has(words[0])) words.shift();
  while (words.length && POLITE.has(words[words.length - 1])) words.pop();
  if (words.length === 0 || words.length > COMMAND_WORDS) return null;
  const said = words.join(" ");
  for (const [kind, phrases] of PHRASES)
    if (phrases.includes(said)) return { kind };

  const to = said.match(
    /^(?:(?:go|jump|skip|move|return|back|take me)(?: back)? )?to (?:the )?(.+)$/,
  );
  if (!to) return null;
  const wanted = to[1].split(" ").filter((word) => word !== "question");
  if (wanted.length === 0) return null;
  const entry = entries.find((candidate) =>
    candidate.names.some((name) => {
      const known = spokenWords(name);
      return wanted.every((word) => known.includes(word));
    }),
  );
  return entry ? { kind: "goto", index: entry.index } : null;
}

/* ── An editor named out loud ──────────────────────────────────── */

/** Said beside a name without being it. */
const COURTESY = new Set([
  "hey",
  "hi",
  "ok",
  "okay",
  "so",
  "and",
  "the",
  "le",
  "la",
  "les",
  "mr",
  "mme",
  "mlle",
  "ms",
  "mrs",
  "dr",
  "monsieur",
  "madame",
  "mademoiselle",
  "dear",
]);

/** A name this long may be heard a letter or two off ("Professor" for "Professeur"). */
const NEARLY_AT = 8;

function editDistance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min(
        row[j] + 1,
        next[j - 1] + 1,
        row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    row = next;
  }
  return row[b.length];
}

function callsEditor(called: string, editor: FloorEditor): boolean {
  const words = spokenWords(called).filter((word) => !COURTESY.has(word));
  const said = words.filter((word) => word.length >= 3);
  if (said.length === 0 || words.length > 4) return false;
  const name = spokenWords(editor.name);
  const role = spokenWords(editor.role);
  return said.every(
    (word) =>
      name.includes(word) ||
      role.includes(word) ||
      (word.length >= NEARLY_AT &&
        name.some(
          (known) =>
            known.length >= NEARLY_AT && editDistance(word, known) <= 2,
        )),
  );
}

/**
 * The editor an utterance is addressed to, when it opens or closes on their
 * name or their role: "Professor, what counts as a constraint?" or "Is that
 * too broad, Reader?". The name has to stand apart, set off by the pause a
 * transcriber writes as a comma, so an answer that merely mentions readers
 * stays an answer.
 */
export function spokenAddress<T extends FloorEditor>(
  text: string,
  cast: readonly T[],
): { editor: T; rest: string } | null {
  const said = text.trim();
  const open = said.match(/^([^,;:—–.!?？]{2,40})[,;:—–]\s+(\S.*)$/su);
  const close = said.match(
    /^(.*\S)[,;—–]\s+([^,;:—–.!?？]{2,40})([.!?？]*)$/su,
  );
  const tries: Array<[called: string, rest: string]> = [];
  if (open) tries.push([open[1], open[2]]);
  if (close) tries.push([close[2], `${close[1]}${close[3]}`]);
  for (const [called, rest] of tries) {
    const editor = cast.find((candidate) => callsEditor(called, candidate));
    if (editor) return { editor, rest: rest.trim() };
  }
  return null;
}

/* ── Words joining the line ────────────────────────────────────── */

/** Spoken words add to what the line holds; they never replace it. */
export function joinSpoken(held: string, heard: string): string {
  const before = held.trim();
  const added = heard.trim();
  if (!added) return before;
  return before ? `${before} ${added}` : added;
}

/* ── Knowing when the writer has stopped ───────────────────────── */

export interface PauseDetectorOptions {
  /** How often a level is pushed. */
  tickMs?: number;
  /** Quiet after speech that ends the turn. */
  pauseMs?: number;
  /** How long to wait for a first word before giving the microphone back. */
  patienceMs?: number;
  /** The longest one turn may run. */
  longestMs?: number;
  /** How far above the room's own noise a voice has to sit, on the 0–1 meter. */
  rise?: number;
}

export type PauseVerdict = "start" | "end" | "nobody" | null;

/**
 * Follows a microphone's loudness and says when a turn starts and ends.
 *
 * The threshold is not fixed. A quiet study and a kitchen differ by more than
 * a voice does from either, so the detector keeps the quietest level it has
 * heard as the room's own noise and listens for what rises above that. The
 * floor only climbs while nobody is talking, slowly, so a fan that comes on
 * mid-answer is not mistaken for the answer going on forever.
 *
 * A writer who has just heard the question often answers before the
 * microphone has heard the room at all. Their voice is then the first thing
 * measured and passes for the floor, until it stops and the real floor shows
 * underneath; at that point what came before is recognised as speech, so an
 * answer given in one breath is still an answer.
 *
 * It wants an unsmoothed reading: a level eased for a meter trails off over
 * a second or more and reads as a voice that will not stop.
 */
export function createPauseDetector(options: PauseDetectorOptions = {}) {
  const tickMs = options.tickMs ?? 100;
  const pauseMs = options.pauseMs ?? 1_600;
  const patienceMs = options.patienceMs ?? 15_000;
  const longestMs = options.longestMs ?? 90_000;
  const rise = options.rise ?? 0.04;
  /** One loud tick is a cough or a key; two is a voice. */
  const startTicks = 2;
  let floor = Number.POSITIVE_INFINITY;
  /** Consecutive ticks, up to this one, above the floor as it now stands. */
  let loud = 0;
  let quiet = 0;
  let ticks = 0;
  let heard = false;
  let done = false;
  /** Levels since the floor was last still in doubt; empty once a voice is heard. */
  let before: number[] = [];
  return {
    heard: () => heard,
    push(level: number): PauseVerdict {
      if (done) return null;
      ticks++;
      const value = Number.isFinite(level) ? Math.max(0, level) : 0;
      let verdict: PauseVerdict = null;
      if (value < floor) {
        floor = value;
        // The room is quieter than it first sounded. Measure what led up to
        // this against the floor as it now stands.
        loud = 0;
        for (let i = before.length - 1; i >= 0; i--) {
          if (before[i] < floor + rise) break;
          loud++;
        }
      }
      if (!heard) before.push(value);
      const voiced = value >= floor + rise;
      if (voiced) {
        loud++;
        quiet = 0;
      } else {
        quiet++;
        floor += (value - floor) * 0.02;
      }
      if (!heard && loud >= startTicks) {
        heard = true;
        before = [];
        verdict = "start";
        // Quiet is counted from the voice, not from before it was known.
        quiet = voiced ? 0 : 1;
      }
      if (!voiced) loud = 0;
      if (heard && quiet * tickMs >= pauseMs) {
        done = true;
        return "end";
      }
      if (!heard && ticks * tickMs >= patienceMs) {
        done = true;
        return "nobody";
      }
      if (ticks * tickMs >= longestMs) {
        done = true;
        return heard ? "end" : "nobody";
      }
      return verdict;
    },
  };
}
