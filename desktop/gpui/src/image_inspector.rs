//! What a writer can change about the chosen picture: its words for readers
//! who cannot see it, its caption, its place and its width. What it offers and
//! says follows the web editor's inspector.

use crate::{
    assets::{self, TwyneIcon},
    editor::{Command, ImageAlignment, ImageAttributes, NodePath, view::RichEditorView},
    theme::{self, BUTTON_FONT, SANS_FONT, SERIF_FONT},
};
use gpui_kit::component::{
    Selectable, Sizable,
    button::Button,
    input::{Input, InputEvent, InputState, Textarea, TextareaState},
    slider::{Slider, SliderEvent, SliderState},
};
use gpui_kit::prelude::*;
use gpui_kit::{
    AnyElement, App, Bounds, Context, Div, Entity, EventEmitter, Focusable, FontWeight,
    MouseButton, Pixels, Render, Role, SharedString, Subscription, TestSupportExt, Window,
    deferred, div, px, rgb,
};

/// As wide as the web editor's inspector.
const WIDTH: f32 = 288.;
const PRESETS: [(&str, &str, u8); 4] = [
    ("image-width-25", "25%", 25),
    ("image-width-50", "50%", 50),
    ("image-width-75", "75%", 75),
    ("image-width-100", "100%", 100),
];
const PLACES: [(&str, &str, TwyneIcon, ImageAlignment); 3] = [
    (
        "image-left",
        "Align the image left",
        TwyneIcon::TextAlignLeft,
        ImageAlignment::Left,
    ),
    (
        "image-centre",
        "Centre the image",
        TwyneIcon::TextAlignCenter,
        ImageAlignment::Center,
    ),
    (
        "image-right",
        "Align the image right",
        TwyneIcon::TextAlignRight,
        ImageAlignment::Right,
    ),
];

pub enum ImageInspectorEvent {
    /// Other pictures in the place of the chosen one.
    ChooseFiles,
    /// The file of a picture that has none.
    Retry(NodePath),
    Refused(String),
}

pub struct ImageInspector {
    editor: Entity<RichEditorView>,
    chosen: Option<(NodePath, ImageAttributes)>,
    alt: Entity<InputState>,
    caption: Entity<TextareaState>,
    width: Entity<SliderState>,
    _subscriptions: Vec<Subscription>,
}

impl EventEmitter<ImageInspectorEvent> for ImageInspector {}

