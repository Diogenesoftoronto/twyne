//! The outline and the list of keys, in the whole room.

use super::super::tests::room;
use super::*;
use gpui_kit::test::TestWindowExt;
use gpui_kit::{
    AnyWindowHandle, InputEvent as _, Keystroke, Modifiers, MouseButton, MouseDownEvent,
    MouseMoveEvent, MouseUpEvent, TestAppContext,
};
use tempfile::TempDir;
use twyne_desktop::{manuscript::Manuscript, shortcut_dialog, storage::import_file};

struct Desk<'a> {
    cx: &'a mut TestAppContext,
    handle: AnyWindowHandle,
    room: Entity<WritingRoom>,
    _directory: TempDir,
}

impl<'a> Desk<'a> {
    fn with_page(cx: &'a mut TestAppContext, html: &str) -> Self {
        let (handle, room, store, directory) = room(cx);
        let path = store.root().join("Page.html");
        std::fs::write(&path, html).unwrap();
        let document: Manuscript =
            twyne_desktop::document_edit::apply_html(import_file(&path).unwrap(), html).unwrap();
        let mut desk = Self {
            cx,
            handle,
            room: room.clone(),
            _directory: directory,
        };
        desk.act(|window, cx| {
            room.update(cx, |room, cx| {
                assert!(room.add_document(document, window, cx));
            });
        });
        desk
    }

    fn act(&mut self, action: impl FnOnce(&mut Window, &mut App)) {
        self.cx
            .update_window(self.handle, |_, window, cx| {
                window.render_frame(cx);
                action(window, cx);
            })
            .unwrap();
        self.cx.run_until_parked();
        self.cx
            .update_window(self.handle, |_, window, cx| window.render_frame(cx))
            .unwrap();
    }

    fn press(&mut self, key: &str) {
        self.act(|window, cx| window.press(key, cx));
    }

    fn leave_zen(&mut self) {
        let room = self.room.clone();
        self.act(|_, cx| {
            room.update(cx, |room, cx| {
                room.desk.set_zen(false, false);
                cx.notify();
            });
        });
    }

    fn label(&mut self, id: impl Into<gpui_kit::ElementId>) -> Option<String> {
        let id = id.into();
        self.cx
            .update_window(self.handle, |_, window, _| {
                window
                    .try_find(id)
                    .and_then(|found| found.label().map(str::to_owned))
            })
            .unwrap()
    }

    fn editor<T>(&mut self, look: impl FnOnce(&RichEditorView) -> T) -> T {
        self.cx
            .read(|cx| look(self.room.read(cx).rich.as_ref().unwrap().read(cx)))
    }

    fn writes(&mut self) -> bool {
        self.cx
            .update_window(self.handle, |_, window, cx| {
                let editor = self.room.read(cx).rich.clone().unwrap();
                editor.focus_handle(cx).is_focused(window)
            })
            .unwrap()
    }
}

#[gpui_kit::test]
fn the_outline_leads_to_its_sections(cx: &mut TestAppContext) {
    let mut desk = Desk::with_page(
        cx,
        "<h1>The salt roads</h1><p>Words.</p><h2>Inland</h2><p>More.</p>",
    );
    desk.press("secondary-shift-o");
    assert_eq!(
        desk.label("outline-panel").as_deref(),
        Some("Document outline")
    );
    let rows = |desk: &mut Desk| {
        (0..4)
            .map_while(|index| desk.label(("outline-heading", index as usize)))
            .collect::<Vec<_>>()
    };
    assert_eq!(rows(&mut desk), ["Go to The salt roads", "Go to Inland"]);
    desk.act(|window, cx| window.click(("outline-heading", 1_usize), cx));
    assert!(desk.writes());
    assert_eq!(
        desk.editor(|editor| editor.selection()),
        Selection::caret(22)
    );
    // It reads the page again once the writer pauses, and still leads right.
    desk.act(|window, cx| window.input("Far ", cx));
    assert_eq!(rows(&mut desk)[1], "Go to Inland");
    desk.cx.executor().advance_clock(Duration::from_millis(301));
    desk.act(|_, _| {});
    assert_eq!(rows(&mut desk)[1], "Go to Far Inland");
    desk.act(|window, cx| window.click("outline-close", cx));
    assert_eq!(desk.label("outline-panel"), None);
    assert!(desk.writes());
    // Escape on the page puts it away as well.
    desk.press("secondary-shift-o");
    desk.act(|window, cx| window.click(("outline-heading", 0_usize), cx));
    desk.press("escape");
    assert_eq!(desk.label("outline-panel"), None);
}

