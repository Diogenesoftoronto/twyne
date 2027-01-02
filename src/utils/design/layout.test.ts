import { describe, expect, test } from "bun:test";
import { DEFAULT_LAYOUT, type LayoutSettings } from "../../types";
import {
  changeDrawn,
  isAsked,
  layoutChanges,
  pieceLayer,
  screenLayout,
  withPieceDesign,
} from "./layout";
import { resolveDesign } from "./livery";
import { lookOf } from "./payload";

const paged: LayoutSettings = { ...DEFAULT_LAYOUT, pagination: "paginated" };
const drawnOf = (layout: LayoutSettings) =>
  screenLayout(layout, lookOf({ layout, kit: "essay" }).design);

describe("page settings from before there were designs", () => {
  test("an untouched folio asks for nothing", () => {
    expect(pieceLayer(DEFAULT_LAYOUT)).toEqual({ changes: {} });
    expect(isAsked(lookOf({ layout: DEFAULT_LAYOUT, kit: "essay" }))).toBe(
      false,
    );
  });

  test("changed ones are read as a design and still ask for none", () => {
    const layout: LayoutSettings = {
      ...DEFAULT_LAYOUT,
      orientation: "landscape",
      columns: 2,
      marginLeft: 5,
    };
    expect(layoutChanges(layout)).toEqual({
      "page.turned": true,
      "page.columns": 2,
      "page.inside": 60,
    });
    const look = lookOf({ layout, kit: "essay" });
    expect(look.design.page).toMatchObject({
      turned: true,
      columns: 2,
      inside: 60,
    });
    expect(isAsked(look)).toBe(false);
  });

  test("one that another app moves later still reaches the design", () => {
    const layout = withPieceDesign(
      { ...DEFAULT_LAYOUT, marginLeft: 5 },
      { template: "novel", changes: { "page.top": 80 } },
    );
    // Saved with the design, so it says nothing against the template.
    expect(pieceLayer(layout).changes).toEqual({ "page.top": 80 });
    expect(pieceLayer({ ...layout, columns: 2 }).changes).toEqual({
      "page.top": 80,
      "page.columns": 2,
    });
    // Moved back to the standard page, which the template does not have.
    expect(pieceLayer({ ...layout, marginLeft: 2 }).changes).toEqual({
      "page.top": 80,
      "page.inside": 36,
    });
  });
});

describe("the sheet in the Write view", () => {
  const novel = withPieceDesign(paged, { template: "novel", changes: {} });

  test("pages take the design's paper and margins, a scroll keeps its own", () => {
    const { page } = lookOf({ layout: novel, kit: "essay" }).design;
    const drawn = drawnOf(novel);
    expect(drawn.trim).toEqual({ w: page.width / 72, h: page.height / 72 });
    expect(drawn.marginLeft).toBeCloseTo(page.inside / 12, 5);
    const scroll = drawnOf({ ...novel, pagination: "continuous" });
    expect(scroll.marginLeft).toBe(DEFAULT_LAYOUT.marginLeft);
  });

  test("office paper goes by its name", () => {
    const letter = drawnOf(
      withPieceDesign(paged, { template: "manuscript", changes: {} }),
    );
    expect(letter).toMatchObject({ paper: "letter", trim: undefined });
  });

  test("a margin drawn on the ruler becomes the design's", () => {
    const drawn = drawnOf(novel);
    const next = changeDrawn(novel, drawn, { ...drawn, marginLeft: 6 });
    expect(pieceLayer(next).changes).toEqual({ "page.inside": 72 });
    expect(drawnOf(next).marginLeft).toBe(6);
    // The other margins stay the template's, not the numbers of the moment.
    expect(drawnOf(next).marginTop).toBeCloseTo(drawn.marginTop!, 5);
  });

  test("the gutter of a scroll is no margin of a page", () => {
    const scroll: LayoutSettings = { ...novel, pagination: "continuous" };
    const drawn = drawnOf(scroll);
    const next = changeDrawn(scroll, drawn, { ...drawn, marginLeft: 6 });
    expect(next.marginLeft).toBe(6);
    expect(lookOf({ layout: next, kit: "essay" }).design.page.inside).toBe(
      lookOf({ layout: scroll, kit: "essay" }).design.page.inside,
    );
  });

  test("a book's page can be left for a sheet of office paper", () => {
    const drawn = drawnOf(novel);
    const next = changeDrawn(novel, drawn, {
      ...drawn,
      trim: undefined,
      paper: "a4",
    });
    expect(lookOf({ layout: next, kit: "essay" }).design.page).toMatchObject({
      trim: "a4",
    });
    expect(next.trim).toBeUndefined();
  });

  test("what no design decides stays a setting of the folio", () => {
    const drawn = drawnOf(DEFAULT_LAYOUT);
    const next = changeDrawn(DEFAULT_LAYOUT, drawn, {
      ...drawn,
      showMarginGuides: true,
    });
    expect(next.showMarginGuides).toBe(true);
    expect(next.design).toBeUndefined();
  });
});

test("a design from the House is asked for, though the piece says nothing", () => {
  expect(
    isAsked(
      resolveDesign({
        kit: "essay",
        house: { template: "report", changes: {}, fixed: [] },
        piece: pieceLayer(DEFAULT_LAYOUT),
      }),
    ),
  ).toBe(true);
});
