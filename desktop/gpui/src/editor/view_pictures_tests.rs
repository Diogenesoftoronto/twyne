//! Pictures and other objects under the pointer: choosing them, dragging a
//! corner, and what is dropped or pasted from outside.

use std::{cell::RefCell, rc::Rc};

use gpui_kit::test::TestWindowExt;
use gpui_kit::{ExternalPaths, FileDropEvent, Image, ImageFormat, InputEvent, TestAppContext};

use super::pointer_tests::Writer;
use super::*;
use crate::editor::OfferedPicture;

const PLATE: &str = "<p>o¦ne</p><figure data-type=\"image\" data-image-align=\"left\" \
    data-image-width=\"50\" data-image-aspect-ratio=\"2\" data-note=\"kept\">\
    <img src=\"data:image/png;base64,iVBORw0KGgo=\" alt=\"A gull\">\
    <figcaption>At sea</figcaption></figure><p>end</p>";

type Heard = Rc<RefCell<Vec<String>>>;

/// What the page tells its host, as words.
fn listen(writer: &mut Writer<'_>) -> Heard {
    let heard = Heard::default();
    let into = heard.clone();
    let view = writer.view.clone();
    writer.cx.update(|cx| {
        cx.subscribe(&view, move |_, event: &RichEditorEvent, _| {
            into.borrow_mut().push(match event {
                RichEditorEvent::PicturesOffered {
                    pictures,
                    selection,
                } => {
                    let names: Vec<_> = pictures
                        .iter()
                        .map(|picture| match picture {
                            OfferedPicture::File(path) => path.display().to_string(),
                            OfferedPicture::Copied { name, bytes } => {
                                format!("{name} of {} bytes", bytes.len())
                            }
                        })
                        .collect();
                    format!("{} at {}", names.join(", "), selection.head)
                }
                RichEditorEvent::PictureWanted { path } => format!("wanted {path:?}"),
                RichEditorEvent::Error(error) => error.to_string(),
                _ => return,
            });
        })
        .detach();
    });
    heard
}

fn bounds(writer: &mut Writer<'_>, id: &'static str) -> Bounds<Pixels> {
    let window = writer.window;
    writer
        .cx
        .update_window(window, |_, window, _| window.find(id).bounds())
        .unwrap()
}

fn width(writer: &mut Writer<'_>) -> u8 {
    writer.see(|view| view.chosen_picture().expect("a chosen picture").1.width)
}

#[gpui_kit::test]
fn a_corner_sets_the_width_of_the_chosen_picture(cx: &mut TestAppContext) {
    let mut writer = Writer::at_work(cx, PLATE);
    let picture = bounds(&mut writer, "twyne-rich-image-1");
    writer.click(picture.center(), 1);
    assert_eq!(width(&mut writer), 50);

    // Half of the page's width further is half of the page wider.
    let corner = bounds(&mut writer, "twyne-picture-right").center();
    let page = writer.see(|view| view.block_bounds(&[1]).unwrap().size.width);
    writer.down(corner, 1, false);
    let there = point(corner.x + page / 4., corner.y + px(200.));
    writer.moved(there, true);
    assert_eq!(
        width(&mut writer),
        50,
        "the manuscript waits for the release"
    );
    writer.up(there, 1);
    assert_eq!(width(&mut writer), 75);
    let html = writer.see(|view| view.document().to_html());
    assert!(
        html.contains("data-note=\"kept\"") && html.contains("At sea"),
        "{html}"
    );
    writer.press("secondary-z");
    let back = writer.see(|view| view.document().to_html());
    assert!(back.contains("data-image-width=\"50\""), "{back}");

    // The left corner widens to the left, never past the page nor to nothing.
    let picture = bounds(&mut writer, "twyne-rich-image-1");
    writer.click(picture.center(), 1);
    for (by, expected) in [(-0.1, 60), (-3., 100), (3., 10)] {
        let corner = bounds(&mut writer, "twyne-picture-left").center();
        writer.down(corner, 1, false);
        let there = point(corner.x + page * by, corner.y);
        writer.moved(there, true);
        writer.up(there, 1);
        assert_eq!(width(&mut writer), expected);
    }

    // Escape lets go without a change.
    let corner = bounds(&mut writer, "twyne-picture-right").center();
    writer.down(corner, 1, false);
    let there = point(corner.x + page / 2., corner.y);
    writer.moved(there, true);
    writer.press("escape");
    writer.moved(there + point(px(9.), px(0.)), true);
    writer.up(there, 1);
    assert_eq!(width(&mut writer), 10);
}

