//! Every case of `fixtures/editor/cells-web-reference.json`: what the web
//! editor's table tools and keys make of a table, and what this editor does.

use std::collections::BTreeMap;

use serde::Deserialize;
use serde_json::Value;

use super::{
    structure_tests::{marked, outline_in_detail},
    table_format::{
        CellBorder, CellChange, CellFormat, CellPlace, CellPreset, TableAlign, TableStyle,
        TableWidth,
    },
    *,
};

const WEB: &str = include_str!("../../fixtures/editor/cells-web-reference.json");

#[derive(Deserialize)]
struct Page {
    page: String,
    available: Vec<String>,
    format: Value,
    actions: BTreeMap<String, Answer>,
}

#[derive(Deserialize)]
struct Answer {
    after: String,
    html: Option<String>,
}

fn pages() -> Vec<Page> {
    serde_json::from_str(WEB).unwrap()
}

fn structural(action: &str) -> Option<TableCommand> {
    Some(match action {
        "addRowBefore" => TableCommand::AddRowBefore,
        "addRowAfter" => TableCommand::AddRowAfter,
        "deleteRow" => TableCommand::DeleteRow,
        "toggleHeaderRow" => TableCommand::ToggleHeaderRow,
        "addColumnBefore" => TableCommand::AddColumnBefore,
        "addColumnAfter" => TableCommand::AddColumnAfter,
        "deleteColumn" => TableCommand::DeleteColumn,
        "toggleHeaderColumn" => TableCommand::ToggleHeaderColumn,
        "mergeCells" => TableCommand::MergeCells,
        "splitCell" => TableCommand::SplitCell,
        "distributeColumns" => TableCommand::DistributeColumns { width: Some(600) },
        "deleteTable" => TableCommand::DeleteTable,
        _ => return None,
    })
}

fn command(action: &str) -> Option<Command> {
    if let Some(command) = structural(action) {
        return Some(Command::Table(command));
    }
    let (first, rest) = action.split_once(' ').unwrap_or((action, ""));
    let table = |command| Some(Command::Table(command));
    let cells = |change| Some(Command::Table(TableCommand::Cells(change)));
    match first {
        "width" => table(TableCommand::Width(TableWidth::parse(rest))),
        "alignment" => table(TableCommand::Align(TableAlign::named(rest).unwrap())),
        "style" => table(TableCommand::Style(TableStyle::named(rest))),
        "caption" => table(TableCommand::Caption(Some(rest.to_owned()))),
        "cell" => {
            let words: Vec<_> = rest.split(' ').collect();
            match words.as_slice() {
                ["background"] => cells(CellChange::Background(None)),
                ["background", color] => cells(CellChange::Background(Some((*color).to_owned()))),
                ["horizontal", align] => cells(CellChange::Align(TableAlign::named(align))),
                ["vertical"] => cells(CellChange::Place(None)),
                ["vertical", place] => cells(CellChange::Place(CellPlace::named(place))),
                ["border", "style"] => cells(CellChange::Border(None)),
                ["border", "style", style] => cells(CellChange::Border(CellBorder::named(style))),
                ["border", "width"] => cells(CellChange::BorderWidth(None)),
                ["border", "width", width] => {
                    cells(CellChange::BorderWidth(Some(width.parse().unwrap())))
                }
                ["border", "color"] => cells(CellChange::BorderColor(None)),
                ["border", "color", color] => {
                    cells(CellChange::BorderColor(Some((*color).to_owned())))
                }
                ["preset", preset] => cells(CellChange::Preset(CellPreset::named(preset).unwrap())),
                ["clear"] => cells(CellChange::Clear),
                other => panic!("unknown cell format {other:?}"),
            }
        }
        // Keys that need the page are replayed in the view's own tests.
        "left" | "right" | "up" | "down" => None,
        "tab" => Some(Command::Tab { back: false }),
        "shift-tab" => Some(Command::Tab { back: true }),
        "enter" => Some(Command::SplitBlock),
        "backspace" => Some(Command::DeleteBackward),
        "delete" => Some(Command::DeleteForward),
        "type" => Some(Command::InsertText("X".into())),
        "bold" => Some(Command::ToggleMark(Mark::Bold)),
        "heading" => Some(Command::ToggleHeading(2)),
        "bullets" => Some(Command::ToggleList(ListKind::Bullet)),
        "quote" => Some(Command::ToggleBlockQuote),
        "align" => Some(Command::SetAlignment(Alignment::Center)),
        "indent" => Some(Command::Indent),
        other => panic!("unknown action {other}"),
    }
}