#[gpui_kit::test]
fn the_list_of_keys_is_searched_and_gives_the_keyboard_back(cx: &mut TestAppContext) {
    let mut desk = Desk::with_page(cx, "<p>Words.</p>");
    desk.press("secondary-/");
    assert_eq!(
        desk.label("shortcut-dialog").as_deref(),
        Some("Keyboard shortcuts")
    );
    let key = if cfg!(target_os = "macos") {
        "⌘B"
    } else {
        "Ctrl+B"
    };
    let bold = gpui_kit::SharedString::from("shortcut-format.bold");
    assert_eq!(desk.label(bold.clone()), Some(format!("Bold: {key}")));
    desk.act(|window, cx| window.input("strike", cx));
    assert_eq!(desk.label(bold), None);
    assert!(
        desk.label(gpui_kit::SharedString::from("shortcut-format.strike"))
            .is_some()
    );
    desk.act(|window, cx| window.input("through the heart", cx));
    assert_eq!(
        desk.label("shortcut-none").as_deref(),
        Some("No shortcuts match that search.")
    );
    desk.press("escape");
    assert_eq!(desk.label("shortcut-dialog"), None);
    assert!(desk.writes(), "the keyboard is back on the page");
    assert_eq!(
        desk.editor(|editor| editor.document().editing_text()),
        "Words.\n"
    );
}

/// The dialog promises nothing: each chord it lists reaches something.
#[gpui_kit::test]
fn every_key_of_the_list_answers_on_the_page(cx: &mut TestAppContext) {
    let page = "<table><tbody><tr><td><p>one</p></td></tr><tr><td><p>two</p></td></tr>\
        </tbody></table><p>Words.</p>";
    let mut deaf = Vec::new();
    let mut desk = Desk::with_page(cx, page);
    for shortcut in shortcut_dialog::shortcuts() {
        for chord in &shortcut.chords {
            let keys = chord.replace("Mod", "secondary").to_lowercase();
            let keystroke = Keystroke::parse(&keys).unwrap();
            let room = desk.room.clone();
            let mut heard = false;
            desk.act(|window, cx| {
                let editor = room.read(cx).rich.clone().unwrap();
                editor.update(cx, |editor, cx| {
                    editor.set_selection(Selection::new(1, 3), cx).unwrap();
                });
                window.focus(&editor.focus_handle(cx), cx);
                window.render_frame(cx);
                let (bindings, _) = cx
                    .key_bindings()
                    .borrow()
                    .bindings_for_input(&[keystroke], &window.context_stack());
                heard = bindings
                    .iter()
                    .any(|binding| window.is_action_available(binding.action(), cx));
            });
            if !heard {
                deaf.push(format!("{} ({chord})", shortcut.id));
            }
        }
    }
    assert!(deaf.is_empty(), "no answer: {deaf:?}");
}

#[gpui_kit::test]
fn a_chosen_passage_brings_its_slip(cx: &mut TestAppContext) {
    let mut desk = Desk::with_page(cx, "<p>The gull took the bread. It flew.</p>");
    desk.leave_zen();
    assert_eq!(desk.label("selection-slip"), None);
    desk.press("ctrl-home");
    for _ in 0..8 {
        desk.press("shift-right");
    }
    assert_eq!(
        desk.label("selection-slip").as_deref(),
        Some("Actions for “The gull”")
    );
    // Only what this desk can do.
    assert!(desk.label("selection-comment").is_some());
    assert!(desk.label("selection-compare").is_some());
    assert_eq!(desk.label("selection-readers"), None);
    assert_eq!(desk.label("selection-sources"), None);

    // Alt-F10 goes in, Escape comes back, a second Escape puts it away.
    desk.press("alt-f10");
    assert!(!desk.writes());
    desk.press("escape");
    assert!(desk.writes());
    assert!(desk.label("selection-slip").is_some());
    desk.press("escape");
    assert_eq!(desk.label("selection-slip"), None);
    assert_eq!(desk.editor(|editor| editor.selection().range()), 0..8);

    // A comment on the passage takes the slip's place.
    desk.press("shift-right");
    desk.act(|window, cx| window.click("selection-comment", cx));
    assert_eq!(desk.label("selection-slip"), None);
    assert!(
        desk.cx
            .read(|cx| desk.room.read(cx).inline_margin_visible())
    );
}

