import { typstString } from "./string";
import { typstCodeMatches } from "./syntax";
import { parseLineRanges } from "../code-lines";
import {
  EPIGRAPH_FUNCTION,
  ROLE_BY_FUNCTION,
  SCENE_BREAK_FUNCTION,
  SCENE_BREAK_STYLES,
} from "./roles";

/** A bounded, non-evaluating bridge. Unknown syntax is an editable opaque atom. */
const MAX_SOURCE = 5_000_000;
const MAX_DEPTH = 128;
const START = "// twyne-document:1";
const END = "// twyne-document:body";
const allowedTags = new Set(
  "p h1 h2 h3 h4 h5 h6 strong b em i u s del strike sup sub span a code pre blockquote ul ol li table thead tbody tfoot tr td th caption figure figcaption img div br hr mark".split(
    " ",
  ),
);
const voidTags = new Set(["img", "br", "hr"]);
const blockTags = new Set(
  "p h1 h2 h3 h4 h5 h6 pre blockquote ul ol li table thead tbody tfoot tr td th caption figure figcaption div hr".split(
    " ",
  ),
);
const escapeHtml = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/**
 * Older drafts persisted this whole helper library at the top of the author's
 * file. It is kept byte-for-byte so those drafts can be recognised and migrated.
 */
export const TYPST_DOCUMENT_PREAMBLE = `${START}
#let twyne-image(source, width: 100%, alt: "") = image(source, width: width, alt: alt)
#let twyne-math(source, block: false) = raw(source, block: block)
#let twyne-mermaid(source) = raw(source, block: true)
#let twyne-number(value, fallback: 0) = {
  if type(value) == str and value.match(regex("^-?[0-9]+([.][0-9]+)?$")) != none { float(value) } else { fallback }
}
#let twyne-length(value, fallback: 0pt) = {
  let m = value.match(regex("^([0-9]+([.][0-9]+)?)(pt|px|em|rem|%)$"))
  if m == none { fallback } else {
    let n = float(m.captures.at(0))
    let unit = m.captures.at(2)
    if unit == "pt" { n * 1pt } else if unit == "px" { n * 0.75pt } else if unit == "%" { n * 1% } else if unit == "rem" { n * 12pt } else { n * 1em }
  }
}
#let twyne-color(value, fallback: none) = {
  if value.match(regex("^#[0-9a-fA-F]{3}([0-9a-fA-F]{3})?([0-9a-fA-F]{2})?$")) != none { rgb(value) }
  else if value.starts-with("rgb(") or value.starts-with("rgba(") {
    let values = value.split("(").last().trim(")").split(",").map(x => twyne-number(x.trim()))
    if values.len() >= 3 { rgb(int(values.at(0)), int(values.at(1)), int(values.at(2))) } else { fallback }
  } else { fallback }
}
#let twyne-endnotes = state("twyne-endnotes", ())
#show: body => {
  body
  context {
    let notes = twyne-endnotes.final()
    if notes.len() > 0 { heading(level: 2, [Notes]); enum(..notes) }
  }
}
#let twyne-node(tag, attributes, body) = {
  let a = json.decode(attributes)
  let kind = a.at("data-type", default: "")
  let styles = (:)
  for rule in a.at("style", default: "").split(";") {
    let parts = rule.split(":")
    if parts.len() == 2 { styles.insert(parts.at(0).trim(), parts.at(1).trim()) }
  }
  let alignment = a.at("data-image-align", default: a.at("data-table-alignment", default: styles.at("text-align", default: "")))
  let result = if kind == "page-break" { pagebreak() }
  else if kind == "footnote" { footnote(a.at("data-endnote-text", default: "")) }
  else if kind == "endnote" {
    twyne-endnotes.update(notes => notes + (a.at("data-endnote-text", default: ""),))
    context super(str(twyne-endnotes.get().len()))
  }
  else if tag == "strong" or tag == "b" { strong(body) }
  else if tag == "em" or tag == "i" { emph(body) }
  else if tag == "u" { underline(body) }
  else if tag == "s" or tag == "del" or tag == "strike" { strike(body) }
  else if tag == "sup" { super(body) }
  else if tag == "sub" { sub(body) }
  else if tag == "mark" { highlight(body) }
  else if tag == "a" { link(a.at("href", default: ""), body) }
  else if tag == "br" { linebreak() }
  else if tag == "hr" { line(length: 100%) }
  else if tag == "img" { body }
  else if tag == "h1" { heading(level: 1, body) }
  else if tag == "h2" { heading(level: 2, body) }
  else if tag == "h3" { heading(level: 3, body) }
  else if tag == "h4" { heading(level: 4, body) }
  else if tag == "h5" { heading(level: 5, body) }
  else if tag == "h6" { heading(level: 6, body) }
  else if tag == "blockquote" { quote(block: true, body) }
  else if tag == "pre" { block(fill: luma(96%), inset: 8pt, text(font: "DejaVu Sans Mono", body)) }
  else if tag == "code" { text(font: "DejaVu Sans Mono", body) }
  else if tag == "li" { list.item(if kind == "taskItem" { text(if a.at("data-checked", default: "false") == "true" { "[x] " } else { "[ ] " }) + body } else { body }) }
  else if tag == "ul" { list(marker: if kind == "taskList" { [] } else { [•] }, ..if body.has("children") { body.children } else { (body,) }) }
  else if tag == "ol" { enum(start: int(calc.clamp(calc.round(twyne-number(a.at("start", default: "1"), fallback: 1)), 1, 1000000)), ..if body.has("children") { body.children.map(item => item.body) } else { (body.body,) }) }
  else if tag == "td" or tag == "th" {
    let horizontal = a.at("data-cell-horizontal-alignment", default: styles.at("text-align", default: "left"))
    let vertical = a.at("data-cell-vertical-alignment", default: "top")
    let cell-align = (if horizontal == "center" { center } else if horizontal == "right" { right } else { left }) + (if vertical == "middle" { horizon } else if vertical == "bottom" { bottom } else { top })
    let border-style = a.at("data-cell-border-style", default: "solid")
    let border = if border-style == "none" { none } else {
      (paint: twyne-color(a.at("data-cell-border-color", default: ""), fallback: luma(75%)), thickness: twyne-number(a.at("data-cell-border-width", default: "0.67")) * 0.75pt, dash: if border-style == "dashed" { "dashed" } else if border-style == "dotted" { "dotted" } else { "solid" })
    }
    grid.cell(colspan: int(a.at("colspan", default: "1")), rowspan: int(a.at("rowspan", default: "1")), align: cell-align, fill: twyne-color(a.at("data-cell-background", default: styles.at("background-color", default: ""))), stroke: border, if tag == "th" { strong(body) } else { body })
  }
  else if tag == "table" {
    let cells = if body.has("children") { body.children } else { (body,) }
    let widths = a.at("data-twyne-column-widths", default: "")
    let columns = if widths == "" { int(a.at("data-twyne-columns", default: "1")) } else { widths.split(",").map(x => if twyne-number(x) > 0 { twyne-number(x) * 0.75pt } else { auto }) }
    let table-body = grid(columns: columns, inset: 4pt, stroke: 0.5pt + luma(75%), ..cells)
    let caption = a.at("data-table-caption", default: a.at("data-twyne-caption", default: ""))
    block(width: twyne-length(a.at("data-table-width", default: "100%"), fallback: 100%), table-body + if caption != "" { block(text(size: 0.85em, caption)) } else { [] })
  }
  else if tag == "caption" { [] }
  else if tag == "figcaption" { block(text(size: 0.85em, body)) }
  else if tag == "figure" {
    let ratio = twyne-number(a.at("data-image-aspect-ratio", default: "0"))
    block(width: twyne-number(a.at("data-image-width", default: "100"), fallback: 100) * 1%, if ratio > 0 { layout(size => { set image(height: size.width / ratio, fit: "cover"); body }) } else { body })
  }
  else if tag == "p" {
    let leading = twyne-number(styles.at("line-height", default: "1.5"), fallback: 1.5)
    block(above: twyne-number(a.at("data-space-before", default: "0")) * 1pt, below: twyne-number(a.at("data-space-after", default: "8")) * 1pt, sticky: a.at("data-keep-with-next", default: "false") == "true", { set par(leading: calc.max(0, leading - 1) * 1em); body })
  }
  else { body }
  if tag == "td" or tag == "th" { return result }
  let color = twyne-color(styles.at("color", default: ""))
  if color != none { result = text(fill: color, result) }
  let background = twyne-color(styles.at("background-color", default: ""))
  if background != none { result = highlight(fill: background, result) }
  let font = styles.at("font-family", default: "").split(",").first().trim().replace("\\"", "").replace("'", "")
  if font != "" { result = text(font: if font == "monospace" or font == "ui-monospace" { "DejaVu Sans Mono" } else if font == "serif" { "Libertinus Serif" } else if font == "sans-serif" { "DM Sans" } else { font }, result) }
  let font-size = twyne-length(styles.at("font-size", default: ""), fallback: none)
  if font-size != none { result = text(size: font-size, result) }
  if styles.at("font-weight", default: "") == "bold" { result = strong(result) }
  if styles.at("font-style", default: "") == "italic" { result = emph(result) }
  if alignment == "center" { result = align(center, result) }
  if alignment == "right" { result = align(right, result) }
  if alignment == "justify" { result = block({ set par(justify: true); result }) }
  if a.at("data-indent", default: "0") != "0" { result = pad(left: int(a.at("data-indent")) * 18pt, result) }
  result
}
${END}\n`;

