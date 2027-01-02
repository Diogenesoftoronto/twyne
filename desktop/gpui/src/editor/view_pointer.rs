//! Choosing words with the pointer and the keyboard, and opening links.
use super::*;
use crate::editor::InlineRun;
use gpui_kit::canvas;

#[derive(Clone, Copy, PartialEq, Eq)]
enum Unit {
    Caret,
    Word,
    Paragraph,
}

/// A press that goes on. A second click chooses words and a third paragraphs;
/// moving the pointer then adds whole ones.
pub(super) struct Press {
    unit: Unit,
    origin: Range<usize>,
    at: Point<Pixels>,
    /// The link under a plain click. It opens unless the pointer moves away.
    link: Option<String>,
}

/// The address under the pointer: its words within their block.
#[derive(Clone, PartialEq)]
pub(super) struct HoveredLink {
    pub(super) path: NodePath,
    pub(super) range: Range<usize>,
    href: String,
}

/// The line a caret stands on, in offsets of the document and in window
/// pixels.
struct LineAround {
    path: NodePath,
    index: usize,
    words: Range<usize>,
    /// The words of its paragraph.
    block: Range<usize>,
    /// Whether the paragraph has another line below.
    goes_on: bool,
    span: Range<Pixels>,
}

/// The column that moving up and down keeps to, past shorter lines.
pub(super) struct Column {
    selection: Selection,
    x: Pixels,
}

impl RichEditorView {
    pub(super) fn mouse_down(
        &mut self,
        event: &MouseDownEvent,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        if self.drag.is_active() {
            self.cancel_block_drag(window, cx);
            return;
        }
        // Native child buttons claim focus/default handling before bubbling.
        // Leave their click tracking intact and keep this passage's caret.
        if window.default_prevented() && !self.focus.is_focused(window) {
            return;
        }
        window.focus(&self.focus, cx);
        if self.take_edge(event.position, cx) {
            return;
        }
        let Some((offset, above)) = self.place_at_point(event.position) else {
            return;
        };
        let unit = match event.click_count {
            0 | 1 => Unit::Caret,
            2 => Unit::Word,
            _ => Unit::Paragraph,
        };
        if unit == Unit::Caret {
            self.move_to_place((offset, above), event.modifiers.shift, cx);
            let origin = self.selection().anchor;
            self.press = Some(Press {
                unit,
                origin: origin..origin,
                at: event.position,
                link: (!event.modifiers.modified())
                    .then(|| self.link_at(event.position))
                    .flatten()
                    .map(|link| link.href),
            });
            return;
        }
        let origin = self.unit_at(unit, event.position, offset);
        let _ = self.set_selection(Selection::new(origin.start, origin.end), cx);
        self.press = Some(Press {
            unit,
            origin,
            at: event.position,
            link: None,
        });
    }

    pub(super) fn mouse_move(
        &mut self,
        event: &MouseMoveEvent,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        self.sync_comment_hover(window, cx);
        // A press that goes on is followed all over the window: `follow_press`.
        if self.drag.is_active() || self.column_drag.is_some() || self.picture_drag.is_some() {
            return;
        }
        if self.press.is_none() {
            let over_edge = self.edge_at(event.position);
            if self.over_edge != over_edge {
                self.over_edge = over_edge;
                cx.notify();
            }
            let over_link = self.link_at(event.position);
            if self.over_link != over_link {
                self.over_link = over_link;
                cx.notify();
            }
        }
    }

    /// Follow the pointer while its button is held, also beside the page.
    fn follow_press(&mut self, event: &MouseMoveEvent, cx: &mut Context<Self>) {
        if self.drag.is_active()
            || self.drag_edge(event.position, cx)
            || self.drag_corner(event.position, cx)
            || self.press.is_none()
        {
            return;
        }
        self.extend_press(event.position, cx);
        if let Some(viewport) = self.drag_viewport()
            && (event.position.y < viewport.top() + px(32.)
                || event.position.y > viewport.bottom() - px(32.))
        {
            cx.emit(RichEditorEvent::DragAutoScrollRequested {
                position: event.position,
            });
        }
    }

    pub(super) fn is_pressed(&self) -> bool {
        self.press.is_some() || self.column_drag.is_some() || self.picture_drag.is_some()
    }

    /// Draws nothing. While a button is held it hears every move of the
    /// pointer in the window.
    pub(super) fn press_listener(&self, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        let view = cx.entity();
        canvas(
            |_, _, _| {},
            move |_, _, window, _| {
                window.on_mouse_event(move |event: &MouseMoveEvent, phase, _, cx| {
                    if phase.bubble() {
                        view.update(cx, |view, cx| view.follow_press(event, cx));
                    }
                });
            },
        )
        .absolute()
        .size_0()
    }

