//! Pasting: copied content, or plain text, in the place of the selection.
//!
//! `fixtures/editor/paste-web-reference.json` records what the web editor makes
//! of every kind of copy in every kind of place, and `paste_tests.rs` replays
//! it here.

use super::{
    BlockObject, EditDelta, EditorError, ElementShell, Mark, Node, NodeKind, RichDocument,
    RichFragment, RunContent, Selection,
    code_block::words,
    fit::{After, Kind, Page, Part, Slice},
    input_rules, links,
    model::InlineFragment,
    structure,
    transaction::{mark_range, replace_text, wrappers_at},
};

pub(super) struct Pasted {
    pub(super) document: RichDocument,
    pub(super) selection: Selection,
    pub(super) delta: Option<EditDelta>,
}

/// Put copied content in the place of the selection. `None` when there is
/// nothing to put there.
pub(super) fn fragment(
    document: &RichDocument,
    selection: Selection,
    copied: &RichFragment,
) -> Result<Option<Pasted>, EditorError> {
    if let Some(linked) = link_over(document, selection, &copied.words()) {
        return Ok(Some(linked));
    }
    put(document, selection, copied.is_foreign(), |page| {
        copied.slice_for(&page.place())
    })
}

/// Put objects at the caret or in the place of the selection.
pub(super) fn objects(
    document: &RichDocument,
    selection: Selection,
    objects: &[BlockObject],
) -> Result<(RichDocument, Selection), EditorError> {
    let nodes = objects
        .iter()
        .map(BlockObject::node)
        .collect::<Result<Vec<Node>, _>>()?;
    let refused = || EditorError::UnsupportedStructure("This has no place here");
    let parts: Vec<_> = nodes
        .iter()
        .filter_map(|node| Part::block(node, Kind::Doc))
        .collect();
    let (document, selection) = whole_cells(document, selection)?;
    let mut page = Page::open(&document, selection.range());
    let after = match objects {
        [BlockObject::HorizontalRule] => {
            if is_object(&document, selection) {
                // A rule goes behind a chosen object, not in its place.
                page.from = page.to;
            }
            After::Behind
        }
        [BlockObject::PageBreak] => After::Alone,
        [BlockObject::Table { .. }] => After::Within,
        _ => After::Beside,
    };
    let (document, selection, _) = page.insert(parts, after).ok_or_else(refused)?;
    Ok((document, selection))
}

/// Put an equation or a note in a line of words. It takes none of their marks.
pub(super) fn in_line(
    document: &RichDocument,
    selection: Selection,
    object: Node,
) -> Result<(RichDocument, Selection, EditDelta), EditorError> {
    let part = Part::leaf(InlineFragment {
        content: RunContent::Object(object),
        wrappers: Vec::new(),
    });
    let (document, selection) = whole_cells(document, selection)?;
    let (document, selection, (inserted_utf16, deleted_utf16)) =
        Page::open(&document, selection.range())
            .insert(vec![part], After::Beside)
            .ok_or(EditorError::MissingTextBlock)?;
    let delta = EditDelta {
        inserted_utf16,
        deleted_utf16,
    };
    Ok((document, selection, delta))
}

/// A selection that ends inside a table cannot take the table's half: the words
/// go first, and the table stays.
fn whole_cells(
    document: &RichDocument,
    selection: Selection,
) -> Result<(RichDocument, Selection), EditorError> {
    let range = selection.range();
    if !is_object(document, selection) && structure::divides_table(document, &range) {
        return replace_text(document, range, "", None);
    }
    Ok((document.clone(), selection))
}

fn is_object(document: &RichDocument, selection: Selection) -> bool {
    let range = selection.range();
    document
        .blocks_in_range(range.clone())
        .iter()
        .any(|block| block.kind.is_atom() && block.range == range)
}

/// Put plain text in the place of the selection: a paragraph for every line,
/// or the text itself in code.
pub(super) fn text(
    document: &RichDocument,
    selection: Selection,
    text: &str,
) -> Result<Option<Pasted>, EditorError> {
    let text = text.replace("\r\n", "\n").replace('\r', "\n");
    let block = document.block_at(selection.range().start);
    let element = block.as_ref().and_then(|block| block.node.as_element());
    if element.is_some_and(|element| element.kind == NodeKind::CodeBlock) {
        return put(document, selection, false, |_| {
            Slice::new(vec![Part::words(&text, Vec::new())], 0, 0)
        });
    }
    if let Some(linked) = link_over(document, selection, &text) {
        return Ok(Some(linked));
    }
    // The words continue the ones before them.
    let marks = block
        .as_ref()
        .zip(element)
        .map(|(block, element)| {
            let offset = selection.range().start - block.start.min(selection.range().start);
            wrappers_at(&words(element), offset, false, None)
        })
        .unwrap_or_default();
    let mut lines: Vec<&str> = text.split('\n').collect();
    let last = lines.len() - 1;
    let mut index = 0;
    // Several line ends in a row are one.
    lines.retain(|line| {
        index += 1;
        !line.is_empty() || index == 1 || index == last + 1
    });
    put(document, selection, true, |_| {
        let content = lines
            .iter()
            .map(|line| {
                let words = if line.is_empty() {
                    Vec::new()
                } else {
                    vec![Part::words(line, marks.clone())]
                };
                Part::new(Kind::Paragraph, ElementShell::html("p"), words)
            })
            .collect();
        Slice::new(content, 1, 1)
    })
}

/// An address pasted over chosen words becomes their link.
fn link_over(document: &RichDocument, selection: Selection, text: &str) -> Option<Pasted> {
    let range = selection.range();
    let in_words = !range.is_empty()
        && document
            .blocks_in_range(range.clone())
            .iter()
            .all(|block| block.kind != NodeKind::CodeBlock && !block.kind.is_atom());
    let href = links::whole_address(text).filter(|_| in_words)?;
    Some(Pasted {
        document: mark_range(document, &range, Mark::Link { href }),
        selection,
        delta: Some(EditDelta::default()),
    })
}

fn put(
    document: &RichDocument,
    selection: Selection,
    foreign: bool,
    slice: impl FnOnce(&Page) -> Slice,
) -> Result<Option<Pasted>, EditorError> {
    let (mut document, selection) = whole_cells(document, selection)?;
    let range = selection.range();
    let page = Page::open(&document, range.clone());
    let slice = slice(&page);
    if slice.size() == 0 {
        if range.is_empty() {
            return Ok(None);
        }
        let (document, selection) = replace_text(&document, range, "", None)?;
        return Ok(Some(Pasted {
            document,
            selection,
            delta: None,
        }));
    }
    let Some((pasted, mut selection, (inserted_utf16, deleted_utf16))) = page.paste(&slice) else {
        return Err(EditorError::UnsupportedStructure(
            "The clipboard's content has no place here",
        ));
    };
    document = pasted;
    let mut delta = EditDelta {
        inserted_utf16,
        deleted_utf16,
    };
    if foreign && selection.is_empty() {
        let range = range.start.min(selection.head)..selection.head;
        if let Some(read) = input_rules::read_signs(&document, range.clone()) {
            document = read.document;
            selection = Selection::caret(read.end);
            delta = delta.with(read.delta);
        }
        let range = range.start..selection.head;
        document = links::link_addresses(&document, range).unwrap_or(document);
    }
    Ok(Some(Pasted {
        document,
        selection,
        delta: Some(delta),
    }))
}
