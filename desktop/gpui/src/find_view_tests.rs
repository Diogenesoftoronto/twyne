use super::*;
use crate::editor::{RichDocument, Selection};
use gpui_kit::test::TestWindowExt;
use gpui_kit::{
    AnyWindowHandle, App, AppContext, Bounds, Point, TestAppContext, WindowBounds, WindowOptions,
    size,
};
use std::sync::{Arc, Mutex};

struct Desk {
    slip: Entity<FindReplaceView>,
    editor: Entity<RichEditorView>,
}
impl Render for Desk {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        div()
            .size_full()
            .bg(rgb(palette(cx).paper))
            .child(self.slip.clone())
            .child(div().p(px(24.)).child(self.editor.clone()))
    }
}

fn desk(
    cx: &mut TestAppContext,
    html: &str,
) -> (
    AnyWindowHandle,
    Entity<FindReplaceView>,
    Entity<RichEditorView>,
) {
    let document = RichDocument::from_html(html).unwrap();
    cx.update(|cx| {
        gpui_kit::init(cx);
        crate::theme::apply(cx).unwrap();
        let (handle, desk) = gpui_kit::open_window(
            WindowOptions {
                window_bounds: Some(WindowBounds::Windowed(Bounds {
                    origin: Point::default(),
                    size: size(px(900.), px(700.)),
                })),
                ..Default::default()
            },
            cx,
            |window, cx| {
                cx.new(|cx| {
                    let editor = cx.new(|cx| RichEditorView::new(document, cx));
                    let slip = cx.new(|cx| {
                        FindReplaceView::new(FindTarget::Rich(editor.clone()), window, cx)
                    });
                    Desk { slip, editor }
                })
            },
        )
        .unwrap();
        let desk = desk.read(cx);
        (handle, desk.slip.clone(), desk.editor.clone())
    })
}

