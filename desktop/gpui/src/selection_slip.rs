//! The slip beside a chosen passage: what the writer can do with these words.
//! It offers only what works on this desk now, and says where each action
//! sends the words before they go.

use std::ops::Range;

use gpui_kit::component::tooltip::Tooltip;
use gpui_kit::prelude::*;
use gpui_kit::{
    AnyElement, App, Bounds, Context, Entity, EventEmitter, FocusHandle, KeyBinding, Pixels,
    Render, Rgba, Role, SharedString, Subscription, TestSupportExt, Window, deferred, div, px, rgb,
};

use crate::{
    assets,
    consequence::{Consequence, docket},
    editor::{
        Selection,
        view::{RichEditorEvent, RichEditorView},
    },
    floating::{above_or_below, floating},
    motion,
    theme::{DISPLAY_FONT, SANS_FONT, TYPEWRITER_FONT, mix, palette},
};

/// As wide as the web's before its row breaks.
const WIDTH: f32 = 512.;
const GAP: f32 = 10.;
const CONTEXT: &str = "TwyneSelectionSlip";

gpui_kit::actions!(
    selection_slip,
    [Next, Previous, First, Last, Lower, Upper, Leave]
);

pub fn init(cx: &mut App) {
    cx.bind_keys([
        KeyBinding::new("right", Next, Some(CONTEXT)),
        KeyBinding::new("left", Previous, Some(CONTEXT)),
        KeyBinding::new("home", First, Some(CONTEXT)),
        KeyBinding::new("end", Last, Some(CONTEXT)),
        KeyBinding::new("down", Lower, Some(CONTEXT)),
        KeyBinding::new("up", Upper, Some(CONTEXT)),
        KeyBinding::new("escape", Leave, Some(CONTEXT)),
    ]);
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SelectionAction {
    ReadAlong,
    Alternatives,
    Compare,
    Sources,
    Comment,
    Threads,
}

/// Somebody who can be asked for a reading.
#[derive(Clone, Debug, PartialEq)]
pub struct Reader {
    pub id: String,
    pub name: SharedString,
    pub role: SharedString,
    pub mark: SharedString,
    pub ink: Rgba,
}

/// What this desk can do with a passage now.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Offers {
    pub read_along: bool,
    pub alternatives: bool,
    pub compare: bool,
    /// Where a search for sources sends the words.
    pub sources: Option<Consequence>,
    pub comment: bool,
    /// Where an editor's reading sends the words, and who can be asked.
    pub readers: Option<(Consequence, Vec<Reader>)>,
    pub threads: bool,
}

#[derive(Clone, Debug, PartialEq)]
pub enum SelectionSlipEvent {
    Run(SelectionAction),
    Ask(String),
    /// Put the slip away; the words stay chosen.
    Dismissed,
    /// Give the keyboard back to the page.
    Back,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Menu {
    Readers,
    More,
}

/// One button of the row.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Item {
    Run(SelectionAction),
    Menu(Menu),
    Close,
}

struct Passage {
    range: Range<usize>,
    text: SharedString,
}

pub struct SelectionSlip {
    editor: Entity<RichEditorView>,
    offers: Offers,
    passage: Option<Passage>,
    /// What the passage was read for, so that it is read once.
    read: Option<(Selection, u64)>,
    /// The writer put the slip of this choice away.
    dismissed: Option<Selection>,
    menu: Option<Menu>,
    error: Option<SharedString>,
    row: Vec<FocusHandle>,
    items: Vec<FocusHandle>,
    _subscriptions: [Subscription; 2],
}

impl EventEmitter<SelectionSlipEvent> for SelectionSlip {}

impl SelectionSlip {
    pub fn new(editor: Entity<RichEditorView>, cx: &mut Context<Self>) -> Self {
        let subscriptions = [
            cx.observe(&editor, |this, _, cx| this.follow(cx)),
            cx.subscribe(&editor, |this, _, _: &RichEditorEvent, cx| this.follow(cx)),
        ];
        let mut this = Self {
            editor,
            offers: Offers::default(),
            passage: None,
            read: None,
            dismissed: None,
            menu: None,
            error: None,
            row: (0..9).map(|_| cx.focus_handle()).collect(),
            items: Vec::new(),
            _subscriptions: subscriptions,
        };
        this.follow(cx);
        this
    }

