/**
 * The live story of the piece on the desk.
 *
 * One per open manuscript. It keeps the wall, the names and every chapter's
 * text together, ties each filed passage to the words it was filed on while
 * they are being edited, and paints them when somebody asks to see them. The
 * slip beside the line, the board and the room all read from here.
 *
 * Nothing it does touches the document: ties are plugin state, and paint is
 * the CSS Custom Highlight API.
 */
import type { Editor } from "@tiptap/core";
import { Plugin, PluginKey, type Transaction } from "@tiptap/pm/state";
import { collectionForFolio, type HouseState } from "../../utils/house-model";
import { HOUSE_CHANGED_EVENT, loadHouseState } from "../../utils/house-store";
import {
  FOLIO_CONTENT_SAVED,
  loadFolioContentFromIdb,
  loadFoliosFromIdb,
} from "../../utils/idb";
import { calendarFor } from "../../utils/story/time";
import {
  reportApplicationDiagnostic,
  reportApplicationError,
} from "../../utils/application-diagnostics";
import { makeAnchor, placeAnchor, sameAnchor } from "../../utils/story/anchors";
import { sceneAt } from "../../utils/story/beside";
import { noteScene, pairClue, setQuestion } from "../../utils/story/filing";
import {
  filedBefore,
  guessFiling,
  type Again,
  type FilingInput,
  refiled,
  shortLabel,
} from "../../utils/story/guess";
import {
  buildStory,
  labelOf,
  type SceneView,
  type Story,
  type StoryInput,
} from "../../utils/story/model";
import { storyScopeFor, type StoryScope } from "../../utils/story/names";
import { queriesOf, type StoryQuery } from "../../utils/story/queries";
import type { Shelf } from "../../utils/story/shelf";
import {
  changeStory,
  loadShelf,
  onStoryChange,
  redoStory,
  settleStory,
  storySteps,
  undoStory,
} from "../../utils/story/store";
import {
  chapterFromDoc,
  chapterFromHtml,
  offsetOf,
  posOf,
  type ChapterText,
} from "../../utils/story/text";
import {
  emptyStory,
  isEmptyStory,
  said,
  storyId,
  type StoryAnchor,
  type StoryItem,
  type StoryKind,
  type Telling,
} from "../../utils/story/types";
import {
  placeBeside,
  rangeOnPage,
  type SlipPlace,
} from "../editor/beside-line";

export const STORY_DESK = "twyne:story-desk";
/** What moved: the wall or its text, or only the caret. */
export type DeskNews = "open" | "closed" | "story" | "caret";

export const STORY_SLIP = "twyne:story-slip";
export interface SlipRequest {
  item: string;
  telling: string;
  /** Just filed from the line, rather than opened from a mark. */
  fresh?: boolean;
  again?: Again[];
  /** Move the keyboard into it. */
  focus?: boolean;
}

/** Asks the editor's route to put another chapter on the desk. */
export const OPEN_FOLIO_EVENT = "twyne:open-folio";

const MARKS_KEY = "twyne:story-marks";
const LIT = "twyne-story-lit";
const markName = (kind: StoryKind) => `twyne-story-${kind}`;
const KINDS: StoryKind[] = ["happening", "clue", "claim", "fact", "law"];

export interface Tie {
  from: number;
  to: number;
}
type Ties = Map<string, Tie>;
const tiesKey = new PluginKey<Ties>("twyneStory");

const tiesPlugin = () =>
  new Plugin<Ties>({
    key: tiesKey,
    state: {
      init: () => new Map(),
      apply(tr, ties) {
        const set = tr.getMeta(tiesKey) as Ties | undefined;
        if (set) return set;
        if (!tr.docChanged || !ties.size) return ties;
        const next: Ties = new Map();
        for (const [id, tie] of ties) {
          const from = tr.mapping.map(tie.from, 1);
          const to = tr.mapping.map(tie.to, -1);
          if (to > from) next.set(id, { from, to });
        }
        return next;
      },
    },
  });

/** Where a passage asked for in another chapter waits for it to open. */
let waiting: { folio: string; anchor: StoryAnchor } | null = null;
let current: StoryDesk | null = null;
const seat = (desk: StoryDesk) => {
  current = desk;
};
let lent: StoryTable | null = null;

