//! The compositor's keys: every shortcut of the manuscript and the desk, to
//! search by name or by key. The manuscript's names and chords are the web
//! app's own (`assets/editor/keybindings.json`); the desk's are this app's.

use std::sync::OnceLock;

use gpui_kit::component::{
    Sizable,
    button::{Button, ButtonVariants},
    input::{Input, InputEvent, InputState},
};
use gpui_kit::prelude::*;
use gpui_kit::{
    App, Context, Entity, EventEmitter, FocusHandle, Focusable, FontWeight, Render, Role,
    ScrollHandle, Subscription, TestSupportExt, Window, deferred, div, px, rgb,
};
use serde::Deserialize;

use crate::{
    chrome::{dept_label, tracked_typewriter},
    motion,
    theme::{DISPLAY_FONT, SANS_FONT, SERIF_FONT, TYPEWRITER_FONT, palette},
};

#[derive(Clone, Debug, Deserialize)]
pub struct Shortcut {
    pub id: String,
    pub label: String,
    pub description: String,
    pub group: String,
    /// As the web writes them: `Mod-Shift-x`.
    pub chords: Vec<String>,
}

/// Commands of rooms and tools that this app does not have.
const ABSENT: [&str; 4] = [
    "review.story-file",
    "view.set-here",
    "view.typeset-here",
    "review.alternatives",
];

/// What only this app binds: id, name, description, group and chord.
const DESK: [[&str; 5]; 11] = [
    [
        "navigate.find-next",
        "Next match",
        "Go to the next place with the words you are looking for.",
        "navigation",
        "Mod-g",
    ],
    [
        "navigate.find-previous",
        "Previous match",
        "Go to the place before.",
        "navigation",
        "Mod-Shift-g",
    ],
    [
        "view.zen",
        "Zen mode",
        "Hide surrounding panels and focus on the manuscript.",
        "view",
        "Mod-Shift-f",
    ],
    [
        "view.folios",
        "Folios",
        "Show or hide the list of folios.",
        "view",
        "Mod-Shift-l",
    ],
    [
        "view.board",
        "Board",
        "Show or hide the board beside the manuscript.",
        "view",
        "Mod-Shift-m",
    ],
    [
        "view.write",
        "Write",
        "Return to the writing page.",
        "view",
        "Mod-1",
    ],
    [
        "view.read",
        "Read",
        "See the pages as they will print.",
        "view",
        "Mod-2",
    ],
    [
        "desk.new",
        "New folio",
        "Begin another manuscript.",
        "desk",
        "Mod-n",
    ],
    [
        "desk.import",
        "Import",
        "Bring in a manuscript from a file.",
        "desk",
        "Mod-o",
    ],
    [
        "desk.export",
        "Export",
        "Write the manuscript to a file.",
        "desk",
        "Mod-Shift-e",
    ],
    [
        "desk.save",
        "Save now",
        "Store the manuscript on this device without waiting for a pause.",
        "desk",
        "Mod-s",
    ],
];

const GROUPS: [(&str, &str); 10] = [
    ("text", "Text formatting"),
    ("paragraph", "Paragraphs"),
    ("structure", "Structure"),
    ("insert", "Insert"),
    ("review", "Review"),
    ("navigation", "Navigation"),
    ("table", "Tables"),
    ("history", "History"),
    ("view", "View"),
    ("desk", "The desk"),
];

/// Every shortcut this app answers.
pub fn shortcuts() -> &'static [Shortcut] {
    static SHORTCUTS: OnceLock<Vec<Shortcut>> = OnceLock::new();
    SHORTCUTS.get_or_init(|| {
        let mut shortcuts: Vec<Shortcut> =
            serde_json::from_str(include_str!("../assets/editor/keybindings.json"))
                .expect("the web's shortcut reference");
        shortcuts.retain(|shortcut| !ABSENT.contains(&shortcut.id.as_str()));
        shortcuts.extend(DESK.map(|[id, label, description, group, chord]| Shortcut {
            id: id.into(),
            label: label.into(),
            description: description.into(),
            group: group.into(),
            chords: vec![chord.into()],
        }));
        shortcuts
    })
}

/// A chord as it is written on the keys of this machine.
pub fn written(chord: &str, mac: bool) -> String {
    let mut parts: Vec<&str> = chord.split('-').filter(|part| !part.is_empty()).collect();
    let key = parts.pop().unwrap_or_default();
    let key = match key {
        "Enter" if mac => "↩".into(),
        "Tab" if mac => "⇥".into(),
        "Escape" => "Esc".into(),
        "Backspace" if mac => "⌫".into(),
        "Delete" if mac => "⌦".into(),
        key if key.chars().count() == 1 => key.to_uppercase(),
        key => key.to_owned(),
    };
    let modifiers = parts.into_iter().filter_map(|part| match (part, mac) {
        ("Mod", true) => Some("⌘"),
        ("Ctrl", true) => Some("⌃"),
        ("Alt", true) => Some("⌥"),
        ("Shift", true) => Some("⇧"),
        ("Mod" | "Ctrl", false) => Some("Ctrl"),
        ("Alt" | "Shift", false) => Some(part),
        _ => None,
    });
    let mut words: Vec<String> = modifiers.map(str::to_owned).collect();
    words.push(key);
    words.join(if mac { "" } else { "+" })
}

