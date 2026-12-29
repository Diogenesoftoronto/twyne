use super::*;
use crate::editor::{RichDocument, Selection};
use gpui_kit::test::TestWindowExt;
use gpui_kit::{AnyWindowHandle, Point, TestAppContext, WindowBounds, WindowOptions, point, size};
use std::{cell::RefCell, rc::Rc, time::Duration};

struct Desk {
    editor: Entity<RichEditorView>,
    inspector: Entity<ImageInspector>,
}

impl Render for Desk {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let page = Bounds {
            origin: point(px(0.), px(0.)),
            size: size(px(900.), px(700.)),
        };
        div()
            .size_full()
            .relative()
            .child(div().w(px(560.)).child(self.editor.clone()))
            .children(overlay(&self.inspector, page, cx))
    }
}

struct Writer<'a> {
    cx: &'a mut TestAppContext,
    window: AnyWindowHandle,
    desk: Entity<Desk>,
    asked: Rc<RefCell<Vec<String>>>,
}

const PAGE: &str = "<p>one</p><figure data-type=\"image\" data-image-width=\"60\" \
    data-image-aspect-ratio=\"2\"><img src=\"data:image/png;base64,iVBORw0KGgo=\" \
    alt=\"A gull\"></figure><p>end</p>";

impl<'a> Writer<'a> {
    fn at_work(cx: &'a mut TestAppContext, html: &str) -> Self {
        let document = RichDocument::from_html(html).unwrap();
        let asked = Rc::new(RefCell::new(Vec::new()));
        let into = asked.clone();
        let (window, desk) = cx.update(|cx| {
            gpui_kit::init(cx);
            crate::theme::apply(cx).unwrap();
            crate::editor::view::init(cx);
            let bounds = Bounds {
                origin: Point::default(),
                size: size(px(900.), px(700.)),
            };
            let options = WindowOptions {
                window_bounds: Some(WindowBounds::Windowed(bounds)),
                ..Default::default()
            };
            let opened = gpui_kit::open_window(options, cx, |window, cx| {
                let editor = cx.new(|cx| RichEditorView::new(document, cx));
                window.focus(&editor.focus_handle(cx), cx);
                let inspector = cx.new(|cx| ImageInspector::new(editor.clone(), window, cx));
                cx.new(|_| Desk { editor, inspector })
            })
            .unwrap();
            let inspector = opened.1.read(cx).inspector.clone();
            cx.subscribe(&inspector, move |_, event: &ImageInspectorEvent, _| {
                into.borrow_mut().push(match event {
                    ImageInspectorEvent::ChooseFiles => "files".into(),
                    ImageInspectorEvent::Retry(path) => format!("retry {path:?}"),
                    ImageInspectorEvent::Refused(reason) => reason.clone(),
                });
            })
            .detach();
            opened
        });
        let mut writer = Self {
            cx,
            window,
            desk,
            asked,
        };
        writer.act(|_, _| {});
        writer
    }

    fn act(&mut self, action: impl FnOnce(&mut Window, &mut App)) {
        self.cx
            .update_window(self.window, |_, window, cx| {
                action(window, cx);
                window.render_frame(cx);
            })
            .unwrap();
        self.cx.run_until_parked();
        self.look(|_, _| {});
    }

    fn look<T>(&mut self, look: impl FnOnce(&mut Window, &mut App) -> T) -> T {
        self.cx
            .update_window(self.window, |_, window, cx| {
                window.render_frame(cx);
                look(window, cx)
            })
            .unwrap()
    }

    fn click(&mut self, id: &'static str) {
        self.act(|window, cx| window.click(id, cx));
    }

    fn choose(&mut self, anchor: usize, head: usize) {
        let editor = self.desk.read_with(self.cx, |desk, _| desk.editor.clone());
        self.act(|_, cx| {
            editor.update(cx, |editor, cx| {
                editor
                    .set_selection(Selection::new(anchor, head), cx)
                    .unwrap();
            });
        });
    }

    fn picture(&mut self) -> ImageAttributes {
        let editor = self.desk.read_with(self.cx, |desk, _| desk.editor.clone());
        editor.read_with(self.cx, |editor, _| {
            editor.chosen_picture().expect("a chosen picture").1
        })
    }

