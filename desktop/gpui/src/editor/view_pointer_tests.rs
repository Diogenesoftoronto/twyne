//! What the pointer and the keys do on the page: choosing words, going from
//! line to line and from cell to cell, opening links, dragging columns.

use gpui_kit::test::TestWindowExt;
use gpui_kit::{
    AnyWindowHandle, InputEvent, Modifiers, TestAppContext, WindowBounds, WindowOptions,
};
use serde_json::Value;

use super::*;
use crate::editor::structure_tests::{marked, outline, outline_in_detail};

/// Someone writing on a page: every press and every key is a turn of its own.
pub(super) struct Writer<'a> {
    pub(super) cx: &'a mut TestAppContext,
    pub(super) window: AnyWindowHandle,
    pub(super) view: Entity<RichEditorView>,
}

impl<'a> Writer<'a> {
    /// `page` has its caret or selection marked as in the recordings.
    pub(super) fn at_work(cx: &'a mut TestAppContext, page: &str) -> Self {
        let editor = marked(page);
        let (document, selection) = (editor.document().clone(), editor.selection());
        let mut view = None;
        let window = cx.update(|cx| {
            gpui_kit::init(cx);
            crate::theme::apply(cx).unwrap();
            super::init(cx);
            let bounds = Bounds {
                origin: Point::default(),
                size: size(px(680.), px(700.)),
            };
            let options = WindowOptions {
                window_bounds: Some(WindowBounds::Windowed(bounds)),
                ..Default::default()
            };
            gpui_kit::open_window(options, cx, |window, cx| {
                let editor = cx.new(|cx| {
                    let mut view = RichEditorView::new(document, cx);
                    view.keep_last_paragraph();
                    let plain = OpeningInitial {
                        mode: InitialMode::Off,
                        ..OpeningInitial::default()
                    };
                    view.set_opening_initial(plain, cx);
                    view.set_selection(selection, cx).unwrap();
                    view
                });
                window.focus(&editor.focus_handle(cx), cx);
                view = Some(editor.clone());
                editor
            })
            .unwrap()
            .0
        });
        let mut writer = Self {
            cx,
            window,
            view: view.unwrap(),
        };
        writer.act(|_, _| {});
        writer
    }

    pub(super) fn act(&mut self, action: impl FnOnce(&mut Window, &mut App)) {
        self.cx
            .update_window(self.window, |_, window, cx| {
                action(window, cx);
                window.render_frame(cx);
            })
            .unwrap();
        self.cx.run_until_parked();
        self.cx
            .update_window(self.window, |_, window, cx| window.render_frame(cx))
            .unwrap();
    }

    pub(super) fn see<T>(&mut self, look: impl FnOnce(&RichEditorView) -> T) -> T {
        self.view.read_with(self.cx, |view, _| look(view))
    }

    pub(super) fn press(&mut self, key: &str) {
        self.act(|window, cx| window.press(key, cx));
    }

    pub(super) fn write(&mut self, text: &str) {
        for letter in text.chars() {
            self.act(|window, cx| window.input(&letter.to_string(), cx));
        }
    }

    /// The middle of the caret's line, a little into the letter after it.
    pub(super) fn spot(&mut self, offset: usize) -> Point<Pixels> {
        self.see(|view| {
            let (at, height) = view.position_for_offset(offset).expect("words on the page");
            at + point(px(2.), height / 2.)
        })
    }

    pub(super) fn down(&mut self, position: Point<Pixels>, clicks: usize, shift: bool) {
        self.moved(position, false);
        self.act(|window, cx| {
            let event = MouseDownEvent {
                button: MouseButton::Left,
                position,
                modifiers: Modifiers {
                    shift,
                    ..Modifiers::default()
                },
                click_count: clicks,
                first_mouse: false,
            };
            window.dispatch_event(event.to_platform_input(), cx);
        });
    }

    pub(super) fn moved(&mut self, position: Point<Pixels>, pressed: bool) {
        self.act(|window, cx| {
            let event = MouseMoveEvent {
                position,
                pressed_button: pressed.then_some(MouseButton::Left),
                modifiers: Modifiers::default(),
            };
            window.dispatch_event(event.to_platform_input(), cx);
        });
    }

    pub(super) fn up(&mut self, position: Point<Pixels>, clicks: usize) {
        self.act(|window, cx| {
            let event = MouseUpEvent {
                button: MouseButton::Left,
                position,
                modifiers: Modifiers::default(),
                click_count: clicks,
            };
            window.dispatch_event(event.to_platform_input(), cx);
        });
    }

