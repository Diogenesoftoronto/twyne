//! List, quote and table containers as the web editor treats them: what Enter,
//! Backspace, Delete and Tab do at their edges, what stays when a selection
//! across them is replaced, and how the block commands wrap and unwrap the
//! passages they cover.
//!
//! Everything here is pure: a document goes in, the next one comes out. No
//! command reorders text, so positions outside the edited passage hold.
//! `fixtures/editor/structure-web-reference.json` records the web's own
//! answers, and `structure_tests.rs` replays every one of them.

use std::ops::Range;

use super::{
    EditorError, Element, ElementShell, ListKind, Mark, Node, NodeKind, NodePath, RichBlock,
    RichDocument, RunContent, Selection,
    code_block::{holding, suited, words},
    model::{BlockLocation, InlineFragment, inline_fragments, nodes_from_fragments},
    tables,
    transaction::{
        blocks_from_fragments, clear_paragraph_format, convert_list, list_shell,
        map_selected_blocks, preserve_wrapper_metadata, replace_children, retag_block,
        split_fragments, unwrap_with_metadata, wrappers_at,
    },
};

type Edit = (RichDocument, Selection);

/// What a deletion key does at the edge of a block.
pub(super) enum Edge {
    /// Nothing joins here: the start of the manuscript, or a table cell.
    Stay,
    Edit(Edit),
}

fn element_at<'a>(document: &'a RichDocument, path: &[usize]) -> Option<&'a Element> {
    document.node(path).and_then(Node::as_element)
}

/// `None` is the manuscript itself.
fn kind_at<'a>(document: &'a RichDocument, path: &[usize]) -> Option<&'a NodeKind> {
    if path.is_empty() {
        None
    } else {
        element_at(document, path).map(|element| &element.kind)
    }
}

fn children_at<'a>(document: &'a RichDocument, path: &[usize]) -> &'a [Node] {
    if path.is_empty() {
        document.nodes()
    } else {
        element_at(document, path).map_or(&[], |element| element.children.as_slice())
    }
}

/// Comments and page metadata take no room and never keep a container open.
fn has_content(nodes: &[Node]) -> bool {
    nodes.iter().any(|node| node.projection_len() > 0)
}

fn is_text(node: &Node) -> bool {
    node.as_element()
        .is_some_and(|element| element.is_text_block)
}

fn is_atom(node: &Node) -> bool {
    node.as_element()
        .is_some_and(|element| element.kind.is_atom())
}

fn starts_with_paragraph(nodes: &[Node]) -> bool {
    nodes
        .iter()
        .find(|node| node.projection_len() > 0)
        .and_then(Node::as_element)
        .is_some_and(|element| element.kind == NodeKind::Paragraph)
}

fn is_table_part(kind: &NodeKind) -> bool {
    matches!(
        kind,
        NodeKind::Table | NodeKind::TableSection | NodeKind::TableRow
    )
}

/// Nothing is joined or lifted across these. A cell keeps its own text, and a
/// container this editor does not know keeps what it was given.
fn isolates(kind: &NodeKind) -> bool {
    is_table_part(kind) || matches!(kind, NodeKind::TableCell { .. } | NodeKind::UnknownBlock)
}

fn same_items(left: ListKind, right: ListKind) -> bool {
    (left == ListKind::Task) == (right == ListKind::Task)
}

/// `<li>text</li>` holds its words directly. Structural edits work on the
/// paragraph the web would give it; the projection is the same either way.
fn with_paragraph(node: &Node) -> Node {
    match node.as_element() {
        Some(element)
            if element.is_text_block
                && matches!(
                    element.kind,
                    NodeKind::ListItem { .. } | NodeKind::TableCell { .. }
                ) =>
        {
            Node::element(
                element.shell.clone(),
                vec![Node::paragraph(element.children.clone())],
            )
        }
        _ => node.clone(),
    }
}

pub(super) fn paragraphs_for(document: &RichDocument, selection: Selection) -> RichDocument {
    let bare = document
        .block_at(selection.range().start)
        .is_some_and(|block| {
            block.node.as_element().is_some_and(|element| {
                matches!(
                    element.kind,
                    NodeKind::ListItem { .. } | NodeKind::TableCell { .. }
                )
            })
        });
    if selection.is_empty() && !bare {
        return document.clone();
    }
    map_selected_blocks(document, selection, |element, _| {
        with_paragraph(&Node::element(
            element.shell.clone(),
            element.children.clone(),
        ))
    })
}

/// The first and last blocks a selection touches; a caret touches its own.
fn covered(document: &RichDocument, selection: Selection) -> Option<(NodePath, NodePath)> {
    let range = selection.range();
    if range.is_empty() {
        let path = document.block_at(range.start)?.path;
        return Some((path.clone(), path));
    }
    let blocks = document.blocks_in_range(range.clone());
    let mut inside = blocks
        .into_iter()
        .filter(|block| block.range.start < range.end);
    let first = inside.next()?.path;
    let last = inside
        .next_back()
        .map_or_else(|| first.clone(), |last| last.path);
    Some((first, last))
}

/// The blocks a replacement touches. An object that only starts where the
/// range ends is outside it.
fn touched(document: &RichDocument, range: &Range<usize>) -> Vec<RichBlock> {
    let mut blocks = document.blocks_in_range(range.clone());
    if blocks
        .last()
        .is_some_and(|block| block.kind.is_atom() && block.range.start >= range.end)
    {
        blocks.pop();
    }
    blocks
}

/// Whether a range starts at an object or reaches into another block, so that
/// replacing it changes more than one paragraph's words.
pub(super) fn parted(document: &RichDocument, range: &Range<usize>) -> bool {
    if range.is_empty() {
        return false;
    }
    let first = document.block_at(range.start);
    let last = document.block_at(range.end);
    first.is_none_or(|first| {
        first.start > range.start || last.is_none_or(|last| last.path != first.path)
    })
}