/**
 * Twyne's helper functions, injected by the typesetter ahead of the author's
 * file. Source only names them where plain Typst markup cannot express an
 * editor attribute (a coloured span, a table cell border, an image crop).
 */
export const TYPST_HELPERS = `${TYPST_DOCUMENT_PREAMBLE.slice(
  START.length + 1,
  -(END.length + 1),
)}
#let twyne-endnote(body) = {
  twyne-endnotes.update(notes => notes + (body,))
  context super(str(twyne-endnotes.get().len()))
}`;

function bounded(source: string) {
  if (source.length > MAX_SOURCE)
    throw new Error("Typst document exceeds the 5 MB editing limit.");
}
function raw(source: string, inline = false): string {
  return `<${inline ? "span" : "div"} data-type="${inline ? "raw-typst-inline" : "raw-typst"}" data-typst-source="${escapeHtml(source)}"></${inline ? "span" : "div"}>`;
}
function attrsHtml(attrs: Record<string, unknown>): string {
  return Object.entries(attrs)
    .filter(
      ([k, v]) =>
        /^[a-zA-Z][\w:.-]*$/.test(k) &&
        !/^on/i.test(k) &&
        typeof v === "string" &&
        (!/^(href|src)$/i.test(k) || !/^\s*(javascript|vbscript):/i.test(v)),
    )
    .map(([k, v]) => ` ${k}="${escapeHtml(String(v))}"`)
    .join("");
}
function element(
  tag: string,
  attrs: Record<string, unknown>,
  body: string,
): string {
  if (!allowedTags.has(tag)) throw new Error("Unsupported HTML node");
  return `<${tag}${attrsHtml(attrs)}>${voidTags.has(tag) ? "" : body + `</${tag}>`}`;
}

type InlineToken =
  | { kind: "text"; text: string }
  | { kind: "call"; source: string }
  | { kind: "markup"; source: string }
  | {
      kind: "delimited";
      marker: "*" | "_";
      name: "strong" | "emph";
      body: string;
    };

const markupEscapes = new Set([..."\\*_#$@<>[]`~\"'"]);
const wordCharacter = /[\p{L}\p{N}]/u;
const ROLE_FUNCTIONS: Record<string, string> = {
  ...Object.fromEntries(
    Object.entries(ROLE_BY_FUNCTION).map(([fn, role]) => [role, fn]),
  ),
  epigraph: EPIGRAPH_FUNCTION,
  "scene-break": SCENE_BREAK_FUNCTION,
};
const inlineCalls: Record<string, string> = {
  u: "underline",
  s: "strike",
  sup: "super",
  sub: "sub",
  mark: "highlight",
};

function attributesOf(el: Element): Record<string, string> {
  return Object.fromEntries(
    Array.from(el.attributes).map((a) => [a.name, a.value]),
  );
}
/** True when every attribute is one the editor re-adds by itself. */
function onlyAttributes(
  el: Element,
  allowed: Record<string, (value: string) => boolean>,
): boolean {
  return Array.from(el.attributes).every(
    (a) => a.name in allowed && allowed[a.name](a.value),
  );
}
const anything = () => true;

/** Prose as Typst markup: only characters Typst would read as syntax are escaped. */
function markupText(text: string, start: boolean, afterCall: boolean): string {
  const numbered = start ? (/^\d+\./.exec(text)?.[0].length ?? 0) : 0;
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const next = text[i + 1] ?? "";
    const first = start && i === 0;
    const escape =
      markupEscapes.has(c) ||
      // `#f[x](` continues the call and `#f[x].y` reads a field.
      (afterCall &&
        i === 0 &&
        (c === "(" || (c === "." && /[\p{L}_]/u.test(next)))) ||
      (c === "/" && (next === "/" || next === "*" || first)) ||
      (c === "-" && (/[-?\d]/.test(next) || first)) ||
      (c === "." && (text.startsWith("..", i + 1) || i === numbered - 1)) ||
      (first && (c === "=" || c === "+"));
    out += escape ? `\\${c}` : c;
  }
  return out;
}

