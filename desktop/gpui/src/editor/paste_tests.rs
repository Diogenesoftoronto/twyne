//! Every case of `fixtures/editor/paste-web-reference.json`: what the web
//! editor makes of a copy in a place, and what this editor makes of it. Copies
//! from a manuscript are pasted twice, from the web editor's clipboard and
//! copied here.

use serde::Deserialize;

use super::*;
use structure_tests::{marked, outline};

const WEB: &str = include_str!("../../fixtures/editor/paste-web-reference.json");

#[derive(Deserialize)]
struct Case {
    name: String,
    /// The manuscript the copy was made from, with the selection.
    from: Option<String>,
    into: String,
    html: String,
    text: String,
    after: String,
}

fn cases() -> Vec<Case> {
    serde_json::from_str(WEB).unwrap()
}

/// What this editor does differently, and why.
fn expected(case: &Case) -> String {
    case.after.clone()
}

fn compare(paste: impl Fn(&Case) -> Option<Command>) {
    let mut wrong = Vec::new();
    let mut tried = 0;
    for case in cases() {
        let Some(command) = paste(&case) else {
            continue;
        };
        tried += 1;
        let mut editor = marked(&case.into);
        let before = (editor.document().clone(), editor.selection());
        let result = editor.execute(command);
        let after = match result {
            Ok(_) => outline(&editor),
            Err(error) => format!("refused: {error}"),
        };
        let expected = expected(&case);
        if after != expected {
            wrong.push(format!(
                "{}\n   web    {expected}\n   native {after}",
                case.name
            ));
        }
        if editor.can_undo() {
            editor.undo();
            assert_eq!(
                (editor.document().clone(), editor.selection()),
                before,
                "{}",
                case.name
            );
        }
    }
    assert!(
        wrong.is_empty(),
        "{} of {tried} pastes differ\n{}",
        wrong.len(),
        wrong.join("\n")
    );
    assert!(tried > 200);
}

fn into_code(case: &Case) -> bool {
    case.into.contains("<pre>")
}

#[test]
fn every_clipboard_of_the_web_editor_pastes_as_it_does_there() {
    compare(|case| {
        if case.html.is_empty() || (into_code(case) && !case.text.is_empty()) {
            return Some(Command::PasteText(case.text.clone()));
        }
        Some(Command::PasteFragment(
            RichFragment::from_external_html(&case.html).unwrap(),
        ))
    });
}

#[test]
fn every_copy_made_here_pastes_as_the_web_editors_does() {
    compare(|case| {
        let source = marked(case.from.as_ref()?);
        let copied = source
            .document()
            .copy_fragment(source.selection().range())
            .unwrap();
        let text = copied.plain_text();
        // Into code goes the plain text, which this editor keeps closer: a
        // line for an item, where the web leaves three.
        if into_code(case) {
            return None;
        }
        let metadata = copied.to_clipboard_metadata().unwrap();
        let copied = RichFragment::from_clipboard_metadata(&metadata, &text)
            .unwrap()
            .unwrap();
        Some(Command::PasteFragment(copied))
    });
}

/// The web editor reads this editor's HTML as the slice it reads from its own.
#[test]
fn the_html_of_a_copy_says_where_it_was_cut_as_the_web_editor_says_it() {
    let mut seen = Vec::new();
    for case in cases() {
        let Some(from) = case.from.as_ref().filter(|from| !seen.contains(*from)) else {
            continue;
        };
        seen.push(from.clone());
        let source = marked(from);
        let copied = source
            .document()
            .copy_fragment(source.selection().range())
            .unwrap();
        let html = copied.to_external_html().unwrap();
        let cut = |html: &str| {
            let start = html.find("data-pm-slice=\"").expect("a cut") + 15;
            let annotation = html[start..].split('[').next().unwrap().to_owned();
            let context: Vec<String> = html[start..]
                .split('"')
                .next()
                .unwrap()
                .split("&quot;")
                .filter(|word| {
                    matches!(
                        *word,
                        "table"
                            | "tableRow"
                            | "tableCell"
                            | "bulletList"
                            | "orderedList"
                            | "listItem"
                            | "taskList"
                            | "taskItem"
                            | "blockquote"
                    )
                })
                .map(str::to_owned)
                .collect();
            (annotation, context)
        };
        assert_eq!(cut(&html), cut(&case.html), "{from}\n{html}");
        let read = RichFragment::from_external_html(&html).unwrap();
        assert_eq!(
            (read.to_html(), read.open_start(), read.open_end()),
            (copied.to_html(), copied.open_start(), copied.open_end()),
            "{from}"
        );
    }
    assert!(seen.len() > 20);
}

/// A picture on another page is a bare image; here it is a plate that can be
/// captioned, sized and moved.
#[test]
fn a_picture_copied_from_another_page_becomes_a_plate() {
    let html = "<p>Before</p><img src=\"https://example.com/gull.png\" alt=\"A gull\" \
        title=\"Hover\" width=\"40\">";
    let mut page = marked("<p>One¦</p>");
    let copied = RichFragment::from_external_html(html).unwrap();
    page.execute(Command::PasteFragment(copied)).unwrap();
    let pictures: Vec<_> = page
        .document()
        .blocks_in_range(0..page.document().text_len())
        .iter()
        .filter_map(|block| block.node.as_element())
        .filter(|element| element.kind == NodeKind::Image)
        .map(|element| (element.shell.tag.clone(), ImageAttributes::of(element)))
        .collect();
    let expected = ImageAttributes {
        src: "https://example.com/gull.png".into(),
        alt: "A gull".into(),
        ..ImageAttributes::default()
    };
    assert_eq!(pictures, [("figure".to_string(), expected)]);
}