impl ImageInspector {
    pub fn new(
        editor: Entity<RichEditorView>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Self {
        let alt = cx.new(|cx| {
            InputState::new(window, cx)
                .placeholder("Describe the image for readers who cannot see it")
        });
        let caption = cx.new(|cx| TextareaState::new(window, cx).auto_grow(2, 6));
        let width = cx.new(|_| SliderState::new().min(10.).max(100.).step(1.));
        let subscriptions = vec![
            cx.subscribe_in(
                &alt,
                window,
                |this, field, event: &InputEvent, window, cx| match event {
                    InputEvent::Change => {
                        let words = field.read(cx).value().to_string();
                        this.patch(|image| image.alt = words, window, cx);
                    }
                    InputEvent::PressEnter { .. } => this.return_to_page(window, cx),
                    _ => {}
                },
            ),
            cx.subscribe_in(
                &caption,
                window,
                |this, field, event: &InputEvent, window, cx| {
                    if matches!(event, InputEvent::Change) {
                        let words = field.read(cx).value().to_string();
                        this.patch(|image| image.caption = words, window, cx);
                    }
                },
            ),
            cx.subscribe_in(
                &width,
                window,
                |this, _, event: &SliderEvent, window, cx| {
                    if let SliderEvent::Change(value) = event {
                        let width = value.start().round().clamp(10., 100.) as u8;
                        this.patch(|image| image.width = width, window, cx);
                    }
                },
            ),
            cx.observe_in(&editor, window, |this, _, window, cx| {
                this.refresh(window, cx)
            }),
        ];
        let mut inspector = Self {
            editor,
            chosen: None,
            alt,
            caption,
            width,
            _subscriptions: subscriptions,
        };
        inspector.refresh(window, cx);
        inspector
    }

    pub fn editor(&self) -> &Entity<RichEditorView> {
        &self.editor
    }

    /// Whether a picture is chosen that can be changed.
    pub fn is_shown(&self) -> bool {
        self.chosen.is_some()
    }

    fn refresh(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let editor = self.editor.read(cx);
        let chosen = editor.chosen_picture().filter(|_| !editor.is_read_only());
        if self.chosen == chosen {
            return;
        }
        self.chosen = chosen;
        cx.notify();
        let Some((_, image)) = self.chosen.clone() else {
            return;
        };
        // The field that is being typed in says the same already.
        if self.alt.read(cx).value().as_ref() != image.alt {
            self.alt
                .update(cx, |field, cx| field.set_value(image.alt, window, cx));
        }
        if self.caption.read(cx).value().as_ref() != image.caption {
            self.caption
                .update(cx, |field, cx| field.set_value(image.caption, window, cx));
        }
        let width = f32::from(image.width);
        if self.width.read(cx).value().start() != width {
            self.width
                .update(cx, |slider, cx| slider.set_value(width, window, cx));
        }
    }

    /// Change the picture as it is typed or moved, a burst to a step of undo.
    fn patch(
        &mut self,
        change: impl FnOnce(&mut ImageAttributes),
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let Some((path, mut image)) = self.chosen.clone() else {
            return;
        };
        let before = image.clone();
        change(&mut image);
        if image == before {
            return;
        }
        // What the page tells back is then no news to the field being typed in.
        self.chosen = Some((path.clone(), image.clone()));
        let done = self.editor.update(cx, |editor, cx| {
            editor.write_picture(path, image, window, cx)
        });
        if let Err(error) = done {
            cx.emit(ImageInspectorEvent::Refused(error.to_string()));
            self.refresh(window, cx);
        }
        cx.notify();
    }

    fn return_to_page(&self, window: &mut Window, cx: &mut Context<Self>) {
        let page = self.editor.read(cx).focus_handle(cx);
        window.focus(&page, cx);
    }

    fn remove(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let done = self.editor.update(cx, |editor, cx| {
            editor.execute(Command::DeleteBackward, window, cx)
        });
        if let Err(error) = done {
            cx.emit(ImageInspectorEvent::Refused(error.to_string()));
        }
        self.return_to_page(window, cx);
    }

    fn button(&self, id: &'static str, label: &'static str, cx: &App) -> Button {
        let colors = *theme::palette(cx);
        Button::new(id)
            .small()
            .h(px(26.))
            .px(px(8.))
            .rounded(px(2.))
            .label(label)
            .font_family(BUTTON_FONT)
            .font_weight(FontWeight::SEMIBOLD)
            .text_size(px(12.))
            .bg(rgb(colors.paper_soft))
            .text_color(rgb(colors.ink))
            .border_color(rgb(colors.rule))
    }

    fn upload(&self, image: &ImageAttributes, path: &NodePath, cx: &mut Context<Self>) -> Div {
        let colors = *theme::palette(cx);
        let reason = image
            .upload_error
            .clone()
            .unwrap_or("Upload failed.".into());
        let path = path.clone();
        div()
            .p(px(8.))
            .flex()
            .flex_col()
            .items_start()
            .gap(px(6.))
            .border_1()
            .border_color(rgb(colors.rule))
            .bg(rgb(colors.paper_soft))
            .child(
                div()
                    .id("image-upload-failed")
                    .test_support()
                    .role(Role::Alert)
                    .aria_label(reason.clone())
                    .child(reason),
            )
            .child(self.button("image-retry", "Retry upload", cx).on_click(
                cx.listener(move |_, _, _, cx| cx.emit(ImageInspectorEvent::Retry(path.clone()))),
            ))
    }
}

fn labelled(name: &'static str, field: impl IntoElement) -> Div {
    div().flex().flex_col().gap(px(4.)).child(name).child(field)
}

impl Render for ImageInspector {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let colors = *theme::palette(cx);
        let Some((path, image)) = self.chosen.clone() else {
            return div().into_any_element();
        };
        let places = PLACES.map(|(id, name, icon, place)| {
            let on = image.alignment == place;
            self.button(id, "", cx)
                .flex_1()
                .accessibility_label(name)
                .tooltip(name)
                .toggled(on)
                .selected(on)
                .when(on, |this| {
                    this.bg(rgb(colors.sidebar))
                        .text_color(rgb(colors.vermilion))
                })
                .child(assets::icon(icon).with_size(px(16.)))
                .on_click(cx.listener(move |this, _, window, cx| {
                    this.patch(|image| image.alignment = place, window, cx);
                }))
        });
        let widths = PRESETS.map(|(id, label, width)| {
            let on = image.width == width;
            self.button(id, label, cx)
                .flex_1()
                .px(px(4.))
                .toggled(on)
                .selected(on)
                .when(on, |this| {
                    this.bg(rgb(colors.sidebar))
                        .text_color(rgb(colors.vermilion))
                })
                .on_click(cx.listener(move |this, _, window, cx| {
                    this.patch(|image| image.width = width, window, cx);
                }))
        });
        let row = |id: &'static str, name: &'static str, buttons: Vec<Button>| {
            div()
                .id(id)
                .test_support()
                .role(Role::Group)
                .aria_label(name)
                .flex()
                .gap(px(4.))
                .children(buttons)
        };
        let shown = SharedString::from(format!("{}%", image.width));
        div()
            .id("image-inspector")
            .test_support()
            .role(Role::Group)
            .aria_label("Image inspector")
            .w(px(WIDTH))
            .p(px(12.))
            .flex()
            .flex_col()
            .gap(px(12.))
            .font_family(SANS_FONT)
            .text_size(px(12.))
            .text_color(rgb(colors.ink))
            .bg(rgb(colors.paper))
            .border_1()
            .border_color(rgb(colors.rule))
            .shadow_lg()
            .occlude()
            .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
            .child(
                div()
                    .flex()
                    .items_center()
                    .justify_between()
                    .child(
                        div()
                            .font_family(SERIF_FONT)
                            .font_weight(FontWeight::SEMIBOLD)
                            .text_size(px(14.))
                            .child("Image"),
                    )
                    .child(self.button("image-choose", "Choose file…", cx).on_click(
                        cx.listener(|_, _, _, cx| cx.emit(ImageInspectorEvent::ChooseFiles)),
                    )),
            )
            .when(image.upload_status == "failed", |this| {
                this.child(self.upload(&image, &path, cx))
            })
            .child(labelled(
                "Alt text",
                Input::new(&self.alt)
                    .id("image-alt")
                    .aria_label("Image alt text")
                    .small(),
            ))
            .child(labelled(
                "Caption",
                div().id("image-caption").test_support().child(
                    Textarea::new(&self.caption)
                        .aria_label("Image caption")
                        .small(),
                ),
            ))
            .child(labelled(
                "Alignment",
                row("image-alignment", "Image alignment", places.into()),
            ))
            .child(labelled(
                "Width",
                div()
                    .flex()
                    .flex_col()
                    .gap(px(8.))
                    .child(row("image-widths", "Image width presets", widths.into()))
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .gap(px(8.))
                            .child(
                                div()
                                    .id("image-width")
                                    .test_support()
                                    .aria_label("Custom image width")
                                    .flex_1()
                                    .child(Slider::new(&self.width).horizontal()),
                            )
                            .child(div().w(px(36.)).text_right().child(shown)),
                    ),
            ))
            .child(
                div().flex().child(
                    self.button("image-remove", "Remove image", cx)
                        .text_color(rgb(colors.vermilion))
                        .on_click(cx.listener(|this, _, window, cx| this.remove(window, cx))),
                ),
            )
            .into_any_element()
    }
}

/// The inspector at the right edge of the writing area, while a picture is
/// chosen.
pub fn overlay(
    inspector: &Entity<ImageInspector>,
    page: Bounds<Pixels>,
    cx: &App,
) -> Option<AnyElement> {
    inspector.read(cx).is_shown().then(|| {
        deferred(
            div()
                .absolute()
                .top(page.top().max(px(0.)) + px(16.))
                .right(px(16.))
                .child(inspector.clone()),
        )
        .into_any_element()
    })
}

#[cfg(test)]
#[path = "image_inspector_tests.rs"]
mod tests;
