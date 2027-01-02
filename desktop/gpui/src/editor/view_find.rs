//! Find and replace on the writing surface. Searching and stepping through
//! matches is presentation: no revision, no undo entry, nothing to save. Only
//! the two replace commands change the manuscript, each as one undo step.
use super::*;
use gpui_kit::{BorderStyle, quad};

use crate::find_replace::{
    self, FindQuery, find_in_document, next_match, previous_match, replacements_in_document,
};

#[derive(Default)]
pub(super) struct FindState {
    query: FindQuery,
    matches: Vec<Range<usize>>,
    active: Option<usize>,
    error: Option<String>,
    /// The document revision these matches were found in.
    revision: Option<u64>,
}

/// What the panel shows beside its field. `current` counts from one.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct FindSummary {
    pub current: usize,
    pub count: usize,
    pub error: Option<String>,
}

impl RichEditorView {
    /// A changed query makes its first match active without moving the caret;
    /// repeating the same query keeps the writer's place in the results.
    pub fn set_find_query(&mut self, query: FindQuery, cx: &mut Context<Self>) {
        let preferred = if self.find.query == query {
            self.find.active
        } else {
            Some(0)
        };
        self.find.query = query;
        self.rebuild_find(preferred);
        cx.notify();
    }

    pub fn clear_find(&mut self, cx: &mut Context<Self>) {
        if !self.find.query.search.is_empty() || self.find.error.is_some() {
            self.find = FindState::default();
            cx.notify();
        }
    }

    pub fn find_summary(&mut self) -> FindSummary {
        self.refresh_find();
        FindSummary {
            current: self.find.active.map_or(0, |index| index + 1),
            count: self.find.matches.len(),
            error: self.find.error.clone(),
        }
    }

    /// The active match is selected on the first press; the next press moves
    /// on. The document wraps at either end.
    pub fn find_next(&mut self, cx: &mut Context<Self>) -> bool {
        self.step_find(true, cx)
    }

    pub fn find_previous(&mut self, cx: &mut Context<Self>) -> bool {
        self.step_find(false, cx)
    }

    fn step_find(&mut self, forward: bool, cx: &mut Context<Self>) -> bool {
        self.refresh_find();
        let count = self.find.matches.len();
        if count == 0 {
            return false;
        }
        let selected = self.selection().range();
        let index = match self.find.active {
            Some(active) if self.find.matches[active] == selected => {
                if forward {
                    (active + 1) % count
                } else {
                    (active + count - 1) % count
                }
            }
            Some(active) => active,
            None if forward => {
                next_match(&self.find.matches, selected.end).expect("a match exists")
            }
            None => previous_match(&self.find.matches, selected.start).expect("a match exists"),
        };
        self.find.active = Some(index);
        let found = self.find.matches[index].clone();
        self.set_selection(Selection::new(found.start, found.end), cx)
            .is_ok()
    }

