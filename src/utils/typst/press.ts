import { sourceErrors, TypstCompileError } from "./errors";
import type {
  PageSize,
  PressRequest,
  PressResponse,
  TypstCompileRequest,
} from "./protocol";

/** What the template noted about where things landed. */
export interface PressMark {
  kind: string;
  page: number;
  x: number;
  y: number;
  [more: string]: unknown;
}

export interface SetPiece {
  id: number;
  sizes: PageSize[];
  marks: PressMark[];
  ms: number;
}

/** A newer request took this one's place. Nothing went wrong. */
export class Replaced extends Error {}

type Ask = PressRequest extends infer R
  ? R extends { id: number }
    ? Omit<R, "id">
    : never
  : never;

/**
 * The room's own typesetter. It starts on the first job and keeps its fonts
 * and pictures until `stop`.
 */
export class Press {
  private worker: Worker | null = null;
  private next = 1;
  private readonly open = new Map<
    number,
    {
      source: string;
      done: (value: PressResponse) => void;
      fail: (error: Error) => void;
    }
  >();
  /** Files the worker already holds. Paths name their content. */
  private sent = new Set<string>();

  private start(): Worker {
    if (this.worker) return this.worker;
    const worker = new Worker(new URL("./press.worker.ts", import.meta.url), {
      type: "module",
    });
    worker.onmessage = ({ data }: MessageEvent<PressResponse>) => {
      const asked = this.open.get(data.id);
      if (!asked) return;
      this.open.delete(data.id);
      if (data.type === "replaced") asked.fail(new Replaced());
      else if (data.type === "error")
        asked.fail(
          new TypstCompileError(
            data.message,
            sourceErrors(asked.source, data.diagnostics ?? []),
            data.damaged,
          ),
        );
      else asked.done(data);
    };
    worker.onerror = () => {
      const waiting = [...this.open.values()];
      this.stop();
      for (const asked of waiting)
        asked.fail(new Error("The typesetter stopped. Try again."));
    };
    this.worker = worker;
    return worker;
  }

  private ask(request: Ask): Promise<PressResponse> {
    const worker = this.start();
    const id = this.next++;
    return new Promise((done, fail) => {
      this.open.set(id, {
        source: "job" in request ? request.job.source : "",
        done,
        fail,
      });
      worker.postMessage({ ...request, id } as PressRequest);
    });
  }

  private lighter(job: TypstCompileRequest): TypstCompileRequest {
    const fresh = <T extends { path: string }>(files: readonly T[]) =>
      files.filter((file) => !this.sent.has(file.path));
    const assets = fresh(job.assets);
    const ownFonts = fresh(job.ownFonts ?? []);
    for (const file of [...assets, ...ownFonts]) this.sent.add(file.path);
    return { ...job, assets, ownFonts };
  }

  async set(job: TypstCompileRequest, lane = "piece"): Promise<SetPiece> {
    const answer = await this.ask({
      type: "set",
      lane,
      job: this.lighter(job),
    });
    if (answer.type !== "set") throw new Replaced();
    return {
      id: answer.id,
      sizes: answer.sizes,
      marks: answer.marks as PressMark[],
      ms: answer.ms,
    };
  }

  async page(set: SetPiece, index: number): Promise<string> {
    const answer = await this.ask({ type: "page", set: set.id, index });
    if (answer.type !== "drawn") throw new Replaced();
    return answer.svg;
  }

  async specimen(
    job: TypstCompileRequest,
    page = 0,
    height?: number,
  ): Promise<string> {
    const answer = await this.ask({
      type: "specimen",
      job: this.lighter(job),
      page,
      height,
    });
    if (answer.type !== "drawn") throw new Replaced();
    return answer.svg;
  }

  async pdf(job: TypstCompileRequest): Promise<Blob> {
    const answer = await this.ask({ type: "pdf", job: this.lighter(job) });
    if (answer.type !== "pdf") throw new Replaced();
    return new Blob([answer.bytes as BlobPart], { type: "application/pdf" });
  }

  /** Send these files again with the next job: their content has changed. */
  renew(paths: readonly string[]): void {
    for (const path of paths) this.sent.delete(path);
  }

  /** Take back specimens that have not been set yet. */
  drop(): void {
    this.worker?.postMessage({ type: "drop", id: 0 } satisfies PressRequest);
  }

  stop(): void {
    this.worker?.terminate();
    this.worker = null;
    this.sent = new Set();
    const waiting = [...this.open.values()];
    this.open.clear();
    for (const asked of waiting) asked.fail(new Replaced());
  }
}
