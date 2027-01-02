//! Where an action sends the writer's words, said the same way everywhere:
//! an ink, a small mark of its own shape, and a word. Colour is never the only
//! cue, and assistive technology hears the long form.

use crate::theme::{self, TYPEWRITER_FONT};
use gpui_kit::prelude::*;
use gpui_kit::{App, IntoElement, Rgba, SharedString, TestSupportExt, div, px, rgb};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Consequence {
    Local,
    Synced,
    Provider,
    Credit,
    Public,
    Erase,
}

impl Consequence {
    pub fn word(self) -> &'static str {
        match self {
            Self::Local => "device",
            Self::Synced => "account",
            Self::Provider => "model",
            Self::Credit => "credit",
            Self::Public => "public",
            Self::Erase => "erases",
        }
    }

    pub fn sentence(self) -> &'static str {
        match self {
            Self::Local => "Stays on this device",
            Self::Synced => "Saved to your account",
            Self::Provider => "Read by your model provider",
            Self::Credit => "Read by a hosted model; spends credit",
            Self::Public => "Visible to anyone with the link",
            Self::Erase => "Removed; this cannot be undone",
        }
    }

    pub fn ink(self, cx: &App) -> Rgba {
        let colors = theme::palette(cx);
        rgb(match self {
            Self::Local => colors.ink_muted,
            Self::Synced => colors.success,
            Self::Provider => colors.cobalt,
            Self::Credit => colors.mustard,
            Self::Public => colors.vermilion,
            Self::Erase => colors.vermilion_deep,
        })
    }
}

/// The typewritten slip that names a destination.
pub fn docket(
    id: &'static str,
    to: Consequence,
    word: Option<SharedString>,
    sentence: Option<SharedString>,
    cx: &App,
) -> impl IntoElement + use<> {
    let ink = to.ink(cx);
    let words = theme::mix(ink, rgb(theme::palette(cx).ink), 0.82);
    let mark = div().flex_none().size(px(4.5)).border_1().border_color(ink);
    let mark = match to {
        // Nothing leaves, so nothing is filled.
        Consequence::Local => mark.rounded_full(),
        // A ring with a dot: it can be seen from outside.
        Consequence::Public => mark
            .size(px(6.))
            .rounded_full()
            .flex()
            .items_center()
            .justify_center()
            .child(div().size(px(2.)).rounded_full().bg(ink)),
        // A square, so that it never relies on its red alone.
        Consequence::Erase => mark.rounded(px(1.)).bg(ink.opacity(0.35)),
        _ => mark.rounded_full().bg(ink),
    };
    div()
        .id(id)
        .test_support()
        .role(gpui_kit::Role::Label)
        .aria_label(sentence.unwrap_or(to.sentence().into()))
        .flex()
        .items_center()
        .gap(px(2.9))
        .font_family(TYPEWRITER_FONT)
        .text_size(px(8.96))
        .line_height(px(8.96))
        .text_color(words)
        .child(mark)
        .child(word.unwrap_or(to.word().into()).to_uppercase())
}
