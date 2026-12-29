/**
 * The composing room at work: it keeps the piece typeset in the design that is
 * set or being tried, draws the pages in view, and remembers every change so
 * it can be taken back. The room only shows what this reports.
 */
import type { LayoutSettings } from "../../types";
import {
  pictureDensity,
  SHOP_PICTURE,
  type CoverPart,
  type CoverSheet,
} from "../../utils/design/cover";
import { isFixedBy, type PartId } from "../../utils/design/fields";
import { pieceLayer, withPieceDesign } from "../../utils/design/layout";
import {
  pieceDesign,
  resolveDesign,
  setValues,
  takeUp,
  forgetValues,
  type CoverWords,
  type DesignLayer,
  type HouseDesign,
  type HouseIdentity,
  type Livery,
  type PieceDesign,
  type PieceWords,
  type ResolvedDesign,
  type SavedDesign,
} from "../../utils/design/livery";
import {
  readValue,
  sameValue,
  settled,
  withChanges,
  type Changes,
  type Design,
} from "../../utils/design/model";
import { pieceFacts, type PrintDesign } from "../../utils/design/payload";
import {
  drawJpeg,
  keepPicture,
  readyPicture,
} from "../../utils/design/pictures";
import {
  byWeight,
  inspect,
  inspectCover,
  pixelSize,
  type Inspection,
  type Place as Spot,
} from "../../utils/design/preflight";
import { strangersIn } from "../../utils/design/coverage";
import { readProof } from "../../utils/design/proof";
import { Passages, type SlipSample } from "../../utils/design/samples";
import { changeLivery, printLook, type Ladder } from "../../utils/design/store";
import type { ExportPayload } from "../../utils/exchange";
import { redrawPicture } from "../../utils/typst/assets";
import { gatherTypst } from "../../utils/typst/client";
import { gatherCover } from "../../utils/typst/cover";
import { TypstCompileError } from "../../utils/typst/errors";
import {
  Press,
  Replaced,
  type PressMark,
  type SetPiece,
} from "../../utils/typst/press";
import { readManuscript } from "../../utils/typst/program";
import { manuscriptSource } from "../../utils/typst/serialize";

/** Whose design is being changed. */
export type Place = "piece" | "collection" | "house";

export interface Sheet {
  /** Counted from 0. */
  index: number;
  url: string;
  width: number;
  height: number;
  side: "left" | "right" | "single";
}

/** What lies on the stone. */
export type OnStone = "pages" | "cover";

/** The sheet that wraps the book, as it was last drawn. */
export interface CoverView {
  sheet: CoverSheet;
  url: string;
  /** The writer's picture. "elsewhere": it is kept on another device. */
  picture:
    | {
        name: string;
        /** Pixels to the inch where it is printed; null when it is not used. */
        density: number | null;
      }
    | "none"
    | "elsewhere";
  /** The size in points the blurb had to shrink to, when that is too small. */
  crowded: number | null;
}

export interface ComposerView {
  status: "opening" | "ready" | "failed";
  problem: string;
  /** The typesetter is working on the pages. */
  busy: boolean;
  place: Place;
  /** What is set, as `place` sees it. */
  look: ResolvedDesign | null;
  /** The same without what `place` itself says. */
  inherited: ResolvedDesign | null;
  /** What the pages show now: `look`, or the choice being tried. */
  design: Design | null;
  /** The name of the choice being tried. */
  trying: string;
  pages: number;
  /** One or two places; null is the empty side of a spread. */
  spread: (Sheet | null)[];
  marks: PressMark[];
  on: OnStone;
  cover: CoverView | null;
  /** What was found on the pages; null until somebody asks. */
  inspection: Inspection | null;
  /** The pages are being read. */
  reading: boolean;
  /** A place on the pages with a ring round it. */
  ringed: Spot | null;
  /** What undo and redo would change. */
  undo: string;
  redo: string;
  /** Rises when anything above the piece changes, so forms read it again. */
  edition: number;
}

export const FIRST_VIEW: ComposerView = {
  status: "opening",
  problem: "",
  busy: false,
  place: "piece",
  look: null,
  inherited: null,
  design: null,
  trying: "",
  pages: 0,
  spread: [],
  marks: [],
  on: "pages",
  cover: null,
  inspection: null,
  reading: false,
  ringed: null,
  undo: "",
  redo: "",
  edition: 0,
};

interface Laid {
  key: string;
  set: SetPiece;
  design: Design;
  urls: Map<number, Promise<string>>;
  inspection?: Promise<Inspection>;
}