/// Where the native answer is meant to differ, with the reason.
fn native_answer(page: &str, action: &str) -> Option<&'static str> {
    match action {
        // The web moves the caret on to the next paragraph. Here it stays
        // where the table was.
        "deleteTable" if page.starts_with("<blockquote>") => Some("quote(p\"¦\") p\"end\""),
        _ => None,
    }
}

/// Cases with no answer to compare.
fn is_left_out(page: &str, action: &str, editor: &RichEditor) -> bool {
    let chosen = !editor
        .document()
        .chosen_cells(&editor.selection().range())
        .is_empty();
    match action {
        // A single letter is deleted by the browser, not by the web editor,
        // so the recording shows it still there.
        "backspace" | "delete" => {
            let letter = |mark: &str| page.split_once(mark).is_some();
            let caret = editor.selection().is_empty();
            caret
                && if action == "backspace" {
                    !letter(">¦")
                } else {
                    !letter("¦<")
                }
        }
        // The web changes one of the chosen cells, native all of them:
        // `chosen_cells_take_lists_quotes_and_indents_together`.
        "bullets" | "quote" | "indent" => chosen,
        _ => false,
    }
}

/// A saved page with its attributes and styles in one order, and colours
/// written one way.
fn canonical(html: &str) -> String {
    fn colour(value: &str) -> String {
        let Some((before, rest)) = value.split_once("rgb(") else {
            return value.to_owned();
        };
        let (numbers, after) = rest.split_once(')').unwrap();
        let numbers: Vec<u8> = numbers
            .split(',')
            .map(|number| number.trim().parse().unwrap())
            .collect();
        format!(
            "{before}#{:02x}{:02x}{:02x}{after}",
            numbers[0], numbers[1], numbers[2]
        )
    }
    fn write(node: &Node, output: &mut String) {
        let Some(element) = node.as_element() else {
            output.push_str(node.as_text().unwrap_or_default());
            return;
        };
        let mut shell = element.shell.clone();
        if matches!(element.kind, NodeKind::TableCell { .. }) {
            // The web writes the style of every cell anew on each save, native
            // only that of the cells it changed.
            CellFormat::of(&shell).write(&mut shell);
        }
        let mut attributes: Vec<_> = shell
            .attributes
            .iter()
            .map(|attribute| {
                let name = attribute.name.clone();
                let value = if name == "style" {
                    let mut styles: Vec<_> = attribute
                        .value
                        .split(';')
                        .map(|style| colour(style.trim()).replace(": 0px", ": 0"))
                        // The recorder's own style sheet drops this one.
                        .filter(|style| !style.is_empty() && style != "border-style: none")
                        .collect();
                    styles.sort();
                    styles.join("; ")
                } else {
                    attribute.value.clone()
                };
                (name, value)
            })
            // One column and one row need not be said.
            .filter(|(name, value)| !matches!(name.as_str(), "colspan" | "rowspan") || value != "1")
            .collect();
        attributes.sort();
        output.push_str(&format!("\n<{}", shell.tag));
        for (name, value) in attributes {
            output.push_str(&format!(" {name}=\"{value}\""));
        }
        output.push('>');
        for child in &element.children {
            write(child, output);
        }
        output.push_str(&format!("</{}>", shell.tag));
    }
    let document = RichDocument::from_html(html).unwrap();
    let mut output = String::new();
    for node in document.nodes() {
        write(node, &mut output);
    }
    output
}