#[gpui_kit::test]
fn a_sentence_is_revised_from_its_slip(cx: &mut TestAppContext) {
    let mut desk = Desk::with_page(cx, "<p>The gull took the bread. It flew away home.</p>");
    desk.leave_zen();
    desk.press("ctrl-end");
    for _ in 0..5 {
        desk.press("shift-left");
    }
    desk.act(|window, cx| window.click("selection-compare", cx));
    assert_eq!(desk.label("selection-slip"), None);
    let sentence = desk.cx.read(|cx| {
        let room = desk.room.read(cx);
        room.gen_ui.card.is_some().then_some(room.gen_ui.kind)
    });
    assert_eq!(
        sentence,
        Some(Some(twyne_desktop::gen_ui::seed::ToolKind::SentenceLab))
    );
}

/// The slip has to come when the mouse is let go, not with the next key.
#[gpui_kit::test]
fn choosing_words_with_the_mouse_brings_the_slip(cx: &mut TestAppContext) {
    let mut desk = Desk::with_page(cx, "<p>The gull took the bread. It flew.</p>");
    desk.leave_zen();
    let words = desk.editor(|editor| editor.range_endpoint_bounds(&(0..8)).unwrap());
    let from = gpui_kit::point(words.left(), words.center().y);
    let to = gpui_kit::point(words.right(), words.center().y);
    desk.act(|window, cx| {
        let position = from;
        let event = MouseDownEvent {
            button: MouseButton::Left,
            position,
            modifiers: Modifiers::default(),
            click_count: 1,
            first_mouse: false,
        };
        window.dispatch_event(event.to_platform_input(), cx);
    });
    desk.act(|window, cx| {
        let event = MouseMoveEvent {
            position: to,
            pressed_button: Some(MouseButton::Left),
            modifiers: Modifiers::default(),
        };
        window.dispatch_event(event.to_platform_input(), cx);
    });
    assert_eq!(
        desk.label("selection-slip"),
        None,
        "not while the hand is still choosing"
    );
    desk.act(|window, cx| {
        let event = MouseUpEvent {
            button: MouseButton::Left,
            position: to,
            modifiers: Modifiers::default(),
            click_count: 1,
        };
        window.dispatch_event(event.to_platform_input(), cx);
    });
    assert_eq!(desk.editor(|editor| editor.selection().range()), 0..8);
    assert_eq!(
        desk.label("selection-slip").as_deref(),
        Some("Actions for “The gull”")
    );
}

/// The three sections of a folio lead where they say, and a compact header
/// keeps them in its one row.
#[gpui_kit::test]
fn the_binder_leads_to_the_folio_s_sections(cx: &mut TestAppContext) {
    let mut desk = Desk::with_page(cx, "<p>Words.</p>");
    desk.leave_zen();
    let tops = |desk: &mut Desk| {
        desk.cx
            .update_window(desk.handle, |_, window, _| {
                let name = window.find("masthead-wordmark").bounds();
                (name, window.find("binder-desk").bounds())
            })
            .unwrap()
    };
    let (name, tab) = tops(&mut desk);
    assert!(tab.top() >= name.bottom(), "the tabs stand below the name");
    desk.act(|window, cx| window.click("binder-house", cx));
    assert!(desk.cx.read(|cx| desk.room.read(cx).house_route));

    let room = desk.room.clone();
    desk.act(|window, cx| room.update(cx, |room, cx| room.back_to_desk(window, cx)));
    assert!(!desk.cx.read(|cx| desk.room.read(cx).house_route));
    desk.act(|_, cx| {
        room.update(cx, |room, cx| {
            room.desk.preferences.desk_header_layout =
                twyne_desktop::view_state::DeskHeaderLayout::Compact;
            cx.notify();
        });
    });
    let (name, tab) = tops(&mut desk);
    assert!(tab.top() < name.bottom(), "one row for all of it");
    assert!(tab.left() >= name.right());
}
