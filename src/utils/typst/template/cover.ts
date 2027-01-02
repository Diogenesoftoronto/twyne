// Generated from cover.typ by scripts/build-typst-template.ts.
export default `// Twyne's cover template: the front of a book, or the whole sheet that wraps it.
//
// It expects one dictionary, \`twyne-cover\`, defined just above it
// (src/utils/typst/cover.ts):
//   design   the design's \`cover\` part, and the sign it sets under titles
//   faces    for each role: families, stretch, capital height, small capitals
//   inks     ground, ink and accent; \`on\` for words on the accent, \`mark\` for
//            words in the accent's colour, \`quiet\` for the least of them
//   words    title, subtitle, author, series, house, blurb
//   sheet    the closed book, spine, bleed and slug in points
//   picture, logo   files, with the picture's size in pixels
//   isbn     digits, the text above the bars, and the 95 bars

#let cv = twyne-cover
#let sheet = cv.sheet
#let words = cv.words
#let look = cv.design
#let W = sheet.width * 1pt
#let H = sheet.height * 1pt
#let S = sheet.spine * 1pt
#let bleed = sheet.bleed * 1pt
#let slug = sheet.slug * 1pt
#let wrap = sheet.part == "wrap"
#let ink(name) = rgb(cv.inks.at(name))
#let margin = calc.max(27pt, 0.088 * W)

#set page(
  width: (if wrap { 2 * W + S } else { W }) + 2 * (bleed + slug),
  height: H + 2 * (bleed + slug),
  margin: 0pt, fill: if slug > 0pt { white } else { ink("ground") },
)
#set par(justify: false, spacing: 0pt, leading: 0.5em)
#set text(lang: cv.lang, hyphenate: false, fill: ink("ink"))

// ── Words ─────────────────────────────────────────────────────────────────

#let face(role) = (font: cv.faces.at(role).family, stretch: cv.faces.at(role).stretch * 1%)
#let cap(role) = cv.faces.at(role).cap
// Edges at the capitals and the baseline: what is measured is what is seen.
#let exact = (top-edge: "cap-height", bottom-edge: "baseline")
#let cased(role, body) = if look.titleCase == "upper" { upper(body) } else if look.titleCase == "small" {
  if cv.faces.at(role).smallcaps { smallcaps(all: true, body) } else { upper(body) }
} else { body }
#let titled(size, body, fill: ink("ink")) = text(
  ..face(look.face), ..exact, size: size, weight: look.weight, fill: fill,
  tracking: if look.titleCase == "none" { -0.005em } else { 0.03em }, cased(look.face, body),
)
#let label(size, body, fill: ink("ink")) = text(..face("label"), ..exact, size: size, weight: 500, tracking: 0.09em, fill: fill, upper(body))
#let prose(size, body, fill: ink("ink"), style: "normal") = text(..face("text"), size: size, fill: fill, style: style, body)

// How far a line reaches below its baseline, for each point of its size.
#let depth(line) = measure(text(..face(look.face), top-edge: "baseline", bottom-edge: "bounds", size: 100pt, weight: look.weight, cased(look.face, line))).height / 100pt

#let given = words.title.split("\\n").map(line => line.trim()).filter(line => line != "")
#let by-hand = given.len() > 1
#let parts = if by-hand { given } else { words.title.split(regex("\\\\s+")).filter(part => part != "") }

// Every way to set the title on a number of lines, each as even as it can be.
// Lines a writer broke by hand stay as they are.
#let settings(most) = {
  if parts.len() == 0 { return () }
  if by-hand { return (parts,) }
  let widths = parts.map(part => measure(titled(100pt, part)).width / 1pt)
  let space = 100 * 0.25
  let sums = (0,)
  for width in widths { sums.push(sums.last() + width) }
  let long(from, to) = sums.at(to) - sums.at(from) + space * (to - from - 1)
  let n = parts.len()
  range(1, calc.min(most, n) + 1).map(count => {
    let goal = (sums.last() + space * (n - count)) / count
    // best.at(j): the least unevenness of the first j words, and its breaks.
    let best = range(n + 1).map(j => if j == 0 { (0.0, (0,)) } else { none })
    for line in range(count) {
      best = range(n + 1).map(j => {
        let found = none
        for i in range(j) {
          let before = best.at(i)
          if before == none { continue }
          let cost = before.at(0) + calc.pow((long(i, j) - goal) / 100, 2)
          if found == none or cost < found.at(0) { found = (cost, before.at(1) + (j,)) }
        }
        found
      })
    }
    let breaks = best.at(n)
    if breaks == none { none } else {
      range(count).map(at => parts.slice(breaks.at(1).at(at), breaks.at(1).at(at + 1)).join(" "))
    }
  }).filter(lines => lines != none)
}

// The title at one size on the lines that let it be largest inside a box.
#let title-block(width, height, most: 5, largest: 0.3, gap: 0.42, align-to: left, fill: ink("ink")) = {
  let best = none
  for lines in settings(most) {
    let widest = calc.max(..lines.map(line => measure(titled(100pt, line)).width / 1pt), 1)
    let low = depth(lines.last())
    let tall = lines.len() * cap(look.face) + (lines.len() - 1) * gap + low
    let size = calc.min(100pt * (width / 1pt) / widest, height / tall, largest * W)
    if best == none or size > best.size * 1.04 { best = (size: size, lines: lines, low: low) }
  }
  if best == none { return none }
  let size = best.size * look.scale
  block(width: width, inset: (bottom: best.low * size), align(align-to, stack(dir: ttb, spacing: gap * size, ..best.lines.map(line => titled(size, line, fill: fill)))))
}

// The title on lines that each fill the width, like a poster set in wood type.
#let title-poster(width, height, fill: ink("ink")) = {
  let gap = 0.052 * W
  let options = settings(7).map(lines => {
    let sizes = lines.map(line => 100pt * (width / 1pt) / calc.max(1, measure(titled(100pt, line)).width / 1pt))
    // One short word among long ones does not shout.
    let least = calc.min(..sizes)
    sizes = sizes.map(size => calc.min(size, 2.1 * least))
    let total = sizes.sum() * cap(look.face) + (lines.len() - 1) * gap
    (lines: lines, sizes: sizes, total: total)
  })
  if options.len() == 0 { return none }
  let fitting = options.filter(option => option.total <= height)
  let chosen = if fitting.len() > 0 { fitting.sorted(key: option => option.total).last() } else {
    let least = options.sorted(key: option => option.total).first()
    let by = (height - (least.lines.len() - 1) * gap) / (least.total - (least.lines.len() - 1) * gap)
    (..least, sizes: least.sizes.map(size => size * by))
  }
  block(
    inset: (bottom: depth(chosen.lines.last()) * chosen.sizes.last() * look.scale),
    stack(dir: ttb, spacing: gap, ..chosen.lines.zip(chosen.sizes).map(((line, size)) => titled(size * look.scale, line, fill: fill))),
  )
}

// Words as large as \`size\`, smaller when the room is less.
#let fitted(make, size, width) = {
  let wide = measure(make(size)).width
  make(if wide > width { size * (width / wide) } else { size })
}

// ── Signs and pictures ────────────────────────────────────────────────────

#let sign(name, size, fill) = {
  let said(font, body, by: 1) = text(font: font, size: size * by, fill: fill, weight: 400, body)
  if name == "asterism" { said("Libertinus Serif", "⁂") }
  else if name == "fleuron" { said(("EB Garamond", "DejaVu Sans Mono"), "❦", by: 1.2) }
  else if name == "square" { box(width: size * 0.45, height: size * 0.45, fill: fill) }
  else if name == "dots" { said("Libertinus Serif", "·", by: 1.6) }
  else { said("DejaVu Sans Mono", "✦") }
}
// The swelled rule of a title page.
#let swell(w, t, fill) = box(width: w, height: t, curve(
  fill: fill,
  curve.move((0pt, t / 2)),
  curve.cubic((w * 0.3, t / 2), (w * 0.42, 0pt), (w / 2, 0pt)),
  curve.cubic((w * 0.58, 0pt), (w * 0.7, t / 2), (w, t / 2)),
  curve.cubic((w * 0.7, t / 2), (w * 0.58, t), (w / 2, t)),
  curve.cubic((w * 0.42, t), (w * 0.3, t / 2), (0pt, t / 2)),
  curve.close(),
))

#let pictured = cv.picture != none and look.picture != "none"
#let full = pictured and look.picture == "full"
#let photo(width, height) = block(width: width, height: height, {
  // How large it is printed decides whether it has enough pixels.
  [#metadata((kind: "picture", width: width / 1pt, height: height / 1pt))<twyne-mark>]
  image(cv.picture.path, width: width, height: height, fit: "cover", alt: "")
})
#let house-mark(height, fill: ink("ink")) = {
  if cv.logo != none { image(cv.logo.path, height: height, alt: words.house) }
  else if words.house != "" { label(height * 0.36, words.house, fill: fill) }
}

// ── Five covers ───────────────────────────────────────────────────────────
//
// Each has a ground, which may run on over spine and back, and a front. The
// front draws in a box as large as the cut cover; \`out\` is how far it may
// paint beyond it at the top, right and foot.

#let author-line(size, width, fill: ink("ink")) = fitted(size => label(size, words.author, fill: fill), size, width)

// Title in lines of full width, author at the foot, one heavy rule.
#let stack-front(out) = {
  let avail = W - 2 * margin
  let low = H - margin
  let author = author-line(0.042 * W, avail)
  if full {
    place(top + left, dx: 0pt, dy: 0pt, photo(W + out, H + out))
    // Words stand on the ground's own colour; the picture opens between them.
    place(top + left, dy: -out, rect(width: W + out, height: H + 2 * out, fill: gradient.linear(
      angle: 90deg, (ink("ground"), 0%), (ink("ground").transparentize(4%), 40%), (ink("ground").transparentize(100%), 58%),
      (ink("ground").transparentize(100%), 74%), (ink("ground").transparentize(6%), 90%), (ink("ground"), 100%),
    )))
  }
  place(top + left, dx: margin, dy: margin, block(width: avail, {
    if words.series != "" { label(0.026 * W, words.series, fill: ink("mark")); v(0.08 * W) }
    let room = (if pictured { 0.36 } else { 0.6 }) * H
    title-poster(avail, room)
    if words.subtitle != "" { v(0.075 * W); prose(0.045 * W, words.subtitle, style: "italic") }
  }))
  if pictured and not full {
    let from = 0.52 * H
    place(top + left, dx: margin, dy: from, photo(avail, low - from - 0.11 * W))
  } else if not full {
    place(top + left, dx: margin, dy: low - 0.11 * W, rect(width: avail, height: 0.018 * W, fill: ink("accent")))
  }
  place(top + left, dx: margin, dy: low - measure(author).height, author)
}

// Everything on one axis inside a double frame.
#let classic-front(out) = {
  let inset = 0.55 * margin
  let frame(w, h) = {
    place(top + left, rect(width: w, height: h, stroke: 1.5pt + ink("accent")))
    place(top + left, dx: 4pt, dy: 4pt, rect(width: w - 8pt, height: h - 8pt, stroke: 0.5pt + ink("accent")))
  }
  let head(room, most) = {
    if words.series != "" { label(0.022 * W, words.series, fill: ink("mark")); v(0.07 * W) }
    title-block(room, most, most: 5, largest: 0.155, align-to: center)
    if words.subtitle != "" { v(0.055 * W); block(width: room, prose(0.04 * W, words.subtitle, style: "italic")) }
    v(0.06 * W)
    swell(0.3 * W, 0.009 * W, ink("accent"))
  }
  let author(room) = if words.author != "" { author-line(0.036 * W, room) }
  if full {
    place(top + left, dy: -out, photo(W + out, H + 2 * out))
    // A printed label on the picture, as on a book bound in patterned paper.
    let w = 0.76 * W
    let room = w - 0.16 * W
    let said = block(width: w, inset: (y: 0.09 * W), { set align(center); head(room, 0.24 * H); v(0.06 * W); author(room) })
    let h = measure(said).height
    place(top + left, dx: (W - w) / 2, dy: calc.max(0.1 * H, 0.36 * H - h / 2), block(width: w, height: h, fill: ink("ground"), {
      place(top + left, dx: 5pt, dy: 5pt, frame(w - 10pt, h - 10pt))
      said
    }))
    return
  }
  let room = W - 0.16 * W - 2 * inset
  place(top + left, dx: inset, dy: inset, frame(W - 2 * inset, H - 2 * inset))
  place(top + center, dy: 0.1 * H, align(center, head(room, 0.26 * H)))
  if pictured { place(top + center, dy: 0.48 * H, block(stroke: 0.6pt + ink("accent"), inset: 4pt, photo(0.5 * W, 0.27 * H))) }
  place(bottom + center, dy: if words.house != "" or cv.logo != none { -0.165 * H } else { -0.1 * H }, author(room))
  place(bottom + center, dy: -0.07 * H, house-mark(0.062 * W, fill: ink("mark")))
}

// A band of the second colour runs round the whole book and carries the title.
// The sheet draws ground and band in one piece, so no seam shows at the folds.
#let band-top = 0.49 * H
#let band-height = 0.31 * H
// Patterned paper: the design's own sign, in half drop. \`quiet\` lists the
// rectangles where words stand; there the paper is bare.
#let band-ground(width, quiet) = {
  let step = 0.066 * W
  let dot = box(sign(look.sign, 0.034 * W, ink("accent")))
  let size = measure(dot)
  let half = calc.max(size.width, size.height) / 2 + 3pt
  for row in range(calc.ceil((H + 2 * bleed) / step)) {
    for column in range(calc.ceil(width / step) + 1) {
      let x = (column + if calc.odd(row) { 0.5 } else { 0 }) * step
      let y = (row + 0.5) * step
      if quiet.any(((x0, y0, x1, y1)) => x + half > x0 and x - half < x1 and y + half > y0 and y - half < y1) { continue }
      place(top + left, dx: x - size.width / 2, dy: y - size.height / 2, dot)
    }
  }
}
#let band-front(out) = {
  let avail = W - 2 * margin
  if pictured and not full { place(top + left, dx: margin, dy: margin, photo(avail, band-top - 2 * margin)) }
  let inner = 0.06 * W
  let foot = if words.author != "" { author-line(0.036 * W, avail, fill: ink("on")) }
  let taken = 2 * inner + 0.09 * W + if words.subtitle != "" { 0.08 * W } else { 0pt } + if words.series != "" { 0.085 * W } else { 0pt }
  place(top + left, dx: margin, dy: band-top + inner, {
    if words.series != "" { label(0.024 * W, words.series, fill: ink("on")); v(0.06 * W) }
    title-block(avail, band-height - taken, most: 3, largest: 0.22, gap: 0.34, fill: ink("on"))
    if words.subtitle != "" { v(0.045 * W); prose(0.038 * W, words.subtitle, style: "italic", fill: ink("on")) }
  })
  if foot != none { place(top + left, dx: margin, dy: band-top + band-height - inner - measure(foot).height, foot) }
}

// The first letter, too large for the cover, or a picture in its place.
#let corner-front(out) = {
  let avail = W - 2 * margin
  let cut = 0.56 * H
  let letter = {
    let first = parts.find(part => lower(part) not in ("the", "a", "an", "la", "le", "les", "el", "der", "die", "das"))
    upper(if first == none { words.title } else { first }).clusters().find(sign => sign.match(regex("[\\\\p{L}\\\\p{N}]")) != none)
  }
  if full { place(top + left, dy: -out, photo(W + out, cut + out)) }
  else if pictured { place(top + left, dx: 0.3 * W, dy: -out, photo(0.7 * W + out, cut + out - 0.03 * H)) }
  else if letter != none {
    let size = (cut + out) * 1.12 / cap(look.face)
    let glyph = text(..face(look.face), top-edge: "bounds", bottom-edge: "bounds", size: size, weight: look.weight, fill: ink("accent"), letter)
    let drawn = measure(glyph)
    let by = calc.min(1, 1.15 * W / drawn.width)
    place(top + left, dy: -out, block(width: W + out, height: cut + out, clip: true, place(top + right, dx: 0.06 * W, dy: -0.045 * H, text(size: size * by, glyph))))
  }
  let author = author-line(0.036 * W, avail)
  place(top + left, dx: margin, dy: cut + 0.045 * W, {
    if words.series != "" { label(0.022 * W, words.series, fill: ink("quiet")); v(0.06 * W) } else { v(0.02 * W) }
    title-block(avail, if words.subtitle != "" { 0.185 * H } else { 0.21 * H }, most: 4, largest: 0.17, gap: 0.38)
    if words.subtitle != "" { v(0.05 * W); block(width: avail, prose(0.04 * W, words.subtitle)) }
  })
  place(top + left, dx: margin, dy: H - margin - measure(author).height, author)
}

// The title runs up a column that the spine shares.
#let column-width = 0.36 * W
#let column-front(out) = {
  if full { place(top + left, dx: column-width, dy: -out, photo(W - column-width + out, H + 2 * out)) }
  let spine = if wrap { S } else { 0pt }
  place(top + left, dx: -spine, dy: -out, rect(width: spine + column-width, height: H + 2 * out, fill: ink("accent")))
  let long = H - 2 * margin
  let title = title-block(long, column-width - 0.13 * W, most: 2, largest: 0.4, gap: 0.36, fill: ink("on"))
  if title != none {
    let turned = rotate(-90deg, reflow: true, title)
    place(top + left, dx: (column-width - measure(turned).width) / 2, dy: margin, box(height: long, align(bottom, turned)))
  }
  let left-edge = column-width + 0.06 * W
  let avail = W - left-edge - 0.75 * margin
  if not full {
    place(top + left, dx: left-edge, dy: margin, block(width: avail, {
      if words.author != "" { author-line(0.036 * W, avail) }
      if words.subtitle != "" { v(0.06 * W); prose(0.046 * W, words.subtitle, style: "italic") }
    }))
    if pictured {
      let from = 0.36 * H
      place(top + left, dx: left-edge, dy: from, photo(avail, H - margin - from - 0.1 * W))
    } else {
      place(bottom + left, dx: left-edge, dy: -margin - 0.09 * W, rect(width: 0.2 * W, height: 0.012 * W, fill: ink("accent")))
    }
    place(bottom + left, dx: left-edge, dy: -margin, { if words.series != "" { label(0.024 * W, words.series) } else { house-mark(0.06 * W) } })
  } else if words.author != "" {
    place(bottom + left, dx: column-width, dy: -margin, block(fill: ink("ground"), inset: (left: 0.06 * W, right: 0.04 * W, y: 0.04 * W), {
      author-line(0.034 * W, avail - 0.05 * W)
      if words.subtitle != "" { v(0.035 * W); prose(0.036 * W, words.subtitle, style: "italic") }
    }))
  }
}

// ── Spine and back ────────────────────────────────────────────────────────

#let spine-ground = if look.system == "column" { "accent" } else { "ground" }
#let spine() = {
  if S <= 0pt { return }
  if not sheet.words { return }
  let fill = if spine-ground == "accent" { ink("on") } else { ink("ink") }
  // A printer wants a sixteenth of an inch free on either side of the fold.
  let free = S - 9pt
  let tall = calc.min(0.46 * S, free, 0.085 * W)
  let title(by) = titled(by * tall / cap(look.face), given.join(" "), fill: fill)
  let author(by) = label(by * 0.66 * tall / cap("label"), words.author, fill: if look.system == "band" { ink("on") } else { fill })
  let down(body, y) = {
    let turned = rotate(90deg, reflow: true, body)
    place(top + left, dx: (S - measure(turned).width) / 2, dy: y, turned)
  }
  let head = 0.05 * H
  let mark = if cv.logo != none { house-mark(calc.min(0.7 * S, 0.09 * W), fill: fill) }
  if mark != none and measure(mark).width > free { mark = image(cv.logo.path, width: free, alt: words.house) }
  if mark != none { place(bottom + left, dx: (S - measure(mark).width) / 2, dy: -head, mark) }
  let foot = H - head - if mark != none { measure(mark).height + 0.04 * H } else { 0pt }
  if look.system == "band" {
    let room = band-top - 1.7 * head
    let by = calc.min(1, room / calc.max(1pt, measure(title(1)).width))
    down(title(by), head)
    if words.author != "" {
      let long = calc.max(1pt, measure(author(1)).width)
      let by = calc.min(1, (band-height - 1.4 * head) / long)
      down(author(by), band-top + (band-height - by * long) / 2)
    }
    return
  }
  // The title from the head, the author from the foot.
  let wide = measure(title(1)).width
  let other = if words.author != "" { measure(author(1)).width } else { 0pt }
  let gap = if words.author != "" { 0.06 * H } else { 0pt }
  let by = calc.min(1, (foot - head - gap) / calc.max(1pt, wide + other))
  down(title(by), head)
  if words.author != "" { down(author(by), foot - by * other) }
}

#let bars() = {
  // Two inches by 1.2, which is also what a printer keeps free for its own.
  let (w, h) = (144pt, 86.4pt)
  block(width: w, height: h, fill: white, if cv.isbn != none {
    set text(font: "IBM Plex Mono", size: 7.4pt, fill: black, weight: 400, tracking: 0pt)
    // Nominal size: a bar is a third of a millimetre.
    let unit = 0.33mm
    let start = (w - 95 * unit) / 2 + 2 * unit
    place(top + center, dy: 7pt, text(size: 7pt, "ISBN " + cv.isbn.text))
    let top-edge = 18pt
    let high = 50pt
    let at = 0
    let runs = cv.isbn.bars.matches(regex("1+"))
    for run in runs {
      // Guard bars reach down between the figures.
      let guard = run.start < 3 or run.start >= 92 or (run.start >= 45 and run.start < 50)
      place(top + left, dx: start + run.start * unit, dy: top-edge, rect(width: (run.end - run.start) * unit, height: high + if guard { 5pt } else { 0pt }, fill: black))
    }
    let digits = cv.isbn.digits
    let figures(from, to, x, width) = place(top + left, dx: x, dy: top-edge + high + 2.5pt, box(width: width, {
      let group = digits.slice(from, to).clusters()
      grid(columns: (1fr,) * group.len(), align: center, ..group)
    }))
    place(top + left, dx: start - 8 * unit, dy: top-edge + high + 2.5pt, digits.at(0))
    figures(1, 7, start + 3 * unit, 42 * unit)
    figures(7, 13, start + 50 * unit, 42 * unit)
  })
}

// What the back says, as large as its room allows.
#let blurb() = {
  let said = words.blurb.split(regex("\\\\n\\\\s*\\\\n")).map(part => part.trim()).filter(part => part != "")
  if said.len() == 0 { return none }
  let low = if look.system == "band" { band-top - 0.04 * H } else { 0.97 * H - 86.4pt - 18pt }
  let lines(part) = part.split("\\n").join(linebreak())
  let make(size) = block(width: W - 2 * margin, {
    set par(leading: 0.62em, spacing: 1.15em)
    let rest = said
    // A short first line speaks before the rest explains.
    if said.first().len() < 160 and said.len() > 1 {
      text(..face(look.face), size: 1.5 * size, weight: look.weight, { set par(leading: 0.5em); lines(said.first()) })
      parbreak()
      v(0.35em)
      rest = said.slice(1)
    }
    for part in rest { prose(size, lines(part)); parbreak() }
  })
  let size = 11.5pt
  while size > 7.5pt and measure(make(size)).height > low - margin { size -= 0.25pt }
  let made = make(size)
  (body: made, height: measure(made).height, size: size)
}
#let back(said) = {
  if said != none {
    if said.size < 8.5pt { [#metadata((kind: "crowded", size: said.size / 1pt))<twyne-mark>] }
    place(top + left, dx: margin, dy: margin, said.body)
  }
  place(bottom + left, dx: margin, dy: -margin, house-mark(0.075 * W))
  // The till reads the lower corner beside the spine.
  if cv.isbn != none { place(bottom + right, dx: -18pt, dy: -18pt, bars()) }
}

// ── The sheet ─────────────────────────────────────────────────────────────

#context {
  let front = (stack: stack-front, classic: classic-front, band: band-front, corner: corner-front, column: column-front).at(look.system)
  let at(x, body) = place(top + left, dx: slug + bleed + x, dy: slug + bleed, block(width: W, height: H, body))
  let whole = (if wrap { 2 * W + S } else { W }) + 2 * bleed
  if slug > 0pt { place(top + left, dx: slug, dy: slug, rect(width: whole, height: H + 2 * bleed, fill: ink("ground"))) }
  let said = if wrap { blurb() }
  if look.system == "band" {
    let quiet = if wrap {
      let mark = house-mark(0.075 * W)
      let size = if mark == none { none } else { measure(mark) }
      (
        (bleed + W, 0pt, bleed + W + S, H + 2 * bleed),
        if said != none { (bleed + 0.6 * margin, 0pt, bleed + W - 0.6 * margin, bleed + margin + said.height + 0.4 * margin) },
        if size != none { (bleed + margin - 8pt, bleed + H - margin - size.height - 8pt, bleed + margin + size.width + 8pt, bleed + H - margin + 8pt) },
        if cv.isbn != none { (bleed + W - 18pt - 144pt - 6pt, bleed + H - 18pt - 86.4pt - 6pt, bleed + W, bleed + H) },
      ).filter(area => area != none)
    } else { () }
    let start = if wrap { bleed + W + S } else { 0pt }
    if pictured and not full { quiet.push((start + margin - 6pt, bleed + margin - 6pt, start + W - margin + 6pt, bleed + band-top - margin + 6pt)) }
    place(top + left, dx: slug, dy: slug, block(width: whole, height: H + 2 * bleed, clip: true, {
      if wrap or not full { band-ground(whole, quiet) }
      if full { place(top + left, dx: start, photo(W + bleed, H + 2 * bleed)) }
      place(top + left, dy: bleed + band-top, rect(width: whole, height: band-height, fill: ink("accent")))
    }))
  }
  if wrap {
    at(0pt, back(said))
    at(W + S, front(bleed))
    at(W, block(width: S, height: H, spine()))
  } else { front(0pt) }
  if slug > 0pt {
    // White again outside the bleed, then lines to cut and fold by.
    let page = (width: whole + 2 * slug, height: H + 2 * (bleed + slug))
    for (x, y, w, h) in ((0pt, 0pt, page.width, slug), (0pt, page.height - slug, page.width, slug), (0pt, 0pt, slug, page.height), (page.width - slug, 0pt, slug, page.height)) {
      place(top + left, dx: x, dy: y, rect(width: w, height: h, fill: white))
    }
    let hair = 0.25pt + black
    let far = slug - 3pt
    for x in (slug + bleed, page.width - slug - bleed) {
      place(top + left, dx: x, dy: 0pt, line(angle: 90deg, length: far, stroke: hair))
      place(top + left, dx: x, dy: page.height - far, line(angle: 90deg, length: far, stroke: hair))
    }
    for y in (slug + bleed, page.height - slug - bleed) {
      place(top + left, dx: 0pt, dy: y, line(length: far, stroke: hair))
      place(top + left, dx: page.width - far, dy: y, line(length: far, stroke: hair))
    }
    for x in (slug + bleed + W, slug + bleed + W + S) {
      place(top + left, dx: x, dy: 0pt, line(angle: 90deg, length: far, stroke: (paint: black, thickness: 0.25pt, dash: "dashed")))
      place(top + left, dx: x, dy: page.height - far, line(angle: 90deg, length: far, stroke: (paint: black, thickness: 0.25pt, dash: "dashed")))
    }
    place(top + left, dx: slug + bleed + 8pt, dy: 6pt, text(font: "IBM Plex Mono", size: 5.5pt, fill: black, cv.note))
  }
}
`;