/// Whether a range begins or ends inside a table that holds only a part of it.
pub(super) fn divides_table(document: &RichDocument, range: &Range<usize>) -> bool {
    if range.is_empty() {
        return false;
    }
    let cell = |position| {
        let path = document.block_at(position)?.path;
        (1..path.len()).rev().find_map(|depth| {
            document
                .node(&path[..depth])?
                .as_element()
                .is_some_and(|element| matches!(element.kind, NodeKind::TableCell { .. }))
                .then(|| path[..depth].to_vec())
        })
    };
    cell(range.start) != cell(range.end)
}

/// The closest container of both blocks, and the children they lie in.
fn common(first: &[usize], last: &[usize]) -> (usize, Range<usize>) {
    let depth = first
        .iter()
        .zip(last)
        .take_while(|(left, right)| left == right)
        .count()
        .min(first.len() - 1)
        .min(last.len() - 1);
    (depth, first[depth]..last[depth] + 1)
}

/// The closest container of `kind` holding the whole selection.
fn enclosing(
    document: &RichDocument,
    selection: Selection,
    matches: impl Fn(&NodeKind) -> bool,
) -> Option<(NodePath, Range<usize>)> {
    let (first, last) = covered(document, selection)?;
    let (depth, _) = common(&first, &last);
    for depth in (1..=depth).rev() {
        let kind = kind_at(document, &first[..depth])?;
        if matches(kind) {
            return Some((first[..depth].to_vec(), first[depth]..last[depth] + 1));
        }
        if isolates(kind) {
            return None;
        }
    }
    None
}

/// The closest container above `parent` that can hold blocks taken out of it.
fn holder_above(document: &RichDocument, parent: &[usize]) -> Option<usize> {
    for depth in (0..parent.len()).rev() {
        if isolates(kind_at(document, &parent[..=depth])?) {
            return None;
        }
        match kind_at(document, &parent[..depth]) {
            None
            | Some(
                NodeKind::BlockQuote
                | NodeKind::TableCell { .. }
                | NodeKind::UnknownBlock
                | NodeKind::ListItem { .. },
            ) => return Some(depth),
            _ => {}
        }
    }
    None
}

/// Take some of `parent`'s children out to the container `depth` levels down
/// from the manuscript, dividing every container in between around them.
fn lift_range(
    document: &RichDocument,
    parent: &[usize],
    range: Range<usize>,
    depth: usize,
) -> Option<RichDocument> {
    let wrap = |container: &Element, nodes: Vec<Node>| {
        if has_content(&nodes) {
            vec![Node::element(container.shell.clone(), nodes)]
        } else {
            Vec::new()
        }
    };
    let children = children_at(document, parent);
    let mut before = children[..range.start].to_vec();
    let mut lifted = children[range.clone()].to_vec();
    let mut after = children[range.end..].to_vec();
    for level in (depth + 1..=parent.len()).rev() {
        let container = element_at(document, &parent[..level])?;
        if matches!(container.kind, NodeKind::ListItem { .. })
            && has_content(&after)
            && !starts_with_paragraph(&after)
        {
            // A nested list whose item left has no words to hang from.
            lifted.append(&mut after);
        }
        let mut head = children_at(document, &parent[..level - 1])[..parent[level - 1]].to_vec();
        head.extend(wrap(container, before));
        before = head;
        after = wrap(container, after);
        after.extend(
            children_at(document, &parent[..level - 1])[parent[level - 1] + 1..]
                .iter()
                .cloned(),
        );
    }
    before.append(&mut lifted);
    before.append(&mut after);
    replace_children(document, &parent[..depth], before).ok()
}

fn element(shell: &ElementShell, children: Vec<Node>) -> Node {
    Node::element(shell.clone(), children)
}

fn unchecked(shell: &ElementShell) -> ElementShell {
    let mut shell = shell.clone();
    if shell.kind() == (NodeKind::ListItem { task: true }) {
        shell.set_attr("data-checked", "false");
    }
    shell
}

/// Take items out of their list: one level up when the list is nested, else
/// out of the list altogether.
fn lift_items(
    document: &RichDocument,
    list_path: &[usize],
    items: Range<usize>,
) -> Option<RichDocument> {
    let list = element_at(document, list_path)?;
    let NodeKind::List(kind) = list.kind else {
        return None;
    };
    let before = list.children[..items.start].to_vec();
    let mut lifted: Vec<_> = list.children[items.clone()]
        .iter()
        .map(with_paragraph)
        .collect();
    let after = list.children[items.end..].to_vec();
    let (&nested, outer_path) = list_path.split_last()?;
    let outer = element_at(document, outer_path).filter(|outer| {
        outer.kind
            == (NodeKind::ListItem {
                task: kind == ListKind::Task,
            })
    });
    if let Some(outer) = outer {
        if has_content(&after) {
            // The items below stay below: they hang from the last one lifted.
            let item = lifted.last()?.as_element()?;
            let mut children = item.children.clone();
            match children.last().and_then(Node::as_element) {
                Some(own) if own.kind == list.kind => {
                    let mut joined = own.children.clone();
                    joined.extend(after);
                    let joined = element(&own.shell, joined);
                    *children.last_mut()? = joined;
                }
                _ => children.push(element(&list.shell, after)),
            }
            let item = element(&item.shell, children);
            *lifted.last_mut()? = item;
        }
        let mut head = outer.children[..nested].to_vec();
        if has_content(&before) {
            head.push(element(&list.shell, before));
        }
        let tail = outer.children[nested + 1..].to_vec();
        if has_content(&tail) {
            if starts_with_paragraph(&tail) {
                lifted.push(element(&unchecked(&outer.shell), tail));
            } else {
                let item = lifted.last()?.as_element()?;
                let mut children = item.children.clone();
                children.extend(tail);
                let item = element(&item.shell, children);
                *lifted.last_mut()? = item;
            }
        }
        let mut nodes = vec![element(&outer.shell, head)];
        nodes.append(&mut lifted);
        return document.replace_node(outer_path, nodes);
    }
    let mut blocks = Vec::new();
    for item in &lifted {
        match item.as_element() {
            Some(item) if matches!(item.kind, NodeKind::ListItem { .. }) => {
                blocks.extend(unwrap_with_metadata(item, &["data-type", "data-checked"]));
            }
            _ => blocks.push(item.clone()),
        }
    }
    let mut nodes = Vec::new();
    if has_content(&before) || has_content(&after) {
        if has_content(&before) {
            nodes.push(element(&list.shell, before));
        }
        nodes.append(&mut blocks);
        if has_content(&after) {
            nodes.push(element(&list.shell, after));
        }
    } else {
        let mut known = vec!["data-type", "start"];
        if list.shell.attr("class") == Some("twyne-task-list") {
            known.push("class");
        }
        nodes = preserve_wrapper_metadata(list, blocks, &known);
    }
    document.replace_node(list_path, nodes)
}

