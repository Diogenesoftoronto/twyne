/**
 * The web editor's documents as outlines, shared by the recorders in this
 * folder. A case marks its caret with ¦, or its selection with ‹ (anchor) and
 * › (head).
 */
import { Editor } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { NodeSelection, Selection, TextSelection } from "@tiptap/pm/state";
import { CellSelection } from "@tiptap/pm/tables";
import {
  createLateBindings,
  manuscriptEditorOptions,
} from "../../../../src/components/editor/manuscript-editor";

const MARKS: Record<string, string> = {
  bold: "b",
  italic: "i",
  code: "c",
  strike: "s",
  highlight: "h",
};

let detailed = false;
/** Tell heads from other cells, with spans, widths and formats. */
export function inDetail() {
  detailed = true;
}

function details(attrs: Record<string, unknown>, names: Record<string, string>): string {
  const own = Object.entries(names)
    .filter(([name]) => attrs[name] !== null && attrs[name] !== undefined && attrs[name] !== "")
    .map(([name, short]) => `${short}=${Array.isArray(attrs[name]) ? (attrs[name] as number[]).join("|") : attrs[name]}`);
  const { colspan, rowspan } = attrs as { colspan?: number; rowspan?: number };
  if ((colspan ?? 1) > 1 || (rowspan ?? 1) > 1) own.unshift(`${colspan}x${rowspan}`);
  return own.length > 0 ? `{${own.join(",")}}` : "";
}

const TABLE = { tableWidth: "w", tableAlignment: "a", tableStyle: "s", tableCaption: "c" };
const CELL = {
  colwidth: "w",
  backgroundColor: "bg",
  align: "h",
  verticalAlign: "v",
  borderColor: "bc",
  borderStyle: "bs",
  borderWidth: "bw",
  cellStylePreset: "p",
};

export function outline(node: ProseMirrorNode): string {
  const kids = () => {
    const parts: string[] = [];
    node.forEach((child) => parts.push(outline(child)));
    return parts.join(" ");
  };
  const words = () => {
    let text = "";
    node.forEach((child) => {
      const marks = child.marks
        // A style without anything in it changes nothing.
        .filter((mark) => mark.type.name !== "textStyle" || Object.values(mark.attrs).some(Boolean))
        .map((mark) =>
          mark.type.name === "link" ? `link(${mark.attrs.href})` : (MARKS[mark.type.name] ?? mark.type.name),
        )
        .sort();
      const own = child.isText ? child.text! : `{${child.type.name}}`;
      text += marks.length > 0 ? `[${marks.join("+")}:${own}]` : own;
    });
    return JSON.stringify(text);
  };
  switch (node.type.name) {
    case "doc":
      return kids();
    case "paragraph": {
      const indent = Number(node.attrs.indent) || 0;
      const align = node.attrs.textAlign ? `@${node.attrs.textAlign}` : "";
      return `p${indent > 0 ? `+${indent}` : ""}${align}${words()}`;
    }
    case "heading":
      return `h${node.attrs.level}${node.attrs.textAlign ? `@${node.attrs.textAlign}` : ""}${words()}`;
    case "codeBlock":
      return `pre${words()}`;
    case "bulletList":
      return `ul(${kids()})`;
    case "orderedList":
      return `ol(${kids()})`;
    case "taskList":
      return `tasks(${kids()})`;
    case "listItem":
      return `li(${kids()})`;
    case "taskItem":
      return `li${node.attrs.checked ? "[x]" : "[ ]"}(${kids()})`;
    case "blockquote":
      return `quote(${kids()})`;
    case "table":
      return `table${detailed ? details(node.attrs, TABLE) : ""}(${kids()})`;
    case "tableRow":
      return `row(${kids()})`;
    case "tableCell":
    case "tableHeader":
      if (detailed) return `${node.type.name === "tableCell" ? "td" : "th"}${details(node.attrs, CELL)}(${kids()})`;
      return `cell(${kids()})`;
    case "horizontalRule":
      return "hr";
    default:
      return `${node.type.name}(${kids()})`;
  }
}

function markers(doc: ProseMirrorNode): Record<string, number> {
  const found: Record<string, number> = {};
  doc.descendants((node, pos) => {
    if (!node.isText) return;
    for (const marker of ["¦", "‹", "›"]) {
      const at = node.text!.indexOf(marker);
      if (at >= 0) found[marker] = pos + at;
    }
  });
  return found;
}

export function press(editor: Editor, key: string, shiftKey = false) {
  const event = new window.KeyboardEvent("keydown", { key, shiftKey, bubbles: true, cancelable: true });
  return Boolean(editor.view.someProp("handleKeyDown", (handle) => handle(editor.view, event)));
}

/** The web editor with a marked document open and its caret or selection set. */
export function opened(host: HTMLElement, content: string): Editor {
  const { bindings } = createLateBindings();
  const options = manuscriptEditorOptions(bindings, "off" as never);
  const mount = () => host.appendChild(document.createElement("div"));
  const editor = new Editor({ ...options, element: mount(), content });
  const found = markers(editor.state.doc);
  const anchor = found["¦"] ?? found["‹"]!;
  const head = found["¦"] ?? found["›"]!;
  // Markers leave without a step the editor's own rules would answer.
  const { tr } = editor.state;
  for (const position of [...new Set([anchor, head])].sort((a, b) => b - a)) tr.delete(position, position + 1);
  const json = tr.doc.toJSON();
  editor.destroy();
  const clean = new Editor({ ...options, element: mount(), content: json });
  const shift = (position: number, other: number) => position - (other < position ? 1 : 0);
  clean.view.dispatch(
    clean.state.tr.setSelection(
      TextSelection.create(clean.state.doc, shift(anchor, head), shift(head, anchor)),
    ),
  );
  return clean;
}

/** The document with its caret, selection or selected object shown in place. */
export function shown(editor: Editor): string {
  const { selection } = editor.state;
  if (selection instanceof NodeSelection) {
    return `${outline(editor.state.doc)} selected:${selection.node.type.name}`;
  }
  const show = editor.state.tr;
  let ends: Array<[number, string]> = selection.empty
    ? [[selection.from, "¦"]]
    : [
        [selection.anchor, "‹"],
        [selection.head, "›"],
      ];
  if (selection instanceof CellSelection) {
    // Chosen cells: from the first word of one to the last word of the other.
    const { $anchorCell, $headCell } = selection;
    const { doc } = editor.state;
    const first = doc.resolve($anchorCell.pos + 1);
    const last = doc.resolve($headCell.pos + $headCell.nodeAfter!.nodeSize - 1);
    ends = [
      [Selection.findFrom(first, 1, true)!.from, "‹"],
      [Selection.findFrom(last, -1, true)!.to, "›"],
    ];
  }
  for (const [position, mark] of ends.sort((a, b) => b[0] - a[0])) {
    show.insert(position, editor.schema.text(mark));
  }
  return outline(show.doc);
}