/** `edges` marks a whole paragraph, heading or item, whose outer spaces Typst trims. */
function joinInline(tokens: InlineToken[], edges = false): string {
  let out = "";
  let afterCall = false;
  let afterIdentifier = false;
  tokens.forEach((token, index) => {
    let piece: string;
    let call: boolean;
    if (token.kind === "text") {
      // Any content block may begin a heading or list, so starts are always escaped.
      const start = out === "";
      if (
        // Control characters must use a Typst string rather than markup.
        // eslint-disable-next-line no-control-regex
        /[\u0000-\u001f\u007f]/.test(token.text) ||
        (edges && start && /^\s/.test(token.text)) ||
        (edges && index === tokens.length - 1 && /\s$/.test(token.text)) ||
        (afterIdentifier && /^[\w.-]/.test(token.text))
      ) {
        piece = `#text(${typstString(token.text)})`;
        call = true;
      } else {
        piece = markupText(token.text, start, afterCall);
        call = false;
      }
    } else if (token.kind === "delimited") {
      const next = tokens[index + 1];
      const after = next?.kind === "text" ? next.text[0] : "";
      // Typst ignores `*` and `_` inside a word, so those need the function form.
      call =
        !token.body ||
        /^\s|\s$/.test(token.body) ||
        wordCharacter.test(out.slice(-1)) ||
        wordCharacter.test(after ?? "");
      piece = call
        ? `#${token.name}[${token.body}]`
        : token.marker + token.body + token.marker;
    } else {
      piece = token.source;
      call = token.kind === "call";
    }
    afterCall = call;
    afterIdentifier = call && /[\w-]$/.test(piece);
    out += piece;
  });
  return out;
}

function inlineTokens(el: Element, depth: number): InlineToken[] {
  return Array.from(el.childNodes).flatMap((n) => inlineToken(n, depth + 1));
}
function inlineToken(node: Node, depth: number): InlineToken[] {
  if (depth > MAX_DEPTH)
    throw new Error("Typst document nesting exceeds the editing limit.");
  if (node.nodeType === 3)
    return node.textContent ? [{ kind: "text", text: node.textContent }] : [];
  if (node.nodeType !== 1) return [];
  const el = node as HTMLElement;
  if (el.hasAttribute("data-typst-source"))
    return [{ kind: "call", source: el.getAttribute("data-typst-source")! }];
  const tag = el.tagName.toLowerCase();
  const plain = el.attributes.length === 0;
  const body = () => joinInline(inlineTokens(el, depth));
  if (plain && (tag === "strong" || tag === "em"))
    return [
      {
        kind: "delimited",
        marker: tag === "strong" ? "*" : "_",
        name: tag === "strong" ? "strong" : "emph",
        body: body(),
      },
    ];
  if (plain && tag in inlineCalls)
    return [{ kind: "call", source: `#${inlineCalls[tag]}[${body()}]` }];
  const href = el.getAttribute("href");
  if (
    tag === "a" &&
    href &&
    onlyAttributes(el, {
      href: anything,
      target: anything,
      rel: anything,
      class: anything,
    })
  )
    return [{ kind: "call", source: `#link(${typstString(href)})[${body()}]` }];
  const code = el.textContent ?? "";
  if (
    tag === "code" &&
    plain &&
    !el.children.length &&
    /^[^`\n\r]+$/.test(code)
  )
    return [{ kind: "markup", source: `\`${code}\`` }];
  if (tag === "br" && plain) return [{ kind: "markup", source: "\\ " }];
  const kind = el.getAttribute("data-type");
  const note = el.getAttribute("data-endnote-text") ?? "";
  if (
    tag === "sup" &&
    (kind === "footnote" || kind === "endnote") &&
    !el.childNodes.length &&
    onlyAttributes(el, {
      "data-type": anything,
      "data-endnote-text": anything,
      class: (v) => v === "twyne-endnote",
      title: (v) => v === note,
    })
  ) {
    const text = joinInline(note ? [{ kind: "text", text: note }] : []);
    return [
      {
        kind: "call",
        source: `#${kind === "footnote" ? "footnote" : "twyne-endnote"}[${text}]`,
      },
    ];
  }
  return [{ kind: "call", source: wrapper(el, depth) }];
}

/** `null` when the list carries anything plain `-`/`+` items cannot say. */
function listSource(
  list: HTMLElement,
  indent: string,
  depth: number,
): string | null {
  const ordered = list.tagName === "OL";
  if (
    list.attributes.length ||
    !list.children.length ||
    list.childNodes.length !== list.children.length
  )
    return null;
  const lines: string[] = [];
  for (const item of Array.from(list.children)) {
    const [first, nested, ...rest] = Array.from(item.children);
    if (
      item.tagName !== "LI" ||
      item.attributes.length ||
      item.childNodes.length !== item.children.length ||
      rest.length ||
      first?.tagName !== "P" ||
      first.attributes.length ||
      !first.childNodes.length
    )
      return null;
    lines.push(
      `${indent}${ordered ? "+" : "-"} ${joinInline(inlineTokens(first, depth), true)}`,
    );
    if (nested) {
      if (!/^(UL|OL)$/.test(nested.tagName)) return null;
      const sub = listSource(nested as HTMLElement, `${indent}  `, depth + 1);
      if (sub === null) return null;
      lines.push(sub);
    }
  }
  return lines.join("\n");
}