/** The story of the piece being written. */
export const storyDesk = (): StoryDesk | null => current;
/** The story on the wall: the piece's own, or an example looked at in its place. */
export const storyTable = (): StoryTable | null => lent ?? current;
/** Hang an example on the wall, or take it down again. */
export function lendTable(table: StoryTable | null): void {
  if (lent === table) return;
  lent = table;
  tell("story");
}

export const tell = (news: DeskNews) =>
  window.dispatchEvent(new CustomEvent<DeskNews>(STORY_DESK, { detail: news }));

/** The browser would not write it. Whatever was filed before is still there. */
const notKept = (error: unknown): null => {
  reportApplicationError("twyne:story:save", error, {
    title: "That was not saved on the story wall",
    dedupeKey: "story-save",
  });
  return null;
};

let asked: SlipRequest | null = null;
export function openSlip(request: SlipRequest): void {
  asked = request;
  window.dispatchEvent(
    new CustomEvent<SlipRequest>(STORY_SLIP, { detail: request }),
  );
}

/** The slip mounts a moment after the page, and must not miss what was filed first. */
export function takeSlip(): SlipRequest | null {
  const request = asked;
  asked = null;
  return request;
}

/** What the board and the wall ask of a story, wherever it is kept. */
export abstract class StoryTable {
  shelf: Shelf = { file: emptyStory(), names: [] };
  readOnly = false;
  /** Every chapter of the book has been read. */
  whole = false;
  protected built: Story | null = null;

  abstract input(): StoryInput;
  /** Null when it could not be saved; the writer has been told by then. */
  abstract change(
    say: string | null,
    make: (shelf: Shelf) => Partial<Shelf> | null,
  ): Promise<Shelf | null>;
  abstract undo(): Promise<unknown>;
  abstract redo(): Promise<unknown>;
  abstract steps(): { undo?: string; redo?: string };

  story(): Story {
    return (this.built ??= buildStory(this.input()));
  }
  queries(): StoryQuery[] {
    return queriesOf(this.story());
  }
  /** Whether anything has been put on this wall. */
  filed(): boolean {
    return !isEmptyStory(this.shelf.file);
  }
  changeItem(
    id: string,
    say: string,
    set: Partial<StoryItem> | ((item: StoryItem) => StoryItem),
  ): Promise<Shelf | null> {
    return this.change(say, ({ file }) => ({
      file: {
        ...file,
        items: file.items.map((item) =>
          item.id === id
            ? said({
                ...(typeof set === "function"
                  ? set(item)
                  : { ...item, ...set }),
                updatedAt: Date.now(),
              })
            : item,
        ),
      },
    }));
  }
  /** Say something of a scene: when it is, where, who is there. */
  changeScene(
    index: number,
    say: string,
    set: Parameters<typeof noteScene>[3],
    day1?: string,
  ): Promise<Shelf | null> {
    const story = this.story();
    return this.change(say, ({ file }) => ({
      file: noteScene(file, story, index, set, day1),
    }));
  }

  abstract light(tellings: readonly string[]): void;
  abstract goTo(passage: {
    from: number;
    to: number;
    folio: string;
  }): Tie | null;
  abstract select(tie: Tie): void;
  abstract readAll(): Promise<void>;
}

/** Words of the manuscript, and where in the document they were seen. */
export interface PassageAt {
  text: string;
  from: number;
}
/** Of all the places these words stand, the one nearest to this. */
function nearest(text: string, words: string, to: number): number {
  let best = -1;
  for (let at = text.indexOf(words); at >= 0; at = text.indexOf(words, at + 1))
    if (best < 0 || Math.abs(at - to) < Math.abs(best - to)) best = at;
  return best;
}

/** Ways a passage can set a clue before the reader. */
const PLANTS: ReadonlySet<string> = new Set<Telling["how"]>([
  "shows",
  "hints",
  "says",
]);

export class StoryDesk extends StoryTable {
  readonly folioId: string;
  scope: StoryScope;
  /** Quiet marks in the text, when the writer wants them. */
  marks = false;

  private editor: Editor;
  private order: string[] = [];
  private titles = new Map<string, string>();
  private texts = new Map<string, ChapterText>();
  private live: { doc: unknown; text: ChapterText } | null = null;
  private tied = new Map<string, StoryAnchor>();
  private lit: string[] = [];
  private stops: (() => void)[] = [];
  private stopped = false;
  private frame = 0;
  private timers = new Map<string, number>();
  /** What the writer said of a thing that its present kind has no room for. */
  private own = new Map<string, Partial<StoryItem>>();

