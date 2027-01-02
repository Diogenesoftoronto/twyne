//! Every case of `fixtures/editor/typing-web-reference.json`, typed into the
//! native editor and compared with what the web editor made of it.

use serde::Deserialize;

use super::{
    structure_tests::{marked, outline},
    *,
};

#[derive(Deserialize)]
struct Case {
    name: String,
    before: String,
    typed: String,
    after: String,
}

fn play(editor: &mut RichEditor, typed: &str) {
    let mut piece: Option<String> = None;
    for character in typed.chars() {
        match (character, piece.as_mut()) {
            ('«', None) if typed.contains('»') => piece = Some(String::new()),
            ('»', Some(_)) => {
                let text = piece.take().unwrap();
                editor.execute(Command::Type(text)).unwrap();
            }
            (_, Some(piece)) => piece.push(character),
            ('⏎', None) => drop(editor.execute(Command::SplitBlock).unwrap()),
            ('⌫', None) => drop(editor.execute(Command::DeleteBackward).unwrap()),
            ('↶', None) => drop(editor.execute(Command::Undo).unwrap()),
            (_, None) => drop(editor.execute(Command::Type(character.into())).unwrap()),
        }
    }
}

#[test]
fn typing_turns_into_what_it_does_in_the_web_editor() {
    let cases: Vec<Case> = serde_json::from_str(include_str!(
        "../../fixtures/editor/typing-web-reference.json"
    ))
    .unwrap();
    assert!(cases.len() > 100);
    let mut wrong = Vec::new();
    for case in &cases {
        let mut editor = marked(&case.before);
        editor.keep_last_paragraph();
        let before = editor.document().clone();
        play(&mut editor, &case.typed);
        let answer = outline(&editor);
        if answer != case.after {
            wrong.push(format!(
                "{}: {}\n  from   {}\n  web    {}\n  native {answer}",
                case.name, case.typed, case.before, case.after
            ));
        }
        while editor.can_undo() {
            editor.undo();
        }
        assert_eq!(editor.document(), &before, "undo all of {}", case.name);
    }
    assert!(
        wrong.is_empty(),
        "{} of {} differ:\n{}",
        wrong.len(),
        cases.len(),
        wrong.join("\n")
    );
}

#[test]
fn a_rule_is_its_own_step_inside_a_burst_of_typing() {
    let mut editor = marked("<p>¦</p>");
    editor.begin_history_group();
    play(&mut editor, "so \"yes");
    editor.end_history_group();
    assert_eq!(outline(&editor), "p\"so “yes¦\"");
    // What followed the sign belongs to its step, and the words before do not.
    editor.undo();
    assert_eq!(outline(&editor), r#"p"so \"¦""#);
    editor.undo();
    assert_eq!(outline(&editor), "p\"¦\"");
    editor.redo();
    editor.redo();
    assert_eq!(outline(&editor), "p\"so “yes¦\"");
}

#[test]
fn enter_after_a_fraction_replaces_it_and_starts_a_paragraph() {
    // The web leaves the line break inside the paragraph and loses it on save.
    let mut editor = marked("<p>add ¦</p>");
    play(&mut editor, "1/2⏎of");
    assert_eq!(outline(&editor), "p\"add ½\" p\"of¦\"");
}

#[test]
fn an_opening_quote_follows_a_line_break() {
    let mut editor = marked("<p>one<br>¦</p>");
    play(&mut editor, "\"two\"");
    assert_eq!(outline(&editor), "p\"one{hardBreak}“two”¦\"");
}

#[test]
fn backspace_gives_the_typed_signs_back_only_right_after_the_rule() {
    let mut editor = marked("<p>a¦</p>");
    play(&mut editor, "--");
    editor.set_selection(Selection::caret(1)).unwrap();
    editor.set_selection(Selection::caret(2)).unwrap();
    play(&mut editor, "⌫");
    assert_eq!(outline(&editor), "p\"a¦\"");
}

#[test]
fn a_closing_quote_or_a_dash_completes_an_address() {
    for (typed, after) in [("\"", "”"), ("--", "—"), ("...", "…")] {
        let mut editor = marked("<p>“see example.com¦</p>");
        play(&mut editor, typed);
        assert_eq!(
            outline(&editor),
            format!(r#"p"“see [link(http://example.com):example.com]{after}¦""#)
        );
        play(&mut editor, "⌫");
        assert_eq!(
            outline(&editor),
            format!("p{:?}", format!("“see example.com{typed}¦"))
        );
    }
}

#[test]
fn pasted_text_keeps_its_signs_and_links_its_addresses() {
    let mut editor = marked("<p>see ¦</p>");
    editor
        .execute(Command::PasteText(
            "\"a\" -- https://example.com/a and ada@example.com".into(),
        ))
        .unwrap();
    assert_eq!(
        outline(&editor),
        r#"p"see \"a\" -- [link(https://example.com/a):https://example.com/a] and [link(mailto:ada@example.com):ada@example.com]¦""#
    );
    editor.undo();
    assert_eq!(outline(&editor), "p\"see ¦\"");
}

#[test]
fn an_address_pasted_over_words_links_them() {
    let mut editor = marked("<p>see ‹this page› now</p>");
    editor
        .execute(Command::PasteText("https://example.com/a".into()))
        .unwrap();
    assert_eq!(
        outline(&editor),
        r#"p"see ‹[link(https://example.com/a):this page]› now""#
    );
    // Words that only contain an address replace the selection as usual.
    let mut editor = marked("<p>see ‹this page› now</p>");
    editor
        .execute(Command::PasteText("at example.com".into()))
        .unwrap();
    assert_eq!(
        outline(&editor),
        r#"p"see at [link(http://example.com):example.com]¦ now""#
    );
}
