import { expect, test } from "bun:test";
import { DEFAULT_LAYOUT, type LayoutSettings } from "../../types";
import { chooseDesign, designChoices } from "./choose";
import { pieceLayer, withPieceDesign } from "./layout";
import { pieceDesign } from "./livery";
import { TEMPLATES } from "./templates";

const wearing = (template: string, changes = {}): LayoutSettings =>
  withPieceDesign(DEFAULT_LAYOUT, { template, changes });
const now = async (layout: LayoutSettings, folio = "f") => {
  const { value, designs } = await designChoices(folio, layout, "essay");
  return [value, designs.find((one) => one.value === value)?.label];
};

test("the design beside the line names what the piece wears", async () => {
  expect(await now(DEFAULT_LAYOUT)).toEqual(["above", "Twyne standard"]);
  expect(await now(wearing("report"))).toEqual(["template:report", "Report"]);
  // Paper and margins a folio always had are no design of its own.
  expect(await now({ ...DEFAULT_LAYOUT, columns: 2 })).toEqual([
    "above",
    "Twyne standard",
  ]);
});

test("every visible template can be chosen, and the hidden ones are not shown", async () => {
  const { designs } = await designChoices("f", DEFAULT_LAYOUT, "essay");
  const values = designs.map(({ value }) => value);
  for (const { id, hidden } of TEMPLATES)
    if (id !== "standard")
      expect([id, values.includes(`template:${id}`)]).toEqual([id, !hidden]);
  for (const value of values)
    expect(
      await now(await chooseDesign("f", DEFAULT_LAYOUT, "essay", value)),
    ).toEqual([value, designs.find((one) => one.value === value)!.label]);
});

test("a look made by hand is still there after trying another", async () => {
  const mine = wearing("report", { "colour.accent": "#a11d21" });
  const [value, label] = await now(mine, "by-hand");
  expect(label).toBe("Report, changed here");
  const novel = await chooseDesign("by-hand", mine, "essay", "template:novel");
  expect(await now(novel, "by-hand")).toEqual(["template:novel", "Novel"]);
  const back = await chooseDesign("by-hand", novel, "essay", value!);
  expect(pieceLayer(back)).toMatchObject({
    template: "report",
    changes: { "colour.accent": "#a11d21" },
  });
});

test("another design keeps the words the writer gave the cover", async () => {
  const layout = withPieceDesign(DEFAULT_LAYOUT, {
    template: "novel",
    changes: {},
    words: { author: "Marian Vale" },
    cover: { blurb: "A clock that nobody mended." },
  });
  for (const value of ["template:poetry", "above"])
    expect(
      pieceDesign((await chooseDesign("f", layout, "essay", value)).design),
    ).toMatchObject({
      words: { author: "Marian Vale" },
      cover: { blurb: "A clock that nobody mended." },
    });
});