    pub(super) fn click(&mut self, position: Point<Pixels>, clicks: usize) {
        for click in 1..=clicks {
            self.down(position, click, false);
            self.up(position, click);
        }
    }

    pub(super) fn page(&mut self) -> String {
        self.see(|view| outline(&view.editor))
    }

    pub(super) fn page_in_detail(&mut self) -> String {
        self.see(|view| outline_in_detail(&view.editor))
    }

    pub(super) fn chosen(&mut self) -> Range<usize> {
        self.see(|view| view.selection().range())
    }

    pub(super) fn cell(&mut self, path: &[usize]) -> Bounds<Pixels> {
        self.see(|view| view.table_bounds.borrow().cell(path))
    }
}

const TABLE: &str = "<p>before</p><table><tbody><tr><td><p>¦one</p></td><td><p>two</p></td></tr>\
                     <tr><td><p>three</p><p>and more</p></td><td><p>four</p></td></tr></tbody></table>\
                     <p>after</p>";

#[gpui_kit::test]
fn a_column_edge_is_dragged_to_its_place(cx: &mut TestAppContext) {
    let mut writer = Writer::at_work(cx, TABLE);
    let before = writer.page_in_detail();
    let first = writer.cell(&[1, 0, 0, 0]);
    let edge = point(first.right() - px(2.), first.center().y);
    writer.moved(edge, false);
    assert!(writer.see(|view| view.over_edge.is_some()));
    writer.moved(first.center(), false);
    assert!(writer.see(|view| view.over_edge.is_none()));

    // The table follows the pointer; the manuscript waits for the release.
    writer.down(edge, 1, false);
    writer.moved(edge - point(px(60.), px(0.)), true);
    let width = writer.cell(&[1, 0, 0, 0]).size.width;
    assert!(
        (first.size.width - width - px(60.)).abs() <= px(1.),
        "{width:?}"
    );
    assert_eq!(writer.page_in_detail(), before);
    assert_eq!(writer.see(RichEditorView::revision), 0);
    writer.up(edge - point(px(60.), px(0.)), 1);
    let set = f32::from(first.size.width).round() - 60.;
    let after = writer.page_in_detail();
    for words in ["(p\"¦one\")", "(p\"three\" p\"and more\")"] {
        assert!(after.contains(&format!("td{{w={set}}}{words}")), "{after}");
    }
    assert_eq!(after.matches("w=").count(), 2, "{after}");

    // Never narrower than a column can be, and one step to undo.
    writer.press("ctrl-z");
    assert_eq!(writer.page_in_detail(), before);
    writer.down(edge, 1, false);
    writer.moved(point(first.left() - px(400.), edge.y), true);
    writer.up(point(first.left() - px(400.), edge.y), 1);
    assert!(writer.page_in_detail().contains("td{w=40}(p\"¦one\")"));
    writer.press("ctrl-z");

    // Escape lets go of it.
    writer.down(edge, 1, false);
    writer.moved(edge + point(px(80.), px(0.)), true);
    writer.press("escape");
    writer.up(edge + point(px(80.), px(0.)), 1);
    assert_eq!(writer.page_in_detail(), before);
}

#[gpui_kit::test]
fn dragging_chooses_cells_and_stays_in_the_table(cx: &mut TestAppContext) {
    let mut writer = Writer::at_work(cx, TABLE);
    let one = writer.spot(8);
    let four = writer.cell(&[1, 0, 1, 1]);
    let below = writer.spot(last_place(TABLE));
    // Within the first cell the pointer chooses letters.
    writer.down(one, 1, false);
    let end = writer.spot(10);
    writer.moved(end, true);
    assert_eq!(writer.chosen(), 8..10);
    // The ground under short words belongs to the cell.
    writer.moved(four.bottom_right() - point(px(9.), px(3.)), true);
    let all = "p\"before\" table(row(cell(p\"o‹ne\") cell(p\"two\")) \
               row(cell(p\"three\" p\"and more\") cell(p\"four›\"))) p\"after\"";
    assert_eq!(writer.page(), all);
    assert_eq!(writer.see(|view| view.chosen_cells.len()), 4);
    writer.moved(below, true);
    assert_eq!(writer.page(), all);
    writer.up(below, 1);

    // Straight out of a cell, all of that cell is chosen.
    writer.down(one, 1, false);
    writer.moved(below, true);
    assert_eq!(writer.chosen(), 7..10);
    writer.up(below, 1);
    // Text chosen from outside goes on into a table.
    let start = writer.spot(2);
    writer.down(start, 1, false);
    writer.moved(one, true);
    assert_eq!(writer.chosen(), 2..8);
    writer.up(one, 1);
    // Shift and a click choose cells, too.
    writer.click(one, 1);
    writer.down(four.center(), 1, true);
    writer.up(four.center(), 1);
    assert_eq!(writer.see(|view| view.chosen_cells.len()), 4);
}

