use super::*;
use crate::editor::RichDocument;
use gpui_kit::test::TestWindowExt;
use gpui_kit::{
    AnyWindowHandle, Focusable, Point, TestAppContext, WindowBounds, WindowOptions, point, size,
};
use std::{cell::RefCell, rc::Rc};

struct Desk {
    editor: Entity<RichEditorView>,
    slip: Entity<SelectionSlip>,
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
            .child(div().w(px(560.)).pt(px(200.)).child(self.editor.clone()))
            .children(overlay(&self.slip, page, cx))
    }
}

struct Writer<'a> {
    cx: &'a mut TestAppContext,
    window: AnyWindowHandle,
    editor: Entity<RichEditorView>,
    slip: Entity<SelectionSlip>,
    asked: Rc<RefCell<Vec<SelectionSlipEvent>>>,
}

impl<'a> Writer<'a> {
    fn at_work(cx: &'a mut TestAppContext, html: &str) -> Self {
        let document = RichDocument::from_html(html).unwrap();
        let asked = Rc::new(RefCell::new(Vec::new()));
        let into = asked.clone();
        let (window, desk) = cx.update(|cx| {
            gpui_kit::init(cx);
            crate::theme::apply(cx).unwrap();
            crate::editor::view::init(cx);
            init(cx);
            let options = WindowOptions {
                window_bounds: Some(WindowBounds::Windowed(Bounds {
                    origin: Point::default(),
                    size: size(px(900.), px(700.)),
                })),
                ..Default::default()
            };
            gpui_kit::open_window(options, cx, |window, cx| {
                let editor = cx.new(|cx| RichEditorView::new(document, cx));
                window.focus(&editor.focus_handle(cx), cx);
                let slip = cx.new(|cx| SelectionSlip::new(editor.clone(), cx));
                cx.new(|cx| {
                    cx.observe(&slip, |_, _, cx| cx.notify()).detach();
                    cx.subscribe(&slip, move |_, _, event: &SelectionSlipEvent, _| {
                        into.borrow_mut().push(event.clone());
                    })
                    .detach();
                    Desk { editor, slip }
                })
            })
            .unwrap()
        });
        let (editor, slip) = desk.read_with(cx, |desk, _| (desk.editor.clone(), desk.slip.clone()));
        let mut writer = Self {
            cx,
            window,
            editor,
            slip,
            asked,
        };
        writer.act(|_, _| {});
        writer
    }

    fn act(&mut self, action: impl FnOnce(&mut Window, &mut App)) {
        self.cx
            .update_window(self.window, |_, window, cx| {
                window.render_frame(cx);
                action(window, cx);
            })
            .unwrap();
        self.cx.run_until_parked();
        self.cx
            .update_window(self.window, |_, window, cx| window.render_frame(cx))
            .unwrap();
    }

    fn press(&mut self, key: &str) {
        self.act(|window, cx| window.press(key, cx));
    }

    fn choose(&mut self, anchor: usize, head: usize) {
        let editor = self.editor.clone();
        self.act(|_, cx| {
            editor.update(cx, |editor, cx| {
                editor
                    .set_selection(Selection::new(anchor, head), cx)
                    .unwrap();
            });
        });
    }

    fn offer(&mut self, offers: Offers) {
        let slip = self.slip.clone();
        self.act(|_, cx| slip.update(cx, |slip, cx| slip.offer(offers, cx)));
    }

    fn label(&mut self, id: impl Into<gpui_kit::ElementId>) -> Option<String> {
        let id = id.into();
        self.cx
            .update_window(self.window, |_, window, _| {
                window
                    .try_find(id)
                    .and_then(|found| found.label().map(str::to_owned))
            })
            .unwrap()
    }

    /// The button or line of a menu that has the keyboard.
    fn keyboard(&mut self) -> Option<String> {
        self.cx
            .update_window(self.window, |_, window, cx| {
                let slip = self.slip.read(cx);
                let row = slip.row();
                if let Some(at) = slip.focused(&slip.row[..row.len()], window) {
                    return Some(format!("{:?}", row[at]));
                }
                slip.focused(&slip.items, window)
                    .map(|at| format!("line {at}"))
            })
            .unwrap()
    }
}

fn everything() -> Offers {
    let reader = |id: &str, name: &'static str| Reader {
        id: id.into(),
        name: name.into(),
        role: "Reader".into(),
        mark: "§".into(),
        ink: rgb(0x335577),
    };
    Offers {
        read_along: true,
        alternatives: true,
        compare: true,
        sources: Some(Consequence::Provider),
        comment: true,
        readers: Some((
            Consequence::Provider,
            vec![reader("a", "Ada"), reader("b", "Bo"), reader("c", "Cy")],
        )),
        threads: true,
    }
}

const PAGE: &str = "<p>The gull took the bread.</p><hr><p>It rained.</p>";

