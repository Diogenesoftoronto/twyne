//! What lies under and along the letters: marker strokes, the tint and rule of
//! a link, the paper under code, and the writer's choice of words. Drawn by
//! hand, because its height follows the letters and not the line.

use super::*;

/// Something a mark lays under its words.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(super) enum Ground {
    /// A marker stroke along the lower part of the letters.
    Marker,
    /// A highlight in a colour the writer picked.
    Color(Hsla),
    /// The paper under code.
    Code,
    /// The tint and the heavy rule of an address.
    Link {
        near: bool,
    },
    Underline(Hsla),
    /// The one thing drawn over the letters.
    Strike(Hsla),
}

/// Top, baseline and bottom of a piece's letters, within its block.
pub(super) fn letters(piece: &Piece, line: &VisualLine) -> [Pixels; 3] {
    let height = piece
        .paint_height
        .or(piece.math_row_height)
        .unwrap_or(line.height);
    let (ascent, descent) = (piece.shape.ascent, piece.shape.descent);
    let baseline = piece.origin.y + (height - ascent - descent) / 2. + ascent;
    [baseline - ascent, baseline, baseline + descent]
}

/// Each stretch of words on a line that shares a ground: its left and right
/// edge, and the letters' top, baseline and bottom.
fn stretches(layout: &ParagraphLayout) -> Vec<(Ground, Pixels, Pixels, [Pixels; 3], Pixels)> {
    let mut stretches: Vec<(Ground, Pixels, Pixels, [Pixels; 3], Pixels)> = Vec::new();
    for line in &layout.lines {
        let pieces = &layout.pieces[line.first..line.last];
        // Space at the end of a line takes no colour.
        let filled = pieces
            .iter()
            .rposition(|piece| !piece.whitespace)
            .map_or(0, |last| last + 1);
        let mut open: Vec<usize> = Vec::new();
        for piece in &pieces[..filled] {
            let mut next = Vec::new();
            for ground in piece.grounds.iter() {
                let right = piece.origin.x + piece.width();
                let running = open
                    .iter()
                    .copied()
                    .find(|&index| stretches[index].0 == *ground);
                if let Some(index) = running
                    && !(*ground == Ground::Code && piece.inset > px(0.))
                {
                    stretches[index].2 = right;
                    next.push(index);
                } else {
                    next.push(stretches.len());
                    stretches.push((
                        *ground,
                        piece.origin.x,
                        right,
                        letters(piece, line),
                        piece.shape.font_size,
                    ));
                }
            }
            open = next;
        }
    }
    stretches
}

pub(super) fn paint_grounds(
    layout: &ParagraphLayout,
    origin: Point<Pixels>,
    colors: &theme::Palette,
    window: &mut Window,
) {
    if layout.pieces.iter().all(|piece| piece.grounds.is_empty()) {
        return;
    }
    for (ground, left, right, [top, baseline, bottom], em) in stretches(layout) {
        let height = bottom - top;
        let area = |from: Pixels, to: Pixels| {
            Bounds::new(
                origin + point(left, from),
                size((right - left).max(px(1.)), to - from),
            )
        };
        match ground {
            Ground::Marker => {
                let ink = rgb(colors.mustard).opacity(0.45);
                window.paint_quad(fill(area(top + height * 0.6, bottom), ink));
            }
            Ground::Color(color) => window.paint_quad(fill(area(top, bottom), color)),
            Ground::Code => {
                let room = em * 0.15;
                window.paint_quad(
                    fill(area(top - room, bottom + room), rgb(colors.sidebar)).corner_radii(px(2.)),
                );
            }
            Ground::Link { near } => {
                let (ink, from, tint, rule) = if near {
                    (rgb(colors.vermilion), 0.58, 0.16, 1.)
                } else {
                    (rgb(colors.cobalt), 0.68, 0.12, 0.55)
                };
                window.paint_quad(fill(area(top + height * from, bottom), ink.opacity(tint)));
                let under = baseline + em * 0.14;
                window.paint_quad(fill(area(under, under + px(2.)), ink.opacity(rule)));
            }
            Ground::Underline(color) => {
                let under = baseline + px(1.);
                window.paint_quad(fill(area(under, under + weight(em)), color));
            }
            Ground::Strike(_) => {}
        }
    }
}

/// How heavy a rule along the words is: whole pixels, as browsers draw it.
fn weight(em: Pixels) -> Pixels {
    (em / 10.).floor().max(px(1.))
}

/// The line through struck words, over the letters.
pub(super) fn paint_strikes(layout: &ParagraphLayout, origin: Point<Pixels>, window: &mut Window) {
    let struck = |piece: &Piece| {
        piece
            .grounds
            .iter()
            .any(|ground| matches!(ground, Ground::Strike(_)))
    };
    if !layout.pieces.iter().any(struck) {
        return;
    }
    for (ground, left, right, [top, baseline, _], em) in stretches(layout) {
        if let Ground::Strike(color) = ground {
            let middle = top + (baseline - top) * (2. / 3.);
            let line = Bounds::new(
                origin + point(left, middle - weight(em) / 2.),
                size((right - left).max(px(1.)), weight(em)),
            );
            window.paint_quad(fill(line, color));
        }
    }
}

/// The colour of chosen words: a drawing-office blue that photographs away.
pub(super) fn selection(colors: &theme::Palette) -> Hsla {
    rgb(0x7fb2e5)
        .opacity(if colors.dark { 0.26 } else { 0.34 })
        .into()
}
