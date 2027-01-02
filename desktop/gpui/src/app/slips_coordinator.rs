//! The outline beside the page and the list of keys: which of them lies on
//! the desk, and how the keyboard goes back to where it was.

use super::*;
use gpui_kit::AnyElement;
use twyne_desktop::{
    outline_view::{OutlineEvent, OutlineView},
    shortcut_dialog::{ShortcutDialog, ShortcutDialogEvent},
};

#[derive(Default)]
pub(super) struct Slips {
    outline: Option<Slip<OutlineView>>,
    shortcuts: Option<Slip<ShortcutDialog>>,
    /// Where the keyboard was when the list of keys was opened.
    before: Option<FocusHandle>,
}

struct Slip<T> {
    view: Entity<T>,
    _subscription: Subscription,
}

impl WritingRoom {
    /// The page itself is on the desk, to be read and written on.
    fn page_is_open(&self) -> bool {
        self.rich.is_some()
            && !self.standalone_route()
            && self.dossier.is_none()
            && !self.source_mode
            && (!self.proof_mode || self.split_view)
    }

    pub(super) fn open_outline(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if !self.page_is_open() {
            return;
        }
        let Some(editor) = self.rich.clone() else {
            return;
        };
        let view = cx.new(|cx| OutlineView::new(editor, cx));
        window.focus(&view.focus_handle(cx), cx);
        let subscription = cx.subscribe_in(
            &view,
            window,
            |this, _, event: &OutlineEvent, window, cx| match event {
                OutlineEvent::Close => this.close_outline(window, cx),
                OutlineEvent::Go(offset) => {
                    if let Some(editor) = this.rich.clone() {
                        editor.update(cx, |editor, cx| {
                            let _ = editor.set_selection(Selection::caret(*offset), cx);
                        });
                        this.focus_writing(window, cx);
                        this.reveal_caret_next_frame(window, cx);
                    }
                }
            },
        );
        self.slips.outline = Some(Slip {
            view,
            _subscription: subscription,
        });
        cx.notify();
    }

    /// Whether there was one to put away.
    fn put_outline_away(&mut self, cx: &mut Context<Self>) -> bool {
        let was_open = self.slips.outline.take().is_some();
        if was_open {
            cx.notify();
        }
        was_open
    }

    fn close_outline(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.put_outline_away(cx) {
            self.focus_writing(window, cx);
        }
    }

    pub(super) fn open_shortcuts(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.slips.shortcuts.is_some() {
            return;
        }
        self.slips.before = window.focused(cx);
        let view = cx.new(|cx| ShortcutDialog::new(window, cx));
        window.focus(&view.focus_handle(cx), cx);
        let subscription = cx.subscribe_in(
            &view,
            window,
            |this, _, event: &ShortcutDialogEvent, window, cx| match event {
                ShortcutDialogEvent::Close => this.close_shortcuts(window, cx),
            },
        );
        self.slips.shortcuts = Some(Slip {
            view,
            _subscription: subscription,
        });
        cx.notify();
    }

    fn close_shortcuts(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.slips.shortcuts = None;
        match self.slips.before.take() {
            Some(focus) => window.focus(&focus, cx),
            None => self.focus_writing(window, cx),
        }
        cx.notify();
    }

    /// Escape puts away what lies on top. False when nothing does.
    pub(super) fn close_slip(&mut self, window: &mut Window, cx: &mut Context<Self>) -> bool {
        if self.slips.shortcuts.is_some() {
            self.close_shortcuts(window, cx);
            return true;
        }
        if self.slips.outline.is_some() {
            self.close_outline(window, cx);
            return true;
        }
        self.dismiss_selection_slip(cx)
    }

    pub(super) fn outline_overlay(&self) -> Option<AnyElement> {
        let outline = self.slips.outline.as_ref()?;
        self.page_is_open()
            .then(|| outline.view.clone().into_any_element())
    }

    pub(super) fn shortcuts_overlay(&self) -> Option<AnyElement> {
        let shortcuts = self.slips.shortcuts.as_ref()?;
        Some(shortcuts.view.clone().into_any_element())
    }

    /// Another manuscript is on the page.
    pub(super) fn follow_page(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(outline) = &self.slips.outline else {
            return;
        };
        let same = self
            .rich
            .as_ref()
            .is_some_and(|editor| outline.view.read(cx).shows(editor));
        if same {
            return;
        }
        if self.put_outline_away(cx) && self.page_is_open() {
            let focus = window.focused(cx);
            self.open_outline(window, cx);
            if let Some(focus) = focus {
                window.focus(&focus, cx);
            }
        }
    }

    pub(super) fn add_margin_note(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(editor) = self.rich.as_ref().filter(|_| self.page_is_open()) else {
            return;
        };
        let selection = editor.read(cx).selection();
        if !selection.is_empty() {
            self.compose_margin(selection, window, cx);
        }
    }
}

#[cfg(all(test, feature = "ui-tests"))]
#[path = "slips_tests.rs"]
mod slips_tests;
