//! Several replacements in one transaction: replace-all, and any other edit
//! whose places were found before the first of them was applied. Either every
//! range is replaced or none is, and the whole set is one undo step.
use std::ops::Range;

use super::{
    EditDelta, EditorError, Node, NodeKind, RichDocument, RunContent, Selection, TextOffset,
    model::{InlineFragment, inline_fragments, nodes_from_fragments},
    transaction::split_fragments,
};

/// Ranges are in document order, do not overlap, and each stays inside one
/// text block. The new words keep the marks of the first word they replace.
pub(super) fn apply(
    document: &RichDocument,
    selection: Selection,
    edits: &[(Range<TextOffset>, String)],
) -> Result<(RichDocument, Selection, EditDelta), EditorError> {
    if edits
        .windows(2)
        .any(|pair| pair[0].0.end > pair[1].0.start || pair[0].0.start > pair[0].0.end)
    {
        return Err(EditorError::UnsupportedStructure(
            "Replacements must be in order and must not overlap",
        ));
    }
    let mut pass = Pass {
        edits,
        applied: 0,
        delta: EditDelta::default(),
    };
    let nodes = pass.visit(document.nodes(), 0)?;
    if pass.applied != edits.len() {
        return Err(EditorError::UnsupportedStructure(
            "A replacement must stay inside one paragraph",
        ));
    }
    Ok((
        RichDocument::new(nodes),
        map_selection(selection, edits),
        pass.delta,
    ))
}

struct Pass<'a> {
    edits: &'a [(Range<TextOffset>, String)],
    applied: usize,
    delta: EditDelta,
}

impl Pass<'_> {
    fn visit(&mut self, nodes: &[Node], start: usize) -> Result<Vec<Node>, EditorError> {
        let mut cursor = start;
        nodes
            .iter()
            .map(|node| {
                let end = cursor + node.projection_len();
                let first = self
                    .edits
                    .partition_point(|(range, _)| range.start < cursor);
                let last = self.edits.partition_point(|(range, _)| range.start < end);
                let block_start = cursor;
                cursor = end;
                let Some(element) = node.as_element().filter(|element| {
                    first < last && !element.kind.is_atom() && element.kind != NodeKind::NonContent
                }) else {
                    return Ok(node.clone());
                };
                let children = if element.is_text_block {
                    self.replace_in_block(&element.children, block_start, end - 1, first..last)?
                } else {
                    self.visit(&element.children, block_start)?
                };
                Ok(Node::element(element.shell.clone(), children))
            })
            .collect()
    }

    fn replace_in_block(
        &mut self,
        children: &[Node],
        start: usize,
        end: usize,
        edits: Range<usize>,
    ) -> Result<Vec<Node>, EditorError> {
        let mut fragments = inline_fragments(children);
        // Later passages first: an earlier edit then keeps its own offsets.
        for (range, text) in self.edits[edits].iter().rev() {
            if range.end > end {
                return Err(EditorError::UnsupportedStructure(
                    "A replacement must stay inside one paragraph",
                ));
            }
            let (mut before, tail) = split_fragments(&fragments, range.start - start);
            let (removed, after) = split_fragments(&tail, range.len());
            let mut wrappers = None;
            let mut kept = Vec::new();
            for fragment in removed {
                match &fragment.content {
                    RunContent::Text(old) => {
                        self.delta.deleted_utf16 += old.encode_utf16().count();
                        wrappers.get_or_insert(fragment.wrappers);
                    }
                    // A zero-length anchor or comment is not part of the words.
                    _ if fragment.len() == 0 => kept.push(fragment),
                    _ => {
                        return Err(EditorError::UnsupportedStructure(
                            "A replacement cannot remove a note, an equation or another object",
                        ));
                    }
                }
            }
            // A single-line field cannot hold a line break, and a paragraph's
            // text must not gain one from anywhere else.
            let text = text.replace("\r\n", " ").replace(['\r', '\n'], " ");
            if !text.is_empty() {
                self.delta.inserted_utf16 += text.encode_utf16().count();
                before.push(InlineFragment {
                    content: RunContent::Text(text.into()),
                    wrappers: wrappers.unwrap_or_default(),
                });
            }
            before.extend(kept);
            before.extend(after);
            fragments = before;
            self.applied += 1;
        }
        Ok(nodes_from_fragments(&fragments))
    }
}

