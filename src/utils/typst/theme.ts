import {
  DEFAULT_LAYOUT,
  resolveColumnGap,
  resolveColumns,
  resolveMargins,
  resolvePageSetup,
} from "../../types";
import type { ExportPayload } from "../exchange";
import { typstString } from "./string";
import { typstDecorations } from "./decorative-assets";
import { pageBorderTileCounts } from "../page-ornaments";
import { kitStyles } from "./kits";

/** Editorial proof styling, including the exported paper colour. */
export const TYPST_EDITORIAL_STYLES = `
#set text(font: ("Lora", "Libertinus Serif"), size: 13.5pt, fill: rgb("#1f1b16"), lang: "en", number-type: "old-style")
// Typst leading is the gap between line boxes. Paragraph spacing must exceed
// it so a paragraph boundary is visibly larger than an ordinary line break.
#set par(leading: 0.8em, spacing: 1.2em, justify: true)
#set heading(numbering: none)
#show heading: set text(font: ("Libre Baskerville", "Libertinus Serif"), weight: 700)
#show heading: set par(justify: false, leading: 0.4em, spacing: 0.45em)
#show heading.where(level: 1): set text(size: 30pt, tracking: -0.01em)
#show heading.where(level: 1): it => block(sticky: true, width: 100%, above: 48pt, below: 24pt)[
  #set align(center)
  #block(above: 0pt, below: 0pt, it.body)
  #block(above: 9pt, below: 0pt, text(font: "DejaVu Sans Mono", size: 12pt, fill: rgb("#c1272d"), "✦"))
]
#show title: set text(font: ("Libre Baskerville", "Libertinus Serif"), weight: 700, size: 30pt, tracking: -0.01em)
#show title: set par(justify: false, leading: 0.4em, spacing: 0.45em)
#show title: it => block(sticky: true, width: 100%, above: 48pt, below: 24pt)[
  #set align(center)
  #block(above: 0pt, below: 0pt, it.body)
  #block(above: 9pt, below: 0pt, text(font: "DejaVu Sans Mono", size: 12pt, fill: rgb("#c1272d"), "✦"))
]
#show heading.where(level: 2): set text(size: 18pt)
#show heading.where(level: 2): set block(sticky: true, above: 36pt, below: 16pt)
#show heading.where(level: 3): set text(font: ("DM Sans", "DM Sans 9pt"), size: 9pt, tracking: 0.32em, fill: rgb("#c1272d"))
#show heading.where(level: 3): it => block(sticky: true, above: 28pt, below: 12pt, upper(it.body))
#show heading.where(level: 4): set block(sticky: true, above: 24pt, below: 10pt)
#show heading.where(level: 5): set block(sticky: true, above: 20pt, below: 9pt)
#show heading.where(level: 6): set block(sticky: true, above: 18pt, below: 8pt)
#show link: set text(fill: rgb("#2c4a7c"))
#show link: underline.with(stroke: 0.75pt, offset: 2pt)
#show quote.where(block: true): it => block(width: 100%, inset: (x: 1.25em, y: 0.4em), stroke: (left: 2.25pt + rgb("#c1272d")), above: 1.2em, below: 1.2em)[
  #set text(font: ("Libre Baskerville", "Libertinus Serif"), size: 1.25em, fill: rgb("#4a3f33"), style: "italic")
  #set par(leading: 0.55em, spacing: 0.45em, justify: false)
  #it.body
  #if it.attribution != none { align(right, [— #it.attribution]) }
]
#show raw: set text(font: "DejaVu Sans Mono", size: 0.88em)
#show raw.where(block: true): set text(fill: rgb("#f4ecd8"), size: 10.5pt)
#show raw.where(block: true): set block(width: 100%, fill: rgb("#1f1b16"), inset: (x: 1.25em, y: 1em), radius: 2pt, above: 1em, below: 1em)
#show math.equation: set text(font: "Libertinus Math")
#set list(indent: 1.2em, body-indent: 0.4em)
#set enum(indent: 1.2em, body-indent: 0.4em)
#show list: set par(spacing: 0.45em)
#show enum: set par(spacing: 0.45em)
#set table(inset: (x: 0.8em, y: 0.55em), stroke: 0.75pt + rgb("#ddd0b1"))
#show table: set text(font: ("DM Sans", "DM Sans 9pt"), size: 11.4pt)
#show table: set par(justify: false, spacing: 0.45em)
#show table: it => { show par: it => it; it }
#show figure.caption: set text(font: ("DM Sans", "DM Sans 9pt"), size: 9.36pt, fill: rgb("#4a3f33"))
#show footnote.entry: set text(size: 0.85em, fill: rgb("#4a3f33"))
#set footnote.entry(separator: line(length: 30%, stroke: 0.6pt + rgb("#ddd0b1")))
#set line(stroke: 0.6pt + rgb("#ddd0b1"))
#let twyne-subtitle(body) = block(width: 100%, above: 0pt, below: 24pt)[
  #set align(center)
  #set par(justify: false, leading: 0.5em)
  #text(font: ("Lora", "Libertinus Serif"), size: 17pt, style: "italic", fill: rgb("#4a3f33"), body)
]
#let twyne-kicker(body) = block(sticky: true, width: 100%, above: 0pt, below: 10pt)[
  #set par(justify: false)
  #text(font: ("DM Sans", "DM Sans 9pt"), size: 10pt, weight: 700, tracking: 0.2em, fill: rgb("#c1272d"), smallcaps(body))
]
#let twyne-standfirst(body) = block(width: 100%, above: 0pt, below: 22pt)[
  #set par(justify: false, leading: 0.7em)
  #text(font: ("Lora", "Libertinus Serif"), size: 16.5pt, fill: rgb("#1f1b16"), body)
]
#let twyne-epigraph(attribution: none, body) = block(width: 100%, above: 1.2em, below: 1.6em, inset: (left: 3em, right: 1em))[
  #set par(justify: false, leading: 0.6em)
  #set text(style: "italic", size: 0.92em, fill: rgb("#4a3f33"))
  #body
  #if attribution != none { align(right, text(style: "normal", size: 0.85em)[— #attribution]) }
]
#let twyne-scene-break(style: "ornament") = block(width: 100%, above: 1.6em, below: 1.6em, breakable: false, {
  if style == "rule" { align(center, line(length: 25%)) }
  else if style == "space" { v(2.5em) }
  else { align(center, text(font: "DejaVu Sans Mono", size: 12pt, fill: rgb("#c1272d"), tracking: 0.6em, "✦✦✦")) }
})
#let twyne-abstract(body) = block(width: 100%, above: 0pt, below: 24pt, inset: (x: 2.5em))[
  #set par(justify: true, leading: 0.65em)
  #set text(size: 0.9em)
  #align(center, text(font: ("DM Sans", "DM Sans 9pt"), size: 0.8em, weight: 700, tracking: 0.2em, upper[Abstract]))
  #v(0.4em)
  #body
]
#let twyne-cue(body) = block(sticky: true, width: 100%, above: 1.4em, below: 0pt)[
  #set par(justify: false)
  #align(center, upper(body))
]
#let twyne-direction(body) = block(width: 100%, above: 0.4em, below: 0.4em, inset: (left: 3em))[
  #set par(justify: false)
  #text(style: "italic")[(#body)]
]
#let twyne-code-numbered = false
#let twyne-code(lang: none, highlight: (), numbered: false, body) = {
  show raw.line: it => {
    let marked = highlight.contains(it.number)
    block(width: 100%, above: 0pt, below: 0pt, breakable: false, fill: if marked { rgb("#e8c547").transparentize(65%) } else { none }, outset: (x: 1.25em), {
      if numbered { box(width: 2.2em, align(right, text(fill: rgb("#8a7f6a"), size: 0.85em, str(it.number)))); h(0.9em) }
      it.body
    })
  }
  raw(body, lang: lang, block: true)
}
#let twyne-opening-seen = state("twyne-editorial-opening", false)
#let twyne-opening-depth = state("twyne-editorial-depth", 0)
#let twyne-nested(body) = {
  twyne-opening-depth.update(n => n + 1)
  body
  twyne-opening-depth.update(n => n - 1)
}
#let twyne-initial-parts(body) = {
  if body.func() == smartquote or body.func() == metadata or ("space", "tag").contains(repr(body.func())) {
    (initial: none, prefix: body, rest: [], skip: true)
  } else if body.func() == text and body.has("text") {
    let letters = body.text.clusters()
    let offset = 0
    while offset < letters.len() and (letters.at(offset).trim() == "" or ("“", "‘", "\\"", "'", "«", "‹", "「", "『", "(", "[", "{", "¿", "¡").contains(letters.at(offset))) { offset += 1 }
    if offset == letters.len() { return (initial: none, prefix: body, rest: [], skip: true) }
    if letters.at(offset).match(regex("^[\\\\p{L}\\\\p{N}]")) == none { return (initial: none, prefix: [], rest: body, skip: false) }
    (initial: letters.at(offset), prefix: text(letters.slice(0, offset).join()), rest: text(letters.slice(offset + 1).join()), skip: false)
  } else if body.has("children") and body.children.len() > 0 {
    let prefix = []
    for (index, child) in body.children.enumerate() {
      let first = twyne-initial-parts(child)
      if first.initial != none { return (initial: first.initial, prefix: prefix + first.prefix, rest: first.rest + body.children.slice(index + 1).join(), skip: false) }
      if not first.skip { return (initial: none, prefix: [], rest: body, skip: false) }
      prefix += child
    }
    (initial: none, prefix: body, rest: [], skip: true)
  } else if body.has("child") and body.has("styles") {
    let first = twyne-initial-parts(body.child)
    (initial: first.initial, prefix: body.func()(first.prefix, body.styles), rest: body.func()(first.rest, body.styles), skip: first.skip)
  } else if (strong, emph, underline, strike, super, sub, link).contains(body.func()) {
    let first = twyne-initial-parts(body.body)
    let fields = body.fields()
    let discarded = fields.remove("body")
    let wrap(content) = if body.func() == link { link(fields.dest, content) } else { body.func()(content, ..fields) }
    (initial: first.initial, prefix: wrap(first.prefix), rest: wrap(first.rest), skip: first.skip)
  } else { (initial: none, prefix: [], rest: body, skip: false) }
}
// Keep rich inline styling while finding word boundaries for the side of the
// drop cap. Adjacent marked fragments of one word must stay together.
#let twyne-opening-tokens(body) = {
  if body.func() == text and body.has("text") {
    body.text.matches(regex("\\\\s+|[^\\\\s]+")).map(part => (
      body: text(part.text), space: part.text.trim() == "",
    ))
  } else if body.has("children") {
    body.children.fold((), (tokens, child) => tokens + twyne-opening-tokens(child))
  } else if body.has("child") and body.has("styles") {
    twyne-opening-tokens(body.child).map(token => (
      body: body.func()(token.body, body.styles), space: token.space,
    ))
  } else if (strong, emph, underline, strike, super, sub, link, highlight, smallcaps).contains(body.func()) {
    let fields = body.fields()
    let discarded = fields.remove("body")
    let wrap(content) = if body.func() == link { link(fields.dest, content) } else { body.func()(content, ..fields) }
    twyne-opening-tokens(body.body).map(token => (body: wrap(token.body), space: token.space))
  } else { ((body: body, space: body.func() == [ ].func()),) }
}
#let twyne-opening-line(body) = [#par(body)<twyne-opening-line>]
#let twyne-wrap-opening(initial, body) = layout(bounds => {
  show par: it => it
  let cap = measure(initial)
  let gap = 0.14 * twyne-initial-size
  let width = bounds.width - cap.width - gap
  // Very narrow columns still retain all manuscript content.
  if width < (2em).to-absolute() { return initial + h(gap) + body }
  let tokens = twyne-opening-tokens(body)
  let breaks = tokens.enumerate().filter(pair => pair.at(1).space).map(pair => pair.at(0))
  breaks.push(tokens.len())
  let join(start, end) = tokens.slice(start, end).map(token => token.body).join()
  // Measure with the active font, paragraph leading and actual column width.
  // Binary search bounds the work even for a long opening paragraph.
  let low = 0
  let high = breaks.len()
  while low < high {
    let middle = calc.floor((low + high) / 2)
    let height = measure(block(width: width, above: 0pt, below: 0pt, twyne-opening-line(join(0, breaks.at(middle))))).height
    if height <= cap.height { low = middle + 1 } else { high = middle }
  }
  let end = if low == 0 { breaks.first() } else { breaks.at(low - 1) }
  let next = end
  while next < tokens.len() and tokens.at(next).space { next += 1 }
  let beside = join(0, end)
  let below = join(next, tokens.len())
  block(width: 100%, above: 0pt, below: 0pt, grid(
    columns: (cap.width, 1fr), column-gutter: gap,
    initial,
    twyne-opening-line([#beside#if next < tokens.len() { linebreak(justify: par.justify) }]),
  ))
  if next < tokens.len() {
    v(par.leading, weak: true)
    twyne-opening-line(below)
  }
})
#let twyne-opening(body) = context {
  show par: it => it
  if twyne-opening-depth.get() > 0 or twyne-initial-mode == "off" { body } else {
  let seen = twyne-opening-seen.get()
  twyne-opening-seen.update(true)
  let parts = if seen { (initial: none, prefix: [], rest: body) } else { twyne-initial-parts(body) }
  if parts.initial == none { body } else {
    let initial = if twyne-initial-mode == "illuminated" and upper(parts.initial) == twyne-initial-letter {
      twyne-initial-artwork(parts.initial, twyne-initial-size)
    } else { text(size: twyne-initial-size, weight: 700, top-edge: "bounds", bottom-edge: "bounds", fill: rgb("#c1272d"), parts.initial) }
    twyne-wrap-opening(box(parts.prefix + initial), parts.rest)
  }
  }
}
`.trim();