fn items_of(document: &RichDocument, selection: Selection) -> Option<(NodePath, Range<usize>)> {
    enclosing(document, selection, |kind| {
        matches!(kind, NodeKind::List(_))
    })
}

/// Shift-Tab in a list. `None` outside one.
pub(super) fn lift(document: &RichDocument, selection: Selection) -> Option<RichDocument> {
    let (list, items) = items_of(document, selection)?;
    lift_items(document, &list, items)
}

/// Tab in a list: the items become children of the one above. A first item
/// has nothing to hang from and stays. `None` outside a list.
pub(super) fn sink(document: &RichDocument, selection: Selection) -> Option<RichDocument> {
    let (path, items) = items_of(document, selection)?;
    let list = element_at(document, &path)?;
    let NodeKind::List(kind) = list.kind else {
        return None;
    };
    let Some(above) = list.children[..items.start].iter().rposition(|node| {
        node.as_element()
            .is_some_and(|item| matches!(item.kind, NodeKind::ListItem { .. }))
    }) else {
        return Some(document.clone());
    };
    let previous = with_paragraph(&list.children[above]);
    let previous = previous.as_element()?;
    let mut inside = previous.children.clone();
    let moved = list.children[above + 1..items.end].to_vec();
    match inside.last().and_then(Node::as_element) {
        Some(nested) if nested.kind == list.kind => {
            let mut joined = nested.children.clone();
            joined.extend(moved);
            let joined = element(&nested.shell, joined);
            *inside.last_mut()? = joined;
        }
        _ => inside.push(Node::element(list_shell(kind), moved)),
    }
    let mut children = list.children.clone();
    children.splice(above..items.end, [element(&previous.shell, inside)]);
    document.replace_node(&path, vec![element(&list.shell, children)])
}

/// Enter in a list item, and in an empty quoted paragraph. `None` leaves the
/// split to the caller: the paragraph just divides.
pub(super) fn enter(document: &RichDocument, caret: usize) -> Option<Edit> {
    let document = &paragraphs_for(document, Selection::caret(caret));
    let block = document.block_at(caret)?;
    let words = block.node.as_element()?;
    let (&index, parent) = block.path.split_last()?;
    let container = element_at(document, parent)?;
    let siblings = &container.children;
    let empty = block.node.payload_len() == 0;
    let last = !has_content(&siblings[index + 1..]);
    match container.kind {
        NodeKind::ListItem { .. } if !(empty && last) => {
            let offset = caret
                .saturating_sub(block.start)
                .min(block.node.payload_len());
            if words.kind != NodeKind::Paragraph && offset < block.node.payload_len() {
                // An item starts with a paragraph, so only the block divides.
                return None;
            }
            let (prefix, suffix) = split_fragments(&inline_fragments(&words.children), offset);
            let mut next = words.shell.clone();
            next.tag = "p".into();
            let mut head = siblings[..index].to_vec();
            head.push(element(&words.shell, nodes_from_fragments(&prefix)));
            let mut tail = vec![Node::element(next, nodes_from_fragments(&suffix))];
            tail.extend(siblings[index + 1..].iter().cloned());
            let document = document.replace_node(
                parent,
                vec![
                    element(&container.shell, head),
                    Node::element(unchecked(&container.shell), tail),
                ],
            )?;
            Some((document, Selection::caret(block.start + offset + 1)))
        }
        NodeKind::ListItem { .. } => {
            let document = leave_item(document, &block, parent, index)?;
            Some((document, Selection::caret(caret)))
        }
        NodeKind::BlockQuote if empty => {
            let document = if has_content(&siblings[..index]) && !last {
                document.replace_node(
                    parent,
                    vec![
                        element(&container.shell, siblings[..index].to_vec()),
                        element(&container.shell, siblings[index..].to_vec()),
                    ],
                )?
            } else {
                lift_range(
                    document,
                    parent,
                    index..index + 1,
                    holder_above(document, parent)?,
                )?
            };
            Some((document, Selection::caret(caret)))
        }
        _ => None,
    }
}

/// Enter in an empty last paragraph of an item. At the end of a nested list it
/// becomes the next item of the list outside; elsewhere it leaves the list.
fn leave_item(
    document: &RichDocument,
    block: &BlockLocation,
    item_path: &[usize],
    index: usize,
) -> Option<RichDocument> {
    let (&item_index, list_path) = item_path.split_last()?;
    let item = element_at(document, item_path)?;
    let list = element_at(document, list_path)?;
    let (&nested, outer_path) = list_path.split_last()?;
    let outer = element_at(document, outer_path).filter(|outer| outer.kind == item.kind);
    let ends_list = !has_content(&list.children[item_index + 1..]);
    let Some(outer) = outer.filter(|_| ends_list) else {
        return lift_range(
            document,
            item_path,
            index..index + 1,
            holder_above(document, item_path)?,
        );
    };
    let mut items = list.children[..item_index].to_vec();
    if has_content(&item.children[..index]) {
        items.push(element(&item.shell, item.children[..index].to_vec()));
    }
    let mut head = outer.children[..nested].to_vec();
    if has_content(&items) {
        head.push(element(&list.shell, items));
    }
    let mut next = vec![block.node.clone()];
    next.extend(outer.children[nested + 1..].iter().cloned());
    document.replace_node(
        outer_path,
        vec![
            element(&outer.shell, head),
            Node::element(unchecked(&outer.shell), next),
        ],
    )
}

