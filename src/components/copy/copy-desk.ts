/**
 * The copy desk of the piece being written.
 *
 * One per open manuscript. It has the corrector read the text while the writer
 * rests, sets the notes on the page, follows them through every edit, and
 * carries out what is decided about them. The marks in the text, the slip
 * beside the line and the board's Copy desk all read from here.
 *
 * Marks are painted with the CSS Custom Highlight API, so nothing here touches
 * the document until a correction is taken.
 */
import type { Editor } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import type { Transaction } from "@tiptap/pm/state";
import { Mapping } from "@tiptap/pm/transform";
import {
  corrector,
  type Case,
  type Choice,
  type Dialect,
  type House,
  type Reading,
} from "../../../packages/corrector/src";
import {
  reportApplicationDiagnostic,
  reportApplicationError,
} from "../../utils/application-diagnostics";
import { editFor } from "../../utils/copy-desk/edits";
import {
  DIALECT_WORDS,
  guessDialect,
  isEnglish,
} from "../../utils/copy-desk/english";
import {
  follow,
  isMarked,
  isTurnedTo,
  markOf,
  named,
  passageAt,
  setOnPage,
  standsAlready,
  waitsForHand,
  wordsOf,
  type DeskNote,
  type Hand,
  type Leaves,
  type Turn,
} from "../../utils/copy-desk/notes";
import { passagesOf, type PagePassage } from "../../utils/copy-desk/passages";
import { isKeepable } from "../../utils/copy-desk/signs";
import {
  changeKeptWords,
  changeStanding,
  charterId,
  charterRule,
  loadKeptWords,
  loadStanding,
  NOTHING_STANDS,
  placeKey,
  silencedBy,
} from "../../utils/copy-desk/standing";
import {
  HOUSE_CHANGED_EVENT,
  loadHouseState,
  removeCharterItem,
  upsertCharterItem,
} from "../../utils/house-store";
import {
  loadStoryNames,
  STORY_NAMES_CHANGED,
  storyScopeFor,
} from "../../utils/story/names";
import {
  placeBeside,
  rangeOnPage,
  scrollerOf,
  type SlipPlace,
} from "../editor/beside-line";

export const COPY_DESK = "twyne:copy-desk";
/** What moved: the notes, how far a reading is, the note looked at, the caret. */
export type CopyNews = "notes" | "sofar" | "here" | "caret";

/** Asks for the slip at a note. */
export const COPY_SLIP = "twyne:copy-slip";
export interface CopySlipRequest {
  note: number;
  /** Move the keyboard into it. */
  focus?: boolean;
}

export type DeskState =
  /** The words are on their way; `part` says how many are here. */
  | "opening"
  | "reading"
  | "read"
  /** The piece isn't in English. */
  | "foreign"
  | "failed";

/** What was just decided, for as long as it can be taken back at a touch. */
export interface Receipt {
  did: "taken" | "stood" | "group" | "kind" | "kept";
  /** The words it was about, or how many places. */
  about: string;
  code: string;
  title: string;
  group: string;
  undo(): Promise<unknown> | unknown;
}

const MARKS_KEY = "twyne:copy-marks";
const ENGLISH_KEY = "twyne:english";
const PAINT = {
  red: "twyne-copy-red",
  blue: "twyne-copy-blue",
  here: "twyne-copy-here",
} as const;

const remembered = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const remember = (key: string, value: string | null) => {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* It holds for this visit. */
  }
};

let current: CopyDesk | null = null;
/** The desk of the piece being written. */
export const copyDesk = (): CopyDesk | null => current;
const lay = (desk: CopyDesk | null) => {
  current = desk;
  tell("notes");
};

const tell = (news: CopyNews) =>
  window.dispatchEvent(new CustomEvent<CopyNews>(COPY_DESK, { detail: news }));

let asked: CopySlipRequest | null = null;
export function openCopySlip(request: CopySlipRequest): void {
  asked = request;
  window.dispatchEvent(new Event(COPY_SLIP));
}
/** The slip mounts a moment after the page, and must not miss the first call. */
export function takeCopySlip(): CopySlipRequest | null {
  const request = asked;
  asked = null;
  return request;
}