#[test]
fn the_table_tools_and_keys_answer_as_the_web_editors_do() {
    let (mut wrong, mut tried, mut saved) = (Vec::new(), 0, 0);
    for page in pages() {
        for (action, web) in &page.actions {
            let Some(command) = command(action) else {
                continue;
            };
            let mut editor = marked(&page.page);
            editor.keep_last_paragraph();
            if is_left_out(&page.page, action, &editor) {
                continue;
            }
            tried += 1;
            let before = (editor.document().clone(), editor.selection());
            let refused = matches!(command, Command::Table(_));
            let native = match editor.execute(command) {
                Ok(_) => outline_in_detail(&editor),
                // The web's tools do nothing where these say why not.
                Err(EditorError::UnsupportedStructure(_)) if refused => outline_in_detail(&editor),
                Err(error) => format!("error: {error}"),
            };
            let expected = native_answer(&page.page, action).unwrap_or(&web.after);
            if native != expected {
                wrong.push(format!(
                    "[{action}] {}\n  web    {expected}\n  native {native}",
                    page.page
                ));
            } else if let Some(html) = &web.html
                && editor.document() != &before.0
            {
                saved += 1;
                let (native, web) = (canonical(&editor.document().to_html()), canonical(html));
                if native != web {
                    wrong.push(format!(
                        "[{action}] saved {}\n  web    {web}\n  native {native}",
                        page.page
                    ));
                }
            }
            if editor.can_undo() {
                editor.undo();
                assert_eq!(
                    (editor.document().clone(), editor.selection()),
                    before,
                    "undo after {action}"
                );
            }
        }
    }
    assert!(
        wrong.is_empty(),
        "{} of {tried} differ:\n{}",
        wrong.len(),
        wrong.join("\n")
    );
    assert!(tried > 1000, "{tried}");
    assert!(saved > 250, "{saved}");
}

#[test]
fn chosen_cells_take_lists_quotes_and_indents_together() {
    const PAGE: &str = "<table><tbody><tr><td><p>‹a</p></td><td><p>b</p><p>c</p></td></tr>\
                        <tr><td><p></p></td><td><p>d›</p></td></tr></tbody></table><p>end</p>";
    let bullets = Command::ToggleList(ListKind::Bullet);
    let mut editor = marked(PAGE);
    let plain = outline_in_detail(&editor);
    for (command, inside) in [
        (
            bullets.clone(),
            r#"row(td(ul(li(p"‹a"))) td(ul(li(p"b") li(p"c")))) row(td(ul(li(p""))) td(ul(li(p"d›"))))"#,
        ),
        (
            Command::ToggleBlockQuote,
            r#"row(td(quote(p"‹a")) td(quote(p"b" p"c"))) row(td(quote(p"")) td(quote(p"d›")))"#,
        ),
        (
            Command::Indent,
            r#"row(td(p+1"‹a") td(p+1"b" p+1"c")) row(td(p+1"") td(p+1"d›"))"#,
        ),
    ] {
        editor.execute(command.clone()).unwrap();
        assert_eq!(
            outline_in_detail(&editor),
            format!("table{{a=left}}({inside}) p\"end\"")
        );
        let back = match command {
            Command::Indent => Command::Outdent,
            command => command,
        };
        editor.execute(back).unwrap();
        assert_eq!(outline_in_detail(&editor), plain);
    }
    // Only cells without a list get one; the others keep theirs.
    let mut editor = marked(
        "<table><tbody><tr><td><ul><li><p>‹a</p></li></ul></td><td><p>b›</p></td></tr></tbody></table><p>end</p>",
    );
    editor.execute(bullets).unwrap();
    assert_eq!(
        outline_in_detail(&editor),
        r#"table{a=left}(row(td(ul(li(p"‹a"))) td(ul(li(p"b›"))))) p"end""#
    );
}