    /// Replace the active match, then leave the one that takes its place
    /// active. The caret stays after the new words.
    pub fn replace_current(
        &mut self,
        template: &str,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Result<bool, EditorError> {
        self.refresh_find();
        let Some(active) = self.find.active else {
            return Ok(false);
        };
        let found = self.found_replacements(template)?;
        let Some(edit) = found.get(active) else {
            return Ok(false);
        };
        let edit = (edit.range.clone(), edit.text.clone());
        self.replace_found(vec![edit], window, cx)?;
        self.rebuild_find(Some(active));
        self.reveal_found(cx);
        Ok(true)
    }

    /// Replace every match at once and return how many there were.
    pub fn replace_all(
        &mut self,
        template: &str,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Result<usize, EditorError> {
        self.refresh_find();
        let edits = self
            .found_replacements(template)?
            .into_iter()
            .map(|found| (found.range, found.text))
            .collect::<Vec<_>>();
        let count = edits.len();
        if count > 0 {
            self.replace_found(edits, window, cx)?;
            self.rebuild_find(Some(0));
        }
        Ok(count)
    }

    fn found_replacements(
        &self,
        template: &str,
    ) -> Result<Vec<find_replace::FoundReplacement>, EditorError> {
        replacements_in_document(self.document(), &self.find.query, template).map_err(|_| {
            EditorError::UnsupportedStructure("This pattern could not be applied to the manuscript")
        })
    }

    fn replace_found(
        &mut self,
        edits: Vec<(Range<usize>, String)>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Result<(), EditorError> {
        if self.is_composing() {
            return Err(EditorError::UnsupportedStructure(
                "Finish the current edit before replacing",
            ));
        }
        self.close_typing_group();
        self.execute(Command::ReplaceRanges(edits), window, cx)
            .map(|_| ())
    }

    /// The caret may already be where the next match needs it, so ask the
    /// host to reveal it even when the selection itself did not move.
    fn reveal_found(&mut self, cx: &mut Context<Self>) {
        cx.emit(RichEditorEvent::SelectionChanged);
        cx.notify();
    }

    fn rebuild_find(&mut self, preferred: Option<usize>) {
        let (matches, error) = match find_in_document(self.document(), &self.find.query) {
            Ok(matches) => (matches, None),
            Err(error) => (Vec::new(), Some(error)),
        };
        self.find.active = preferred
            .filter(|_| !matches.is_empty())
            .map(|index| index % matches.len());
        self.find.matches = matches;
        self.find.error = error;
        self.find.revision = Some(self.revision());
    }

    /// Edits elsewhere in the manuscript move or remove matches. The place in
    /// the results survives them.
    pub(super) fn refresh_find(&mut self) {
        if !self.find.query.search.is_empty() && self.find.revision != Some(self.revision()) {
            self.rebuild_find(self.find.active);
        }
    }

    /// The matches that touch one block, with the active one marked.
    pub(super) fn matches_in(&self, block: &Range<usize>) -> Vec<(Range<usize>, bool)> {
        let first = self
            .find
            .matches
            .partition_point(|found| found.end <= block.start);
        self.find.matches[first..]
            .iter()
            .enumerate()
            .take_while(|(_, found)| found.start < block.end)
            .map(|(index, found)| (found.clone(), self.find.active == Some(first + index)))
            .collect()
    }
}

/// Marker ink behind the words, one box a line: butter for a match, the
/// stronger mustard with a ring for the active one. On a dark page the same
/// two inks are laid thin enough to keep pale words readable.
pub(super) fn paint_matches(
    matches: &[(Range<usize>, bool)],
    layout: &ParagraphLayout,
    global_start: usize,
    origin: Point<Pixels>,
    dark: bool,
    window: &mut Window,
) {
    for (found, active) in matches {
        for line in &layout.lines {
            let mut area: Option<Bounds<Pixels>> = None;
            for piece in &layout.pieces[line.first..line.last] {
                let start = global_start + piece.range.start;
                let end = global_start + piece.range.end;
                if piece.range.is_empty() || found.start >= end || found.end <= start {
                    continue;
                }
                let from = piece.x_for_offset(found.start.saturating_sub(start));
                let to = piece.x_for_offset(found.end.min(end) - start);
                let ink = math_source_flow::selection_bounds(piece, line);
                let part = Bounds::new(
                    origin + point(piece.origin.x + from, ink.origin.y),
                    size((to - from).max(px(1.)), ink.size.height),
                );
                area = Some(area.map_or(part, |area| area.union(&part)));
            }
            let Some(area) = area else { continue };
            let mut ink: Hsla = rgb(if *active { 0xf5bf42 } else { 0xffe89a }).into();
            if dark {
                ink.a = if *active { 0.42 } else { 0.22 };
            }
            let ring = rgb(if dark { 0xf5bf42 } else { 0x8a5b00 });
            window.paint_quad(if *active {
                quad(
                    area.dilate(px(1.)),
                    px(2.),
                    ink,
                    px(1.),
                    ring,
                    BorderStyle::Solid,
                )
            } else {
                quad(area, px(2.), ink, px(0.), ring, BorderStyle::Solid)
            });
        }
    }
}
