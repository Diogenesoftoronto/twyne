//! The find and replace slip that floats over the desk. It owns the words a
//! writer typed and the three options; the editor owns the matches. Searching
//! and stepping never changes the manuscript, its history or its saved state.
use crate::{
    assets::{self, TwyneIcon},
    chrome::paper_button,
    editor::view::{FindSummary, RichEditorView},
    find_replace::{FindQuery, next_match, previous_match, replacements_in_text},
    theme::{SANS_FONT, SERIF_FONT, TYPEWRITER_FONT, palette},
};
use gpui_kit::component::{
    Disableable, Sizable,
    button::{Button, ButtonVariants},
    checkbox::Checkbox,
    input::{Input, InputEvent, InputState, TextareaState},
};
use gpui_kit::prelude::*;
use gpui_kit::{
    Context, Entity, EventEmitter, FocusHandle, Focusable, Render, Role, Subscription,
    TestSupportExt, Window, div, px, rgb,
};
use std::ops::Range;

/// What the slip searches. Drafts from before the rich editor still open as
/// Markdown in a plain field; they get the same search without the inks.
#[derive(Clone)]
pub enum FindTarget {
    Rich(Entity<RichEditorView>),
    Plain(Entity<TextareaState>),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum FindEvent {
    Close,
    /// The plain field has no accepted-transaction event of its own.
    PlainReplaced,
}

#[derive(Default)]
struct PlainMatches {
    matches: Vec<Range<usize>>,
    active: Option<usize>,
    error: Option<String>,
}

pub struct FindReplaceView {
    target: FindTarget,
    search: Entity<InputState>,
    replacement: Entity<InputState>,
    case_sensitive: bool,
    whole_word: bool,
    regex: bool,
    read_only: bool,
    plain: PlainMatches,
    failure: Option<String>,
    _subscriptions: Vec<Subscription>,
    target_subscription: Option<Subscription>,
}

impl EventEmitter<FindEvent> for FindReplaceView {}
impl Focusable for FindReplaceView {
    fn focus_handle(&self, cx: &gpui_kit::App) -> FocusHandle {
        self.search.read(cx).focus_handle(cx)
    }
}

impl FindReplaceView {
    pub fn new(target: FindTarget, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let search = cx.new(|cx| InputState::new(window, cx).placeholder("Find"));
        let replacement = cx.new(|cx| InputState::new(window, cx).placeholder("Replace with"));
        let subscriptions = vec![cx.subscribe_in(
            &search,
            window,
            |this, _, event: &InputEvent, _, cx| match event {
                InputEvent::Change => this.search_changed(cx),
                InputEvent::PressEnter { shift, .. } => this.step(!shift, cx),
                _ => {}
            },
        )];
        let mut view = Self {
            target: target.clone(),
            search,
            replacement,
            case_sensitive: false,
            whole_word: false,
            regex: false,
            read_only: false,
            plain: PlainMatches::default(),
            failure: None,
            _subscriptions: subscriptions,
            target_subscription: None,
        };
        view.set_target(target, cx);
        view
    }

    /// Another folio, or the same one reopened: the words stay, the matches
    /// are looked up again.
    pub fn set_target(&mut self, target: FindTarget, cx: &mut Context<Self>) {
        self.target_subscription = Some(match &target {
            FindTarget::Rich(editor) => cx.observe(editor, |_, _, cx| cx.notify()),
            FindTarget::Plain(body) => cx.subscribe(body, |this, _, event: &InputEvent, cx| {
                if matches!(event, InputEvent::Change) {
                    this.refresh_plain(this.plain.active, cx);
                    cx.notify();
                }
            }),
        });
        self.target = target;
        self.apply_query(cx);
    }

    pub fn set_read_only(&mut self, read_only: bool, cx: &mut Context<Self>) {
        if self.read_only != read_only {
            self.read_only = read_only;
            cx.notify();
        }
    }