interface Step {
  label: string;
  at: number;
  place: Place;
  before: Kept;
  after: Kept;
}
/** One level as it is stored: a folio's layout, or a layer of the livery. */
type Kept =
  | { layout: LayoutSettings }
  | { house: HouseDesign }
  | { collection: DesignLayer }
  | { designs: SavedDesign[] }
  | { identity: HouseIdentity };

export interface ComposerOptions {
  folioId: string;
  layout: LayoutSettings;
  /** The folio with everything an export of it needs. */
  gather: () => Promise<ExportPayload>;
  ladder: () => Promise<Ladder>;
  /** Put the changed layout into the folio. */
  save: (layout: LayoutSettings) => void;
  onView: (change: Partial<ComposerView>) => void;
}

/** Settings the worker keeps ready; see `press.worker.ts`. */
const KEEP = 4;
const COVERS = 8;
const SLIPS = 260;
/** Presses of the same control within this time are taken back together. */
const TOGETHER = 1500;

const saysNothing = (error: unknown) =>
  error instanceof Replaced ||
  (error instanceof DOMException && error.name === "AbortError");

/** The first page of the spread that shows `page`. */
export function spreadStart(
  page: number,
  { wide, facing }: { wide: boolean; facing: boolean },
): number {
  if (!wide) return page;
  if (!facing) return page - (page % 2);
  // The first page of a book is a right-hand page.
  return page % 2 === 1 ? page : page - 1;
}

export class Composer {
  private readonly files = new Map<string, Uint8Array>();
  /** Why a picture is not there. Asked again whenever the room opens. */
  private readonly missing = new Map<string, string>();
  private payload: ExportPayload | null = null;
  private source = "";
  private passages: Passages | null = null;
  private books: Ladder | null = null;
  private layout: LayoutSettings;
  private place: Place = "piece";
  private past: Step[] = [];
  private future: Step[] = [];
  private laid: Laid[] = [];
  private shown: Laid | null = null;
  private slips = new Map<string, Promise<string>>();
  private on: OnStone = "pages";
  private cutLines = false;
  private proofreading = false;
  private covers = new Map<string, Promise<CoverView>>();
  private pictures = new Map<string, ReturnType<typeof readyPicture>>();
  private trial: { layer: DesignLayer; label: string } | null = null;
  private pause = 0;
  /** Rises with every setting asked for; only the newest may show. */
  private turnOf = 0;
  private page = 0;
  /** The first thing on the pages in view, which the view stays with. */
  private anchor = 0;
  private wide = true;
  private closed = false;
  private edition = 0;
  /** This window is writing the livery itself. */
  changing = false;

  constructor(
    private readonly options: ComposerOptions,
    private readonly press = new Press(),
  ) {
    this.layout = options.layout;
  }

  /* ── Reading ─────────────────────────────────────────────────────────── */

  get ladder(): Ladder | null {
    return this.books;
  }
  get livery(): Livery | null {
    return this.books?.livery ?? null;
  }
  get piece(): PieceDesign | null {
    return pieceDesign(this.layout.design);
  }
  get title(): string {
    return this.payload?.title ?? "";
  }
  get facts() {
    return this.source ? readManuscript(this.source).text : null;
  }

  private layerAt(place: Place): DesignLayer {
    const { livery, collection } = this.books!;
    if (place === "house") return livery.house;
    if (place === "collection")
      return (
        (collection && livery.collections[collection.id]) || { changes: {} }
      );
    return pieceLayer(this.layout);
  }

  private resolve(place = this.place, own?: DesignLayer): ResolvedDesign {
    const { livery, collection } = this.books!;
    const at = (level: Place) =>
      level === place && own ? own : this.layerAt(level);
    return resolveDesign({
      kit: this.payload!.kit,
      house: { ...at("house"), fixed: livery.house.fixed },
      collection: place !== "house" && collection ? at("collection") : null,
      piece: place === "piece" ? at("piece") : null,
    });
  }

  private inherited(place = this.place): ResolvedDesign {
    const { template, name } = this.layerAt(place);
    return this.resolve(place, { template, name, changes: {} });
  }

  private print(design: Design): PrintDesign {
    return {
      ...printLook(this.books!, this.layout, this.payload!.kit),
      design,
    };
  }

  /** What a setting depends on beside its design. */
  private beside({ words, logo, own }: PrintDesign): unknown {
    return [
      words,
      logo && [logo.length, logo.slice(-80)],
      own?.map((face) => face.files.map(({ file }) => file)),
    ];
  }