  constructor(editor: Editor, folioId: string, readOnly: boolean) {
    super();
    this.editor = editor;
    this.folioId = folioId;
    this.readOnly = readOnly;
    this.scope = `folio:${folioId}`;
  }

  /* ── Opening and closing ─────────────────────────────────────────────── */

  async open(): Promise<void> {
    const house = await loadHouseState();
    this.scope = await this.ownerIn(house);
    this.shelf = await loadShelf(this.scope);
    await this.readOrder(house);
    if (this.stopped || this.editor.isDestroyed) return;
    try {
      this.marks = localStorage.getItem(MARKS_KEY) === "true";
    } catch {
      /* private browsing: marks start off */
    }
    this.editor.registerPlugin(tiesPlugin());
    this.stops.push(() => {
      if (!this.editor.isDestroyed) this.editor.unregisterPlugin(tiesKey);
    });
    this.listen();
    this.tie();
    seat(this);
    tell("open");
    this.arrive();
  }

  close(): void {
    this.stopped = true;
    for (const stop of this.stops.splice(0)) stop();
    for (const timer of this.timers.values()) clearTimeout(timer);
    cancelAnimationFrame(this.frame);
    this.clearPaint();
    if (current === this) {
      current = null;
      tell("closed");
    }
  }

  private listen() {
    const onWindow = (name: string, listener: (event: Event) => void) => {
      window.addEventListener(name, listener);
      this.stops.push(() => window.removeEventListener(name, listener));
    };
    this.stops.push(
      onStoryChange(({ scope, file, names }) => {
        if (scope !== this.scope) return;
        this.shelf = { file: file ?? this.shelf.file, names };
        this.tie();
        this.changed();
      }),
    );
    onWindow(HOUSE_CHANGED_EVENT, () => void this.rehouse());
    onWindow(FOLIO_CONTENT_SAVED, (event) => {
      const id = (event as CustomEvent<{ folioId?: string }>).detail?.folioId;
      if (!id || id === this.folioId || !this.texts.delete(id)) return;
      this.whole = false;
      void this.readAll();
    });
    onWindow("twyne:draft-saved", () =>
      this.later("settle", 300, () => this.settle()),
    );

    const onTransaction = ({
      transaction,
    }: {
      transaction: { docChanged: boolean; selectionSet: boolean };
    }) => {
      if (transaction.docChanged) {
        this.built = null;
        if (this.lit.length || this.marks) this.repaint();
        this.later("text", 600, () => {
          this.tieLost();
          tell("story");
        });
      }
      if (transaction.docChanged || transaction.selectionSet)
        this.later("caret", 140, () => tell("caret"));
    };
    this.editor.on("transaction", onTransaction);
    this.stops.push(() => this.editor.off("transaction", onTransaction));
  }

  private later(name: string, wait: number, work: () => void) {
    clearTimeout(this.timers.get(name));
    this.timers.set(
      name,
      window.setTimeout(() => {
        if (!this.stopped && !this.editor.isDestroyed) work();
      }, wait),
    );
  }

  private async readOrder(house: Pick<HouseState, "collections">) {
    const collection = collectionForFolio(house as HouseState, this.folioId);
    const folios = await loadFoliosFromIdb();
    this.titles = new Map(folios.map((f) => [f.id, f.name]));
    this.order = (collection?.folioIds ?? [this.folioId]).filter(
      (id) => id === this.folioId || this.titles.has(id),
    );
    this.whole = this.order.length < 2;
    this.built = null;
  }

  /** A loose wall that cannot be moved now stays where it is until it can. */
  private async ownerIn(house: HouseState): Promise<StoryScope> {
    return (
      (await settleStory(house, this.folioId).catch(notKept)) ??
      storyScopeFor(house, this.folioId)
    );
  }

  /** Chapters joined, left or changed places: read who owns the wall again. */
  private async rehouse() {
    const house = await loadHouseState();
    const scope = await this.ownerIn(house);
    if (scope !== this.scope) {
      this.scope = scope;
      this.shelf = await loadShelf(scope);
    }
    const had = this.whole;
    await this.readOrder(house);
    if (this.stopped) return;
    this.tie();
    if (had) await this.readAll();
    this.changed();
  }

  /* ── The text ────────────────────────────────────────────────────────── */

