use super::*;
use crate::app::tests::room;
use gpui_kit::test::TestWindowExt;
use gpui_kit::{AnyWindowHandle, ExternalPaths, FileDropEvent, InputEvent, TestAppContext};
use twyne_desktop::editor::{ImageAlignment, ImageAttributes, NodePath};

const PLATE: &[u8] = include_bytes!("../../fixtures/editor/offline-landscape.png");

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

fn open(
    cx: &mut TestAppContext,
    handle: AnyWindowHandle,
    room: &Entity<WritingRoom>,
    store: &Store,
    html: &str,
) {
    let path = store.root().join("Plates.html");
    std::fs::write(&path, html).unwrap();
    let document =
        twyne_desktop::document_edit::apply_html(import_file(&path).unwrap(), html).unwrap();
    act(cx, handle, |window, cx| {
        room.update(cx, |room, cx| {
            assert!(room.add_document(document, window, cx));
        });
    });
}

fn pictures(room: &Entity<WritingRoom>, cx: &mut TestAppContext) -> Vec<ImageAttributes> {
    cx.read(|cx| {
        let editor = room.read(cx).rich.as_ref().unwrap().read(cx);
        let document = editor.document();
        document
            .blocks_in_range(0..document.text_len())
            .iter()
            .filter_map(|block| block.node.as_element())
            .filter(|element| element.kind == twyne_desktop::editor::NodeKind::Image)
            .map(ImageAttributes::of)
            .collect()
    })
}

fn chosen(room: &Entity<WritingRoom>, cx: &mut TestAppContext) -> (NodePath, ImageAttributes) {
    cx.read(|cx| {
        let editor = room.read(cx).rich.as_ref().unwrap().read(cx);
        editor.chosen_picture().expect("a chosen picture")
    })
}

#[gpui_kit::test]
fn files_dropped_on_the_page_become_pictures_one_after_another(cx: &mut TestAppContext) {
    let (handle, room, store, _directory) = room(cx);
    open(
        cx,
        handle,
        &room,
        &store,
        "<p>Before the plates.</p><p>After.</p>",
    );
    let file = |name: &str, bytes: &[u8]| {
        let path = store.root().join(name);
        std::fs::write(&path, bytes).unwrap();
        path
    };
    let files = ExternalPaths(
        [
            file("A gull.png", PLATE),
            file("broken.png", b"no picture at all"),
            file("The sea.png", PLATE),
        ]
        .into_iter()
        .collect(),
    );
    let position = cx.read(|cx| {
        let editor = room.read(cx).rich.as_ref().unwrap().read(cx);
        let last = editor.block_bounds(&[1]).unwrap();
        gpui_kit::point(last.left() + px(1.), last.center().y)
    });
    // The page says where a picture will be kept before it is let go.
    let docket = |cx: &mut TestAppContext| {
        cx.update_window(handle, |_, window, cx| {
            window.render_frame(cx);
            window
                .try_find("drop-destination")
                .filter(|docket| docket.visible())
                .and_then(|docket| docket.label().map(str::to_owned))
        })
        .unwrap()
    };
    assert_eq!(docket(cx), None);
    act(cx, handle, |window, cx| {
        let event = FileDropEvent::Entered {
            position,
            paths: files,
        };
        window.dispatch_event(event.to_platform_input(), cx);
        window.dispatch_event(FileDropEvent::Pending { position }.to_platform_input(), cx);
    });
    assert_eq!(
        docket(cx).as_deref(),
        Some("Kept in the manuscript on this device")
    );
    act(cx, handle, |window, cx| {
        window.dispatch_event(FileDropEvent::Submit { position }.to_platform_input(), cx);
    });
    assert_eq!(docket(cx), None);

    let names: Vec<_> = pictures(&room, cx).into_iter().map(|own| own.alt).collect();
    assert_eq!(names, ["A gull", "The sea"]);
    let notice = cx.read(|cx| room.read(cx).notice.clone().unwrap());
    assert!(notice.contains("broken.png"), "{notice}");
    // The last one is chosen, and its inspector is there to describe it.
    assert_eq!(chosen(&room, cx).1.alt, "The sea");
    act(cx, handle, |window, cx| {
        assert_eq!(window.find("image-alt").value(), Some("The sea"));
        window.click("image-right", cx);
    });
    assert_eq!(chosen(&room, cx).1.alignment, ImageAlignment::Right);
    act(cx, handle, |window, cx| window.press("secondary-z", cx));
    act(cx, handle, |window, cx| window.press("secondary-z", cx));
    assert!(pictures(&room, cx).is_empty(), "both leave in one step");
}

#[gpui_kit::test]
fn a_lost_picture_gets_its_file_back_and_keeps_its_words(cx: &mut TestAppContext) {
    let (handle, room, store, _directory) = room(cx);
    let html = "<p>Before.</p><figure data-type=\"image\" data-image-width=\"40\" \
        data-upload-status=\"failed\" data-upload-error=\"The line went dead.\" \
        data-image-aspect-ratio=\"2\"><img src=\"\" alt=\"A gull\">\
        <figcaption>Whitby</figcaption></figure><p>After.</p>";
    open(cx, handle, &room, &store, html);
    let plate = store.root().join("other.png");
    std::fs::write(&plate, PLATE).unwrap();
    act(cx, handle, |window, cx| {
        window.click("twyne-picture-retry", cx)
    });
    assert!(cx.did_prompt_for_paths());
    cx.simulate_path_prompt_response(|options| {
        assert!(!options.multiple);
        Some(vec![plate])
    });
    cx.run_until_parked();
    let images = pictures(&room, cx);
    let [image] = images.as_slice() else {
        panic!("one picture, not {}", images.len());
    };
    assert!(image.src.starts_with("data:image/png;base64,") && image.offline);
    assert_eq!(
        (image.alt.as_str(), image.caption.as_str(), image.width),
        ("A gull", "Whitby", 40)
    );
    assert_eq!(
        (image.upload_status.as_str(), &image.upload_error),
        ("ready", &None)
    );
}

#[gpui_kit::test]
fn the_table_tools_and_the_inspector_leave_when_the_page_cannot_be_written_on(
    cx: &mut TestAppContext,
) {
    let (handle, room, store, _directory) = room(cx);
    let html = "<table><tbody><tr><td><p>one</p></td></tr></tbody></table><p>After.</p>";
    open(cx, handle, &room, &store, html);
    let tools = |cx: &mut TestAppContext| {
        cx.update_window(handle, |_, window, cx| {
            window.render_frame(cx);
            window.try_find("table-tools").is_some()
        })
        .unwrap()
    };
    act(cx, handle, |_, cx| {
        let editor = room.read(cx).rich.clone().unwrap();
        editor.update(cx, |editor, cx| {
            editor.set_selection(Selection::caret(1), cx).unwrap();
        });
    });
    assert!(tools(cx));
    act(cx, handle, |window, cx| {
        window.click("table-column-right", cx)
    });
    let columns = cx.read(|cx| {
        let editor = room.read(cx).rich.as_ref().unwrap().read(cx);
        editor.document().to_html().matches("<td").count()
    });
    assert_eq!(columns, 2);
    act(cx, handle, |window, cx| {
        room.update(cx, |room, cx| room.open_library(window, cx));
    });
    assert!(!tools(cx));
}