/** Not kept. What was decided before is still there. */
const notKept = (error: unknown): null => {
  reportApplicationError("twyne:copy-desk:save", error, {
    title: "That was not saved on the copy desk",
    dedupeKey: "copy-desk-save",
  });
  return null;
};

const allowsMark = () => typeof CSS !== "undefined" && "highlights" in CSS;

export class CopyDesk {
  readonly folioId: string;
  readonly readOnly: boolean;
  state: DeskState = "opening";
  /** Of the words fetched while opening, of the piece while reading. */
  part = 0;
  /** Everything that is not let stand, in the order of the text. */
  notes: DeskNote[] = [];
  reading: Reading | null = null;
  passages: PagePassage[] = [];
  /** The note looked at, on the page and in the list. */
  here: number | null = null;
  receipt: Receipt | null = null;
  dialect: Dialect = "us";
  /** Chosen by the writer, not worked out. */
  chosen = false;
  /** Mark what is wrong in the text while writing. */
  marks = true;
  /** Words the writer keeps, as they were given. */
  kept: string[] = [];

  private all: DeskNote[] = [];
  private turn: Turn | null = null;
  private names: string[] = [];
  private leaves: Leaves = {
    standing: NOTHING_STANDS,
    silenced: new Set(),
    kept: new Set(),
    phrases: new Set(),
  };
  private hand: Hand | null = null;
  private guessedAt = 0;
  /** The writer says that this is English. */
  private insisted = false;
  /** Edits since the notes were last set on the page. */
  private moved = new Mapping();
  /** Edits since the reading under way was asked for. */
  private since = new Mapping();
  private readingNow = false;
  /** Which reading was asked for last. An earlier one has nothing left to say. */
  private asked = 0;
  private stops: (() => void)[] = [];
  private stopped = false;
  private timers = new Map<string, number>();
  private frame = 0;
  private painted: { top: number; bottom: number } | null = null;
  private scroller: HTMLElement | null = null;
  /** What the browser was told to do about spelling before the desk opened. */
  private spellcheck: string | null = null;

  constructor(
    private editor: Editor,
    folioId: string,
    readOnly: boolean,
  ) {
    this.folioId = folioId;
    this.readOnly = readOnly;
  }

  /* ── Opening and closing ─────────────────────────────────────────────── */

  async open(): Promise<void> {
    this.marks = remembered(MARKS_KEY) !== "false";
    const english = remembered(ENGLISH_KEY);
    if (english && english in DIALECT_WORDS) {
      this.dialect = english as Dialect;
      this.chosen = true;
    }
    const [words, standing] = await Promise.all([
      loadKeptWords(),
      loadStanding(this.folioId),
    ]);
    if (this.stopped || this.editor.isDestroyed) return;
    this.keep(words.words, words.phrases);
    this.leaves = { ...this.leaves, standing };
    await this.rehouse(false);
    if (this.stopped || this.editor.isDestroyed) return;
    this.scroller = scrollerOf(this.editor);
    this.listen();
    lay(this);
    // The page comes first. The desk is staffed once it is on the table.
    const start = () => this.later("read", 0, () => this.read());
    if ("requestIdleCallback" in window)
      this.later("idle", 1500, () =>
        requestIdleCallback(start, { timeout: 4000 }),
      );
    else this.later("idle", 2500, start);
  }

  close(): void {
    this.stopped = true;
    for (const stop of this.stops.splice(0)) stop();
    for (const timer of this.timers.values()) clearTimeout(timer);
    cancelAnimationFrame(this.frame);
    this.clearPaint();
    this.browserSpelling(true);
    if (current === this) lay(null);
  }

