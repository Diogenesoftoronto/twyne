/** What the writer has in hand: the heading, figure or passage at the cursor. */
import { DOMSerializer, type Node } from "@tiptap/pm/model";
import { NodeSelection, type EditorState } from "@tiptap/pm/state";
import type { HandKind, InHand } from "../../utils/design/line";

const KIND_OF: Readonly<Record<string, HandKind>> = {
  paragraph: "paragraph",
  subtitle: "title",
  kicker: "title",
  standfirst: "title",
  epigraph: "title",
  abstract: "title",
  characterCue: "words",
  stageDirection: "words",
  blockquote: "quote",
  sceneBreak: "break",
  endnote: "note",
  table: "table",
  image: "picture",
  mermaidDiagram: "diagram",
  codeBlock: "code",
};
const CHART = /^\s*(pie|xychart|quadrantChart|gantt)/m;

function kindOf(node: Node): HandKind | null {
  if (node.type.name === "heading")
    return node.attrs.level === 1 ? "title" : "heading";
  if (node.type.name === "mermaidDiagram")
    return CHART.test(node.attrs.source) ? "chart" : "diagram";
  return KIND_OF[node.type.name] ?? null;
}

const FIGURES: readonly HandKind[] = ["diagram", "chart"];
/** Kinds that one decision of the design sets together. */
const alike = (a: HandKind | null, b: HandKind) =>
  a === b || (a !== null && FIGURES.includes(a) && FIGURES.includes(b));

function find(
  state: EditorState,
): { node: Node; pos: number; kind: HandKind } | null {
  const { selection } = state;
  if (selection instanceof NodeSelection) {
    const kind = kindOf(selection.node);
    if (kind) return { node: selection.node, pos: selection.from, kind };
  }
  const { $from } = selection;
  let found: { node: Node; pos: number; kind: HandKind } | null = null;
  for (let depth = $from.depth; depth > 0; depth--) {
    const node = $from.node(depth);
    const kind = kindOf(node);
    // A paragraph inside a table or a quotation is set as part of it.
    if (kind && (!found || found.kind === "paragraph"))
      found = { node, pos: $from.before(depth), kind };
  }
  return found;
}

/** The first words of an element, its own marks and all. */
function cut(element: Element, count: number): Element {
  let left = count;
  let last: Text | null = null;
  const walk = (node: ChildNode) => {
    if (node.nodeType === 3) {
      const text = node as Text;
      if (left <= 0) return text.remove();
      const words = text.data.match(/\S+/g)?.length ?? 0;
      if (words > left)
        text.data = text.data.match(new RegExp(`^(\\s*\\S+){${left}}`))![0];
      if (words >= left && words) last = text;
      left -= words;
      return;
    }
    const inner = node as Element;
    if (left <= 0 || inner.matches?.("sup, img")) return inner.remove();
    for (const child of Array.from(inner.childNodes)) walk(child);
  };
  const all = element.textContent?.match(/\S+/g)?.length ?? 0;
  for (const child of Array.from(element.childNodes)) walk(child);
  if (all > count && last)
    (last as Text).data = `${(last as Text).data.replace(/[\s,;:.–-]+$/, "")}…`;
  return element;
}

/** Headings, tables and figures counted the way a stylesheet counts them. */
function countersBefore(doc: Node, pos: number): string {
  const levels = [0, 0, 0, 0, 0, 0];
  let [tables, figures] = [0, 0];
  doc.descendants((node, at) => {
    if (at >= pos) return false;
    const { name } = node.type;
    if (name === "heading") {
      levels[node.attrs.level - 1] += 1;
      levels.fill(0, node.attrs.level);
    } else if (name === "table") tables += node.attrs.tableCaption ? 1 : 0;
    else if (name === "image") figures += node.attrs.caption ? 1 : 0;
    return true;
  });
  return [
    `twyne-chapter ${levels[0]}`,
    `twyne-table ${tables}`,
    `twyne-figure ${figures}`,
    ...levels.map((count, at) => `twyne-h${at + 1} ${count}`),
  ].join(" ");
}