/// The last place a caret has on a page.
fn last_place(page: &str) -> usize {
    marked(page).document().text_len() - 1
}

#[gpui_kit::test]
fn three_clicks_choose_a_paragraph_or_all_of_a_cell(cx: &mut TestAppContext) {
    let mut writer = Writer::at_work(cx, TABLE);
    let more = writer.spot(19);
    writer.click(more, 3);
    assert_eq!(
        writer.page(),
        "p\"before\" table(row(cell(p\"one\") cell(p\"two\")) \
         row(cell(p\"‹three\" p\"and more›\") cell(p\"four\"))) p\"after\""
    );
    let before = writer.spot(3);
    writer.click(before, 3);
    assert_eq!(writer.chosen(), 0..6);
}

#[gpui_kit::test]
fn arrows_leave_chosen_cells_as_on_the_web(cx: &mut TestAppContext) {
    let pages: Vec<Value> = serde_json::from_str(include_str!(
        "../../fixtures/editor/cells-web-reference.json"
    ))
    .unwrap();
    let mut tried = 0;
    for page in &pages {
        let answers: Vec<_> = ["left", "right", "up", "down"]
            .iter()
            .filter_map(|key| Some((key, page["actions"].get(key)?["after"].as_str()?)))
            .collect();
        if answers.is_empty() {
            continue;
        }
        let html = page["page"].as_str().unwrap();
        let mut writer = Writer::at_work(cx, html);
        let chosen = writer.see(RichEditorView::selection);
        for (key, after) in answers {
            writer.press(key);
            assert_eq!(writer.page_in_detail(), after, "{key} in {html}");
            writer.act(|_, _| {});
            let view = writer.view.clone();
            writer.act(|_, cx| {
                view.update(cx, |view, cx| view.set_selection(chosen, cx).unwrap());
            });
            tried += 1;
        }
    }
    assert_eq!(tried, 24);
}

#[gpui_kit::test]
fn up_and_down_go_from_cell_to_cell_and_out_of_the_table(cx: &mut TestAppContext) {
    let mut writer = Writer::at_work(cx, TABLE);
    let at = |caret: &str| {
        let page = "p\"before\" table(row(cell(p\"one\") cell(p\"two\")) \
                    row(cell(p\"three\" p\"and more\") cell(p\"four\"))) p\"after\"";
        page.replace(&caret.replace('¦', ""), caret)
    };
    for (key, caret) in [
        ("down", "¦three"),
        ("down", "¦and more"),
        ("down", "¦after"),
        // From below, the line above is the cell's last one.
        ("up", "¦and more"),
        ("up", "¦three"),
        ("end", "three¦"),
        ("up", "¦one"),
        ("right", "o¦ne"),
        ("up", "before¦"),
        // The caret goes on from cell to cell with its words.
        ("right", "¦one"),
        ("left", "before¦"),
    ] {
        writer.press(key);
        assert_eq!(writer.page(), at(caret), "after {key}");
    }
}

#[gpui_kit::test]
fn shift_and_an_arrow_choose_by_cell(cx: &mut TestAppContext) {
    let page = "<p>a</p><table><tbody><tr><td><p>one</p></td><td><p>two¦</p></td><td><p>three</p></td></tr>\
                <tr><td><p>4</p></td><td><p>5</p></td><td><p>6</p></td></tr></tbody></table><p>z</p>";
    let mut writer = Writer::at_work(cx, page);
    let cells = |writer: &mut Writer<'_>| {
        writer.see(|view| {
            view.chosen_cells
                .iter()
                .map(|path| (path[2], path[3]))
                .collect::<Vec<_>>()
        })
    };
    writer.press("shift-right");
    assert_eq!(cells(&mut writer), [(0, 1), (0, 2)]);
    writer.press("shift-down");
    assert_eq!(cells(&mut writer), [(0, 1), (0, 2), (1, 1), (1, 2)]);
    // At the edge of the table the choice stays.
    writer.press("shift-down");
    writer.press("shift-right");
    assert_eq!(cells(&mut writer), [(0, 1), (0, 2), (1, 1), (1, 2)]);
    writer.press("shift-left");
    assert_eq!(cells(&mut writer), [(0, 1), (1, 1)]);
    writer.press("shift-left");
    assert_eq!(cells(&mut writer), [(0, 0), (0, 1), (1, 0), (1, 1)]);
    writer.press("shift-up");
    assert_eq!(cells(&mut writer), [(0, 0), (0, 1)]);
    // Emptied cells stay chosen.
    writer.press("delete");
    assert_eq!(cells(&mut writer), [(0, 0), (0, 1)]);
    assert!(writer.page().contains("cell(p\"\") cell(p\"\")") || writer.page().contains("›"));
    // Inside of a cell letters are chosen.
    writer.press("down");
    writer.press("down");
    writer.press("shift-right");
    assert!(cells(&mut writer).is_empty());
    assert!(
        writer.page().contains("cell(p\"‹4›\")"),
        "{}",
        writer.page()
    );
}