    fn undo(&mut self) {
        let editor = self.desk.read_with(self.cx, |desk, _| desk.editor.clone());
        self.act(|window, cx| {
            editor.update(cx, |editor, cx| {
                editor.execute(Command::Undo, window, cx).unwrap();
            });
        });
    }

    /// Long enough for the next change to be a step of its own.
    fn wait(&mut self) {
        self.cx
            .background_executor
            .advance_clock(Duration::from_millis(600));
    }
}

#[gpui_kit::test]
fn the_inspector_shows_and_changes_the_chosen_picture(cx: &mut TestAppContext) {
    let mut writer = Writer::at_work(cx, PAGE);
    assert!(writer.look(|window, _| window.try_find("image-inspector").is_none()));
    writer.choose(4, 5);
    writer.look(|window, _| {
        assert_eq!(window.find("image-alt").value(), Some("A gull"));
        assert_eq!(
            window.find("image-inspector").label(),
            Some("Image inspector")
        );
    });

    // Words are written onto the page while they are typed.
    writer.click("image-alt");
    for letter in [" ", "at", " sea"] {
        writer.act(|window, cx| window.input(letter, cx));
    }
    assert_eq!(writer.picture().alt, "A gull at sea");
    writer.click("image-caption");
    writer.wait();
    writer.act(|window, cx| window.input("Whitby, 1931", cx));
    assert_eq!(writer.picture().caption, "Whitby, 1931");

    writer.wait();
    writer.click("image-left");
    assert_eq!(writer.picture().alignment, ImageAlignment::Left);
    writer.wait();
    writer.click("image-width-75");
    assert_eq!(writer.picture().width, 75);

    // A burst of typing is one step back, and the fields follow.
    for expected in [
        (ImageAlignment::Left, 60, "Whitby, 1931", "A gull at sea"),
        (ImageAlignment::Center, 60, "Whitby, 1931", "A gull at sea"),
        (ImageAlignment::Center, 60, "", "A gull at sea"),
        (ImageAlignment::Center, 60, "", "A gull"),
    ] {
        writer.undo();
        let image = writer.picture();
        assert_eq!(
            (
                image.alignment,
                image.width,
                image.caption.as_str(),
                image.alt.as_str()
            ),
            expected
        );
    }
    writer.look(|window, _| assert_eq!(window.find("image-alt").value(), Some("A gull")));
}

#[gpui_kit::test]
fn the_slider_moves_the_width(cx: &mut TestAppContext) {
    let mut writer = Writer::at_work(cx, PAGE);
    writer.choose(4, 5);
    let track = writer.look(|window, _| window.find("image-width").bounds());
    let at = point(track.left() + track.size.width * 0.5, track.center().y);
    writer.act(|window, cx| {
        window.click_at("image-width", at - track.origin, cx);
    });
    let width = writer.picture().width;
    assert!((50..=60).contains(&width), "{width}");
}

#[gpui_kit::test]
fn files_are_asked_for_and_a_picture_is_removed(cx: &mut TestAppContext) {
    let page = PAGE.replace(
        "data-image-width",
        "data-upload-status=\"failed\" data-image-width",
    );
    let mut writer = Writer::at_work(cx, &page);
    writer.choose(4, 5);
    writer.look(|window, _| {
        assert_eq!(
            window.find("image-upload-failed").label(),
            Some("Upload failed.")
        );
    });
    writer.click("image-choose");
    writer.click("image-retry");
    assert_eq!(writer.asked.take(), ["files", "retry [1]"]);
    writer.click("image-remove");
    let editor = writer
        .desk
        .read_with(writer.cx, |desk, _| desk.editor.clone());
    let html = editor.read_with(writer.cx, |editor, _| editor.document().to_html());
    assert_eq!(html, "<p>one</p><p>end</p>");
    assert!(writer.look(|window, _| window.try_find("image-inspector").is_none()));
    assert!(writer.look(|window, cx| editor.read(cx).focus_handle(cx).is_focused(window)));
}
