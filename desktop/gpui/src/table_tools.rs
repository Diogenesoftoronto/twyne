//! The table tools, shown beside the table the caret is in: rows, columns and
//! cells above, and the format of the chosen cells below. What they offer and
//! say follows the web editor's floating toolbar.

use crate::{
    assets::{self, TwyneIcon},
    color_picker::{ColorEvent, ColorKind, ColorPicker},
    compositor::{Choice, ChoiceState, Choices, hex_rgb},
    editor::{
        Command, NodePath, TableCommand, TableState,
        table_format::{
            CellBorder, CellChange, CellPlace, CellPreset, TableAlign, TableStyle, TableWidth,
        },
        view::RichEditorView,
    },
    floating::{above_or_below, floating},
    theme::{self, SANS_FONT, TYPEWRITER_FONT},
};
use gpui_kit::component::{
    Disableable, IndexPath, Selectable, Sizable,
    button::{Button, ButtonVariants},
    input::{Input, InputEvent, InputState},
    searchable_list::SearchableVec,
    select::{Select, SelectEvent, SelectState},
};
use gpui_kit::prelude::*;
use gpui_kit::{
    AnyElement, App, Bounds, Context, Div, Entity, EventEmitter, Focusable, MouseButton, Pixels,
    Render, Role, SharedString, Stateful, Subscription, TestSupportExt, Window, anchored,
    base::ObservedElement, deferred, div, px, rgb,
};

/// As wide as the web editor's toolbar.
const WIDTH: f32 = 760.;
const GAP: f32 = 8.;
/// What a menu says when the chosen cells differ. Choosing it changes nothing.
const MIXED: &str = "mixed";

#[derive(Clone, Debug)]
pub enum TableToolsEvent {
    /// A command the table could not take, in words for the writer.
    Refused(String),
}

/// A menu that shows how the table or its cells are set now.
struct Menu {
    state: ChoiceState,
    choices: Vec<(SharedString, String)>,
    value: String,
}

impl Menu {
    fn new<T: 'static>(
        choices: &[(&str, &str)],
        window: &mut Window,
        cx: &mut Context<T>,
        chosen: impl Fn(&mut T, &str, &mut Window, &mut Context<T>) + 'static,
        subscriptions: &mut Vec<Subscription>,
    ) -> Self {
        let choices: Vec<(SharedString, String)> = choices
            .iter()
            .map(|(label, value)| ((*label).to_owned().into(), (*value).to_owned()))
            .collect();
        let items = Self::items(&choices);
        let state = cx.new(|cx| SelectState::new(items, Some(IndexPath::new(0)), window, cx));
        subscriptions.push(cx.subscribe_in(
            &state,
            window,
            move |this, _, event: &SelectEvent<Choices>, window, cx| {
                if let SelectEvent::Confirm(Some(value)) = event {
                    chosen(this, value, window, cx);
                }
            },
        ));
        Self {
            state,
            value: choices[0].1.clone(),
            choices,
        }
    }

    fn items(choices: &[(SharedString, String)]) -> Choices {
        SearchableVec::new(
            choices
                .iter()
                .map(|(label, value)| Choice {
                    label: label.clone(),
                    value: value.clone(),
                })
                .collect::<Vec<_>>(),
        )
    }

    /// Show `value`, with a line of its own when the menu has none for it.
    fn show(&mut self, own: &[(&str, &str)], value: &str, window: &mut Window, cx: &mut App) {
        let mut choices: Vec<(SharedString, String)> = own
            .iter()
            .map(|(label, value)| ((*label).to_owned().into(), (*value).to_owned()))
            .collect();
        if value == MIXED {
            choices.insert(0, ("Mixed".into(), MIXED.into()));
        } else if own.iter().all(|(_, own)| *own != value) {
            choices.push((value.to_owned().into(), value.into()));
        }
        // After a choice the menu shows that one, also where nothing changed.
        let shown = self.state.read(cx).selected_value().cloned();
        if self.choices == choices && shown.as_deref() == Some(value) {
            return;
        }
        self.state.update(cx, |state, cx| {
            if self.choices != choices {
                state.set_items(Self::items(&choices), window, cx);
            }
            state.set_selected_value(&value.to_owned(), window, cx);
        });
        self.choices = choices;
        self.value = value.to_owned();
    }
}

