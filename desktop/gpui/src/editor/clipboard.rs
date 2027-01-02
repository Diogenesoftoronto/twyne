//! What a copy carries: a piece of the manuscript with the containers it was
//! cut from, as HTML for other programs and for the web editor, as plain text,
//! and as metadata that brings everything back into this one.

use std::ops::Range;

use serde::{Deserialize, Serialize};

use super::{
    EditorError, HTML_LIMITS, Node, NodeKind, RichDocument, adopt,
    fit::{self, Kind, Page, Part, Place, Slice},
    table_commands, tables,
};

const FORMAT: &str = "twyne.rich-fragment";
const VERSION: u8 = 2;
const MAX_METADATA_BYTES: usize = 64 * 1024 * 1024;

/// A selected piece of a visual tree, never the manuscript's authored Typst
/// source. Its first and last blocks may have been cut open; those merge with
/// the words around the place they are pasted in.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RichFragment {
    document: RichDocument,
    /// How many blocks, from the outside in, were cut open at the start.
    open_start: usize,
    open_end: usize,
    /// Written by another program, which leaves its signs and addresses to be
    /// read.
    foreign: bool,
}

#[derive(Serialize, Deserialize)]
struct ClipboardEnvelope {
    format: String,
    version: u8,
    html: String,
    text: String,
    open_start: usize,
    open_end: usize,
}

impl RichFragment {
    fn of(slice: &Slice, foreign: bool) -> Self {
        Self {
            document: RichDocument::new(fit::nodes(&slice.content)),
            open_start: slice.open_start,
            open_end: slice.open_end,
            foreign,
        }
    }

    pub fn document(&self) -> &RichDocument {
        &self.document
    }
    pub fn open_start(&self) -> usize {
        self.open_start
    }
    pub fn open_end(&self) -> usize {
        self.open_end
    }
    pub fn is_foreign(&self) -> bool {
        self.foreign
    }
    pub fn is_empty(&self) -> bool {
        self.document.nodes().is_empty()
    }
    /// Whether it is words of one block, which join a line of words.
    pub fn is_inline(&self) -> bool {
        let slice = self.slice();
        match slice.content.as_slice() {
            [only] => {
                only.kind.is_inline()
                    || only.kind.holds_words() && self.open_start > 0 && self.open_end > 0
            }
            parts => !parts.is_empty() && parts.iter().all(|part| part.kind.is_inline()),
        }
    }
    pub fn to_html(&self) -> String {
        self.document.to_html()
    }

    /// The copy for programs that only take plain text: a blank line between
    /// paragraphs, a line for every item, a tab between cells.
    pub fn plain_text(&self) -> String {
        let mut text = String::new();
        write_text(self.document.nodes(), "", "\n\n", &mut text);
        text
    }

    /// Its words alone, to see whether they are an address.
    pub(super) fn words(&self) -> String {
        let mut text = self.document.editing_text();
        text.truncate(text.trim_end_matches('\n').len());
        text
    }

    /// The content as blocks of its own; loose words get a paragraph.
    pub(super) fn blocks(&self) -> Vec<Node> {
        let nodes = self.document.nodes();
        if nodes
            .iter()
            .any(|node| Part::block(node, Kind::Doc).is_none())
        {
            vec![Node::paragraph(nodes.to_vec())]
        } else {
            nodes.to_vec()
        }
    }

    /// A table of the cells this copy is made of. Words of a cell are none.
    pub(super) fn cells(&self) -> Option<Node> {
        let mut slice = self.slice();
        while let [only] = slice.content.as_slice()
            && ((slice.open_start > 0 && slice.open_end > 0) || only.kind == Kind::Table)
        {
            if only.kind == Kind::Table && slice.open_start.min(slice.open_end) == 0 {
                return Some(only.node());
            }
            slice.open_start -= 1;
            slice.open_end -= 1;
            slice.content = only.children().to_vec();
        }
        let rows = match slice.content.first()?.kind {
            Kind::Row => slice.content,
            Kind::Cell => vec![Part::empty(Kind::Row).holding(slice.content)],
            _ => return None,
        };
        Some(Part::empty(Kind::Table).holding(rows).node())
    }

    fn slice(&self) -> Slice {
        Slice::new(
            Part::loose(self.document.nodes()),
            self.open_start,
            self.open_end,
        )
    }

    /// The slice for a place in the manuscript. Another program does not say
    /// how its blocks belong together; the containers around the place do.
    pub(super) fn slice_for(&self, place: &Place) -> Slice {
        if self.foreign {
            let content = Part::loose(self.document.nodes());
            Slice::unmarked(fit::normalize_siblings(content, place))
        } else {
            self.slice()
        }
    }

    /// Interoperable HTML in the form the web editor writes and reads: the
    /// containers around a single block are named beside it, so that other
    /// programs get only the words.
    pub fn to_external_html(&self) -> Result<String, EditorError> {
        self.document.validate_html_limits()?;
        let mut slice = self.slice();
        let mut context = Vec::new();
        while slice.open_start > 1
            && slice.open_end > 1
            && let [only] = slice.content.as_slice()
            && only.children().len() == 1
            && let Some(name) = adopt::container_name(only.shell(), only.kind)
        {
            if let serde_json::Value::Array(name) = name {
                context.extend(name);
            }
            slice.content = only.children().to_vec();
            slice.open_start -= 1;
            slice.open_end -= 1;
        }
        let mut nodes = fit::nodes(&slice.content);
        let around: &[&str] = match slice.content.first().map(|part| part.kind) {
            Some(Kind::Row) => &["tbody", "table"],
            Some(Kind::Cell) => &["tr", "tbody", "table"],
            _ => &[],
        };
        for tag in around {
            nodes = vec![Node::element(super::ElementShell::html(*tag), nodes)];
        }
        if let Some(index) = nodes.iter().position(|node| node.as_element().is_some()) {
            let element = nodes[index].as_element().expect("element index");
            let mut shell = element.shell.clone();
            let wrappers = if around.is_empty() {
                String::new()
            } else {
                format!(" -{}", around.len())
            };
            shell.set_attr(
                "data-pm-slice",
                format!(
                    "{} {}{wrappers} {}",
                    slice.open_start,
                    slice.open_end,
                    serde_json::Value::Array(context),
                ),
            );
            nodes[index] = Node::element(shell, element.children.clone());
        }
        let external = RichDocument::new(nodes);
        external.validate_html_limits()?;
        Ok(external.to_html())
    }