  /* ── Opening and closing ─────────────────────────────────────────────── */

  /** Read the folio again, and typeset it if anything has changed. */
  async open(layout = this.layout): Promise<void> {
    this.closed = false;
    this.layout = layout;
    try {
      const [payload, ladder] = await Promise.all([
        this.options.gather(),
        this.options.ladder(),
      ]);
      if (this.closed) return;
      this.payload = payload;
      this.books = ladder;
      if (this.missing.size) {
        this.missing.clear();
        this.forgetSettings();
      }
      const source = manuscriptSource(payload);
      if (source !== this.source || !this.passages) {
        this.source = source;
        const { blocks, text } = readManuscript(source);
        this.passages = new Passages({ title: payload.title, blocks, text });
        this.forgetSettings();
        this.forgetDrawings(this.slips);
      }
      this.report();
      await this.show();
    } catch (error) {
      this.fail(error);
    }
  }

  /** Stop the typesetter and give its memory back. */
  close(): void {
    this.closed = true;
    window.clearTimeout(this.pause);
    this.trial = null;
    this.turnOf++;
    this.press.stop();
    this.forgetSettings();
    this.forgetDrawings(this.slips);
    this.forgetDrawings(this.covers);
    this.pictures.clear();
    this.options.onView({
      busy: false,
      trying: "",
      spread: [],
      cover: null,
      inspection: null,
      reading: false,
      ringed: null,
    });
  }

  private forgetSettings() {
    for (const laid of this.laid) this.release(laid);
    this.laid = [];
    this.shown = null;
  }

  private release(laid: Laid) {
    for (const url of laid.urls.values())
      void url.then(
        (address) => URL.revokeObjectURL(address),
        () => {},
      );
  }

  /** Give back all but the `keep` youngest drawings. */
  private forgetDrawings(
    drawn: Map<string, Promise<string | CoverView>>,
    keep = 0,
  ) {
    for (const [key, drawing] of [...drawn].slice(0, drawn.size - keep)) {
      drawn.delete(key);
      void drawing.then(
        (made) =>
          URL.revokeObjectURL(typeof made === "string" ? made : made.url),
        () => {},
      );
    }
  }

  /** The drawing under `key`, made if it is not there. The newest is last. */
  private drawing<T extends string | CoverView>(
    drawn: Map<string, Promise<T>>,
    key: string,
    keep: number,
    make: () => Promise<T>,
  ): Promise<T> {
    const known = drawn.get(key);
    drawn.delete(key);
    const made = known ?? make();
    drawn.set(key, made);
    if (!known) made.catch(() => drawn.delete(key));
    this.forgetDrawings(drawn, keep);
    return made;
  }

  private fail(error: unknown) {
    if (this.closed || saysNothing(error)) return;
    this.options.onView({
      status: this.shown ? "ready" : "failed",
      busy: false,
      problem: error instanceof Error ? error.message : String(error),
    });
  }

  private report() {
    this.options.onView({
      place: this.place,
      look: this.resolve(),
      inherited: this.inherited(),
      undo: this.past.at(-1)?.label ?? "",
      redo: this.future.at(-1)?.label ?? "",
      edition: ++this.edition,
    });
  }

  /* ── Pages ───────────────────────────────────────────────────────────── */

  /** Typeset what is set, or what is being tried, and put it in view. */
  private async show(): Promise<void> {
    if (!this.books || !this.payload) return;
    const turn = ++this.turnOf;
    const { trial } = this;
    const { design } = this.resolve(this.place, trial?.layer);
    const print = this.print(design);
    // The cover changes nothing on the pages.
    const key = JSON.stringify([
      { ...design, cover: null },
      this.beside(print),
    ]);
    let laid = this.laid.find((item) => item.key === key);
    this.options.onView({ busy: !laid, ringed: null });
    try {
      if (!laid) {
        const payload = {
          ...this.payload,
          layout: this.layout,
          design: print,
        };
        const job = () => this.job(payload);
        const first = await job();
        if (turn !== this.turnOf || this.closed) return;
        const set = await this.press.set(first).catch(async (error) => {
          if (!(await this.mend(error))) throw error;
          return this.press.set(await job());
        });
        if (turn !== this.turnOf || this.closed) return;
        laid = { key, set, design, urls: new Map() };
        this.laid.push(laid);
        for (const old of this.laid.splice(0, this.laid.length - KEEP))
          this.release(old);
      }
      laid.design = design;
      this.page = this.pageOf(laid, this.anchor) ?? this.page;
      if (this.on === "cover") await this.wrap(laid, turn, trial?.label ?? "");
      else await this.lay(laid, turn, trial?.label ?? "");
    } catch (error) {
      if (turn === this.turnOf) this.fail(error);
    }
  }

