/**
 * The composing room's press. It stays warm between jobs, so a page follows
 * the writer's hand: pages asked for are drawn first, then the newest setting
 * of the piece, then specimens.
 */
import { Engine, failure, type Typeset } from "./engine";
import type { PressRequest, PressResponse } from "./protocol";

const scope = self as unknown as DedicatedWorkerGlobalScope;
const engine = new Engine();
/** Newest last. In each lane older settings give their memory back. */
const kept = new Map<number, Typeset & { lane: string }>();
const KEEP = 4;

let waiting: PressRequest[] = [];
let busy = false;

const send = (message: PressResponse, transfer: Transferable[] = []) =>
  scope.postMessage(message, transfer);

const RANK: Record<PressRequest["type"], number> = {
  drop: 0,
  page: 0,
  pdf: 1,
  set: 2,
  specimen: 3,
};

async function run(request: PressRequest): Promise<void> {
  if (request.type === "drop") return;
  if (request.type === "page") {
    const set = kept.get(request.set);
    if (!set || !set.sizes[request.index])
      return send({ id: request.id, type: "replaced" });
    return send({
      id: request.id,
      type: "drawn",
      svg: await engine.page(set, request.index),
    });
  }
  if (request.type === "pdf") {
    const pdf = await engine.pdf(request.job);
    const buffer = new ArrayBuffer(pdf.byteLength);
    const bytes = new Uint8Array(buffer);
    bytes.set(pdf);
    return send({ id: request.id, type: "pdf", bytes }, [buffer]);
  }
  if (request.type === "specimen") {
    const set = await engine.typeset(request.job);
    return send({
      id: request.id,
      type: "drawn",
      svg: await engine.page(
        set,
        Math.min(request.page, set.sizes.length - 1),
        request.height,
      ),
    });
  }
  const started = performance.now();
  const { found, ...set } = await engine.typeset(request.job, "<twyne-mark>");
  const { lane } = request;
  kept.set(request.id, { ...set, lane });
  const alike = [...kept].filter(([, other]) => other.lane === lane);
  for (const [id] of alike.slice(0, -KEEP)) kept.delete(id);
  send({
    id: request.id,
    type: "set",
    sizes: set.sizes,
    marks: found,
    ms: performance.now() - started,
  });
}

async function pump() {
  if (busy) return;
  busy = true;
  while (waiting.length) {
    const next = waiting.reduce((best, item) =>
      RANK[item.type] < RANK[best.type] ? item : best,
    );
    waiting = waiting.filter((item) => item !== next);
    try {
      await run(next);
    } catch (error) {
      send({
        id: next.id,
        ...failure(error, "The typesetter could not set this page."),
      });
    }
    // Let newer requests in before choosing the next one.
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  busy = false;
}

scope.onmessage = ({ data }: MessageEvent<PressRequest>) => {
  if (data.type === "drop") {
    for (const item of waiting)
      if (item.type === "specimen") send({ id: item.id, type: "replaced" });
    waiting = waiting.filter((item) => item.type !== "specimen");
    return;
  }
  if (data.type === "set")
    waiting = waiting.filter((item) => {
      if (item.type !== "set" || item.lane !== data.lane) return true;
      send({ id: item.id, type: "replaced" });
      return false;
    });
  waiting.push(data);
  void pump();
};
