//! Typing and deleting on the writing surface, and the undo steps they form.
use super::*;
use crate::editor::ImageAttributes;

#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum TypingKind {
    Insert,
    DeleteBackward,
    DeleteForward,
    /// A picture's words or width, written in its inspector.
    Picture,
}

pub(super) struct TypingGroup {
    kind: TypingKind,
    head: usize,
    marks: Vec<Mark>,
    pub(super) last_edit: Instant,
}

impl RichEditorView {
    pub(super) fn close_typing_group(&mut self) {
        if self.typing_group.take().is_some() {
            self.editor.end_history_group();
        }
    }

    /// Expiration is checked at the next edit; no timer or full-document work
    /// runs while the writer is idle. Formatting, movement, paste and IME
    /// establish their own explicit history boundaries.
    fn prepare_typing_group(&mut self, kind: TypingKind, before: Selection, cx: &App) {
        let now = cx.background_executor().now();
        let marks = self.editor.active_marks();
        let adjacent = self.typing_group.as_ref().is_some_and(|group| {
            group.kind == kind
                && group.head == before.head
                && before.is_empty()
                && group.marks == marks
                && now.duration_since(group.last_edit) <= Duration::from_millis(500)
        });
        if !adjacent {
            self.close_typing_group();
            self.editor.begin_history_group();
        }
        self.typing_group = Some(TypingGroup {
            kind,
            head: before.head,
            marks,
            last_edit: now,
        });
    }

    /// Write a picture anew while its words are typed or its width is moved:
    /// one burst is one step of undo.
    pub fn write_picture(
        &mut self,
        path: NodePath,
        image: ImageAttributes,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Result<CommandOutcome, EditorError> {
        let now = cx.background_executor().now();
        let head = self.selection().head;
        let goes_on = self.typing_group.as_ref().is_some_and(|group| {
            group.kind == TypingKind::Picture
                && group.head == head
                && now.duration_since(group.last_edit) <= Duration::from_millis(500)
        });
        if !goes_on {
            self.close_typing_group();
            self.editor.begin_history_group();
        }
        self.typing_group = Some(TypingGroup {
            kind: TypingKind::Picture,
            head,
            marks: Vec::new(),
            last_edit: now,
        });
        self.execute(Command::SetImage { path, image }, window, cx)
    }

    /// Whether a command goes on with the burst that is open.
    pub(super) fn is_in_burst(&self, command: &Command) -> bool {
        match command {
            Command::Type(_) | Command::DeleteBackward | Command::DeleteForward => true,
            Command::SetImage { .. } => self
                .typing_group
                .as_ref()
                .is_some_and(|group| group.kind == TypingKind::Picture),
            _ => false,
        }
    }

    fn finish_typing_edit(&mut self) {
        let head = self.selection().head;
        // A rule may have ended a mark; what follows is still the same burst.
        let marks = self.editor.active_marks();
        if let Some(group) = &mut self.typing_group {
            group.head = head;
            group.marks = marks;
        }
    }

    /// Text from the keyboard or a finished composition, over `range`.
    pub(super) fn type_text(
        &mut self,
        range: Range<usize>,
        text: &str,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let composing = self.marked_range.take().is_some();
        if composing || text.is_empty() || text.contains(['\n', '\r']) {
            self.close_typing_group();
        } else {
            // Typing over a selection starts a burst that goes on after it.
            let before = Selection::new(range.start, range.end);
            self.prepare_typing_group(TypingKind::Insert, before, cx);
        }
        if self
            .editor
            .set_selection(Selection::new(range.start, range.end))
            .is_ok()
        {
            self.dispatch(Command::Type(text.into()), window, cx);
        }
        if composing {
            self.editor.end_history_group();
        } else {
            self.finish_typing_edit();
        }
    }

    /// Backspace and Delete, by character or by word. At the edge of a block
    /// both join it to its neighbour or lift it out of its list or quote.
    pub(super) fn delete(
        &mut self,
        forward: bool,
        word: bool,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let command = if forward {
            Command::DeleteForward
        } else {
            Command::DeleteBackward
        };
        let before = self.selection();
        if !before.is_empty() || (!forward && self.editor.can_give_back_signs()) {
            self.close_typing_group();
            self.dispatch(command, window, cx);
            return;
        }
        let kind = if forward {
            TypingKind::DeleteForward
        } else {
            TypingKind::DeleteBackward
        };
        self.prepare_typing_group(kind, before, cx);
        let inside = self
            .document()
            .block_at_offset(before.head)
            .is_some_and(|block| {
                if forward {
                    (block.range.start..block.range.end).contains(&before.head)
                } else {
                    before.head > block.range.start && before.head <= block.range.end
                }
            });
        if inside {
            let target = if word {
                self.word_target(forward)
            } else {
                self.grapheme_target(forward)
            };
            let _ = self
                .editor
                .set_selection(Selection::new(before.head, target));
        }
        self.dispatch(command, window, cx);
        self.finish_typing_edit();
    }
}
