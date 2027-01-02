/**
 * The corrector, asked from the page.
 *
 * The worker starts with the first question and stays. If it could not start,
 * the next question tries again.
 */
import { keptKeys } from "./engine";
import type { Ask, Tell, Told } from "./messages";
import type { Case, Finding, House, Note, Passage, Reading } from "./protocol";

/** `closed` until the first question; `part` is how much of the words is here. */
export type Opening =
  | { state: "closed" }
  | { state: "opening"; part: number }
  | { state: "open" }
  | { state: "failed"; message: string };

interface Waiting {
  done(told: Told): void;
  fail(error: Error): void;
  sofar?(part: number): void;
}

type Question = Ask extends infer A
  ? A extends { id: number }
    ? Omit<A, "id">
    : never
  : never;

export class Corrector {
  private worker: Worker | null = null;
  private readonly waiting = new Map<number, Waiting>();
  private readonly watchers = new Set<(opening: Opening) => void>();
  private last = 0;
  opening: Opening = { state: "closed" };

  constructor(private readonly start: () => Worker) {}

  /** Called at once with how things stand, then whenever that changes. */
  watch(watcher: (opening: Opening) => void): () => void {
    this.watchers.add(watcher);
    watcher(this.opening);
    return () => this.watchers.delete(watcher);
  }

  private set(opening: Opening) {
    this.opening = opening;
    for (const watcher of this.watchers) watcher(opening);
  }

  private stop(message: string) {
    this.worker?.terminate();
    this.worker = null;
    this.set({ state: "failed", message });
    const error = new Error(message);
    for (const one of this.waiting.values()) one.fail(error);
    this.waiting.clear();
  }

  private hear = ({ data }: MessageEvent<Tell>) => {
    if (data.kind === "opening") {
      this.set(
        data.part < 1
          ? { state: "opening", part: data.part }
          : { state: "open" },
      );
      return;
    }
    const waiting = this.waiting.get(data.id);
    if (data.kind === "so-far") {
      waiting?.sofar?.(data.part);
      return;
    }
    this.waiting.delete(data.id);
    if (data.kind === "told") waiting?.done(data.told);
    // Without its words the worker can't answer anything else either.
    else if (this.opening.state !== "open") {
      waiting?.fail(new Error(data.message));
      this.stop(data.message);
    } else waiting?.fail(new Error(data.message));
  };

  private ask<T extends Told>(
    question: Question,
    sofar?: (part: number) => void,
  ): Promise<T> {
    if (!this.worker) {
      try {
        this.worker = this.start();
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        this.stop(message);
        return Promise.reject(new Error(message));
      }
      this.set({ state: "opening", part: 0 });
      this.worker.onmessage = this.hear;
      this.worker.onerror = (event) =>
        this.stop(event.message || "The corrector could not start.");
    }
    const id = ++this.last;
    return new Promise<T>((done, fail) => {
      this.waiting.set(id, { done: (told) => done(told as T), fail, sofar });
      this.worker!.postMessage({ ...question, id });
    });
  }

  /**
   * Read a piece. A newer reading on the same `desk` overtakes this one, which
   * then answers null. A long one says how far it has come.
   */
  read(
    desk: string,
    house: House,
    passages: Passage[],
    sofar?: (part: number) => void,
  ): Promise<Reading | null> {
    return this.ask(
      { kind: "read", desk, house: sorted(house), passages },
      sofar,
    );
  }

  /** Read one loose line. Null when it could not be read. */
  line(house: House, passage: Passage): Promise<Finding[] | null> {
    return this.ask({ kind: "line", house: sorted(house), passage });
  }

  /** What the type case holds for the word at `offset`; null if none is there. */
  words(
    house: House,
    passage: Passage,
    offset: number,
    most = 24,
  ): Promise<Case | null> {
    return this.ask({
      kind: "words",
      house: sorted(house),
      passage,
      offset,
      most,
    });
  }

  notes(): Promise<Note[]> {
    return this.ask({ kind: "notes" });
  }
}

const sorted = ({ dialect, kept }: House): House => ({
  dialect,
  kept: keptKeys(kept),
});

let shared: Corrector | null = null;

/** The one corrector a page needs. */
export function corrector(): Corrector {
  return (shared ??= new Corrector(
    () =>
      new Worker(new URL("./corrector.worker.ts", import.meta.url), {
        type: "module",
        name: "corrector",
      }),
  ));
}