  private listen() {
    const { editor } = this;
    const onWindow = (name: string, listener: (event: Event) => void) => {
      window.addEventListener(name, listener);
      this.stops.push(() => window.removeEventListener(name, listener));
    };
    onWindow(HOUSE_CHANGED_EVENT, () => void this.rehouse(true));
    onWindow(STORY_NAMES_CHANGED, () => void this.rehouse(true));
    onWindow("resize", () => this.repaint());

    const onTransaction = ({
      transaction: tr,
    }: {
      transaction: Transaction;
    }) => {
      if (tr.docChanged) {
        // Undo would now take back what was written since, not the correction.
        if (this.receipt?.did === "taken") this.forget();
        this.moved.appendMapping(tr.mapping);
        if (this.readingNow) this.since.appendMapping(tr.mapping);
        this.wrote(tr);
        this.later("follow", 140, () => {
          this.settle();
          this.repaint();
        });
        // A writer who never stops is still read now and then.
        this.later("read", 500, () => this.read(), 4000);
      }
      if (tr.docChanged || tr.selectionSet)
        this.later("caret", 140, () => this.caretMoved());
    };
    editor.on("transaction", onTransaction);
    this.stops.push(() => editor.off("transaction", onTransaction));

    const onScroll = () => {
      const top = this.scroller?.scrollTop ?? window.scrollY;
      if (!this.painted || top < this.painted.top || top > this.painted.bottom)
        this.repaint();
    };
    const scrolls: EventTarget = this.scroller ?? window;
    scrolls.addEventListener("scroll", onScroll, { passive: true });
    this.stops.push(() => scrolls.removeEventListener("scroll", onScroll));

    const { dom } = editor.view;
    const onClick = (event: MouseEvent) => {
      if (event.button || event.detail > 1) return;
      if (event.shiftKey || event.ctrlKey || event.metaKey || event.altKey)
        return;
      if (!this.marks || !editor.state.selection.empty) return;
      const note = this.noteUnder(event.clientX, event.clientY);
      if (!note) return;
      this.lookAt(note.id, false);
      openCopySlip({ note: note.id });
    };
    dom.addEventListener("click", onClick);
    this.stops.push(() => dom.removeEventListener("click", onClick));

    const flow = new MutationObserver(() => this.repaint());
    flow.observe(document.documentElement, { attributeFilter: ["data-flow"] });
    this.stops.push(() => flow.disconnect());
    this.stops.push(
      corrector().watch((opening) => {
        if (opening.state === "opening") {
          this.state = "opening";
          this.part = opening.part;
          tell("sofar");
        } else if (opening.state === "failed") {
          this.state = "failed";
          this.browserSpelling(true);
          tell("notes");
        }
      }),
    );
  }

  private later(name: string, wait: number, work: () => void, most?: number) {
    const now = performance.now();
    const started = `${name}:since`;
    const before = this.timers.get(name);
    if (before !== undefined && most !== undefined) {
      const since = this.timers.get(started);
      if (since !== undefined && now - since > most) return;
    }
    clearTimeout(before);
    if (most !== undefined && !this.timers.has(started))
      this.timers.set(started, now);
    this.timers.set(
      name,
      window.setTimeout(() => {
        this.timers.delete(name);
        this.timers.delete(started);
        if (!this.stopped && !this.editor.isDestroyed) work();
      }, wait),
    );
  }

  /** Read the book's names again, and what its Charter lets stand. */
  private async rehouse(again: boolean) {
    try {
      const house = await loadHouseState();
      const names = await loadStoryNames(storyScopeFor(house, this.folioId));
      if (this.stopped) return;
      const silenced = silencedBy(house, this.folioId);
      const known = names.flatMap(({ name, aliases }) => [name, ...aliases]);
      const changed = known.join("\n") !== this.names.join("\n");
      this.names = known;
      this.leaves = { ...this.leaves, silenced };
      if (!again) return;
      if (changed) this.later("read", 200, () => this.read());
      this.sift();
    } catch (error) {
      reportApplicationDiagnostic("twyne:copy-desk:house", error);
    }
  }

  /* ── Reading ─────────────────────────────────────────────────────────── */

  house(): House {
    return { dialect: this.dialect, kept: [...this.kept, ...this.names] };
  }

