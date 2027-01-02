//! Pictures on the page: drawing them, choosing objects with the pointer and
//! dragging the width of a picture by its corners.

use super::{
    objects::{column, key, outline},
    *,
};
use gpui_kit::{ClipboardEntry, ExternalPaths};

use crate::editor::{Element, ImageAlignment, ImageAttributes, is_picture_name};

/// A corner on its way to another width.
pub(super) struct PictureDrag {
    path: NodePath,
    left: bool,
    from: Pixels,
    /// The page's own width, of which a picture takes a share.
    page: Pixels,
    width: u8,
    now: u8,
}

pub(super) fn picture(
    node: &Node,
    element: &Element,
    path: NodePath,
    start: usize,
    renderer: &RichRender<'_>,
) -> AnyElement {
    let colors = *theme::palette(renderer.cx);
    let state = renderer.state;
    let image = ImageAttributes::of(element);
    let dragged = state.picture_drag.as_ref().filter(|drag| drag.path == path);
    let width = dragged.map_or(image.width, |drag| drag.now);
    let selected = state.selection().range() == (start..start + 1);
    let mut figure = column().w(relative(f32::from(width) / 100.)).relative();
    figure = match image.alignment {
        ImageAlignment::Left => figure.mr_auto(),
        ImageAlignment::Right => figure.ml_auto(),
        ImageAlignment::Center => figure.mx_auto(),
    };
    if !image.src.is_empty() {
        let alt = image.alt.clone();
        let missing = move |reason: &str| {
            let name = if alt.is_empty() { "Image" } else { &alt };
            div()
                .w_full()
                .p(px(12.))
                .font_family(SANS_FONT)
                .text_size(px(13.))
                .child(format!("{name}: {reason}"))
                .into_any_element()
        };
        figure = figure.child(match state.image_source(node, path.clone(), &image.src) {
            Ok(source) => {
                let mut frame = div()
                    .w_full()
                    .border(px(6.))
                    .border_color(rgb(0xffffff))
                    .bg(rgb(0xffffff))
                    .shadow(vec![
                        shadow(rgb(colors.rule).into(), 1., 0., 0.),
                        shadow(rgb(colors.shade).opacity(0.45).into(), 18., 30., -18.),
                    ]);
                let mut picture = img(source).w_full();
                if let Some(height) = state.pagination_image_max_height() {
                    picture = picture
                        .max_h(px(height))
                        .object_fit(gpui_kit::ObjectFit::Contain);
                } else if let Some(ratio) = image.aspect_ratio {
                    frame.style().aspect_ratio = Some(ratio as f32);
                    picture = picture.h_full().object_fit(gpui_kit::ObjectFit::Fill);
                }
                frame
                    .child(
                        picture
                            .with_fallback(move || missing("the picture could not be loaded"))
                            .id(key("twyne-rich-image", &path))
                            .test_support(),
                    )
                    .into_any_element()
            }
            Err(error) => missing(&error),
        });
    }
    if !image.caption.is_empty() {
        figure = figure.child(
            div()
                .mt(px(7.2))
                .text_center()
                .font_family(SANS_FONT)
                .text_size(px(12.48))
                .line_height(px(1.4 * 12.48))
                .text_color(rgb(colors.ink_muted))
                .child(image.caption.clone()),
        );
    }
    let failed = image.upload_status == "failed";
    figure
        .when(failed, |this| {
            let reason = image.upload_error.unwrap_or("Upload failed.".into());
            let view = renderer.entity.clone();
            let wanted = path.clone();
            this.child(
                div()
                    .id(key("twyne-picture-failed", &path))
                    .test_support()
                    .role(gpui_kit::Role::Alert)
                    .aria_label(reason.clone())
                    .absolute()
                    .bottom_0()
                    .left_0()
                    .right_0()
                    .px(px(8.8))
                    .py(px(6.4))
                    .bg(rgb(0x14120f).opacity(0.82))
                    .text_color(rgb(0xffffff))
                    .font_family(SANS_FONT)
                    .text_size(px(11.52))
                    .flex()
                    .items_center()
                    .gap(px(8.))
                    .child(reason)
                    .when(!state.is_read_only(), |this| {
                        this.child(
                            div()
                                .id("twyne-picture-retry")
                                .test_support()
                                .role(gpui_kit::Role::Button)
                                .aria_label("Choose the file again")
                                .px(px(6.))
                                .border_1()
                                .border_color(rgb(0xffffff).opacity(0.6))
                                .rounded(px(2.))
                                .cursor_pointer()
                                .hover(|style| style.bg(rgb(0xffffff).opacity(0.16)))
                                .child("Retry upload")
                                .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
                                .on_click(move |_, _, cx| {
                                    let path = wanted.clone();
                                    view.update(cx, |_, cx| {
                                        cx.emit(RichEditorEvent::PictureWanted { path })
                                    });
                                    cx.stop_propagation();
                                }),
                        )
                    }),
            )
        })
        .when(selected, |this| {
            this.child(outline(colors.vermilion))
                .when(!state.is_read_only(), |this| {
                    this.child(corner(true, &path, renderer))
                        .child(corner(false, &path, renderer))
                })
        })
        .into_any_element()
}

