import { describe, expect, test } from "bun:test";
import { settled } from "../../utils/design/model";
import { findTemplate } from "../../utils/design/templates";
import { pageWith, partAt } from "./place";

const novel = settled(findTemplate("novel")!.design);
const { width, height, inside, outside, top } = novel.page;
const page = (index: number) => ({ index, width, height });
const mark = (kind: string, page: number, y: number, x = inside) => ({
  kind,
  page,
  x,
  y,
});
const marks = [
  mark("title", 1, top + 40),
  mark("paragraph", 1, top + 90),
  mark("heading", 2, top + 20, outside),
  mark("table", 2, top + 200, outside),
];
const middle = width / 2;

describe("pressing a place on a page", () => {
  test("opens the drawer that sets what stands there", () => {
    expect(partAt(novel, marks, page(0), middle, top + 45)).toBe("opening");
    expect(partAt(novel, marks, page(0), middle, top + 160)).toBe("type");
    expect(partAt(novel, marks, page(1), middle, top + 25)).toBe("headings");
    expect(partAt(novel, marks, page(1), middle, top + 260)).toBe("figures");
  });

  test("a page starts with what the page before it left open", () => {
    expect(partAt(novel, marks, page(1), middle, top + 2)).toBe("type");
    expect(partAt(novel, marks, page(2), middle, top + 90)).toBe("figures");
  });

  test("the margins are the page's, and what stands in them the furniture's", () => {
    expect(partAt(novel, marks, page(0), middle, 20)).toBe("furniture");
    expect(partAt(novel, marks, page(0), 8, top + 90)).toBe("page");
    // The wide margin of a facing page is on the other side.
    const wide = Math.max(inside, outside) - 6;
    const narrow = Math.min(inside, outside);
    if (wide > narrow) {
      const [left, right] = inside > outside ? [0, 1] : [1, 0];
      expect(partAt(novel, marks, page(left), wide, top + 90)).toBe("page");
      expect(partAt(novel, marks, page(right), wide, top + 90)).not.toBe(
        "page",
      );
    }
  });

  test("a drawer knows the first page that shows its work", () => {
    expect(pageWith(marks, "figures")).toBe(1);
    expect(pageWith(marks, "breaks")).toBeNull();
  });
});