/// Backspace with the caret at the start of a block. `None` lets the character
/// (or object) before the caret go as usual.
pub(super) fn backspace(document: &RichDocument, caret: usize) -> Option<Edge> {
    let block = document.block_at(caret)?;
    if block.start != caret {
        return None;
    }
    let document = &paragraphs_for(document, Selection::caret(caret));
    let block = document.block_at(caret)?;
    let kind = &block.node.as_element()?.kind;
    let empty = block.node.payload_len() == 0;
    let stay = |document| Some(Edge::Edit((document, Selection::caret(caret))));
    if (*kind == NodeKind::CodeBlock && (empty || caret == 0))
        || (*kind != NodeKind::Paragraph && empty && caret == 0)
    {
        return stay(clear(document, Selection::caret(caret)));
    }
    let (&index, parent) = block.path.split_last()?;
    let siblings = children_at(document, parent);
    let previous = siblings[..index]
        .iter()
        .rposition(|node| node.projection_len() > 0);
    let container = kind_at(document, parent);
    if matches!(container, Some(NodeKind::ListItem { .. })) && previous.is_none() {
        let (&item, list) = parent.split_last()?;
        return stay(lift_items(document, list, item..item + 1)?);
    }
    if container == Some(&NodeKind::BlockQuote) {
        return stay(lift_range(
            document,
            parent,
            index..index + 1,
            holder_above(document, parent)?,
        )?);
    }
    let Some(previous) = previous else {
        return Some(Edge::Stay);
    };
    let above = previous;
    let previous = &siblings[previous];
    if is_text(previous) {
        // Words join code as plain text, whatever formatting they had.
        if !takes_plain_words(previous.as_element()?, kind) {
            return None;
        }
        let path = [parent, &[above]].concat();
        let before = document.block_at(document.offset_of_node(&path)?)?;
        return join(document, &before, &block).map(Edge::Edit);
    }
    if is_atom(previous) {
        // An empty paragraph gives way and the object above is selected; the
        // next press removes that. Words stay and the object goes.
        return empty
            .then(|| document.replace_node(&block.path, Vec::new()))
            .flatten()
            .map(|document| Edge::Edit((document, Selection::new(caret - 1, caret))));
    }
    match previous.as_element()?.kind {
        NodeKind::List(_) | NodeKind::BlockQuote => {
            let before = document.block_at(caret - 1)?;
            if before.start >= caret || crosses(document, parent.len(), &before.path) {
                return Some(Edge::Stay);
            }
            join(document, &before, &block).map(Edge::Edit)
        }
        NodeKind::Table if empty => {
            let document = document.replace_node(&block.path, Vec::new())?;
            Some(Edge::Edit((document, Selection::caret(caret - 1))))
        }
        _ => Some(Edge::Stay),
    }
}

/// What taking an item out of its list with Backspace changes, in the web
/// editor's counts of inserted and deleted positions. Items of nested lists
/// move in several steps and have no count.
pub(super) fn lift_counts(document: &RichDocument, caret: usize) -> Option<(usize, usize)> {
    let block = document.block_at(caret)?;
    let (&first, item) = block.path.split_last()?;
    let (&index, list) = item.split_last()?;
    let holder = list.split_last()?.1;
    let is_item =
        |path: &[usize]| matches!(kind_at(document, path), Some(NodeKind::ListItem { .. }));
    if block.start != caret
        || !is_item(item)
        || is_item(holder)
        || has_content(&children_at(document, item)[..first])
    {
        return None;
    }
    let items = children_at(document, list);
    let edges =
        usize::from(!has_content(&items[..index])) + usize::from(!has_content(&items[index + 1..]));
    Some((2 - edges, 2 + edges))
}

/// Delete with the caret at the end of a block; `None` as for `backspace`.
pub(super) fn delete(document: &RichDocument, caret: usize) -> Option<Edge> {
    let block = document.block_at(caret)?;
    if caret != block.start + block.node.payload_len() {
        return None;
    }
    let document = &paragraphs_for(document, Selection::caret(caret));
    let block = document.block_at(caret)?;
    let next = document
        .blocks_in_range(caret + 1..caret + 1)
        .into_iter()
        .next();
    let Some(next) = next.filter(|next| next.range.start > caret) else {
        return Some(Edge::Stay);
    };
    let empty = block.node.payload_len() == 0;
    let (depth, _) = common(&block.path, &next.path);
    let beside = depth + 1 == block.path.len();
    if crosses(document, depth, &block.path) {
        return Some(Edge::Stay);
    }
    if crosses(document, depth, &next.path) {
        // An empty paragraph above a table gives way to its first cell.
        let table = kind_at(document, &next.path[..depth + 1]) == Some(&NodeKind::Table);
        if !(empty && beside && table) {
            return Some(Edge::Stay);
        }
        let document = document.replace_node(&block.path, Vec::new())?;
        return Some(Edge::Edit((document, Selection::caret(caret))));
    }
    if next.kind.is_atom() {
        return Some(Edge::Edit(if empty && beside {
            (
                document.replace_node(&block.path, Vec::new())?,
                Selection::new(caret, caret + 1),
            )
        } else {
            (
                document.replace_node(&next.path, Vec::new())?,
                Selection::caret(caret),
            )
        }));
    }
    if beside
        && depth + 1 == next.path.len()
        && takes_plain_words(block.node.as_element()?, &next.kind)
    {
        let next = document.block_at(next.range.start)?;
        return join(document, &block, &next).map(Edge::Edit);
    }
    None
}

/// Whether a block is code with words in it, and the other is not code.
fn takes_plain_words(block: &Element, other: &NodeKind) -> bool {
    block.kind == NodeKind::CodeBlock && *other != NodeKind::CodeBlock && has_words(&block.children)
}

fn has_words(nodes: &[Node]) -> bool {
    nodes.iter().any(|node| node.projection_len() > 0)
}

/// Whether a table cell or an unknown container stands between a block and the
/// container `depth` levels down that it shares with another.
fn crosses(document: &RichDocument, depth: usize, path: &[usize]) -> bool {
    (depth + 1..path.len()).any(|end| kind_at(document, &path[..end]).is_some_and(isolates))
}