    pub fn editor(&self) -> &Entity<RichEditorView> {
        &self.editor
    }

    pub fn offer(&mut self, offers: Offers, cx: &mut Context<Self>) {
        if self.offers == offers {
            return;
        }
        let readers = offers.readers.as_ref().map_or(0, |(_, all)| all.len());
        while self.items.len() < readers.max(3) {
            self.items.push(cx.focus_handle());
        }
        self.offers = offers;
        cx.notify();
    }

    /// The words the slip belongs to, while it shows.
    pub fn passage(&self) -> Option<(Range<usize>, SharedString)> {
        self.passage
            .as_ref()
            .map(|passage| (passage.range.clone(), passage.text.clone()))
    }

    /// Say on the slip why an action could not begin.
    pub fn refuse(&mut self, reason: impl Into<SharedString>, cx: &mut Context<Self>) {
        self.error = Some(reason.into());
        cx.notify();
    }

    pub fn dismiss(&mut self, cx: &mut Context<Self>) {
        self.dismissed = self.editor.read(cx).selection().into();
        self.clear(cx);
    }

    fn clear(&mut self, cx: &mut Context<Self>) {
        self.menu = None;
        self.error = None;
        if self.passage.take().is_some() {
            cx.notify();
        }
    }

    /// A choice is only finished when the button comes up.
    fn follow(&mut self, cx: &mut Context<Self>) {
        let editor = self.editor.read(cx);
        if editor.is_choosing() {
            self.read = None;
            self.dismissed = None;
            return self.clear(cx);
        }
        let selection = editor.selection();
        let revision = editor.revision();
        if self.read.as_ref() == Some(&(selection, revision)) {
            return;
        }
        if self.dismissed.as_ref() == Some(&selection) {
            return;
        }
        self.dismissed = None;
        let range = selection.range();
        let text = editor.passage_text(&range);
        self.read = Some((selection, revision));
        let Some(text) = text else {
            return self.clear(cx);
        };
        let same = self
            .passage
            .as_ref()
            .is_some_and(|passage| passage.text == text);
        let moved = self
            .passage
            .as_ref()
            .is_none_or(|passage| passage.range != range);
        if same && !moved {
            return;
        }
        // A menu and a refusal belong to the words they were opened for.
        if !same {
            self.menu = None;
        }
        if !same || moved {
            self.error = None;
        }
        self.passage = Some(Passage {
            range,
            text: text.into(),
        });
        cx.notify();
    }

    fn several_words(&self) -> bool {
        self.passage
            .as_ref()
            .is_some_and(|passage| passage.text.trim().contains(char::is_whitespace))
    }

    fn row(&self) -> Vec<Item> {
        let offers = &self.offers;
        let mut row = Vec::new();
        if offers.read_along {
            row.push(Item::Run(SelectionAction::ReadAlong));
        }
        if offers.alternatives {
            row.push(Item::Run(SelectionAction::Alternatives));
        }
        if offers.compare {
            row.push(Item::Run(SelectionAction::Compare));
        }
        if offers.sources.is_some() {
            row.push(Item::Run(SelectionAction::Sources));
        }
        if offers.comment {
            row.push(Item::Run(SelectionAction::Comment));
        }
        if offers.readers.is_some() {
            row.push(Item::Menu(Menu::Readers));
        }
        if !self.more().is_empty() {
            row.push(Item::Menu(Menu::More));
        }
        row.push(Item::Close);
        row
    }

    fn more(&self) -> Vec<SelectionAction> {
        if self.offers.threads && self.several_words() {
            vec![SelectionAction::Threads]
        } else {
            Vec::new()
        }
    }

    /// Bring the keyboard from the page to the slip (Alt-F10).
    pub fn take_keyboard(&self, window: &mut Window, cx: &mut Context<Self>) -> bool {
        if self.passage.is_none() {
            return false;
        }
        window.focus(&self.row[0], cx);
        true
    }

