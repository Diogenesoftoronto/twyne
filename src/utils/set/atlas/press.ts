/**
 * Where jobs for World Labs are sent from, waited for and brought home.
 *
 * Each step is written down on this device before the next is taken. Closing
 * Twyne in the middle therefore loses nothing: a job whose answer never came
 * goes out again under the same number, which World Labs takes for the same
 * job, and one that was accepted is asked after by its number there.
 *
 * It works only while somebody is in the room. A job that is under way at
 * World Labs goes on without it.
 */
import type { StoryScope } from "../../story/names";
import { newId } from "../model";
import { fileKey, onThisDevice, shelfKey, type SetStorage } from "../store";
import type {
  AtlasAsset,
  AtlasFault,
  AtlasFile,
  AtlasOperation,
  AtlasRequests,
  AtlasTask,
} from "./contract";
import {
  readShelf,
  settled,
  type Job,
  type NewJob,
  type OnHand,
  type Shelf,
} from "./prints";

export type Answer<T> =
  | { ok: true; value: T }
  | {
      ok: false;
      fault: AtlasFault;
      /** Milliseconds they would like us to wait. */
      after?: number;
    };

/** The way to World Labs. None of it throws. */
export interface AtlasLine {
  bring: (file: Blob) => Promise<Answer<AtlasAsset>>;
  send: (
    task: AtlasTask,
    request: AtlasRequests[AtlasTask],
    sendKey: string,
  ) => Promise<Answer<AtlasOperation>>;
  look: (operationId: string) => Promise<Answer<AtlasOperation>>;
  stop: (operationId: string, stopKey: string) => Promise<Answer<null>>;
  fetch: (file: AtlasFile) => Promise<Answer<Blob>>;
}

/** These pass by themselves. Everything else needs the writer. */
const PASSING = new Set<AtlasFault>([
  "busy",
  "down",
  "unreachable",
  "too-fast",
]);
const TRIES = 5;

/** Milliseconds between asking whether it is done. */
const pace = (job: Job, times: number): number =>
  Math.min(
    job.kind === "world" && !job.draft ? 20_000 : 8_000,
    2_000 * 1.35 ** times,
  );

/** The first file a request still needs at World Labs. */
export function onHand(request: unknown): string | null {
  if (!request || typeof request !== "object") return null;
  const { file } = request as Partial<OnHand>;
  if (typeof file === "string") return file;
  for (const part of Object.values(request)) {
    const found = onHand(part);
    if (found) return found;
  }
  return null;
}

const put = <T>(request: T, file: string, assetId: string): T =>
  JSON.parse(JSON.stringify(request), (_, part: unknown) =>
    part && typeof part === "object" && (part as OnHand).file === file
      ? { assetId }
      : part,
  ) as T;

const rest = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((done) => {
    if (signal.aborted) return done();
    const wait = setTimeout(end, ms);
    function end() {
      clearTimeout(wait);
      signal.removeEventListener("abort", end);
      done();
    }
    signal.addEventListener("abort", end);
  });

export class Press {
  shelf: Shelf = { prints: [], worlds: [], jobs: [] };
  ready = false;
  version = 0;
  /** What the last job to end came to. */
  news: { job: Job; end: "done" | "stopped" } | null = null;
  /** What a job is waiting out just now, before it tries again by itself. */
  strain = new Map<string, AtlasFault>();

  private line: AtlasLine | null = null;
  private listeners = new Set<() => void>();
  private writing: Promise<unknown> = Promise.resolve();
  private working = new Map<string, Promise<void>>();
  private open: AbortController | null = null;

  constructor(
    readonly scope: StoryScope,
    private readonly storage: SetStorage = onThisDevice,
    private readonly wait = rest,
  ) {}