/// Move a block's words to the end of an earlier block.
fn join(document: &RichDocument, before: &BlockLocation, block: &BlockLocation) -> Option<Edit> {
    let target = before.node.as_element()?;
    let source = block.node.as_element()?;
    let mut joined = words(target);
    joined.extend(suited(words(source), &source.kind, &target.kind));
    let document = document
        .replace_node(&block.path, Vec::new())?
        .replace_node(&before.path, vec![holding(target, &joined)])?;
    Some((
        document,
        Selection::caret(before.start + before.node.payload_len()),
    ))
}

/// A replacement whose ends lie in different blocks, or that starts at an
/// object. Words before and after it stay, joined into the first block.
pub(super) fn replace(
    document: &RichDocument,
    range: Range<usize>,
    text: &str,
    stored_marks: Option<&[Mark]>,
) -> Result<Edit, EditorError> {
    let document = &paragraphs_for(document, Selection::new(range.start, range.end));
    let blocks = touched(document, &range);
    let (Some(first), Some(last)) = (blocks.first(), blocks.last()) else {
        return Err(EditorError::MissingTextBlock);
    };
    let caret = Selection::caret(range.start + text.chars().count());
    let missing = EditorError::MissingTextBlock;
    if first.path != last.path {
        let (depth, _) = common(&first.path, &last.path);
        if kind_at(document, &first.path[..depth]).is_some_and(is_table_part) {
            let words = typed(text, stored_marks.map_or_else(Vec::new, shells));
            let words = blocks_from_fragments(&ElementShell::html("p"), words);
            let document = tables::replace_cells(document, &first.path, &last.path, words)?;
            // Text goes to the first chosen cell, at its start.
            let start = document
                .block_at(range.start)
                .map_or(range.start, |block| block.start.min(range.start));
            return Ok((document, Selection::caret(start + text.chars().count())));
        }
    }
    if range.start == 0 && range.end + 1 >= document.text_len() && blocks.len() > 1 {
        // The whole manuscript: a plain paragraph starts it again.
        let words = typed(text, stored_marks.map_or_else(Vec::new, shells));
        let document = RichDocument::new(blocks_from_fragments(&ElementShell::html("p"), words));
        return Ok((document, caret));
    }
    if first.path == last.path {
        let replacement = if first.kind.is_atom() {
            if text.is_empty() {
                Vec::new()
            } else {
                blocks_from_fragments(
                    &ElementShell::html("p"),
                    typed(text, stored_marks.map_or_else(Vec::new, shells)),
                )
            }
        } else {
            let end = range.end.min(first.range.end);
            return super::transaction::replace_text(
                document,
                range.start..end,
                text,
                stored_marks,
            );
        };
        let document = document
            .replace_node(&first.path, replacement)
            .ok_or(missing)?;
        return Ok((keep_open(document), caret));
    }
    let (depth, _) = common(&first.path, &last.path);
    if text.is_empty()
        && let Some(document) = remove_covered_list(document, &first.path[..depth], &range)
    {
        return Ok((document, caret));
    }

    let split = |block: &RichBlock, position: usize| {
        split_fragments(
            &words(element_of(block)),
            position
                .saturating_sub(block.range.start)
                .min(block.node.payload_len()),
        )
    };
    let (first_is_text, last_is_text) = (!first.kind.is_atom(), !last.kind.is_atom());
    let prefix = if first_is_text {
        split(first, range.start).0
    } else {
        Vec::new()
    };
    let suffix = if last_is_text {
        split(last, range.end).1
    } else {
        Vec::new()
    };
    let first_is_code = first.kind == NodeKind::CodeBlock;
    let wrappers = if first_is_code {
        Vec::new()
    } else if first_is_text {
        wrappers_at(
            &words(element_of(first)),
            range.start - first.range.start,
            true,
            stored_marks,
        )
    } else {
        stored_marks.map_or_else(Vec::new, shells)
    };
    let inserted = typed(text, wrappers);
    let paragraph = ElementShell::html("p");
    // Formatted words never slip into code unseen; they stay in their block.
    let formatted = first_is_code
        && last.kind != NodeKind::CodeBlock
        && suffix
            .iter()
            .any(|word| !matches!(word.content, RunContent::Text(_)) || !word.wrappers.is_empty());
    let apart =
        formatted || crosses(document, depth, &first.path) || crosses(document, depth, &last.path);
    let blocks = |block: &RichBlock, words: Vec<InlineFragment>| {
        let element = element_of(block);
        if element.kind == NodeKind::CodeBlock {
            vec![holding(element, &words)]
        } else {
            blocks_from_fragments(&element.shell, words)
        }
    };
    let (left, right, joined) = if apart {
        let left = if first_is_text {
            blocks(first, [prefix, inserted].concat())
        } else if text.is_empty() {
            Vec::new()
        } else {
            blocks_from_fragments(&paragraph, inserted)
        };
        let right = if last_is_text {
            vec![holding(element_of(last), &suffix)]
        } else {
            Vec::new()
        };
        (left, right, false)
    } else if first_is_text && !first_gives_way(document, &range, text) {
        let suffix = suited(suffix, &last.kind, &first.kind);
        let left = blocks(first, [prefix, inserted, suffix].concat());
        (left, Vec::new(), last_is_text)
    } else if last_is_text {
        let inserted = suited(inserted, &NodeKind::Paragraph, &last.kind);
        (
            Vec::new(),
            vec![holding(element_of(last), &[inserted, suffix].concat())],
            false,
        )
    } else if text.is_empty() {
        (Vec::new(), Vec::new(), false)
    } else {
        (
            blocks_from_fragments(&paragraph, inserted),
            Vec::new(),
            false,
        )
    };

    let parent = &first.path[..depth];
    let siblings = children_at(document, parent);
    let (left, left_open) = cut_after(&siblings[first.path[depth]], &first.path[depth + 1..], left);
    let (right, right_open) =
        cut_before(&siblings[last.path[depth]], &last.path[depth + 1..], right);
    let mut children = siblings[..first.path[depth]].to_vec();
    children.extend(close_seam(left, left_open, right, right_open, joined));
    children.extend(siblings[last.path[depth] + 1..].iter().cloned());
    if !has_content(&children) {
        children.push(Node::paragraph(Vec::new()));
    }
    Ok((replace_children(document, parent, children)?, caret))
}