  /** Read the piece as it stands. What has not changed is not read again. */
  async read(): Promise<void> {
    const asked = ++this.asked;
    const late = () =>
      asked !== this.asked || this.stopped || this.editor.isDestroyed;
    const passages = passagesOf(this.editor.state.doc);
    this.passages = passages;
    const sample = passages
      .map(({ text }) => text)
      .join("\n")
      .slice(0, 20_000);
    if (!this.insisted && !isEnglish(sample)) {
      this.readingNow = false;
      this.found([], null, "foreign");
      return;
    }
    // The spelling a piece keeps shows after a page or so, and then holds.
    if (!this.chosen && this.guessedAt < 1200) {
      this.guessedAt = sample.length;
      this.dialect = guessDialect(sample, navigator.languages ?? []);
    }
    this.since = new Mapping();
    this.readingNow = true;
    let reading: Reading | null;
    try {
      reading = await corrector().read(
        this.folioId,
        this.house(),
        passages.map(({ sort, text }) => ({ sort, text })),
        (part) => {
          if (late()) return;
          this.state = "reading";
          this.part = part;
          tell("sofar");
        },
      );
    } catch (error) {
      if (late()) return;
      reportApplicationDiagnostic("twyne:copy-desk:read", error);
      this.readingNow = false;
      this.state = "failed";
      this.browserSpelling(true);
      tell("notes");
      return;
    }
    // Overtaken by a newer reading, or the piece was put away.
    if (!reading || late()) return;
    this.readingNow = false;
    const now = passagesOf(this.editor.state.doc);
    let fresh = setOnPage(reading.findings, passages);
    if (this.since.maps.length) fresh = follow(fresh, this.since, now);
    this.settle();
    this.passages = now;
    this.found(named(this.withoutProposals(fresh), this.all), reading, "read");
  }

  private found(all: DeskNote[], reading: Reading | null, state: DeskState) {
    this.all = all;
    this.reading = reading;
    this.state = state;
    this.part = 1;
    this.moved = new Mapping();
    this.browserSpelling(state !== "read");
    this.sift();
  }

  /** Words an editor has proposed to change are the proposal's business. */
  private withoutProposals(
    notes: Omit<DeskNote, "id">[],
  ): Omit<DeskNote, "id">[] {
    const mark = this.editor.schema.marks.suggestion;
    if (!mark) return notes;
    let passage: PagePassage | null = null;
    let marked = false;
    return notes.filter((note) => {
      if (!passage || note.from - note.at !== passage.pos) {
        passage = passageAt(this.passages, note.from);
        const block = passage?.block;
        marked = !!block && block.rangeHasMark(0, block.content.size, mark);
      }
      return (
        !marked ||
        !passage!.block.rangeHasMark(
          Math.max(0, note.at - 1),
          Math.min(note.end + 1, passage!.block.content.size),
          mark,
        )
      );
    });
  }

  /** Bring the notes up to the text as it now stands. */
  private settle() {
    if (!this.moved.maps.length) return;
    const moved = this.moved;
    this.moved = new Mapping();
    this.passages = passagesOf(this.editor.state.doc);
    this.all = follow(this.all, moved, this.passages);
    this.sift();
  }

  /** Leave out what the writer let stand, and what is still being written. */
  private sift() {
    const before = this.notes;
    this.notes = this.all.filter(
      (note) =>
        !standsAlready(note, this.leaves) && !waitsForHand(note, this.hand),
    );
    if (this.here !== null && !this.notes.some(({ id }) => id === this.here)) {
      // The next one takes its place under the eye.
      const was = before.find(({ id }) => id === this.here);
      const next = was
        ? this.inTurn().find(({ from }) => from >= was.from)
        : undefined;
      this.here = next?.id ?? null;
    }
    this.repaint();
    tell("notes");
  }

  /* ── The writer's hand ───────────────────────────────────────────────── */

  private wrote(tr: Transaction) {
    const { $head, empty } = this.editor.state.selection;
    // Collaborators and undo change the text without a hand on it here.
    if (!empty || tr.getMeta("y-sync$") || tr.getMeta("history$")) return;
    this.hand = { start: $head.start(), caret: $head.pos, moving: true };
    this.later("hand", 1200, () => {
      if (!this.hand) return;
      this.hand = { ...this.hand, moving: false };
      this.sift();
    });
  }