    /// HTML from a browser, a word processor or another ProseMirror editor.
    pub fn from_external_html(html: &str) -> Result<Self, EditorError> {
        let (slice, foreign) = adopt::read(html)?;
        let mut fragment = Self::of(&slice, foreign);
        if foreign {
            let nodes = fragment.document.nodes().iter().map(table_commands::framed);
            fragment.document = RichDocument::new(nodes.collect());
        }
        fragment.document.validate_html_limits()?;
        Ok(fragment)
    }

    /// Only a user-triggered clipboard boundary serializes the selected tree.
    pub fn to_clipboard_metadata(&self) -> Result<String, EditorError> {
        self.document.validate_html_limits()?;
        let html = self.to_html();
        if html.len() > HTML_LIMITS.bytes {
            return Err(EditorError::HtmlTooLarge);
        }
        let metadata = serde_json::to_string(&ClipboardEnvelope {
            format: FORMAT.into(),
            version: VERSION,
            html,
            text: self.plain_text(),
            open_start: self.open_start,
            open_end: self.open_end,
        })
        .map_err(|_| {
            EditorError::UnsupportedStructure("The clipboard fragment could not be encoded")
        })?;
        if metadata.len() > MAX_METADATA_BYTES {
            return Err(EditorError::HtmlTooLarge);
        }
        Ok(metadata)
    }

    /// Unrelated, future, or stale metadata falls back to public plain text.
    /// A recognized malformed rich slice is rejected without editing.
    pub fn from_clipboard_metadata(
        metadata: &str,
        clipboard_text: &str,
    ) -> Result<Option<Self>, EditorError> {
        if metadata.len() > MAX_METADATA_BYTES {
            return Err(EditorError::HtmlTooLarge);
        }
        let Ok(envelope) = serde_json::from_str::<ClipboardEnvelope>(metadata) else {
            return Ok(None);
        };
        if envelope.format != FORMAT
            || envelope.version != VERSION
            || envelope.text != clipboard_text
        {
            return Ok(None);
        }
        let fragment = Self {
            document: RichDocument::from_html(&envelope.html)?,
            open_start: envelope.open_start,
            open_end: envelope.open_end,
            foreign: false,
        };
        let slice = fragment.slice();
        if slice.open_start != envelope.open_start || slice.open_end != envelope.open_end {
            return Err(EditorError::UnsupportedStructure(
                "The clipboard fragment is not cut where it says",
            ));
        }
        if fragment.plain_text() != envelope.text {
            return Err(EditorError::UnsupportedStructure(
                "The clipboard fragment does not match its plain text",
            ));
        }
        Ok(Some(fragment))
    }
}

fn write_text(nodes: &[Node], before: &str, between: &str, output: &mut String) {
    let mut gap = before;
    for node in nodes {
        let Some(element) = node.as_element() else {
            output.push_str(node.as_text().unwrap_or_default());
            continue;
        };
        match element.kind {
            NodeKind::NonContent => continue,
            NodeKind::List(_) => write_text(&element.children, gap, "\n", output),
            NodeKind::ListItem { .. } if !element.is_text_block => {
                write_text(&element.children, gap, "\n", output);
            }
            NodeKind::Table | NodeKind::TableSection => {
                write_text(&element.children, gap, "\n", output);
            }
            NodeKind::TableRow => write_text(&element.children, gap, "\t", output),
            NodeKind::TableCell { .. } if !element.is_text_block => {
                write_text(&element.children, gap, "\n", output);
            }
            NodeKind::BlockQuote => write_text(&element.children, gap, "\n\n", output),
            NodeKind::UnknownBlock if !element.is_text_block => {
                write_text(&element.children, gap, "\n\n", output);
            }
            // A rule or a page break is no line of words.
            NodeKind::HorizontalRule | NodeKind::PageBreak => continue,
            ref kind => {
                if kind.is_block() || element.is_text_block {
                    output.push_str(gap);
                }
                output.push_str(&RichDocument::new(vec![node.clone()]).plain_text());
            }
        }
        gap = between;
    }
}

impl RichDocument {
    /// The selected piece with every container around it. Chosen cells are
    /// copied as a table of their own.
    pub fn copy_fragment(&self, range: Range<usize>) -> Result<RichFragment, EditorError> {
        if range.start > range.end || range.end > self.text_len() {
            return Err(EditorError::SelectionOutOfBounds {
                position: range.start.max(range.end),
                length: self.text_len(),
            });
        }
        if range.is_empty() {
            return Err(EditorError::UnsupportedStructure(
                "Select text or an object to copy",
            ));
        }
        if let Some(table) = tables::copied(self, &range) {
            return Ok(RichFragment {
                document: RichDocument::new(vec![table]),
                open_start: 0,
                open_end: 0,
                foreign: false,
            });
        }
        let page = Page::open(self, range);
        if page.from >= page.to {
            return Err(EditorError::MissingTextBlock);
        }
        Ok(RichFragment::of(&page.copied(), false))
    }
}
