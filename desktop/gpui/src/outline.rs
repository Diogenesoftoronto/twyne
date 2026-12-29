//! The headings of a page, and how they stand under each other.

use crate::editor::{Node, NodeData, NodeKind, RichDocument};

const UNNAMED: &str = "Untitled section";

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Heading {
    /// Its words, or a name for a heading that has none yet.
    pub label: String,
    pub level: u8,
    /// How many headings it stands under. A level that is left out adds none.
    pub depth: usize,
    /// Where its words begin.
    pub offset: usize,
}

pub fn headings(document: &RichDocument) -> Vec<Heading> {
    fn words(node: &Node, output: &mut String) {
        match node.data() {
            NodeData::Text(text) => output.push_str(text),
            NodeData::Comment(_) => {}
            NodeData::Element(element) => {
                if !element.kind.is_atom() && element.kind != NodeKind::NonContent {
                    for child in &element.children {
                        words(child, output);
                    }
                }
            }
        }
    }
    fn visit(nodes: &[Node], mut offset: usize, found: &mut Vec<Heading>) {
        for node in nodes {
            if let Some(element) = node.as_element() {
                if let NodeKind::Heading(level) = element.kind {
                    let mut label = String::new();
                    words(node, &mut label);
                    let label = label.split_whitespace().collect::<Vec<_>>().join(" ");
                    found.push(Heading {
                        label: if label.is_empty() {
                            UNNAMED.into()
                        } else {
                            label
                        },
                        level,
                        depth: 0,
                        offset,
                    });
                } else if !element.is_text_block && !element.kind.is_atom() {
                    visit(&element.children, offset, found);
                }
            }
            offset += node.projection_len();
        }
    }
    let mut headings = Vec::new();
    visit(document.nodes(), 0, &mut headings);
    let mut above: Vec<u8> = Vec::new();
    for heading in &mut headings {
        while above.last().is_some_and(|level| *level >= heading.level) {
            above.pop();
        }
        heading.depth = above.len();
        above.push(heading.level);
    }
    headings
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn headings_stand_under_the_nearest_higher_one() {
        let html = "<h2>First</h2><p>Words.</p><h1>  The\u{a0} <em>salt</em> roads </h1>\
            <h3>Inland</h3><blockquote><h2>Quoted<br>twice</h2></blockquote>\
            <ul><li><p>one</p></li></ul><h3></h3><h1>End</h1>";
        let document = RichDocument::from_html(html).unwrap();
        let text: Vec<char> = document.editing_text().chars().collect();
        let found = headings(&document);
        let seen: Vec<_> = found
            .iter()
            .map(|heading| (heading.label.as_str(), heading.level, heading.depth))
            .collect();
        assert_eq!(
            seen,
            [
                ("First", 2, 0),
                ("The salt roads", 1, 0),
                ("Inland", 3, 1),
                ("Quotedtwice", 2, 1),
                ("Untitled section", 3, 2),
                ("End", 1, 0),
            ]
        );
        for (index, start) in [(0, "First"), (2, "Inland"), (3, "Quoted"), (5, "End")] {
            let offset = found[index].offset;
            let words: String = text[offset..offset + start.chars().count()]
                .iter()
                .collect();
            assert_eq!(words, start);
        }
    }
}