  private caretMoved() {
    const { $head } = this.editor.state.selection;
    if (this.hand) {
      const start = $head.start();
      const left = start !== this.hand.start;
      this.hand = left ? null : { ...this.hand, caret: $head.pos };
      if (left) this.sift();
    }
    tell("caret");
  }

  /* ── Looking ─────────────────────────────────────────────────────────── */

  /** What the board shows; its pencil's marks show in the text too. */
  turnTo(turn: Turn | null) {
    const same =
      this.turn?.pencil === turn?.pencil && this.turn?.pass === turn?.pass;
    this.turn = turn;
    if (!same) this.repaint();
  }

  /** The notes the board is turned to; without a board, what is marked. */
  inTurn(): DeskNote[] {
    const { turn } = this;
    return this.notes.filter((note) =>
      turn ? isTurnedTo(turn, note) : isMarked(note, null),
    );
  }

  note(id: number | null): DeskNote | undefined {
    return id === null ? undefined : this.notes.find((note) => note.id === id);
  }

  /** Put the eye on a note, and the page under it when asked to. */
  lookAt(id: number | null, scroll = true) {
    if (this.here !== id) {
      this.here = id;
      this.repaint();
      tell("here");
    }
    if (scroll && id !== null) this.show(id);
  }

  /** The next note after the caret, or after the one looked at; round and round. */
  step(by: 1 | -1, from: "caret" | "here" = "here"): DeskNote | null {
    this.settle();
    const notes = this.inTurn();
    if (!notes.length) return null;
    const here = from === "here" ? this.note(this.here) : undefined;
    const at = here ? here.from : this.editor.state.selection.head;
    // Going back meets the last one before here first.
    const way = by > 0 ? notes : [...notes].reverse();
    const next =
      way.find((n) =>
        by < 0 ? n.from < at : here ? n.from > at : n.to >= at,
      ) ?? way[0];
    this.lookAt(next.id);
    return next;
  }

  /** The first note in turn from a place on. */
  after(from: number): DeskNote | null {
    return this.inTurn().find((note) => note.from >= from) ?? null;
  }

  /** Where a slip lies that is about words standing at `rect`. */
  beside(rect: DOMRect, widths: { wide: number; narrow: number }): SlipPlace {
    return placeBeside(this.editor, rect, widths);
  }

  /** Where a note's words stand on the screen: their first line. */
  rectOf(id: number): DOMRect | null {
    const note = this.note(id);
    if (!note) return null;
    const { from, to } = markOf(note);
    const range = rangeOnPage(this.editor, from, to);
    return range?.getClientRects()[0] ?? range?.getBoundingClientRect() ?? null;
  }

  private show(id: number) {
    const rect = this.rectOf(id);
    const scroller = this.scroller;
    if (!rect || !scroller) return;
    const box = scroller.getBoundingClientRect();
    const room = Math.min(140, box.height / 4);
    if (rect.top >= box.top + room && rect.bottom <= box.bottom - room) return;
    scroller.scrollBy({ top: rect.top - box.top - box.height * 0.38 });
  }

  /** Put the caret on the words of a note. */
  enter(id: number) {
    const note = this.note(id);
    if (!note) return this.focusLine();
    this.editor
      .chain()
      .setTextSelection(note.to)
      .focus(undefined, { scrollIntoView: true })
      .run();
  }
  goTo(from: number) {
    this.editor
      .chain()
      .setTextSelection(from)
      .focus(undefined, { scrollIntoView: true })
      .run();
  }
  focusLine() {
    this.editor.commands.focus(undefined, { scrollIntoView: false });
  }

  /** The marked note under a point of the page. */
  private noteUnder(x: number, y: number): DeskNote | null {
    const at = this.editor.view.posAtCoords({ left: x, top: y })?.pos;
    if (at === undefined) return null;
    this.settle();
    let best: DeskNote | null = null;
    for (const note of this.notes) {
      if (note.from > at + 1) break;
      if (!isMarked(note, this.turn)) continue;
      const mark = markOf(note);
      if (at < mark.from || at > mark.to) continue;
      if (best && best.to - best.from <= note.to - note.from) continue;
      const rects = rangeOnPage(
        this.editor,
        mark.from,
        mark.to,
      )?.getClientRects();
      const hit = [...(rects ?? [])].some(
        (r) =>
          x >= r.left - 1 &&
          x <= r.right + 1 &&
          y >= r.top - 2 &&
          y <= r.bottom + 4,
      );
      if (hit) best = note;
    }
    return best;
  }