    fn focused(&self, list: &[FocusHandle], window: &Window) -> Option<usize> {
        list.iter().position(|focus| focus.is_focused(window))
    }

    fn step(&mut self, to: fn(usize, usize) -> usize, window: &mut Window, cx: &mut Context<Self>) {
        let length = self.row().len();
        if let Some(at) = self.focused(&self.row[..length], window) {
            self.menu = None;
            window.focus(&self.row[to(at, length)].clone(), cx);
            cx.notify();
        } else {
            self.step_in_menu(to, window, cx);
        }
    }

    fn step_in_menu(
        &mut self,
        to: fn(usize, usize) -> usize,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let length = self.menu_length();
        if let Some(at) = self.focused(&self.items[..length], window) {
            window.focus(&self.items[to(at, length)].clone(), cx);
            cx.notify();
        }
    }

    fn menu_length(&self) -> usize {
        match self.menu {
            None => 0,
            Some(Menu::Readers) => self.offers.readers.as_ref().map_or(0, |(_, all)| all.len()),
            Some(Menu::More) => self.more().len(),
        }
    }

    /// Down and Up open a menu at its first or last line, then move in it.
    fn vertical(&mut self, down: bool, window: &mut Window, cx: &mut Context<Self>) {
        let row = self.row();
        let menu = self
            .focused(&self.row[..row.len()], window)
            .and_then(|at| match row[at] {
                Item::Menu(menu) => Some(menu),
                _ => None,
            });
        if let Some(menu) = menu {
            self.open_menu(menu, !down, window, cx);
        } else if down {
            self.step_in_menu(next, window, cx);
        } else {
            self.step_in_menu(previous, window, cx);
        }
    }

    fn open_menu(&mut self, menu: Menu, at_end: bool, window: &mut Window, cx: &mut Context<Self>) {
        self.menu = Some(menu);
        let length = self.menu_length();
        if length > 0 {
            let at = if at_end { length - 1 } else { 0 };
            window.focus(&self.items[at].clone(), cx);
        }
        cx.notify();
    }

    fn toggle_menu(
        &mut self,
        menu: Menu,
        by_key: bool,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        if self.menu == Some(menu) {
            self.menu = None;
        } else if by_key {
            self.open_menu(menu, false, window, cx);
        } else {
            self.menu = Some(menu);
        }
        cx.notify();
    }

    /// Escape closes a menu first, then gives the keyboard back to the page.
    fn leave(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(menu) = self.menu.take() else {
            cx.emit(SelectionSlipEvent::Back);
            return;
        };
        if let Some(at) = self.row().iter().position(|item| *item == Item::Menu(menu)) {
            window.focus(&self.row[at].clone(), cx);
        }
        cx.notify();
    }

    fn run(&mut self, action: SelectionAction, cx: &mut Context<Self>) {
        self.menu = None;
        cx.emit(SelectionSlipEvent::Run(action));
        cx.notify();
    }