  /** The piece for the typesetter, with notes on where things land. */
  private job(payload: ExportPayload) {
    return gatherTypst(this.source, {
      payload,
      marks: true,
      files: this.files,
      missing: this.missing,
    });
  }

  /**
   * Draw again the pictures the typesetter could not read. One that no
   * browser can read either leaves a marked gap.
   */
  private async mend(error: unknown): Promise<boolean> {
    const damaged = error instanceof TypstCompileError ? error.damaged : [];
    for (const path of damaged) {
      const bytes = this.files.get(path);
      const drawn = bytes && (await redrawPicture(bytes));
      if (drawn) this.files.set(path, drawn);
      else {
        this.files.delete(path);
        this.missing.set(path, "The file is damaged.");
      }
    }
    this.press.renew(damaged);
    return damaged.length > 0;
  }

  private start(laid: Laid, page: number) {
    return Math.max(
      laid.design.page.facing && this.wide ? -1 : 0,
      spreadStart(Math.max(0, Math.min(page, laid.set.sizes.length - 1)), {
        wide: this.wide,
        facing: laid.design.page.facing,
      }),
    );
  }

  private draw(laid: Laid, index: number): Promise<string> {
    const known = laid.urls.get(index);
    if (known) return known;
    const url = this.press
      .page(laid.set, index)
      .then((svg) =>
        URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" })),
      );
    laid.urls.set(index, url);
    url.catch(() => laid.urls.delete(index));
    return url;
  }

  /** Draw the pages in view, then show them all at once. */
  private async lay(laid: Laid, turn: number, trying: string): Promise<void> {
    const { sizes, marks } = laid.set;
    const start = this.start(laid, this.page);
    const { facing } = laid.design.page;
    const indexes = this.wide ? [start, start + 1] : [start];
    const spread = await Promise.all(
      indexes.map(async (index): Promise<Sheet | null> => {
        const size = sizes[index];
        if (!size) return null;
        return {
          index,
          url: await this.draw(laid, index),
          ...size,
          side: facing ? (index % 2 ? "left" : "right") : "single",
        };
      }),
    );
    if (turn !== this.turnOf || this.closed) return;
    this.shown = laid;
    this.options.onView({
      status: "ready",
      problem: "",
      busy: false,
      design: laid.design,
      trying,
      pages: sizes.length,
      spread,
      marks,
      on: "pages",
    });
    if (this.proofreading && !trying) void this.read(laid);
    // The next spread is most likely wanted next.
    for (const index of [indexes.at(-1)! + 1, indexes.at(-1)! + 2])
      if (sizes[index]) void this.draw(laid, index).catch(() => {});
  }

  /** Where a thing noted in one setting stands in another. */
  private pageOf(laid: Laid, anchor: number): number | null {
    const mark = laid.set.marks[anchor];
    return mark ? mark.page - 1 : null;
  }

  private hold(laid: Laid) {
    const start = this.start(laid, this.page);
    const at = laid.set.marks.findIndex((mark) => mark.page - 1 >= start);
    this.anchor = at < 0 ? Math.max(0, laid.set.marks.length - 1) : at;
  }

  /** Turn to a page, counted from 0. */
  async turn(page: number): Promise<void> {
    if (!this.shown) return;
    this.page = Math.max(0, Math.min(page, this.shown.set.sizes.length - 1));
    this.hold(this.shown);
    if (this.on === "cover") return;
    const turn = ++this.turnOf;
    try {
      await this.lay(this.shown, turn, this.trial?.label ?? "");
    } catch (error) {
      this.fail(error);
    }
  }

  async leaf(by: 1 | -1): Promise<void> {
    if (!this.shown) return;
    const start = this.start(this.shown, this.page);
    const to = start + by * (this.wide ? 2 : 1);
    if (to < (this.wide ? -1 : 0) || to >= this.shown.set.sizes.length) return;
    await this.turn(Math.max(0, to));
  }

  /** Whether two pages fit side by side. */
  async spreadOut(wide: boolean): Promise<void> {
    if (wide === this.wide) return;
    this.wide = wide;
    if (this.shown) await this.turn(this.page);
  }

  /* ── The cover ───────────────────────────────────────────────────────── */