    pub(super) fn mouse_up(
        &mut self,
        _: &MouseUpEvent,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        if self.drop_edge(window, cx) || self.drop_corner(window, cx) {
            return;
        }
        if let Some(press) = self.press.take() {
            if let Some(href) = press.link {
                cx.open_url(&href);
            }
            // The choice is finished: what belongs to it may appear.
            cx.notify();
        }
        self.drag_mouse_up(window, cx);
    }

    /// The words of a choice, or nothing where it chose no words: a picture,
    /// an object, or cells of a table.
    pub fn passage_text(&self, range: &Range<usize>) -> Option<String> {
        let document = self.document();
        if range.is_empty()
            || self.chosen_picture().is_some()
            || !document.chosen_cells(range).is_empty()
        {
            return None;
        }
        let text: String = document
            .text_in_range(range.clone())
            .ok()?
            .chars()
            .filter(|character| *character != '\u{fffc}')
            .map(|character| if character == '\n' { ' ' } else { character })
            .collect();
        let text = text.trim();
        (!text.is_empty()).then(|| text.to_owned())
    }

    /// Whether a press is choosing words right now, so that the host scrolls
    /// on when the pointer waits at an edge.
    pub fn is_choosing(&self) -> bool {
        self.press.is_some()
    }

    /// Carry the choice on to where the pointer is.
    pub fn extend_press(&mut self, position: Point<Pixels>, cx: &mut Context<Self>) {
        let Some(press) = &mut self.press else {
            return;
        };
        let moved = position - press.at;
        if press.link.is_some() && moved.x.abs().max(moved.y.abs()) > px(3.) {
            press.link = None;
        }
        let (unit, origin) = (press.unit, press.origin.clone());
        let Some(offset) = self.index_at_point(position) else {
            return;
        };
        let selection = if let Some(held) = self.held_in_table(origin.start, offset) {
            held
        } else if unit == Unit::Caret {
            Selection::new(origin.start, offset)
        } else {
            let here = self.unit_at(unit, position, offset);
            if here.start < origin.start {
                Selection::new(origin.end, here.start)
            } else {
                Selection::new(origin.start, here.end.max(origin.end))
            }
        };
        if selection == self.selection() {
            return;
        }
        // A new selection ends a press for everyone else.
        let press = self.press.take();
        let _ = self.set_selection(selection, cx);
        self.press = press;
    }

    /// The offset of the character the pointer is on, rather than the nearest
    /// place for a caret, and the end of its paragraph.
    fn character_at(&self, position: Point<Pixels>, nearest: usize) -> usize {
        let before_caret = self
            .position_for_offset(nearest)
            .is_some_and(|(caret, _)| position.x < caret.x);
        let starts = self
            .document()
            .block_at_offset(nearest)
            .is_none_or(|block| nearest <= block.range.start);
        if before_caret && !starts {
            nearest - 1
        } else {
            nearest
        }
    }

    fn unit_at(&self, unit: Unit, position: Point<Pixels>, nearest: usize) -> Range<usize> {
        let Some(block) = self.document().block_at_offset(nearest) else {
            return nearest..nearest;
        };
        if unit == Unit::Paragraph {
            return self
                .cell_words(nearest)
                .unwrap_or(block.range.start..block.range.end);
        }
        let text = block.editing_text();
        let local = self
            .character_at(position, nearest)
            .saturating_sub(block.range.start);
        let mut start = 0;
        for word in text.split_word_bounds() {
            let end = start + word.chars().count();
            if local < end {
                let end = end.min(block.range.end - block.range.start);
                return block.range.start + start..block.range.start + end;
            }
            start = end;
        }
        block.range.end..block.range.end
    }

