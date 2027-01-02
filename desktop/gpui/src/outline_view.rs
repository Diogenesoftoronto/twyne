//! The outline of the manuscript beside the page: a heading takes the writer
//! to its section.

use std::time::Duration;

use gpui_kit::component::{
    Sizable,
    button::{Button, ButtonVariants},
};
use gpui_kit::prelude::*;
use gpui_kit::{
    Context, Entity, EventEmitter, FocusHandle, Focusable, Render, Role, ScrollHandle,
    Subscription, Task, TestSupportExt, Window, deferred, div, px, rgb,
};

use crate::{
    chrome::dept_label,
    editor::{
        RichDocument,
        view::{RichEditorEvent, RichEditorView},
    },
    motion,
    outline::{Heading, headings},
    theme::{MONO_FONT, SANS_FONT, palette},
};

/// The outline is right once the writer pauses; it need not keep up with the
/// keys.
const PAUSE: Duration = Duration::from_millis(300);

pub enum OutlineEvent {
    /// The writer goes to the words at this offset.
    Go(usize),
    Close,
}

pub struct OutlineView {
    editor: Entity<RichEditorView>,
    headings: Vec<Heading>,
    read: Option<Task<()>>,
    focus: FocusHandle,
    scroll: ScrollHandle,
    _subscription: Subscription,
}

impl EventEmitter<OutlineEvent> for OutlineView {}
impl Focusable for OutlineView {
    fn focus_handle(&self, _: &gpui_kit::App) -> FocusHandle {
        self.focus.clone()
    }
}

impl OutlineView {
    pub fn new(editor: Entity<RichEditorView>, cx: &mut Context<Self>) -> Self {
        let headings = headings(editor.read(cx).document());
        let subscription = cx.subscribe(&editor, |this, _, event: &RichEditorEvent, cx| {
            if matches!(event, RichEditorEvent::Changed { .. }) && this.read.is_none() {
                let timer = cx.background_executor().timer(PAUSE);
                this.read = Some(cx.spawn(async move |this, cx| {
                    timer.await;
                    let _ = this.update(cx, |this, cx| this.read_again(cx));
                }));
            }
        });
        Self {
            editor,
            headings,
            read: None,
            focus: cx.focus_handle(),
            scroll: ScrollHandle::new(),
            _subscription: subscription,
        }
    }

    pub fn shows(&self, editor: &Entity<RichEditorView>) -> bool {
        &self.editor == editor
    }

    fn read_again(&mut self, cx: &mut Context<Self>) {
        self.read = None;
        let found = headings(self.editor.read(cx).document());
        if found != self.headings {
            self.headings = found;
            cx.notify();
        }
    }

    /// The heading's place on the page as it is now: words may have been
    /// written above it since the outline was read.
    fn go(&mut self, index: usize, cx: &mut Context<Self>) {
        let now = place(self.editor.read(cx).document(), &self.headings, index);
        self.read_again(cx);
        if let Some(offset) = now {
            cx.emit(OutlineEvent::Go(offset));
        }
    }
}

/// Where the `index`th heading of an older outline is on the page.
fn place(document: &RichDocument, old: &[Heading], index: usize) -> Option<usize> {
    let wanted = old.get(index)?;
    let now = headings(document);
    let same = |heading: &&Heading| heading.label == wanted.label && heading.level == wanted.level;
    let earlier = old[..index].iter().filter(|heading| same(heading)).count();
    now.iter()
        .filter(same)
        .nth(earlier)
        .or_else(|| now.get(index))
        .map(|heading| heading.offset)
}

impl Render for OutlineView {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let colors = *palette(cx);
        let height = f32::from(window.viewport_size().height) - 80. - 64.;
        let rows = self.headings.iter().enumerate().map(|(index, heading)| {
            let label = heading.label.clone();
            let row = gpui_kit::base::Button::new(("outline-heading", index))
                .w_full()
                .px(px(8.))
                .py(px(6.))
                .rounded(px(2.))
                .justify_start()
                .items_start()
                .text_color(rgb(colors.ink_muted))
                .hover(|style| style.bg(rgb(colors.sidebar)).text_color(rgb(colors.ink)))
                .accessibility_label(format!("Go to {label}"))
                .child(
                    div()
                        .w_full()
                        .min_w_0()
                        .flex()
                        .items_start()
                        .gap(px(8.))
                        .child(
                            div()
                                .w(px(16.))
                                .flex_shrink_0()
                                .mt(px(2.4))
                                .text_right()
                                .font_family(MONO_FONT)
                                .text_size(px(10.4))
                                .opacity(0.7)
                                .child(heading.level.to_string()),
                        )
                        .child(
                            div()
                                .flex_1()
                                .min_w_0()
                                .text_left()
                                .whitespace_normal()
                                .font_family(SANS_FONT)
                                .text_size(px(14.))
                                .line_height(px(20.))
                                .child(label),
                        ),
                )
                .on_click(cx.listener(move |this, _, _, cx| this.go(index, cx)));
            (0..heading.depth).fold(row.into_any_element(), |row, _| {
                div()
                    .ml(px(12.))
                    .pl(px(4.))
                    .border_l_1()
                    .border_color(rgb(colors.rule))
                    .child(row)
                    .into_any_element()
            })
        });
        let panel = div()
            .id("outline-panel")
            .test_support()
            .role(Role::Navigation)
            .aria_label("Document outline")
            .track_focus(&self.focus)
            .occlude()
            .absolute()
            .left(px(16.))
            .top(px(80.))
            .w(px(288.))
            .h(px(height.max(160.)))
            .p(px(12.))
            .flex()
            .flex_col()
            .bg(rgb(colors.paper))
            .border_1()
            .border_color(rgb(colors.rule))
            .shadow_lg()
            .on_action(cx.listener(|_, _: &gpui_kit::base::input::Escape, _, cx| {
                cx.emit(OutlineEvent::Close);
            }))
            .child(
                div()
                    .mb(px(8.))
                    .flex()
                    .items_center()
                    .justify_between()
                    .gap(px(12.))
                    .child(dept_label("Document outline", cx))
                    .child(
                        Button::new("outline-close")
                            .ghost()
                            .small()
                            .w(px(28.))
                            .h(px(28.))
                            .p(px(0.))
                            .rounded(px(2.))
                            .text_color(rgb(colors.ink_light))
                            .accessibility_label("Close document outline")
                            .child(div().font_family(SANS_FONT).text_size(px(14.)).child("×"))
                            .on_click(cx.listener(|_, _, _, cx| cx.emit(OutlineEvent::Close))),
                    ),
            )
            .child(
                div()
                    .id("outline-list")
                    .flex_1()
                    .min_h_0()
                    .overflow_y_scroll()
                    .track_scroll(&self.scroll)
                    .when(self.headings.is_empty(), |list| {
                        list.child(
                            div()
                                .id("outline-empty")
                                .test_support()
                                .role(Role::Status)
                                .aria_label("Add a heading to build the outline.")
                                .px(px(8.))
                                .py(px(12.))
                                .font_family(SANS_FONT)
                                .text_size(px(14.))
                                .line_height(px(20.))
                                .text_color(rgb(colors.ink_muted))
                                .child("Add a heading to build the outline."),
                        )
                    })
                    .children(rows),
            );
        deferred(motion::arriving("outline-arrives", panel, cx)).priority(1)
    }
}
