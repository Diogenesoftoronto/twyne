import { expect, test } from "bun:test";
import type { OwnFace } from "./faces";
import { facesToInstall, keptOffline, leftBehind } from "./left-behind";
import { withPieceDesign } from "./layout";
import { settled, withChanges, type Changes } from "./model";
import { findTemplate } from "./templates";
import { DEFAULT_LAYOUT } from "../../types";

const design = (template: string, changes: Changes = {}) =>
  settled(withChanges(findTemplate(template)!.design, changes));
const quay = {
  own: true,
  id: "own-quay",
  label: "Quay Sans",
  family: "Quay Sans",
  kind: "sans",
  files: [],
  data: {},
  fallback: "sans-serif",
} as unknown as OwnFace;

test("Word is only said to need the typefaces it cannot find in the file", () => {
  expect(facesToInstall(design("manuscript"))).toEqual([]);
  expect(facesToInstall(design("novel"))).toEqual(["EB Garamond"]);
});

test("a House typeface stays here, and the page says what it wears instead", () => {
  const print = {
    design: design("novel", { "type.display": "own-quay" }),
    own: [quay],
    words: {},
  };
  expect(keptOffline(print)).toMatch(
    /^Quay Sans stays on this device\. The page uses .+\.$/,
  );
  expect(keptOffline({ design: design("novel"), words: {} })).toBe("");
});

test("an address that the design would print is said to stay off the page", () => {
  const words = { lines: ["12 Harbour Row"] };
  expect(keptOffline({ design: design("manuscript"), words })).toBe(
    "Your address stays off the page.",
  );
  // A novel prints none, so there is nothing to say.
  expect(keptOffline({ design: design("novel"), words })).toBe("");
});

test("a piece nobody designed loses nothing", async () => {
  expect(await leftBehind(null, DEFAULT_LAYOUT)).toBeNull();
  const layout = withPieceDesign(DEFAULT_LAYOUT, {
    template: "novel",
    changes: {},
  });
  expect(await leftBehind(null, layout)).toMatchObject({
    docx: "The reader needs EB Garamond on their computer.",
    words: "Words only. The design stays here.",
  });
});