  /** Put the pages or the cover on the stone. */
  async layOut(on: OnStone): Promise<void> {
    if (on === this.on) return;
    this.on = on;
    this.trial = null;
    await this.show();
  }

  /** Lines on the sheet that show a printer where to cut and fold. */
  async markCuts(on: boolean): Promise<void> {
    this.cutLines = on;
    await this.show();
  }

  private pictureOf(id = "") {
    const known = this.pictures.get(id);
    if (known) return known;
    const read = readyPicture(id);
    this.pictures.set(id, read);
    return read;
  }

  private async coverJob(print: PrintDesign, part: CoverPart, pages = 1) {
    const picture = await this.pictureOf(print.cover?.picture);
    const made = await gatherCover(
      { ...this.payload!, layout: this.layout, design: print },
      { pages, part, marks: this.cutLines },
      picture,
    );
    return { ...made, picture };
  }

  /** The cover of a book of as many pages as the piece has. */
  private coverOf(laid: Laid): { made: boolean; cover: Promise<CoverView> } {
    const pages = laid.set.sizes.length;
    const print = this.print(laid.design);
    const key = JSON.stringify([
      laid.design,
      this.beside(print),
      print.cover,
      pages,
      this.cutLines,
    ]);
    return {
      made: this.covers.has(key),
      cover: this.drawing(this.covers, key, COVERS, () =>
        this.drawCover(print, pages),
      ),
    };
  }

  private async drawCover(
    print: PrintDesign,
    pages: number,
  ): Promise<CoverView> {
    const { request, sheet, picture } = await this.coverJob(
      print,
      "wrap",
      pages,
    );
    const set = await this.press.set(request, "cover");
    const svg = await this.press.page(set, 0);
    const printed = set.marks.find((mark) => mark.kind === "picture");
    const crowded = set.marks.find((mark) => mark.kind === "crowded");
    return {
      sheet,
      url: URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" })),
      picture: picture
        ? {
            name: picture.name,
            density: printed
              ? pictureDensity(
                  picture,
                  Number(printed.width),
                  Number(printed.height),
                )
              : null,
          }
        : print.cover?.picture
          ? "elsewhere"
          : "none",
      crowded: crowded ? Number(crowded.size) : null,
    };
  }

  /** Set the sheet that wraps the book and put it in view. */
  private async wrap(laid: Laid, turn: number, trying: string): Promise<void> {
    const drawn = this.coverOf(laid);
    if (!drawn.made) this.options.onView({ busy: true });
    const cover = await drawn.cover;
    if (turn !== this.turnOf || this.closed) return;
    this.shown = laid;
    this.options.onView({
      status: "ready",
      problem: "",
      busy: false,
      design: laid.design,
      trying,
      pages: laid.set.sizes.length,
      marks: laid.set.marks,
      on: "cover",
      cover,
    });
  }

  /** Words, number and paper of the cover. An empty one is taken away. */
  setCover(words: CoverWords, label: string): Promise<void> {
    return this.keepPiece({ cover: { ...this.piece?.cover, ...words } }, label);
  }

  /** Give the cover a picture, or take it away again. */
  async setPicture(file: File | null): Promise<void> {
    if (!this.books) return;
    const id = file ? await keepPicture(file) : "";
    this.pictures.delete(id);
    const shown: Changes = { "cover.picture": "full" };
    const wanted =
      id &&
      this.resolve("piece").design.cover.picture === "none" &&
      !isFixedBy("cover.picture", this.books.livery.house.fixed);
    const layer = wanted
      ? setValues(this.layerAt("piece"), this.inherited("piece"), shown)
      : pieceLayer(this.layout);
    const after = {
      layout: withPieceDesign(this.layout, {
        ...layer,
        words: this.piece?.words,
        cover: { ...this.piece?.cover, picture: id },
      }),
    };
    this.remember(
      file ? "Picture on the cover" : "Picture taken away",
      { layout: this.layout },
      after,
    );
    await this.restore(after);
  }

  /** The cover as it is set: the sheet for a printer. */
  async coverPdf(): Promise<Blob | null> {
    if (!this.books || !this.payload || !this.shown) return null;
    try {
      const { request } = await this.coverJob(
        printLook(this.books, this.layout, this.payload.kit),
        "wrap",
        this.shown.set.sizes.length,
      );
      return await this.press.pdf(request);
    } catch (error) {
      this.fail(error);
      return null;
    }
  }