#[gpui_kit::test]
fn chosen_words_bring_the_slip_and_objects_do_not(cx: &mut TestAppContext) {
    let mut writer = Writer::at_work(cx, PAGE);
    writer.offer(Offers {
        comment: true,
        ..Offers::default()
    });
    assert_eq!(writer.label("selection-slip"), None);
    writer.choose(8, 4);
    assert_eq!(
        writer.label("selection-slip").as_deref(),
        Some("Actions for “gull”")
    );
    // Nothing is offered that does not work here.
    assert_eq!(
        writer.label("selection-comment").as_deref(),
        Some("Comment")
    );
    for absent in [
        "selection-read-along",
        "selection-alternatives",
        "selection-compare",
        "selection-sources",
        "selection-readers",
        "selection-more",
    ] {
        assert_eq!(writer.label(absent), None, "{absent}");
    }
    // Only a space, or only the rule: no words to act on.
    writer.choose(3, 4);
    assert_eq!(writer.label("selection-slip"), None);
    writer.choose(25, 26);
    assert_eq!(writer.label("selection-slip"), None);
    // Words of two paragraphs are one passage.
    writer.choose(17, 31);
    assert_eq!(
        writer.label("selection-slip").as_deref(),
        Some("Actions for “bread. It ra”")
    );
    // Put away, it stays away until something else is chosen.
    writer.act(|window, cx| window.click("selection-dismiss", cx));
    assert_eq!(writer.label("selection-slip"), None);
    assert_eq!(
        writer.asked.borrow().as_slice(),
        [SelectionSlipEvent::Dismissed]
    );
    let editor = writer.editor.clone();
    writer.act(|_, cx| editor.update(cx, |_, cx| cx.notify()));
    assert_eq!(writer.label("selection-slip"), None);
    assert_eq!(
        writer.cx.read(|cx| editor.read(cx).selection().range()),
        17..31
    );
    writer.choose(4, 8);
    assert!(writer.label("selection-slip").is_some());
}

#[gpui_kit::test]
fn the_slip_says_where_the_words_go_and_who_can_read_them(cx: &mut TestAppContext) {
    let mut writer = Writer::at_work(cx, PAGE);
    writer.offer(everything());
    writer.choose(4, 13);
    assert_eq!(
        writer.label("selection-sources").as_deref(),
        Some("Find sources (Read by your model provider)")
    );
    writer.act(|window, cx| window.click("selection-readers", cx));
    assert_eq!(
        writer.label("selection-readers-to").as_deref(),
        Some("Read by your model provider")
    );
    assert_eq!(
        writer.label(("selection-reader", 1_usize)).as_deref(),
        Some("Bo, Reader")
    );
    writer.act(|window, cx| window.click(("selection-reader", 1_usize), cx));
    assert_eq!(
        writer.asked.borrow().as_slice(),
        [SelectionSlipEvent::Ask("b".into())]
    );
    assert_eq!(writer.label("selection-menu"), None);
    // Threads run between several words.
    writer.act(|window, cx| window.click("selection-more", cx));
    assert_eq!(
        writer.label(("selection-tool", 0_usize)).as_deref(),
        Some("Threads")
    );
    // The menu goes with the words it was opened for.
    writer.choose(4, 8);
    assert_eq!(writer.label("selection-menu"), None);
    assert_eq!(writer.label("selection-more"), None);
    // A refusal is said on the slip, and goes with its words.
    let slip = writer.slip.clone();
    writer.act(|_, cx| slip.update(cx, |slip, cx| slip.refuse("No editor answered.", cx)));
    assert_eq!(
        writer.label("selection-refusal").as_deref(),
        Some("No editor answered.")
    );
    writer.choose(4, 13);
    assert_eq!(writer.label("selection-refusal"), None);
}

#[gpui_kit::test]
fn the_keyboard_walks_the_slip_and_goes_back_to_the_page(cx: &mut TestAppContext) {
    let mut writer = Writer::at_work(cx, PAGE);
    writer.offer(everything());
    writer.choose(4, 13);
    let slip = writer.slip.clone();
    writer.act(|window, cx| {
        slip.update(cx, |slip, cx| assert!(slip.take_keyboard(window, cx)));
    });
    assert_eq!(writer.keyboard().as_deref(), Some("Run(ReadAlong)"));
    writer.press("right");
    assert_eq!(writer.keyboard().as_deref(), Some("Run(Alternatives)"));
    writer.press("left");
    writer.press("left");
    assert_eq!(writer.keyboard().as_deref(), Some("Close"));
    writer.press("home");
    assert_eq!(writer.keyboard().as_deref(), Some("Run(ReadAlong)"));
    writer.press("end");
    writer.press("left");
    writer.press("left");
    assert_eq!(writer.keyboard().as_deref(), Some("Menu(Readers)"));
    // Up opens the menu at its last line; Escape closes only the menu.
    writer.press("up");
    assert_eq!(writer.keyboard().as_deref(), Some("line 2"));
    writer.press("down");
    assert_eq!(writer.keyboard().as_deref(), Some("line 0"));
    writer.press("escape");
    assert_eq!(writer.keyboard().as_deref(), Some("Menu(Readers)"));
    assert_eq!(writer.label("selection-menu"), None);
    writer.press("enter");
    assert_eq!(writer.keyboard().as_deref(), Some("line 0"));
    writer.press("end");
    writer.press("enter");
    assert_eq!(
        writer.asked.borrow().as_slice(),
        [SelectionSlipEvent::Ask("c".into())]
    );
    writer.act(|window, cx| {
        slip.update(cx, |slip, cx| slip.take_keyboard(window, cx));
    });
    writer.press("escape");
    assert_eq!(
        writer.asked.borrow().last(),
        Some(&SelectionSlipEvent::Back)
    );
    let editor = writer.editor.clone();
    assert_eq!(
        writer.cx.read(|cx| editor.read(cx).selection().range()),
        4..13
    );
    assert!(writer.label("selection-slip").is_some());
}