/// The round handle in a lower corner of the chosen picture.
fn corner(left: bool, path: &NodePath, renderer: &RichRender<'_>) -> impl IntoElement + use<> {
    let colors = *theme::palette(renderer.cx);
    let view = renderer.entity.clone();
    let path = path.clone();
    let (name, label) = if left {
        ("twyne-picture-left", "Resize image from left edge")
    } else {
        ("twyne-picture-right", "Resize image from right edge")
    };
    let handle = div()
        .id(name)
        .test_support()
        .role(gpui_kit::Role::Button)
        .aria_label(label)
        .absolute()
        .bottom(px(4.8))
        .size(px(13.6))
        .rounded_full()
        .border_1()
        .border_color(rgb(colors.ink))
        .bg(rgb(colors.paper))
        .cursor(CursorStyle::ResizeLeftRight)
        .occlude();
    let handle = if left {
        handle.left(px(4.8))
    } else {
        handle.right(px(4.8))
    };
    handle.on_mouse_down(MouseButton::Left, move |event, window, cx| {
        window.prevent_default();
        cx.stop_propagation();
        view.update(cx, |view, cx| {
            view.take_corner(path.clone(), left, event.position, cx)
        });
    })
}

fn shadow(color: Hsla, down: f32, blur: f32, spread: f32) -> gpui_kit::BoxShadow {
    gpui_kit::BoxShadow {
        color,
        offset: point(px(0.), px(down)),
        blur_radius: px(blur),
        spread_radius: px(spread),
        inset: false,
    }
}

pub(super) fn offered_picture(entry: &ClipboardEntry) -> Option<OfferedPicture> {
    match entry {
        ClipboardEntry::Image(image) => Some(OfferedPicture::Copied {
            name: "image".into(),
            bytes: image.bytes.as_slice().into(),
        }),
        _ => None,
    }
}

impl RichEditorView {
    pub(super) fn offer_pictures(
        &mut self,
        pictures: Vec<OfferedPicture>,
        selection: Selection,
        cx: &mut Context<Self>,
    ) {
        cx.emit(RichEditorEvent::PicturesOffered {
            pictures,
            selection,
        });
    }

    /// Files let go over the page. Pictures go where they fall.
    pub(super) fn drop_files(
        &mut self,
        files: &ExternalPaths,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        cx.stop_propagation();
        if self.is_read_only() {
            self.clipboard_error(EditorError::ReadOnly, cx);
            return;
        }
        let pictures: Vec<_> = files
            .paths()
            .iter()
            .filter(|path| is_picture_name(path))
            .map(|path| OfferedPicture::File(path.clone()))
            .collect();
        if pictures.is_empty() {
            let reason = "Only PNG, JPEG, GIF and WebP pictures can be dropped on the page.";
            self.clipboard_error(EditorError::Clipboard(reason.into()), cx);
            return;
        }
        let at = self
            .place_at_point(window.mouse_position())
            .map_or(self.selection().head, |place| place.0);
        window.focus(&self.focus, cx);
        if self.set_selection(Selection::caret(at), cx).is_ok() {
            self.offer_pictures(pictures, Selection::caret(at), cx);
        }
    }

    /// The chosen picture, for the tools that work on it.
    pub fn chosen_picture(&self) -> Option<(NodePath, ImageAttributes)> {
        let range = self.selection().range();
        let block = self
            .document()
            .blocks_in_range(range.clone())
            .into_iter()
            .find(|block| block.kind == NodeKind::Image && block.range == range)?;
        let image = ImageAttributes::of(block.node.as_element()?);
        Some((block.path, image))
    }

    /// Click an ornament or another object between paragraphs.
    pub(super) fn choose_object(
        &mut self,
        start: usize,
        event: &MouseDownEvent,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        if event.modifiers.shift || window.default_prevented() {
            return;
        }
        window.focus(&self.focus, cx);
        let _ = self.set_selection(Selection::new(start, start + 1), cx);
        cx.stop_propagation();
    }

    fn take_corner(
        &mut self,
        path: NodePath,
        left: bool,
        from: Point<Pixels>,
        cx: &mut Context<Self>,
    ) {
        let (Some((chosen, image)), Some(bounds)) =
            (self.chosen_picture(), self.block_bounds(&path))
        else {
            return;
        };
        if chosen != path || self.is_read_only() {
            return;
        }
        self.press = None;
        self.picture_drag = Some(PictureDrag {
            path,
            left,
            from: from.x,
            page: bounds.size.width.max(px(1.)),
            width: image.width,
            now: image.width,
        });
        cx.notify();
    }

    pub(super) fn drag_corner(&mut self, position: Point<Pixels>, cx: &mut Context<Self>) -> bool {
        let Some(drag) = &mut self.picture_drag else {
            return false;
        };
        let moved = position.x - drag.from;
        let share = 100. * (moved / drag.page) * if drag.left { -1. } else { 1. };
        let width = (f32::from(drag.width) + share).round().clamp(10., 100.) as u8;
        if drag.now != width {
            drag.now = width;
            cx.notify();
        }
        true
    }

    pub(super) fn drop_corner(&mut self, window: &mut Window, cx: &mut Context<Self>) -> bool {
        let Some(drag) = self.picture_drag.take() else {
            return false;
        };
        cx.notify();
        let picture = self
            .chosen_picture()
            .filter(|(path, _)| *path == drag.path && drag.now != drag.width);
        if let Some((path, mut image)) = picture {
            image.width = drag.now;
            self.dispatch(Command::SetImage { path, image }, window, cx);
        }
        true
    }

    /// Escape lets go of a corner and leaves the picture as it was.
    pub(super) fn cancel_corner(&mut self, cx: &mut Context<Self>) -> bool {
        let dragging = self.picture_drag.take().is_some();
        if dragging {
            cx.notify();
        }
        dragging
    }
}
