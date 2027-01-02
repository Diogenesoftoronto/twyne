//! Fresh ink on the page: it follows its words, dries when the draft is
//! stored, and is painted over the letters without setting them anew.

use super::*;
use crate::{
    editor::wet_ink::{Change, WetInk},
    motion::{self, Level},
};

#[derive(Default)]
pub(super) struct Ink {
    pub(super) state: WetInk,
    dries: Option<Task<()>>,
}

impl RichEditorView {
    /// An accepted change: the host hears of it and the ink goes with its
    /// words. `by_hand` is where the writer stood to set the new ones.
    pub(super) fn transacted(
        &mut self,
        before: RichDocument,
        by_hand: Option<usize>,
        cx: &mut Context<Self>,
    ) {
        if by_hand.is_some() || !self.ink.state.is_dry() {
            let caret = by_hand.unwrap_or(usize::MAX);
            if let Some(change) = Change::between(&before, self.document(), caret) {
                self.ink.state.follow(change, by_hand.is_some());
            }
        }
        cx.emit(RichEditorEvent::Transacted {
            before,
            after: self.snapshot(),
            revision: self.revision(),
        });
    }

    /// The page as it stands is on its way to the disk.
    pub fn draft_captured(&mut self) {
        self.ink.state.capture();
    }

    /// What was captured last is on the disk, or did not get there.
    pub fn draft_stored(&mut self, stored: bool, cx: &mut Context<Self>) {
        if !stored {
            self.ink.state.lost();
            return;
        }
        if !self.ink.state.stored() {
            return;
        }
        let timer = cx.background_executor().timer(motion::level(cx).dry());
        self.ink.dries = Some(cx.spawn(async move |this, cx| {
            timer.await;
            let _ = this.update(cx, |this, cx| {
                this.ink.state.settle();
                cx.notify();
            });
        }));
        cx.notify();
    }

    /// The words that wait to be stored, and those that dry.
    pub fn fresh_ink(&self) -> [Vec<Range<usize>>; 2] {
        self.ink.state.within(&(0..usize::MAX))
    }
}

/// The colors of ink that is wet, and of ink that dries.
pub(super) fn tones(colors: &theme::Palette) -> [Hsla; 2] {
    let ink = rgb(colors.ink);
    let share = if colors.dark { 0.7 } else { 0.72 };
    let wet = theme::mix(rgb(colors.cobalt), ink, share);
    [wet.into(), theme::mix(wet, ink, 0.4).into()]
}

/// Fresh ink on a stretch of the page, or nothing where none is or where the
/// writer asked for stillness.
pub(super) fn on(view: &RichEditorView, page: &Range<usize>, cx: &App) -> Option<FreshInk> {
    if view.ink.state.is_dry() || motion::level(cx) == Level::Still {
        return None;
    }
    let ranges = view.ink.state.within(page);
    ranges
        .iter()
        .any(|ranges| !ranges.is_empty())
        .then(|| FreshInk {
            ranges,
            tones: tones(theme::palette(cx)),
        })
}

pub(super) struct FreshInk {
    ranges: [Vec<Range<usize>>; 2],
    tones: [Hsla; 2],
}

impl FreshInk {
    /// The fresh parts of a piece, in the bytes of its letters.
    pub(super) fn on_piece(&self, piece: &Piece, start: usize) -> Vec<(Range<usize>, Hsla)> {
        if piece.object || piece.whitespace {
            return Vec::new();
        }
        let global = start + piece.range.start..start + piece.range.end;
        let mut parts: Vec<_> = self
            .ranges
            .iter()
            .zip(self.tones)
            .flat_map(|(ranges, tone)| ranges.iter().map(move |range| (range, tone)))
            .filter(|(range, _)| range.start < global.end && range.end > global.start)
            .map(|(range, tone)| {
                let from = range.start.max(global.start) - global.start;
                let to = range.end.min(global.end) - global.start;
                (piece.byte_at(from)..piece.byte_at(to), tone)
            })
            .collect();
        parts.sort_by_key(|(range, _)| range.start);
        parts
    }
}

/// The same letters in the same places, in the colors of fresh ink. `first`
/// is where the shape begins among the bytes the parts are counted in.
pub(super) fn inked(
    shape: &ShapedLine,
    first: usize,
    parts: &[(Range<usize>, Hsla)],
    dry: Hsla,
    window: &Window,
) -> Option<ShapedLine> {
    let length = shape.text.len();
    let mut runs: Vec<TextRun> = Vec::new();
    let font = window.text_style().font();
    let mut run = |len: usize, color: Hsla| {
        if len > 0 {
            runs.push(TextRun {
                len,
                font: font.clone(),
                color,
                background_color: None,
                underline: None,
                strikethrough: None,
            });
        }
    };
    let (mut cursor, mut fresh) = (0, false);
    for (range, tone) in parts {
        let from = range.start.saturating_sub(first).clamp(cursor, length);
        let to = range.end.saturating_sub(first).clamp(from, length);
        run(from - cursor, dry);
        run(to - from, *tone);
        fresh |= to > from;
        cursor = to;
    }
    if !fresh {
        return None;
    }
    run(length - cursor, dry);
    // Only the colors are taken from this line; the letters stay as set.
    let mut inked =
        window
            .text_system()
            .shape_line(shape.text.clone(), shape.font_size, &runs, None);
    *inked = Arc::clone(shape);
    Some(inked)
}