    fn button(&self, index: usize, item: Item, cx: &mut Context<Self>) -> AnyElement {
        let colors = *palette(cx);
        let (id, label, icon, title, to): (_, SharedString, _, SharedString, _) = match item {
            Item::Run(action) => {
                let (id, label, icon) = words(action);
                let to = match action {
                    SelectionAction::Sources => self.offers.sources,
                    SelectionAction::Comment => Some(Consequence::Local),
                    _ => None,
                };
                let title = match action {
                    SelectionAction::ReadAlong => {
                        "Listen to this selection and ask questions as you go".into()
                    }
                    SelectionAction::Alternatives if self.several_words() => {
                        "Lock this passage and browse rewordings of about the same length (Shift+F7)"
                            .into()
                    }
                    SelectionAction::Alternatives => {
                        "Lock this word and browse synonyms, antonyms and words that fit (Shift+F7)"
                            .into()
                    }
                    SelectionAction::Compare => {
                        "Write your own revision of this sentence and compare it with the original"
                            .into()
                    }
                    SelectionAction::Sources => destination("Find sources", self.offers.sources),
                    SelectionAction::Comment => "Write a note in the margin of these words".into(),
                    SelectionAction::Threads => "Follow these words through the manuscript".into(),
                };
                (id, label.into(), Some(icon), title, to)
            }
            Item::Menu(Menu::Readers) => {
                let to = self.offers.readers.as_ref().map(|(to, _)| *to);
                (
                    "selection-readers",
                    "Ask an editor".into(),
                    Some("user"),
                    destination("Ask an editor", to),
                    to,
                )
            }
            Item::Menu(Menu::More) => (
                "selection-more",
                "More".into(),
                None,
                "More tools".into(),
                None,
            ),
            Item::Close => (
                "selection-dismiss",
                "×".into(),
                None,
                "Dismiss selection actions".into(),
                None,
            ),
        };
        let close = item == Item::Close;
        let spoken: SharedString = match (item, to) {
            (Item::Close, _) => title.clone(),
            (_, Some(to)) if to != Consequence::Local => {
                format!("{label} ({})", to.sentence()).into()
            }
            _ => label.clone(),
        };
        let line = mix(rgb(colors.rule), rgb(colors.paper), 0.72);
        let hover = mix(rgb(colors.vermilion), rgb(colors.paper), 0.06);
        gpui_kit::base::Button::new(id)
            .track_focus(&self.row[index])
            .accessibility_label(spoken)
            .px(px(9.3))
            .py(px(8.))
            .gap(px(4.8))
            .when(!close, |button| button.border_r_1().border_color(line))
            .text_color(rgb(if close {
                colors.ink_muted
            } else {
                colors.ink_light
            }))
            .font_family(TYPEWRITER_FONT)
            .text_size(px(if close { 12.8 } else { 11.2 }))
            .line_height(px(16.8))
            .hover(move |style| style.bg(hover).text_color(rgb(colors.vermilion)))
            .focus_visible(move |style| style.bg(hover).text_color(rgb(colors.vermilion)))
            .tooltip(move |window, cx| Tooltip::new(title.clone()).build(window, cx))
            .children(
                icon.and_then(assets::icon_named)
                    .map(|icon| icon.size(px(14.))),
            )
            .child(div().whitespace_nowrap().child(label))
            .when_some(to.filter(|to| *to != Consequence::Local), |button, to| {
                button.child(div().size(px(6.7)).rounded_full().bg(to.ink(cx)))
            })
            .when(matches!(item, Item::Menu(_)), |button| {
                button.children(assets::icon_named("chevron-down").map(|icon| icon.size(px(12.))))
            })
            .on_click(cx.listener(
                move |this, event: &gpui_kit::ClickEvent, window, cx| match item {
                    Item::Run(action) => this.run(action, cx),
                    Item::Menu(menu) => {
                        let by_key = matches!(event, gpui_kit::ClickEvent::Keyboard(_));
                        this.toggle_menu(menu, by_key, window, cx);
                    }
                    Item::Close => {
                        this.dismiss(cx);
                        cx.emit(SelectionSlipEvent::Dismissed);
                    }
                },
            ))
            .into_any_element()
    }