    /// The address of the link the pointer is on, if it can be opened.
    fn link_at(&self, position: Point<Pixels>) -> Option<HoveredLink> {
        let nearest = self.index_at_point(position)?;
        let start = self.character_at(position, nearest);
        let href = self
            .document()
            .marks_at(start + 1)
            .into_iter()
            .find_map(|mark| match mark {
                Mark::Link { href } => Some(href),
                _ => None,
            })?;
        let block = self.document().block_at_offset(start)?;
        if start >= block.range.end || !crate::editor::links::can_open(&href) {
            return None;
        }
        // The nearest character may still be far from the pointer.
        let (left, height) = self.position_for_offset(start)?;
        let (right, _) = self.position_for_offset(start + 1)?;
        let on_line = position.y >= left.y - px(2.) && position.y <= left.y + height + px(2.);
        let on_character =
            position.x >= left.x - px(1.) && (right.y != left.y || position.x <= right.x + px(1.));
        if !(on_line && on_character) {
            return None;
        }
        // The whole address lights up, also where a word of it is bold.
        let linked = |run: &&InlineRun| {
            run.marks
                .iter()
                .any(|mark| matches!(mark, Mark::Link { href: own } if *own == href))
        };
        let at = block
            .runs
            .iter()
            .position(|run| run.range.contains(&start))?;
        let (before, after) = block.runs.split_at(at);
        let first = before.iter().rev().take_while(linked).last();
        let last = after.iter().take_while(linked).last();
        let from = first.unwrap_or(&after[0]).range.start - block.range.start;
        let to = last.unwrap_or(&after[0]).range.end - block.range.start;
        Some(HoveredLink {
            path: block.path,
            range: from..to,
            href,
        })
    }

    pub(super) fn horizontal(&mut self, forward: bool, extend: bool, cx: &mut Context<Self>) {
        if self.arrow_in_table(false, forward, extend, cx) {
            return;
        }
        let selection = self.selection();
        if !extend && !selection.is_empty() {
            let range = selection.range();
            if self.is_object(&range) {
                // Past a chosen picture or line to the words beside it.
                if forward {
                    self.move_or_choose(range.end, cx);
                } else if range.start > 0 {
                    self.move_or_choose(range.start - 1, cx);
                }
                return;
            }
            self.move_to(if forward { range.end } else { range.start }, false, cx);
            return;
        }
        let target = self.grapheme_target(forward);
        if extend {
            self.move_to(target, true, cx);
        } else {
            self.move_or_choose(target, cx);
        }
    }

    /// Objects that stand between paragraphs hold no caret, so arriving at one
    /// chooses it.
    pub(super) fn move_or_choose(&mut self, offset: usize, cx: &mut Context<Self>) {
        let object = offset..offset + 1;
        if self.is_object(&object) {
            let _ = self.set_selection(Selection::new(object.start, object.end), cx);
        } else {
            self.move_to(offset, false, cx);
        }
    }

    fn is_object(&self, range: &Range<usize>) -> bool {
        range.len() == 1
            && self
                .document()
                .blocks_in_range(range.clone())
                .iter()
                .any(|block| block.kind.is_atom() && block.range == *range)
    }

    /// To a place at the end of a broken line, or to any other.
    fn move_to_place(&mut self, place: (usize, bool), extend: bool, cx: &mut Context<Self>) {
        let (offset, above) = place;
        self.move_to(offset, extend, cx);
        self.line_end = above.then_some(offset);
    }

    /// To the start or the end of the line the caret stands on.
    pub(super) fn line_edge(&mut self, end: bool, extend: bool, cx: &mut Context<Self>) {
        let Some(line) = self.line_around(self.selection().head) else {
            return;
        };
        let place = if end {
            (line.words.end, line.goes_on)
        } else {
            (line.words.start, false)
        };
        self.move_to_place(place, extend, cx);
    }

    /// One line up or down. The column stays the one the writer started from.
    pub(super) fn vertical(&mut self, forward: bool, extend: bool, cx: &mut Context<Self>) {
        if self.arrow_in_table(true, forward, extend, cx) {
            return;
        }
        let range = self.selection().range();
        if !extend && self.is_object(&range) {
            let beside = if forward {
                Some(range.end)
            } else {
                range.start.checked_sub(1)
            };
            if let Some(beside) = beside {
                self.move_or_choose(beside, cx);
            }
            return;
        }
        let head = self.selection().head;
        let (Some((at, _)), Some(line)) = (self.position_for_offset(head), self.line_around(head))
        else {
            return;
        };
        let x = self.kept_column(at.x);
        let last = if forward {
            !line.goes_on
        } else {
            line.words.start == line.block.start
        };
        if last && !extend {
            // A picture or a line between paragraphs is chosen on the way.
            let object = if forward {
                line.block.end + 1..line.block.end + 2
            } else {
                line.block.start.saturating_sub(1)..line.block.start
            };
            if self.is_object(&object) {
                let _ = self.set_selection(Selection::new(object.start, object.end), cx);
                return;
            }
        }
        let end = if forward {
            self.document().text_len().saturating_sub(1)
        } else {
            0
        };
        let place = self.beside_line(&line, x, forward).unwrap_or((end, false));
        self.move_to_place(place, extend, cx);
        self.column = Some(Column {
            selection: self.selection(),
            x,
        });
    }

