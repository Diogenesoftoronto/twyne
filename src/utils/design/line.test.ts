import { describe, expect, test } from "bun:test";
import { DEFAULT_LAYOUT, type LayoutSettings } from "../../types";
import { pieceLayer, withPieceDesign } from "./layout";
import { lineView, setInPiece, type HandKind, type InHand } from "./line";
import { emptyLivery } from "./livery";
import { settled } from "./model";
import { resolveLook, type Ladder } from "./store";
import { findTemplate } from "./templates";
import { standUpDom } from "./test-dom";

await standUpDom();

const PASSAGES: Partial<Record<HandKind, Partial<InHand>>> = {
  title: {
    whole: "<h1>The Slow Bell</h1><p>It rang at two.</p>",
    brief: "<h1>The Slow Bell</h1>",
  },
  heading: {
    whole: "<h2>Summary</h2><p>It rang at two.</p>",
    brief: "<h2>Summary</h2>",
  },
  paragraph: {
    whole: "<p>It rang at two.</p><p>Nobody came.</p>",
    brief: "<p>It rang at two.</p>",
  },
  diagram: { source: "flowchart LR; a-->b" },
  table: {
    whole:
      "<table><tbody><tr><th>Year</th></tr><tr><td>2024</td></tr></tbody></table>",
  },
};
const hand = (kind: HandKind, over: Partial<InHand> = {}): InHand => ({
  pos: 0,
  kind,
  count: 1,
  chapters: 1,
  whole: "<p>It rang at two.</p>",
  brief: "<p>It rang at two.</p>",
  source: "",
  counters: "",
  byHand: false,
  captioned: true,
  ...PASSAGES[kind],
  ...over,
});
const wearing = (template: string): LayoutSettings =>
  withPieceDesign(DEFAULT_LAYOUT, { template, changes: {} });
const chosen = (options: { chosen: boolean; label: string }[]) =>
  options.filter((option) => option.chosen).map(({ label }) => label);

describe("setting what is in hand", () => {
  test("every kind has its choices in unlike templates, and knows its own", async () => {
    const kinds: HandKind[] = [
      "title",
      "heading",
      "paragraph",
      "words",
      "quote",
      "break",
      "note",
      "table",
      "picture",
      "diagram",
      "chart",
      "code",
    ];
    for (const id of ["standard", "manuscript", "magazine", "report"])
      for (const kind of kinds) {
        const view = await lineView(hand(kind), "f", wearing(id), "essay");
        expect([id, kind, view.groups.length > 0]).toEqual([id, kind, true]);
        for (const group of view.groups) {
          expect(group.options.length).toBeGreaterThan(1);
          // One at the most: two marked choices would say nothing.
          expect([
            id,
            kind,
            group.id,
            chosen(group.options).length <= 1,
          ]).toEqual([id, kind, group.id, true]);
        }
      }
  }, 30_000);

  test("a choice is drawn in the words in hand, each under its own name", async () => {
    const view = await lineView(
      hand("heading"),
      "f",
      wearing("report"),
      "essay",
    );
    const [headings] = view.groups;
    expect(view.name).toBe("Headings");
    for (const option of headings.options) {
      expect(option.html).toContain("Summary");
      expect(view.css).toContain(`[data-set="${option.key}"]`);
    }
    expect(new Set(headings.options.map(({ key }) => key)).size).toBe(
      headings.options.length,
    );
  });

  test("what belongs to the page stays out of the margin", async () => {
    const view = await lineView(hand("title"), "f", wearing("letter"), "essay");
    for (const { html } of view.groups[0].options)
      expect(html.replace(/<[^>]+>/g, "")).toBe("The Slow BellIt rang at two.");
  });

  test("choosing is kept with the piece, and undoing leaves nothing behind", async () => {
    const layout = wearing("report");
    const view = await lineView(hand("heading"), "f", layout, "essay");
    expect(view).toMatchObject({
      level: "template",
      from: "Report",
      asked: true,
    });
    const other = view.groups[0].options.find((option) => !option.chosen)!;
    const after = setInPiece(layout, view.above, other.changes);
    const set = await lineView(hand("heading"), "f", after, "essay");
    expect(set).toMatchObject({ level: "piece", from: "This piece" });
    expect(chosen(set.groups[0].options)).toEqual([other.label]);
    // The way back carries no trace of the choice.
    const was = view.groups[0].options.find((option) => option.chosen)!;
    const back = setInPiece(after, set.above, was.changes);
    expect(pieceLayer(back).changes).toEqual({});
  });

  test("a piece without a design says so until something is set", async () => {
    const view = await lineView(hand("heading"), "f", DEFAULT_LAYOUT, "essay");
    expect(view.asked).toBe(false);
    const layout = setInPiece(
      DEFAULT_LAYOUT,
      view.above,
      view.groups[0].options.at(-1)!.changes,
    );
    expect((await lineView(hand("heading"), "f", layout, "essay")).asked).toBe(
      true,
    );
  });
});

test("a part the House keeps offers what the House set and nothing else", async () => {
  const ladder: Ladder = {
    livery: {
      ...emptyLivery(),
      house: { template: "report", changes: {}, fixed: ["headings"] },
    },
    houseName: "Quay Press",
    collection: null,
    own: [],
    logo: null,
  };
  const look = resolveLook(ladder, wearing("novel"), "essay");
  expect(look.design.headings).toEqual(
    settled(findTemplate("report")!.design).headings,
  );
});
