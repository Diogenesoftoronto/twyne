import { afterEach, describe, expect, test } from "bun:test";
import { DEFAULT_LAYOUT, type LayoutSettings } from "../../types";
import { emptyLivery, type HouseDesign } from "../../utils/design/livery";
import { pieceLayer, withPieceDesign } from "../../utils/design/layout";
import { standUpDom } from "../../utils/design/test-dom";
import type { Press, SetPiece } from "../../utils/typst/press";
import { Composer, spreadStart, type ComposerView } from "./composer";

await standUpDom([
  "DOMParser",
  "window",
  "document",
  "Node",
  "Element",
  "HTMLElement",
]);

/** A typesetter that lays three empty pages, at once or when told to. */
class QuickPress {
  jobs: string[] = [];
  stopped = 0;
  /** Settings that wait until the test lets them go. */
  slow: ((source: string) => Promise<void>) | null = null;
  async set({ source }: { source: string }): Promise<SetPiece> {
    this.jobs.push(source);
    await this.slow?.(source);
    return {
      id: this.jobs.length,
      sizes: Array.from({ length: 3 }, () => ({ width: 396, height: 612 })),
      marks: [],
      ms: 1,
    };
  }
  async page() {
    return "<svg/>";
  }
  renew() {}
  stop() {
    this.stopped++;
  }
}

let open: Composer | null = null;
afterEach(() => open?.close());

async function room(
  layout: LayoutSettings = withPieceDesign(DEFAULT_LAYOUT, {
    template: "report",
    changes: {},
  }),
  house: HouseDesign = emptyLivery().house,
) {
  const press = new QuickPress();
  const saved: LayoutSettings[] = [];
  const view = {} as ComposerView;
  let changes = 0;
  const composer = new Composer(
    {
      folioId: "f",
      layout,
      gather: async () => ({
        title: "The Slow Bell",
        html: "<h1>The Slow Bell</h1><p>It rang at two.</p>",
        layout,
      }),
      ladder: async () => ({
        livery: { ...emptyLivery(), house },
        houseName: "Quay Press",
        collection: null,
        own: [],
        logo: null,
      }),
      save: (next) => saved.push(next),
      onView: (change) => {
        changes++;
        Object.assign(view, change);
      },
    },
    press as unknown as Press,
  );
  open = composer;
  await composer.open();
  return { composer, press, saved, view, changes: () => changes };
}
const settle = (ms = 160) => new Promise((done) => setTimeout(done, ms));
const BLUE = { "colour.accent": "#0b5f8a" };
const RED = { "colour.accent": "#a11d21" };

describe("the composing room at work", () => {
  test("opens with the piece on the stone", async () => {
    const { view, saved } = await room();
    expect(view).toMatchObject({ status: "ready", pages: 3, trying: "" });
    expect(view.look!.template.id).toBe("report");
    expect(saved).toEqual([]);
  });

  test("trying a choice shows it, says so and saves nothing", async () => {
    const { composer, view, saved } = await room();
    const before = view.design!.colour.accent;
    composer.tryOut(RED, "Brick");
    await settle();
    expect(view).toMatchObject({ trying: "Brick" });
    expect(view.design!.colour.accent).toBe("#a11d21");
    composer.stopTrying();
    await settle();
    expect(view.trying).toBe("");
    expect(view.design!.colour.accent).toBe(before);
    expect(saved).toEqual([]);
  });

  test("passing over many choices only draws the one it rests on", async () => {
    const { composer, press, view } = await room();
    const drawn = press.jobs.length;
    for (const size of [9, 10, 11, 12])
      composer.tryOut({ "type.size": size }, `${size}`);
    await settle();
    expect(press.jobs.length).toBe(drawn + 1);
    expect(view.trying).toBe("12");
  });

  test("the newest question wins, however late an older answer comes", async () => {
    const { composer, press, view } = await room();
    let letGo = () => {};
    press.slow = () => new Promise((done) => (letGo = done));
    const late = composer.set(RED, "Brick");
    await settle(30);
    press.slow = null;
    await composer.set(BLUE, "Harbour");
    letGo();
    await late;
    await settle(30);
    expect(view.design!.colour.accent).toBe("#0b5f8a");
  });

  test("setting saves with the piece, and can be taken back and done again", async () => {
    const { composer, saved, view } = await room();
    await composer.set(RED, "Brick");
    expect(pieceLayer(saved.at(-1)).changes).toEqual(RED);
    expect(view).toMatchObject({ undo: "Brick", redo: "" });
    await composer.undo();
    expect(pieceLayer(saved.at(-1)).changes).toEqual({});
    expect(view).toMatchObject({ undo: "", redo: "Brick" });
    await composer.redo();
    expect(pieceLayer(saved.at(-1)).changes).toEqual(RED);
  });

  test("following the template again leaves no trace", async () => {
    const { composer, saved } = await room();
    await composer.set(RED, "Brick");
    expect(composer.said(["colour.accent"])).toBe(true);
    await composer.forget(["colour.accent"], "As the template has it");
    expect(composer.said(["colour.accent"])).toBe(false);
    expect(pieceLayer(saved.at(-1)).changes).toEqual({});
  });

  test("a new template keeps the words for the cover, and the way back", async () => {
    const { composer, saved, view } = await room();
    await composer.setCover({ blurb: "A clock that nobody mended." }, "Blurb");
    await composer.setDesign({ template: "novel", changes: {} }, "Novel");
    expect(view.look!.template.id).toBe("novel");
    expect(saved.at(-1)!.design).toMatchObject({
      template: "novel",
      cover: { blurb: "A clock that nobody mended." },
    });
    await composer.undo();
    expect(view.look!.template.id).toBe("report");
  });

  test("what the House keeps is not the piece's to change", async () => {
    const { composer, view } = await room(undefined, {
      template: "report",
      changes: BLUE,
      fixed: ["colour"],
    });
    expect(composer.isFixed(RED)).toBe(true);
    expect(composer.isFixed({ "type.size": 12 })).toBe(false);
    await composer.set(RED, "Brick");
    expect(view.design!.colour.accent).toBe("#0b5f8a");
  });

  test("pages stay drawn while only the cover changes", async () => {
    const { composer, press } = await room();
    const drawn = press.jobs.length;
    await composer.setCover({ blurb: "New." }, "Blurb");
    expect(press.jobs.length).toBe(drawn);
  });

  test("a closed room stops the typesetter and says nothing more", async () => {
    const { composer, press, changes } = await room();
    composer.tryOut(RED, "Brick");
    composer.close();
    const said = changes();
    expect(press.stopped).toBe(1);
    await settle();
    expect(changes()).toBe(said);
  });
});

test("a book opens on a right-hand page", () => {
  const starts = (facing: boolean, wide = true) =>
    [0, 1, 2, 3, 4].map((page) => spreadStart(page, { wide, facing }));
  expect(starts(true)).toEqual([-1, 1, 1, 3, 3]);
  expect(starts(false)).toEqual([0, 0, 2, 2, 4]);
  expect(starts(true, false)).toEqual([0, 1, 2, 3, 4]);
});