export function inHand(state: EditorState): InHand | null {
  const found = find(state);
  if (!found) return null;
  const { doc, schema } = state;
  const { node, pos, kind } = found;
  const write = DOMSerializer.fromSchema(schema);
  const html = (from: Node) => {
    const element = write.serializeNode(from) as Element;
    for (const extra of element.querySelectorAll?.("[id]") ?? [])
      extra.removeAttribute("id");
    return element;
  };

  let count = 0;
  let chapters = 0;
  const blocks: { node: Node; at: number }[] = [];
  doc.forEach((block, at) => blocks.push({ node: block, at }));
  doc.descendants((one) => {
    if (one.type.name === "heading" && one.attrs.level === 1) chapters += 1;
    if (kind === "title" ? false : alike(kindOf(one), kind)) count += 1;
  });
  const index = blocks.filter(({ at }) => at <= pos).length - 1;
  const paragraph = (from: number, by: 1 | -1, words: number) => {
    for (let at = from + by; blocks[at]; at += by) {
      const { node: block } = blocks[at];
      if (block.type.name === "paragraph" && block.textContent.trim())
        return cut(html(block), words).outerHTML;
    }
    return "";
  };
  const next = (words: number) => paragraph(index, 1, words);

  let whole = "";
  let brief = "";
  switch (kind) {
    case "title": {
      // The words around a title are set together with it.
      const ofTitle = (at: number) =>
        blocks[at] !== undefined && kindOf(blocks[at].node) === "title";
      let [first, last] = [index, index];
      while (ofTitle(first - 1)) first -= 1;
      while (ofTitle(last + 1)) last += 1;
      const run = blocks.slice(first, last + 1);
      const title =
        node.type.name === "heading"
          ? blocks[index]
          : run.find(({ node: block }) => block.type.name === "heading");
      whole =
        run
          .filter(
            (one) =>
              one === title ||
              one.at === pos ||
              one.node.type.name === "kicker",
          )
          .map(({ node: block }) => cut(html(block), 9).outerHTML)
          .join("") + paragraph(last, 1, 24);
      brief = title ? cut(html(title.node), 9).outerHTML : "";
      count = chapters;
      break;
    }
    case "heading":
      brief = cut(html(node), 8).outerHTML;
      whole = brief + next(9);
      break;
    case "paragraph":
    case "words": {
      brief = cut(html(node), 9).outerHTML;
      const other = next(14) || paragraph(index, -1, 14);
      whole = cut(html(node), 12).outerHTML + other;
      break;
    }
    case "quote":
      whole = paragraph(index, -1, 9) + cut(html(node), 14).outerHTML;
      break;
    case "break":
      brief = html(node).outerHTML;
      break;
    case "table": {
      const table = html(node);
      const own = table.matches("table") ? table : table.querySelector("table");
      if (!own) break;
      own.removeAttribute("data-table-style");
      own.removeAttribute("style");
      own.querySelectorAll("colgroup").forEach((group) => group.remove());
      const rows = Array.from(own.querySelectorAll("tr"));
      rows.slice(4).forEach((row) => row.remove());
      for (const row of rows)
        Array.from(row.children).forEach((cell, at) => {
          if (at > 2) cell.remove();
          else {
            cell.removeAttribute("colwidth");
            cell.removeAttribute("style");
            cut(cell, 4);
          }
        });
      own.querySelector("caption")?.remove();
      whole = own.outerHTML;
      if (node.attrs.tableCaption) {
        rows.slice(1).forEach((row) => row.remove());
        const caption = own.ownerDocument.createElement("caption");
        caption.textContent = node.attrs.tableCaption;
        own.prepend(cut(caption, 9));
        brief = own.outerHTML;
      }
      break;
    }
    case "picture": {
      const figure = html(node);
      figure.removeAttribute("style");
      const image = figure.querySelector("img");
      image?.removeAttribute("style");
      let caption = figure.querySelector("figcaption");
      if (!caption?.textContent?.trim()) {
        caption ??= figure.ownerDocument.createElement("figcaption");
        caption.textContent = node.attrs.alt || "The words under a picture";
        figure.append(caption);
      }
      cut(caption, 12);
      whole = figure.outerHTML;
      if (image) image.remove();
      brief = figure.outerHTML;
      break;
    }
    case "code": {
      const code = html(node);
      const text = code.querySelector("code") ?? code;
      const lines = (text.textContent ?? "").split("\n");
      text.textContent = lines.slice(0, 3).join("\n");
      whole = code.outerHTML;
      text.textContent = lines.find((line) => line.trim())?.trim() ?? "";
      brief = code.outerHTML;
      break;
    }
  }
  return {
    pos,
    kind,
    count,
    chapters,
    whole,
    brief,
    source: FIGURES.includes(kind) ? node.attrs.source : "",
    counters: countersBefore(doc, pos),
    byHand: kind === "table" && Boolean(node.attrs.tableStyle),
    captioned:
      kind === "picture"
        ? Boolean(node.attrs.caption)
        : kind === "table"
          ? Boolean(node.attrs.tableCaption)
          : true,
  };
}