/// Deleting from the very start of a block into a later one removes the first
/// outright, so the words that stay keep their own kind of block.
pub(super) fn first_gives_way(document: &RichDocument, range: &Range<usize>, text: &str) -> bool {
    if !text.is_empty() {
        return false;
    }
    let blocks = touched(document, range);
    let (Some(first), Some(last)) = (blocks.first(), blocks.last()) else {
        return false;
    };
    if first.path == last.path
        || first.kind.is_atom()
        || last.kind.is_atom()
        || first.range.start != range.start
    {
        return false;
    }
    let (depth, _) = common(&first.path, &last.path);
    let leads = document.offset_of_node(&first.path[..=depth]) == Some(range.start);
    let ends = document
        .offset_of_node(&last.path[..=depth])
        .zip(document.node(&last.path[..=depth]))
        .is_none_or(|(start, node)| range.end + 1 >= start + node.projection_len());
    leads && !ends
}

fn element_of(block: &RichBlock) -> &Element {
    block.node.as_element().expect("a block is an element")
}

fn shells(marks: &[Mark]) -> Vec<ElementShell> {
    marks.iter().map(Mark::shell).collect()
}

pub(super) fn typed(text: &str, wrappers: Vec<ElementShell>) -> Vec<InlineFragment> {
    if text.is_empty() {
        return Vec::new();
    }
    vec![InlineFragment {
        content: RunContent::Text(text.into()),
        wrappers,
    }]
}

/// Removing every item of a list removes the list, and every block of an item
/// removes the item.
fn remove_covered_list(
    document: &RichDocument,
    container: &[usize],
    range: &Range<usize>,
) -> Option<RichDocument> {
    let mut target = None;
    let mut path = container.to_vec();
    while !path.is_empty() {
        let node = document.node(&path)?;
        let start = document.offset_of_node(&path)?;
        let listed = matches!(
            node.as_element()?.kind,
            NodeKind::List(_) | NodeKind::ListItem { .. }
        );
        if !listed || range.start > start || range.end + 1 < start + node.projection_len() {
            break;
        }
        target = Some(path.clone());
        path.pop();
    }
    let target = target?;
    let document = document.replace_node(&target, Vec::new())?;
    let parent = &target[..target.len() - 1];
    if has_content(children_at(&document, parent)) {
        return Some(document);
    }
    replace_children(&document, parent, vec![Node::paragraph(Vec::new())]).ok()
}

fn keep_open(document: RichDocument) -> RichDocument {
    if has_content(document.nodes()) {
        document
    } else {
        RichDocument::default()
    }
}

/// The part of a node up to the block at `path`, which becomes `replacement`,
/// and how many containers from the outside in were left open at the end.
fn cut_after(node: &Node, path: &[usize], replacement: Vec<Node>) -> (Vec<Node>, usize) {
    let Some((&index, rest)) = path.split_first() else {
        return (replacement, 0);
    };
    let container = node.as_element().expect("a path leads through elements");
    let (inner, open) = cut_after(&container.children[index], rest, replacement);
    let open = if inner.is_empty() { 1 } else { open + 1 };
    let mut children = container.children[..index].to_vec();
    children.extend(inner);
    if is_table_part(&container.kind) {
        children.extend(container.children[index + 1..].iter().map(emptied));
    }
    if has_content(&children) {
        (vec![element(&container.shell, children)], open)
    } else {
        (Vec::new(), 0)
    }
}

/// The part of a node from the block at `path` on, as `cut_after`.
fn cut_before(node: &Node, path: &[usize], replacement: Vec<Node>) -> (Vec<Node>, usize) {
    let Some((&index, rest)) = path.split_first() else {
        return (replacement, 0);
    };
    let container = node.as_element().expect("a path leads through elements");
    let (inner, open) = cut_before(&container.children[index], rest, replacement);
    let open = if inner.is_empty() { 1 } else { open + 1 };
    let mut children = Vec::new();
    if is_table_part(&container.kind) {
        children.extend(container.children[..index].iter().map(emptied));
    }
    children.extend(inner);
    children.extend(container.children[index + 1..].iter().cloned());
    if has_content(&children) {
        (vec![element(&container.shell, children)], open)
    } else {
        (Vec::new(), 0)
    }
}

/// A partly covered table keeps its shape: covered cells lose only their text.
fn emptied(node: &Node) -> Node {
    match node.as_element() {
        Some(cell) if matches!(cell.kind, NodeKind::TableCell { .. }) => {
            element(&cell.shell, vec![Node::paragraph(Vec::new())])
        }
        Some(part) if is_table_part(&part.kind) => {
            element(&part.shell, part.children.iter().map(emptied).collect())
        }
        _ => node.clone(),
    }
}

/// Put the two cut sides together. When the words were joined, lists and
/// quotes of the same kind that now meet become one again.
fn close_seam(
    mut left: Vec<Node>,
    left_open: usize,
    mut right: Vec<Node>,
    right_open: usize,
    joined: bool,
) -> Vec<Node> {
    if right_open > 0 && !right.is_empty() {
        let meets = left
            .last()
            .and_then(Node::as_element)
            .zip(right[0].as_element())
            .filter(|(left, right)| joined && left_open > 0 && continues(left, right));
        if let Some((before, after)) = meets {
            let children = close_seam(
                before.children.clone(),
                left_open - 1,
                after.children.clone(),
                right_open - 1,
                true,
            );
            let whole = element(&before.shell, children);
            left.pop();
            left.push(whole);
            right.remove(0);
        } else {
            right[0] = mend(&right[0], right_open);
        }
    }
    left.append(&mut right);
    left
}