  /** The front alone, as shops show it. */
  async shopPicture(): Promise<Blob | null> {
    if (!this.books || !this.payload) return null;
    try {
      const { request } = await this.coverJob(
        printLook(this.books, this.layout, this.payload.kit),
        "shop",
      );
      return await drawJpeg(await this.press.specimen(request), SHOP_PICTURE);
    } catch (error) {
      this.fail(error);
      return null;
    }
  }

  /* ── Reading the proof ───────────────────────────────────────────────── */

  /** Read the pages, and again after every change, until told to stop. */
  proofread(on: boolean): void {
    this.proofreading = on;
    if (!on) this.options.onView({ ringed: null });
    else if (this.shown && !this.trial) void this.read(this.shown);
  }

  private async read(laid: Laid): Promise<void> {
    if (!laid.inspection) {
      this.options.onView({ reading: true });
      laid.inspection = this.examine(laid);
      laid.inspection.catch(() => delete laid.inspection);
    }
    try {
      const inspection = await laid.inspection;
      if (this.shown === laid && !this.closed)
        this.options.onView({ inspection, reading: false });
    } catch (error) {
      if (this.shown !== laid) return;
      this.options.onView({ reading: false });
      this.fail(error);
    }
  }

  private async examine(laid: Laid): Promise<Inspection> {
    const { design } = laid;
    const print = this.print(design);
    const payload = { ...this.payload!, layout: this.layout, design: print };
    // The same job that made the pages, so the typesetter knows it already.
    const job = await this.job(payload);
    const { blocks, text } = readManuscript(this.source);
    const words = blocks
      .filter((block) => block.tagName !== "PRE")
      .flatMap((block) => [
        block.textContent,
        ...[...block.querySelectorAll("[data-endnote-text]")].map((note) =>
          note.getAttribute("data-endnote-text"),
        ),
      ])
      .join(" ");
    const { fetchFont } = await import("../../utils/design/font-files");
    const own = print.own ?? [];
    const [pages, strangers] = await Promise.all([
      this.press.pdf(job).then(readProof),
      strangersIn(words, design, own, fetchFont),
    ]);
    const inspection = inspect({
      design,
      own,
      facts: pieceFacts(payload, print, text),
      pages,
      marks: laid.set.marks,
      pixels: (source) => {
        const file = this.files.get(source);
        return file ? pixelSize(file) : null;
      },
      strangers,
    });
    // A piece nobody has given a cover is not asked about one.
    if (!print.cover || !Object.keys(print.cover).length) return inspection;
    const { picture, crowded } = await this.coverOf(laid).cover;
    const found = inspectCover(design, {
      words: print.cover,
      density: typeof picture === "object" ? picture.density : null,
      elsewhere: picture === "elsewhere",
      crowded,
    });
    return {
      findings: byWeight([...inspection.findings, ...found]),
      good: found.length ? inspection.good : [...inspection.good, "cover"],
    };
  }

  /** Turn to a place and put a ring round it. */
  async point(spot: Spot): Promise<void> {
    await this.turn(spot.page);
    this.options.onView({ ringed: spot });
  }

  /* ── Trying ──────────────────────────────────────────────────────────── */

  private later(trial: Composer["trial"], wait: number) {
    window.clearTimeout(this.pause);
    this.pause = window.setTimeout(() => {
      if (!trial && !this.trial) return;
      this.trial = trial;
      void this.show();
    }, wait);
  }

  /** Show a choice on the pages without setting it. */
  tryOut(changes: Changes, label: string): void {
    if (!this.books) return;
    this.later(
      {
        layer: setValues(this.layerAt(this.place), this.inherited(), changes),
        label,
      },
      90,
    );
  }
  tryDesign(layer: DesignLayer, label: string): void {
    if (this.books) this.later({ layer: this.adopt(layer), label }, 90);
  }
  stopTrying(): void {
    this.later(null, 70);
  }

  /* ── Setting ─────────────────────────────────────────────────────────── */

  /** Values that the House keeps the same everywhere. */
  isFixed(changes: Changes): boolean {
    return (
      this.place !== "house" &&
      Object.keys(changes).every((path) =>
        isFixedBy(path, this.books?.livery.house.fixed ?? []),
      )
    );
  }

  set(changes: Changes, label: string): Promise<void> {
    return this.commit(
      label,
      setValues(this.layerAt(this.place), this.inherited(), changes),
    );
  }

  /** Follow the level above again. */
  forget(paths: readonly string[], label: string): Promise<void> {
    return this.commit(label, forgetValues(this.layerAt(this.place), paths));
  }

