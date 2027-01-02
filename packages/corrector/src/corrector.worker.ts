/** The corrector's own thread. Nothing it reads leaves the device. */
import wasmUrl from "../dist/corrector.wasm?url";
import packUrl from "../dist/english.pack?url";
import { Engine } from "./engine";
import type { Ask, Tell, Told } from "./messages";
import { packSize } from "./pack";
import { Reader } from "./reader";

const page = self as unknown as {
  postMessage(tell: Tell, transfer?: Transferable[]): void;
  onmessage: ((event: MessageEvent<Ask>) => void) | null;
};

async function fetched(url: string): Promise<Response> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status} for ${url}`);
  return response;
}

async function compile(): Promise<WebAssembly.Module> {
  const response = await fetched(wasmUrl);
  return WebAssembly.compile(await response.arrayBuffer());
}

/** The pack is most of the weight, so its arrival is what the page shows. */
async function pack(): Promise<Uint8Array> {
  const response = await fetched(packUrl);
  const reader = response.body?.getReader();
  if (!reader) return new Uint8Array(await response.arrayBuffer());
  let bytes: Uint8Array | null = null;
  let size = 0;
  const parts: Uint8Array[] = [];
  let told = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!bytes) {
      // The first few bytes say how long the whole is.
      parts.push(value);
      const head = parts.length > 1 ? joined(parts) : value;
      const whole = packSize(head);
      if (whole) {
        bytes = new Uint8Array(whole);
        bytes.set(head);
      }
    } else {
      if (size + value.length > bytes.length)
        throw new Error("The word pack is longer than it says.");
      bytes.set(value, size);
    }
    size += value.length;
    if (bytes && size / bytes.length - told > 0.02) {
      told = size / bytes.length;
      page.postMessage({ kind: "opening", part: told });
    }
  }
  if (!bytes || size !== bytes.length)
    throw new Error("The word pack did not arrive whole.");
  return bytes;
}

function joined(parts: Uint8Array[]): Uint8Array {
  const all = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}

const reader = new Reader(async () => {
  page.postMessage({ kind: "opening", part: 0 });
  const [module, words] = await Promise.all([compile(), pack()]);
  const engine = await Engine.open(module, words);
  page.postMessage({ kind: "opening", part: 1 });
  return engine;
});

/** The newest reading asked for on each desk. */
const newest = new Map<string, number>();

async function answer(ask: Ask): Promise<Told> {
  switch (ask.kind) {
    case "read":
      return reader.read(
        ask.desk,
        ask.house,
        ask.passages,
        () => newest.get(ask.desk) === ask.id,
        (part) => page.postMessage({ id: ask.id, kind: "so-far", part }),
      );
    case "words":
      return reader.words(ask.house, ask.passage, ask.offset, ask.most);
    case "line":
      return reader.line(ask.house, ask.passage);
    case "notes":
      return reader.notes();
  }
}

page.onmessage = ({ data: ask }) => {
  if (ask.kind === "read") newest.set(ask.desk, ask.id);
  answer(ask).then(
    (told) =>
      page.postMessage(
        { id: ask.id, kind: "told", told },
        told && "sentences" in told ? [told.sentences.buffer] : [],
      ),
    (error: unknown) =>
      page.postMessage({
        id: ask.id,
        kind: "failed",
        message: error instanceof Error ? error.message : String(error),
      }),
  );
};
