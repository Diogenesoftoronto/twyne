//! Every case of `fixtures/editor/structure-web-reference.json`, answered by
//! the native editor and compared with the web editor's recorded answer.

use serde::Deserialize;

use super::*;

const WEB: &str = include_str!("../../fixtures/editor/structure-web-reference.json");

#[derive(Deserialize)]
struct Case {
    name: String,
    before: String,
    action: String,
    after: String,
}

fn position(html: &str, marker: char) -> Option<usize> {
    RichDocument::from_html(html)
        .unwrap()
        .editing_text()
        .chars()
        .position(|character| character == marker)
}

/// Open a document whose caret (¦) or selection (‹ anchor, › head) is marked.
pub(super) fn marked(html: &str) -> RichEditor {
    let clean = html.replace(['¦', '‹', '›'], "");
    let mut editor = RichEditor::new(RichDocument::from_html(&clean).unwrap());
    let selection = if let Some(caret) = position(html, '¦') {
        Selection::caret(caret)
    } else {
        let (anchor, head) = (
            position(html, '‹').expect("an anchor"),
            position(html, '›').expect("a head"),
        );
        Selection::new(
            anchor - usize::from(head < anchor),
            head - usize::from(anchor < head),
        )
    };
    editor.set_selection(selection).unwrap();
    editor
}

