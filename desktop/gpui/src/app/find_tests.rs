use super::*;
use crate::app::tests::room;
use gpui_kit::test::TestWindowExt;
use gpui_kit::{AnyWindowHandle, TestAppContext};

fn folio(store: &Store, name: &str, html: &str) -> Manuscript {
    let path = store.root().join(format!("{name}.html"));
    std::fs::write(&path, html).unwrap();
    twyne_desktop::document_edit::apply_html(import_file(&path).unwrap(), html).unwrap()
}

fn html(room: &Entity<WritingRoom>, cx: &App) -> String {
    room.read(cx)
        .rich
        .as_ref()
        .unwrap()
        .read(cx)
        .document()
        .to_html()
}

/// One thing the writer does, with everything it causes delivered and drawn.
fn act(cx: &mut TestAppContext, handle: AnyWindowHandle, step: impl FnOnce(&mut Window, &mut App)) {
    cx.update_window(handle, |_, window, cx| {
        window.render_frame(cx);
        step(window, cx);
    })
    .unwrap();
    cx.run_until_parked();
    cx.update_window(handle, |_, window, cx| window.render_frame(cx))
        .unwrap();
}

fn count(window: &mut Window) -> String {
    window.find("find-count").label().unwrap().to_string()
}

fn focus_replacement(room: &Entity<WritingRoom>, window: &mut Window, cx: &mut App) {
    room.update(cx, |room, cx| {
        let slip = room.find_view().unwrap().clone();
        slip.update(cx, |slip, cx| slip.focus_replacement(window, cx));
    });
}

#[gpui_kit::test]
fn the_find_shortcut_searches_replaces_and_returns_to_the_manuscript(cx: &mut TestAppContext) {
    let (handle, room, store, _directory) = room(cx);
    let original = "<p>A gray cat and a gray dog.</p>";
    let document = folio(&store, "Gray", original);
    act(cx, handle, |window, cx| {
        room.update(cx, |room, cx| {
            assert!(room.add_document(document, window, cx));
        });
    });
    let filed = cx.read(|cx| room.read(cx).dirty);
    act(cx, handle, |window, cx| window.press("secondary-f", cx));
    act(cx, handle, |window, cx| {
        assert!(window.find("find-replace").visible());
        window.input("gray", cx);
    });
    act(cx, handle, |window, cx| {
        assert_eq!(count(window), "1 of 2 matches");
        // Looking for words is not an edit.
        assert_eq!(room.read(cx).dirty, filed);
        focus_replacement(&room, window, cx);
        window.input("grey", cx);
    });
    act(cx, handle, |window, cx| {
        window.click("find-replace-all", cx)
    });
    act(cx, handle, |window, cx| {
        assert_eq!(html(&room, cx), "<p>A grey cat and a grey dog.</p>");
        assert!(room.read(cx).dirty);
        window.press("escape", cx);
    });
    act(cx, handle, |window, cx| {
        assert!(room.read(cx).find_view().is_none());
        let editor = room.read(cx).rich.clone().unwrap();
        assert!(editor.read(cx).focus_handle(cx).is_focused(window));
        assert_eq!(
            editor.update(cx, |editor, _| editor.find_summary().count),
            0
        );
        window.press("secondary-z", cx);
    });
    // Reopening offers the last words, selected so typing replaces them.
    act(cx, handle, |window, cx| {
        assert_eq!(html(&room, cx), original);
        window.press("secondary-h", cx);
    });
    act(cx, handle, |window, cx| {
        assert_eq!(count(window), "1 of 2 matches");
        window.input("dog", cx);
    });
    act(cx, handle, |window, _| {
        assert_eq!(count(window), "1 of 1 matches");
    });
}

#[gpui_kit::test]
fn an_open_slip_follows_the_folio_and_leaves_with_the_writing_surface(cx: &mut TestAppContext) {
    let (handle, room, store, _directory) = room(cx);
    let first = folio(&store, "First", "<p>rain rain rain</p>");
    let second = folio(&store, "Second", "<p>rain</p>");
    let first_id = first.id;
    act(cx, handle, |window, cx| {
        room.update(cx, |room, cx| {
            assert!(room.add_document(first, window, cx));
            assert!(room.add_document(second, window, cx));
            room.show_find(window, cx);
        });
    });
    act(cx, handle, |window, cx| window.input("rain", cx));
    act(cx, handle, |window, cx| {
        assert_eq!(count(window), "1 of 1 matches");
        room.update(cx, |room, cx| room.select(first_id, window, cx));
    });
    let editor = cx.read(|cx| room.read(cx).rich.clone().unwrap());
    act(cx, handle, |window, cx| {
        assert_eq!(count(window), "1 of 3 matches");
        window.press("secondary-g", cx);
        window.press("secondary-g", cx);
    });
    act(cx, handle, |window, cx| {
        assert_eq!(editor.read(cx).selection(), Selection::new(5, 9));
        window.press("secondary-shift-g", cx);
    });
    act(cx, handle, |window, cx| {
        assert_eq!(editor.read(cx).selection(), Selection::new(0, 4));
        room.update(cx, |room, cx| room.open_settings(window, cx));
    });
    cx.read(|cx| assert!(room.read(cx).find_view().is_none()));
    // The marker ink leaves the page with the slip.
    cx.update(|cx| {
        editor.update(cx, |editor, _| assert_eq!(editor.find_summary().count, 0));
    });
}

#[gpui_kit::test]
fn an_older_markdown_draft_is_searched_and_replaced_in_its_own_field(cx: &mut TestAppContext) {
    let (handle, room, _store, _directory) = room(cx);
    act(cx, handle, |window, cx| {
        room.update(cx, |room, cx| {
            assert!(room.rich.is_none());
            room.body.update(cx, |body, cx| {
                body.set_value("tea, Tea and tea🫖", window, cx);
            });
            room.show_find(window, cx);
        });
    });
    act(cx, handle, |window, cx| window.input("tea", cx));
    act(cx, handle, |window, cx| {
        assert_eq!(count(window), "1 of 3 matches");
        window.press("enter", cx);
    });
    act(cx, handle, |window, cx| {
        assert_eq!(room.read(cx).body.read(cx).selected_range(), 0..3);
        focus_replacement(&room, window, cx);
        window.input("coffee", cx);
    });
    act(cx, handle, |window, cx| {
        window.click("find-replace-all", cx)
    });
    cx.read(|cx| {
        assert_eq!(
            room.read(cx).body.read(cx).value().to_string(),
            "coffee, coffee and coffee🫖"
        );
        assert!(room.read(cx).dirty);
    });
}