    fn menu(&self, menu: Menu, cx: &mut Context<Self>) -> AnyElement {
        let colors = *palette(cx);
        let edge = mix(rgb(colors.ink_muted), rgb(colors.paper), 0.5);
        let line = mix(rgb(colors.rule), rgb(colors.paper), 0.6);
        let row = |id: (&'static str, usize), focus: &FocusHandle, label: SharedString| {
            gpui_kit::base::Button::new(id)
                .role(Role::MenuItem)
                .track_focus(focus)
                .accessibility_label(label)
                .w_full()
                .justify_start()
                .gap(px(6.4))
                .px(px(9.6))
                .py(px(8.))
                .border_b_1()
                .border_color(line)
                .text_color(rgb(colors.ink))
                .hover(move |style| style.bg(rgb(colors.paper_soft)))
                .focus_visible(move |style| style.bg(rgb(colors.paper_soft)))
        };
        let (label, width, head, rows): (&str, f32, _, Vec<AnyElement>) = match menu {
            Menu::Readers => {
                let Some((to, readers)) = &self.offers.readers else {
                    return div().into_any_element();
                };
                let head = div()
                    .px(px(9.6))
                    .py(px(7.2))
                    .flex()
                    .items_center()
                    .justify_between()
                    .gap(px(8.))
                    .border_b_1()
                    .border_color(rgb(colors.rule))
                    .child(crate::chrome::tracked_typewriter(
                        "REQUEST A READING FROM",
                        9.6,
                        1.34,
                        colors.ink_muted,
                    ))
                    .child(docket("selection-readers-to", *to, None, None, cx));
                let rows = readers
                    .iter()
                    .enumerate()
                    .map(|(index, reader)| {
                        let id = reader.id.clone();
                        row(
                            ("selection-reader", index),
                            &self.items[index],
                            format!("{}, {}", reader.name, reader.role).into(),
                        )
                        .child(
                            div()
                                .w(px(20.8))
                                .flex_none()
                                .font_family(DISPLAY_FONT)
                                .text_size(px(16.))
                                .text_color(reader.ink)
                                .child(reader.mark.clone()),
                        )
                        .child(
                            div()
                                .flex_1()
                                .min_w_0()
                                .flex()
                                .flex_col()
                                .items_start()
                                .child(
                                    div()
                                        .font_family(DISPLAY_FONT)
                                        .font_weight(gpui_kit::FontWeight::SEMIBOLD)
                                        .text_size(px(12.5))
                                        .line_height(px(18.7))
                                        .child(reader.name.clone()),
                                )
                                .child(
                                    div()
                                        .font_family(TYPEWRITER_FONT)
                                        .text_size(px(9.3))
                                        .line_height(px(13.9))
                                        .text_color(rgb(colors.ink_muted))
                                        .child(reader.role.clone()),
                                ),
                        )
                        .on_click(cx.listener(move |this, _, _, cx| {
                            this.menu = None;
                            cx.emit(SelectionSlipEvent::Ask(id.clone()));
                            cx.notify();
                        }))
                        .into_any_element()
                    })
                    .collect();
                ("Ask an editor", 288., Some(head), rows)
            }
            Menu::More => {
                let rows = self
                    .more()
                    .into_iter()
                    .enumerate()
                    .map(|(index, action)| {
                        let (_, label, icon) = words(action);
                        row(("selection-tool", index), &self.items[index], label.into())
                            .children(assets::icon_named(icon).map(|icon| icon.size(px(15.))))
                            .child(
                                div()
                                    .font_family(DISPLAY_FONT)
                                    .font_weight(gpui_kit::FontWeight::SEMIBOLD)
                                    .text_size(px(12.5))
                                    .child(label),
                            )
                            .on_click(cx.listener(move |this, _, _, cx| this.run(action, cx)))
                            .into_any_element()
                    })
                    .collect();
                ("More tools", 176., None, rows)
            }
        };
        let panel = div()
            .id("selection-menu")
            .test_support()
            .role(Role::Menu)
            .aria_label(label)
            .occlude()
            .absolute()
            .top_full()
            .right_0()
            .mt(px(4.8))
            .w(px(width))
            .max_h(px(352.))
            .overflow_y_scroll()
            .flex()
            .flex_col()
            .border_1()
            .border_color(edge)
            .bg(rgb(colors.paper))
            .shadow_lg()
            .children(head)
            .children(rows);
        deferred(motion::arriving("selection-menu-arrives", panel, cx))
            .priority(2)
            .into_any_element()
    }
}

fn next(at: usize, length: usize) -> usize {
    (at + 1) % length
}
fn previous(at: usize, length: usize) -> usize {
    (at + length - 1) % length
}

/// The id, the words and the icon of an action.
fn words(action: SelectionAction) -> (&'static str, &'static str, &'static str) {
    match action {
        SelectionAction::ReadAlong => ("selection-read-along", "Read Along", "headphones"),
        SelectionAction::Alternatives => (
            "selection-alternatives",
            "Alternatives",
            "arrow-swap-horizontal",
        ),
        SelectionAction::Compare => ("selection-compare", "Compare a revision", "edit"),
        SelectionAction::Sources => ("selection-sources", "Find sources", "search"),
        SelectionAction::Comment => ("selection-comment", "Comment", "comment-add"),
        SelectionAction::Threads => ("selection-threads", "Threads", "diagram"),
    }
}

