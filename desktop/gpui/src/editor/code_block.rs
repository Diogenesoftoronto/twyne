//! Code keeps its words plain, inside the one `<code>` its block holds. Words
//! that move into or out of a code block change with it.

use super::{
    Element, ElementShell, Node, NodeKind, RunContent,
    model::{InlineFragment, inline_fragments, nodes_from_fragments},
    transaction::clear_visual_marks,
};

/// The `<code>` around a code block's words, with the language it may name.
fn frame(block: &Element) -> ElementShell {
    block
        .children
        .iter()
        .filter_map(Node::as_element)
        .find(|child| child.shell.tag == "code")
        .map_or_else(|| ElementShell::html("code"), |child| child.shell.clone())
}

/// The words of a text block, without the frame when the block is code.
pub(super) fn words(block: &Element) -> Vec<InlineFragment> {
    let mut words = inline_fragments(&block.children);
    if block.kind == NodeKind::CodeBlock {
        words.retain(|word| match &word.content {
            RunContent::Object(node) => node
                .as_element()
                .is_none_or(|element| element.shell.tag != "code"),
            _ => true,
        });
        for word in &mut words {
            word.wrappers.retain(|wrapper| wrapper.tag != "code");
        }
    }
    words
}

/// Words written in a block of kind `from`, as they read in one of kind `to`.
/// A line break in prose is a new line in code.
pub(super) fn suited(
    words: Vec<InlineFragment>,
    from: &NodeKind,
    to: &NodeKind,
) -> Vec<InlineFragment> {
    match (*from == NodeKind::CodeBlock, *to == NodeKind::CodeBlock) {
        (false, true) => words
            .into_iter()
            .map(|word| InlineFragment {
                wrappers: clear_visual_marks(&word.wrappers),
                content: match word.content {
                    RunContent::HardBreak => RunContent::Text("\n".into()),
                    content => content,
                },
            })
            .collect(),
        (true, false) => words.into_iter().flat_map(broken_into_lines).collect(),
        _ => words,
    }
}

fn broken_into_lines(word: InlineFragment) -> Vec<InlineFragment> {
    let RunContent::Text(text) = &word.content else {
        return vec![word];
    };
    let mut lines = Vec::new();
    for (index, line) in text.split('\n').enumerate() {
        if index > 0 {
            lines.push(RunContent::HardBreak);
        }
        if !line.is_empty() {
            lines.push(RunContent::Text(line.into()));
        }
    }
    lines
        .into_iter()
        .map(|content| InlineFragment {
            content,
            wrappers: word.wrappers.clone(),
        })
        .collect()
}

/// The same block with other words.
pub(super) fn holding(block: &Element, words: &[InlineFragment]) -> Node {
    let children = if block.kind == NodeKind::CodeBlock {
        framed(frame(block), words)
    } else {
        nodes_from_fragments(words)
    };
    Node::element(block.shell.clone(), children)
}

/// Words inside a code block's frame.
pub(super) fn framed(frame: ElementShell, words: &[InlineFragment]) -> Vec<Node> {
    if words.is_empty() {
        return vec![Node::element(frame, Vec::new())];
    }
    let words: Vec<_> = words
        .iter()
        .cloned()
        .map(|mut word| {
            word.wrappers.insert(0, frame.clone());
            word
        })
        .collect();
    nodes_from_fragments(&words)
}