fn continues(left: &Element, right: &Element) -> bool {
    match (&left.kind, &right.kind) {
        (NodeKind::List(left), NodeKind::List(right)) => same_items(*left, *right),
        (NodeKind::ListItem { task: left }, NodeKind::ListItem { task: right }) => left == right,
        (NodeKind::BlockQuote, NodeKind::BlockQuote) => true,
        _ => false,
    }
}

/// An item that lost its own words gets an empty line for its nested list.
fn mend(node: &Node, open: usize) -> Node {
    let Some(container) = node.as_element() else {
        return node.clone();
    };
    let mut children = container.children.clone();
    if open > 1
        && let Some(first) = children.first_mut()
    {
        *first = mend(first, open - 1);
    }
    if matches!(container.kind, NodeKind::ListItem { .. }) && !starts_with_paragraph(&children) {
        children.insert(0, Node::paragraph(Vec::new()));
    }
    element(&container.shell, children)
}

/// Plain paragraphs outside every list and quote. A cell keeps its own.
pub(super) fn clear(document: &RichDocument, selection: Selection) -> RichDocument {
    let mut document = paragraphs_for(document, selection);
    while let Some(next) = lift_outermost(&document, selection) {
        document = next;
    }
    map_selected_blocks(&document, selection, |element, _| {
        let plain = retag_block(element, "p");
        clear_paragraph_format(plain.as_element().expect("a block is an element"))
    })
}

fn lift_outermost(document: &RichDocument, selection: Selection) -> Option<RichDocument> {
    fn visit(
        document: &RichDocument,
        nodes: &[Node],
        start: usize,
        range: &Range<usize>,
        caret: Option<&[usize]>,
        path: &mut NodePath,
    ) -> Option<RichDocument> {
        let mut cursor = start;
        for (index, node) in nodes.iter().enumerate() {
            let end = cursor + node.projection_len();
            path.push(index);
            let chosen = caret.map_or(cursor < range.end && end > range.start, |caret| {
                caret.starts_with(path)
            });
            if chosen && let Some(element) = node.as_element() {
                let parent = &path[..path.len() - 1];
                let found = match kind_at(document, parent) {
                    Some(NodeKind::BlockQuote) => holder_above(document, parent)
                        .and_then(|depth| lift_range(document, parent, index..index + 1, depth)),
                    Some(NodeKind::ListItem { .. }) => {
                        let first = !has_content(&nodes[..index]);
                        let taken = if first {
                            0..nodes.len()
                        } else {
                            index..index + 1
                        };
                        holder_above(document, parent)
                            .and_then(|depth| lift_range(document, parent, taken, depth))
                    }
                    _ => None,
                };
                let found = found.or_else(|| {
                    if element.is_text_block || element.kind.is_atom() {
                        None
                    } else {
                        visit(document, &element.children, cursor, range, caret, path)
                    }
                });
                if found.is_some() {
                    return found;
                }
            }
            path.pop();
            cursor = end;
        }
        None
    }
    let caret = selection
        .is_empty()
        .then(|| document.block_at(selection.head))
        .flatten();
    visit(
        document,
        document.nodes(),
        0,
        &selection.range(),
        caret.as_ref().map(|block| block.path.as_slice()),
        &mut Vec::new(),
    )
}

/// Whether the selection covers the words of a list item, which only a
/// paragraph can hold: another kind of block has to leave the list first.
pub(super) fn heads_item(document: &RichDocument, selection: Selection) -> bool {
    let mut heads = false;
    map_selected_blocks(document, selection, |element, path| {
        let (&index, parent) = path.split_last().expect("a block has a path");
        heads |= matches!(element.kind, NodeKind::ListItem { .. })
            || (matches!(kind_at(document, parent), Some(NodeKind::ListItem { .. }))
                && !has_content(&children_at(document, parent)[..index]));
        Node::element(element.shell.clone(), element.children.clone())
    });
    heads
}

pub(super) fn toggle_list(
    document: &RichDocument,
    selection: Selection,
    kind: ListKind,
) -> Result<RichDocument, EditorError> {
    let missing = || EditorError::MissingTextBlock;
    let (first, last) = covered(document, selection).ok_or_else(missing)?;
    let (depth, _) = common(&first, &last);
    if let Some((path, items)) = items_of(document, selection).filter(|(path, _)| {
        // A quote inside an item is its own place for a list.
        depth <= path.len() + 1
    }) {
        let list = element_at(document, &path).ok_or_else(missing)?;
        if list.kind == NodeKind::List(kind) {
            return lift_items(document, &path, items).ok_or_else(missing);
        }
        let (&index, parent) = path.split_last().ok_or_else(missing)?;
        let mut children = children_at(document, parent).to_vec();
        children[index] = convert_list(list, kind);
        join_lists(&mut children, index);
        return replace_children(document, parent, children);
    }
    let settled = paragraphs_for(document, selection);
    let plain = |document: &RichDocument| -> Option<bool> {
        let (first, last) = covered(document, selection)?;
        let (depth, range) = common(&first, &last);
        let nodes = &children_at(document, &first[..depth])[range];
        Some(
            starts_with_paragraph(nodes)
                && nodes.iter().all(|node| {
                    node.as_element().is_none_or(|element| {
                        !element.is_text_block || element.kind == NodeKind::Paragraph
                    })
                }),
        )
    };
    let document = if plain(&settled).ok_or_else(missing)? {
        settled
    } else {
        clear(&settled, selection)
    };
    let (first, last) = covered(&document, selection).ok_or_else(missing)?;
    let (depth, range) = common(&first, &last);
    let parent = &first[..depth];
    if kind_at(&document, parent).is_some_and(is_table_part) {
        return Err(EditorError::UnsupportedStructure(
            "Choose text in one table cell to make a list there",
        ));
    }
    let siblings = children_at(&document, parent);
    // Objects and quotes hang from the item above them; any that come first
    // stay outside the list.
    let Some(start) = range.clone().find(|&index| {
        siblings[index]
            .as_element()
            .is_some_and(|element| element.kind == NodeKind::Paragraph)
    }) else {
        return Ok(document);
    };
    let mut items: Vec<Vec<Node>> = Vec::new();
    for node in &siblings[start..range.end] {
        match items.last_mut() {
            Some(item)
                if node
                    .as_element()
                    .is_none_or(|element| element.kind != NodeKind::Paragraph) =>
            {
                item.push(node.clone());
            }
            _ => items.push(vec![node.clone()]),
        }
    }
    let mut item_shell = ElementShell::html("li");
    if kind == ListKind::Task {
        item_shell.set_attr("data-type", "taskItem");
        item_shell.set_attr("data-checked", "false");
    }
    let items = items
        .into_iter()
        .map(|children| element(&item_shell, children))
        .collect();
    let mut children = siblings.to_vec();
    children.splice(start..range.end, [Node::element(list_shell(kind), items)]);
    join_lists(&mut children, start);
    replace_children(&document, parent, children)
}

