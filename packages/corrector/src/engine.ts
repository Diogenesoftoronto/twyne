/**
 * One corrector in WebAssembly, with its pack of words.
 *
 * The engine knows bytes only: numbers are 32 bits, little end first, and text
 * is its length and then its UTF-8. This file is where offsets turn from bytes
 * into the UTF-16 units that JavaScript and the editor count in.
 */
import {
  DIALECTS,
  SENTENCE_SIZE,
  SORTS,
  type Case,
  type Choice,
  type Figures,
  type Finding,
  type House,
  type Note,
  type Passage,
} from "./protocol";

type Answer = (
  pack: number,
  packSize: number,
  request: number,
  requestSize: number,
  out: number,
  room: number,
) => number;

interface Exports {
  memory: WebAssembly.Memory;
  __wasm_call_ctors?: () => void;
  corrector_read: Answer;
  corrector_judge: Answer;
  corrector_words: Answer;
  corrector_notes: Answer;
  // What the Rust build calls its memory, and what the Blood build does.
  corrector_alloc?: (size: number) => number;
  corrector_free?: (at: number, size: number) => void;
  blood_alloc?: (size: number, align: number) => number;
  blood_free?: (at: number) => void;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** What one passage leaves behind: its notes, and its digest for the piece. */
export interface PassageRead {
  findings: Finding[];
  names: string[];
  digest: Uint8Array;
  /** UTF-16 offset for every byte offset; null when the two are the same. */
  units: Uint32Array | null;
}

/** For each byte of `bytes`, the UTF-16 offset of the letter it belongs to. */
export function unitsOf(text: string, bytes: Uint8Array): Uint32Array | null {
  if (bytes.length === text.length) return null;
  const units = new Uint32Array(bytes.length + 1);
  let unit = 0;
  for (let at = 0; at < bytes.length; ) {
    const lead = bytes[at];
    const size = lead < 0x80 ? 1 : lead < 0xe0 ? 2 : lead < 0xf0 ? 3 : 4;
    units.fill(unit, at, at + size);
    at += size;
    unit += size === 4 ? 2 : 1;
  }
  units[bytes.length] = unit;
  return units;
}

/** Collects a request; one growing buffer, copied into the engine at the end. */
class Request {
  private bytes = new Uint8Array(1024);
  private view = new DataView(this.bytes.buffer);
  private size = 0;

  private room(more: number) {
    if (this.size + more <= this.bytes.length) return;
    const next = new Uint8Array(
      Math.max(this.bytes.length * 2, this.size + more),
    );
    next.set(this.bytes.subarray(0, this.size));
    this.bytes = next;
    this.view = new DataView(next.buffer);
  }
  number(n: number): this {
    this.room(4);
    this.view.setUint32(this.size, n, true);
    this.size += 4;
    return this;
  }
  data(bytes: Uint8Array): this {
    this.number(bytes.length);
    this.room(bytes.length);
    this.bytes.set(bytes, this.size);
    this.size += bytes.length;
    return this;
  }
  house({ dialect, kept }: House): this {
    this.number(DIALECTS.indexOf(dialect)).number(kept.length);
    for (const word of kept) this.data(encoder.encode(word));
    return this;
  }
  done(): Uint8Array {
    return this.bytes.subarray(0, this.size);
  }
}

/**
 * Kept words and names as the engine looks them up: word by word, in small
 * letters, with a straight apostrophe, and sorted by their bytes.
 */
export function keptKeys(names: Iterable<string>): string[] {
  const keys = new Set<string>();
  for (const name of names)
    for (const word of name.toLowerCase().split(/[\s\-‐–—]+/)) {
      const key = word
        .replace(/[‘’ʼ]/g, "'")
        .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$|\u00ad/gu, "");
      if (key) keys.add(key);
    }
  const bytes = new Map([...keys].map((key) => [key, encoder.encode(key)]));
  return [...keys].sort((a, b) => {
    const [x, y] = [bytes.get(a)!, bytes.get(b)!];
    for (let i = 0; i < Math.min(x.length, y.length); i++)
      if (x[i] !== y[i]) return x[i] - y[i];
    return x.length - y.length;
  });
}

const HEAD = 32;
const SENTENCE = 20;

/** The sentences a digest starts with, as `sentenceAt` reads them. */
export function sentencesOf({ digest, units }: PassageRead): Int32Array {
  if (digest.length < HEAD) return new Int32Array(0);
  const view = new DataView(digest.buffer, digest.byteOffset, digest.length);
  const count = view.getUint32(16, true);
  const all = new Int32Array(count * SENTENCE_SIZE);
  for (let n = 0; n < count; n++) {
    const at = HEAD + n * SENTENCE;
    const [from, to] = [view.getUint32(at, true), view.getUint32(at + 4, true)];
    all.set(
      [
        0,
        units ? units[from] : from,
        units ? units[to] : to,
        view.getUint16(at + 8, true),
        view.getUint16(at + 10, true),
        view.getInt16(at + 12, true),
        view.getInt16(at + 14, true),
        view.getInt16(at + 16, true),
        view.getUint8(at + 18),
        view.getUint8(at + 19),
      ],
      n * SENTENCE_SIZE,
    );
  }
  return all;
}