#[gpui_kit::test]
fn tab_goes_on_to_the_next_cell_and_makes_a_new_row(cx: &mut TestAppContext) {
    let mut writer = Writer::at_work(
        cx,
        "<table><tbody><tr><td><p>o¦ne</p></td><td><ul><li><p>two</p></li></ul></td></tr></tbody></table><p>z</p>",
    );
    writer.press("tab");
    assert_eq!(
        writer.page(),
        "table(row(cell(p\"one\") cell(ul(li(p\"‹two›\"))))) p\"z\""
    );
    writer.press("tab");
    assert_eq!(
        writer.page(),
        "table(row(cell(p\"one\") cell(ul(li(p\"two\")))) row(cell(p\"¦\") cell(p\"\"))) p\"z\""
    );
    writer.press("shift-tab");
    writer.press("shift-tab");
    writer.press("shift-tab");
    assert!(
        writer.page().contains("cell(p\"‹one›\")"),
        "{}",
        writer.page()
    );
}

#[gpui_kit::test]
fn a_cells_alignment_reaches_its_words(cx: &mut TestAppContext) {
    let mut writer = Writer::at_work(
        cx,
        "<table><tbody><tr><td data-cell-horizontal-alignment=\"right\"><p>¦one</p></td>\
         <td data-cell-horizontal-alignment=\"center\"><p>two</p></td><td><p>six</p></td></tr></tbody></table><p>z</p>",
    );
    let words = |writer: &mut Writer<'_>, from: usize| {
        let (first, last) = (writer.spot(from).x, writer.spot(from + 3).x);
        (first - px(2.), last - px(2.))
    };
    let (right, middle, left) = (
        writer.cell(&[0, 0, 0, 0]),
        writer.cell(&[0, 0, 0, 1]),
        writer.cell(&[0, 0, 0, 2]),
    );
    let near = |own: Pixels, other: Pixels| (own - other).abs() < px(1.5);
    let padding = px(0.8 * TypographyContext::TableBody.measure().0 + 0.5);
    assert!(near(words(&mut writer, 0).1, right.right() - padding));
    let (from, to) = words(&mut writer, 4);
    assert!(near((from + to) / 2., middle.center().x));
    assert!(near(words(&mut writer, 8).0, left.left() + padding));
}

#[gpui_kit::test]
fn two_clicks_choose_a_word_and_dragging_adds_whole_ones(cx: &mut TestAppContext) {
    let mut writer = Writer::at_work(cx, "<p>¦The ledger said nothing.</p><p>Next line.</p>");
    let ledger = writer.spot(6);
    writer.down(ledger, 1, false);
    writer.up(ledger, 1);
    writer.down(ledger, 2, false);
    assert_eq!(writer.chosen(), 4..10);
    let said = writer.spot(13);
    writer.moved(said, true);
    assert_eq!(writer.chosen(), 4..15);
    // Backwards the first word stays chosen.
    let the = writer.spot(1);
    writer.moved(the, true);
    assert_eq!(writer.chosen(), 0..10);
    writer.up(the, 2);
    writer.moved(said, false);
    assert_eq!(writer.chosen(), 0..10);
    // After three clicks whole paragraphs are added.
    let next = writer.spot(27);
    writer.click(ledger, 2);
    writer.down(ledger, 3, false);
    assert_eq!(writer.chosen(), 0..24);
    writer.moved(next, true);
    assert_eq!(writer.chosen(), 0..35);
    writer.up(next, 3);
}

