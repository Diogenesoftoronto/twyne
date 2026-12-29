import { describe, expect, test } from "bun:test";
import { DEFAULT_LAYOUT, type LayoutSettings } from "../../types";
import { layoutChanges, pieceLayer, withPieceDesign } from "./layout";
import {
  cleanLivery,
  decidedAt,
  emptyLivery,
  forgetValues,
  pieceDesign,
  resolveDesign,
  setValues,
  type HouseDesign,
} from "./livery";
import { STANDARD, difference, settled } from "./model";
import { findTemplate } from "./templates";

const house = (
  changes: HouseDesign["changes"],
  more: Partial<HouseDesign> = {},
): HouseDesign => ({ changes, fixed: [], ...more });

describe("the ladder", () => {
  test("a folio that says nothing keeps Twyne's own page", () => {
    const resolved = resolveDesign({});
    expect(resolved.design).toEqual(settled(STANDARD));
    expect(resolved.chosenAt).toBe("template");
    expect(resolved.from).toEqual({});
  });

  test("the nearest level wins and every value knows who set it", () => {
    const resolved = resolveDesign({
      house: house(
        { "type.text": "source-serif", "colour.accent": "#17406d" },
        { template: "novel" },
      ),
      collection: { changes: { "colour.accent": "#1f5c46" } },
      piece: { changes: { "type.size": 12 } },
    });
    expect(resolved.template.id).toBe("novel");
    expect(resolved.chosenAt).toBe("house");
    expect(resolved.design.type.text).toBe("source-serif");
    expect(resolved.design.colour.accent).toBe("#1f5c46");
    expect(resolved.design.type.size).toBe(12);
    expect(resolved.from).toEqual({
      "type.text": "house",
      "colour.accent": "collection",
      "type.size": "piece",
    });
    expect(decidedAt(resolved, ["type.text", "type.size"])).toBe("piece");
    expect(decidedAt(resolved, ["page.trim"])).toBe("template");
  });

  test("a House's taste travels to another template, its margins do not", () => {
    const resolved = resolveDesign({
      house: house(
        { "colour.accent": "#17406d", "page.inside": 99, "opening.sink": 9 },
        { template: "novel" },
      ),
      piece: { template: "report", changes: {} },
    });
    const report = findTemplate("report")!.design;
    expect(resolved.design.colour.accent).toBe("#17406d");
    expect(resolved.design.page.inside).toBe(report.page.inside);
    expect(resolved.design.opening.sink).toBe(report.opening.sink);
  });

  test("a submission keeps the format editors ask for", () => {
    const resolved = resolveDesign({
      house: house({ "type.text": "eb-garamond", "colour.accent": "#17406d" }),
      piece: { template: "manuscript", changes: {} },
    });
    const { design } = findTemplate("manuscript")!;
    expect(resolved.design.type.text).toBe(design.type.text);
    expect(resolved.design.colour.accent).toBe(design.colour.accent);
  });

  test("what the House fixes holds in every piece, down to the template", () => {
    const resolved = resolveDesign({
      house: house({ "colour.accent": "#17406d" }, { fixed: ["colour"] }),
      collection: { changes: { "colour.accent": "#1f5c46" } },
      piece: {
        template: "novel",
        changes: { "colour.accent": "#7a1f2b", "type.size": 12 },
      },
    });
    expect(resolved.design.colour.accent).toBe("#17406d");
    expect(resolved.design.colour.ink).toBe(STANDARD.colour.ink);
    expect(resolved.from["colour.accent"]).toBe("house");
    expect(resolved.design.type.size).toBe(12);
  });

  test("fixing the type leaves the size to the page it was drawn for", () => {
    const resolved = resolveDesign({
      house: house({ "type.text": "source-serif" }, { fixed: ["type"] }),
      piece: { changes: { "type.text": "lora", "type.size": 15 } },
    });
    expect(resolved.design.type.text).toBe("source-serif");
    expect(resolved.design.type.size).toBe(15);
  });
});

describe("choosing", () => {
  const above = resolveDesign({
    house: house({ "type.text": "source-serif" }),
  });

  test("a value the level above already gives is not written down", () => {
    const layer = { changes: { "type.text": "lora", "type.size": 12 } };
    expect(
      setValues(layer, above, { "type.text": "source-serif" }).changes,
    ).toEqual({ "type.size": 12 });
    expect(layer.changes["type.text"]).toBe("lora");
  });

  test("going back forgets only what was asked", () => {
    expect(
      forgetValues({ changes: { "type.text": "lora", "type.size": 12 } }, [
        "type.text",
      ]).changes,
    ).toEqual({ "type.size": 12 });
  });
});

describe("page settings from before there were designs", () => {
  const old: LayoutSettings = {
    ...DEFAULT_LAYOUT,
    pageNumbers: false,
    runningHeader: true,
    pageBorder: "botanical",
    columns: 2,
  };

  test("the default folio departs from nothing", () => {
    expect(layoutChanges(DEFAULT_LAYOUT)).toEqual({});
  });

  test("they print as they did", () => {
    const { design } = resolveDesign({ piece: pieceLayer(old) });
    expect(design.furniture).toMatchObject({ heads: true, folios: false });
    expect(design.page).toMatchObject({ border: "botanical", columns: 2 });
  });

  test("saving a design leaves the old settings where they were", () => {
    const saved = withPieceDesign(old, { template: "novel", changes: {} });
    const { design, ...settings } = saved;
    expect(settings).toEqual(old);
    expect(design).toMatchObject({ v: 1, template: "novel", changes: {} });
    const { design: page } = resolveDesign({ piece: pieceLayer(saved) });
    expect(page.page.columns).toBe(1);
    expect(page.page.border).toBe("none");
  });

  test("a ruler moved afterwards still moves the page", () => {
    const saved = withPieceDesign(old, { template: "novel", changes: {} });
    const { design } = resolveDesign({
      piece: pieceLayer({ ...saved, columns: 3 }),
    });
    expect(design.page.columns).toBe(3);
    expect(design.page.border).toBe("none");
  });
});

describe("what storage brings back", () => {
  test("unknown fields and broken values are left out", () => {
    const livery = cleanLivery({
      house: {
        template: "novel",
        fixed: ["colour", "nonsense"],
        changes: {
          "type.size": 900,
          "type.text": 4,
          "colour.accent": "red",
          "made.up": 1,
        },
      },
      identity: { name: 3, lines: ["12 Mill Lane", 4] },
      designs: [{ id: "a", name: "", changes: { "type.leading": 14 } }],
    });
    expect(livery.house).toEqual({
      template: "novel",
      fixed: ["colour"],
      changes: { "type.size": 24 },
    });
    expect(livery.identity).toEqual({
      name: "",
      author: "",
      lines: ["12 Mill Lane", ""],
    });
    expect(livery.designs[0]).toMatchObject({
      name: "Untitled design",
      changes: { "type.leading": 14 },
    });
  });

  test("nothing stored is an empty livery", () => {
    for (const nothing of [null, undefined, 4, "x"])
      expect(cleanLivery(nothing)).toEqual(emptyLivery());
    expect(pieceDesign({ v: 2, changes: {} })).toBeNull();
    expect(pieceDesign(undefined)).toBeNull();
  });
});

test("a difference applied again gives the same design", () => {
  const novel = findTemplate("novel")!.design;
  const changes = difference(STANDARD, novel);
  expect(resolveDesign({ piece: { changes } }).design).toEqual(settled(novel));
});
