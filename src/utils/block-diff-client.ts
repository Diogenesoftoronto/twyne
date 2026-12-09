/**
 * Compute a block diff without blocking typing: in a Web Worker when one is
 * available, otherwise at the next idle period on the main thread.
 */
import type { BlockDiffHunk, BlockDiffInput } from "./block-diff";

let worker: Worker | null | undefined;
let nextId = 1;
const pending = new Map<
  number,
  { resolve: (hunks: BlockDiffHunk[]) => void; reject: (err: Error) => void }
>();

function getWorker(): Worker | null {
  if (worker !== undefined) return worker;
  worker = null;
  if (typeof Worker === "undefined" || typeof window === "undefined")
    return worker;
  try {
    worker = new Worker(new URL("./block-diff.worker.ts", import.meta.url), {
      type: "module",
    });
    worker.onmessage = (
      event: MessageEvent<{
        id: number;
        hunks?: BlockDiffHunk[];
        error?: string;
      }>,
    ) => {
      const entry = pending.get(event.data.id);
      if (!entry) return;
      pending.delete(event.data.id);
      if (event.data.hunks) entry.resolve(event.data.hunks);
      else entry.reject(new Error(event.data.error ?? "diff failed"));
    };
    worker.onerror = () => {
      // A worker that cannot start (CSP, old browser): fall back for good.
      worker?.terminate();
      worker = null;
      for (const [id, entry] of pending) {
        pending.delete(id);
        entry.reject(new Error("diff worker unavailable"));
      }
    };
  } catch {
    worker = null;
  }
  return worker;
}

function whenIdle(): Promise<void> {
  return new Promise((resolve) => {
    const idle = (
      globalThis as {
        requestIdleCallback?: (
          cb: () => void,
          opts?: { timeout: number },
        ) => void;
      }
    ).requestIdleCallback;
    if (idle) idle(() => resolve(), { timeout: 1500 });
    else setTimeout(resolve, 0);
  });
}

async function diffOnMainThread(
  input: BlockDiffInput,
): Promise<BlockDiffHunk[]> {
  await whenIdle();
  const { diffBlocks } = await import("./block-diff");
  return diffBlocks(input);
}

export async function computeBlockDiff(
  input: BlockDiffInput,
): Promise<BlockDiffHunk[]> {
  const w = getWorker();
  if (!w) return diffOnMainThread(input);
  const id = nextId++;
  try {
    return await new Promise<BlockDiffHunk[]>((resolve, reject) => {
      pending.set(id, { resolve, reject });
      w.postMessage({ id, input });
    });
  } catch {
    return diffOnMainThread(input);
  }
}
