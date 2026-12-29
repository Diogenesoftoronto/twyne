//! Where the find and replace slip lives: which editor it searches, when it is
//! on the desk, and how it hands the keyboard back to the manuscript.
use super::*;
use gpui_kit::{AnyElement, deferred};
use twyne_desktop::find_view::{FindEvent, FindReplaceView, FindTarget};

#[derive(Default)]
pub(super) struct FindState {
    /// Kept while closed, so reopening offers the last words again.
    view: Option<Entity<FindReplaceView>>,
    subscription: Option<Subscription>,
    open: bool,
}

impl WritingRoom {
    fn find_target(&self) -> FindTarget {
        self.rich
            .clone()
            .map_or_else(|| FindTarget::Plain(self.body.clone()), FindTarget::Rich)
    }

    /// The writing surface must be on screen for a match to be seen.
    fn find_available(&self) -> bool {
        self.find.open
            && !self.standalone_route()
            && self.dossier.is_none()
            && !self.source_mode
            && (!self.proof_mode || self.split_view)
    }

    pub(super) fn show_find(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.standalone_route() || self.dossier.is_some() {
            return;
        }
        if self.source_mode && !self.proof_mode {
            self.source
                .update(cx, |state, cx| state.open_search(true, cx));
            cx.notify();
            return;
        }
        if self.open_find(window, cx)
            && let Some(view) = &self.find.view
        {
            view.update(cx, |view, cx| view.focus_search(window, cx));
        }
    }

    /// Put the slip on the desk without taking the keyboard.
    fn open_find(&mut self, window: &mut Window, cx: &mut Context<Self>) -> bool {
        let leaves_proof = self.proof_mode && !self.split_view;
        let leaves_preview = self.rich.is_none() && self.reading;
        if leaves_proof || leaves_preview {
            if self.flush(cx).is_err() {
                return false;
            }
            self.proof_mode = false;
            if leaves_preview {
                self.reading = false;
            }
        }
        self.hide_inline_margin(window, cx);
        if self.find.view.is_none() {
            let target = self.find_target();
            let view = cx.new(|cx| FindReplaceView::new(target, window, cx));
            self.find.subscription = Some(cx.subscribe_in(
                &view,
                window,
                |this, _, event: &FindEvent, window, cx| match event {
                    FindEvent::Close => this.close_find(window, cx),
                    FindEvent::PlainReplaced => {
                        this.changed(window, cx);
                        this.reveal_caret_next_frame(window, cx);
                    }
                },
            ));
            self.find.view = Some(view);
        }
        if !self.find.open {
            self.find.open = true;
            self.retarget_find(cx);
        }
        cx.notify();
        true
    }

    pub(super) fn close_find(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.retire_find(cx) {
            self.focus_writing(window, cx);
        }
    }

    /// Another room, another folio or the Dossier: the slip goes back in the
    /// drawer and its inks leave the page. The keyboard is the caller's.
    pub(super) fn retire_find(&mut self, cx: &mut Context<Self>) -> bool {
        if !self.find.open {
            return false;
        }
        self.find.open = false;
        if let Some(view) = &self.find.view {
            view.update(cx, |view, cx| view.retire(cx));
        }
        cx.notify();
        true
    }

    /// A folio change, or a rebuilt editor, keeps an open slip searching the
    /// manuscript that is now on the page.
    pub(super) fn retarget_find(&mut self, cx: &mut Context<Self>) {
        if self.find.open
            && let Some(view) = &self.find.view
        {
            let target = self.find_target();
            view.update(cx, |view, cx| view.set_target(target, cx));
        }
    }

    pub(super) fn step_find(&mut self, forward: bool, window: &mut Window, cx: &mut Context<Self>) {
        if self.standalone_route() || self.dossier.is_some() {
            return;
        }
        if self.source_mode && !self.proof_mode {
            self.source.update(cx, |state, cx| {
                if forward {
                    state.next_search_match(cx);
                } else {
                    state.previous_search_match(cx);
                }
            });
            return;
        }
        let has_words = self
            .find
            .view
            .as_ref()
            .is_some_and(|view| !view.read(cx).query(cx).search.is_empty());
        if !has_words {
            self.show_find(window, cx);
        } else if self.open_find(window, cx)
            && let Some(view) = &self.find.view
        {
            view.update(cx, |view, cx| view.step(forward, cx));
            self.reveal_caret_next_frame(window, cx);
        }
    }

    pub(super) fn find_overlay(&self, cx: &mut Context<Self>) -> Option<AnyElement> {
        if !self.find_available() {
            return None;
        }
        let view = self.find.view.clone()?;
        let read_only = match &self.rich {
            Some(editor) => editor.read(cx).is_read_only(),
            None => self.active_document().archived || self.reading,
        };
        view.update(cx, |view, cx| view.set_read_only(read_only, cx));
        Some(
            deferred(div().absolute().top(px(64.)).right(px(16.)).child(view))
                .priority(3)
                .into_any_element(),
        )
    }

    #[cfg(test)]
    pub(super) fn find_view(&self) -> Option<&Entity<FindReplaceView>> {
        self.find.view.as_ref().filter(|_| self.find.open)
    }
}

#[cfg(all(test, feature = "ui-tests"))]
#[path = "find_tests.rs"]
mod find_tests;