    /// Opening the slip again selects the last words, so typing replaces them.
    pub fn focus_search(&self, window: &mut Window, cx: &mut Context<Self>) {
        self.search.update(cx, |state, cx| {
            state.set_selected_range(0..state.text().len(), cx);
            state.focus(window, cx);
        });
    }

    pub fn focus_replacement(&self, window: &mut Window, cx: &mut Context<Self>) {
        self.replacement.update(cx, |state, cx| {
            state.set_selected_range(0..state.text().len(), cx);
            state.focus(window, cx);
        });
    }

    pub fn set_search(&mut self, search: &str, window: &mut Window, cx: &mut Context<Self>) {
        self.search
            .update(cx, |state, cx| state.set_value(search, window, cx));
        self.search_changed(cx);
    }

    /// The inks belong to an open slip only.
    pub fn retire(&mut self, cx: &mut Context<Self>) {
        self.plain = PlainMatches::default();
        self.failure = None;
        if let FindTarget::Rich(editor) = &self.target {
            editor.update(cx, |editor, cx| editor.clear_find(cx));
        }
    }

    pub fn query(&self, cx: &gpui_kit::App) -> FindQuery {
        FindQuery {
            search: self.search.read(cx).value().to_string(),
            case_sensitive: self.case_sensitive,
            whole_word: self.whole_word,
            regex: self.regex,
        }
    }

    fn search_changed(&mut self, cx: &mut Context<Self>) {
        self.failure = None;
        self.apply_query(cx);
    }

    fn apply_query(&mut self, cx: &mut Context<Self>) {
        let query = self.query(cx);
        match self.target.clone() {
            FindTarget::Rich(editor) => {
                editor.update(cx, |editor, cx| editor.set_find_query(query, cx))
            }
            FindTarget::Plain(_) => self.refresh_plain(Some(0), cx),
        }
        cx.notify();
    }

    fn refresh_plain(&mut self, preferred: Option<usize>, cx: &mut Context<Self>) {
        let FindTarget::Plain(body) = &self.target else {
            return;
        };
        let found = replacements_in_text(&body.read(cx).value(), &self.query(cx), "");
        self.plain = match found {
            Ok(found) => PlainMatches {
                active: preferred
                    .filter(|_| !found.is_empty())
                    .map(|index| index % found.len()),
                matches: found.into_iter().map(|found| found.range).collect(),
                error: None,
            },
            Err(error) => PlainMatches {
                error: Some(error),
                ..PlainMatches::default()
            },
        };
    }

    pub fn summary(&self, cx: &mut Context<Self>) -> FindSummary {
        match &self.target {
            FindTarget::Rich(editor) => editor.update(cx, |editor, _| editor.find_summary()),
            FindTarget::Plain(_) => FindSummary {
                current: self.plain.active.map_or(0, |index| index + 1),
                count: self.plain.matches.len(),
                error: self.plain.error.clone(),
            },
        }
    }

    pub fn step(&mut self, forward: bool, cx: &mut Context<Self>) {
        match self.target.clone() {
            FindTarget::Rich(editor) => {
                editor.update(cx, |editor, cx| {
                    if forward {
                        editor.find_next(cx)
                    } else {
                        editor.find_previous(cx)
                    }
                });
            }
            FindTarget::Plain(body) => {
                let count = self.plain.matches.len();
                if count > 0 {
                    let selected = body.read(cx).selected_range();
                    let index = match self.plain.active {
                        Some(active) if self.plain.matches[active] == selected && forward => {
                            (active + 1) % count
                        }
                        Some(active) if self.plain.matches[active] == selected => {
                            (active + count - 1) % count
                        }
                        Some(active) => active,
                        None if forward => {
                            next_match(&self.plain.matches, selected.end).unwrap_or_default()
                        }
                        None => {
                            previous_match(&self.plain.matches, selected.start).unwrap_or_default()
                        }
                    };
                    self.plain.active = Some(index);
                    let found = self.plain.matches[index].clone();
                    body.update(cx, |body, cx| body.set_selected_range(found, cx));
                }
            }
        }
        cx.notify();
    }