export class Engine {
  private constructor(
    private readonly wasm: Exports,
    private readonly pack: number,
    private readonly packSize: number,
  ) {}

  static async open(
    module: WebAssembly.Module,
    pack: Uint8Array,
  ): Promise<Engine> {
    // Two sets of types name this call, and one takes the module for bytes.
    const { exports } = (await WebAssembly.instantiate(
      module,
      {},
    )) as unknown as WebAssembly.Instance;
    const wasm = exports as unknown as Exports;
    wasm.__wasm_call_ctors?.();
    const at = Engine.take(wasm, pack.length);
    new Uint8Array(wasm.memory.buffer).set(pack, at);
    return new Engine(wasm, at, pack.length);
  }

  private static take(wasm: Exports, size: number): number {
    const at = wasm.corrector_alloc
      ? wasm.corrector_alloc(size)
      : wasm.blood_alloc!(size, 16);
    return at >>> 0;
  }

  private give(at: number, size: number) {
    if (this.wasm.corrector_free) this.wasm.corrector_free(at, size);
    else this.wasm.blood_free!(at);
  }

  /** A bug in the engine stops it with a trap, which is thrown from here. */
  private ask(answer: Answer, request: Uint8Array): Uint8Array {
    const size = Math.max(1, request.length);
    const at = Engine.take(this.wasm, size);
    new Uint8Array(this.wasm.memory.buffer).set(request, at);
    let room = 1 << 16;
    let out = Engine.take(this.wasm, room);
    const run = () =>
      answer(this.pack, this.packSize, at, request.length, out, room) >>> 0;
    let written = run();
    if (written > room) {
      this.give(out, room);
      room = written;
      out = Engine.take(this.wasm, room);
      written = run();
    }
    const bytes = new Uint8Array(this.wasm.memory.buffer).slice(
      out,
      out + written,
    );
    this.give(out, room);
    this.give(at, size);
    return bytes;
  }

  read(house: House, passage: Passage): PassageRead {
    const text = encoder.encode(passage.text);
    const answer = this.ask(
      this.wasm.corrector_read,
      new Request()
        .house(house)
        .number(1)
        .number(0)
        .number(SORTS.indexOf(passage.sort))
        .data(text)
        .done(),
    );
    const view = new DataView(answer.buffer);
    const end = 4 + view.getUint32(0, true);
    const units = unitsOf(passage.text, text);
    const { findings, names } = JSON.parse(
      decoder.decode(answer.subarray(4, end)),
    ) as { findings: Finding[]; names: string[] };
    return {
      findings: findings.map((finding) => inUnits(finding, units)),
      names,
      digest: answer.slice(end + 4, end + 4 + view.getUint32(end, true)),
      units,
    };
  }

  /** Judge the piece from what its passages left behind. */
  judge(
    house: House,
    digests: readonly Uint8Array[],
  ): { findings: Finding[]; figures: Figures } {
    const request = new Request().house(house).number(digests.length);
    digests.forEach((digest, n) => request.number(n).data(digest));
    return JSON.parse(
      decoder.decode(this.ask(this.wasm.corrector_judge, request.done())),
    );
  }

  /** Open the type case at a UTF-16 offset. Null when no word is there. */
  words(
    house: House,
    passage: Passage,
    offset: number,
    most: number,
  ): Case | null {
    const text = encoder.encode(passage.text);
    const at = encoder.encode(passage.text.slice(0, offset)).length;
    const found = JSON.parse(
      decoder.decode(
        this.ask(
          this.wasm.corrector_words,
          new Request()
            .house(house)
            .number(SORTS.indexOf(passage.sort))
            .number(at)
            .number(most)
            .data(text)
            .done(),
        ),
      ),
    ) as Partial<Case> & { choices: Choice[] };
    if (found.word === undefined) return null;
    const units = unitsOf(passage.text, text);
    const unit = (n: number) => (units ? units[n] : n);
    return {
      ...(found as Case),
      from: unit(found.from!),
      to: unit(found.to!),
      choices: found.choices.map((c) => ({ ...c, from: unit(c.from) })),
    };
  }

  /** Every note the corrector can write. */
  notes(): Note[] {
    return JSON.parse(
      decoder.decode(this.ask(this.wasm.corrector_notes, new Uint8Array(0))),
    );
  }
}

export function inUnits(finding: Finding, units: Uint32Array | null): Finding {
  if (units) {
    finding.from = units[finding.from];
    finding.to = units[finding.to];
  }
  return finding;
}
