//! Objects put at the caret or over a selection, against the web editor's own
//! answers. The cases come from `fixtures/editor/capture-insert-web.ts`.

use super::structure_tests::{marked, outline};
use super::*;

const WEB: &str = include_str!("../../fixtures/editor/insert-web-reference.json");

#[derive(serde::Deserialize)]
struct Case {
    name: String,
    before: String,
    object: String,
    after: String,
}

fn picture(alt: &str) -> ImageAttributes {
    ImageAttributes {
        src: "data:image/gif;base64,R0lGODlhAQABAAAAACw=".into(),
        alt: alt.into(),
        ..Default::default()
    }
}

fn command(object: &str) -> Command {
    let source = |source: &str| source.to_owned();
    Command::InsertBlock(match object {
        "rule" => BlockObject::HorizontalRule,
        "page-break" => BlockObject::PageBreak,
        "picture" => BlockObject::Image(picture("new")),
        "equation" => BlockObject::Math {
            source: source("x^2"),
        },
        "diagram" => BlockObject::Mermaid {
            source: source("graph TD"),
        },
        "table" => BlockObject::Table {
            rows: 2,
            columns: 2,
            header: true,
        },
        "pictures" => return Command::InsertImages(vec![picture("first"), picture("second")]),
        "formula" => {
            return Command::InsertInline(InlineObject::Math {
                source: source("x"),
            });
        }
        "footnote" => {
            return Command::InsertInline(InlineObject::Note {
                kind: NoteKind::Footnote,
                text: source("note"),
            });
        }
        other => panic!("an object called {other}"),
    })
}

/// The first rule or picture of a page that asks for it, else its own marks.
fn opened(page: &str) -> RichEditor {
    let Some(page) = page.strip_prefix('*') else {
        return marked(page);
    };
    let mut editor = marked(page);
    let chosen = editor
        .document()
        .blocks_in_range(0..editor.document().text_len())
        .into_iter()
        .find(|block| matches!(block.kind, NodeKind::HorizontalRule | NodeKind::Image))
        .expect("an object to choose")
        .range;
    editor
        .set_selection(Selection::new(chosen.start, chosen.end))
        .unwrap();
    editor
}

/// Where the native editor answers otherwise, and why.
fn native_answer(case: &Case) -> Option<&'static str> {
    match case.name.as_str() {
        // The web has an empty last paragraph already and adds a second one.
        "page-break over a chosen last picture" => Some(r#"p"one" pageBreak() p"¦""#),
        "formula over a chosen last picture" => Some(r#"p"one" p"{inlineMath}¦""#),
        "footnote over a chosen last picture" => Some(r#"p"one" p"{endnote} ¦""#),
        _ => None,
    }
}

#[test]
fn objects_go_where_the_web_editor_puts_them() {
    let cases: Vec<Case> = serde_json::from_str(WEB).unwrap();
    assert!(cases.len() > 300);
    let mut wrong = Vec::new();
    for case in &cases {
        let mut editor = opened(&case.before);
        editor.keep_last_paragraph();
        let before = editor.document().clone();
        editor.begin_history_group();
        let mut done = editor.execute(command(&case.object));
        if done.is_ok() && case.object == "footnote" {
            done = editor.execute(Command::InsertText(" ".into()));
        }
        editor.end_history_group();
        let answer = match done {
            Ok(_) => {
                let document = editor.document();
                let range = editor.selection().range();
                let chosen = document
                    .blocks_in_range(range.clone())
                    .into_iter()
                    .find(|block| block.kind.is_atom() && block.range == range);
                let shown = outline(&editor);
                match chosen {
                    Some(chosen) => {
                        let place = document
                            .blocks_in_range(0..document.text_len())
                            .iter()
                            .filter(|block| {
                                block.kind == chosen.kind && block.range.start < range.start
                            })
                            .count();
                        format!("{shown}#{place}")
                    }
                    None => shown,
                }
            }
            Err(error) => format!("error: {error}"),
        };
        let web = case.after.split_once(" selected:").map_or_else(
            || case.after.clone(),
            |(page, chosen)| format!("{page} selected#{}", chosen.split_once('#').unwrap().1),
        );
        let expected = native_answer(case).map_or(web, str::to_owned);
        if answer != expected {
            wrong.push(format!(
                "{}\n  from   {}\n  web    {expected}\n  native {answer}",
                case.name, case.before
            ));
            continue;
        }
        editor.execute(Command::Undo).unwrap();
        assert_eq!(*editor.document(), before, "undo after {}", case.name);
    }
    assert!(
        wrong.is_empty(),
        "{} of {} differ\n{}",
        wrong.len(),
        cases.len(),
        wrong.join("\n")
    );
}