/// What a sign typed at the start of a paragraph puts it in.
pub(super) enum Wrapper {
    Quote,
    Bullets,
    Numbers(u32),
    Task { done: bool },
}

/// Put the paragraph at `caret` in a list or a quote. It goes on with one of
/// the same kind right above it, a numbered one only when the number follows.
/// `None` where it cannot stand: an item's first line stays a paragraph.
pub(super) fn wrap_typed(
    document: &RichDocument,
    caret: usize,
    wrapper: Wrapper,
) -> Option<RichDocument> {
    let block = document.block_at(caret)?;
    let quote = matches!(wrapper, Wrapper::Quote);
    if heads_item(document, Selection::caret(caret))
        || (!quote && block.node.as_element()?.kind != NodeKind::Paragraph)
    {
        return None;
    }
    let mut shell = match wrapper {
        Wrapper::Quote => ElementShell::html("blockquote"),
        Wrapper::Bullets => list_shell(ListKind::Bullet),
        Wrapper::Numbers(_) => list_shell(ListKind::Ordered),
        Wrapper::Task { .. } => list_shell(ListKind::Task),
    };
    if let Wrapper::Numbers(start) = wrapper
        && start != 1
    {
        shell.set_attr("start", start.to_string());
    }
    let inner = if quote {
        block.node.clone()
    } else {
        let mut item = ElementShell::html("li");
        if let Wrapper::Task { done } = wrapper {
            item.set_attr("data-type", "taskItem");
            item.set_attr("data-checked", done.to_string());
        }
        Node::element(item, vec![block.node.clone()])
    };
    let (&index, parent) = block.path.split_last()?;
    let mut children = children_at(document, parent).to_vec();
    let above = children[..index]
        .iter()
        .rposition(|node| node.projection_len() > 0);
    let goes_on = above
        .and_then(|above| children[above].as_element())
        .filter(|above| match (&wrapper, &above.kind) {
            (Wrapper::Quote, NodeKind::BlockQuote)
            | (Wrapper::Bullets, NodeKind::List(ListKind::Bullet)) => true,
            (Wrapper::Numbers(number), NodeKind::List(ListKind::Ordered)) => {
                let first = above
                    .shell
                    .attr("start")
                    .and_then(|start| start.parse().ok())
                    .unwrap_or(1);
                let items = above.children.iter().filter(|item| {
                    item.as_element()
                        .is_some_and(|item| matches!(item.kind, NodeKind::ListItem { .. }))
                });
                usize::try_from(*number).is_ok_and(|number| number == items.count() + first)
            }
            _ => false,
        })
        .map(|above| {
            let mut children = above.children.clone();
            children.push(inner.clone());
            Node::element(above.shell.clone(), children)
        });
    match (above, goes_on) {
        (Some(above), Some(list)) => {
            children.remove(index);
            children[above] = list;
        }
        _ => children[index] = Node::element(shell, vec![inner]),
    }
    replace_children(document, parent, children).ok()
}

/// A list that now touches one of its own kind continues it.
fn join_lists(children: &mut Vec<Node>, index: usize) {
    fn list(node: &Node) -> Option<&Element> {
        node.as_element()
            .filter(|element| matches!(element.kind, NodeKind::List(_)))
    }
    for (above, below) in [(index, index + 1), (index.wrapping_sub(1), index)] {
        let Some((first, second)) = children
            .get(above)
            .and_then(list)
            .zip(children.get(below).and_then(list))
            .filter(|(first, second)| first.kind == second.kind)
        else {
            continue;
        };
        let mut items = first.children.clone();
        items.extend(second.children.iter().cloned());
        let whole = element(&first.shell, items);
        children.splice(above..=below, [whole]);
    }
}

pub(super) fn toggle_quote(
    document: &RichDocument,
    selection: Selection,
) -> Result<RichDocument, EditorError> {
    let missing = || EditorError::MissingTextBlock;
    if let Some((path, blocks)) =
        enclosing(document, selection, |kind| *kind == NodeKind::BlockQuote)
    {
        let quote = element_at(document, &path).ok_or_else(missing)?;
        let before = has_content(&quote.children[..blocks.start]);
        let after = has_content(&quote.children[blocks.end..]);
        if !before && !after {
            return document
                .replace_node(&path, unwrap_with_metadata(quote, &[]))
                .ok_or_else(missing);
        }
        return lift_range(document, &path, blocks, path.len() - 1).ok_or_else(missing);
    }
    let (first, last) = covered(document, selection).ok_or_else(missing)?;
    let (mut depth, mut range) = common(&first, &last);
    // An item's own words stay in its list, and cells in their table: the
    // whole of it is quoted.
    while kind_at(document, &first[..depth]).is_some_and(|kind| {
        is_table_part(kind)
            || matches!(kind, NodeKind::List(_))
            || (matches!(kind, NodeKind::ListItem { .. })
                && !has_content(&children_at(document, &first[..depth])[..range.start]))
    }) {
        depth -= 1;
        range = first[depth]..first[depth] + 1;
    }
    let parent = &first[..depth];
    let mut children = children_at(document, parent).to_vec();
    let quoted = children[range.clone()].to_vec();
    children.splice(
        range,
        [Node::element(ElementShell::html("blockquote"), quoted)],
    );
    replace_children(document, parent, children)
}