  /* ── Painting ────────────────────────────────────────────────────────── */

  showMarks(on: boolean) {
    this.marks = on;
    remember(MARKS_KEY, on ? null : "false");
    this.browserSpelling(!on || this.state !== "read");
    this.repaint();
    tell("notes");
  }

  /**
   * Two red lines under one word would be one too many. A browser that cannot
   * show ours keeps its own.
   */
  private browserSpelling(on: boolean) {
    if (this.editor.isDestroyed) return;
    const { dom } = this.editor.view;
    if (!on && this.marks && allowsMark()) {
      this.spellcheck ??= dom.getAttribute("spellcheck") ?? "";
      dom.setAttribute("spellcheck", "false");
    } else if (this.spellcheck !== null) {
      if (this.spellcheck) dom.setAttribute("spellcheck", this.spellcheck);
      else dom.removeAttribute("spellcheck");
      this.spellcheck = null;
    }
  }

  private clearPaint() {
    this.painted = null;
    if (!allowsMark()) return;
    for (const name of Object.values(PAINT)) CSS.highlights.delete(name);
  }

  private repaint() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      if (!this.stopped && !this.editor.isDestroyed) this.paint();
    });
  }

  /** The notes on the screen and one screen either way, and no others. */
  private paint() {
    if (!allowsMark()) return;
    // The next settling paints; until then these would be the wrong words.
    if (this.moved.maps.length) return;
    const height = this.scroller?.clientHeight ?? window.innerHeight;
    const top = this.scroller?.scrollTop ?? window.scrollY;
    this.painted = { top: top - height / 2, bottom: top + height / 2 };
    const [first, last] = this.screenful(height);
    const ranges = {
      red: [] as Range[],
      blue: [] as Range[],
      here: [] as Range[],
    };
    for (const note of this.notes) {
      if (note.to < first) continue;
      if (note.from > last) break;
      const here = note.id === this.here;
      if (!here && !(this.marks && isMarked(note, this.turn))) continue;
      const { from, to } = markOf(note);
      const range = rangeOnPage(this.editor, from, to);
      if (!range) continue;
      ranges[note.pencil].push(range);
      if (here) ranges.here.push(range.cloneRange());
    }
    for (const pencil of ["red", "blue", "here"] as const)
      if (ranges[pencil].length)
        CSS.highlights.set(PAINT[pencil], new Highlight(...ranges[pencil]));
      else CSS.highlights.delete(PAINT[pencil]);
  }

  /** The first and last document positions worth painting. */
  private screenful(height: number): [number, number] {
    const { passages, editor } = this;
    const box = this.scroller?.getBoundingClientRect();
    const [above, below] = [
      (box?.top ?? 0) - height,
      (box?.top ?? 0) + height * 2,
    ];
    const topOf = (n: number): number => {
      const el = editor.view.nodeDOM(passages[n].pos - 1);
      return el instanceof Element ? el.getBoundingClientRect().top : 0;
    };
    /** The first passage that starts below a height. */
    const after = (y: number): number => {
      let [low, high] = [0, passages.length];
      while (low < high) {
        const middle = (low + high) >> 1;
        if (topOf(middle) > y) high = middle;
        else low = middle + 1;
      }
      return low;
    };
    if (passages.length < 24) return [0, editor.state.doc.content.size];
    const start = Math.max(0, after(above) - 1);
    const end = after(below);
    return [
      passages[start].pos,
      end < passages.length ? passages[end].pos : editor.state.doc.content.size,
    ];
  }

  /* ── Deciding ────────────────────────────────────────────────────────── */

  /** Write corrections in, all of them as one step that can be taken back. */
  take(ids: readonly number[], which = 0): boolean {
    if (this.readOnly) return false;
    this.settle();
    const wanted = new Set(ids);
    const { tr } = this.editor.state;
    const taken: DeskNote[] = [];
    // From the end backwards, so that what is still to come stands still.
    let before = Infinity;
    for (const note of this.notes
      .filter(({ id }) => wanted.has(id))
      .reverse()) {
      const fix = note.fixes[which];
      if (fix === undefined) continue;
      const start = note.from - note.at;
      const edit = editFor(note.text, note.at, note.end, fix);
      if (start + edit.to > before) continue;
      if (edit.put) tr.insertText(edit.put, start + edit.from, start + edit.to);
      else if (edit.to > edit.from)
        tr.delete(start + edit.from, start + edit.to);
      before = start + edit.from;
      taken.push(note);
    }
    if (!tr.docChanged) return false;
    const [first] = taken;
    this.all = this.all.filter((note) => !taken.includes(note));
    this.editor.view.dispatch(closeHistory(tr));
    // What was put in is not being written; it can be read at once.
    this.hand = null;
    this.settle();
    this.sift();
    this.later("read", 60, () => this.read());
    this.leave({
      did: "taken",
      about: taken.length > 1 ? String(taken.length) : first.fixes[which],
      ...matter(first),
      undo: () => this.editor.commands.undo(),
    });
    return true;
  }

  /** Let one place stand as it is. */
  async stand(id: number): Promise<void> {
    const note = this.note(id);
    if (!note) return;
    const key = placeKey(note.code, note.text, note.at, note.end);
    await this.restand((s) => ({ ...s, places: [...s.places, key] }));
    this.leave({
      did: "stood",
      about: wordsOf(note),
      ...matter(note),
      undo: () =>
        this.restand((s) => ({
          ...s,
          places: s.places.filter((place) => place !== key),
        })),
    });
  }

  /** Let everything stand that is about the same thing. */
  async standAll({
    code,
    group,
    title,
  }: Pick<DeskNote, "code" | "group" | "title">) {
    const key = `${code}|${group}`;
    const places = this.notes.filter(
      (note) => note.code === code && note.group === group,
    ).length;
    await this.restand((s) => ({ ...s, groups: [...s.groups, key] }));
    this.leave({
      did: "group",
      about: String(places),
      code,
      title,
      group,
      undo: () =>
        this.restand((s) => ({
          ...s,
          groups: s.groups.filter((one) => one !== key),
        })),
    });
  }

  private async restand(change: Parameters<typeof changeStanding>[1]) {
    const standing = await changeStanding(this.folioId, change).catch(notKept);
    if (!standing || this.stopped) return;
    this.leaves = { ...this.leaves, standing };
    this.sift();
  }

  /** Places and matters let stand in this piece, and all of them raised again. */
  standing(): number {
    const { places, groups } = this.leaves.standing;
    return places.length + groups.length;
  }
  raiseAll() {
    return this.restand(() => NOTHING_STANDS);
  }

  /** No more notes of a kind in this piece: a rule, kept in its Charter. */
  async silence({
    code,
    title,
    group,
  }: Pick<DeskNote, "code" | "title" | "group">) {
    const kept = await upsertCharterItem(
      charterRule(this.folioId, code, title),
    ).catch(notKept);
    if (!kept) return;
    this.leave({
      did: "kind",
      about: title,
      code,
      title,
      group,
      undo: () => this.unsilence(code),
    });
  }
  unsilence(code: string) {
    return removeCharterItem(charterId(this.folioId, code)).catch(notKept);
  }
  silenced(): string[] {
    return [...this.leaves.silenced];
  }

  /** A word or a name that is right as it is, here and in every piece. */
  async keepWord(note: DeskNote): Promise<void> {
    if (!isKeepable(note)) return;
    const word = wordsOf(note);
    await this.changeWords((words) => [...words, word]);
    this.leave({
      did: "kept",
      about: word,
      ...matter(note),
      undo: () => this.dropWord(word),
    });
  }
  keepWords(added: readonly string[]) {
    return this.changeWords((words) => [...words, ...added]);
  }
  dropWord(word: string) {
    return this.changeWords((words) => words.filter((one) => one !== word));
  }
  private async changeWords(change: (words: string[]) => string[]) {
    const saved = await changeKeptWords(change).catch(notKept);
    if (!saved || this.stopped) return;
    this.keep(saved.words, saved.phrases);
    this.sift();
    // Its inflections and its name's other forms need a reading.
    this.later("read", 60, () => this.read());
  }
  private keep(words: string[], phrases: string[]) {
    this.kept = words;
    this.leaves = {
      ...this.leaves,
      kept: new Set(words.map((word) => word.toLowerCase())),
      phrases: new Set(phrases),
    };
  }

  /** Read a piece that did not look like English. */
  insist() {
    this.insisted = true;
    this.state = "reading";
    tell("notes");
    return this.read();
  }

  /** Which English; null to go by the piece itself again. */
  writeIn(dialect: Dialect | null) {
    this.chosen = dialect !== null;
    remember(ENGLISH_KEY, dialect);
    this.guessedAt = 0;
    if (dialect) this.dialect = dialect;
    tell("notes");
    this.later("read", 0, () => this.read());
  }

  private leave(receipt: Receipt) {
    this.receipt = receipt;
    tell("notes");
    this.later("receipt", 12_000, () => this.forget());
  }
  forget() {
    if (!this.receipt) return;
    this.receipt = null;
    tell("notes");
  }
  async takeBack(): Promise<void> {
    const receipt = this.receipt;
    this.receipt = null;
    await receipt?.undo();
    tell("notes");
  }

  /** Whether every word of a sentence is spelled. */
  async spells(text: string): Promise<boolean> {
    if (this.state === "foreign") return false;
    const findings = await corrector().line(this.house(), {
      sort: "paragraph",
      text,
    });
    return !!findings && !findings.some(({ code }) => code === "spelling");
  }

  /* ── The type case ───────────────────────────────────────────────────── */

  /** What the type case holds for a word; without a place, for the caret's. */
  async caseAt(at?: number): Promise<OpenCase | null> {
    const pos = at ?? this.editor.state.selection.head;
    const passage = passageAt(passagesOf(this.editor.state.doc), pos);
    if (!passage || this.state === "foreign") return null;
    const { sort, text } = passage;
    const found = await corrector()
      .words(this.house(), { sort, text }, pos - passage.pos)
      .catch(() => null);
    return found && { ...found, pos: passage.pos, text };
  }

  /** Set one of its words in place of the one in the text. */
  setWord(open: OpenCase, choice: Pick<Choice, "from" | "fix">): boolean {
    if (this.readOnly) return false;
    const { state } = this.editor;
    const passage = passageAt(passagesOf(state.doc), open.pos + open.from);
    // Written on since: the case is opened again rather than set blind.
    if (!passage || passage.text !== open.text) return false;
    const edit = editFor(open.text, choice.from, open.to, choice.fix);
    if (!edit.put && edit.from === edit.to) return false;
    const { tr } = state;
    tr.insertText(edit.put, passage.pos + edit.from, passage.pos + edit.to);
    this.editor.view.dispatch(closeHistory(tr));
    this.hand = null;
    this.later("read", 60, () => this.read());
    return true;
  }
}

/** The type case opened at a word of the text. */
export interface OpenCase extends Case {
  /** Where its passage begins in the document, and what it said. */
  pos: number;
  text: string;
}

const matter = ({ code, title, group }: DeskNote) => ({ code, title, group });

export function startCopyDesk(
  editor: Editor,
  options: { folioId: string; readOnly?: boolean },
): () => void {
  const desk = new CopyDesk(editor, options.folioId, !!options.readOnly);
  const next = () => {
    const note = desk.step(1, desk.here === null ? "caret" : "here");
    if (note) openCopySlip({ note: note.id, focus: true });
  };
  const marks = () => desk.showMarks(!desk.marks);
  window.addEventListener("twyne:copy-next", next);
  window.addEventListener("twyne:copy-marks", marks);
  desk
    .open()
    .catch((error) =>
      reportApplicationDiagnostic("twyne:copy-desk:open", error),
    );
  return () => {
    window.removeEventListener("twyne:copy-next", next);
    window.removeEventListener("twyne:copy-marks", marks);
    desk.close();
  };
}