/** Applied only while typesetting our exact generated helpers, never persisted
 * into the author's source. Local attributes continue to control paragraph style.
 */
export const TYPST_MANUSCRIPT_STYLES = `
#let twyne-grid-cells(body) = {
  if body.func() == grid.cell { (body,) }
  else if body.has("children") { body.children.fold((), (cells, child) => cells + twyne-grid-cells(child)) }
  else { () }
}
#let twyne-unstyled-node = twyne-node
#let twyne-node(tag, attributes, body) = {
  if tag == "p" { context {
    let a = json.decode(attributes)
    let styles = a.at("style", default: "")
    if not styles.contains("line-height") { a.insert("style", styles + ";line-height:1.8") }
    if not a.keys().contains("data-space-after") {
      a.insert("data-space-after", if twyne-opening-depth.get() == 0 { "16.2" } else { "6.075" })
    }
    show par: it => it
    twyne-unstyled-node(tag, json.encode(a), twyne-opening(body))
  } } else if tag == "pre" {
    block(width: 100%, fill: rgb("#1f1b16"), inset: (x: 1.25em, y: 1em), radius: 2pt,
      text(font: "DejaVu Sans Mono", size: 10.5pt, fill: rgb("#f4ecd8"), body))
  } else if tag == "div" and json.decode(attributes).at("data-role", default: "") != "" {
    let a = json.decode(attributes)
    let role = a.at("data-role")
    if role == "subtitle" { twyne-subtitle(body) }
    else if role == "kicker" { twyne-kicker(body) }
    else if role == "standfirst" { twyne-standfirst(body) }
    else if role == "abstract" { twyne-abstract(body) }
    else if role == "character-cue" { twyne-cue(body) }
    else if role == "stage-direction" { twyne-direction(body) }
    else if role == "scene-break" { twyne-scene-break(style: a.at("data-style", default: "ornament")) }
    else if role == "epigraph" { twyne-epigraph(attribution: if a.at("data-attribution", default: "") == "" { none } else { a.at("data-attribution") }, body) }
    else { twyne-unstyled-node(tag, attributes, body) }
  } else if tag == "th" or tag == "td" {
    let a = json.decode(attributes)
    if not a.keys().contains("data-cell-border-color") { a.insert("data-cell-border-color", "#ddd0b1") }
    if tag == "th" and not a.keys().contains("data-cell-background") and not a.at("style", default: "").contains("background-color") { a.insert("data-cell-background", "#ebe1c9") }
    twyne-unstyled-node(tag, json.encode(a), twyne-nested(body))
  } else if tag == "table" {
    set text(font: ("DM Sans", "DM Sans 9pt"), size: 11.4pt)
    set par(justify: false)
    twyne-unstyled-node(tag, attributes, twyne-grid-cells(body).join())
  } else if tag == "li" or tag == "blockquote" {
    twyne-unstyled-node(tag, attributes, twyne-nested(body))
  } else { twyne-unstyled-node(tag, attributes, body) }
}
`.trim();

