// Generated from twyne.typ by scripts/build-typst-template.ts.
export default `// Twyne's typesetting template.
//
// It expects one dictionary, \`twyne-setting\`, defined just above it:
//   design   the whole design (src/utils/design/model.ts)
//   faces    for each role: families, stretch, cap height, real small caps
//   piece    title, author, house and the other words the furniture prints
//   art      painted letters, page frame and logo, as paths
//   window   a small page to set a specimen on, or none
//   marks    true when the pages will be inspected before they go out
// and \`twyne-files\`, a dictionary from path to image bytes. It is empty when
// the compiler can open the paths itself and filled in a standalone file.
//
// Nothing here knows about a kind of document. The web app and the native app
// compile this same file with the same JSON.

#let twyne-design = twyne-setting.design
#let twyne-piece = twyne-setting.piece
#let twyne-art = twyne-setting.art
#let twyne-size = twyne-design.type.size * 1pt
#let twyne-line = twyne-design.type.leading * 1pt
#let twyne-paint(role) = rgb(twyne-design.colour.at(role))
#let twyne-style(name) = twyne-design.styles.at(name)
#let twyne-picture(path, ..args) = image(twyne-files.at(path, default: path), ..args)

// ── Type ──────────────────────────────────────────────────────────────────

#let twyne-face(role) = {
  let face = twyne-setting.faces.at(role)
  (font: face.family, stretch: face.stretch * 1%)
}
#let twyne-type(style) = (
  ..twyne-face(style.face),
  size: style.size * twyne-size,
  weight: style.weight,
  style: if style.italic { "italic" } else { "normal" },
  tracking: style.tracking * 1em,
  fill: twyne-paint(style.ink),
)
// A typesetter counts from baseline to baseline; Typst counts the gap between
// the capitals of one line and the baseline above. This converts.
#let twyne-gap(style) = calc.max(0, style.leading - twyne-setting.faces.at(style.face).cap) * 1em
#let twyne-text-gap = calc.max(0, twyne-line / twyne-size - twyne-setting.faces.text.cap) * twyne-size
// Room counted from baseline to baseline: 0 is the next line, 1 leaves a line
// empty, less than 0 closes up. \`rise\` is the room above a style's own capitals.
#let twyne-room(lines) = calc.max(0pt, twyne-text-gap + lines * twyne-line)
#let twyne-rise(style) = calc.max(0pt, (1 + style.above) * twyne-line - style.size * twyne-size * twyne-setting.faces.at(style.face).cap)
#let twyne-align(name) = if name == "center" { center } else if name == "right" { right } else { left }

// Small caps drawn by the face when it has them, and scaled capitals when not.
#let twyne-small(role, body) = if twyne-setting.faces.at(role).smallcaps { smallcaps(body) } else {
  text(size: 0.8em, tracking: 0.08em, upper(body))
}
#let twyne-cased(style, body) = {
  if style.case == "upper" { upper(body) } else if style.case == "small" { twyne-small(style.face, body) } else { body }
}
#let twyne-in(style, body) = {
  set text(..twyne-type(style))
  set par(leading: twyne-gap(style), spacing: twyne-gap(style), justify: style.align == "justify", first-line-indent: 0pt)
  set align(twyne-align(style.align))
  twyne-cased(style, body)
}
#let twyne-block(name, body, ..args) = {
  let style = twyne-style(name)
  block(width: 100%, above: twyne-rise(style), below: twyne-room(style.below), ..args, twyne-in(style, body))
}

// The narrowest setting with the same number of lines: no orphaned last word.
#let twyne-balanced(body) = layout(area => {
  let height(width) = measure(block(width: width, body)).height
  let target = height(area.width)
  let (low, high) = (area.width * 0.3, area.width)
  for _ in range(9) {
    let middle = (low + high) / 2
    if height(middle) > target { low = middle } else { high = middle }
  }
  block(width: high + 0.2pt, above: 0pt, below: 0pt, body)
})

// ── Values from the manuscript's attributes ───────────────────────────────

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

// ── Ornaments ─────────────────────────────────────────────────────────────

#let twyne-ornament(name, ink: "accent", size: 12pt) = {
  let fill = twyne-paint(ink)
  let sign(font, words, ..args) = text(font: font, size: size, fill: fill, weight: 400, style: "normal", ..args, words)
  if name == "star" { sign("DejaVu Sans Mono", "✦") }
  else if name == "stars" { sign("DejaVu Sans Mono", "✦✦✦", tracking: 0.6em) }
  else if name == "asterism" { sign("Libertinus Serif", "⁂", size: size * 1.2) }
  else if name == "asterisks" { sign("Libertinus Serif", "* * *", tracking: 0.35em) }
  else if name == "dots" { sign("Libertinus Serif", "· · ·", tracking: 0.5em) }
  else if name == "fleuron" { sign(("EB Garamond", "DejaVu Sans Mono"), "❦", size: size * 1.35) }
  else if name == "hash" { text(fill: fill, "#") }
  else if name == "square" { box(width: size * 0.45, height: size * 0.45, fill: fill) }
  else if name == "rule" { line(length: 25%, stroke: 0.6pt + twyne-paint("rule")) }
  else if name == "swell" {
    // The swelled rule of a title page: fine at the ends, full in the middle.
    let (w, t) = (size * 6, size * 0.14)
    box(width: w, height: t, curve(
      fill: fill,
      curve.move((0pt, t / 2)),
      curve.cubic((w * 0.3, t / 2), (w * 0.42, 0pt), (w / 2, 0pt)),
      curve.cubic((w * 0.58, 0pt), (w * 0.7, t / 2), (w, t / 2)),
      curve.cubic((w * 0.7, t / 2), (w * 0.58, t), (w / 2, t)),
      curve.cubic((w * 0.42, t), (w * 0.3, t / 2), (0pt, t / 2)),
      curve.close(),
    ))
  }
}

// ── Page ──────────────────────────────────────────────────────────────────

#let twyne-page = twyne-design.page
#let twyne-window = twyne-setting.window
#let twyne-measure = {
  let (width, columns) = if twyne-window != none {
    (twyne-window.width - twyne-window.margin.at(1) - twyne-window.margin.at(3), if twyne-window.columns != none { twyne-window.columns } else { twyne-page.columns })
  } else { (twyne-page.width - twyne-page.inside - twyne-page.outside, twyne-page.columns) }
  (width - (columns - 1) * twyne-page.gutter) / columns * 1pt
}

#let twyne-text-height = if twyne-window != none { (twyne-window.height - twyne-window.margin.at(0) - twyne-window.margin.at(2)) * 1pt } else { (twyne-page.height - twyne-page.top - twyne-page.bottom) * 1pt }

#let twyne-number-word(n) = {
  let low = ("", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen")
  let tens = ("", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety")
  if n < 20 { low.at(n) } else if n < 100 {
    tens.at(calc.quo(n, 10)) + if calc.rem(n, 10) > 0 { "-" + lower(low.at(calc.rem(n, 10))) }
  } else { str(n) }
}

// Fill "{author}" and its kin. Punctuation between two words survives only
// when both words are there, so a missing author leaves no stray slash.
#let twyne-slot(pattern, value) = {
  let filled = none
  let joint = none
  for part in pattern.matches(regex("\\\\{(\\\\w+)\\\\}|[^{]+")) {
    let name = part.captures.first()
    if name == none { joint = part.text; if filled == none and part.start == 0 and not pattern.contains("{") { filled = joint } }
    else {
      let word = value(name)
      if word != none and word != "" and word != [] {
        if joint != none and (filled != none or part.start == joint.len()) { filled += joint }
        filled += word
        joint = none
      }
    }
  }
  filled
}

// Notes for the inspector: where each thing landed on the real pages.
#let twyne-mark(kind, ..more) = if twyne-setting.marks {
  context { let at = here().position(); [#metadata((kind: kind, page: at.page, x: at.x / 1pt, y: at.y / 1pt, ..more.named()))<twyne-mark>] }
}

// Every chapter opening, by page. Only valid inside a context.
#let twyne-chapters() = query(selector(heading.where(level: 1)).or(title))

#let twyne-furniture(which) = context {
  let f = twyne-design.furniture
  let sheet = here().page()
  let folio = counter(page).get().first()
  if twyne-window != none or folio < 1 { return }
  let chapters = twyne-chapters()
  let opens = folio == 1 or chapters.any(it => it.location().page() == sheet)
  let verso = twyne-page.facing and calc.even(sheet)
  let slots = f.at(which + if verso { "Left" } else { "Right" })
  let own = twyne-piece.at(if which == "head" { "header" } else { "footer" }, default: "")
  if own != "" { slots.at(if verso and slots.first().contains("{page}") { 2 } else { 0 }) = own }
  let shown(slot) = {
    if slot.contains("{page}") { f.folios } else if own != "" and slot == own { true } else { f.heads }
  }
  if opens and f.opening != "all" {
    slots = if which == "foot" and f.opening == "folio" { ("", "{page}", "") } else { ("", "", "") }
  }
  let latest(items) = {
    let earlier = items.filter(it => it.location().page() <= sheet)
    if earlier.len() > 0 { earlier.last().body } else { "" }
  }
  let value(name) = {
    if name == "page" { counter(page).display("1") }
    else if name == "pages" { str(counter(page).final().first()) }
    else if name == "chapter" { latest(chapters) }
    else if name == "section" { latest(query(heading.where(level: 2))) }
    else if name == "surname" { twyne-piece.author.split(" ").last() }
    else if name == "TITLE" { upper(twyne-piece.title) }
    else { twyne-piece.at(name, default: "") }
  }
  let style = twyne-style("furniture")
  let clear(body) = if twyne-page.border != "none" and twyne-design.colour.printPaper {
    // Clear the frame behind the words, like a label printed into a rule.
    box(fill: twyne-paint("paper"), inset: (x: 3pt), body)
  } else { body }
  let words = slots.map(slot => {
    let filled = if slot != "" and shown(slot) { twyne-slot(slot, value) }
    if filled != none { clear(twyne-cased(style, filled)) }
  })
  // A place that asks for words the piece does not have.
  let bare = for (slot, word) in slots.zip(words) {
    if slot != "" and word == none and not slot.contains("{page}") and shown(slot) { twyne-mark("bare", slot: slot) }
  }
  if words.all(word => word == none) { return bare }
  // Heads stand on the lower edge of their margin, feet hang from the upper.
  if bare != none { place((if which == "head" { bottom } else { top }) + left, bare) }
  set text(..twyne-type(style), hyphenate: false)
  set par(justify: false, leading: twyne-gap(style), first-line-indent: 0pt)
  let (start, middle, end) = words
  let row = if middle != none {
    grid(columns: (1fr, auto, 1fr), column-gutter: 1em, align: (left + bottom, center + bottom, right + bottom), start, middle, end)
  } else if end == none { align(left, start) }
  else if start == none { align(right, end) }
  else {
    let narrow = measure(start).width < measure(end).width
    grid(columns: if narrow { (auto, 1fr) } else { (1fr, auto) }, column-gutter: 1em, align: (left + bottom, right + bottom), start, end)
  }
  let ruled = f.rule == "both" or f.rule == which
  let rule = line(length: 100%, stroke: 0.5pt + twyne-paint("ink"))
  if ruled and which == "head" { stack(spacing: 4pt, row, rule) }
  else if ruled { stack(spacing: 5pt, rule, row) }
  else { row }
}

#let twyne-frame() = {
  let frame = twyne-art.frame
  let piece(part, width, height) = twyne-picture(frame.slices.at(part), width: width, height: height, fit: "stretch", alt: none)
  let (w, h) = (twyne-page.width * 1pt - 108pt, twyne-page.height * 1pt - 108pt)
  let edge(part, across) = stack(
    dir: if across { ltr } else { ttb },
    ..range(if across { frame.across } else { frame.down }).map(_ => if across { piece(part, w / frame.across, 36pt) } else { piece(part, 36pt, h / frame.down) }),
  )
  box(width: w + 72pt, height: h + 72pt, grid(
    columns: (36pt, w, 36pt), rows: (36pt, h, 36pt),
    piece("nw", 36pt, 36pt), edge("n", true), piece("ne", 36pt, 36pt),
    edge("w", false), [], edge("e", false),
    piece("sw", 36pt, 36pt), edge("s", true), piece("se", 36pt, 36pt),
  ))
}
#let twyne-background = {
  if twyne-window != none { none }
  else if twyne-art.frame != none { align(center + horizon, twyne-frame()) }
  else if twyne-page.border == "plain" { align(center + horizon, rect(width: 100% - 36pt, height: 100% - 36pt, stroke: 0.6pt + twyne-paint("rule").darken(8%))) }
}

#set document(title: twyne-piece.title, author: if twyne-piece.author == "" { () } else { (twyne-piece.author,) })
#set columns(gutter: twyne-page.gutter * 1pt)
#set page(
  width: if twyne-window != none { twyne-window.width * 1pt } else { twyne-page.width * 1pt },
  height: if twyne-window != none { auto } else { twyne-page.height * 1pt },
  columns: if twyne-window != none and twyne-window.columns != none { twyne-window.columns } else { twyne-page.columns },
  margin: if twyne-window != none { twyne-window.margin.map(n => n * 1pt).zip(("top", "right", "bottom", "left")).map(((n, side)) => ((side): n)).join() }
    else if twyne-page.facing { (inside: twyne-page.inside * 1pt, outside: twyne-page.outside * 1pt, top: twyne-page.top * 1pt, bottom: twyne-page.bottom * 1pt) }
    else { (left: twyne-page.inside * 1pt, right: twyne-page.outside * 1pt, top: twyne-page.top * 1pt, bottom: twyne-page.bottom * 1pt) },
  fill: if twyne-design.colour.printPaper { twyne-paint("paper") } else { none },
  background: twyne-background,
  header-ascent: twyne-design.furniture.gap * twyne-line,
  footer-descent: twyne-design.furniture.gap * twyne-line,
  header: twyne-furniture("head"),
  footer: twyne-furniture("foot"),
)

// ── Running text ──────────────────────────────────────────────────────────

#let twyne-par = twyne-design.paragraph
#let twyne-indented = twyne-par.style == "indent"
#let twyne-locale = twyne-par.language.split("-")
#set text(
  ..twyne-face("text"),
  size: twyne-size,
  fill: twyne-paint("ink"),
  lang: twyne-locale.first(),
  region: if twyne-locale.len() > 1 { twyne-locale.at(1) } else { none },
  number-type: if twyne-design.type.figures == "old" { "old-style" } else { "lining" },
  hyphenate: if twyne-par.hyphenate { auto } else { false },
  costs: if twyne-par.guard { (widow: 100%, orphan: 100%) } else { (widow: 0%, orphan: 0%) },
)
#set par(
  leading: twyne-text-gap,
  spacing: if twyne-indented { twyne-text-gap } else { twyne-room(twyne-par.space) },
  justify: twyne-par.align == "justify",
  first-line-indent: (amount: if twyne-indented { twyne-par.indent * 1em } else { 0pt }, all: false),
  justification-limits: (tracking: (min: -twyne-par.flex * 1em, max: twyne-par.flex * 1em)),
)
#set par.line(numbering: if twyne-par.lineNumbers > 0 { n => if calc.rem(n, twyne-par.lineNumbers) == 0 { text(size: 0.7em, fill: twyne-paint("secondary"), str(n)) } } else { none })
#set block(spacing: 1.2em)
#show link: set text(fill: twyne-paint("link"))
#show link: it => if twyne-design.links.underline { underline(stroke: 0.75pt, offset: 2pt, it) } else { it }
#show math.equation: set text(font: "Libertinus Math")
#set list(indent: 1.2em, body-indent: 0.4em)
#set enum(indent: 1.2em, body-indent: 0.4em)
#show list: set par(spacing: 0.45em, first-line-indent: 0pt)
#show enum: set par(spacing: 0.45em, first-line-indent: 0pt)
#set line(stroke: 0.6pt + twyne-paint("rule"))

// ── Openings: the title, and the paragraph after it ───────────────────────

// How deep a paragraph is nested, and how many came since the last opening.
// Every paragraph counts itself whether or not it opens anything: a pass over
// the pages can then settle all openings at once.
#let twyne-place = state("twyne-place", (deep: 0, since: 0))
#let twyne-passed = twyne-place.update(at => if at.deep == 0 { (deep: 0, since: at.since + 1) } else { at })
#let twyne-nested(body) = {
  twyne-place.update(at => (deep: at.deep + 1, since: at.since))
  body
  twyne-place.update(at => (deep: at.deep - 1, since: at.since))
}

// Typst only counts headings that are numbered, so chapters count themselves.
#let twyne-chapter = counter("twyne-chapter")

// Matter that belongs to the first title crosses the columns with it. What
// heads a later chapter stays in its column: it would float above the wrong
// words. \`make\` sets the matter, given the room to leave around it.
#let twyne-wide = twyne-design.opening.span and twyne-page.columns > 1 and (twyne-window == none or twyne-window.columns == none)
#let twyne-across(style, make) = {
  let flow() = make((above: twyne-rise(style), below: twyne-room(style.below)))
  if twyne-wide {
    context if twyne-chapter.get().first() <= 1 and twyne-place.get().since == 0 {
      place(top + left, scope: "parent", float: true, clearance: 0pt, block(
        width: 100%, inset: (top: calc.max(0, style.above) * twyne-line, bottom: twyne-room(style.below)),
        make((above: 0pt, below: 0pt)),
      ))
    } else { flow() }
  } else { flow() }
}

// A piece with a title page has already said its title.
#let twyne-apart = twyne-design.front.title and twyne-piece.chapters <= 1 and twyne-window == none

// The author's name comes last among the words around a title: after the
// subtitle or standfirst when the piece has one, else after the title.
#let twyne-signed = state("twyne-signed", false)
#let twyne-byline(place) = if not twyne-apart and twyne-design.opening.byline != "" and twyne-piece.author != "" and twyne-piece.matter == place {
  context if not twyne-signed.get() {
    twyne-signed.update(true)
    let style = twyne-style("byline")
    twyne-across(style, room => block(width: 100%, sticky: true, ..room, twyne-in(style, twyne-slot(twyne-design.opening.byline, name => twyne-piece.at(name, default: "")))))
  }
}
#let twyne-contact() = {
  // The title it stands above is a heading; these lines are not.
  set text(..twyne-face("text"), size: twyne-size, weight: 400, tracking: 0pt, fill: twyne-paint("ink"))
  set par(leading: 0.55em, spacing: 0.55em, justify: false, first-line-indent: 0pt)
  let words = twyne-piece.words
  let about = if words >= 1000 { calc.round(words / 100) * 100 } else { calc.round(words / 10) * 10 }
  grid(
    columns: (1fr, auto), align: (left, right),
    ((twyne-piece.author,) + twyne-piece.lines).filter(line => line != "").join(linebreak()),
    if about > 0 { [about #about words] },
  )
}

#let twyne-title-block(body, nth: 1) = {
  if twyne-apart and nth == 1 { return }
  let o = twyne-design.opening
  let style = twyne-style("title")
  if nth > 1 {
    if o.start == "run" { style.above = calc.max(style.above, 2) }
    if twyne-wide { style.size *= 1.2 / twyne-page.columns }
  }
  let numbered = o.number != "" and twyne-piece.chapters > 1
  let sign = twyne-ornament(o.ornament)
  let title = twyne-in(style, body)
  let words = {
      set align(twyne-align(style.align))
      if numbered {
        let number = twyne-slot(o.number, name => {
          if name == "One" { twyne-number-word(nth) } else if name == "one" { lower(twyne-number-word(nth)) } else if name == "I" { numbering("I", nth) } else { str(nth) }
        })
        twyne-block("number", number)
      }
      block(above: 0pt, below: 0pt, if o.balance { twyne-balanced(title) } else { title })
      if sign != none { block(above: 9pt, below: 0pt, sign) }
  }
  twyne-across(style, room => block(
    sticky: true, width: 100%, breakable: false, ..room,
    {
      twyne-mark("title")
      if o.contact and nth == 1 { block(above: 0pt, below: 0pt, height: 0pt, place(top + left, block(width: 100%, twyne-contact()))) }
      if o.sink > 0 { v(o.sink * twyne-line) }
      // An opening takes whole lines, so its page ends level with the next.
      if twyne-indented and not twyne-wide {
        layout(area => {
          let cap = twyne-setting.faces.text.cap * twyne-size
          let height = measure(block(width: area.width, words)).height
          let whole = calc.ceil((height - cap) / twyne-line - 0.01) * twyne-line + cap
          block(width: 100%, height: calc.max(height, whole), above: 0pt, below: 0pt, align(bottom, words))
        })
      } else { words }
    },
  ))
  if nth == 1 { twyne-byline("") }
}

#show title: it => twyne-title-block(it.body)
#show heading.where(level: 1): it => {
  twyne-chapter.step()
  context {
    let nth = twyne-chapter.get().first()
    let start = twyne-design.opening.start
    // The first opening never breaks: a kicker or epigraph may stand above it.
    if nth > 1 and start == "page" { pagebreak(weak: true) } else if nth > 1 and start == "recto" { pagebreak(weak: true, to: "odd") }
    let number = if it.numbering != none { counter(heading).display(it.numbering) }
    twyne-title-block(if number != none and number != [] { number; h(0.5em); it.body } else { it.body }, nth: nth)
  }
  if twyne-design.opening.each { twyne-place.update(at => (deep: at.deep, since: 0)) }
}

#set heading(numbering: if twyne-design.headings.numbered == "all" { "1.1" } else if twyne-design.headings.numbered == "sections" {
  (..n) => if n.pos().len() > 1 { numbering("1.1", ..n.pos().slice(1)) }
} else { none })
#show heading: it => if it.level == 1 { it } else {
  let style = twyne-style("h" + str(calc.min(6, it.level)))
  let number = if it.numbering != none { counter(heading).display(it.numbering) }
  let words = { if number != none { number; h(0.7em) }; it.body }
  let mark = twyne-mark("heading", level: it.level)
  if style.align == "side" {
    // The words stand in the margin, level with the first line they head.
    let width = calc.max(40, twyne-page.inside - 54) * 1pt
    block(sticky: true, width: 100%, height: 0pt, above: twyne-rise(style), below: 0pt, {
      place(top + left, dx: -(width + 18pt), block(width: width, twyne-in(style, words)))
      mark
    })
  } else {
    block(sticky: true, width: 100%, above: twyne-rise(style), below: twyne-room(style.below), mark + twyne-in(style, words))
  }
}

// Split a paragraph into its first letter and the rest, through any styling.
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
// Words and spaces from the start of a paragraph, each with its styling, and
// whatever follows the first \`limit\` of them untouched. Adjacent marked pieces
// of one word must stay together.
#let twyne-opening-tokens(body, limit) = {
  let again = twyne-opening-tokens
  if limit <= 0 { (tokens: (), rest: body) }
  else if body.func() == text and body.has("text") {
    let parts = body.text.matches(regex("\\\\s+|[^\\\\s]+"))
    let tokens = parts.slice(0, calc.min(limit, parts.len())).map(part => (body: text(part.text), space: part.text.trim() == ""))
    (tokens: tokens, rest: if parts.len() > limit { text(body.text.slice(parts.at(limit).start)) })
  } else if body.has("children") {
    let tokens = ()
    for (index, child) in body.children.enumerate() {
      let next = again(child, limit - tokens.len())
      tokens += next.tokens
      if next.rest != none { return (tokens: tokens, rest: next.rest + body.children.slice(index + 1).join()) }
    }
    (tokens: tokens, rest: none)
  } else {
    let wrap = if body.has("child") and body.has("styles") { content => body.func()(content, body.styles) }
      else if (strong, emph, underline, strike, super, sub, link, highlight, smallcaps).contains(body.func()) {
        let fields = body.fields()
        let discarded = fields.remove("body")
        content => if body.func() == link { link(fields.dest, content) } else { body.func()(content, ..fields) }
      }
    if wrap == none { return (tokens: ((body: body, space: body.func() == [ ].func()),), rest: none) }
    let inner = again(if body.has("child") { body.child } else { body.body }, limit)
    (tokens: inner.tokens.map(token => (body: wrap(token.body), space: token.space)), rest: if inner.rest != none { wrap(inner.rest) })
  }
}
#let twyne-opening-line(body) = [#par(first-line-indent: 0pt, body)<twyne-opening-line>]

// How many tokens fit before \`full\` says the space is used up. Measured with
// the real font, leading and width; the search bounds the work.
#let twyne-fit((tokens, rest), full) = {
  let breaks = tokens.enumerate().filter(pair => pair.at(1).space).map(pair => pair.at(0))
  breaks.push(tokens.len())
  let join(start, end) = tokens.slice(start, end).map(token => token.body).join()
  let (low, high) = (0, breaks.len())
  while low < high {
    let middle = calc.floor((low + high) / 2)
    if full(join(0, breaks.at(middle))) { high = middle } else { low = middle + 1 }
  }
  let end = if low == 0 { breaks.first() } else { breaks.at(low - 1) }
  let next = end
  while next < tokens.len() and tokens.at(next).space { next += 1 }
  (first: join(0, end), rest: if next < tokens.len() { join(next, tokens.len()) + rest } else { rest })
}
// More words than any line of this measure can hold.
#let twyne-line-tokens = 2 * calc.ceil(twyne-measure / twyne-size)

#let twyne-initial-height(lines) = {
  let o = twyne-design.opening
  if o.initialSize > 0 { o.initialSize * 1pt } else {
    (lines - 1) * twyne-line + twyne-setting.faces.text.cap * twyne-size
  }
}
#let twyne-initial(letter, height) = {
  let o = twyne-design.opening
  let drawn = twyne-art.initials.at(upper(letter), default: none)
  if o.initial == "illuminated" and drawn != none {
    twyne-picture(drawn, width: height, height: height, alt: letter)
  } else if o.initialSize > 0 {
    text(..twyne-face(o.initialFace), size: height, weight: 700, top-edge: "bounds", bottom-edge: "bounds", fill: twyne-paint(o.initialInk), letter)
  } else {
    // The capital reaches from the top of the first line to the baseline of
    // the last, whatever the face.
    let size = height / twyne-setting.faces.at(o.initialFace).cap
    text(..twyne-face(o.initialFace), size: size, number-type: "lining", top-edge: "cap-height", bottom-edge: "baseline", fill: twyne-paint(o.initialInk), letter)
  }
}

#let twyne-lead(body, width) = {
  let o = twyne-design.opening
  if o.lead == "words" {
    // Four words and the spaces between them.
    let (tokens, rest) = twyne-opening-tokens(body, 7)
    twyne-small("text", tokens.map(token => token.body).join()) + rest
  } else {
    let split = twyne-fit(twyne-opening-tokens(body, twyne-line-tokens), words => measure(twyne-small("text", words)).width > width)
    let lead = twyne-small("text", split.first)
    lead
    // A line with a long word missing is better short than full of holes.
    if split.rest != none { linebreak(justify: par.justify and measure(lead).width > 0.8 * width); split.rest }
  }
}

// Set the opening beside its letter, then let it run on at full measure.
#let twyne-beside(initial, height, body, width) = {
  show par: it => it
  let cap = measure(initial)
  let gap = height * (if twyne-design.opening.initialSize > 0 { 0.14 } else { 0.1 })
  let narrow = width - cap.width - gap
  // Very narrow columns still keep every word.
  if narrow < (2em).to-absolute() { return initial + h(gap) + body }
  let body = if twyne-design.opening.lead == "none" { body } else { twyne-lead(body, narrow) }
  let lines = calc.ceil(cap.height / twyne-line) + 1
  let split = twyne-fit(twyne-opening-tokens(body, lines * twyne-line-tokens), words => (
    measure(block(width: narrow, above: 0pt, below: 0pt, twyne-opening-line(words))).height > cap.height + 0.01pt
  ))
  // Letter, first lines and the rest are one paragraph, so the next is indented.
  twyne-opening-line({
    box(width: 100%, grid(
      columns: (cap.width, 1fr), column-gutter: gap,
      initial,
      twyne-opening-line([#split.first#if split.rest != none { linebreak(justify: par.justify) }]),
    ))
    if split.rest != none { linebreak(); split.rest }
  })
}

// The first paragraph of the piece, or of each chapter, gets its opening.
#let twyne-opened(body, width) = {
  let o = twyne-design.opening
  let parts = if o.initial == "none" { (initial: none) } else { twyne-initial-parts(body) }
  if parts.initial == none {
    if o.lead == "none" { none } else { twyne-lead(body, width) }
  } else {
    // An opening quotation mark hangs in the margin, level with the first line.
    // The letter beside it is labelled: left loose it would be a paragraph,
    // and would open again.
    let hung = box(parts.prefix)
    let letter(height) = box({ place(top + left, dx: -measure(hung).width, hung); twyne-opening-line(box(twyne-initial(parts.initial, height))) })
    // Beside a short paragraph the letter is no taller than the paragraph.
    let full = twyne-initial-height(o.initialLines)
    let narrow = calc.max((2em).to-absolute(), width - measure(letter(full)).width - 0.1 * full)
    let filled = measure(block(width: narrow, above: 0pt, below: 0pt, twyne-opening-line(parts.rest))).height
    let height = twyne-initial-height(calc.min(o.initialLines, calc.max(2, calc.ceil(filled / twyne-line - 0.1))))
    twyne-beside(letter(height), height, parts.rest, width)
  }
}
// Does the paragraph here open the piece, or its chapter? Needs context. On
// the first pass nothing has a place yet, and nothing opens.
#let twyne-opens() = {
  let o = twyne-design.opening
  if o.initial == "none" and o.lead == "none" { return false }
  let at = twyne-place.get()
  at.deep == 0 and at.since == 0 and query(<twyne-placed>).len() > 0
}

// ── Paragraphs ────────────────────────────────────────────────────────────

// Lines of verse keep their breaks; a line too long for the page hangs.
#let twyne-verse(body) = {
  let lines = ([],)
  let parts = if body.has("children") { body.children } else { (body,) }
  for part in parts {
    if part.func() == linebreak { lines.push([]) } else { lines.at(-1) += part }
  }
  // A stanza stays whole unless it is too long to ask that of a page.
  block(above: 0pt, below: twyne-room(twyne-par.space), breakable: lines.len() > 16, {
    set par(hanging-indent: 2em, spacing: twyne-text-gap, justify: false, first-line-indent: 0pt)
    twyne-mark("verse")
    lines.map(line => par(line)).join()
  })
}

// The label tells the rule for plain paragraphs that this one is dressed.
#let twyne-line-of(body) = [#par(body)<twyne-dressed>]
#let twyne-paragraph(a, styles, body) = context {
  show par: it => it
  let nested = twyne-place.get().deep > 0
  let alignment = styles.at("text-align", default: "")
  let spacing = styles.at("line-height", default: "")
  let before = a.at("data-space-before", default: none)
  let after = a.at("data-space-after", default: none)
  let keep = a.at("data-keep-with-next", default: "false") == "true"
  let opened = if twyne-opens() { twyne-opened(body, twyne-measure) }
  let words = twyne-mark("paragraph") + (if opened != none { opened } else { body }) + twyne-mark("end") + twyne-passed
  set par(leading: calc.max(0, twyne-number(spacing, fallback: 1.8) - 1) * 1em) if spacing != ""
  set par(justify: alignment == "justify") if alignment != ""
  set align(twyne-align(alignment)) if alignment != ""
  if nested or keep or before != none or after != none {
    block(
      above: twyne-number(before, fallback: 0) * 1pt,
      below: if after != none { twyne-number(after) * 1pt } else if nested { 0.45em } else { par.spacing },
      sticky: keep,
      words,
    )
  } else if twyne-par.verse { twyne-verse(body); twyne-passed }
  // A true paragraph: Typst indents it only where it follows another, and
  // carries its notes to the page its lines land on.
  else if alignment in ("center", "right") { set par(first-line-indent: 0pt); twyne-line-of(words) }
  else if twyne-design.opening.initial != "none" and twyne-opens() { words }
  else { twyne-line-of(words) }
}

// Paragraphs written as plain Typst, outside the manuscript's own wrapper.
#show heading: it => { show par: it => it; it }
#show quote: it => { show par: it => it; it }
#show list: it => { show par: it => it; it }
#show enum: it => { show par: it => it; it }
#show table: it => { show par: it => it; it }
#show footnote.entry: it => { show par: it => it; it }
#show par: it => {
  show par: it => it
  // Layout probes and the two parts of an opening must not enter this rule
  // again while they are measured.
  if it.has("label") and (it.label == <twyne-dressed> or it.label == <twyne-opening-line>) { it }
  else { context {
    let opened = if twyne-opens() { twyne-opened(it.body, twyne-measure) }
    if opened != none { opened } else { it }
    twyne-passed
  } }
}

// ── Quotations, breaks and the parts around a title ───────────────────────

#show quote.where(block: true): it => {
  let q = twyne-design.quote
  let style = twyne-style("quote")
  block(
    width: 100%, above: twyne-rise(style), below: twyne-room(style.below),
    inset: (x: q.inset * 1em, y: if q.mark == "rule" { 0.4em } else { 0pt }),
    stroke: if q.mark == "rule" { (left: 2.25pt + twyne-paint("accent")) } else { none },
    twyne-in(style, { it.body; if it.attribution != none { align(right, it.attribution) } }),
  )
}

#let twyne-role(name, body, ..args) = {
  show par: it => it
  twyne-across(twyne-style(name), room => twyne-block(name, twyne-nested(body), ..args, ..room))
}
#let twyne-subtitle(body) = {
  // The title page has said this too.
  if not twyne-apart { twyne-role("subtitle", body) }
  twyne-byline("subtitle")
}
#let twyne-kicker(body) = twyne-role("kicker", body, sticky: true)
#let twyne-standfirst(body) = { twyne-role("standfirst", body); twyne-byline("standfirst") }
#let twyne-epigraph(attribution: none, body) = twyne-role("epigraph", inset: (left: 3em, right: 1em), {
  body
  if attribution != none { align(right, text(style: "normal", size: 0.85em, attribution)) }
})
#let twyne-abstract(body) = twyne-role("abstract", inset: (x: 2.5em), {
  align(center, text(..twyne-face("label"), size: 0.8em, weight: 700, tracking: 0.2em, upper[Abstract]))
  v(0.4em)
  body
})
#let twyne-cue(body) = {
  let style = twyne-style("cue")
  if style.align == "side" {
    let width = calc.max(40, twyne-page.inside - 40) * 1pt
    block(sticky: true, width: 100%, height: 0pt, above: twyne-rise(style), below: 0pt, place(top + left, dx: -(width + 14pt), block(width: width, twyne-in(style, body))))
  } else { twyne-role("cue", body, sticky: true) }
}
#let twyne-direction(body) = twyne-role("direction", inset: (left: 3em), [(#body)])

// A pause fills whole lines when paragraphs do, so that facing pages still
// end on the same one.
#let twyne-pause(lines, body) = block(
  width: 100%, breakable: false,
  above: if twyne-indented { twyne-text-gap } else { twyne-room(0.6) },
  below: if twyne-indented { twyne-text-gap } else { twyne-room(0.6) },
  ..if twyne-indented { (height: (lines - 1) * twyne-line + twyne-setting.faces.text.cap * twyne-size) },
  align(center + horizon, body),
)
#let twyne-scene-break(style: "ornament") = {
  let sign = twyne-ornament(twyne-design.breaks.ornament, ink: twyne-design.breaks.ink)
  twyne-mark("break")
  if style == "space" or (style == "ornament" and sign == none) { if twyne-indented { twyne-pause(1, none) } else { v(2.5em) } }
  else if style == "rule" { twyne-pause(3, line(length: 25%)) }
  else { twyne-pause(3, sign) }
}
// The last mark of the text, before any lists that follow it.
#let twyne-ended = state("twyne-ended", false)
#let twyne-ending() = {
  let end = twyne-design.breaks.end
  if end != "" {
    let sign = twyne-ornament(end)
    context if not twyne-ended.get() { twyne-pause(3, if sign != none { sign } else { end }) }
    twyne-ended.update(true)
  }
}

// ── Notes ─────────────────────────────────────────────────────────────────

#let twyne-endnotes = state("twyne-endnotes", ())
#show footnote.entry: set text(..twyne-type(twyne-style("note")))
#show footnote.entry: set par(leading: twyne-gap(twyne-style("note")), first-line-indent: 0pt)
#set footnote.entry(separator: if twyne-design.notes.rule == "none" { none } else {
  line(length: if twyne-design.notes.rule == "full" { 100% } else { 30% }, stroke: 0.6pt + twyne-paint("rule"))
})
#let twyne-footnote = footnote
#let twyne-endnote(body) = if twyne-design.notes.place == "foot" { twyne-footnote(body) } else {
  twyne-endnotes.update(notes => notes + (body,))
  context super(str(twyne-endnotes.get().len()))
}
#let footnote = if twyne-design.notes.place == "end" { twyne-endnote } else { twyne-footnote }

// ── Code ──────────────────────────────────────────────────────────────────

#let twyne-inks = twyne-setting.code
#let twyne-code-theme = {
  let rule(scope, colour, ..more) = "<dict><key>scope</key><string>" + scope + "</string><key>settings</key><dict><key>foreground</key><string>" + colour + "</string>" + more.pos().join() + "</dict></dict>"
  bytes(
    "<?xml version=\\"1.0\\" encoding=\\"UTF-8\\"?><plist version=\\"1.0\\"><dict><key>name</key><string>Twyne</string><key>settings</key><array><dict><key>settings</key><dict><key>foreground</key><string>"
      + twyne-inks.ink + "</string></dict></dict>"
      + rule("comment, punctuation.definition.comment", twyne-inks.comment, "<key>fontStyle</key><string>italic</string>")
      + rule("keyword, storage, storage.type, markup.heading", twyne-inks.keyword, if twyne-inks.plain { "<key>fontStyle</key><string>bold</string>" } else { "" })
      + rule("string, markup.raw", twyne-inks.string)
      + rule("constant, constant.numeric, constant.language, support.constant", twyne-inks.number)
      + rule("entity.name.function, support.function, entity.name.type, entity.name.class, support.type, entity.name.tag", twyne-inks.name)
      + "</array></dict></plist>",
  )
}
#set raw(theme: twyne-code-theme)
#show raw.where(block: false): set text(..twyne-face("mono"), size: twyne-style("code").size / twyne-design.styles.code.size * 0.88em)
#let twyne-code-pad = if twyne-design.code.ground == "none" { (x: 0pt, y: 0pt) } else { (x: 1.25em, y: 1em) }
#let twyne-marked-lines = state("twyne-marked-lines", none)
#let twyne-code-block(body, highlight: (), numbered: twyne-design.code.numbered) = {
  let ground = twyne-design.code.ground
  let style = twyne-style("code")
  set text(..twyne-type(style), fill: rgb(twyne-inks.ink), hyphenate: false, number-type: "lining", ligatures: false)
  set par(justify: false, leading: twyne-gap(style), first-line-indent: 0pt)
  show raw.line: it => {
    let marked = highlight.contains(it.number)
    if not numbered and not marked { return it.body }
    block(width: 100%, above: 0pt, below: 0pt, fill: if marked { rgb(twyne-inks.marked) } else { none }, outset: (x: twyne-code-pad.x, y: twyne-gap(style) / 2), {
      if numbered { box(width: 1.8em, align(right, text(fill: rgb(twyne-inks.comment), size: 0.85em, str(it.number)))); h(1.1em) }
      it.body
    })
  }
  twyne-mark("code")
  block(
    breakable: not body.has("lines") or body.lines.len() > 18, width: 100%, above: twyne-room(0.3), below: twyne-room(0.3), inset: twyne-code-pad, radius: 2pt,
    fill: if ground == "none" { none } else { rgb(twyne-inks.ground) },
    stroke: if ground == "tint" { 0.6pt + twyne-paint("rule") } else { none },
    body,
  )
}
// The label says the block is already dressed.
#let twyne-code(lang: none, highlight: (), numbered: twyne-design.code.numbered, body) = {
  // Marked lines travel with the block, and the rule below dresses it.
  twyne-marked-lines.update((lines: highlight, numbered: numbered))
  raw(body, lang: lang, block: true)
  twyne-marked-lines.update(none)
}
#show raw.where(block: true): it => context {
  let own = twyne-marked-lines.get()
  if own == none { twyne-code-block(it) } else { twyne-code-block(it, highlight: own.lines, numbered: own.numbered) }
}

// ── Tables ────────────────────────────────────────────────────────────────

#let twyne-thick = 0.9pt + twyne-paint("ink")
#let twyne-thin = 0.5pt + twyne-paint("ink")
#let twyne-hair = 0.5pt + twyne-paint("rule")
#let twyne-table-look(name) = if name == "banded-rows" { "bands" } else if name == "minimal" { "lines" } else if name == "plain" or name == "grid" { name } else { twyne-design.table.rules }
#let twyne-table-pad(look) = if look == "grid" { 4pt } else { (x: 0.6em, y: 0.42em) }
#let twyne-table-stroke(look) = if look == "grid" { twyne-hair } else { (x, y) => if y == 0 { (bottom: if look == "bands" { none } else { twyne-thin }) } }
#let twyne-table-fill(look, header) = (x, y) => {
  if y == 0 and header { if twyne-design.table.head == "tint" { twyne-paint("tint") } else { none } }
  else if look == "bands" and calc.odd(y) == header { none }
  else if look == "bands" { twyne-paint("tint").lighten(45%) }
}
#let twyne-table-text(body) = {
  let style = twyne-style("table")
  set text(..twyne-type(style), number-type: "lining", hyphenate: false)
  set par(justify: false, leading: twyne-gap(style), spacing: 0.45em, first-line-indent: 0pt)
  body
}
#let twyne-table-rules(look) = if look == "lines" { (top: twyne-thick, bottom: twyne-thick) } else if look == "bands" { (top: twyne-thin, bottom: twyne-thin) } else { none }
#set table(inset: twyne-table-pad(twyne-design.table.rules), stroke: twyne-table-stroke(twyne-design.table.rules), fill: twyne-table-fill(twyne-design.table.rules, true))
#show table: it => block(stroke: twyne-table-rules(twyne-design.table.rules), twyne-table-text(it))

#let twyne-grid-cells(body) = {
  if body.func() == grid.cell { (body,) }
  else if body.has("children") { body.children.fold((), (cells, child) => cells + twyne-grid-cells(child)) }
  else { () }
}
#let twyne-cell(tag, a, styles, body) = {
  let horizontal = a.at("data-cell-horizontal-alignment", default: styles.at("text-align", default: "left"))
  let vertical = a.at("data-cell-vertical-alignment", default: "top")
  let options = (
    colspan: int(a.at("colspan", default: "1")),
    rowspan: int(a.at("rowspan", default: "1")),
    align: twyne-align(horizontal) + (if vertical == "middle" { horizon } else if vertical == "bottom" { bottom } else { top }),
  )
  let fill = twyne-color(a.at("data-cell-background", default: styles.at("background-color", default: "")))
  if fill != none { options.insert("fill", fill) }
  let line = a.at("data-cell-border-style", default: none)
  if line == "none" { options.insert("stroke", none) }
  else if line != none or "data-cell-border-color" in a or "data-cell-border-width" in a {
    options.insert("stroke", (
      paint: twyne-color(a.at("data-cell-border-color", default: ""), fallback: twyne-paint("rule")),
      thickness: twyne-number(a.at("data-cell-border-width", default: "0.67")) * 0.75pt,
      dash: if line == "dashed" { "dashed" } else if line == "dotted" { "dotted" } else { "solid" },
    ))
  }
  grid.cell(..options, if tag == "th" { metadata("twyne-th") + strong(twyne-nested(body)) } else { twyne-nested(body) })
}
#let twyne-heads(cell) = cell.body.has("children") and cell.body.children.len() > 0 and cell.body.children.first() == metadata("twyne-th")
#let twyne-count(kind) = counter("twyne-" + kind)
#let twyne-caption(kind, words, ..args) = {
  let style = twyne-style("caption")
  let label = if kind != none and twyne-design.figure.numbered {
    twyne-count(kind).step()
    context text(weight: "bold", if kind == "table" { [Table #twyne-count(kind).display()] } else { [Figure #twyne-count(kind).display()] })
    h(0.6em)
  }
  block(width: 100%, above: style.above * twyne-line, below: 0pt, ..args, twyne-in(style, label + words))
}
// Paragraphs of a few plain words leave them where a table can read them.
#let twyne-words(cell) = {
  let found = none
  let walk = (cell.body,)
  while walk.len() > 0 and found == none {
    let it = walk.remove(0)
    if it.func() == metadata and type(it.value) == dictionary and "words" in it.value { found = it.value.words }
    else if it.has("children") { walk = it.children + walk }
    else if it.has("child") { walk = (it.child,) + walk }
    else if it.has("body") and type(it.body) == content { walk = (it.body,) + walk }
  }
  found
}
#let twyne-figures(cell) = {
  let words = twyne-words(cell)
  words != none and words.match(regex("^[-+−–±~<>≈$€£¥\\\\s]*[0-9][0-9.,\\\\s]*(%|‰|[a-zA-Z°µ]{1,3})?$")) != none
}
#let twyne-table(a, body) = context {
  let t = twyne-design.table
  let cells = twyne-grid-cells(body)
  let widths = a.at("data-twyne-column-widths", default: "")
  let columns = if widths == "" { int(a.at("data-twyne-columns", default: "1")) } else { widths.split(",").map(x => if twyne-number(x) > 0 { twyne-number(x) * 0.75pt } else { auto }) }
  let count = if type(columns) == array { columns.len() } else { columns }
  let taken = 0
  let split = 0
  while split < cells.len() and taken < count { taken += cells.at(split).fields().at("colspan", default: 1); split += 1 }
  let simple = cells.all(cell => cell.fields().at("rowspan", default: 1) == 1 and cell.fields().at("colspan", default: 1) == 1)
  let header = split > 0 and cells.slice(0, split).all(twyne-heads) and cells.slice(0, split).all(cell => cell.fields().at("rowspan", default: 1) == 1)
  let look = twyne-table-look(a.at("data-table-style", default: ""))
  let caption = a.at("data-table-caption", default: a.at("data-twyne-caption", default: ""))
  let width = a.at("data-table-width", default: "100%")
  let measured = if width == "auto" { auto } else { twyne-length(width, fallback: 100%) }
  if t.lineUp and simple {
    let first = if header { split } else { 0 }
    // The first column names the rows.
    let numeric = range(count).map(column => {
      if column == 0 { return false }
      let own = range(first, cells.len()).filter(index => calc.rem(index, count) == column)
      own.len() > 0 and own.all(index => twyne-figures(cells.at(index)))
    })
    cells = cells.enumerate().map(((index, cell)) => if numeric.at(calc.rem(index, count)) and cell.at("align", default: left + top) == left + top {
      let fields = cell.fields()
      let inner = fields.remove("body")
      let discarded = fields.remove("align", default: none)
      grid.cell(..fields, align: right + top, inner)
    } else { cell })
  }
  let set-cells(columns) = grid(
    columns: columns, inset: twyne-table-pad(look), stroke: twyne-table-stroke(look), fill: twyne-table-fill(look, header),
    ..if header { (grid.header(repeat: true, ..cells.slice(0, split)),) + cells.slice(split) } else { cells },
  )
  // Every column gets the room its words need and an equal part of the rest.
  let share(area) = {
    let natural = range(count).map(column => calc.max(..range(0, calc.min(cells.len(), 40 * count)).filter(index => calc.rem(index, count) == column).map(index => measure(twyne-table-text(box(inset: (x: 0.6em), cells.at(index).body))).width)))
    let rest = area - natural.sum()
    if rest > 0pt { natural.map(n => n + rest / count) } else { (auto,) * count }
  }
  let drawn = block(above: 0pt, below: 0pt, breakable: true, stroke: twyne-table-rules(look), twyne-table-text(
    if widths == "" and measured != auto and t.full {
      if simple and count > 1 { layout(area => set-cells(share(area.width))) } else { set-cells((1fr,) * count) }
    } else { set-cells(columns) }
  ))
  let words(..args) = if caption != "" { twyne-caption("table", caption, ..args) }
  block(width: measured, above: twyne-room(0.35), below: twyne-room(0.35), breakable: cells.len() > 14 * count, {
    if t.caption == "above" and caption != "" { words(above: 0pt, below: 0.6em, sticky: true) }
    drawn
    if t.caption == "below" { words() }
    twyne-mark("table")
  })
}

// ── Pictures and diagrams ─────────────────────────────────────────────────

// Where a picture should be: crossed out, as a printer marks a gap.
#let twyne-missing(width, alt, why) = box(width: width, height: 9em, layout(area => {
  let line = line.with(stroke: 0.5pt + twyne-paint("secondary"))
  twyne-mark("gap", why: why, width: area.width / 1pt, height: area.height / 1pt)
  place(rect(width: 100%, height: 100%, stroke: 0.5pt + twyne-paint("secondary")))
  place(line(start: (0pt, 0pt), end: (area.width, area.height)))
  place(line(start: (0pt, area.height), end: (area.width, 0pt)))
  let ground = if twyne-design.colour.printPaper { twyne-paint("paper") } else { white }
  block(height: area.height, width: area.width, align(center + horizon, box(fill: ground, inset: 0.5em, text(size: 0.85em, if alt != "" { alt } else { [Picture missing] }))))
}))
#let twyne-image(source, width: 100%, alt: "", why: "") = {
  if source == none { return twyne-missing(width, alt, why) }
  let drawn = if source in twyne-files { twyne-picture(source, width: width, alt: alt) } else { image(source, width: width, alt: alt) }
  if twyne-setting.marks {
    layout(area => {
      let size = measure(block(width: area.width, drawn))
      twyne-mark("picture", source: source, width: size.width / 1pt, height: size.height / 1pt)
      drawn
    })
  } else { drawn }
}
#let twyne-figure(a, body) = {
  let ratio = twyne-number(a.at("data-image-aspect-ratio", default: "0"))
  let width = twyne-number(a.at("data-image-width", default: "100"), fallback: 100) * 1%
  let drawn = if ratio > 0 { layout(size => { set image(height: size.width / ratio, fit: "cover"); body }) } else { body }
  let corners = twyne-design.figure.corners * 1pt
  set image(width: 100%)
  block(width: width, above: twyne-room(0.35), below: twyne-room(0.35), breakable: false, { show image: it => if corners > 0pt { box(clip: true, radius: corners, it) } else { it }; drawn })
}

// ── The manuscript's own nodes ────────────────────────────────────────────

#let twyne-math(source, block: false) = raw(source, block: block)
#let twyne-mermaid(source) = raw(source, block: true)
// Lettering in a diagram is as large as in the tables around it, unless the
// diagram would then leave the page. \`px\` is its width with 16 px lettering.
#let twyne-diagram(path, px: 0, alt: "") = block(width: 100%, above: twyne-room(0.35), below: twyne-room(0.35), breakable: false, align(center, layout(area => {
  let natural = px / 16 * twyne-style("table").size * twyne-size
  let drawn = twyne-picture(path, alt: alt, width: if px > 0 { calc.min(natural, area.width) } else { area.width })
  let tallest = 0.88 * twyne-text-height
  if measure(drawn).height > tallest { twyne-picture(path, alt: alt, height: tallest) } else { drawn }
})))
#let twyne-equation(path, height: 1em, depth: 0em, display: false, alt: "") = if display {
  block(width: 100%, align(center, twyne-picture(path, height: height, alt: alt)))
} else { box(baseline: depth, twyne-picture(path, height: height, alt: alt)) }

// Inline styling a writer gave this one passage. It always wins.
#let twyne-dressed(styles, body) = {
  let color = twyne-color(styles.at("color", default: ""))
  if color != none { body = text(fill: color, body) }
  let background = twyne-color(styles.at("background-color", default: ""))
  if background != none { body = highlight(fill: background, body) }
  let font = styles.at("font-family", default: "").split(",").first().trim().replace("\\"", "").replace("'", "")
  if font != "" {
    let known = twyne-setting.families.at(font, default: none)
    body = if known != none { text(font: known.font, stretch: known.stretch * 1%, body) }
      else { text(font: if font == "monospace" or font == "ui-monospace" { twyne-setting.faces.mono.family } else if font == "serif" { "Libertinus Serif" } else if font == "sans-serif" { twyne-setting.faces.label.family } else { font }, body) }
  }
  let size = twyne-length(styles.at("font-size", default: ""), fallback: none)
  if size != none { body = text(size: size, body) }
  if styles.at("font-weight", default: "") == "bold" { body = strong(body) }
  if styles.at("font-style", default: "") == "italic" { body = emph(body) }
  body
}
#let twyne-rules(raw-style) = {
  let styles = (:)
  for rule in raw-style.split(";") {
    let parts = rule.split(":")
    if parts.len() == 2 { styles.insert(parts.at(0).trim(), parts.at(1).trim()) }
  }
  styles
}
#let twyne-headings = (h1: 1, h2: 2, h3: 3, h4: 4, h5: 5, h6: 6)
#let twyne-node(tag, attributes, body) = {
  let a = json(bytes(attributes))
  let kind = a.at("data-type", default: "")
  let role = a.at("data-role", default: "")
  let styles = twyne-rules(a.at("style", default: ""))
  let dressed = twyne-dressed.with(styles)
  let indent = int(twyne-number(a.at("data-indent", default: "0")))
  let moved(result) = if indent > 0 { pad(left: indent * 18pt, result) } else { result }
  if kind == "page-break" { return pagebreak() }
  if kind == "footnote" { return footnote(a.at("data-endnote-text", default: "")) }
  if kind == "endnote" { return twyne-endnote(a.at("data-endnote-text", default: "")) }
  if tag == "td" or tag == "th" { return twyne-cell(tag, a, styles, dressed(body)) }
  if tag == "p" {
    let words = if body.has("text") { body.text } else if body.has("children") and body.children.len() < 8 and body.children.all(it => it.has("text") or it == [ ]) {
      body.children.map(it => if it.has("text") { it.text } else { " " }).join()
    }
    return { if words != none and words.len() < 24 { metadata((words: words)) }; moved(twyne-paragraph(a, styles, dressed(body))) }
  }
  if tag in twyne-headings {
    // Set the alignment instead of wrapping it round, so a chapter opening
    // stays free to start its own page.
    let words = dressed(body)
    let alignment = styles.at("text-align", default: "")
    return moved(if alignment == "" { heading(level: twyne-headings.at(tag), words) } else { heading(level: twyne-headings.at(tag), align(twyne-align(alignment), words)) })
  }
  if tag == "pre" {
    let code = a.at("data-twyne-code", default: none)
    if code == none { return twyne-code-block(body) }
    let lines = a.at("data-twyne-highlight", default: "").split(",").filter(n => n != "").map(int)
    return twyne-code(lang: a.at("data-twyne-lang", default: none), highlight: lines, code)
  }
  if tag == "div" and role != "" {
    if role == "subtitle" { return twyne-subtitle(body) }
    if role == "kicker" { return twyne-kicker(body) }
    if role == "standfirst" { return twyne-standfirst(body) }
    if role == "abstract" { return twyne-abstract(body) }
    if role == "character-cue" { return twyne-cue(body) }
    if role == "stage-direction" { return twyne-direction(body) }
    if role == "scene-break" { return twyne-scene-break(style: a.at("data-style", default: "ornament")) }
    if role == "epigraph" { return twyne-epigraph(attribution: if a.at("data-attribution", default: "") == "" { none } else { a.at("data-attribution") }, body) }
  }
  let result = if tag == "strong" or tag == "b" { strong(body) }
  else if tag == "em" or tag == "i" { emph(body) }
  else if tag == "u" { underline(body) }
  else if tag == "s" or tag == "del" or tag == "strike" { strike(body) }
  else if tag == "sup" { super(body) }
  else if tag == "sub" { sub(body) }
  else if tag == "mark" { highlight(body) }
  else if tag == "a" { link(a.at("href", default: ""), body) }
  else if tag == "br" { linebreak() }
  else if tag == "hr" { line(length: 100%) }
  else if tag == "blockquote" { quote(block: true, twyne-nested(body)) }
  else if tag == "code" { text(..twyne-face("mono"), body) }
  else if tag == "li" { list.item(if kind == "taskItem" { text(if a.at("data-checked", default: "false") == "true" { "[x] " } else { "[ ] " }) + twyne-nested(body) } else { twyne-nested(body) }) }
  else if tag == "ul" { list(marker: if kind == "taskList" { [] } else { [•] }, ..if body.has("children") { body.children } else { (body,) }) }
  else if tag == "ol" { enum(start: int(calc.clamp(calc.round(twyne-number(a.at("start", default: "1"), fallback: 1)), 1, 1000000)), ..if body.has("children") { body.children.map(item => item.body) } else { (body.body,) }) }
  else if tag == "table" { twyne-table(a, body) }
  else if tag == "caption" { [] }
  else if tag == "figcaption" { twyne-caption("figure", body) }
  else if tag == "figure" { twyne-figure(a, body) }
  else { body }
  result = dressed(result)
  let place = a.at("data-image-align", default: a.at("data-table-alignment", default: styles.at("text-align", default: "")))
  if place == "center" { result = align(center, result) }
  else if place == "right" { result = align(right, result) }
  else if place == "justify" { result = block({ set par(justify: true); result }) }
  moved(result)
}

// ── Letterhead, title page and contents ───────────────────────────────────

#let twyne-logo(height) = if twyne-art.logo != none { twyne-picture(twyne-art.logo.path, height: height, alt: twyne-piece.house) }
#let twyne-letterhead() = {
  let l = twyne-design.letterhead
  if l.place == "none" { return }
  let name = text(..twyne-face("display"), size: 1.35 * twyne-size, weight: twyne-style("title").weight, twyne-piece.house)
  let lines = text(..twyne-face("furniture"), size: 0.85 * twyne-size, fill: twyne-paint("ink"), twyne-piece.lines.filter(line => line != "").join(linebreak()))
  let mark = twyne-logo(l.logo * 1pt)
  set par(justify: false, leading: 0.5em, spacing: 0.6em, first-line-indent: 0pt)
  let head = if l.place == "split" {
    grid(columns: (1fr, auto), align: (left + horizon, right + horizon), { if mark != none { mark } else { name } }, align(right, { if mark != none { block(below: 0.5em, name) }; lines }))
  } else {
    align(twyne-align(l.place), { if mark != none { block(below: 0.7em, mark) }; block(below: 0.45em, name); lines })
  }
  block(width: 100%, above: 0pt, below: twyne-room(1.5), { head; if l.rule { v(0.5 * twyne-line); line(length: 100%, stroke: 0.7pt + twyne-paint("accent")) } })
}
#let twyne-title-page() = {
  let style = twyne-style("title")
  set par(justify: false, first-line-indent: 0pt)
  set align(twyne-align(style.align))
  v(0.22 * twyne-page.height * 1pt)
  if twyne-piece.series != "" { twyne-in(twyne-style("kicker"), align(twyne-align(style.align), twyne-piece.series)); v(0.6 * twyne-line) }
  twyne-balanced(text(..twyne-type(style), size: 1.35 * style.size * twyne-size, { set par(leading: twyne-gap(style)); twyne-cased(style, twyne-piece.title) }))
  if twyne-piece.subtitle != "" { v(0.7 * twyne-line); twyne-balanced(twyne-in(twyne-style("subtitle"), align(twyne-align(style.align), twyne-piece.subtitle))) }
  let sign = twyne-ornament(twyne-design.opening.ornament)
  if sign != none { v(twyne-line); sign }
  if twyne-piece.author != "" { v(1.6 * twyne-line); twyne-in(twyne-style("byline"), align(twyne-align(style.align), twyne-piece.author)) }
  v(1fr)
  let foot = (twyne-logo(twyne-design.letterhead.logo * 1pt), if twyne-piece.house != "" { twyne-in(twyne-style("furniture"), align(twyne-align(style.align), twyne-piece.house)) }, if twyne-piece.date != "" { twyne-in(twyne-style("furniture"), align(twyne-align(style.align), twyne-piece.date)) }).filter(it => it != none)
  if foot.len() > 0 { stack(spacing: 0.7em, ..foot) }
}
#let twyne-contents() = {
  // The one title of a short piece is on the page already; list what is under it.
  let whole = twyne-piece.chapters > 1
  set par(justify: false, first-line-indent: 0pt)
  block(width: 100%, above: 0pt, below: twyne-room(1.2), twyne-in(twyne-style("h2"), [Contents]))
  show outline.entry: it => {
    let level = if whole { it.level } else { it.level - 1 }
    if level < 1 { return }
    let number = it.prefix()
    let lead = level == 1
    block(above: twyne-room(if lead { 0.5 } else { -0.05 }), below: 0pt, link(it.element.location(), {
      set text(fill: twyne-paint("ink"), weight: if lead and it.level > 1 { twyne-style("h2").weight } else { 400 })
      grid(
        columns: (if lead { 0pt } else { (level - 1) * 1.6em }, if number != none and number != [] { 2.2em } else { 0pt }, 1fr, 2em),
        align: (left, left, left, right + bottom),
        [], number, it.element.body,
        text(weight: 400, number-type: "lining", number-width: "tabular", it.page()),
      )
    }))
  }
  show link: it => it
  outline(title: none, depth: if whole { 2 } else { 3 })
}
#let twyne-front() = {
  let front = twyne-design.front
  if front.title { page(columns: 1, header: none, footer: none, background: none, twyne-title-page()) }
  if front.contents {
    if front.title and twyne-page.facing { page(header: none, footer: none, []) }
    page(columns: 1, header: none, footer: none, twyne-contents())
  }
  if front.title or front.contents {
    if twyne-page.facing { pagebreak(weak: true, to: "odd") }
    counter(page).update(1)
  }
  twyne-letterhead()
  if twyne-design.opening.named and not twyne-piece.titled and twyne-piece.title != "" { twyne-title-block(twyne-piece.title) }
}

#show: body => {
  [#metadata(none)<twyne-placed>]
  if twyne-window == none { twyne-front() } else if twyne-window.at("letterhead", default: false) { twyne-letterhead() }
  body
  // A slip is drawn as far as its height; the paper goes on below that.
  if twyne-window != none { v(twyne-window.height * 1pt) } else {
    twyne-ending()
    context {
      let notes = twyne-endnotes.final()
      if notes.len() > 0 { heading(level: 2, [Notes]); enum(..notes) }
    }
  }
}
`;