  /** Values this level itself says something about. */
  said(paths: readonly string[]): boolean {
    if (!this.books) return false;
    const { changes } = this.layerAt(this.place);
    const { design } = this.inherited();
    return paths.some(
      (path) =>
        path in changes && !sameValue(changes[path], readValue(design, path)),
    );
  }

  /** A whole design taken up, keeping the writer's own paper and language. */
  private adopt(layer: DesignLayer): DesignLayer {
    return takeUp(layer, this.resolve().design, (own) =>
      this.resolve(this.place, own),
    );
  }

  setDesign(layer: DesignLayer, label: string): Promise<void> {
    return this.commit(label, this.adopt(layer));
  }

  private kept(place: Place): Kept {
    if (place === "piece") return { layout: this.layout };
    if (place === "house") return { house: this.books!.livery.house };
    return { collection: this.layerAt("collection") };
  }

  private async commit(label: string, layer: DesignLayer): Promise<void> {
    if (!this.books) return;
    const place = this.place;
    const before = this.kept(place);
    const own = place === "piece" ? this.piece : null;
    const { template, name, changes } = layer;
    const after: Kept =
      place === "piece"
        ? {
            layout: withPieceDesign(this.layout, {
              words: own?.words,
              cover: own?.cover,
              ...(template ? { template } : {}),
              ...(name ? { name } : {}),
              changes,
            }),
          }
        : place === "house"
          ? {
              house: { ...layer, fixed: this.books.livery.house.fixed },
            }
          : { collection: layer };
    this.remember(label, before, after);
    await this.restore(after);
  }

  private remember(label: string, before: Kept, after: Kept) {
    const last = this.past.at(-1);
    const at = Date.now();
    if (
      last &&
      last.label === label &&
      last.place === this.place &&
      at - last.at < TOGETHER
    )
      Object.assign(last, { after, at });
    else this.past.push({ label, at, place: this.place, before, after });
    this.future = [];
  }

  /* ── Designs the writer keeps ────────────────────────────────────────── */

  /** The look on the pages, standing on its own. */
  asDesign(name: string): SavedDesign {
    const { design, template, from } = this.resolve();
    return {
      id: crypto.randomUUID(),
      name,
      savedAt: Date.now(),
      template: template.id,
      changes: Object.fromEntries(
        Object.keys(from).map((path) => [path, readValue(design, path)]),
      ),
    };
  }

  async keepDesigns(
    label: string,
    change: (before: SavedDesign[]) => SavedDesign[],
  ): Promise<void> {
    if (!this.books) return;
    const before = this.books.livery.designs;
    const after = { designs: change(before) };
    this.remember(label, { designs: before }, after);
    await this.restore(after);
  }

  /** Make the look on the pages the one its House or collection starts from. */
  async promote(to: "house" | "collection"): Promise<void> {
    if (!this.books) return;
    const { name, template, changes } = this.asDesign(this.resolve().name);
    const from = this.place;
    this.place = to;
    await this.commit(
      to === "house" ? "The House's look" : "The collection's look",
      { name, template, changes },
    );
    this.place = from;
    this.report();
    await this.show();
  }

  private async restore(kept: Kept): Promise<void> {
    window.clearTimeout(this.pause);
    this.trial = null;
    try {
      if ("layout" in kept) {
        this.layout = kept.layout;
        this.options.save(kept.layout);
      } else {
        const { collection } = this.books!;
        const livery = await this.write((before) =>
          "house" in kept
            ? { ...before, house: kept.house }
            : "designs" in kept
              ? { ...before, designs: kept.designs }
              : "identity" in kept
                ? { ...before, identity: kept.identity }
                : {
                    ...before,
                    collections: {
                      ...before.collections,
                      ...(collection
                        ? { [collection.id]: kept.collection }
                        : {}),
                    },
                  },
        );
        this.books = { ...this.books!, livery };
      }
      this.report();
      await this.show();
    } catch (error) {
      this.fail(error);
    }
  }

  async undo(): Promise<void> {
    const step = this.past.pop();
    if (!step) return;
    this.future.push(step);
    this.place = step.place;
    await this.restore(step.before);
  }
  async redo(): Promise<void> {
    const step = this.future.pop();
    if (!step) return;
    this.past.push(step);
    this.place = step.place;
    await this.restore(step.after);
  }

  /** Change whose design is on the stone. */
  async stand(place: Place): Promise<void> {
    if (place === this.place || !this.books) return;
    if (place === "collection" && !this.books.collection) return;
    this.place = place;
    this.trial = null;
    this.report();
    await this.show();
  }