function codeFence(pre: HTMLElement): string | null {
  const code = pre.firstElementChild;
  if (
    pre.attributes.length ||
    pre.childNodes.length !== 1 ||
    code?.tagName !== "CODE" ||
    code.children.length
  )
    return null;
  const lang =
    code.attributes.length === 0
      ? ""
      : /^language-([\w+#.-]+)$/.exec(
          onlyAttributes(code, { class: anything })
            ? (code.getAttribute("class") ?? "")
            : "",
        )?.[1];
  const text = code.textContent ?? "";
  const lines = text.split("\n").filter((line) => line.trim());
  // Typst trims a raw block's outer blank lines and shared indentation.
  if (
    lang === undefined ||
    !lines.length ||
    /^\s*\n|\n\s*$/.test(text) ||
    lines.every((line) => /^\s/.test(line))
  )
    return null;
  const longest = Math.max(
    0,
    ...(text.match(/`+/g) ?? []).map((m) => m.length),
  );
  const fence = "`".repeat(Math.max(3, longest + 1));
  return `${fence}${lang}\n${text}\n${fence}`;
}

/** Native markup where it says everything; a `#twyne-node` wrapper otherwise. */
function blockSource(node: Node, depth: number): string {
  if (depth > MAX_DEPTH)
    throw new Error("Typst document nesting exceeds the editing limit.");
  if (node.nodeType !== 1) return wrapper(node, depth);
  const el = node as HTMLElement;
  if (el.hasAttribute("data-typst-source"))
    return el.getAttribute("data-typst-source") ?? "";
  const tag = el.tagName.toLowerCase();
  const plain = el.attributes.length === 0;
  const filled = el.childNodes.length > 0;
  if (tag === "p" && plain && filled)
    return joinInline(inlineTokens(el, depth), true);
  if (/^h[1-6]$/.test(tag) && plain && filled)
    return `${"=".repeat(Number(tag[1]))} ${joinInline(inlineTokens(el, depth), true)}`;
  if (tag === "ul" || tag === "ol") {
    const list = listSource(el, "", depth);
    if (list !== null) return list;
  }
  if (
    tag === "blockquote" &&
    plain &&
    el.children.length &&
    el.childNodes.length === el.children.length
  )
    return `#quote(block: true)[\n${Array.from(el.children)
      .map((child) => blockSource(child, depth + 1))
      .join("\n\n")}\n]`;
  if (tag === "pre") {
    const fence = codeFence(el);
    if (fence !== null) return fence;
  }
  if (tag === "hr" && plain) return "#line(length: 100%)";
  if (
    tag === "div" &&
    el.getAttribute("data-type") === "page-break" &&
    !filled &&
    onlyAttributes(el, {
      "data-type": anything,
      class: (v) => v === "twyne-page-break",
      "data-page-break": (v) => v === "true",
    })
  )
    return "#pagebreak()";
  const role = el.getAttribute("data-role") ?? "";
  const fn = tag === "div" ? ROLE_FUNCTIONS[role] : undefined;
  if (
    fn &&
    onlyAttributes(el, {
      "data-role": anything,
      class: (v) => v === `twyne-role-${role}`,
      contenteditable: (v) => v === "false",
      "data-style": () => role === "scene-break",
      "data-attribution": () => role === "epigraph",
    })
  ) {
    if (role === "scene-break") {
      const style = el.getAttribute("data-style") ?? "ornament";
      if ((SCENE_BREAK_STYLES as readonly string[]).includes(style) && !filled)
        return style === "ornament"
          ? `#${fn}()`
          : `#${fn}(style: ${typstString(style)})`;
    } else {
      const attribution = el.getAttribute("data-attribution");
      const args = attribution
        ? `(attribution: [${joinInline([{ kind: "text", text: attribution }])}])`
        : "";
      return `#${fn}${args}[${joinInline(inlineTokens(el, depth))}]`;
    }
  }
  return wrapper(el, depth);
}

/** The lossless form: structure and attributes in a helper, text as markup. */
function wrapper(node: Node, depth = 0): string {
  if (depth > MAX_DEPTH)
    throw new Error("Typst document nesting exceeds the editing limit.");
  if (node.nodeType === 3)
    return node.textContent ? `#text(${typstString(node.textContent)})` : "";
  if (node.nodeType !== 1) return "";
  const el = node as HTMLElement;
  if (el.hasAttribute("data-typst-source"))
    return el.getAttribute("data-typst-source") ?? "";
  const tag = el.tagName.toLowerCase();
  if (!allowedTags.has(tag)) return "";
  const attrs: Record<string, string> = attributesOf(el);
  if (tag === "table") {
    const firstRow = el.querySelector("tr");
    const widths = firstRow
      ? Array.from(firstRow.children).flatMap((cell) => {
          const span = Math.max(1, Number(cell.getAttribute("colspan")) || 1);
          const raw = (cell.getAttribute("colwidth") ?? "").split(",");
          return Array.from({ length: span }, (_, i) =>
            Math.max(0, Number(raw[i]) || 0),
          );
        })
      : [];
    if (widths.some(Boolean))
      attrs["data-twyne-column-widths"] = widths.join(",");
    const row = el.querySelector("tr");
    if (el.querySelector("caption"))
      attrs["data-twyne-caption"] =
        el.querySelector("caption")?.textContent ?? "";
    attrs["data-twyne-columns"] = String(
      row
        ? Array.from(row.children).reduce(
            (n, cell) =>
              n + Math.max(1, Number(cell.getAttribute("colspan")) || 1),
            0,
          )
        : 1,
    );
  }
  if (tag === "pre") {
    // The native `pre` renderer re-typesets this plain text with its language
    // and highlighted lines; the attributes never reach the HTML again.
    attrs["data-twyne-code"] = el.textContent ?? "";
    const lang = /(?:^|\s)language-([\w+#.-]+)/.exec(
      el.querySelector("code")?.getAttribute("class") ?? "",
    )?.[1];
    if (lang) attrs["data-twyne-lang"] = lang;
    const lines = parseLineRanges(el.getAttribute("data-highlight-lines"));
    if (lines.length) attrs["data-twyne-highlight"] = lines.join(",");
  }
  // Inline content reads as markup; block containers keep one wrapper per child.
  const inline = Array.from(el.children).every(
    (child) => !blockTags.has(child.tagName.toLowerCase()),
  );
  let body = inline
    ? joinInline(inlineTokens(el, depth))
    : Array.from(el.childNodes)
        .map((n) => wrapper(n, depth + 1))
        .join("");
  if (tag === "img")
    body = `#twyne-image(${typstString(el.getAttribute("src") ?? "")}, width: 100%, alt: ${typstString(el.getAttribute("alt") ?? "")})`;
  if (el.hasAttribute("data-latex"))
    body = `#twyne-math(${typstString(el.getAttribute("data-latex") ?? "")}, block: ${el.getAttribute("data-type") === "block-math"})`;
  if (el.getAttribute("data-type") === "mermaid-diagram")
    body = `#twyne-mermaid(${typstString(el.getAttribute("data-mermaid-source") ?? "")})`;
  return `#twyne-node(${typstString(tag)}, ${typstString(JSON.stringify(attrs))})[${body}]`;
}

/** Idiomatic Typst: native markup for prose, helpers only for what markup cannot hold. */
export function htmlToTypst(html: string): string {
  bounded(html);
  const dom = new DOMParser().parseFromString(html, "text/html");
  let previous = "";
  return Array.from(dom.body.childNodes)
    .map((n) => {
      let source = blockSource(n, 0);
      // Typst joins list items across a blank line, so a second list
      // directly after one of the same kind keeps its own wrapper.
      if (/^[-+] /.test(source) && source[0] === previous[0])
        source = wrapper(n);
      previous = source;
      return source;
    })
    .filter(Boolean)
    .join("\n\n");
}

// String and bracket scanning deliberately does not execute code, import packages or fetch URLs.
function quoted(source: string, start: number): { value: string; end: number } {
  if (source[start] !== '"') throw new Error("Expected a string");
  let value = "";
  for (let i = start + 1; i < source.length; i++) {
    const c = source[i];
    if (c === '"') return { value, end: i + 1 };
    if (c !== "\\") {
      value += c;
      continue;
    }
    const next = source[++i];
    if (next === "u" && source[i + 1] === "{") {
      const end = source.indexOf("}", i + 2);
      const hex = source.slice(i + 2, end);
      if (
        end < 0 ||
        !/^[\da-f]{1,6}$/i.test(hex) ||
        parseInt(hex, 16) > 0x10ffff
      )
        throw new Error("Invalid string escape");
      value += String.fromCodePoint(parseInt(hex, 16));
      i = end;
    } else if (next === "n") value += "\n";
    else if (next === "r") value += "\r";
    else if (next === "t") value += "\t";
    else if (next === '"' || next === "\\") value += next;
    else throw new Error("Invalid string escape");
  }
  throw new Error("Unterminated string");
}
function space(s: string, i: number) {
  while (/\s/.test(s[i] ?? "") && i < s.length) i++;
  return i;
}

/** Strip draft-only attributes from an exported copy without rewriting authored source. */
export function stripTypstAnnotationMetadata(source: string): string {
  bounded(source);
  const wrappers = typstCodeMatches(
    source,
    /#twyne-node\(\s*("(?:[^"\\]|\\.)*")\s*,\s*("(?:[^"\\]|\\.)*")\s*\)/g,
  );
  for (const match of wrappers.reverse()) {
    const attributes: unknown = JSON.parse(quoted(match[2], 0).value);
    if (
      !attributes ||
      typeof attributes !== "object" ||
      Array.isArray(attributes)
    )
      throw new Error("Invalid Typst node attributes in export.");
    const clean = { ...attributes } as Record<string, unknown>;
    for (const name of Object.keys(clean)) {
      if (
        /^data-(persona-note|suggestion|comment)(-|$)/i.test(name) ||
        /^data-(replacement|rationale|feedback|persona)(-|$)/i.test(name)
      )
        delete clean[name];
    }
    if (typeof clean.class === "string") {
      const classes = clean.class
        .split(/\s+/)
        .filter(
          (c) => !/^twyne-(persona-note|suggestion|comment-mark)$/.test(c),
        );
      if (classes.length) clean.class = classes.join(" ");
      else delete clean.class;
    }
    if (JSON.stringify(clean) === JSON.stringify(attributes)) continue;
    const original = match[0];
    const at = original.indexOf(
      match[2],
      original.indexOf(match[1]) + match[1].length,
    );
    const replacement =
      original.slice(0, at) +
      typstString(JSON.stringify(clean)) +
      original.slice(at + match[2].length);
    source =
      source.slice(0, match.index) +
      replacement +
      source.slice(match.index! + original.length);
  }
  return source;
}
function balanced(s: string, start: number): number {
  const pairs: Record<string, string> = { "[": "]", "(": ")", "{": "}" };
  const stack = [pairs[s[start]]];
  if (!stack[0]) throw new Error("Expected delimiter");
  for (let i = start + 1; i < s.length; i++) {
    if (s[i] === '"') {
      i = quoted(s, i).end - 1;
      continue;
    }
    if (s[i] === "\\") {
      i++;
      continue;
    }
    if (s.startsWith("//", i)) {
      const end = s.indexOf("\n", i);
      i = end < 0 ? s.length : end;
      continue;
    }
    if (s.startsWith("/*", i)) {
      let count = 1;
      i += 2;
      for (; i < s.length && count; i++) {
        if (s.startsWith("/*", i)) {
          count++;
          i++;
        } else if (s.startsWith("*/", i)) {
          count--;
          i++;
        }
      }
      if (count) throw new Error("Unterminated comment");
      i--;
      continue;
    }
    if (pairs[s[i]]) {
      stack.push(pairs[s[i]]);
      if (stack.length > MAX_DEPTH) throw new Error("Nesting limit");
    } else if (s[i] === stack[stack.length - 1]) {
      stack.pop();
      if (!stack.length) return i + 1;
    }
  }
  throw new Error("Unterminated delimiter");
}
/**
 * Recognise a whole top-level editorial-role call (`#twyne-subtitle[…]`, …).
 * Anything that is not exactly one such call, or that has arguments we do not
 * understand, throws so the caller keeps it as an opaque Typst block.
 */
function roleCall(s: string): string | null {
  const name = /^#(twyne-[a-z-]+)/.exec(s)?.[1];
  if (
    !name ||
    (!(name in ROLE_BY_FUNCTION) &&
      name !== EPIGRAPH_FUNCTION &&
      name !== SCENE_BREAK_FUNCTION)
  )
    return null;
  let i = 1 + name.length;
  let args = "";
  if (s[i] === "(") {
    const close = balanced(s, i);
    args = s.slice(i + 1, close - 1).trim();
    i = close;
  }
  let body = "";
  if (name !== SCENE_BREAK_FUNCTION) {
    if (s[i] !== "[") throw new Error("Expected role content");
    const close = balanced(s, i);
    body = s.slice(i + 1, close - 1);
    i = close;
  }
  if (s.slice(i).trim() !== "") throw new Error("Trailing role content");
  if (name === SCENE_BREAK_FUNCTION) {
    const m = /^style:\s*("(?:[^"\\]|\\.)*")$/.exec(args);
    const style = m ? quoted(m[1], 0).value : "ornament";
    if (args && !m) throw new Error("Unsupported scene break arguments");
    if (!(SCENE_BREAK_STYLES as readonly string[]).includes(style))
      throw new Error("Unknown scene break style");
    return element(
      "div",
      { "data-role": "scene-break", "data-style": style },
      "",
    );
  }
  if (name === EPIGRAPH_FUNCTION) {
    const attributes: Record<string, string> = { "data-role": "epigraph" };
    if (args) {
      const m = /^attribution:\s*\[/.exec(args);
      if (!m) throw new Error("Unsupported epigraph arguments");
      const open = m[0].length - 1;
      if (balanced(args, open) !== args.length)
        throw new Error("Unsupported epigraph arguments");
      const rendered = parseInline(args.slice(open + 1, -1));
      if (rendered.includes("<")) throw new Error("Rich attribution");
      attributes["data-attribution"] = rendered
        .replace(/&quot;/g, '"')
        .replace(/&gt;/g, ">")
        .replace(/&lt;/g, "<")
        .replace(/&amp;/g, "&");
    }
    return element("div", attributes, parseInline(body, 1));
  }
  if (args) throw new Error("Unsupported role arguments");
  return element(
    "div",
    { "data-role": ROLE_BY_FUNCTION[name] },
    parseInline(body, 1),
  );
}
interface Piece {
  source: string;
  html: string;
}
function parseWrapper(
  s: string,
  offset: number,
  depth: number,
): { html: string; end: number } {
  if (depth > MAX_DEPTH) throw new Error("Nesting limit");
  let i = offset + "#twyne-node(".length;
  const tag = quoted(s, space(s, i));
  i = space(s, tag.end);
  if (s[i++] !== ",") throw new Error("Expected comma");
  const attrs = quoted(s, space(s, i));
  i = space(s, attrs.end);
  if (s[i++] !== ")") throw new Error("Expected closing parenthesis");
  i = space(s, i);
  if (s[i] !== "[") throw new Error("Expected content");
  const end = balanced(s, i);
  const attributes: unknown = JSON.parse(attrs.value);
  if (
    !attributes ||
    typeof attributes !== "object" ||
    Array.isArray(attributes)
  )
    throw new Error("Invalid attributes");
  const tagName = tag.value;
  const block = /^(p|h[1-6]|pre|li|td|th|figcaption|caption)$/.test(tagName);
  const contentSource = s.slice(i + 1, end - 1);
  let body: string;
  const atom = /^#twyne-(math|mermaid|image)\(/.exec(contentSource);
  if (atom) {
    const value = quoted(contentSource, atom[0].length);
    const record = attributes as Record<string, unknown>;
    if (atom[1] === "image") {
      const tail = contentSource.slice(value.end);
      const imageOptions = /^,\s*width:\s*[\d.]+%,\s*alt:\s*/.exec(tail);
      if (!imageOptions) throw new Error("Unsupported image arguments");
      const alt = quoted(tail, imageOptions[0].length);
      if (tail.slice(alt.end) !== ")")
        throw new Error("Unsupported image arguments");
      record["src"] = value.value;
      if (alt.value || "alt" in record) record["alt"] = alt.value;
      body = "";
    } else if (
      atom[1] === "math" &&
      /^,\s*block:\s*(true|false)\)$/.test(contentSource.slice(value.end))
    ) {
      record["data-latex"] = value.value;
      body = escapeHtml(value.value);
    } else if (
      atom[1] === "mermaid" &&
      contentSource.slice(value.end) === ")"
    ) {
      record["data-mermaid-source"] = value.value;
      body = escapeHtml(value.value);
    } else body = parseInline(contentSource, depth + 1, !block);
  } else body = parseInline(contentSource, depth + 1, !block);
  delete (attributes as Record<string, unknown>)["data-twyne-columns"];
  delete (attributes as Record<string, unknown>)["data-twyne-column-widths"];
  delete (attributes as Record<string, unknown>)["data-twyne-caption"];
  delete (attributes as Record<string, unknown>)["data-twyne-code"];
  delete (attributes as Record<string, unknown>)["data-twyne-lang"];
  delete (attributes as Record<string, unknown>)["data-twyne-highlight"];
  return {
    html: element(tagName, attributes as Record<string, unknown>, body),
    end,
  };
}
const shorthands: [string, string][] = [
  ["---", "—"],
  ["--", "–"],
  ["...", "…"],
  ["-?", "­"],
  ["~", " "],
];
const inlineTags: Record<string, string> = {
  strong: "strong",
  emph: "em",
  underline: "u",
  strike: "s",
  super: "sup",
  sub: "sub",
  highlight: "mark",
};
/** An unescaped closing `*` or `_`, skipping nested content blocks. */
function closingDelimiter(s: string, from: number, marker: string): number {
  for (let i = from; i < s.length; i++) {
    if (s[i] === "\\") i++;
    else if (s[i] === marker) return i;
    else if (s[i] === "\n" && s[i + 1] === "\n") return -1;
    else if (s[i] === "[") {
      try {
        i = balanced(s, i) - 1;
      } catch {
        return -1;
      }
    }
  }
  return -1;
}
/** Plain text of a markup body, or null when it holds formatting. */
function plainMarkup(source: string): string | null {
  const html = parseInline(source, 1);
  if (html.includes("<")) return null;
  return html
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, ">")
    .replace(/&lt;/g, "<")
    .replace(/&amp;/g, "&");
}
/** Function calls the rich editor understands; anything else stays opaque source. */
function inlineCall(
  s: string,
  i: number,
  depth: number,
): { html: string; end: number } | null {
  const name = /^#([a-z][\w-]*)/.exec(s.slice(i, i + 40))?.[1];
  if (!name) return null;
  let at = i + 1 + name.length;
  try {
    if (name in inlineTags && s[at] === "[") {
      const end = balanced(s, at);
      return {
        html: element(
          inlineTags[name],
          {},
          parseInline(s.slice(at + 1, end - 1), depth + 1),
        ),
        end,
      };
    }
    if (name === "link" && s[at] === "(") {
      const href = quoted(s, space(s, at + 1));
      at = space(s, href.end);
      if (s[at] !== ")" || s[at + 1] !== "[") return null;
      const end = balanced(s, at + 1);
      return {
        html: element(
          "a",
          { href: href.value },
          parseInline(s.slice(at + 2, end - 1), depth + 1),
        ),
        end,
      };
    }
    if ((name === "footnote" || name === "twyne-endnote") && s[at] === "[") {
      const end = balanced(s, at);
      const text = plainMarkup(s.slice(at + 1, end - 1));
      if (text === null) return null;
      return {
        html: element(
          "sup",
          {
            "data-type": name === "footnote" ? "footnote" : "endnote",
            ...(text ? { "data-endnote-text": text } : {}),
          },
          "",
        ),
        end,
      };
    }
  } catch {
    return null;
  }
  return null;
}
function parseInline(s: string, depth = 0, blockChildren = false): string {
  if (depth > MAX_DEPTH) return raw(s, !blockChildren);
  let html = "";
  for (let i = 0; i < s.length; ) {
    if (s.startsWith("#twyne-node(", i)) {
      const parsed = parseWrapper(s, i, depth + 1);
      html += parsed.html;
      i = parsed.end;
      continue;
    }
    if (s.startsWith("#text(", i)) {
      try {
        const str = quoted(s, space(s, i + 6));
        const end = space(s, str.end);
        if (s[end] !== ")") throw new Error("Unsupported text arguments");
        html += escapeHtml(str.value);
        i = end + 1;
        continue;
      } catch {
        /* preserve unsupported text calls as source */
      }
    }
    const call = inlineCall(s, i, depth);
    if (call) {
      html += call.html;
      i = call.end;
      continue;
    }
    if ((s[i] === "*" || s[i] === "_") && !wordCharacter.test(s[i - 1] ?? "")) {
      const end = closingDelimiter(s, i + 1, s[i]);
      if (end > i + 1) {
        html += element(
          s[i] === "*" ? "strong" : "em",
          {},
          parseInline(s.slice(i + 1, end), depth + 1),
        );
        i = end + 1;
        continue;
      }
    }
    if (s[i] === "\\") {
      const next = s[i + 1];
      if (next === undefined || next === " " || next === "\n") {
        html += "<br>";
        i += 2;
        continue;
      }
      const unicode = /^\\u\{([\da-f]{1,6})\}/i.exec(s.slice(i, i + 10));
      if (unicode && parseInt(unicode[1], 16) <= 0x10ffff) {
        html += escapeHtml(String.fromCodePoint(parseInt(unicode[1], 16)));
        i += unicode[0].length;
        continue;
      }
      html += escapeHtml(next);
      i += 2;
      continue;
    }
    if (s[i] === "`" && s[i + 1] !== "`") {
      const close = s.indexOf("`", i + 1);
      if (close > i + 1) {
        html += element("code", {}, escapeHtml(s.slice(i + 1, close)));
        i = close + 1;
        continue;
      }
    }
    const url = /^https?:\/\/[^\s<>[\]()"]+/.exec(s.slice(i, i + 2048));
    if (url && !wordCharacter.test(s[i - 1] ?? "")) {
      // Typst leaves sentence punctuation outside an automatic link.
      const href = url[0].replace(/[.,;:!?'"]+$/, "");
      html += element("a", { href }, escapeHtml(href));
      i += href.length;
      continue;
    }
    const shorthand = shorthands.find(([mark]) => s.startsWith(mark, i));
    if (shorthand) {
      html += shorthand[1];
      i += shorthand[0].length;
      continue;
    }
    if (s[i] === "-" && /\d/.test(s[i + 1] ?? "")) {
      html += "−";
      i++;
      continue;
    }
    if (
      s[i] === "#" ||
      s[i] === "$" ||
      s[i] === "`" ||
      s.startsWith("//", i) ||
      s.startsWith("/*", i) ||
      s[i] === "@" ||
      s[i] === "<"
    ) {
      // Consume an unsupported expression as one atom, keeping following prose editable.
      let end = i + 1;
      if (s[i] === "$" || s[i] === "`") {
        const close = s.indexOf(s[i], i + 1);
        end = close < 0 ? s.length : close + 1;
      } else if (s.startsWith("//", i)) {
        const close = s.indexOf("\n", i);
        end = close < 0 ? s.length : close;
      } else if (s.startsWith("/*", i)) {
        const close = s.indexOf("*/", i + 2);
        end = close < 0 ? s.length : close + 2;
      } else {
        while (end < s.length && /[\w.-]/.test(s[end])) end++;
        while (s[end] === "(" || s[end] === "[" || s[end] === "{")
          end = balanced(s, end);
        if (end === i + 1 || s[i] === "<") {
          while (end < s.length && !/\s/.test(s[end])) end++;
        }
      }
      html += raw(s.slice(i, end), !blockChildren);
      i = end;
      continue;
    }
    html += escapeHtml(s[i]);
    i++;
  }
  return html;
}
function bodyOf(source: string): string {
  if (source.startsWith(TYPST_DOCUMENT_PREAMBLE))
    return source.slice(TYPST_DOCUMENT_PREAMBLE.length);
  // Only our exact preamble is elided. A changed preamble is user source and must survive.
  return source;
}
function paragraphEnd(source: string, start: number): number {
  for (let i = start; i < source.length; i++) {
    if (source[i] === "\\") {
      i++;
      continue;
    }
    if (source.startsWith("\n\n", i)) return i;
    if (source.startsWith("/*", i)) {
      let nesting = 1;
      i += 2;
      for (; i < source.length && nesting; i++) {
        if (source.startsWith("/*", i)) {
          nesting++;
          i++;
        } else if (source.startsWith("*/", i)) {
          nesting--;
          i++;
        }
      }
      i--;
      continue;
    }
    if (source.startsWith("//", i)) {
      const end = source.indexOf("\n", i);
      i = end < 0 ? source.length : end - 1;
      continue;
    }
    if (source[i] === "`") {
      let run = i;
      while (source[run] === "`") run++;
      const close = source.indexOf(source.slice(i, run), run);
      i = close < 0 ? run - 1 : close + run - i - 1;
      continue;
    }
    if (source[i] === "#") {
      let end = i + 1;
      while (end < source.length && /[\w.-]/.test(source[end])) end++;
      if (
        /^#(let|set|show|import|include|for|if|while|context)\b/.test(
          source.slice(i, end + 1),
        )
      ) {
        // Statements may have spaces before their blocks; retaining the whole
        // balanced block keeps internal blank lines out of the rich editor.
        for (; end < source.length && source[end] !== "\n"; end++) {
          if (source[end] === '"') {
            end = quoted(source, end).end - 1;
            continue;
          }
          if ("([{".includes(source[end])) end = balanced(source, end) - 1;
        }
      } else {
        // An embedded expression ends after its argument and content groups.
        while ("([{".includes(source[end] ?? " ")) {
          end = balanced(source, end);
          while (end < source.length && /[\w-]/.test(source[end])) end++;
        }
      }
      i = end - 1;
    }
  }
  return source.length;
}
/** Indented `-`/`+` items as nested lists; `null` when a line is not an item. */
function nativeList(s: string): string | null {
  const items = s.split("\n").map((line) => /^( *)([-+]) (.*)$/.exec(line));
  if (items.some((m) => !m) || items[0]![1]) return null;
  let index = 0;
  const level = (indent: number): string => {
    let html = "";
    while (index < items.length && items[index]![1].length === indent) {
      const marker = items[index]![2];
      const tag = marker === "+" ? "ol" : "ul";
      let list = "";
      while (
        index < items.length &&
        items[index]![1].length === indent &&
        items[index]![2] === marker
      ) {
        const text = items[index++]![3];
        const nested =
          index < items.length && items[index]![1].length > indent
            ? level(items[index]![1].length)
            : "";
        list += `<li><p>${parseInline(text)}</p>${nested}</li>`;
      }
      html += `<${tag}>${list}</${tag}>`;
    }
    return html;
  };
  const html = level(0);
  return index === items.length ? html : null;
}
/** A coloured, commented or mathematical opening belongs to its paragraph. */
function opensParagraph(source: string, start: number): boolean {
  const tag = /^#twyne-node\(\s*"([a-z\d]+)"/.exec(
    source.slice(start, start + 48),
  )?.[1];
  return tag !== undefined && tag !== "img" && !blockTags.has(tag);
}
function pieces(source: string): Piece[] {
  const body = bodyOf(source);
  const result: Piece[] = [];
  let i = 0;
  while (i < body.length) {
    const begin = i;
    i = space(body, i);
    if (i >= body.length) {
      if (result.length) result[result.length - 1].source += body.slice(begin);
      break;
    }
    if (body.startsWith("#twyne-node(", i) && !opensParagraph(body, i)) {
      try {
        const p = parseWrapper(body, i, 0);
        result.push({ source: body.slice(begin, p.end), html: p.html });
        i = p.end;
        continue;
      } catch {
        result.push({
          source: body.slice(begin),
          html: raw(body.slice(begin)),
        });
        break;
      }
    }
    const fence = /^(`{3,})([^\s`]*)\n/.exec(body.slice(i, i + 256));
    if (fence) {
      const close = body.indexOf(`\n${fence[1]}`, i + fence[0].length - 1);
      if (close >= 0 && body[close + 1 + fence[1].length] !== "`") {
        const end = close + 1 + fence[1].length;
        const code = body.slice(
          i + fence[0].length,
          Math.max(i + fence[0].length, close),
        );
        result.push({
          source: body.slice(begin, end),
          html: element(
            "pre",
            {},
            element(
              "code",
              fence[2] ? { class: `language-${fence[2]}` } : {},
              escapeHtml(code),
            ),
          ),
        });
        i = end;
        continue;
      }
    }
    // Native top-level paragraphs, headings and list items; code remains opaque.
    let end: number;
    try {
      end = paragraphEnd(body, i);
    } catch {
      end = body.length;
    }
    const s = body.slice(i, end);
    let html: string;
    try {
      const heading = /^(={1,6})\s+([\s\S]*)$/.exec(s);
      const role = roleCall(s);
      const quote = /^#quote\(\s*block:\s*true\s*\)\[/.exec(s);
      if (role) html = role;
      else if (heading)
        html = `<h${heading[1].length}>${parseInline(heading[2])}</h${heading[1].length}>`;
      else if (/^[-+]\s/.test(s)) html = nativeList(s.trimEnd()) ?? raw(s);
      else if (/^#pagebreak\(\s*\)\s*$/.test(s))
        html = element("div", { "data-type": "page-break" }, "");
      else if (/^#line\(\s*length:\s*100%\s*\)\s*$/.test(s))
        html = element("hr", {}, "");
      else if (quote && balanced(s, quote[0].length - 1) === s.trimEnd().length)
        html = element(
          "blockquote",
          {},
          pieces(s.slice(quote[0].length, s.trimEnd().length - 1).trim())
            .map((p) => p.html)
            .join("") || "<p></p>",
        );
      else if (
        /^(#(?:let|set|show|import|include|for|if|while)\b|\/\/|\/\*)/.test(s)
      )
        html = raw(s);
      else html = `<p>${parseInline(s)}</p>`;
    } catch {
      html = raw(s);
    }
    result.push({ source: body.slice(begin, end), html });
    i = end;
  }
  return result;
}
/** Compile native paragraphs through the early paragraph helper so Typst's
 * tagged inline content is not split after its accessibility tags are realized.
 * This is a typesetting projection only; saved source stays ordinary markup.
 * Keep every newline so diagnostics can map back to the author's source.
 */
export const TYPST_PARAGRAPH_PREFIX = '#twyne-node("p", "{}")[ ';
export function prepareNativeParagraphs(source: string): string {
  return pieces(source)
    .map((piece) => {
      if (!piece.html.startsWith("<p>")) return piece.source;
      const leading = /^\s*/.exec(piece.source)![0];
      return (
        leading +
        TYPST_PARAGRAPH_PREFIX +
        piece.source.slice(leading.length) +
        "]"
      );
    })
    .join("");
}

export function typstToHtml(source: string): string {
  bounded(source);
  return (
    pieces(source)
      .map((p) => p.html)
      .join("") || "<p></p>"
  );
}

// Normalization creates a detached HTML document. Reusing unchanged block
// results avoids thousands of DOMParser calls per autosave in a long draft.
const canonicalBlocks = new Map<string, string>();
let canonicalBlockBytes = 0;
function canonicalBlock(html: string): string {
  const cached = canonicalBlocks.get(html);
  if (cached !== undefined) {
    canonicalBlocks.delete(html);
    canonicalBlocks.set(html, cached);
    return cached;
  }
  const normalized = new DOMParser().parseFromString(html, "text/html").body
    .innerHTML;
  const size = html.length + normalized.length;
  if (size <= 32_768) {
    while (
      canonicalBlocks.size >= 2048 ||
      canonicalBlockBytes + size > 2_000_000
    ) {
      const oldest = canonicalBlocks.keys().next().value!;
      canonicalBlockBytes -=
        oldest.length + canonicalBlocks.get(oldest)!.length;
      canonicalBlocks.delete(oldest);
    }
    canonicalBlocks.set(html, normalized);
    canonicalBlockBytes += size;
  }
  return normalized;
}

/** Pieces own their leading whitespace; others are separated by one blank line. */
function joinPieces(sources: string[]): string {
  return sources
    .map((source, index) =>
      index > 0 && !/^\s/.test(source) ? `\n\n${source}` : source,
    )
    .join("");
}

/**
 * Rewrite a draft saved with the old inline helper preamble as idiomatic
 * Typst. Blocks the author wrote by hand are kept exactly; only generated
 * `#twyne-node` wrappers are re-expressed.
 */
export function migrateTypstSource(source: string): string {
  if (!source.startsWith(TYPST_DOCUMENT_PREAMBLE)) return source;
  return joinPieces(
    pieces(source).map((p) =>
      /^\s*#twyne-node\(/.test(p.source)
        ? htmlToTypst(p.html)
        : p.source.replace(/^\s+/, ""),
    ),
  );
}

/** Reuse exact authored blocks when unchanged, including their comments and whitespace. */
export function reconcileTypstSource(
  previousSource: string,
  newHtml: string,
): string {
  bounded(previousSource);
  bounded(newHtml);
  previousSource = migrateTypstSource(previousSource);
  const canonical = (html: string) => {
    const dom = new DOMParser().parseFromString(html, "text/html");
    return dom.body.innerHTML;
  };
  if (canonical(typstToHtml(previousSource)) === canonical(newHtml))
    return previousSource;
  const old = pieces(previousSource);
  const available = new Map<string, string[]>();
  for (const p of old) {
    const key = canonicalBlock(p.html);
    const list = available.get(key) ?? [];
    list.push(p.source);
    available.set(key, list);
  }
  // Pieces already own their leading whitespace. Adding another separator
  // on every edit made untouched source blocks grow without bound.
  return joinPieces(
    pieces(htmlToTypst(newHtml)).map(
      (p) => available.get(canonicalBlock(p.html))?.shift() ?? p.source,
    ),
  );
}
