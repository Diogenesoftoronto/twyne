/** A manuscript for the copy desk's tests: the kinds of block it tells apart. */
import { Schema, type Node as PmNode } from "@tiptap/pm/model";

const line = { group: "block", content: "inline*", marks: "_" };
const atom = { group: "inline", inline: true, atom: true };

export const schema = new Schema({
  nodes: {
    doc: { content: "block+" },
    text: { group: "inline" },
    hardBreak: { group: "inline", inline: true },
    endnote: atom,
    inlineMath: atom,
    paragraph: line,
    heading: line,
    subtitle: line,
    blockquote: { group: "block", content: "block+" },
    bulletList: { group: "block", content: "listItem+" },
    listItem: { content: "paragraph block*" },
    codeBlock: { group: "block", content: "text*", code: true },
    horizontalRule: { group: "block" },
  },
  marks: { bold: {}, code: {}, suggestion: {} },
});
const { nodes, marks } = schema;

type Part = string | PmNode;
const inline = (parts: Part[]) =>
  parts.map((part) => (typeof part === "string" ? schema.text(part) : part));

export const p = (...parts: Part[]) =>
  nodes.paragraph.create(null, inline(parts));
export const heading = (text: string) =>
  nodes.heading.create(null, schema.text(text));
export const quote = (...blocks: PmNode[]) =>
  nodes.blockquote.create(null, blocks);
export const list = (...items: string[]) =>
  nodes.bulletList.create(
    null,
    items.map((item) => nodes.listItem.create(null, p(item))),
  );
export const code = (text: string) =>
  nodes.codeBlock.create(null, schema.text(text));
export const marked = (mark: keyof typeof marks, text: string) =>
  schema.text(text, [marks[mark].create()]);
export const br = () => nodes.hardBreak.create();
export const math = () => nodes.inlineMath.create();
export const endnote = () => nodes.endnote.create();
export const rule = () => nodes.horizontalRule.create();
export const doc = (...blocks: PmNode[]) => nodes.doc.create(null, blocks);