    pub fn replace(&mut self, all: bool, window: &mut Window, cx: &mut Context<Self>) {
        if self.read_only {
            return;
        }
        let template = self.replacement.read(cx).value().to_string();
        self.failure = None;
        match self.target.clone() {
            FindTarget::Rich(editor) => {
                let result = editor.update(cx, |editor, cx| {
                    if all {
                        editor.replace_all(&template, window, cx).map(|_| ())
                    } else {
                        editor.replace_current(&template, window, cx).map(|_| ())
                    }
                });
                self.failure = result.err().map(|error| error.to_string());
            }
            FindTarget::Plain(body) => {
                let text = body.read(cx).value().to_string();
                let Ok(found) = replacements_in_text(&text, &self.query(cx), &template) else {
                    return;
                };
                let edits = match self.plain.active {
                    _ if all => found.as_slice(),
                    Some(active) if active < found.len() => &found[active..=active],
                    _ => return,
                };
                let (Some(first), Some(last)) = (edits.first(), edits.last()) else {
                    return;
                };
                // One contiguous edit keeps the field's own undo to one step.
                let span = first.range.start..last.range.end;
                let mut words = String::new();
                let mut copied = span.start;
                for edit in edits {
                    words.push_str(&text[copied..edit.range.start]);
                    words.push_str(&edit.text);
                    copied = edit.range.end;
                }
                let caret = span.start + words.len();
                body.update(cx, |body, cx| {
                    body.replace_range_with_selection(span, words, caret..caret, window, cx)
                });
                let active = if all { Some(0) } else { self.plain.active };
                self.refresh_plain(active, cx);
                cx.emit(FindEvent::PlainReplaced);
            }
        }
        cx.notify();
    }

    fn close(&mut self, cx: &mut Context<Self>) {
        cx.emit(FindEvent::Close);
    }

    fn arrow(
        &self,
        id: &'static str,
        name: &'static str,
        hint: &'static str,
        icon: TwyneIcon,
        cx: &gpui_kit::App,
    ) -> Button {
        Button::new(id)
            .ghost()
            .small()
            .w(px(28.))
            .h(px(28.))
            .p(px(0.))
            .rounded(px(2.))
            .text_color(rgb(palette(cx).ink_light))
            .accessibility_label(name)
            .tooltip(hint)
            .child(assets::icon(icon))
    }