const WIDTHS: [(&str, &str); 8] = [
    ("Document default", ""),
    ("Auto", "auto"),
    ("50%", "50%"),
    ("75%", "75%"),
    ("100%", "100%"),
    ("320 px", "320px"),
    ("480 px", "480px"),
    ("640 px", "640px"),
];
const STYLES: [(&str, &str); 5] = [
    ("Document default", ""),
    ("Plain", "plain"),
    ("Grid", "grid"),
    ("Banded rows", "banded-rows"),
    ("Minimal", "minimal"),
];
const PRESETS: [(&str, &str); 7] = [
    ("Custom", ""),
    ("Plain", "plain"),
    ("Grid", "grid"),
    ("Banded", "banded-rows"),
    ("Minimal", "minimal"),
    ("Header", "header"),
    ("Accent", "accent"),
];
const PLACES: [(&str, &str); 4] = [
    ("Default", ""),
    ("Top", "top"),
    ("Middle", "middle"),
    ("Bottom", "bottom"),
];
const BORDERS: [(&str, &str); 6] = [
    ("Default", ""),
    ("None", "none"),
    ("Solid", "solid"),
    ("Dashed", "dashed"),
    ("Dotted", "dotted"),
    ("Double", "double"),
];
const BORDER_WIDTHS: [(&str, &str); 6] = [
    ("Default", ""),
    ("0 px", "0"),
    ("1 px", "1"),
    ("2 px", "2"),
    ("3 px", "3"),
    ("4 px", "4"),
];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum CellColor {
    Shading,
    Border,
}

struct OpenColor {
    which: CellColor,
    picker: Entity<ColorPicker>,
    _subscription: Subscription,
}

pub struct TableTools {
    editor: Entity<RichEditorView>,
    state: Option<TableState>,
    width: Menu,
    style: Menu,
    preset: Menu,
    place: Menu,
    border: Menu,
    border_width: Menu,
    caption: Entity<InputState>,
    /// The table whose caption is in the field, and the words as they are set.
    captioned: Option<(NodePath, String)>,
    color: Option<OpenColor>,
    _subscriptions: Vec<Subscription>,
}

impl EventEmitter<TableToolsEvent> for TableTools {}

fn cells(change: CellChange) -> TableCommand {
    TableCommand::Cells(change)
}