  /** This chapter as it stands in the editor. */
  chapter(): ChapterText {
    const { doc } = this.editor.state;
    if (this.live?.doc !== doc)
      this.live = {
        doc,
        text: chapterFromDoc(
          this.folioId,
          this.titles.get(this.folioId) ?? "",
          doc,
        ),
      };
    return this.live.text;
  }

  /** Read the book's other chapters, once. */
  override async readAll(): Promise<void> {
    const missing = this.order.filter(
      (id) => id !== this.folioId && !this.texts.has(id),
    );
    try {
      for (const id of missing) {
        const html = await loadFolioContentFromIdb(id);
        if (this.stopped) return;
        this.texts.set(
          id,
          chapterFromHtml(id, this.titles.get(id) ?? "", html),
        );
        // Let the page breathe between chapters of a long book.
        await new Promise((done) => setTimeout(done));
      }
    } catch (error) {
      reportApplicationDiagnostic("twyne:story:chapters", error);
      return;
    }
    if (this.whole && !missing.length) return;
    this.whole = true;
    this.changed();
  }

  input(): StoryInput {
    return {
      file: this.shelf.file,
      names: this.shelf.names,
      chapters: this.order.flatMap(
        (id) =>
          (id === this.folioId ? this.chapter() : this.texts.get(id)) ?? [],
      ),
    };
  }

  private changed() {
    this.built = null;
    this.repaint();
    tell("story");
  }

  /** The scene the caret is in, and how far into the chapter. */
  caret(): { offset: number; scene: SceneView | undefined } {
    const offset = offsetOf(this.chapter(), this.editor.state.selection.head);
    return { offset, scene: sceneAt(this.story(), this.folioId, offset) };
  }

  /* ── Changing the wall ───────────────────────────────────────────────── */

  change(
    say: string | null,
    make: (shelf: Shelf) => Partial<Shelf> | null,
  ): Promise<Shelf | null> {
    return changeStory(this.scope, say, make).catch(notKept);
  }
  undo() {
    return undoStory(this.scope).catch(notKept);
  }
  redo() {
    return redoStory(this.scope).catch(notKept);
  }
  steps() {
    return storySteps(this.scope);
  }

  /* ── Filing from the line ────────────────────────────────────────────── */