    fn option(
        &self,
        id: &'static str,
        label: &'static str,
        checked: bool,
        choose: impl Fn(&mut Self, bool) + 'static,
        cx: &mut Context<Self>,
    ) -> impl IntoElement {
        div()
            .font_family(SANS_FONT)
            .text_size(px(13.))
            .text_color(rgb(palette(cx).ink))
            .child(
                Checkbox::new(id)
                    .label(label)
                    .checked(checked)
                    .on_click(cx.listener(move |this, value: &bool, _, cx| {
                        choose(this, *value);
                        this.search_changed(cx);
                    })),
            )
    }
}

impl Render for FindReplaceView {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let colors = *palette(cx);
        let summary = self.summary(cx);
        let error = summary.error.clone().or_else(|| self.failure.clone());
        let nothing = summary.count == 0;
        let width = (f32::from(window.viewport_size().width) - 32.).clamp(240., 544.);
        let field = |state: &Entity<InputState>, id: &'static str, label: &'static str| {
            div().flex_1().min_w_0().child(
                Input::new(state)
                    .id(id)
                    .small()
                    .aria_label(label)
                    .font_family(SERIF_FONT)
                    .text_size(px(15.)),
            )
        };
        div()
            .id("find-replace")
            .test_support()
            .role(Role::Search)
            .aria_label("Find and replace")
            .occlude()
            .w(px(width))
            .p(px(12.))
            .flex()
            .flex_col()
            .gap(px(8.8))
            .bg(rgb(colors.paper))
            .border_1()
            .border_color(rgb(colors.rule))
            .rounded(px(2.))
            .shadow_lg()
            .text_color(rgb(colors.ink))
            .capture_action(
                cx.listener(|this, _: &gpui_kit::base::input::Escape, _, cx| {
                    this.close(cx);
                    cx.stop_propagation();
                }),
            )
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(px(6.4))
                    .child(field(&self.search, "find-query", "Find"))
                    .child(
                        div()
                            .id("find-count")
                            .test_support()
                            .role(Role::Status)
                            .aria_label(format!("{} of {} matches", summary.current, summary.count))
                            .min_w(px(72.))
                            .flex()
                            .justify_center()
                            .font_family(TYPEWRITER_FONT)
                            .text_size(px(12.))
                            .text_color(rgb(colors.ink_muted))
                            .child(format!("{} / {}", summary.current, summary.count)),
                    )
                    .child(
                        self.arrow(
                            "find-previous",
                            "Previous match",
                            "Previous match (Shift+Enter)",
                            TwyneIcon::ArrowUp,
                            cx,
                        )
                        .disabled(nothing)
                        .on_click(cx.listener(|this, _, _, cx| this.step(false, cx))),
                    )
                    .child(
                        self.arrow(
                            "find-next",
                            "Next match",
                            "Next match (Enter)",
                            TwyneIcon::ArrowDown,
                            cx,
                        )
                        .disabled(nothing)
                        .on_click(cx.listener(|this, _, _, cx| this.step(true, cx))),
                    )
                    .child(
                        self.arrow(
                            "find-close",
                            "Close find and replace",
                            "Close (Esc)",
                            TwyneIcon::CloseCircle,
                            cx,
                        )
                        .on_click(cx.listener(|this, _, _, cx| this.close(cx))),
                    ),
            )
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(px(6.4))
                    .child(field(&self.replacement, "find-replacement", "Replace with"))
                    .child(
                        paper_button("find-replace-one", "Replace", None, cx)
                            .disabled(self.read_only || summary.current == 0)
                            .on_click(
                                cx.listener(|this, _, window, cx| this.replace(false, window, cx)),
                            ),
                    )
                    .child(
                        paper_button("find-replace-all", "Replace all", None, cx)
                            .disabled(self.read_only || nothing)
                            .on_click(
                                cx.listener(|this, _, window, cx| this.replace(true, window, cx)),
                            ),
                    ),
            )
            .child(
                div()
                    .flex()
                    .flex_wrap()
                    .gap(px(13.6))
                    .child(self.option(
                        "find-case",
                        "Match case",
                        self.case_sensitive,
                        |this, value| this.case_sensitive = value,
                        cx,
                    ))
                    .child(self.option(
                        "find-word",
                        "Whole word",
                        self.whole_word,
                        |this, value| this.whole_word = value,
                        cx,
                    ))
                    .child(self.option(
                        "find-regex",
                        "Regular expression",
                        self.regex,
                        |this, value| this.regex = value,
                        cx,
                    )),
            )
            .when(self.read_only, |this| {
                this.child(
                    div()
                        .font_family(SERIF_FONT)
                        .text_size(px(12.))
                        .text_color(rgb(colors.ink_muted))
                        .child("This manuscript is open for reading, so nothing can be replaced."),
                )
            })
            .when_some(error, |this, error| {
                this.child(
                    div()
                        .id("find-error")
                        .test_support()
                        .role(Role::Alert)
                        .aria_label(error.clone())
                        .font_family(SANS_FONT)
                        .text_size(px(13.))
                        .text_color(rgb(colors.vermilion))
                        .child(error),
                )
            })
    }
}

#[cfg(all(test, feature = "ui-tests"))]
#[path = "find_view_tests.rs"]
mod tests;
