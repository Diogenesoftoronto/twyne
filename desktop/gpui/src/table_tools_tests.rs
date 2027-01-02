use super::*;
use crate::editor::{RichDocument, Selection};
use gpui_kit::test::TestWindowExt;
use gpui_kit::{
    AnyWindowHandle, Point, ScrollHandle, TestAppContext, WindowBounds, WindowOptions, point, size,
};

/// A page that scrolls, with the tools over it as in the writing room.
struct Desk {
    editor: Entity<RichEditorView>,
    tools: Entity<TableTools>,
    scroll: ScrollHandle,
}

impl Render for Desk {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        div()
            .size_full()
            .child(
                div()
                    .id("desk-page")
                    .size_full()
                    .overflow_y_scroll()
                    .track_scroll(&self.scroll)
                    .p(px(40.))
                    .child(self.editor.clone()),
            )
            .children(overlay(&self.tools, self.scroll.bounds(), cx))
    }
}

struct Writer<'a> {
    cx: &'a mut TestAppContext,
    window: AnyWindowHandle,
    desk: Entity<Desk>,
}

impl<'a> Writer<'a> {
    fn at_work(cx: &'a mut TestAppContext, html: &str) -> Self {
        let document = RichDocument::from_html(html).unwrap();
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
            gpui_kit::open_window(options, cx, |window, cx| {
                let editor = cx.new(|cx| {
                    let mut editor = RichEditorView::new(document, cx);
                    editor.keep_last_paragraph();
                    editor
                });
                window.focus(&editor.focus_handle(cx), cx);
                let tools = cx.new(|cx| TableTools::new(editor.clone(), window, cx));
                cx.new(|_| Desk {
                    editor,
                    tools,
                    scroll: ScrollHandle::new(),
                })
            })
            .unwrap()
        });
        let mut writer = Self { cx, window, desk };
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

    fn editor(&mut self) -> Entity<RichEditorView> {
        self.desk.read_with(self.cx, |desk, _| desk.editor.clone())
    }

    fn choose(&mut self, anchor: usize, head: usize) {
        let editor = self.editor();
        self.act(|_, cx| {
            editor.update(cx, |editor, cx| {
                editor
                    .set_selection(Selection::new(anchor, head), cx)
                    .unwrap();
            });
        });
    }

    fn click(&mut self, id: &'static str) {
        self.act(|window, cx| window.click(id, cx));
    }

    fn press(&mut self, key: &str) {
        self.act(|window, cx| window.press(key, cx));
    }

    /// Open a menu and take the line `down` steps below the one it shows.
    fn pick(&mut self, id: &'static str, down: usize) {
        self.click(id);
        for _ in 0..down {
            self.press("down");
        }
        self.press("enter");
    }

    fn expect(&mut self, words: &str) {
        let html = self.html();
        assert!(html.contains(words), "{words} in {html}");
    }

    fn html(&mut self) -> String {
        let editor = self.editor();
        editor.read_with(self.cx, |editor, _| editor.document().to_html())
    }

    fn writes(&mut self) -> bool {
        let editor = self.editor();
        self.look(|window, cx| editor.read(cx).focus_handle(cx).is_focused(window))
    }

    fn is_disabled(&mut self, id: &'static str) -> bool {
        self.look(|window, _| window.find(id).disabled() == Some(true))
    }
}

const PAGE: &str = "<p>before</p><table><tbody><tr><td><p>one</p></td><td><p>two</p></td></tr>\
                    <tr><td><p>three</p></td><td><p>four</p></td></tr></tbody></table><p>after</p>\
                    <table><tbody><tr><td><p>other</p></td></tr></tbody></table><p>end</p>";

#[gpui_kit::test]
fn the_tools_appear_with_the_caret_in_a_table(cx: &mut TestAppContext) {
    let mut writer = Writer::at_work(cx, PAGE);
    let shown = |writer: &mut Writer<'_>| {
        writer.look(|window, _| {
            (
                window.try_find("table-tools").is_some(),
                window.try_find("table-cell-tools").is_some(),
            )
        })
    };
    assert_eq!(shown(&mut writer), (false, false));
    writer.choose(7, 7);
    assert_eq!(shown(&mut writer), (true, true));
    // The names are those the web editor's toolbar gives its buttons.
    writer.look(|window, _| {
        for (id, name) in [
            ("table-row-above", "Add row above"),
            ("table-row-below", "Add row below"),
            ("table-row-delete", "Delete row"),
            ("table-row-header", "Toggle header row"),
            ("table-column-left", "Add column left"),
            ("table-column-right", "Add column right"),
            ("table-column-delete", "Delete column"),
            ("table-column-header", "Toggle header column"),
            ("table-columns-equal", "Distribute columns"),
            ("table-cells-merge", "Merge cells"),
            ("table-cell-split", "Split cell"),
            ("table-delete", "Delete table"),
            ("cell-left", "Align cell left"),
            ("cell-clear", "Clear cell format"),
        ] {
            assert_eq!(window.find(id).label(), Some(name), "{id}");
        }
    });
    let editor = writer.editor();
    writer.act(|_, cx| editor.update(cx, |editor, cx| editor.set_read_only(true, cx)));
    assert_eq!(shown(&mut writer), (false, false));
    writer.act(|_, cx| editor.update(cx, |editor, cx| editor.set_read_only(false, cx)));
    assert_eq!(shown(&mut writer), (true, true));
    writer.choose(0, 0);
    assert_eq!(shown(&mut writer), (false, false));
}

