//! The card for choosing one colour: the house's own, the last ones used, or
//! any other by its number.

use crate::{
    compositor::{HIGHLIGHTS, TEXT_COLORS, field_label, help, hex_rgb, normalize_hex},
    theme::{self, SANS_FONT, SERIF_FONT, TYPEWRITER_FONT},
};
use gpui_kit::component::{
    Sizable,
    button::{Button, ButtonVariants},
    input::{Input, InputEvent, InputState},
};
use gpui_kit::prelude::*;
use gpui_kit::{
    App, Context, Entity, EventEmitter, FocusHandle, Focusable, Global, MouseButton, Render, Role,
    SharedString, Subscription, TestSupportExt, Window, div, px, rgb,
};

/// Colours chosen lately, shared by every card.
#[derive(Default)]
struct Recent(Vec<String>);
impl Global for Recent {}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ColorKind {
    /// For the ground behind words.
    Highlight,
    /// For words and lines.
    Ink,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ColorEvent {
    Pick(String),
    Clear,
    Close,
}

pub struct ColorPicker {
    kind: ColorKind,
    title: SharedString,
    clear: SharedString,
    value: Option<String>,
    input: Entity<InputState>,
    error: Option<&'static str>,
    focus: FocusHandle,
    _subscription: Subscription,
}

impl EventEmitter<ColorEvent> for ColorPicker {}

impl Focusable for ColorPicker {
    fn focus_handle(&self, _: &App) -> FocusHandle {
        self.focus.clone()
    }
}

impl ColorPicker {
    pub fn new(
        kind: ColorKind,
        title: impl Into<SharedString>,
        clear: impl Into<SharedString>,
        value: Option<String>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Self {
        let own = value.clone().unwrap_or_default();
        let input = cx.new(|cx| {
            let mut input = InputState::new(window, cx).placeholder("#c1272d");
            input.set_value(own, window, cx);
            input
        });
        let subscription = cx.subscribe(&input, |this, _, event: &InputEvent, cx| match event {
            InputEvent::PressEnter { .. } => this.apply(cx),
            InputEvent::Change if this.error.take().is_some() => cx.notify(),
            _ => {}
        });
        Self {
            kind,
            title: title.into(),
            clear: clear.into(),
            value: value.and_then(|value| normalize_hex(&value)),
            input,
            error: None,
            focus: cx.focus_handle(),
            _subscription: subscription,
        }
    }

    /// The colour as it stands after an undo or another choice.
    pub fn set_value(&mut self, value: Option<&str>, cx: &mut Context<Self>) {
        let value = value.and_then(normalize_hex);
        if self.value != value {
            self.value = value;
            cx.notify();
        }
    }

    fn apply(&mut self, cx: &mut Context<Self>) {
        let written = self.input.read(cx).value().to_string();
        self.pick(&written, cx);
    }

    fn pick(&mut self, color: &str, cx: &mut Context<Self>) {
        let Some(color) = normalize_hex(color) else {
            self.error = Some("Enter a colour such as #c1272d.");
            cx.notify();
            return;
        };
        let recent = &mut cx.default_global::<Recent>().0;
        recent.retain(|own| *own != color);
        recent.insert(0, color.clone());
        recent.truncate(8);
        self.error = None;
        self.value = Some(color.clone());
        cx.emit(ColorEvent::Pick(color));
        cx.notify();
    }

    fn swatch(
        &self,
        id: (&'static str, usize),
        name: SharedString,
        color: String,
        size: f32,
        cx: &Context<Self>,
    ) -> Button {
        let colors = *theme::palette(cx);
        let own = self.value.as_deref() == Some(color.as_str());
        Button::new(id)
            .label(" ")
            .accessibility_label(name.clone())
            .tooltip(name)
            .w(px(size))
            .h(px(size))
            .p(px(0.))
            .rounded(px(2.))
            .bg(rgb(hex_rgb(&color)))
            .border_color(rgb(if own { colors.vermilion } else { colors.rule }))
            .toggled(own)
            .on_click(cx.listener(move |this, _, _, cx| this.pick(&color, cx)))
    }
}

impl Render for ColorPicker {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let colors = *theme::palette(cx);
        let house: &[(&str, &str)] = match self.kind {
            ColorKind::Highlight => &HIGHLIGHTS,
            ColorKind::Ink => &TEXT_COLORS,
        };
        let house: Vec<_> = house
            .iter()
            .enumerate()
            .map(|(index, (name, color))| {
                let (name, color) = ((*name).into(), (*color).to_owned());
                self.swatch(("color-swatch", index), name, color, 22., cx)
            })
            .collect();
        let recent = cx
            .try_global::<Recent>()
            .map(|recent| recent.0.clone())
            .unwrap_or_default();
        let recent: Vec<_> = recent
            .into_iter()
            .enumerate()
            .map(|(index, color)| {
                self.swatch(
                    ("color-recent", index),
                    color.clone().into(),
                    color,
                    18.,
                    cx,
                )
            })
            .collect();
        let row = || div().flex().flex_wrap().gap(px(6.));
        div()
            .id("color-picker")
            .test_support()
            .role(Role::Dialog)
            .aria_label(self.title.clone())
            .key_context("TwyneColorPicker")
            .track_focus(&self.focus)
            .w(px(208.))
            .p(px(12.))
            .flex()
            .flex_col()
            .gap(px(12.))
            .font_family(SERIF_FONT)
            .text_size(px(12.))
            .text_color(rgb(colors.ink))
            .bg(rgb(colors.paper))
            .border_1()
            .border_color(rgb(colors.rule))
            .rounded(px(2.))
            .shadow_lg()
            .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
            .on_mouse_down_out(cx.listener(|_, _, _, cx| cx.emit(ColorEvent::Close)))
            .child(field_label(self.title.clone(), cx).mb(px(-6.)))
            .child(row().children(house))
            .when(!recent.is_empty(), |this| {
                this.child(
                    div()
                        .child(field_label("Recent", cx))
                        .child(row().children(recent)),
                )
            })
            .child(
                div().child(field_label("Custom colour", cx)).child(
                    div()
                        .flex()
                        .gap(px(6.))
                        .child(
                            Input::new(&self.input)
                                .id("color-custom")
                                .aria_label("Custom colour")
                                .small()
                                .w(px(116.))
                                .font_family(TYPEWRITER_FONT),
                        )
                        .child(
                            Button::new("color-apply")
                                .small()
                                .label("Apply")
                                .font_family(SANS_FONT)
                                .text_size(px(11.2))
                                .rounded(px(2.))
                                .border_color(rgb(colors.rule))
                                .on_click(cx.listener(|this, _, _, cx| this.apply(cx))),
                        ),
                ),
            )
            .child(
                Button::new("color-clear")
                    .ghost()
                    .small()
                    .label(self.clear.clone())
                    .font_family(SANS_FONT)
                    .text_size(px(11.2))
                    .on_click(cx.listener(|this, _, _, cx| {
                        this.value = None;
                        cx.emit(ColorEvent::Clear);
                        cx.notify();
                    })),
            )
            .when_some(self.error, |this, error| {
                this.child(help(error, cx).text_color(rgb(colors.vermilion)))
            })
    }
}