thread_local! {
    static DETAILED: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

/// The outline with the heads, spans, widths and formats of tables.
pub(super) fn outline_in_detail(editor: &RichEditor) -> String {
    DETAILED.set(true);
    let shown = outline(editor);
    DETAILED.set(false);
    shown
}

fn details(parts: Vec<(&str, Option<String>)>) -> String {
    let own: Vec<_> = parts
        .into_iter()
        .filter_map(|(name, value)| {
            let value = value?;
            Some(if name.is_empty() {
                value
            } else {
                format!("{name}={value}")
            })
        })
        .collect();
    if own.is_empty() {
        String::new()
    } else {
        format!("{{{}}}", own.join(","))
    }
}

fn table_details(table: &Element) -> String {
    if !DETAILED.get() {
        return String::new();
    }
    let format = table_format::TableFormat::of(table);
    details(vec![
        ("w", format.width.map(|width| width.to_string())),
        ("a", Some(format.align.name().into())),
        ("s", format.style.map(|style| style.name().into())),
        ("c", format.caption),
    ])
}

fn cell_details(shell: &ElementShell) -> String {
    let format = table_format::CellFormat::of(shell);
    let span = |name| shell.attr(name).unwrap_or("1").to_owned();
    let (columns, rows) = (span("colspan"), span("rowspan"));
    let name = |name: &str| name.to_owned();
    details(vec![
        (
            "",
            (columns != "1" || rows != "1").then(|| format!("{columns}x{rows}")),
        ),
        (
            "w",
            shell
                .attr("colwidth")
                .map(|widths| widths.replace(',', "|")),
        ),
        ("bg", format.background),
        ("h", format.align.map(|align| name(align.name()))),
        ("v", format.place.map(|place| name(place.name()))),
        ("bc", format.border_color),
        ("bs", format.border.map(|border| name(border.name()))),
        ("bw", format.border_width.map(|width| width.to_string())),
        ("p", format.preset.map(|preset| name(preset.name()))),
    ])
}

/// The document as nested blocks, with the caret or selection in its words.
pub(super) fn outline(editor: &RichEditor) -> String {
    let selection = editor.selection();
    let object = |position: usize| {
        editor
            .document()
            .blocks_in_range(position..position + 1)
            .iter()
            .any(|block| block.kind.is_atom() && block.range == selection.range())
    };
    if !selection.is_empty() && object(selection.range().start) {
        let mut plain = editor.clone();
        plain.set_selection(Selection::caret(0)).unwrap();
        return format!("{} selected", nodes(plain.document().nodes()));
    }
    let mut shown = editor.document().clone();
    let mut ends = if selection.is_empty() {
        vec![(selection.head, "¦")]
    } else {
        vec![(selection.anchor, "‹"), (selection.head, "›")]
    };
    ends.sort_by_key(|(position, _)| std::cmp::Reverse(*position));
    for (position, marker) in ends {
        shown = with_marker(&shown, position, marker);
    }
    nodes(shown.nodes())
}

/// The marker goes between the words, so it has none of their marks.
fn with_marker(document: &RichDocument, position: usize, marker: &str) -> RichDocument {
    let block = document
        .block_at(position)
        .filter(|block| block.start <= position)
        .expect("the caret stands in words");
    let element = block.node.as_element().unwrap();
    let (mut words, after) =
        transaction::split_fragments(&code_block::words(element), position - block.start);
    words.push(model::InlineFragment {
        content: RunContent::Text(marker.into()),
        wrappers: Vec::new(),
    });
    words.extend(after);
    document
        .replace_node(&block.path, vec![code_block::holding(element, &words)])
        .unwrap()
}

fn nodes(nodes: &[Node]) -> String {
    nodes
        .iter()
        .filter(|node| {
            let row = |node: &Element| node.kind == NodeKind::TableRow;
            node.projection_len() > 0 || node.as_element().is_some_and(row)
        })
        .map(node)
        .collect::<Vec<_>>()
        .join(" ")
}

fn node(node: &Node) -> String {
    let element = node.as_element().expect("blocks only");
    let code = element.kind == NodeKind::CodeBlock;
    let words = || {
        let text = model::inline_fragments(&element.children)
            .iter()
            .map(|fragment| {
                let own = match &fragment.content {
                    RunContent::Text(text) => text.to_string(),
                    RunContent::HardBreak => "{hardBreak}".into(),
                    RunContent::Object(node) => match node.as_element().map(|own| &own.kind) {
                        Some(NodeKind::Math(_)) => "{inlineMath}".into(),
                        Some(NodeKind::Note(_)) => "{endnote}".into(),
                        // The frame of code without words.
                        Some(kind) if !kind.is_atom() => String::new(),
                        _ => "{object}".into(),
                    },
                    RunContent::Comment(_) => String::new(),
                };
                let mut marks: Vec<_> = fragment
                    .marks()
                    .iter()
                    .map(|mark| match mark {
                        Mark::Bold => "b".to_string(),
                        Mark::Italic => "i".into(),
                        Mark::Code => "c".into(),
                        Mark::Strike => "s".into(),
                        Mark::Highlight(color) if color.is_empty() => "h".into(),
                        Mark::Link { href } => format!("link({href})"),
                        Mark::Color(_) | Mark::FontFamily(_) | Mark::FontSize(_) => {
                            "textStyle".into()
                        }
                        other => format!("{other:?}").to_lowercase(),
                    })
                    .collect();
                if code && !own.is_empty() {
                    // The frame every word of a code block sits in is no mark.
                    let framed = marks.iter().position(|mark| mark == "c");
                    match framed {
                        Some(frame) => drop(marks.remove(frame)),
                        None => marks.push("outside code".into()),
                    }
                }
                marks.sort();
                marks.dedup();
                if marks.is_empty() {
                    own
                } else {
                    format!("[{}:{own}]", marks.join("+"))
                }
            })
            .collect::<String>();
        serde_json::to_string(&text).unwrap()
    };
    let align = element
        .shell
        .style("text-align")
        .map(|value| format!("@{value}"))
        .unwrap_or_default();
    let inner = || nodes(&element.children);
    match element.kind {
        NodeKind::Paragraph => format!(
            "p{}{align}{}",
            element
                .shell
                .attr("data-indent")
                .map(|level| format!("+{level}"))
                .unwrap_or_default(),
            words()
        ),
        NodeKind::Heading(level) => format!("h{level}{align}{}", words()),
        NodeKind::CodeBlock => format!("pre{}", words()),
        NodeKind::List(ListKind::Bullet) => format!("ul({})", inner()),
        NodeKind::List(ListKind::Ordered) => format!("ol({})", inner()),
        NodeKind::List(ListKind::Task) => format!("tasks({})", inner()),
        NodeKind::ListItem { task } => {
            let state = match (task, element.shell.attr("data-checked")) {
                (false, _) => "",
                (true, Some("true")) => "[x]",
                (true, _) => "[ ]",
            };
            format!("li{state}({})", inner())
        }
        NodeKind::BlockQuote => format!("quote({})", inner()),
        NodeKind::Table => format!("table{}({})", table_details(element), inner()),
        NodeKind::TableSection => inner(),
        NodeKind::TableRow => format!("row({})", inner()),
        NodeKind::TableCell { .. } if DETAILED.get() => {
            format!(
                "{}{}({})",
                element.shell.tag,
                cell_details(&element.shell),
                inner()
            )
        }
        NodeKind::TableCell { .. } => format!("cell({})", inner()),
        NodeKind::HorizontalRule => "hr".into(),
        NodeKind::Image => "image()".into(),
        NodeKind::Math(_) => "blockMath()".into(),
        NodeKind::Mermaid => "mermaidDiagram()".into(),
        NodeKind::PageBreak => "pageBreak()".into(),
        _ => format!("{}({})", element.shell.tag, inner()),
    }
}

fn act(editor: &mut RichEditor, action: &str) -> Result<CommandOutcome, EditorError> {
    editor.execute(match action {
        "enter" => Command::SplitBlock,
        "backspace" => Command::DeleteBackward,
        "delete" => Command::DeleteForward,
        "tab" => Command::Indent,
        "shift-tab" => Command::Outdent,
        "type" => Command::InsertText("X".into()),
        "bullets" => Command::ToggleList(ListKind::Bullet),
        "numbers" => Command::ToggleList(ListKind::Ordered),
        "tasks" => Command::ToggleList(ListKind::Task),
        "quote" => Command::ToggleBlockQuote,
        "heading" => Command::ToggleHeading(2),
        "code" => Command::ToggleCodeBlock,
        "bold" => Command::ToggleMark(Mark::Bold),
        "inline-code" => Command::ToggleMark(Mark::Code),
        "clear" => Command::ClearFormatting,
        other => panic!("unknown action {other}"),
    })
}

/// Where the native answer is meant to differ, with the reason.
fn native_answer(name: &str) -> Option<&'static str> {
    match name {
        // The web leaves a second empty paragraph behind a cleared manuscript.
        "deleting everything" => Some(r#"p"¦""#),
        // The web selects the whole table on this press and a second one
        // deletes it. Here the table's own command does that.
        "backspace after a table with text" => {
            Some(r#"table(row(cell(p"one") cell(p"two"))) p"¦three" p"end""#)
        }
        // The web leaves a bare new line, which its own saved HTML then loses.
        "delete from words into code" => Some(r#"p"o¦ree{hardBreak}four" p"end""#),
        "delete before a table" => Some(r#"p"one¦" table(row(cell(p"a") cell(p"b"))) p"end""#),
        _ => None,
    }
}

#[test]
fn enter_backspace_tab_and_block_commands_answer_as_the_web_editor_does() {
    let cases: Vec<Case> = serde_json::from_str(WEB).unwrap();
    assert!(cases.len() > 140);
    let mut wrong = Vec::new();
    for case in &cases {
        let mut editor = marked(&case.before);
        editor.keep_last_paragraph();
        let before = editor.document().clone();
        let selection = editor.selection();
        let expected = native_answer(&case.name).map_or_else(
            || {
                case.after
                    .trim_end_matches(" unchanged")
                    .replace(" selected:horizontalRule", " selected")
            },
            str::to_string,
        );
        let answer = match act(&mut editor, &case.action) {
            Ok(_) => outline(&editor),
            Err(error) => format!("error: {error}"),
        };
        if answer != expected {
            wrong.push(format!(
                "{} [{}]\n  from   {}\n  web    {expected}\n  native {answer}",
                case.name, case.action, case.before
            ));
            continue;
        }
        if editor.can_undo() {
            editor.undo();
            assert_eq!(editor.document(), &before, "undo after {}", case.name);
            assert_eq!(editor.selection(), selection, "undo after {}", case.name);
        }
    }
    assert!(
        wrong.is_empty(),
        "{} of {} differ:\n{}",
        wrong.len(),
        cases.len(),
        wrong.join("\n")
    );
}