  /** The words around the text: author, subtitle, series, date. */
  setWords(words: PieceWords, label: string): Promise<void> {
    return this.keepPiece({ words: { ...this.piece?.words, ...words } }, label);
  }

  private async keepPiece(
    change: Pick<PieceDesign, "words"> | Pick<PieceDesign, "cover">,
    label: string,
  ): Promise<void> {
    const { words, cover } = { ...this.piece, ...change };
    const after = {
      layout: withPieceDesign(this.layout, {
        ...pieceLayer(this.layout),
        words,
        cover,
      }),
    };
    this.remember(label, { layout: this.layout }, after);
    await this.restore(after);
  }

  /** The House's own name, byline and address. */
  async setIdentity(
    change: Partial<HouseIdentity>,
    label: string,
  ): Promise<void> {
    if (!this.books) return;
    const before = this.books.livery.identity;
    const after = { identity: { ...before, ...change } };
    this.remember(label, { identity: before }, after);
    await this.restore(after);
  }

  /** Keep a part the same in every piece, or let pieces change it again. */
  async fix(part: PartId, on: boolean, label: string): Promise<void> {
    if (!this.books) return;
    const before = this.books.livery.house;
    const after = {
      house: {
        ...before,
        fixed: on
          ? [...new Set([...before.fixed, part])]
          : before.fixed.filter((item) => item !== part),
      },
    };
    this.remember(label, { house: before }, after);
    await this.restore(after);
  }

  /** Something above the piece was changed elsewhere. */
  async reread(): Promise<void> {
    this.books = await this.options.ladder();
    if (this.closed) return;
    this.report();
    await this.show();
  }

  /** Store a change that this room already knows about. */
  private async write(change: (before: Livery) => Livery): Promise<Livery> {
    this.changing = true;
    try {
      return await changeLivery(change);
    } finally {
      this.changing = false;
    }
  }

  /* ── Slips ───────────────────────────────────────────────────────────── */

  /** The address of a small setting of the writer's own words. */
  slip(
    sample: SlipSample,
    size: { width: number; height: number },
    choice: Changes | DesignLayer,
  ): Promise<string> {
    if (!this.books || !this.passages || !this.payload)
      return Promise.reject(new Replaced());
    const layer =
      "changes" in choice && typeof choice.changes === "object"
        ? this.adopt(choice as DesignLayer)
        : setValues(
            this.layerAt(this.place),
            this.inherited(),
            choice as Changes,
          );
    const plain = this.resolve(this.place, layer).design;
    const draw = async (made: Promise<string>) =>
      URL.createObjectURL(new Blob([await made], { type: "image/svg+xml" }));
    if (sample === "cover") {
      const print = this.print(plain);
      return this.drawing(
        this.slips,
        JSON.stringify([sample, plain, this.beside(print), print.cover]),
        SLIPS,
        () =>
          draw(
            this.coverJob(print, "front").then(({ request }) =>
              this.press.specimen(request),
            ),
          ),
      );
    }
    const made = this.passages.sample(sample, size.width, size.height);
    const design = settled(withChanges(plain, made.with(plain)));
    const print = this.print(design);
    const { payload } = this;
    return this.drawing(
      this.slips,
      JSON.stringify([
        sample,
        size,
        { ...design, cover: null },
        this.beside(print),
      ]),
      SLIPS,
      () =>
        draw(
          gatherTypst(made.source, {
            payload: { ...payload, design: print },
            window: made.window,
            facts: made.facts,
            files: this.files,
            missing: this.missing,
          }).then((job) =>
            this.press.specimen(job, made.page, made.window?.height),
          ),
        ),
    );
  }

  /** Nobody is looking at the last drawer any more. */
  dropSlips(): void {
    this.press.drop();
  }

  /* ── Out of the room ─────────────────────────────────────────────────── */

  /** The piece as it is set, never as it is being tried. */
  async pdf(): Promise<Blob | null> {
    if (!this.books || !this.payload) return null;
    try {
      if (this.missing.size)
        throw new Error(
          `${this.missing.size === 1 ? "A picture is" : `${this.missing.size} pictures are`} missing, so no PDF was made. The pages show where.`,
        );
      const job = await gatherTypst(this.source, {
        payload: {
          ...this.payload,
          layout: this.layout,
          design: printLook(this.books, this.layout, this.payload.kit),
        },
        files: this.files,
      });
      return await this.press.pdf(job);
    } catch (error) {
      this.fail(error);
      return null;
    }
  }
}