fn destination(label: &str, to: Option<Consequence>) -> SharedString {
    match to {
        Some(to) => format!("{label}: {}", to.sentence().to_lowercase()).into(),
        None => label.to_owned().into(),
    }
}

impl Render for SelectionSlip {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let Some(passage) = &self.passage else {
            return div().into_any_element();
        };
        let colors = *palette(cx);
        let edge = mix(rgb(colors.ink_muted), rgb(colors.paper), 0.52);
        let start: String = passage.text.chars().take(70).collect();
        let row: Vec<_> = self
            .row()
            .into_iter()
            .enumerate()
            .map(|(index, item)| self.button(index, item, cx))
            .collect();
        let slip = div()
            .id("selection-slip")
            .test_support()
            .role(Role::Toolbar)
            .aria_label(format!("Actions for “{start}”"))
            .key_context(CONTEXT)
            .occlude()
            .relative()
            .flex()
            .flex_col()
            .border_1()
            .border_color(edge)
            .bg(rgb(colors.paper))
            .shadow_lg()
            // The page keeps its choice and the keyboard.
            .on_mouse_down(gpui_kit::MouseButton::Left, |_, window, cx| {
                window.prevent_default();
                cx.stop_propagation();
            })
            .on_action(cx.listener(|this, _: &Next, window, cx| this.step(next, window, cx)))
            .on_action(cx.listener(|this, _: &Previous, window, cx| {
                this.step(previous, window, cx);
            }))
            .on_action(cx.listener(|this, _: &First, window, cx| {
                this.step(|_, _| 0, window, cx);
            }))
            .on_action(cx.listener(|this, _: &Last, window, cx| {
                this.step(|_, length| length - 1, window, cx);
            }))
            .on_action(cx.listener(|this, _: &Lower, window, cx| this.vertical(true, window, cx)))
            .on_action(cx.listener(|this, _: &Upper, window, cx| this.vertical(false, window, cx)))
            .on_action(cx.listener(|this, _: &Leave, window, cx| this.leave(window, cx)))
            .child(div().flex().flex_wrap().items_stretch().children(row))
            .when_some(self.error.clone(), |slip, error| {
                slip.child(
                    div()
                        .id("selection-refusal")
                        .test_support()
                        .role(Role::Status)
                        .aria_label(error.clone())
                        .px(px(8.8))
                        .py(px(6.4))
                        .border_t_1()
                        .border_color(mix(rgb(colors.vermilion), rgb(colors.paper), 0.3))
                        .font_family(SANS_FONT)
                        .text_size(px(11.5))
                        .line_height(px(16.))
                        .text_color(rgb(colors.vermilion))
                        .child(error),
                )
            })
            .children(self.menu.map(|menu| self.menu(menu, cx)));
        motion::arriving("selection-slip-arrives", slip, cx)
    }
}

/// The slip above the chosen words, or below them where there is no room.
pub fn overlay(slip: &Entity<SelectionSlip>, page: Bounds<Pixels>, cx: &App) -> Option<AnyElement> {
    slip.read(cx).passage.as_ref()?;
    let of = slip.clone();
    let anchor = move |cx: &App| {
        let slip = of.read(cx);
        let range = &slip.passage.as_ref()?.range;
        let bounds = slip.editor.read(cx).range_endpoint_bounds(range)?;
        // Words scrolled out of sight take their slip with them.
        (bounds.bottom() > page.top() && bounds.top() < page.bottom()).then_some(bounds)
    };
    Some(floating(
        anchor,
        px(WIDTH),
        move |room, extent| above_or_below(room.anchor, page, extent, px(GAP)),
        1,
        div().flex().justify_center().child(slip.clone()),
    ))
}

#[cfg(all(test, feature = "ui-tests"))]
#[path = "selection_slip_tests.rs"]
mod selection_slip_tests;
