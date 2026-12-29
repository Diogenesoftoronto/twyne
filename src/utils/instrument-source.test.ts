import { describe, expect, test } from "bun:test";
import { Schema } from "@tiptap/pm/model";
import { instrumentRoomAnchorMatches } from "./instrument-source";
const schema = new Schema({
  nodes: {
    doc: { content: "block+" },
    paragraph: { group: "block", content: "inline*" },
    text: { group: "inline" },
    atom: { group: "inline", inline: true, atom: true },
  },
  marks: { em: {} },
});
const p = (text: string) =>
  schema.nodes.paragraph.create(null, schema.text(text));
describe("instrument source positions", () => {
  test("room invitations require the owned folio and every exact related span", () => {
    const first = "Mara waited.";
    const second = "The river rose.";
    const doc = schema.nodes.doc.create(null, [p(first), p(second)]);
    const from = first.length + 3;
    const anchor = {
      folioId: "folio",
      from: 1,
      to: first.length + 1,
      text: first,
      related: [{ from, to: from + second.length, text: second }],
    };
    expect(instrumentRoomAnchorMatches(doc, "folio", anchor)).toBe(true);
    expect(instrumentRoomAnchorMatches(doc, "other", anchor)).toBe(false);
    expect(
      instrumentRoomAnchorMatches(
        schema.nodes.doc.create(null, [p(first), p("The river fell.")]),
        "folio",
        anchor,
      ),
    ).toBe(false);
    expect(
      instrumentRoomAnchorMatches(doc, "folio", {
        ...anchor,
        to: doc.content.size + 1,
      }),
    ).toBe(false);
  });
});