  listen(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  private tell(): void {
    this.version++;
    for (const listener of [...this.listeners]) listener();
  }

  /** Read what there is, again each time: another window may have added to it. */
  async load(): Promise<void> {
    await this.writing;
    this.shelf = readShelf(await this.storage.load(shelfKey(this.scope)));
    this.ready = true;
    this.tell();
  }

  /** Take up whatever is under way, until the room is left. */
  start(line: AtlasLine | null): void {
    this.line = line;
    this.open ??= new AbortController();
    for (const { id } of this.shelf.jobs) this.take(id);
  }

  rest(): void {
    this.open?.abort();
    this.open = null;
    this.working.clear();
  }

  /** The same change here and in what is kept, whatever that is by now. */
  private change(edit: (shelf: Shelf) => Shelf): Promise<boolean> {
    this.shelf = edit(this.shelf);
    this.tell();
    const write = this.writing.then(() =>
      this.storage.update(shelfKey(this.scope), (before) =>
        edit(readShelf(before)),
      ),
    );
    this.writing = write.catch(() => {});
    return write.then(
      () => true,
      () => false,
    );
  }

  private alter(id: string, over: Partial<Job>): Promise<boolean> {
    return this.change((shelf) => ({
      ...shelf,
      jobs: shelf.jobs.map((job) =>
        job.id === id ? { ...job, ...over } : job,
      ),
    }));
  }

  private job = (id: string): Job | undefined =>
    this.shelf.jobs.find((job) => job.id === id);

  /** Send a job. False when it could not be kept here, and so was not sent. */
  async send({ job, files }: NewJob): Promise<boolean> {
    this.news = null;
    try {
      for (const { key, blob } of files)
        await this.storage.update<Blob>(key, () => blob);
    } catch {
      await this.clear(files.map(({ key }) => key));
      return false;
    }
    const kept = await this.change((shelf) => ({
      ...shelf,
      jobs: [...shelf.jobs.filter(({ id }) => id !== job.id), job],
    }));
    if (!kept) {
      this.shelf = {
        ...this.shelf,
        jobs: this.shelf.jobs.filter(({ id }) => id !== job.id),
      };
      this.tell();
      return false;
    }
    this.take(job.id);
    return true;
  }

  /** Go on with a job that ran into something. It keeps its number. */
  async again(id: string): Promise<void> {
    await this.alter(id, { fault: null });
    this.take(id);
  }

  /** Send the same thing as a new job, which is charged as one. */
  async anew(id: string): Promise<void> {
    await this.alter(id, {
      fault: null,
      sendKey: newId("twyne"),
      sentAt: null,
      operationId: null,
      result: null,
      stopKey: null,
      askedAt: Date.now(),
    });
    this.take(id);
  }

  async stop(id: string): Promise<void> {
    const job = this.job(id);
    if (!job) return;
    // Nothing has gone out yet, or nothing is going on there any more.
    if (!job.sentAt || job.fault) return this.drop(id);
    await this.alter(id, { stopKey: newId("stop").slice(0, 36) });
    if (job.operationId) void this.askToStop(id);
  }

  private async askToStop(id: string): Promise<void> {
    const job = this.job(id);
    if (job?.operationId && job.stopKey)
      await this.ask(() => this.line!.stop(job.operationId!, job.stopKey!));
  }

  async drop(id: string): Promise<void> {
    const spare = this.job(id)?.spare ?? [];
    await this.change((shelf) => ({
      ...shelf,
      jobs: shelf.jobs.filter((job) => job.id !== id),
    }));
    await this.clear(spare);
  }

  private async clear(files: readonly string[]): Promise<void> {
    for (const key of files)
      await this.storage.update(key, () => null).catch(() => {});
  }

  picture(file: string): Promise<Blob | null> {
    return this.storage.load<Blob>(file);
  }

  /** Put a photograph of a real place with the prints. */
  async pin(print: Shelf["prints"][number], blob: Blob): Promise<boolean> {
    try {
      await this.storage.update<Blob>(print.file, () => blob);
    } catch {
      return false;
    }
    return this.change((shelf) => ({
      ...shelf,
      prints: [...shelf.prints.filter(({ id }) => id !== print.id), print],
    }));
  }

  alterPrint(
    id: string,
    over: Partial<
      Pick<Shelf["prints"][number], "camera" | "words" | "reading">
    >,
  ): Promise<boolean> {
    return this.change((shelf) => ({
      ...shelf,
      prints: shelf.prints.map((print) =>
        print.id === id ? { ...print, ...over } : print,
      ),
    }));
  }

  /** Throw pictures or a world away, here. World Labs keeps its own copies. */
  async remove(ids: readonly string[]): Promise<void> {
    const out = new Set(ids);
    const files = [...this.shelf.prints, ...this.shelf.worlds]
      .filter(({ id }) => out.has(id))
      .map(({ file }) => file);
    await this.change((shelf) => ({
      ...shelf,
      prints: shelf.prints.filter(({ id }) => !out.has(id)),
      worlds: shelf.worlds.filter(({ id }) => !out.has(id)),
    }));
    // A chapter that left the book may still have the same picture.
    const others = (await this.storage.list(shelfKey("")))
      .filter(({ key }) => key !== shelfKey(this.scope))
      .map(({ value }) => JSON.stringify(value));
    await this.clear(
      files.filter((file) => !others.some((shelf) => shelf.includes(file))),
    );
  }

  /* ── Working ──────────────────────────────────────────────────── */

  private take(id: string): void {
    if (!this.open || !this.line || this.working.has(id)) return;
    const { signal } = this.open;
    const work = this.work(id, signal).finally(() => {
      if (this.working.get(id) !== work) return;
      this.working.delete(id);
      this.strain.delete(id);
    });
    this.working.set(id, work);
  }

  /** Nothing is being done, for now. For tests. */
  async quiet(): Promise<void> {
    while (this.working.size) await Promise.all([...this.working.values()]);
    await this.writing;
  }

  private async ask<T>(way: () => Promise<Answer<T>>): Promise<Answer<T>> {
    try {
      return await way();
    } catch {
      return { ok: false, fault: "unreachable" };
    }
  }

  private async work(id: string, signal: AbortSignal): Promise<void> {
    const line = this.line!;
    let tries = 0;
    let looks = 0;
    /** Wait and try again, or stop here and say what is wrong. */
    const met = async (
      { fault, after }: { fault: AtlasFault; after?: number },
      most = TRIES,
    ): Promise<void> => {
      if (!PASSING.has(fault) || tries >= most)
        return void (await this.alter(id, { fault }));
      tries++;
      this.strain.set(id, fault);
      this.tell();
      await this.wait(after ?? 1_500 * 2 ** Math.min(tries - 1, 5), signal);
    };
    const through = (): void => {
      tries = 0;
      if (this.strain.delete(id)) this.tell();
    };

    while (!signal.aborted) {
      const job = this.job(id);
      if (!job || job.fault) return;

      if (!job.operationId) {
        const file = onHand(job.request);
        if (file) {
          const blob = await this.storage.load<Blob>(file);
          if (!blob) return void (await this.alter(id, { fault: "gone" }));
          const brought = await this.ask(() => line.bring(blob));
          if (!brought.ok) {
            await met(brought);
            continue;
          }
          through();
          await this.change((shelf) => ({
            ...shelf,
            jobs: shelf.jobs.map((one) =>
              one.id === id
                ? {
                    ...one,
                    request: put(one.request, file, brought.value.assetId),
                  }
                : one,
            ),
          }));
          continue;
        }
        if (!job.sentAt && !(await this.alter(id, { sentAt: Date.now() })))
          return void (await this.alter(id, { sentAt: null, fault: "full" }));
        if (!this.job(id)) return;
        const sent = await this.ask(() =>
          line.send(
            job.task,
            job.request as AtlasRequests[AtlasTask],
            job.sendKey,
          ),
        );
        if (!sent.ok) {
          // Refused before anything began: there is nothing there to stop.
          if (this.job(id)?.stopKey && !PASSING.has(sent.fault))
            return this.end(job, "stopped");
          await met(sent);
          continue;
        }
        through();
        await this.alter(id, { operationId: sent.value.id });
        if (this.job(id)?.stopKey) await this.askToStop(id);
        if (!sent.value.done) await this.wait(pace(job, looks++), signal);
        continue;
      }

      if (!job.result) {
        const looked = await this.ask(() => line.look(job.operationId!));
        if (!looked.ok) {
          // It goes on there whether or not we can see it.
          await met(looked, Infinity);
          continue;
        }
        through();
        const { done, fault, result } = looked.value;
        if (!done) {
          await this.wait(pace(job, looks++), signal);
          continue;
        }
        if (fault) {
          if (this.job(id)?.stopKey) return this.end(job, "stopped");
          return void (await this.alter(id, { fault }));
        }
        await this.alter(id, { result });
        continue;
      }

      const home = await this.bringHome({ ...job, result: job.result });
      if (home === true) return;
      await met(home, 3);
    }
  }

  private async end(job: Job, end: "done" | "stopped"): Promise<void> {
    await this.drop(job.id);
    this.news = { job, end };
    this.tell();
  }

  private async bringHome(
    job: Job & { result: NonNullable<Job["result"]> },
  ): Promise<true | { fault: AtlasFault; after?: number }> {
    const { result } = job;
    const wanted =
      job.kind === "world"
        ? result.splats
          ? [result.splats]
          : []
        : job.kind === "lens"
          ? []
          : result.frames.slice(0, job.taken.length).map(({ image }) => image);
    if (job.kind === "lens" ? !result.frames[0]?.depth : !wanted.length)
      return { fault: "empty" };
    const files: { key: string; bytes: number }[] = [];
    for (const [n, file] of wanted.entries()) {
      const key = fileKey(this.scope, `${job.id}.${n}`);
      let blob = await this.storage.load<Blob>(key);
      if (!blob) {
        const got = await this.ask(() => this.line!.fetch(file));
        if (!got.ok) return got.fault === "gone" ? { fault: "lost" } : got;
        blob = got.value;
        try {
          await this.storage.update<Blob>(key, () => got.value);
        } catch {
          return { fault: "full" };
        }
      }
      files.push({ key, bytes: blob.size });
    }
    const now = Date.now();
    if (
      !(await this.change((shelf) => settled(shelf, job, result, files, now)))
    )
      return { fault: "full" };
    this.news = { job, end: "done" };
    this.tell();
    await this.clear(job.spare);
    return true;
  }
}

const presses = new Map<StoryScope, Press>();

export function pressFor(scope: StoryScope): Press {
  let press = presses.get(scope);
  if (!press) presses.set(scope, (press = new Press(scope)));
  return press;
}