/// The shortcuts that hold every word of the search, in name or in key.
pub fn matching(query: &str, mac: bool) -> Vec<&'static Shortcut> {
    let query = query.to_lowercase();
    let terms: Vec<&str> = query.split_whitespace().collect();
    shortcuts()
        .iter()
        .filter(|shortcut| {
            let mut words = [
                shortcut.id.as_str(),
                &shortcut.label,
                &shortcut.description,
                &shortcut.group,
            ]
            .join(" ");
            for chord in &shortcut.chords {
                words.push(' ');
                words.push_str(&written(chord, mac));
            }
            let words = words.to_lowercase();
            terms.iter().all(|term| words.contains(term))
        })
        .collect()
}

pub enum ShortcutDialogEvent {
    Close,
}

pub struct ShortcutDialog {
    search: Entity<InputState>,
    scroll: ScrollHandle,
    _subscription: Subscription,
}

impl EventEmitter<ShortcutDialogEvent> for ShortcutDialog {}
impl Focusable for ShortcutDialog {
    fn focus_handle(&self, cx: &App) -> FocusHandle {
        self.search.read(cx).focus_handle(cx)
    }
}

impl ShortcutDialog {
    pub fn new(window: &mut Window, cx: &mut Context<Self>) -> Self {
        let search =
            cx.new(|cx| InputState::new(window, cx).placeholder("Search commands or keys"));
        let subscription = cx.subscribe(&search, |this, _, event: &InputEvent, cx| {
            if matches!(event, InputEvent::Change) {
                this.scroll.set_offset(Default::default());
                cx.notify();
            }
        });
        Self {
            search,
            scroll: ScrollHandle::new(),
            _subscription: subscription,
        }
    }

    fn rows(&self, cx: &App) -> impl IntoElement {
        let colors = *palette(cx);
        let mac = cfg!(target_os = "macos");
        let found = matching(&self.search.read(cx).value(), mac);
        let mut list = div().flex().flex_col().gap(px(20.));
        if found.is_empty() {
            return list.child(
                div()
                    .id("shortcut-none")
                    .test_support()
                    .role(Role::Status)
                    .aria_label("No shortcuts match that search.")
                    .py(px(32.))
                    .flex()
                    .justify_center()
                    .font_family(SERIF_FONT)
                    .text_size(px(14.))
                    .text_color(rgb(colors.ink_muted))
                    .child("No shortcuts match that search."),
            );
        }
        for (group, name) in GROUPS {
            let entries: Vec<_> = found.iter().filter(|entry| entry.group == group).collect();
            if entries.is_empty() {
                continue;
            }
            let rows = entries.into_iter().enumerate().map(|(index, entry)| {
                let keys: Vec<String> = entry
                    .chords
                    .iter()
                    .map(|chord| written(chord, mac))
                    .collect();
                div()
                    .id(gpui_kit::SharedString::from(format!(
                        "shortcut-{}",
                        entry.id
                    )))
                    .test_support()
                    .role(Role::ListItem)
                    .aria_label(format!("{}: {}", entry.label, keys.join(" or ")))
                    .flex()
                    .items_center()
                    .gap(px(16.))
                    .py(px(8.))
                    .when(index > 0, |row| {
                        row.border_t_1().border_color(rgb(colors.rule))
                    })
                    .child(
                        div()
                            .flex_1()
                            .min_w_0()
                            .child(
                                div()
                                    .font_family(SANS_FONT)
                                    .font_weight(FontWeight::MEDIUM)
                                    .text_size(px(14.))
                                    .line_height(px(20.))
                                    .text_color(rgb(colors.ink))
                                    .child(entry.label.clone()),
                            )
                            .child(
                                div()
                                    .mt(px(2.))
                                    .font_family(SERIF_FONT)
                                    .text_size(px(12.))
                                    .line_height(px(19.5))
                                    .text_color(rgb(colors.ink_light))
                                    .child(entry.description.clone()),
                            ),
                    )
                    .child(div().flex().flex_wrap().justify_end().gap(px(6.)).children(
                        keys.into_iter().map(|key| {
                            div()
                                .min_h(px(24.))
                                .flex()
                                .items_center()
                                .px(px(6.))
                                .border_1()
                                .border_b_2()
                                .border_color(rgb(colors.rule))
                                .rounded(px(2.))
                                .bg(rgb(colors.sidebar))
                                .font_family(TYPEWRITER_FONT)
                                .text_size(px(10.88))
                                .text_color(rgb(colors.ink))
                                .child(key)
                        }),
                    ))
            });
            list = list.child(
                div()
                    .child(div().mb(px(8.)).child(tracked_typewriter(
                        &name.to_uppercase(),
                        10.4,
                        1.66,
                        colors.ink_muted,
                    )))
                    .children(rows),
            );
        }
        list
    }
}

