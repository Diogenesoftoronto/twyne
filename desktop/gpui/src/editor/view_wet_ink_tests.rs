//! Fresh ink on the writing surface.

use std::{ops::Range, sync::Arc, time::Duration};

use gpui_kit::test::TestWindowExt;
use gpui_kit::{ClipboardItem, TestAppContext, TextRun, font, px, rgb};

use super::{fresh_ink, pointer_tests::Writer};
use crate::{
    motion::{self, Preference},
    theme,
};

/// The words that wait to be stored, and those that dry.
fn ink(writer: &mut Writer) -> [Vec<String>; 2] {
    writer.see(|view| {
        let words: Vec<char> = view.document().editing_text().chars().collect();
        view.fresh_ink().map(|ranges| {
            ranges
                .into_iter()
                .map(|own| words[own].iter().collect())
                .collect()
        })
    })
}

#[gpui_kit::test]
fn words_set_by_hand_are_wet_until_the_draft_is_stored(cx: &mut TestAppContext) {
    let mut writer = Writer::at_work(cx, "<p>The ledger¦ of the salt roads.</p>");
    assert_eq!(ink(&mut writer), [Vec::<String>::new(), vec![]]);
    writer.write(" kept");
    assert_eq!(ink(&mut writer), [vec![" kept".to_string()], vec![]]);
    // Another place on the page, and a new paragraph: every word stays where
    // it was set.
    writer.press("ctrl-home");
    writer.write("So: ");
    writer.press("ctrl-end");
    writer.press("enter");
    writer.write("End");
    let wet = ["So: ", " kept", "End"].map(str::to_owned).to_vec();
    assert_eq!(ink(&mut writer), [wet.clone(), vec![]]);
    // A pasted passage is dry, and so is what an undo brings back.
    writer.act(|window, cx| {
        cx.write_to_clipboard(ClipboardItem::new_string(" Pasted.".into()));
        window.press("ctrl-v", cx);
    });
    assert_eq!(ink(&mut writer), [wet.clone(), vec![]]);
    writer.press("ctrl-a");
    writer.press("backspace");
    assert_eq!(ink(&mut writer), [Vec::<String>::new(), vec![]]);
    writer.press("ctrl-z");
    assert_eq!(ink(&mut writer), [Vec::<String>::new(), vec![]]);

    writer.press("ctrl-end");
    writer.write("One");
    writer.act(|_, _| {});
    let view = writer.view.clone();
    view.update(writer.cx, |view, _| view.draft_captured());
    writer.write(" two");
    // Two words stay on the page as one stroke; only the first is stored.
    assert_eq!(ink(&mut writer).concat().concat(), " twoOne");
    view.update(writer.cx, |view, cx| view.draft_stored(true, cx));
    assert_eq!(
        ink(&mut writer),
        [vec![" two".to_string()], vec!["One".to_string()]]
    );
    writer
        .cx
        .executor()
        .advance_clock(Duration::from_millis(1601));
    writer.act(|_, _| {});
    assert_eq!(ink(&mut writer), [vec![" two".to_string()], vec![]]);
}

#[gpui_kit::test]
fn ink_is_a_color_and_moves_no_letter(cx: &mut TestAppContext) {
    let mut writer = Writer::at_work(cx, "<p>The led¦ger</p>");
    writer.write("-");
    let page: Range<usize> = 0..12;
    let view = writer.view.clone();
    writer.act(|window, cx| {
        let colors = *theme::palette(cx);
        let [wet, _] = fresh_ink::tones(&colors);
        let run = |len| TextRun {
            len,
            font: font("Twyne Body"),
            color: rgb(colors.ink).into(),
            background_color: None,
            underline: None,
            strikethrough: None,
        };
        let text = window.text_system().clone();
        let shape = text.shape_line("led-ger".into(), px(18.), &[run(7)], None);
        let parts = [(3..4, wet)];
        let inked =
            fresh_ink::inked(&shape, 0, &parts, rgb(colors.ink).into(), window).expect("ink");
        assert!(Arc::ptr_eq(&*inked, &*shape), "the letters are the same");
        assert_eq!(inked.text, shape.text);
        // Letters set apart are asked for one by one.
        let ink = rgb(colors.ink).into();
        assert!(fresh_ink::inked(&shape, 4, &parts, ink, window).is_none());
        assert!(fresh_ink::on(view.read(cx), &page, cx).is_some());
        motion::choose(Preference::Still, cx);
        assert!(fresh_ink::on(view.read(cx), &page, cx).is_none());
    });
}