/// ProseMirror's step map: a position at the start of a replaced passage stays
/// there, one inside or at its end moves to the end of the new words. When the
/// selection ends exactly on a replacement it collapses, so the next search
/// carries on from there.
fn map_selection(selection: Selection, edits: &[(Range<TextOffset>, String)]) -> Selection {
    let map = |position: usize| {
        let mut added = 0;
        let mut removed = 0;
        for (range, text) in edits {
            if range.start >= position && !(range.is_empty() && range.start == position) {
                break;
            }
            let length = text.chars().count();
            if position <= range.end {
                return range.start + added - removed + length;
            }
            added += length;
            removed += range.len();
        }
        position + added - removed
    };
    let mapped = Selection::new(map(selection.anchor), map(selection.head));
    let ends_on_an_edit = edits
        .iter()
        .any(|(range, _)| range.end == selection.range().end && !range.is_empty());
    if ends_on_an_edit {
        Selection::caret(mapped.range().end)
    } else {
        mapped
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::editor::{Command, RichEditor};

    fn editor(html: &str) -> RichEditor {
        RichEditor::new(RichDocument::from_html(html).unwrap())
    }

    fn replace(edits: &[(Range<usize>, &str)]) -> Command {
        Command::ReplaceRanges(
            edits
                .iter()
                .map(|(range, text)| (range.clone(), (*text).to_string()))
                .collect(),
        )
    }

    #[test]
    fn every_passage_changes_in_one_undo_step_and_keeps_its_first_marks() {
        let original = "<p>A <strong>quick</strong> <em>fox</em> and a quick fox</p><ul><li><p>quick</p></li></ul>";
        let mut editor = editor(original);
        let outcome = editor
            .execute(replace(&[
                (2..11, "slow bear"),
                (18..27, "owl"),
                (28..33, ""),
            ]))
            .unwrap();
        assert_eq!(
            editor.document().to_html(),
            "<p>A <strong>slow bear</strong> and a owl</p><ul><li><p></p></li></ul>"
        );
        assert_eq!(
            outcome.edit_delta,
            Some(EditDelta {
                inserted_utf16: 12,
                deleted_utf16: 23
            })
        );
        editor.undo();
        assert_eq!(editor.document().to_html(), original);
        assert!(!editor.can_undo());
        editor.redo();
        assert!(editor.document().to_html().contains("and a owl"));
    }

    #[test]
    fn a_margin_anchor_and_a_link_survive_the_words_they_hold() {
        let mut editor = editor(
            "<p>See <span data-comment-id=\"c1\">the <a href=\"https://example.com/a\">old mill</a></span> today</p>",
        );
        editor.execute(replace(&[(8..11, "new")])).unwrap();
        assert_eq!(
            editor.document().to_html(),
            "<p>See <span data-comment-id=\"c1\">the <a href=\"https://example.com/a\">new mill</a></span> today</p>"
        );
    }

    #[test]
    fn nothing_changes_when_one_passage_is_not_plain_words() {
        let original =
            "<p>One<sup data-type=\"endnote\" data-endnote-text=\"n\"></sup> two</p><p>three</p>";
        let mut editor = editor(original);
        for edits in [
            // across a note
            vec![(0..3, "1"), (3..6, "x")],
            // across a paragraph boundary
            vec![(0..3, "1"), (6..11, "x")],
            // out of order, and overlapping
            vec![(5..8, "x"), (0..3, "1")],
            vec![(0..3, "1"), (2..3, "x")],
            // past the end
            vec![(0..3, "1"), (90..92, "x")],
        ] {
            assert!(editor.execute(replace(&edits)).is_err(), "{edits:?}");
            assert_eq!(editor.document().to_html(), original);
            assert!(!editor.can_undo());
        }
    }

    #[test]
    fn the_selection_follows_the_text_it_was_on() {
        let mut editor = editor("<p>aa bb aa bb</p>");
        editor.set_selection(Selection::new(3, 5)).unwrap();
        editor
            .execute(replace(&[(0..2, "long"), (6..8, "")]))
            .unwrap();
        assert_eq!(editor.document().plain_text(), "long bb  bb");
        assert_eq!(editor.selection(), Selection::new(5, 7));

        // The selected match itself becomes a caret after the new words.
        editor.set_selection(Selection::new(0, 4)).unwrap();
        editor.execute(replace(&[(0..4, "one")])).unwrap();
        assert_eq!(editor.selection(), Selection::caret(3));
    }

    #[test]
    fn typing_over_a_selection_takes_the_marks_of_its_first_word() {
        let mut editor = editor("<p>A <strong>bold</strong> word</p>");
        editor.set_selection(Selection::new(2, 6)).unwrap();
        editor
            .execute(Command::InsertText("strong".into()))
            .unwrap();
        assert_eq!(
            editor.document().to_html(),
            "<p>A <strong>strong</strong> word</p>"
        );
        // A caret at the same place still belongs to the words before it.
        editor.set_selection(Selection::caret(2)).unwrap();
        editor.execute(Command::InsertText("x".into())).unwrap();
        assert_eq!(
            editor.document().to_html(),
            "<p>A x<strong>strong</strong> word</p>"
        );
    }
}