  /** The selection, or the sentence the caret is in, as offsets. */
  private wordsAt(range?: Tie): { from: number; to: number } | null {
    const chapter = this.chapter();
    const { selection } = this.editor.state;
    const at = range ?? { from: selection.from, to: selection.to };
    let from = offsetOf(chapter, at.from);
    let to = offsetOf(chapter, at.to);
    if (at.from === at.to) {
      const { text } = chapter;
      const start = text.lastIndexOf("\n", from - 1) + 1;
      const stop = text.indexOf("\n", from);
      const line = text.slice(start, stop < 0 ? undefined : stop);
      let at = 0;
      for (const m of line.matchAll(/[^.!?…]+(?:[.!?…]+["”’)]*|$)\s*/g)) {
        at = m.index;
        if (from - start < m.index + m[0].length) {
          from = start + at;
          to = from + m[0].length;
          break;
        }
      }
    }
    while (from < to && /\s/.test(chapter.text[from])) from++;
    while (to > from && /\s/.test(chapter.text[to - 1])) to--;
    return to > from ? { from, to } : null;
  }

  private filingInput(from: number, to: number): FilingInput {
    const story = this.story();
    return {
      chapter: this.chapter(),
      from,
      to,
      scene: sceneAt(story, this.folioId, from),
      story,
    };
  }

  /** What is filed on these words already, the closest fit first. */
  filedAt(
    from: number,
    to: number,
    kind?: StoryKind,
  ): { item: string; telling: string } | null {
    let best: { item: string; telling: string } | null = null;
    let share = 0;
    const story = this.story();
    for (const [item, told] of story.tellings)
      for (const t of told) {
        if (kind && story.items.get(item)?.kind !== kind) continue;
        if (t.lost || t.telling.anchor.folio !== this.folioId) continue;
        const over = Math.min(to, t.to) - Math.max(from, t.from);
        // A caret counts as in the words it stands beside.
        const fit =
          from === to
            ? Number(from >= t.from && to <= t.to)
            : over / Math.max(1, Math.max(to, t.to) - Math.min(from, t.from));
        if (fit > share) {
          share = fit;
          best = { item, telling: t.telling.id };
        }
      }
    return share >= 0.5 ? best : null;
  }

  /** One filing after another: a key held down must not file the words twice. */
  private filing: Promise<unknown> = Promise.resolve();
  private inTurn<T>(work: () => Promise<T>): Promise<T> {
    const next = this.filing.then(work, work);
    this.filing = next;
    return next;
  }

  /**
   * File the selected words at once, on a first guess, and show the slip. The
   * caret goes to the end of them so the next key pressed is the next word.
   */
  async fileWords(): Promise<void> {
    if (this.readOnly) return;
    const { selection } = this.editor.state;
    const words = this.wordsAt();
    if (!words) return;
    const chapter = this.chapter();
    const from = posOf(chapter, words.from);
    const to = posOf(chapter, words.to, true);
    if (from === null || to === null) return;
    const caret = selection.empty ? selection.head : null;
    // Before anything is waited for: what is typed next must not land on them.
    if (caret === null) this.editor.commands.setTextSelection(selection.to);
    const { doc } = this.editor.state;
    // The writing goes on while this waits its turn, and the words move with it.
    const held = { from, to, caret };
    const follow = ({
      transaction: { mapping },
    }: {
      transaction: Transaction;
    }) => {
      held.from = mapping.map(held.from, 1);
      held.to = mapping.map(held.to, -1);
      if (held.caret !== null) held.caret = mapping.map(held.caret, -1);
    };
    this.editor.on("transaction", follow);
    await this.inTurn(() => this.fileAt(held, doc)).finally(() =>
      this.editor.off("transaction", follow),
    );
  }
  private async fileAt(
    held: Tie & { caret: number | null },
    doc: unknown,
  ): Promise<void> {
    /** Where the words are by now; nothing once they are taken out of the text. */
    const now = () => {
      if (this.stopped) return null;
      const chapter = this.chapter();
      const [from, to] = [held.from, held.to].map((pos) =>
        offsetOf(chapter, pos),
      );
      const at = held.caret === null ? null : offsetOf(chapter, held.caret);
      return from < to ? { from, to, at } : null;
    };
    const then = now();
    if (!then) return;
    const known = this.filedAt(then.at ?? then.from, then.at ?? then.to);
    // Written on since, the writer has left it, and is not called back.
    if (known)
      return openSlip({ ...known, focus: this.editor.state.doc === doc });
    // Other chapters may already know this thing.
    if (!this.whole) await this.readAll();
    const here = now();
    if (!here) return;
    const input = this.filingInput(here.from, here.to);
    const filing = guessFiling(input);
    const filed = Date.now();
    const telling = storyId();
    const item: StoryItem = {
      ...filing.set,
      id: storyId(),
      kind: filing.kind,
      label: filing.label,
      tellings: [
        {
          ...filing.telling,
          id: telling,
          anchor: makeAnchor(
            this.folioId,
            input.chapter.text,
            here.from,
            here.to,
          ),
        },
      ],
      createdAt: filed,
      updatedAt: filed,
    };
    const again = filedBefore(input);
    const kept = await this.change(`Filed: ${item.label}`, ({ file }) => ({
      file: said({
        ...file,
        day1: calendarFor(file.day1, filing.day1),
        items: [...file.items, item],
      }),
    }));
    if (kept) openSlip({ item: item.id, telling, fresh: true, again });
  }

  /** The same words filed as another kind of thing. */
  async refile(id: string, telling: string, kind: StoryKind) {
    const story = this.story();
    const placed = story.tellings
      .get(id)
      ?.find((t) => t.telling.id === telling);
    if (!placed || placed.lost) return;
    const input = this.filingInput(placed.from, placed.to);
    await this.change(
      `Filed as another kind: ${labelOf(story, id)}`,
      ({ file }) => {
        const was = file.items.find((item) => item.id === id);
        if (!was) return null;
        const { item, own, day1 } = refiled(
          was,
          telling,
          kind,
          input,
          this.own.get(id),
        );
        this.own.set(id, own);
        return {
          file: said({
            ...file,
            day1: calendarFor(file.day1, day1),
            items: file.items.map((i) => (i === was ? item : i)),
          }),
        };
      },
    );
  }

  /** The words just filed turn out to be about something filed before. */
  async joinTo(id: string, telling: string, again: Again) {
    await this.change("Filed on the same thing", ({ file }) => {
      const from = file.items.find((item) => item.id === id);
      const moved = from?.tellings.find((t) => t.id === telling);
      if (!from || !moved || id === again.item) return null;
      return {
        file: {
          ...file,
          items: file.items.flatMap((item) => {
            if (item.id === again.item)
              return [
                {
                  ...item,
                  tellings: [...item.tellings, { ...moved, how: again.how }],
                  updatedAt: Date.now(),
                },
              ];
            if (item.id !== id) return [item];
            const left = item.tellings.filter((t) => t.id !== telling);
            return left.length ? [{ ...item, tellings: left }] : [];
          }),
        },
      };
    });
  }

  /** Two passages of this chapter as one thing, planted and paid. Says what came of it. */
  filePair(first: PassageAt, second: PassageAt): Promise<string> {
    return this.inTurn(() => this.pair(first, second));
  }
  private async pair(first: PassageAt, second: PassageAt): Promise<string> {
    if (this.readOnly)
      return "This piece can only be read, so nothing is filed on it.";
    const chapter = this.chapter();
    const { text } = chapter;
    const place = (passage: PassageAt) => {
      const from = nearest(text, passage.text, offsetOf(chapter, passage.from));
      return { from, to: from + passage.text.length };
    };
    const [a, b] = [place(first), place(second)];
    if (a.from < 0 || b.from < a.to)
      return "These passages changed. Reopen Threads before filing them.";
    const planted = this.filedAt(a.from, a.to, "clue");
    const paid = this.filedAt(b.from, b.to, "clue");
    const known = planted ?? paid;
    const anchor = ({ from, to }: typeof a) =>
      makeAnchor(this.folioId, text, from, to);
    const lost = "That was not saved on the story wall.";
    const clue = known && this.story().items.get(known.item);
    if (clue) {
      const plants = clue.tellings.find((t) => t.id === planted?.telling);
      const pays = clue.tellings.find((t) => t.id === paid?.telling);
      if (plants && pays?.how === "pays" && PLANTS.has(plants.how)) {
        openSlip({ item: clue.id, telling: plants.id, focus: true });
        return "Both are on the story wall already, planted and paid.";
      }
      const one: Telling = plants
        ? { ...plants, how: PLANTS.has(plants.how) ? plants.how : "shows" }
        : { id: storyId(), how: "shows", anchor: anchor(a) };
      const two: Telling = pays
        ? { ...pays, how: "pays" }
        : { id: storyId(), how: "pays", anchor: anchor(b) };
      const others = clue.tellings.filter((t) => t !== plants && t !== pays);
      const kept = await this.changeItem(
        clue.id,
        `Planted and paid: ${clue.label}`,
        {
          tellings: [...others, one, two],
        },
      );
      if (!kept) return lost;
      openSlip({ item: clue.id, telling: plants && !pays ? two.id : one.id });
      return `“${clue.label}” is now planted and paid on the story wall.`;
    }
    const item = pairClue(shortLabel(first.text), anchor(a), anchor(b));
    const kept = await this.change(`Filed: ${item.label}`, ({ file }) => ({
      file: { ...file, items: [...file.items, item] },
    }));
    if (!kept) return lost;
    openSlip({ item: item.id, telling: item.tellings[0].id, fresh: true });
    return "Filed on the story wall, planted and paid.";
  }

  /** The words selected in the manuscript, if any are. */
  selectedWords(): string {
    if (this.editor.isDestroyed || this.editor.state.selection.empty) return "";
    const words = this.wordsAt();
    return words ? this.chapter().text.slice(words.from, words.to) : "";
  }
  private anchorSelection(): StoryAnchor | null {
    const words = this.wordsAt();
    return (
      words &&
      makeAnchor(this.folioId, this.chapter().text, words.from, words.to)
    );
  }
  /** Tie the words now selected to something already on the wall. */
  async tieSelection(id: string, how: Again["how"]): Promise<void> {
    const anchor = this.anchorSelection();
    if (!anchor) return;
    await this.changeItem(id, "Tied to a passage", (item) => ({
      ...item,
      tellings: [...item.tellings, { id: storyId(), anchor, how }],
    }));
  }
  /** The words now selected give the answer to a question away. */
  async revealAtSelection(question: string): Promise<void> {
    const anchor = this.anchorSelection();
    if (!anchor) return;
    await this.change("Where the answer comes out", ({ file }) => ({
      file: setQuestion(file, question, (q) => ({
        ...q,
        reveal: { id: storyId(), anchor, how: "pays" },
      })),
    }));
  }

  /* ── Ties: filed words followed through every edit ───────────────────── */

  private anchorsHere(): Map<string, StoryAnchor> {
    const out = new Map<string, StoryAnchor>();
    const { items, questions, scenes } = this.shelf.file;
    for (const item of items)
      for (const t of item.tellings)
        if (t.anchor.folio === this.folioId) out.set(t.id, t.anchor);
    for (const q of questions)
      if (q.reveal?.anchor.folio === this.folioId)
        out.set(q.reveal.id, q.reveal.anchor);
    for (const s of scenes)
      if (s.anchor.folio === this.folioId) out.set(`scene:${s.id}`, s.anchor);
    return out;
  }

  private place(chapter: ChapterText, anchor: StoryAnchor): Tie | null {
    const found = placeAnchor(chapter.text, anchor);
    if (!found) return null;
    const from = posOf(chapter, found.from);
    const to = posOf(chapter, found.to, true);
    return from !== null && to !== null && to > from ? { from, to } : null;
  }

  private setTies(ties: Ties) {
    const { state, view } = this.editor;
    view.dispatch(
      state.tr.setMeta(tiesKey, ties).setMeta("addToHistory", false),
    );
  }

  /** Tie whatever is filed on this chapter; keep the ties that still hold. */
  private tie() {
    const chapter = this.chapter();
    const had = tiesKey.getState(this.editor.state) ?? new Map();
    const anchors = this.anchorsHere();
    const ties: Ties = new Map();
    for (const [id, anchor] of anchors) {
      const kept =
        this.tied.has(id) && sameAnchor(this.tied.get(id)!, anchor)
          ? had.get(id)
          : undefined;
      const tie = kept ?? this.place(chapter, anchor);
      if (tie) ties.set(id, tie);
    }
    this.tied = anchors;
    this.setTies(ties);
  }

  /** Words cut in one place and set in another are found again. */
  private tieLost() {
    const ties = tiesKey.getState(this.editor.state) ?? new Map();
    if (ties.size >= this.tied.size) return;
    const chapter = this.chapter();
    let next: Ties | null = null;
    for (const [id, anchor] of this.tied) {
      if (ties.has(id)) continue;
      const tie = this.place(chapter, anchor);
      if (tie) (next ??= new Map(ties)).set(id, tie);
    }
    if (next) this.setTies(next);
  }

  /** Once the draft is stored, write down what the filed words have become. */
  private settle() {
    if (this.readOnly) return;
    const chapter = this.chapter();
    const ties = tiesKey.getState(this.editor.state) ?? new Map();
    const fixes = new Map<string, StoryAnchor>();
    for (const [id, anchor] of this.anchorsHere()) {
      const tie = ties.get(id);
      if (!tie) continue;
      const from = offsetOf(chapter, tie.from);
      const to = offsetOf(chapter, tie.to);
      const now = makeAnchor(this.folioId, chapter.text, from, to);
      if (!now.quote || sameAnchor(now, anchor)) continue;
      // Too little left to call it the same passage; the wall will ask.
      if (now.quote.length < Math.min(12, anchor.quote.length * 0.35)) continue;
      const found = placeAnchor(chapter.text, anchor);
      if (
        now.quote === anchor.quote &&
        found &&
        found.from === from &&
        !found.edited
      )
        continue;
      fixes.set(id, now);
    }
    if (!fixes.size) return;
    for (const [id, anchor] of fixes) this.tied.set(id, anchor);
    const mend = <T extends { id: string; anchor: StoryAnchor }>(t: T): T =>
      fixes.has(t.id) ? { ...t, anchor: fixes.get(t.id)! } : t;
    void this.change(null, ({ file }) => ({
      file: {
        ...file,
        items: file.items.map((item) =>
          item.tellings.some((t) => fixes.has(t.id))
            ? { ...item, tellings: item.tellings.map(mend) }
            : item,
        ),
        questions: file.questions.map((q) =>
          q.reveal && fixes.has(q.reveal.id)
            ? { ...q, reveal: mend(q.reveal) }
            : q,
        ),
        scenes: file.scenes.map((s) =>
          fixes.has(`scene:${s.id}`)
            ? { ...s, anchor: fixes.get(`scene:${s.id}`)! }
            : s,
        ),
      },
    }));
  }

  /* ── Showing where ───────────────────────────────────────────────────── */

  /** Light these passages in the text; an empty list puts them out. */
  override light(tellings: readonly string[]) {
    this.lit = [...tellings];
    this.repaint();
  }
  showMarks(on: boolean) {
    this.marks = on;
    try {
      localStorage.setItem(MARKS_KEY, String(on));
    } catch {
      /* stays for this visit */
    }
    this.repaint();
    tell("story");
  }

  private clearPaint() {
    if (typeof CSS === "undefined" || !("highlights" in CSS)) return;
    for (const name of [LIT, ...KINDS.map(markName)])
      CSS.highlights.delete(name);
  }

  private repaint() {
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => {
      if (this.stopped || this.editor.isDestroyed) return;
      if (typeof CSS === "undefined" || !("highlights" in CSS)) return;
      const ties =
        tiesKey.getState(this.editor.state) ?? new Map<string, Tie>();
      // The art of an illuminated initial hides its letter, but not a line under it.
      const initial = this.editor.view.dom.querySelector(
        ".twyne-illuminated-initial",
      );
      const set = (name: string, ids: Iterable<string>) => {
        const ranges = [...ids].flatMap((id) => {
          const tie = ties.get(id);
          const range = tie && rangeOnPage(this.editor, tie.from, tie.to);
          if (range && initial && range.intersectsNode(initial))
            range.setStartAfter(initial);
          return range ?? [];
        });
        if (ranges.length) CSS.highlights.set(name, new Highlight(...ranges));
        else CSS.highlights.delete(name);
      };
      for (const kind of KINDS)
        set(
          markName(kind),
          this.marks
            ? this.shelf.file.items
                .filter((item) => item.kind === kind)
                .flatMap((item) => item.tellings.map((t) => t.id))
            : [],
        );
      set(LIT, this.lit);
    });
  }

  /** Where a filed passage stands on the screen. */
  rectOf(telling: string): DOMRect | null {
    const tie = tiesKey.getState(this.editor.state)?.get(telling);
    const range = tie && rangeOnPage(this.editor, tie.from, tie.to);
    return range?.getBoundingClientRect() ?? null;
  }

  /** Where a slip lies beside such a passage. */
  beside(
    telling: string,
    widths: { wide: number; narrow: number },
  ): SlipPlace | null {
    const rect = this.rectOf(telling);
    return rect && placeBeside(this.editor, rect, widths);
  }

  /** Put the writer on a passage, opening its chapter when it is another. */
  override goTo(passage: {
    from: number;
    to: number;
    folio: string;
  }): Tie | null {
    if (passage.folio !== this.folioId) {
      const text = this.texts.get(passage.folio)?.text;
      if (!text) return null;
      openFolioAt(makeAnchor(passage.folio, text, passage.from, passage.to));
      return null;
    }
    const chapter = this.chapter();
    const from = posOf(chapter, passage.from);
    const to = posOf(chapter, passage.to, true);
    return from === null || to === null ? null : { from, to };
  }

  override select(tie: Tie) {
    this.editor
      .chain()
      .setTextSelection(tie)
      .scrollIntoView()
      .focus(undefined, { scrollIntoView: true })
      .run();
  }
  focusLine() {
    this.editor.commands.focus(undefined, { scrollIntoView: false });
  }

  /** A passage asked for from another chapter: go to it now it is open. */
  private arrive() {
    if (waiting?.folio !== this.folioId) return;
    const tie = this.place(this.chapter(), waiting.anchor);
    waiting = null;
    if (tie) this.select(tie);
  }
}

/** Open a chapter and stand on these words in it. */
export function openFolioAt(anchor: StoryAnchor): void {
  waiting = { folio: anchor.folio, anchor };
  window.dispatchEvent(
    new CustomEvent(OPEN_FOLIO_EVENT, { detail: { folioId: anchor.folio } }),
  );
}

export function startStoryDesk(
  editor: Editor,
  options: { folioId: string; readOnly?: boolean },
): () => void {
  const desk = new StoryDesk(editor, options.folioId, !!options.readOnly);
  const file = () => void desk.fileWords();
  const marks = () => desk.showMarks(!desk.marks);
  window.addEventListener("twyne:story-file", file);
  window.addEventListener("twyne:story-marks", marks);
  desk
    .open()
    .catch((error) => reportApplicationDiagnostic("twyne:story:open", error));
  return () => {
    window.removeEventListener("twyne:story-file", file);
    window.removeEventListener("twyne:story-marks", marks);
    desk.close();
  };
}