export function typstPageSetup(
  payload: ExportPayload,
  source?: string,
): string {
  const layout = payload.layout ?? DEFAULT_LAYOUT;
  const page = resolvePageSetup(layout);
  const decoration = typstDecorations(payload, source);
  const size = { small: 40.5, medium: 56.7, large: 74.25 }[
    decoration.settings.size
  ];
  const initialStyles = [
    `#let twyne-initial-mode = ${typstString(decoration.settings.mode)}`,
    `#let twyne-initial-size = ${size}pt`,
    `#let twyne-initial-letter = ${decoration.initial ? typstString(decoration.initial.glyph) : "none"}`,
    `#let twyne-initial-artwork(glyph, size) = ${decoration.initial ? `image(${typstString(decoration.initial.path)}, width: size, height: size, alt: glyph)` : "text(glyph)"}`,
  ].join("\n");
  const frameWidth = page.widthIn * 72 - 36;
  const frameHeight = page.heightIn * 72 - 36;
  const middleWidth = frameWidth - 72;
  const middleHeight = frameHeight - 72;
  const frameImage = (part: string, width: number, height: number) =>
    `image(${typstString(decoration.frame!.slices[part].path)}, width: ${width}pt, height: ${height}pt, fit: "stretch", alt: none)`;
  const tileCounts = pageBorderTileCounts(layout);
  const frameEdge = (part: string, horizontal: boolean) => {
    const count = horizontal ? tileCounts.horizontal : tileCounts.vertical;
    const width = horizontal ? middleWidth / count : 36;
    const height = horizontal ? 36 : middleHeight / count;
    return `stack(dir: ${horizontal ? "ltr" : "ttb"}, spacing: 0pt, ${Array.from({ length: count }, () => frameImage(part, width, height)).join(", ")})`;
  };
  const frameStyles = decoration.frame
    ? `
#let twyne-page-frame = box(width: ${frameWidth}pt, height: ${frameHeight}pt,
  grid(columns: (36pt, ${middleWidth}pt, 36pt), rows: (36pt, ${middleHeight}pt, 36pt), gutter: 0pt,
    ${frameImage("nw", 36, 36)}, ${frameEdge("n", true)}, ${frameImage("ne", 36, 36)},
    ${frameEdge("w", false)}, [], ${frameEdge("e", false)},
    ${frameImage("sw", 36, 36)}, ${frameEdge("s", true)}, ${frameImage("se", 36, 36)}))
`.trim()
    : "";
  const background = decoration.frame
    ? "align(center + horizon, twyne-page-frame)"
    : decoration.border === "none"
      ? "none"
      : 'align(center + horizon, rect(width: 100% - 36pt, height: 100% - 36pt, stroke: 0.6pt + rgb("#cabb9d")))';
  const margin = Object.entries(resolveMargins(layout))
    .map(
      ([key, value]) =>
        // The editor's small screen gutters are not enough for a framed page.
        // Reserve room for the frame and running furniture; larger chosen
        // margins still apply unchanged.
        `${key}: ${Math.max(decoration.frame ? 60 : key === "top" || key === "bottom" ? 54 : 36, Math.min(8, Math.max(0, Number.isFinite(value) ? value : 0)) * 12)}pt`,
    )
    .join(", ");
  const header = payload.header || (layout.runningHeader ? payload.title : "");
  // Clear the frame behind running furniture, like labels printed into a rule.
  const furniture = (body: string) =>
    `#box(fill: rgb("#fbf6e7"), inset: (x: 3pt))[${body}]`;
  const footer = [
    payload.footer ? furniture(`#text(${typstString(payload.footer)})`) : "",
    layout.pageNumbers
      ? `#h(1fr)${furniture('#context counter(page).display("1")')}`
      : "",
  ]
    .filter(Boolean)
    .join(" ");
  return [
    `#set document(title: ${typstString(payload.title)})`,
    initialStyles,
    TYPST_EDITORIAL_STYLES,
    ...(kitStyles(payload.kit) ? [kitStyles(payload.kit)] : []),
    frameStyles,
    `#set columns(gutter: ${resolveColumnGap(layout) * 12}pt)`,
    payload.paperback
      ? '#set page(width: 5.5in, height: 8.5in, margin: (inside: 0.9in, outside: 0.55in, top: 0.65in, bottom: 0.65in), numbering: "1", fill: white)'
      : `#set page(width: ${page.widthIn}in, height: ${page.heightIn}in, columns: ${resolveColumns(layout)}, margin: (${margin}), fill: rgb("#fbf6e7"), background: ${background}, header-ascent: 20%, footer-descent: 20%, header: [${header ? `#set text(font: "Special Elite", size: 8pt, fill: rgb("#4a3f33"))\n#set par(justify: false)\n${furniture(`#text(${typstString(header)})`)}` : ""}], footer: [${footer ? `#set text(font: "Special Elite", size: 8pt, fill: rgb("#4a3f33"))\n#set par(justify: false)\n${footer}` : ""}])`,
  ].join("\n\n");
}