#[test]
fn the_table_tools_offer_what_the_web_toolbar_offers() {
    let word = |value: &Value| match value {
        Value::Null => None,
        Value::String(value) => Some(value.clone()),
        value => Some(value.to_string()),
    };
    let named = |value: Option<Option<String>>| match value {
        None => Some("mixed".to_owned()),
        Some(value) => value,
    };
    for page in pages() {
        let editor = marked(&page.page);
        let state = editor.document().table_at(editor.selection()).unwrap();
        let offered = |name: &str| page.available.iter().any(|own| own == name);
        assert_eq!(state.merge, offered("mergeCells"), "merge {}", page.page);
        assert_eq!(state.split, offered("splitCell"), "split {}", page.page);
        assert_eq!(state.columns > 1, offered("distributeColumns"));
        let own = state.cells;
        let text = |value: &str| value.to_owned();
        for (name, native) in [
            ("backgroundColor", named(own.background)),
            (
                "horizontalAlignment",
                named(own.align.map(|align| align.map(|align| text(align.name())))),
            ),
            (
                "verticalAlignment",
                named(own.place.map(|place| place.map(|place| text(place.name())))),
            ),
            ("borderColor", named(own.border_color)),
            (
                "borderStyle",
                named(
                    own.border
                        .map(|border| border.map(|border| text(border.name()))),
                ),
            ),
            (
                "borderWidth",
                named(
                    own.border_width
                        .map(|width| width.map(|width| width.to_string())),
                ),
            ),
            (
                "stylePreset",
                named(
                    own.preset
                        .map(|preset| preset.map(|preset| text(preset.name()))),
                ),
            ),
        ] {
            assert_eq!(native, word(&page.format[name]), "{name} of {}", page.page);
        }
        assert_eq!(page.format["cellCount"], own.cells);
    }
}

#[test]
fn a_foreign_table_keeps_the_formats_a_manuscript_can_hold() {
    let shell = |html: &str| {
        let document = RichDocument::from_html(html).unwrap();
        let mut path = Vec::new();
        let mut node = document.nodes()[0].clone();
        while !matches!(node.as_element().unwrap().kind, NodeKind::TableCell { .. }) {
            path.push(0);
            let next = node.as_element().unwrap().children[0].clone();
            node = next;
        }
        node.as_element().unwrap().shell.clone()
    };
    let format = CellFormat::of(&shell(
        "<table><tbody><tr><td bgcolor=\"#F00\" align=\"right\" valign=\"top\" \
         style=\"border-color: rgb(1, 2, 3); border-style: dashed; border-width: 40px\">a</td></tr></tbody></table>",
    ));
    assert_eq!(format.background.as_deref(), Some("#ff0000"));
    assert_eq!(format.align, Some(TableAlign::Right));
    assert_eq!(format.place, Some(CellPlace::Top));
    assert_eq!(format.border_color.as_deref(), Some("#010203"));
    assert_eq!(format.border, Some(CellBorder::Dashed));
    assert_eq!(format.border_width, Some(12));
}

#[test]
fn table_widths_read_as_the_web_editor_reads_them() {
    for (written, width) in [
        ("auto", Some("auto")),
        (" 50 % ", Some("50%")),
        ("33.333%", Some("33.33%")),
        ("4%", Some("10%")),
        ("300%", Some("100%")),
        ("-5%", Some("10%")),
        ("100px", Some("120px")),
        ("480.6PX", Some("481px")),
        ("9000px", Some("2400px")),
        ("12em", None),
        (".5%", None),
        ("5.%", None),
        ("", None),
    ] {
        assert_eq!(
            TableWidth::parse(written).map(|width| width.to_string()),
            width.map(str::to_owned),
            "{written}"
        );
    }
}