#[gpui_kit::test]
fn the_buttons_change_the_table_and_give_the_keyboard_back(cx: &mut TestAppContext) {
    let mut writer = Writer::at_work(cx, PAGE);
    let before = writer.html();
    writer.choose(8, 8);
    for (id, rows, cells) in [
        ("table-row-above", 4, 7),
        ("table-row-below", 4, 7),
        ("table-column-left", 3, 7),
        ("table-column-right", 3, 7),
        ("table-row-delete", 2, 3),
        ("table-column-delete", 3, 3),
        ("table-delete", 1, 1),
    ] {
        writer.click(id);
        let html = writer.html();
        assert_eq!(
            (html.matches("<tr").count(), html.matches("<td").count()),
            (rows, cells),
            "{id}: {html}"
        );
        assert!(writer.writes(), "{id}");
        writer.press("ctrl-z");
        assert_eq!(writer.html(), before, "undo {id}");
        writer.choose(8, 8);
    }
    writer.click("table-row-header");
    assert_eq!(writer.html().matches("<th").count(), 2);
    writer.click("table-row-header");
    writer.click("table-column-header");
    assert_eq!(writer.html().matches("<th").count(), 2);
    writer.click("table-column-header");

    // Equal columns have the width the table has on the page.
    writer.click("table-columns-equal");
    let widths: Vec<u16> = writer
        .html()
        .split("colwidth=\"")
        .skip(1)
        .map(|rest| rest.split('"').next().unwrap().parse().unwrap())
        .collect();
    assert_eq!(widths.len(), 4);
    assert!(
        widths.iter().all(|width| (400..=410).contains(width)),
        "{widths:?}"
    );

    // Merging wants several cells, splitting a merged one.
    assert!(writer.is_disabled("table-cells-merge") && writer.is_disabled("table-cell-split"));
    writer.choose(8, 13);
    assert!(!writer.is_disabled("table-cells-merge"));
    writer.click("table-cells-merge");
    writer.expect("colspan=\"2\"");
    writer.choose(8, 8);
    assert!(!writer.is_disabled("table-cell-split"));
    writer.click("table-cell-split");
    assert!(!writer.html().contains("colspan=\"2\""));
}

#[gpui_kit::test]
fn the_menus_show_and_set_the_format(cx: &mut TestAppContext) {
    let mut writer = Writer::at_work(cx, PAGE);
    writer.choose(8, 8);
    writer.pick("table-width", 3);
    writer.expect("data-table-width=\"75%\"");
    writer.pick("table-style", 3);
    writer.expect("data-table-style=\"banded-rows\"");
    writer.click("table-center");
    writer.expect("data-table-alignment=\"center\"");
    writer.pick("cell-style", 5);
    writer.expect("data-cell-style-preset=\"header\"");
    writer.expect("data-cell-vertical-alignment=\"middle\"");
    writer.pick("cell-place", 1);
    writer.expect("data-cell-vertical-alignment=\"bottom\"");
    writer.pick("cell-border", 1);
    writer.expect("data-cell-border-style=\"dashed\"");
    writer.click("cell-right");
    writer.expect("data-cell-horizontal-alignment=\"right\"");
    assert!(writer.writes());

    // The menus follow the caret: the next cell has nothing of its own, and
    // two unlike cells say so.
    let values = |writer: &mut Writer<'_>| {
        let tools = writer
            .desk
            .read_with(writer.cx, |desk, _| desk.tools.clone());
        tools.read_with(writer.cx, |tools, cx| {
            [
                &tools.width,
                &tools.style,
                &tools.preset,
                &tools.place,
                &tools.border,
            ]
            .map(|menu| menu.state.read(cx).selected_value().cloned().unwrap())
        })
    };
    assert_eq!(
        values(&mut writer),
        ["75%", "banded-rows", "", "bottom", "dashed"]
    );
    writer.choose(12, 12);
    assert_eq!(values(&mut writer), ["75%", "banded-rows", "", "", ""]);
    writer.choose(8, 12);
    assert_eq!(
        values(&mut writer),
        ["75%", "banded-rows", "", "mixed", "mixed"]
    );
    writer.choose(33, 33);
    assert_eq!(values(&mut writer), ["", "", "", "", ""]);
    writer.choose(8, 8);
    writer.click("cell-clear");
    assert!(!writer.html().contains("data-cell-"));
}

