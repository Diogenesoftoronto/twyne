/** A small manuscript for the tests: enough of a schema to read scenes from. */
import { Schema, type Node as PmNode } from "@tiptap/pm/model";

const schema = new Schema({
  nodes: {
    doc: { content: "block+" },
    paragraph: { group: "block", content: "text*" },
    heading: { group: "block", content: "text*" },
    sceneBreak: { group: "block" },
    text: {},
  },
});

/** `# Title` is a heading and `***` a scene break; the rest are paragraphs. */
export function manuscript(...blocks: string[]): PmNode {
  return schema.node(
    "doc",
    null,
    blocks.map((text) =>
      text === "***"
        ? schema.node("sceneBreak")
        : text.startsWith("# ")
          ? schema.node("heading", null, schema.text(text.slice(2)))
          : schema.node("paragraph", null, text ? schema.text(text) : []),
    ),
  );
}