    fn line_around(&self, offset: usize) -> Option<LineAround> {
        let block = self.document().block_at_offset(offset)?;
        let placed = self.placed.borrow();
        let own = placed.get(&block.path)?;
        let start = block.range.start;
        let index = own
            .layout
            .line_at(offset.saturating_sub(start), self.line_end == Some(offset));
        let line = own.layout.lines.get(index)?;
        let top = own.bounds.top() + line.y;
        Some(LineAround {
            words: start + line.range.start..start + line.range.end,
            block: start..block.range.end,
            goes_on: index + 1 < own.layout.lines.len(),
            index,
            span: top..top + line.height,
            path: block.path,
        })
    }

    /// The place above or below a line of words that is nearest to a column of
    /// the page: in the same paragraph, or on the first or last line of the
    /// next one. Of cells beside one another the one in the column counts.
    fn beside_line(&self, own: &LineAround, x: Pixels, forward: bool) -> Option<(usize, bool)> {
        let placed = self.placed.borrow();
        let on = |path: &NodePath, index: usize| {
            let block = placed.get(path)?;
            let line = block.layout.lines.get(index)?;
            let at = point(x - block.bounds.left(), line.y + line.height / 2.);
            let (index, above) = block.layout.place(at);
            Some((self.document().offset_of_node(path)? + index, above))
        };
        let next = if forward {
            own.goes_on.then_some(own.index + 1)
        } else {
            own.index.checked_sub(1)
        };
        if let Some(index) = next {
            return on(&own.path, index);
        }
        let mut lines: Vec<_> = placed
            .iter()
            .filter(|(path, _)| **path != own.path)
            .filter_map(|(path, block)| {
                let index = if forward {
                    0
                } else {
                    block.layout.lines.len().checked_sub(1)?
                };
                let line = block.layout.lines.get(index)?;
                let top = block.bounds.top() + line.y;
                let span = top..top + line.height;
                let away = if forward {
                    span.start - own.span.end
                } else {
                    own.span.start - span.end
                };
                (away > px(-1.)).then_some((path, index, span, away, block.bounds))
            })
            .collect();
        lines.sort_by_key(|line| line.3);
        let (first, _, near, ..) = lines.first()?.clone();
        let column = self.cell_in_column(first, x);
        let aside =
            |bounds: &Bounds<Pixels>| (bounds.left() - x).max(x - bounds.right()).max(px(0.));
        let (path, index, ..) = lines
            .iter()
            .filter(|(path, _, span, ..)| match &column {
                Some(cell) => path.starts_with(cell),
                None => span.start < near.end && near.start < span.end,
            })
            .min_by(|left, right| match &column {
                Some(_) => left.3.cmp(&right.3),
                None => aside(&left.4).cmp(&aside(&right.4)),
            })?;
        on(path, *index)
    }

    fn kept_column(&self, x: Pixels) -> Pixels {
        self.column
            .as_ref()
            .filter(|column| column.selection == self.selection())
            .map_or(x, |column| column.x)
    }

    /// One screenful up or down, less a line that stays in sight.
    pub(super) fn page(&mut self, forward: bool, extend: bool, cx: &mut Context<Self>) {
        let Some((position, height)) = self.position_for_offset(self.selection().head) else {
            return;
        };
        let screen = self
            .drag_viewport()
            .map_or(px(480.), |viewport| viewport.size.height);
        let step = (screen - height).max(height);
        let y = position.y + height / 2. + if forward { step } else { -step };
        self.move_in_column(position.x, y, extend, cx);
    }

    fn move_in_column(&mut self, x: Pixels, y: Pixels, extend: bool, cx: &mut Context<Self>) {
        let x = self.kept_column(x);
        let Some(place) = self.place_at_point(point(x, y)) else {
            return;
        };
        self.move_to_place(place, extend, cx);
        self.column = Some(Column {
            selection: self.selection(),
            x,
        });
    }

    /// To the start of this paragraph or the next, as Ctrl and an arrow do.
    pub(super) fn by_paragraph(&mut self, forward: bool, extend: bool, cx: &mut Context<Self>) {
        let head = self.selection().head;
        let blocks = self.document().blocks();
        let mut starts = blocks
            .iter()
            .filter(|block| !block.kind.is_atom())
            .map(|block| block.range.start);
        let target = if forward {
            starts
                .find(|start| *start > head)
                .unwrap_or_else(|| self.document().text_len().saturating_sub(1))
        } else {
            starts.rfind(|start| *start < head).unwrap_or(0)
        };
        self.move_to(target, extend, cx);
    }
}