fn count(window: &mut Window) -> String {
    window.find("find-count").label().unwrap().to_string()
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

const STORY: &str = "<p>The <strong>red</strong> fox met a Red fox.</p><blockquote><p>A reddish fox; the red fox.</p></blockquote>";

#[gpui_kit::test]
fn searching_and_stepping_never_touch_the_manuscript_or_its_history(cx: &mut TestAppContext) {
    let (handle, slip, editor) = desk(cx, STORY);
    act(cx, handle, |window, cx| {
        slip.update(cx, |slip, cx| slip.focus_search(window, cx));
        window.input("red", cx);
    });
    act(cx, handle, |window, cx| {
        // The first match is marked at once, without moving the caret.
        assert_eq!(count(window), "1 of 4 matches");
        assert_eq!(editor.read(cx).selection(), Selection::caret(0));
        window.press("enter", cx);
    });
    act(cx, handle, |window, cx| {
        assert_eq!(editor.read(cx).selection(), Selection::new(4, 7));
        window.press("enter", cx);
    });
    act(cx, handle, |window, cx| {
        assert_eq!(editor.read(cx).selection(), Selection::new(18, 21));
        window.press("shift-enter", cx);
    });
    act(cx, handle, |window, cx| window.press("shift-enter", cx));
    act(cx, handle, |window, cx| {
        // Stepping back past the first match wraps to the last.
        assert_eq!(count(window), "4 of 4 matches");
        window.click("find-word", cx);
    });
    act(cx, handle, |window, cx| {
        assert_eq!(count(window), "1 of 3 matches");
        window.click("find-case", cx);
    });
    act(cx, handle, |window, cx| {
        assert_eq!(count(window), "1 of 2 matches");
        window.click("find-next", cx);
    });
    act(cx, handle, |_, cx| {
        assert_eq!(editor.read(cx).document().to_html(), STORY);
        assert_eq!(editor.read(cx).revision(), 0);
        assert!(!editor.read(cx).can_undo());
    });
}

#[gpui_kit::test]
fn replace_walks_through_the_story_and_replace_all_is_one_undo_step(cx: &mut TestAppContext) {
    let (handle, slip, editor) = desk(cx, STORY);
    act(cx, handle, |window, cx| {
        slip.update(cx, |slip, cx| {
            slip.set_search("red", window, cx);
            slip.focus_replacement(window, cx);
        });
        window.input("grey", cx);
    });
    act(cx, handle, |window, cx| window.click("find-word", cx));
    act(cx, handle, |window, cx| {
        window.click("find-replace-one", cx)
    });
    let once = cx.read(|cx| editor.read(cx).document().to_html());
    assert!(once.starts_with("<p>The <strong>grey</strong> fox met a Red fox."));
    act(cx, handle, |window, cx| {
        // The next occurrence takes the replaced one's place in the results.
        assert_eq!(count(window), "1 of 2 matches");
        window.click("find-replace-all", cx);
    });
    act(cx, handle, |window, cx| {
        assert_eq!(count(window), "0 of 0 matches");
        assert_eq!(
            editor.read(cx).document().to_html(),
            "<p>The <strong>grey</strong> fox met a grey fox.</p><blockquote><p>A reddish fox; the grey fox.</p></blockquote>"
        );
        editor.update(cx, |editor, cx| {
            editor
                .execute(crate::editor::Command::Undo, window, cx)
                .unwrap();
            assert_eq!(editor.document().to_html(), once);
            editor
                .execute(crate::editor::Command::Undo, window, cx)
                .unwrap();
            assert_eq!(editor.document().to_html(), STORY);
            assert!(!editor.can_undo());
        });
    });
    act(cx, handle, |window, cx| {
        // As on the web, no match is current again until the writer steps,
        // which starts from the caret that undo put back.
        assert_eq!(count(window), "0 of 3 matches");
        slip.update(cx, |slip, cx| slip.step(true, cx));
    });
    act(cx, handle, |window, cx| {
        assert_eq!(count(window), "1 of 3 matches");
        assert_eq!(editor.read(cx).selection(), Selection::new(4, 7));
    });
}

#[gpui_kit::test]
fn a_writers_pattern_expands_and_a_broken_one_says_so_beside_the_field(cx: &mut TestAppContext) {
    let (handle, slip, editor) = desk(cx, "<p>Ada Lovelace, Mary Shelley</p>");
    act(cx, handle, |window, cx| {
        slip.update(cx, |slip, cx| {
            slip.set_search(r"(\w+) (\w+", window, cx);
            slip.focus_replacement(window, cx);
        });
        window.input("$2, $1;", cx);
    });
    act(cx, handle, |window, cx| window.click("find-regex", cx));
    act(cx, handle, |window, cx| {
        assert_eq!(count(window), "0 of 0 matches");
        assert!(
            window
                .find("find-error")
                .label()
                .unwrap()
                .starts_with("Invalid regular expression")
        );
        assert_eq!(window.find("find-error").role(), Some(Role::Alert));
        slip.update(cx, |slip, cx| slip.set_search(r"(\w+) (\w+)", window, cx));
    });
    act(cx, handle, |window, cx| {
        assert!(window.try_find("find-error").is_none());
        assert_eq!(count(window), "1 of 2 matches");
        window.click("find-replace-all", cx);
    });
    cx.read(|cx| {
        assert_eq!(
            editor.read(cx).document().plain_text(),
            "Lovelace, Ada;, Shelley, Mary;"
        )
    });
}

#[gpui_kit::test]
fn the_place_in_the_results_survives_edits_elsewhere(cx: &mut TestAppContext) {
    let (handle, slip, editor) = desk(cx, "<p>one two one two one</p>");
    act(cx, handle, |window, cx| {
        slip.update(cx, |slip, cx| {
            slip.set_search("one", window, cx);
            slip.step(true, cx);
            slip.step(true, cx);
        });
    });
    act(cx, handle, |window, cx| {
        assert_eq!(count(window), "2 of 3 matches");
        editor.update(cx, |editor, cx| {
            editor.set_selection(Selection::caret(0), cx).unwrap();
            editor
                .execute(crate::editor::Command::InsertText("No ".into()), window, cx)
                .unwrap();
        });
    });
    act(cx, handle, |window, cx| {
        assert_eq!(count(window), "2 of 3 matches");
        slip.update(cx, |slip, cx| slip.step(true, cx));
        assert_eq!(editor.read(cx).selection(), Selection::new(11, 14));
    });
}

#[gpui_kit::test]
fn a_reader_can_search_but_not_replace_and_escape_asks_to_close(cx: &mut TestAppContext) {
    let (handle, slip, editor) = desk(cx, STORY);
    let closed = Arc::new(Mutex::new(0));
    let seen = closed.clone();
    cx.update(|cx| {
        cx.subscribe(&slip, move |_, event, _| {
            if *event == FindEvent::Close {
                *seen.lock().unwrap() += 1;
            }
        })
        .detach();
    });
    act(cx, handle, |window, cx| {
        editor.update(cx, |editor, cx| editor.set_read_only(true, cx));
        slip.update(cx, |slip, cx| {
            slip.set_read_only(true, cx);
            slip.focus_search(window, cx);
        });
        window.input("fox", cx);
    });
    act(cx, handle, |window, cx| window.press("enter", cx));
    act(cx, handle, |window, cx| {
        assert_eq!(editor.read(cx).selection(), Selection::new(8, 11));
        window.click("find-replace-all", cx);
    });
    act(cx, handle, |window, cx| {
        assert_eq!(editor.read(cx).document().to_html(), STORY);
        window.press("escape", cx);
    });
    assert_eq!(*closed.lock().unwrap(), 1);
}