#[gpui_kit::test]
fn a_caption_goes_to_the_table_it_was_written_for(cx: &mut TestAppContext) {
    let mut writer = Writer::at_work(cx, PAGE);
    let caption = |writer: &mut Writer<'_>| {
        writer
            .html()
            .split("<caption")
            .skip(1)
            .map(|rest| {
                let words = rest.split_once('>').unwrap().1;
                words.split_once("</caption>").unwrap().0.to_owned()
            })
            .collect::<Vec<_>>()
    };
    writer.choose(8, 8);
    writer.click("table-caption");
    writer.act(|window, cx| window.input("The numbers", cx));
    assert!(caption(&mut writer).is_empty());
    writer.press("enter");
    assert_eq!(caption(&mut writer), ["The numbers"]);
    assert!(writer.writes());

    // Leaving for another table keeps the words with the first one.
    writer.click("table-caption");
    writer.act(|window, cx| window.input(", counted", cx));
    writer.choose(33, 33);
    assert_eq!(caption(&mut writer), ["The numbers, counted"]);
    assert!(writer.html().find("<caption").unwrap() < writer.html().find("after").unwrap());
    let field = writer.look(|window, _| window.find("table-caption").value().map(str::to_owned));
    assert_eq!(field.unwrap_or_default(), "");
}

#[gpui_kit::test]
fn cells_take_colours_from_the_card(cx: &mut TestAppContext) {
    let mut writer = Writer::at_work(cx, PAGE);
    writer.choose(8, 8);
    writer.click("cell-shading");
    writer.act(|window, cx| window.click(("color-swatch", 1_usize), cx));
    writer.expect("data-cell-background=\"#f8d3d4\"");
    writer.click("color-clear");
    assert!(!writer.html().contains("data-cell-background"));
    // The card lies over the buttons below it until its own button closes it.
    writer.click("cell-shading");
    writer.click("cell-border-color");
    writer.look(|window, _| {
        assert_eq!(
            window.find("color-picker").label(),
            Some("Cell border colour")
        );
    });
    writer.click("color-custom");
    writer.act(|window, cx| window.input("nonsense", cx));
    writer.click("color-apply");
    assert!(!writer.html().contains("data-cell-border-color"));
    writer.press("ctrl-a");
    writer.act(|window, cx| window.input("#ABC", cx));
    writer.press("enter");
    writer.expect("data-cell-border-color=\"#aabbcc\"");
    writer.click("cell-border-color");
    assert!(writer.look(|window, _| window.try_find("color-picker").is_none()));
}

#[gpui_kit::test]
fn the_tools_keep_beside_the_table_while_the_page_scrolls(cx: &mut TestAppContext) {
    let page = format!(
        "{}<table><tbody><tr><td><p>one</p></td></tr></tbody></table>{}",
        "<p>words</p>".repeat(8),
        "<p>words</p>".repeat(30)
    );
    let mut writer = Writer::at_work(cx, &page);
    writer.choose(49, 49);
    let places = |writer: &mut Writer<'_>| {
        let editor = writer.editor();
        writer.look(|window, cx| {
            let table = editor.read(cx).table_bounds(&[8]).unwrap();
            let tools = window.try_find("table-tools").map(|tools| tools.bounds());
            let cells = window
                .try_find("table-cell-tools")
                .map(|tools| tools.bounds());
            (table, tools.zip(cells))
        })
    };
    let (table, tools) = places(&mut writer);
    let (toolbar, cells) = tools.unwrap();
    assert!(
        (cells.bottom() + px(GAP) - table.top()).abs() < px(1.),
        "above: {cells:?} {table:?}"
    );
    assert!((toolbar.bottom() + px(GAP) - cells.top()).abs() < px(1.));
    // Scrolled so far that nothing fits above, they hang below, and they are
    // there in the very frame that moved the table.
    let desk = writer.desk.clone();
    writer.act(|window, cx| {
        desk.update(cx, |desk, cx| {
            desk.scroll.set_offset(point(px(0.), px(-300.)));
            cx.notify();
        });
        window.render_frame(cx);
        let tools = window.find("table-tools").bounds();
        let table = desk.read(cx).editor.read(cx).table_bounds(&[8]).unwrap();
        assert!((tools.top() - px(GAP) - table.bottom()).abs() < px(1.));
    });
    // Out of sight, so are the tools.
    writer.act(|_, cx| {
        desk.update(cx, |desk, cx| {
            desk.scroll.set_offset(point(px(0.), px(-900.)));
            cx.notify();
        });
    });
    assert!(places(&mut writer).1.is_none());
}