#[gpui_kit::test]
fn a_plain_click_opens_a_link(cx: &mut TestAppContext) {
    let page = "<p>¦See <a href=\"https://example.com/a\">the <strong>paper</strong></a> and \
                <a href=\"javascript:alert(1)\">that</a>.</p>";
    let mut writer = Writer::at_work(cx, page);
    let (link, plain, script) = (writer.spot(9), writer.spot(1), writer.spot(19));
    // Its whole address lights up under the pointer.
    writer.moved(link, false);
    assert_eq!(
        writer.see(|view| view.over_link.clone().unwrap().range),
        4..13
    );
    writer.moved(plain, false);
    assert!(writer.see(|view| view.over_link.is_none()));
    // Dragging over it chooses words.
    writer.down(link, 1, false);
    writer.moved(plain, true);
    writer.up(plain, 1);
    assert_eq!(writer.cx.opened_url(), None);
    assert_eq!(writer.chosen(), 1..9);
    writer.click(script, 1);
    assert_eq!(writer.cx.opened_url(), None);
    writer.click(link, 1);
    assert_eq!(
        writer.cx.opened_url().as_deref(),
        Some("https://example.com/a")
    );
}

#[gpui_kit::test]
fn lines_and_screens_keep_the_column(cx: &mut TestAppContext) {
    let long = "abcdefghij klmnopqrst ".repeat(12);
    let page = format!("<p>0123456789¦0123456789</p><p>ab</p><p>{long}</p><p>end</p>");
    let mut writer = Writer::at_work(cx, &page);
    let column = writer.spot(10).x;
    writer.press("down");
    assert_eq!(writer.chosen(), 23..23);
    writer.press("down");
    let head = writer.chosen().start;
    assert!((writer.spot(head).x - column).abs() < px(12.));
    writer.press("up");
    writer.press("up");
    assert_eq!(writer.chosen(), 10..10);
    // Another way of moving starts a new column.
    writer.press("down");
    writer.press("home");
    writer.press("up");
    assert_eq!(writer.chosen(), 0..0);

    writer.press("pagedown");
    let below = writer.chosen().start;
    assert!(below > 23 + 22);
    writer.press("shift-pageup");
    assert_eq!(writer.chosen().end, below);
    assert!(writer.chosen().start < 24);

    // By paragraph.
    writer.press("home");
    let page_end = last_place(&page);
    writer.press("ctrl-down");
    writer.press("ctrl-down");
    writer.press("ctrl-down");
    writer.press("ctrl-down");
    assert_eq!(writer.chosen(), page_end..page_end);
    writer.press("ctrl-up");
    writer.press("ctrl-up");
    assert_eq!(writer.chosen(), 24..24);
    writer.press("ctrl-shift-up");
    assert_eq!(writer.chosen(), 21..24);
}

#[gpui_kit::test]
fn arrows_stop_at_objects_and_keys_work_at_the_edges(cx: &mut TestAppContext) {
    let mut writer = Writer::at_work(cx, "<p>one¦</p><hr><p>two</p>");
    for (key, page) in [
        ("right", "p\"one\" hr p\"two\" selected"),
        ("right", "p\"one\" hr p\"¦two\""),
        ("left", "p\"one\" hr p\"two\" selected"),
        ("left", "p\"one¦\" hr p\"two\""),
        ("right", "p\"one\" hr p\"two\" selected"),
        ("backspace", "p\"one\" p\"¦two\""),
        ("backspace", "p\"one¦two\""),
        ("enter", "p\"one\" p\"¦two\""),
        ("left", "p\"one¦\" p\"two\""),
        ("delete", "p\"one¦two\""),
    ] {
        writer.press(key);
        assert_eq!(writer.page(), page, "after {key}");
    }
}

#[gpui_kit::test]
fn typed_signs_become_structure_as_they_are_typed(cx: &mut TestAppContext) {
    for (typed, page) in [
        ("- x", "ul(li(p\"x¦\"))"),
        ("1. x", "ol(li(p\"x¦\"))"),
        ("[ ] x", "tasks(li[ ](p\"x¦\"))"),
        ("> x", "quote(p\"x¦\")"),
        ("## x", "h2\"x¦\""),
        ("**x** y", "p\"[b:x] y¦\""),
        ("a--b...", "p\"a—b…¦\""),
        ("\"x\"", "p\"“x”¦\""),
    ] {
        let mut writer = Writer::at_work(cx, "<p>¦</p>");
        writer.write(typed);
        assert!(
            writer.page().starts_with(page),
            "{typed}: {}",
            writer.page()
        );
    }
    let mut writer = Writer::at_work(cx, "<p>¦</p>");
    writer.write("- x");
    writer.press("enter");
    writer.press("tab");
    writer.write("y");
    writer.press("enter");
    writer.press("enter");
    writer.press("enter");
    writer.write("z");
    assert!(
        writer
            .page()
            .starts_with("ul(li(p\"x\" ul(li(p\"y\")))) p\"z¦\""),
        "{}",
        writer.page()
    );
}
