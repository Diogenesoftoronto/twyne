/**
 * Reads a whole piece, and reads again only what changed.
 *
 * Every paragraph is read on its own and leaves its notes and a digest. The
 * piece is judged from the digests, so a keystroke in a novel costs one
 * paragraph and one judgement.
 */
import { inUnits, sentencesOf, type Engine, type PassageRead } from "./engine";
import {
  SENTENCE_SIZE,
  type Case,
  type Finding,
  type House,
  type Note,
  type Passage,
  type Reading,
} from "./protocol";

/** Read this long before letting other questions in, in milliseconds. */
const STINT = 12;

const EMPTY: PassageRead = {
  findings: [],
  names: [],
  digest: new Uint8Array(0),
  units: null,
};

interface Kept extends PassageRead {
  sentences: Int32Array;
}

const breathe = () => new Promise<void>((done) => setTimeout(done));

/** What is remembered for one desk: the manuscript, or a few loose lines. */
interface Shelf {
  house: string;
  /** This reading's paragraphs and the last one's, for undo and for moving. */
  now: Map<string, Kept>;
  before: Map<string, Kept>;
}

export class Reader {
  private engine: Promise<Engine> | null = null;
  private readonly shelves = new Map<string, Shelf>();

  constructor(private readonly open: () => Promise<Engine>) {}

  private ready(): Promise<Engine> {
    return (this.engine ??= this.open().catch((error) => {
      this.engine = null;
      throw error;
    }));
  }

  /** Whatever stopped the engine, its memory can't be trusted any more. */
  private async guard<T>(run: (engine: Engine) => T): Promise<T | null> {
    const engine = await this.ready();
    try {
      return run(engine);
    } catch (error) {
      if (!(error instanceof WebAssembly.RuntimeError)) throw error;
      this.engine = null;
      return null;
    }
  }

  /** Null when `current` said that nobody waits for the answer any more. */
  async read(
    desk: string,
    house: House,
    passages: readonly Passage[],
    current: () => boolean = () => true,
    sofar: (part: number) => void = () => {},
  ): Promise<Reading | null> {
    await this.ready();
    const key = JSON.stringify(house);
    let shelf = this.shelves.get(desk);
    if (shelf?.house !== key) {
      shelf = { house: key, now: new Map(), before: new Map() };
      this.shelves.set(desk, shelf);
    }
    const next = new Map<string, Kept>();
    const read: Kept[] = [];
    let started = performance.now();
    for (const passage of passages) {
      const id = passage.sort + "\n" + passage.text;
      let one = next.get(id) ?? shelf.now.get(id) ?? shelf.before.get(id);
      if (!one) {
        const found =
          (await this.guard((e) => e.read(house, passage))) ?? EMPTY;
        one = { ...found, sentences: sentencesOf(found) };
        // Kept at once: a reading that is overtaken has still read this much.
        shelf.now.set(id, one);
        if (performance.now() - started > STINT) {
          await breathe();
          if (!current()) return null;
          sofar(read.length / passages.length);
          started = performance.now();
        }
      }
      next.set(id, one);
      read.push(one);
    }
    shelf.before = shelf.now;
    shelf.now = next;

    const judged = await this.guard((engine) =>
      engine.judge(
        house,
        read.map((one) => one.digest),
      ),
    );
    const findings = read.flatMap((one, block) =>
      one.findings.map((finding) => ({ ...finding, block })),
    );
    if (judged)
      findings.push(
        ...judged.findings.map((f) => inUnits(f, read[f.block].units)),
      );
    findings.sort(
      (a, b) => a.block - b.block || a.from - b.from || a.to - b.to,
    );
    const sentences = new Int32Array(
      read.reduce((sum, one) => sum + one.sentences.length, 0),
    );
    let at = 0;
    read.forEach((one, block) => {
      sentences.set(one.sentences, at);
      for (let i = 0; i < one.sentences.length; i += SENTENCE_SIZE)
        sentences[at + i] = block;
      at += one.sentences.length;
    });
    return {
      findings,
      sentences,
      figures: judged?.figures ?? {
        words: 0,
        speech: 0,
        beats: 0,
        sentences: 0,
        mean: 0,
        spread: 0,
        manner: 0,
        warmth: 0,
        sight: 0,
        tense: 0,
        strays: 0,
      },
      names: [...new Set(read.flatMap((one) => one.names))],
      skipped: read.filter((one) => !one.digest.length).length,
    };
  }

  async words(
    house: House,
    passage: Passage,
    offset: number,
    most: number,
  ): Promise<Case | null> {
    return this.guard((engine) => engine.words(house, passage, offset, most));
  }

  async line(house: House, passage: Passage): Promise<Finding[] | null> {
    const read = await this.guard((engine) => engine.read(house, passage));
    return read && read.findings;
  }

  async notes(): Promise<Note[]> {
    return (await this.guard((engine) => engine.notes())) ?? [];
  }
}