#[gpui_kit::test]
fn ornaments_and_typeset_blocks_are_chosen_by_a_click(cx: &mut TestAppContext) {
    let page = "<p>o¦ne</p><hr><div data-type=\"raw-typst\" data-typst-source=\"#line()\">\
        #line()</div><p>end</p>";
    let mut writer = Writer::at_work(cx, page);
    let rule = writer.see(|view| view.block_bounds(&[1]).unwrap());
    writer.click(point(rule.center().x, rule.top() + px(14.)), 1);
    assert_eq!(writer.see(|view| view.selection().range()), 4..5);
    let block = writer.see(|view| view.block_bounds(&[2]).unwrap());
    writer.click(block.center(), 1);
    assert_eq!(writer.see(|view| view.selection().range()), 5..6);
    writer.press("backspace");
    let html = writer.see(|view| view.document().to_html());
    assert!(html.contains("<hr>") && !html.contains("typst"), "{html}");
}

#[gpui_kit::test]
fn dropped_pictures_go_where_they_fall(cx: &mut TestAppContext) {
    let mut writer = Writer::at_work(cx, "<p>¦one two</p><p>three</p>");
    let heard = listen(&mut writer);
    let drop = |writer: &mut Writer<'_>, position, names: &[&str]| {
        let paths = ExternalPaths(names.iter().map(Into::into).collect());
        for event in [
            FileDropEvent::Entered { position, paths },
            FileDropEvent::Pending { position },
            FileDropEvent::Submit { position },
        ] {
            writer.act(|window, cx| {
                window.dispatch_event(event.to_platform_input(), cx);
            });
        }
    };
    let spot = writer.spot(10);
    drop(
        &mut writer,
        spot,
        &["/tmp/gull.PNG", "/tmp/notes.txt", "/tmp/sea.webp"],
    );
    assert_eq!(heard.take(), ["/tmp/gull.PNG, /tmp/sea.webp at 10"]);
    assert_eq!(writer.see(|view| view.selection()), Selection::caret(10));
    drop(&mut writer, spot, &["/tmp/notes.txt"]);
    let refusals = heard.take();
    assert!(
        refusals.len() == 1 && refusals[0].contains("Only PNG"),
        "{refusals:?}"
    );

    let view = writer.view.clone();
    writer.act(|_, cx| view.update(cx, |view, cx| view.set_read_only(true, cx)));
    drop(&mut writer, spot, &["/tmp/gull.png"]);
    let refusals = heard.take();
    assert!(
        refusals.iter().all(|word| !word.contains("gull")),
        "{refusals:?}"
    );
}

#[gpui_kit::test]
fn a_copied_picture_is_offered_to_the_host(cx: &mut TestAppContext) {
    let mut writer = Writer::at_work(cx, "<p>one¦</p>");
    let heard = listen(&mut writer);
    let image = Image::from_bytes(ImageFormat::Png, vec![1, 2, 3]);
    writer
        .cx
        .update(|cx| cx.write_to_clipboard(ClipboardItem::new_image(&image)));
    writer.press("secondary-v");
    assert_eq!(heard.take(), ["image of 3 bytes at 3"]);
    assert_eq!(writer.see(|view| view.document().to_html()), "<p>one</p>");
}

#[gpui_kit::test]
fn a_picture_without_its_file_asks_for_it(cx: &mut TestAppContext) {
    let page = "<p>one¦</p><figure data-type=\"image\" data-upload-status=\"failed\" \
        data-upload-error=\"The line went dead.\" data-image-aspect-ratio=\"2\">\
        <img src=\"data:image/png;base64,iVBORw0KGgo=\"></figure><p>end</p>";
    let mut writer = Writer::at_work(cx, page);
    let heard = listen(&mut writer);
    let window = writer.window;
    let said = writer
        .cx
        .update_window(window, |_, window, _| {
            window
                .find("twyne-picture-failed-1")
                .label()
                .map(str::to_owned)
        })
        .unwrap();
    assert_eq!(said.as_deref(), Some("The line went dead."));
    writer.act(|window, cx| window.click("twyne-picture-retry", cx));
    assert_eq!(heard.take(), ["wanted [1]"]);
}