impl Render for ShortcutDialog {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let colors = *palette(cx);
        let height = (f32::from(window.viewport_size().height) - 32.).min(704.);
        let panel = div()
            .id("shortcut-dialog")
            .test_support()
            .role(Role::Dialog)
            .aria_label("Keyboard shortcuts")
            .occlude()
            .w_full()
            .max_w(px(672.))
            .max_h(px(height))
            .p(px(20.))
            .flex()
            .flex_col()
            .bg(rgb(colors.paper_soft))
            .border_1()
            .border_color(rgb(colors.rule))
            .shadow_lg()
            .child(
                div()
                    .flex()
                    .items_start()
                    .justify_between()
                    .gap(px(16.))
                    .child(
                        div().child(dept_label("The compositor's keys", cx)).child(
                            div()
                                .mt(px(4.))
                                .font_family(DISPLAY_FONT)
                                .font_weight(FontWeight::SEMIBOLD)
                                .text_size(px(20.))
                                .line_height(px(28.))
                                .text_color(rgb(colors.ink))
                                .child("Keyboard shortcuts"),
                        ),
                    )
                    .child(
                        Button::new("shortcut-close")
                            .ghost()
                            .small()
                            .h(px(28.))
                            .px(px(8.))
                            .rounded(px(2.))
                            .text_color(rgb(colors.ink_light))
                            .accessibility_label("Close keyboard shortcuts")
                            .child(div().font_family(SANS_FONT).text_size(px(14.)).child("Esc"))
                            .on_click(
                                cx.listener(|_, _, _, cx| cx.emit(ShortcutDialogEvent::Close)),
                            ),
                    ),
            )
            .child(
                div().mt(px(16.)).child(
                    Input::new(&self.search)
                        .id("shortcut-search")
                        .aria_label("Search keyboard shortcuts")
                        .font_family(SANS_FONT)
                        .text_size(px(14.)),
                ),
            )
            .child(
                div()
                    .id("shortcut-list")
                    .test_support()
                    .mt(px(16.))
                    .pr(px(4.))
                    .flex_1()
                    .min_h_0()
                    .overflow_y_scroll()
                    .track_scroll(&self.scroll)
                    .child(self.rows(cx)),
            );
        deferred(
            div()
                .id("shortcut-scrim")
                .test_support()
                .absolute()
                .inset_0()
                .occlude()
                .p(px(16.))
                .flex()
                .items_center()
                .justify_center()
                .bg(rgb(colors.ink).opacity(0.55))
                .capture_action(cx.listener(|_, _: &gpui_kit::base::input::Escape, _, cx| {
                    cx.emit(ShortcutDialogEvent::Close);
                    cx.stop_propagation();
                }))
                .on_click(cx.listener(|_, _, _, cx| cx.emit(ShortcutDialogEvent::Close)))
                .child(motion::arriving("shortcut-dialog-arrives", panel, cx)),
        )
        .priority(3)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn chords_are_written_as_the_web_writes_them() {
        #[derive(Deserialize)]
        struct Entry {
            chords: Vec<String>,
            linux: Vec<String>,
            mac: Vec<String>,
        }
        let entries: Vec<Entry> =
            serde_json::from_str(include_str!("../assets/editor/keybindings.json")).unwrap();
        for entry in &entries {
            for (mac, keys) in [(false, &entry.linux), (true, &entry.mac)] {
                let own: Vec<_> = entry
                    .chords
                    .iter()
                    .map(|chord| written(chord, mac))
                    .collect();
                assert_eq!(&own, keys);
            }
        }
        assert!(entries.len() > 20);
    }

    #[test]
    fn a_search_finds_names_and_keys() {
        let labels = |query: &str| -> Vec<&str> {
            matching(query, false)
                .iter()
                .map(|shortcut| shortcut.label.as_str())
                .collect()
        };
        assert_eq!(labels("delete table"), ["Delete row", "Delete table"]);
        assert_eq!(labels("ctrl+shift+x"), ["Strikethrough"]);
        assert_eq!(labels("  "), labels(""));
        assert_eq!(labels("").len(), shortcuts().len());
        assert!(labels("story wall").is_empty());
        // Every group that is used has a name.
        for shortcut in shortcuts() {
            assert!(GROUPS.iter().any(|(id, _)| *id == shortcut.group));
        }
    }
}