impl TableTools {
    pub fn new(
        editor: Entity<RichEditorView>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Self {
        let mut subscriptions = Vec::new();
        let kept = &mut subscriptions;
        let width = Menu::new(
            &WIDTHS,
            window,
            cx,
            |this: &mut Self, value, window, cx| {
                this.run(TableCommand::Width(TableWidth::parse(value)), window, cx)
            },
            kept,
        );
        let style = Menu::new(
            &STYLES,
            window,
            cx,
            |this: &mut Self, value, window, cx| {
                this.run(TableCommand::Style(TableStyle::named(value)), window, cx)
            },
            kept,
        );
        let preset = Menu::new(
            &PRESETS,
            window,
            cx,
            |this: &mut Self, value, window, cx| match CellPreset::named(value) {
                Some(preset) => this.run(cells(CellChange::Preset(preset)), window, cx),
                None => this.refresh(window, cx),
            },
            kept,
        );
        let place = Menu::new(
            &PLACES,
            window,
            cx,
            |this: &mut Self, value, window, cx| {
                if value != MIXED {
                    let place = CellPlace::named(value);
                    this.run(cells(CellChange::Place(place)), window, cx);
                }
            },
            kept,
        );
        let border = Menu::new(
            &BORDERS,
            window,
            cx,
            |this: &mut Self, value, window, cx| {
                if value != MIXED {
                    let border = CellBorder::named(value);
                    this.run(cells(CellChange::Border(border)), window, cx);
                }
            },
            kept,
        );
        let border_width = Menu::new(
            &BORDER_WIDTHS,
            window,
            cx,
            |this: &mut Self, value, window, cx| {
                if value != MIXED {
                    let width = value.parse().ok();
                    this.run(cells(CellChange::BorderWidth(width)), window, cx);
                }
            },
            kept,
        );
        let caption = cx.new(|cx| InputState::new(window, cx).placeholder("Add a table caption"));
        subscriptions.push(cx.subscribe_in(
            &caption,
            window,
            |this, _, event: &InputEvent, window, cx| match event {
                InputEvent::Blur => this.set_caption(window, cx),
                InputEvent::PressEnter { .. } => {
                    this.set_caption(window, cx);
                    this.return_to_words(window, cx);
                }
                _ => {}
            },
        ));
        subscriptions.push(cx.observe_in(&editor, window, |this, _, window, cx| {
            this.refresh(window, cx)
        }));
        let mut tools = Self {
            editor,
            state: None,
            width,
            style,
            preset,
            place,
            border,
            border_width,
            caption,
            captioned: None,
            color: None,
            _subscriptions: subscriptions,
        };
        tools.refresh(window, cx);
        tools
    }

    pub fn editor(&self) -> &Entity<RichEditorView> {
        &self.editor
    }

    /// Whether the caret is in a table that can be changed.
    pub fn is_shown(&self) -> bool {
        self.state.is_some()
    }

    fn refresh(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let editor = self.editor.read(cx);
        let state = editor.table_state().filter(|_| !editor.is_read_only());
        let moved =
            self.state.as_ref().map(|state| &state.path) != state.as_ref().map(|state| &state.path);
        if moved {
            self.color = None;
            // Words typed in the field belong to the table that was left.
            self.set_caption(window, cx);
        }
        let Some(state) = state else {
            if self.state.take().is_some() {
                self.captioned = None;
                cx.notify();
            }
            return;
        };
        let word = |value: Option<&'static str>| value.unwrap_or_default();
        let width = state.format.width.map(|width| width.to_string());
        self.width
            .show(&WIDTHS, width.as_deref().unwrap_or_default(), window, cx);
        let style = word(state.format.style.map(TableStyle::name));
        self.style.show(&STYLES, style, window, cx);
        let own = &state.cells;
        let preset = own
            .preset
            .map_or(MIXED, |own| word(own.map(CellPreset::name)));
        self.preset.show(&PRESETS, preset, window, cx);
        let place = own
            .place
            .map_or(MIXED, |own| word(own.map(CellPlace::name)));
        self.place.show(&PLACES, place, window, cx);
        let border = own
            .border
            .map_or(MIXED, |own| word(own.map(CellBorder::name)));
        self.border.show(&BORDERS, border, window, cx);
        let width = own.border_width.map_or(MIXED.to_owned(), |own| {
            own.map(|width| width.to_string()).unwrap_or_default()
        });
        self.border_width.show(&BORDER_WIDTHS, &width, window, cx);

        let words = state.format.caption.clone().unwrap_or_default();
        let captioned = Some((state.path.clone(), words.clone()));
        if self.captioned != captioned {
            self.captioned = captioned;
            self.caption
                .update(cx, |caption, cx| caption.set_value(words, window, cx));
        }
        if let Some(color) = &self.color {
            let value = match color.which {
                CellColor::Shading => own.background.clone().flatten(),
                CellColor::Border => own.border_color.clone().flatten(),
            };
            color
                .picker
                .update(cx, |picker, cx| picker.set_value(value.as_deref(), cx));
        }
        self.state = Some(state);
        cx.notify();
    }

    fn run(&mut self, command: TableCommand, window: &mut Window, cx: &mut Context<Self>) {
        self.execute(Command::Table(command), window, cx);
        self.return_to_words(window, cx);
    }

    fn execute(&mut self, command: Command, window: &mut Window, cx: &mut Context<Self>) {
        let done = self
            .editor
            .update(cx, |editor, cx| editor.execute(command, window, cx));
        if let Err(error) = done {
            cx.emit(TableToolsEvent::Refused(error.to_string()));
        }
        self.refresh(window, cx);
    }

    fn return_to_words(&self, window: &mut Window, cx: &mut Context<Self>) {
        let words = self.editor.read(cx).focus_handle(cx);
        window.focus(&words, cx);
    }

    fn set_caption(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some((table, own)) = self.captioned.clone() else {
            return;
        };
        let written = self.caption.read(cx).value().to_string();
        if written == own {
            return;
        }
        self.captioned = Some((table.clone(), written.clone()));
        self.execute(
            Command::CaptionTable {
                table,
                caption: Some(written).filter(|words| !words.trim().is_empty()),
            },
            window,
            cx,
        );
    }

    fn toggle_color(&mut self, which: CellColor, window: &mut Window, cx: &mut Context<Self>) {
        let was = self.color.take().map(|color| color.which);
        cx.notify();
        let Some(state) = self.state.as_ref().filter(|_| was != Some(which)) else {
            return;
        };
        let (kind, title, clear, value) = match which {
            CellColor::Shading => (
                ColorKind::Highlight,
                "Cell shading",
                "No cell shading",
                &state.cells.background,
            ),
            CellColor::Border => (
                ColorKind::Ink,
                "Cell border colour",
                "Default border colour",
                &state.cells.border_color,
            ),
        };
        let value = value.clone().flatten();
        let picker = cx.new(|cx| ColorPicker::new(kind, title, clear, value, window, cx));
        let subscription = cx.subscribe_in(
            &picker,
            window,
            move |this, _, event: &ColorEvent, window, cx| {
                let color = match event {
                    ColorEvent::Pick(color) => Some(color.clone()),
                    ColorEvent::Clear => None,
                    ColorEvent::Close => {
                        this.color = None;
                        cx.notify();
                        return;
                    }
                };
                let change = match which {
                    CellColor::Shading => CellChange::Background(color),
                    CellColor::Border => CellChange::BorderColor(color),
                };
                this.run(cells(change), window, cx);
            },
        );
        self.color = Some(OpenColor {
            which,
            picker,
            _subscription: subscription,
        });
    }

    fn icon_button(
        &self,
        id: &'static str,
        name: &'static str,
        icon: TwyneIcon,
        destructive: bool,
        cx: &App,
    ) -> Button {
        let colors = *theme::palette(cx);
        Button::new(id)
            .ghost()
            .size(px(32.))
            .p(px(0.))
            .rounded(px(2.))
            .text_color(rgb(if destructive {
                colors.vermilion
            } else {
                colors.ink_light
            }))
            .accessibility_label(name)
            .tooltip(name)
            .child(assets::icon(icon).with_size(px(17.)))
    }

    fn action(
        &self,
        (id, name, icon, command): (&'static str, &'static str, TwyneIcon, TableCommand),
        available: bool,
        cx: &mut Context<Self>,
    ) -> Button {
        let destructive = matches!(
            command,
            TableCommand::DeleteRow | TableCommand::DeleteColumn | TableCommand::DeleteTable
        );
        self.icon_button(id, name, icon, destructive, cx)
            .disabled(!available)
            .opacity(if available { 1. } else { 0.35 })
            .on_click(cx.listener(move |this, _, window, cx| {
                let mut command = command.clone();
                if let TableCommand::DistributeColumns { width } = &mut command {
                    let table = this.state.as_ref().map(|state| state.path.clone());
                    *width = table.and_then(|table| this.editor.read(cx).table_width(&table));
                }
                this.run(command, window, cx);
            }))
    }

    fn group(
        &self,
        name: &'static str,
        actions: Vec<Button>,
        cx: &App,
    ) -> impl IntoElement + use<> {
        let colors = *theme::palette(cx);
        div()
            .id(SharedString::from(format!("table-tools-{name}")))
            .test_support()
            .role(Role::Group)
            .aria_label(format!("{name} actions"))
            .flex()
            .items_center()
            .gap(px(4.))
            .p(px(4.))
            .rounded(px(2.))
            .border_1()
            .border_color(rgb(colors.rule))
            .bg(rgb(colors.paper_soft))
            .child(
                div()
                    .px(px(4.))
                    .text_size(px(9.28))
                    .text_color(rgb(colors.ink_muted))
                    .child(name.to_uppercase()),
            )
            .children(actions)
    }

    fn menu(
        &self,
        id: &'static str,
        label: &'static str,
        menu: &Menu,
        width: f32,
        cx: &App,
    ) -> Div {
        let colors = *theme::palette(cx);
        labelled(label).child(
            Select::new(&menu.state)
                .id(id)
                .accessibility_label(label)
                .small()
                .w(px(width))
                .h(px(26.))
                .font_family(SANS_FONT)
                .text_size(px(11.2))
                .bg(rgb(colors.paper))
                .text_color(rgb(colors.ink))
                .rounded(px(0.))
                .border_color(rgb(colors.rule)),
        )
    }

    fn alignments(
        &self,
        name: &'static str,
        ids: [(&'static str, &'static str); 3],
        own: Option<TableAlign>,
        cx: &mut Context<Self>,
        command: fn(TableAlign) -> TableCommand,
    ) -> impl IntoElement + use<> {
        let colors = *theme::palette(cx);
        let icons = [
            TwyneIcon::TextAlignLeft,
            TwyneIcon::TextAlignCenter,
            TwyneIcon::TextAlignRight,
        ];
        let buttons: Vec<_> =
            TableAlign::ALL
                .iter()
                .copied()
                .zip(ids)
                .zip(icons)
                .map(|((align, (id, name)), icon)| {
                    let on = own == Some(align);
                    self.icon_button(id, name, icon, false, cx)
                        .size(px(28.))
                        .toggled(on)
                        .selected(on)
                        .when(on, |this| {
                            this.text_color(rgb(colors.vermilion))
                                .bg(rgb(colors.sidebar))
                        })
                        .on_click(cx.listener(move |this, _, window, cx| {
                            this.run(command(align), window, cx)
                        }))
                })
                .collect();
        div()
            .id(name)
            .role(Role::Group)
            .aria_label(name)
            .flex()
            .children(buttons)
    }

    fn color_button(
        &self,
        id: &'static str,
        label: &'static str,
        which: CellColor,
        value: Option<&str>,
        cx: &mut Context<Self>,
    ) -> impl IntoElement + use<> {
        let colors = *theme::palette(cx);
        let open = self.color.as_ref().filter(|open| open.which == which);
        let swatch = div()
            .size(px(12.))
            .border_1()
            .border_color(rgb(colors.rule))
            .when_some(value, |this, color| this.bg(rgb(hex_rgb(color))));
        div()
            .relative()
            .child(
                text_button(id, label, cx)
                    .toggled(open.is_some())
                    .child(swatch)
                    .on_click(
                        cx.listener(move |this, _, window, cx| {
                            this.toggle_color(which, window, cx)
                        }),
                    ),
            )
            .children(open.map(|open| {
                deferred(
                    anchored()
                        .snap_to_window_with_margin(px(8.))
                        .child(div().pt(px(4.)).child(open.picker.clone())),
                )
                .priority(1)
            }))
    }

    fn toolbar(&self, state: &TableState, cx: &mut Context<Self>) -> AnyElement {
        let colors = *theme::palette(cx);
        let rows = [
            (
                "table-row-above",
                "Add row above",
                TwyneIcon::ArrowUp,
                TableCommand::AddRowBefore,
            ),
            (
                "table-row-below",
                "Add row below",
                TwyneIcon::ArrowDown,
                TableCommand::AddRowAfter,
            ),
            (
                "table-row-delete",
                "Delete row",
                TwyneIcon::Trash,
                TableCommand::DeleteRow,
            ),
            (
                "table-row-header",
                "Toggle header row",
                TwyneIcon::RowHorizontal,
                TableCommand::ToggleHeaderRow,
            ),
        ];
        let columns = [
            (
                "table-column-left",
                "Add column left",
                TwyneIcon::ArrowLeft,
                TableCommand::AddColumnBefore,
            ),
            (
                "table-column-right",
                "Add column right",
                TwyneIcon::ArrowRight,
                TableCommand::AddColumnAfter,
            ),
            (
                "table-column-delete",
                "Delete column",
                TwyneIcon::Trash,
                TableCommand::DeleteColumn,
            ),
            (
                "table-column-header",
                "Toggle header column",
                TwyneIcon::RowVertical,
                TableCommand::ToggleHeaderColumn,
            ),
            (
                "table-columns-equal",
                "Distribute columns",
                TwyneIcon::AlignHorizontalSpacing,
                TableCommand::DistributeColumns { width: None },
            ),
        ];
        let rows: Vec<_> = rows
            .into_iter()
            .map(|action| self.action(action, true, cx))
            .collect();
        let several = state.columns > 1;
        let columns: Vec<_> = columns
            .into_iter()
            .map(|action| {
                let shares = matches!(action.3, TableCommand::DistributeColumns { .. });
                self.action(action, several || !shares, cx)
            })
            .collect();
        let merge = (
            "table-cells-merge",
            "Merge cells",
            TwyneIcon::Link,
            TableCommand::MergeCells,
        );
        let split = (
            "table-cell-split",
            "Split cell",
            TwyneIcon::LinkBroken,
            TableCommand::SplitCell,
        );
        let both = vec![
            self.action(merge, state.merge, cx),
            self.action(split, state.split, cx),
        ];
        let delete = (
            "table-delete",
            "Delete table",
            TwyneIcon::Trash,
            TableCommand::DeleteTable,
        );
        let delete = vec![self.action(delete, true, cx)];
        card("table-tools", "Table tools", cx)
            .child(
                div()
                    .flex()
                    .flex_wrap()
                    .items_start()
                    .gap(px(GAP))
                    .child(self.group("Rows", rows, cx))
                    .child(self.group("Columns", columns, cx))
                    .child(self.group("Cells", both, cx))
                    .child(self.group("Table", delete, cx)),
            )
            .child(
                div()
                    .flex()
                    .flex_wrap()
                    .items_center()
                    .gap(px(GAP))
                    .pt(px(GAP))
                    .border_t_1()
                    .border_color(rgb(colors.rule))
                    .child(self.menu("table-width", "Width", &self.width, 128., cx))
                    .child(self.alignments(
                        "Table alignment",
                        [
                            ("table-left", "Table to the left"),
                            ("table-center", "Table in the middle"),
                            ("table-right", "Table to the right"),
                        ],
                        Some(state.format.align),
                        cx,
                        TableCommand::Align,
                    ))
                    .child(self.menu("table-style", "Style", &self.style, 128., cx))
                    .child(
                        labelled("Caption").min_w(px(176.)).flex_1().child(
                            Input::new(&self.caption)
                                .id("table-caption")
                                .aria_label("Caption")
                                .small()
                                .min_w(px(160.))
                                .flex_1()
                                .rounded(px(0.)),
                        ),
                    ),
            )
            .into_any_element()
    }

    fn cell_panel(&self, state: &TableState, cx: &mut Context<Self>) -> AnyElement {
        let own = &state.cells;
        let background = own.background.clone().flatten();
        let border = own.border_color.clone().flatten();
        card("table-cell-tools", "Cell formatting", cx)
            .child(
                div()
                    .flex()
                    .flex_wrap()
                    .items_center()
                    .gap(px(GAP))
                    .child(self.menu("cell-style", "Cell style", &self.preset, 92., cx))
                    .child(self.color_button(
                        "cell-shading",
                        "Shading",
                        CellColor::Shading,
                        background.as_deref(),
                        cx,
                    ))
                    .child(self.alignments(
                        "Horizontal cell alignment",
                        [
                            ("cell-left", "Align cell left"),
                            ("cell-center", "Align cell center"),
                            ("cell-right", "Align cell right"),
                        ],
                        own.align.flatten(),
                        cx,
                        |align| cells(CellChange::Align(Some(align))),
                    ))
                    .child(self.menu("cell-place", "Vertical", &self.place, 84., cx))
                    .child(self.menu("cell-border", "Border", &self.border, 84., cx))
                    .child(self.menu("cell-border-width", "Width", &self.border_width, 84., cx))
                    .child(self.color_button(
                        "cell-border-color",
                        "Border colour",
                        CellColor::Border,
                        border.as_deref(),
                        cx,
                    ))
                    .child(text_button("cell-clear", "Clear cell format", cx).on_click(
                        cx.listener(|this, _, window, cx| {
                            this.run(cells(CellChange::Clear), window, cx)
                        }),
                    )),
            )
            .into_any_element()
    }
}

fn labelled(label: &'static str) -> Div {
    div()
        .flex()
        .items_center()
        .gap(px(4.))
        .text_size(px(10.4))
        .child(label)
}

fn text_button(id: &'static str, label: &'static str, cx: &App) -> Button {
    let colors = *theme::palette(cx);
    Button::new(id)
        .small()
        .label(label)
        .font_family(TYPEWRITER_FONT)
        .text_size(px(10.4))
        .h(px(26.))
        .px(px(8.))
        .rounded(px(2.))
        .bg(rgb(colors.paper))
        .text_color(rgb(colors.ink_light))
        .border_color(rgb(colors.rule))
}

fn card(id: &'static str, name: &'static str, cx: &App) -> ObservedElement<Stateful<Div>> {
    let colors = *theme::palette(cx);
    div()
        .id(id)
        .test_support()
        .role(Role::Toolbar)
        .aria_label(name)
        .w_full()
        .flex()
        .flex_col()
        .gap(px(GAP))
        .p(px(GAP))
        .font_family(TYPEWRITER_FONT)
        .text_color(rgb(colors.ink))
        .bg(rgb(colors.paper))
        .border_1()
        .border_color(rgb(colors.rule))
        .rounded(px(4.))
        .shadow_md()
        .occlude()
        .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
}

impl Render for TableTools {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let mut stack = div().w_full().flex().flex_col().gap(px(GAP));
        if let Some(state) = self.state.clone() {
            stack = stack
                .child(self.toolbar(&state, cx))
                .child(self.cell_panel(&state, cx));
        }
        stack
    }
}

/// The tools beside their table while it is in sight, within the page.
pub fn overlay(tools: &Entity<TableTools>, page: Bounds<Pixels>, cx: &App) -> Option<AnyElement> {
    if !tools.read(cx).is_shown() {
        return None;
    }
    let own = tools.clone();
    let anchor = move |cx: &App| {
        let tools = own.read(cx);
        let bounds = tools
            .editor
            .read(cx)
            .table_bounds(&tools.state.as_ref()?.path)?;
        (bounds.top() < page.bottom() && bounds.bottom() > page.top()).then_some(bounds)
    };
    Some(floating(
        anchor,
        px(WIDTH),
        move |room, extent| {
            // The page gives the height; at its sides the tools may reach over
            // the margins.
            let across = Bounds {
                origin: gpui_kit::point(px(0.), page.top()),
                size: gpui_kit::size(room.window.width, page.size.height),
            };
            above_or_below(room.anchor, across, extent, px(GAP))
        },
        // Their own menus and cards are laid over them.
        0,
        tools.clone(),
    ))
}

#[cfg(all(test, feature = "ui-tests"))]
#[path = "table_tools_tests.rs"]
mod tests;
