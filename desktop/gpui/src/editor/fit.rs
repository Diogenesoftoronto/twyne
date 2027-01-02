//! Fitting copied content into the manuscript.
//!
//! What a writer copies is a piece of a tree whose first and last blocks may be
//! cut open: half a paragraph, the halves of two list items. What becomes of it
//! depends on the place it is pasted in: items join a list, a heading takes the
//! place of an empty paragraph, a quote breaks the paragraph it lands in. The
//! web editor leaves this to ProseMirror's `replaceRange`; these are the same
//! rules on the native tree, so that both editors answer a paste alike.
//!
//! Positions in this file count as ProseMirror's do, one step into and one out
//! of every block, but in scalars instead of UTF-16 units.

use std::{cell::OnceCell, collections::VecDeque};

use super::{
    Element, ElementShell, ListKind, Node, NodeKind, RichDocument, RunContent, Selection,
    code_block,
    model::{InlineFragment, nodes_from_fragments},
    transaction::list_shell,
};

/// What a part is, as far as it decides where the part may stand.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Kind {
    Doc,
    Paragraph,
    Heading,
    /// A block of words with a role this editor does not know.
    Role,
    Code,
    Quote,
    Bullets,
    Numbers,
    Tasks,
    Item,
    Task,
    Table,
    Row,
    Cell,
    /// A container this editor does not know.
    Container,
    /// A block without words: a picture, a rule, an equation.
    Object,
    Words,
    /// Something in a line of words: a break, a note, an equation.
    Inline,
    /// Comments and page metadata, which stand anywhere and count for nothing.
    Aside,
}

/// The kinds a missing wrapper is looked for among, in the web schema's order.
const WRAPPERS: [Kind; 12] = [
    Kind::Paragraph,
    Kind::Quote,
    Kind::Bullets,
    Kind::Heading,
    Kind::Item,
    Kind::Numbers,
    Kind::Table,
    Kind::Row,
    Kind::Cell,
    Kind::Tasks,
    Kind::Task,
    Kind::Code,
];

impl Kind {
    pub(super) fn is_block(self) -> bool {
        matches!(
            self,
            Self::Paragraph
                | Self::Heading
                | Self::Role
                | Self::Code
                | Self::Quote
                | Self::Bullets
                | Self::Numbers
                | Self::Tasks
                | Self::Table
                | Self::Container
                | Self::Object
        )
    }

    pub(super) fn is_inline(self) -> bool {
        matches!(self, Self::Words | Self::Inline)
    }

    pub(super) fn is_leaf(self) -> bool {
        self.is_inline() || matches!(self, Self::Object | Self::Aside)
    }

    pub(super) fn holds_words(self) -> bool {
        matches!(
            self,
            Self::Paragraph | Self::Heading | Self::Role | Self::Code
        )
    }

    /// Kinds that stay what they are when their whole content is replaced, and
    /// that come along when their content is copied.
    fn defines(self) -> bool {
        matches!(
            self,
            Self::Heading | Self::Role | Self::Code | Self::Quote | Self::Item | Self::Task
        )
    }

    pub(super) fn isolates(self) -> bool {
        matches!(self, Self::Table | Self::Cell)
    }

    /// Whether some content could stand in both.
    fn shares_content_with(self, other: Self) -> bool {
        let first = |kind: Self| {
            [Self::Words, Self::Object]
                .into_iter()
                .chain(WRAPPERS)
                .filter(move |content| Match::start(kind).accepts(*content))
        };
        self == other || first(self).any(|content| first(other).any(|same| same == content))
    }

    fn shell(self) -> ElementShell {
        match self {
            Self::Bullets => list_shell(ListKind::Bullet),
            Self::Numbers => list_shell(ListKind::Ordered),
            Self::Tasks => list_shell(ListKind::Task),
            Self::Task => {
                let mut shell = ElementShell::html("li");
                shell.set_attr("data-type", "taskItem");
                shell.set_attr("data-checked", "false");
                shell
            }
            Self::Item => ElementShell::html("li"),
            Self::Heading => ElementShell::html("h1"),
            Self::Code => ElementShell::html("pre"),
            Self::Quote => ElementShell::html("blockquote"),
            Self::Table => ElementShell::html("table"),
            Self::Row => ElementShell::html("tr"),
            Self::Cell => ElementShell::html("td"),
            Self::Container => ElementShell::html("div"),
            _ => ElementShell::html("p"),
        }
    }
}

/// How far the content of a block has come: what may follow, and whether it
/// may end here.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) struct Match {
    of: Kind,
    begun: bool,
}

impl Match {
    pub(super) fn start(of: Kind) -> Self {
        Self { of, begun: false }
    }

    /// The state before the child at `index`.
    fn at(part: &Part, index: usize) -> Self {
        Self {
            of: part.kind,
            begun: part.children()[..index]
                .iter()
                .any(|child| child.kind != Kind::Aside),
        }
    }

    fn accepts(self, kind: Kind) -> bool {
        match self.of {
            Kind::Doc | Kind::Quote | Kind::Cell | Kind::Container => kind.is_block(),
            Kind::Item | Kind::Task if self.begun => kind.is_block(),
            Kind::Item | Kind::Task => kind == Kind::Paragraph,
            Kind::Paragraph | Kind::Heading | Kind::Role => kind.is_inline(),
            Kind::Code => kind == Kind::Words,
            Kind::Bullets | Kind::Numbers => kind == Kind::Item,
            Kind::Tasks => kind == Kind::Task,
            Kind::Table => kind == Kind::Row,
            Kind::Row => kind == Kind::Cell,
            Kind::Object | Kind::Words | Kind::Inline | Kind::Aside => false,
        }
    }

    pub(super) fn after(self, kind: Kind) -> Option<Self> {
        if kind == Kind::Aside {
            return Some(self);
        }
        self.accepts(kind).then_some(Self {
            begun: true,
            ..self
        })
    }

    fn through(self, parts: &[Part]) -> Option<Self> {
        parts
            .iter()
            .try_fold(self, |state, part| state.after(part.kind))
    }

    /// Whether the content may end here.
    fn is_complete(self) -> bool {
        self.missing().is_none()
    }

    /// What has to come first.
    fn missing(self) -> Option<Kind> {
        if self.begun {
            return None;
        }
        match self.of {
            Kind::Doc | Kind::Quote | Kind::Cell | Kind::Container | Kind::Item | Kind::Task => {
                Some(Kind::Paragraph)
            }
            Kind::Bullets | Kind::Numbers => Some(Kind::Item),
            Kind::Tasks => Some(Kind::Task),
            Kind::Table => Some(Kind::Row),
            _ => None,
        }
    }

    /// Empty parts that must stand here before `parts` can follow, or `None`
    /// when they never can. With `to_end` the content has to be complete then.
    pub(super) fn fill_before(self, parts: &[Part], to_end: bool) -> Option<Vec<Part>> {
        let fits = |state: Self| {
            state
                .through(parts)
                .is_some_and(|end| !to_end || end.is_complete())
        };
        if fits(self) {
            return Some(Vec::new());
        }
        let missing = self.missing()?;
        fits(self.after(missing)?).then(|| vec![Part::filled(missing)])
    }

    /// The shortest chain of wrappers in which `kind` may follow here.
    pub(super) fn wrapping(self, kind: Kind) -> Option<Vec<Kind>> {
        let mut seen = Vec::new();
        let mut active = VecDeque::from([(self, Vec::new())]);
        while let Some((state, route)) = active.pop_front() {
            if state.after(kind).is_some() {
                return Some(route);
            }
            for wrapper in WRAPPERS {
                let Some(next) = state.after(wrapper) else {
                    continue;
                };
                if !seen.contains(&wrapper) && (route.is_empty() || next.is_complete()) {
                    seen.push(wrapper);
                    let mut route: Vec<_> = route.clone();
                    route.push(wrapper);
                    active.push_back((Self::start(wrapper), route));
                }
            }
        }
        None
    }
}

/// A piece of the manuscript that remembers the node it was read from, so that
/// what a paste does not touch stays the very same node.
#[derive(Clone, Debug)]
pub(super) struct Part {
    pub(super) kind: Kind,
    shell: ElementShell,
    /// The paragraph HTML leaves out around the only words of an item or cell.
    implied: bool,
    leaf: Option<InlineFragment>,
    source: Option<Node>,
    intact: bool,
    /// The part of the table a row stands in, by its place among its children.
    section: Option<(usize, ElementShell)>,
    children: OnceCell<Vec<Part>>,
}

impl Part {
    pub(super) fn new(kind: Kind, shell: ElementShell, children: Vec<Self>) -> Self {
        Self {
            kind,
            shell,
            implied: false,
            leaf: None,
            source: None,
            intact: false,
            section: None,
            children: OnceCell::from(children),
        }
    }

    /// The caption of a table, its column widths, and the like.
    pub(super) fn aside(node: Node) -> Self {
        Self {
            source: Some(node),
            intact: true,
            children: OnceCell::new(),
            ..Self::new(Kind::Aside, ElementShell::html("caption"), Vec::new())
        }
    }

    pub(super) fn leaf(fragment: InlineFragment) -> Self {
        let kind = match &fragment.content {
            RunContent::Text(_) => Kind::Words,
            RunContent::Comment(_) => Kind::Aside,
            RunContent::Object(node) if node.projection_len() == 0 => Kind::Aside,
            RunContent::Object(_) | RunContent::HardBreak => Kind::Inline,
        };
        Self {
            leaf: Some(fragment),
            ..Self::new(kind, ElementShell::html("span"), Vec::new())
        }
    }

    pub(super) fn words(text: &str, wrappers: Vec<ElementShell>) -> Self {
        Self::leaf(InlineFragment {
            content: RunContent::Text(text.into()),
            wrappers,
        })
    }

    /// An empty wrapper of its kind.
    pub(super) fn empty(kind: Kind) -> Self {
        Self::new(kind, kind.shell(), Vec::new())
    }

    /// The least valid content of its kind.
    fn filled(kind: Kind) -> Self {
        let children = Match::start(kind)
            .missing()
            .map(Self::filled)
            .into_iter()
            .collect();
        Self::new(kind, kind.shell(), children)
    }

    /// Code, in the frame that may name its language.
    pub(super) fn code(shell: &ElementShell, children: &[Node]) -> Self {
        let mut frame = ElementShell::html("code");
        let language = children
            .iter()
            .find_map(Node::as_element)
            .and_then(|element| element.shell.attr("class"))
            .and_then(|class| {
                class
                    .split_whitespace()
                    .find(|class| class.starts_with("language-"))
            });
        if let Some(language) = language {
            frame.set_attr("class", language);
        }
        Self {
            source: Some(Node::element(
                shell.clone(),
                vec![Node::element(frame, Vec::new())],
            )),
            ..Self::new(Kind::Code, shell.clone(), Vec::new())
        }
    }

    /// Copied content, in which words may stand without a block.
    pub(super) fn loose(nodes: &[Node]) -> Vec<Self> {
        let mut parts = Vec::with_capacity(nodes.len());
        for node in nodes {
            match Self::block(node, Kind::Doc) {
                Some(part) if part.kind == Kind::Aside => {}
                Some(part) => parts.push(part),
                None => parts.extend(
                    super::model::inline_fragments(std::slice::from_ref(node))
                        .into_iter()
                        .map(Self::leaf),
                ),
            }
        }
        parts
    }

    /// A block, or `None` for something that stands in a line of words.
    pub(super) fn block(node: &Node, parent: Kind) -> Option<Self> {
        let kind = match node.as_element() {
            None if node.as_text().is_some() => return None,
            None => Kind::Aside,
            Some(element) => match element.kind {
                NodeKind::Paragraph => Kind::Paragraph,
                NodeKind::Heading(_) => Kind::Heading,
                NodeKind::CodeBlock => Kind::Code,
                NodeKind::BlockQuote => Kind::Quote,
                NodeKind::List(ListKind::Bullet) => Kind::Bullets,
                NodeKind::List(ListKind::Ordered) => Kind::Numbers,
                NodeKind::List(ListKind::Task) => Kind::Tasks,
                NodeKind::ListItem { task } => match parent {
                    Kind::Tasks => Kind::Task,
                    Kind::Bullets | Kind::Numbers => Kind::Item,
                    _ if task => Kind::Task,
                    _ => Kind::Item,
                },
                NodeKind::Table => Kind::Table,
                NodeKind::TableRow => Kind::Row,
                NodeKind::TableCell { .. } => Kind::Cell,
                NodeKind::UnknownBlock if element.is_text_block => Kind::Role,
                NodeKind::UnknownBlock | NodeKind::TableSection => Kind::Container,
                NodeKind::NonContent => Kind::Aside,
                NodeKind::Opaque if element.shell.tag != "span" => Kind::Object,
                _ if element.kind.is_block() => Kind::Object,
                _ => return None,
            },
        };
        let shell = node
            .as_element()
            .map_or_else(|| kind.shell(), |element| element.shell.clone());
        Some(Self {
            source: Some(node.clone()),
            intact: true,
            children: OnceCell::new(),
            ..Self::new(kind, shell, Vec::new())
        })
    }

    /// The blocks of a container. Words between them get a paragraph.
    fn blocks(nodes: &[Node], parent: Kind) -> Vec<Self> {
        fn settle(loose: &mut Vec<Node>, parts: &mut Vec<Part>) {
            if !loose.is_empty() {
                parts.push(Part::implied(&std::mem::take(loose)));
            }
        }
        let mut parts = Vec::with_capacity(nodes.len());
        let mut loose = Vec::new();
        for node in nodes {
            if let Some(part) = Self::block(node, parent) {
                settle(&mut loose, &mut parts);
                parts.push(part);
            } else {
                loose.push(node.clone());
            }
        }
        settle(&mut loose, &mut parts);
        parts
    }

    fn implied(words: &[Node]) -> Self {
        let words = super::model::inline_fragments(words)
            .into_iter()
            .map(Self::leaf)
            .collect();
        Self {
            implied: true,
            ..Self::new(Kind::Paragraph, ElementShell::html("p"), words)
        }
    }

    pub(super) fn children(&self) -> &[Self] {
        self.children.get_or_init(|| self.read())
    }

    fn read(&self) -> Vec<Self> {
        let Some(element) = self.source.as_ref().and_then(Node::as_element) else {
            return Vec::new();
        };
        if self.kind.is_leaf() {
            return Vec::new();
        }
        if self.kind == Kind::Table {
            return rows(element);
        }
        if !element.is_text_block {
            return Self::blocks(&element.children, self.kind);
        }
        if self.kind.holds_words() {
            code_block::words(element)
                .into_iter()
                .map(Self::leaf)
                .collect()
        } else {
            vec![Self::implied(&element.children)]
        }
    }

    /// The same part around other children.
    pub(super) fn holding(&self, children: Vec<Self>) -> Self {
        Self {
            kind: self.kind,
            shell: self.shell.clone(),
            implied: self.implied,
            leaf: self.leaf.clone(),
            source: self.source.clone(),
            intact: false,
            section: self.section.clone(),
            children: OnceCell::from(children),
        }
    }

    pub(super) fn fragment(&self) -> Option<&InlineFragment> {
        self.leaf.as_ref()
    }

    pub(super) fn shell(&self) -> &ElementShell {
        &self.shell
    }

    pub(super) fn shell_mut(&mut self) -> &mut ElementShell {
        self.intact = false;
        &mut self.shell
    }

    /// Something in a line of words, with these marks.
    pub(super) fn marked(mut self, marks: &[ElementShell]) -> Self {
        if let Some(leaf) = &mut self.leaf {
            leaf.wrappers = marks.to_vec();
        }
        self
    }

    fn is_marked(&self) -> bool {
        self.leaf
            .as_ref()
            .is_some_and(|leaf| !leaf.wrappers.is_empty())
    }

    fn unmarked(&self) -> Self {
        let mut part = self.clone();
        if let Some(leaf) = &mut part.leaf {
            leaf.wrappers.clear();
        }
        part
    }

    fn same_markup(&self, other: &Self) -> bool {
        self.kind == other.kind && self.shell == other.shell
    }

    /// The steps it takes to pass this part.
    pub(super) fn size(&self) -> usize {
        match (&self.leaf, self.kind) {
            (Some(leaf), _) => leaf.len(),
            (None, Kind::Object) => 1,
            (None, Kind::Aside) => 0,
            _ => self.content_size() + 2,
        }
    }

    pub(super) fn content_size(&self) -> usize {
        match &self.source {
            Some(node) if self.intact && self.kind.holds_words() => node.projection_len() - 1,
            _ => sizes(self.children()),
        }
    }

    /// Its length in the editor's own offsets.
    fn length(&self) -> usize {
        match (&self.leaf, &self.source) {
            (Some(leaf), _) => leaf.len(),
            (None, Some(node)) if self.intact => node.projection_len(),
            _ => {
                self.children().iter().map(Self::length).sum::<usize>()
                    + usize::from(self.kind.holds_words())
            }
        }
    }

    /// The UTF-16 units its words take beyond their scalars.
    fn surplus(&self) -> usize {
        match (&self.leaf, &self.source) {
            (
                Some(InlineFragment {
                    content: RunContent::Text(text),
                    ..
                }),
                _,
            ) => text
                .chars()
                .filter(|character| character.len_utf16() == 2)
                .count(),
            (Some(_), _) => 0,
            (None, Some(node)) if self.intact => {
                node.projection_len_utf16() - node.projection_len()
            }
            _ => self.children().iter().map(Self::surplus).sum(),
        }
    }

    fn can_replace(&self, from: usize, to: usize, parts: &[Self]) -> bool {
        Match::at(self, from)
            .through(parts)
            .and_then(|state| state.through(&self.children()[to..]))
            .is_some_and(Match::is_complete)
            && (self.kind != Kind::Code || !parts.iter().any(Self::is_marked))
    }

    /// The first `length` scalars of some words.
    fn head(&self, length: usize) -> Self {
        self.cut_words(0, length)
    }

    fn tail(&self, start: usize) -> Self {
        self.cut_words(start, usize::MAX)
    }

    fn cut_words(&self, start: usize, end: usize) -> Self {
        let mut part = self.clone();
        if let Some(leaf) = &mut part.leaf
            && let RunContent::Text(text) = &leaf.content
        {
            let words: String = text.chars().skip(start).take(end - start).collect();
            leaf.content = RunContent::Text(words.into());
        }
        part
    }

    pub(super) fn node(&self) -> Node {
        if self.intact
            && let Some(node) = &self.source
        {
            return node.clone();
        }
        let children = match self.kind {
            Kind::Table => sections(self.children()),
            Kind::Code => {
                let words = fragments(self.children());
                let origin = self
                    .source
                    .as_ref()
                    .and_then(Node::as_element)
                    .filter(|element| element.kind == NodeKind::CodeBlock);
                let block = origin.cloned().unwrap_or_else(|| Element {
                    shell: self.shell.clone(),
                    kind: NodeKind::CodeBlock,
                    children: Vec::new(),
                    is_text_block: true,
                });
                return code_block::holding(&block, &words);
            }
            kind if kind.holds_words() => nodes_from_fragments(&fragments(self.children())),
            _ => match self.children() {
                [only] if only.implied => nodes_from_fragments(&fragments(only.children())),
                parts => nodes(parts),
            },
        };
        Node::element(self.shell.clone(), children)
    }
}

fn fragments(parts: &[Part]) -> Vec<InlineFragment> {
    parts.iter().filter_map(|part| part.leaf.clone()).collect()
}

/// Parts as nodes. Words that stand among them keep their marks.
pub(super) fn nodes(parts: &[Part]) -> Vec<Node> {
    let mut result = Vec::with_capacity(parts.len());
    let mut loose = Vec::new();
    for part in parts {
        if let Some(fragment) = &part.leaf {
            loose.push(fragment.clone());
        } else {
            result.extend(nodes_from_fragments(&std::mem::take(&mut loose)));
            result.push(part.node());
        }
    }
    result.extend(nodes_from_fragments(&loose));
    result
}

/// A table's rows, whatever part of the table they stand in.
fn rows(table: &Element) -> Vec<Part> {
    let mut parts = Vec::new();
    for (index, node) in table.children.iter().enumerate() {
        match node.as_element() {
            Some(section) if section.kind == NodeKind::TableSection => {
                for row in Part::blocks(&section.children, Kind::Table) {
                    parts.push(Part {
                        section: Some((index, section.shell.clone())),
                        ..row
                    });
                }
            }
            Some(element) if element.kind == NodeKind::TableRow => {
                parts.extend(Part::block(node, Kind::Table));
            }
            _ => parts.push(Part::aside(node.clone())),
        }
    }
    parts
}

/// The rows of a table back in the parts they came from. New rows join the
/// part before them.
fn sections(parts: &[Part]) -> Vec<Node> {
    let mut result: Vec<Node> = Vec::new();
    let mut open: Option<((usize, ElementShell), Vec<Node>)> = None;
    let direct = parts
        .iter()
        .any(|part| part.kind == Kind::Row && part.section.is_none() && part.source.is_some());
    let close = |open: &mut Option<((usize, ElementShell), Vec<Node>)>, result: &mut Vec<Node>| {
        if let Some(((_, shell), rows)) = open.take() {
            result.push(Node::element(shell, rows));
        }
    };
    for part in parts {
        let section = match (&part.section, &open) {
            (Some(section), _) => Some(section.clone()),
            (None, Some((section, _))) => Some(section.clone()),
            (None, None) if part.kind == Kind::Row && !direct => {
                Some((usize::MAX, ElementShell::html("tbody")))
            }
            (None, None) => None,
        };
        let Some(section) = section else {
            result.push(part.node());
            continue;
        };
        if open
            .as_ref()
            .is_some_and(|(current, _)| *current != section)
        {
            close(&mut open, &mut result);
        }
        open.get_or_insert_with(|| (section, Vec::new()))
            .1
            .push(part.node());
    }
    close(&mut open, &mut result);
    result
}

pub(super) fn sizes(parts: &[Part]) -> usize {
    parts.iter().map(Part::size).sum()
}

/// A place in a tree, with every container around it.
#[derive(Clone)]
pub(super) struct Place<'a> {
    pub(super) at: usize,
    levels: Vec<Level<'a>>,
}

#[derive(Clone, Copy)]
struct Level<'a> {
    node: &'a Part,
    index: usize,
    /// Where the node's content begins.
    start: usize,
    /// Where its child at `index` begins.
    child: usize,
}

impl<'a> Place<'a> {
    pub(super) fn of(root: &'a Part, at: usize) -> Self {
        let mut levels = Vec::new();
        let (mut node, mut start) = (root, 0);
        loop {
            let children = node.children();
            let (mut index, mut child) = (0, start);
            if at == start + node.content_size() && at > start {
                (index, child) = (children.len(), at);
            } else if at > start {
                for part in children {
                    let end = child + part.size();
                    if end > at {
                        break;
                    }
                    index += 1;
                    child = end;
                    if end == at {
                        break;
                    }
                }
            }
            levels.push(Level {
                node,
                index,
                start,
                child,
            });
            let Some(inner) = children.get(index).filter(|_| child < at) else {
                break;
            };
            if inner.kind.is_leaf() {
                break;
            }
            (node, start) = (inner, child + 1);
        }
        Self { at, levels }
    }

    pub(super) fn depth(&self) -> usize {
        self.levels.len() - 1
    }

    pub(super) fn node(&self, depth: usize) -> &'a Part {
        self.levels[depth].node
    }

    pub(super) fn parent(&self) -> &'a Part {
        self.node(self.depth())
    }

    pub(super) fn index(&self, depth: usize) -> usize {
        self.levels[depth].index
    }

    /// Scalars of the words the place lies in that come before it.
    fn cut(&self) -> usize {
        self.at - self.levels[self.depth()].child
    }

    fn index_after(&self, depth: usize) -> usize {
        let whole = depth == self.depth() && self.cut() == 0;
        self.index(depth) + usize::from(!whole)
    }

    pub(super) fn start(&self, depth: usize) -> usize {
        self.levels[depth].start
    }

    pub(super) fn end(&self, depth: usize) -> usize {
        self.start(depth) + self.node(depth).content_size()
    }

    pub(super) fn before(&self, depth: usize) -> usize {
        if depth > self.depth() {
            self.at
        } else {
            self.start(depth) - 1
        }
    }

    pub(super) fn after(&self, depth: usize) -> usize {
        if depth > self.depth() {
            self.at
        } else {
            self.end(depth) + 1
        }
    }

    /// The same place in the editor's own offsets.
    fn offset(&self) -> usize {
        self.levels
            .iter()
            .map(|level| {
                level.node.children()[..level.index]
                    .iter()
                    .map(Part::length)
                    .sum::<usize>()
            })
            .sum::<usize>()
            + self.cut()
    }

    /// Everything before the place; the containers around it are left open.
    fn left(&self, depth: usize) -> Vec<Part> {
        let (children, index) = (self.node(depth).children(), self.index(depth));
        let mut parts = children[..index].to_vec();
        if depth < self.depth() {
            parts.push(children[index].holding(self.left(depth + 1)));
        } else if self.cut() > 0 {
            parts.push(children[index].head(self.cut()));
        }
        parts
    }

    /// Everything from the place on.
    fn right(&self, depth: usize) -> Vec<Part> {
        let (children, index) = (self.node(depth).children(), self.index(depth));
        let mut parts = Vec::with_capacity(children.len() - index);
        if depth < self.depth() {
            parts.push(children[index].holding(self.right(depth + 1)));
        } else if self.cut() > 0 {
            parts.push(children[index].tail(self.cut()));
        } else {
            return children[index..].to_vec();
        }
        parts.extend_from_slice(&children[index + 1..]);
        parts
    }
}

/// Two halves of a tree joined where `open` containers were cut.
fn join(mut left: Vec<Part>, mut right: Vec<Part>, open: usize) -> Vec<Part> {
    if open > 0 && !left.is_empty() && !right.is_empty() {
        let first = right.remove(0);
        let last = left.pop().expect("a last part");
        left.push(last.holding(join(
            last.children().to_vec(),
            first.children().to_vec(),
            open - 1,
        )));
    }
    left.extend(right);
    left
}

/// Copied content, with how many blocks were cut open at its start and end.
#[derive(Clone, Debug, Default)]
pub(super) struct Slice {
    pub(super) content: Vec<Part>,
    pub(super) open_start: usize,
    pub(super) open_end: usize,
}

impl Slice {
    pub(super) fn new(content: Vec<Part>, open_start: usize, open_end: usize) -> Self {
        let open_start = open_start.min(depth_of_open(&content, Edge::Start));
        let open_end = open_end.min(depth_of_open(&content, Edge::End));
        Self {
            content,
            open_start,
            open_end,
        }
    }

    pub(super) fn size(&self) -> usize {
        sizes(&self.content).saturating_sub(self.open_start + self.open_end)
    }

    /// Cut out what lies between two positions, with all its containers.
    pub(super) fn between(doc: &Part, from: usize, to: usize) -> Self {
        fn cut(parts: &[Part], from: usize, to: usize) -> Vec<Part> {
            let mut result = Vec::new();
            let mut start = 0;
            for part in parts {
                let end = start + part.size();
                if part.kind != Kind::Aside && end > from && start < to {
                    result.push(if start >= from && end <= to {
                        part.clone()
                    } else if part.kind.is_leaf() {
                        part.cut_words(from.saturating_sub(start), to - start)
                    } else {
                        part.holding(cut(
                            part.children(),
                            from.saturating_sub(start + 1),
                            (to - start - 1).min(part.content_size()),
                        ))
                    });
                }
                start = end;
            }
            result
        }
        let depth = |at| Place::of(doc, at).depth();
        Self {
            content: cut(doc.children(), from, to),
            open_start: depth(from),
            open_end: depth(to),
        }
    }

    /// Close the slice down to these depths; what must not be empty is filled.
    pub(super) fn closed(mut self, open_start: usize, open_end: usize) -> Self {
        if open_start < self.open_start {
            self.content = close_range(
                &self.content,
                Edge::Start,
                open_start..self.open_start,
                0,
                self.open_end,
            );
            self.open_start = open_start;
        }
        if open_end < self.open_end {
            self.content = close_range(&self.content, Edge::End, open_end..self.open_end, 0, 0);
            self.open_end = open_end;
        }
        self
    }

    /// Content that did not say where it was cut. Its outer blocks count as
    /// open, but a table and its cells stay whole.
    pub(super) fn unmarked(content: Vec<Part>) -> Self {
        let depth = |edge: Edge| {
            let mut depth = 0;
            let mut parts = content.as_slice();
            while let Some(part) = edge.of(parts)
                && !part.kind.is_leaf()
                && !part.kind.isolates()
            {
                depth += 1;
                parts = part.children();
            }
            depth
        };
        let (open_start, open_end) = (depth(Edge::Start), depth(Edge::End));
        Self::new(
            content.clone(),
            depth_of_open(&content, Edge::Start),
            depth_of_open(&content, Edge::End),
        )
        .closed(open_start, open_end)
    }

    /// The only node of a closed slice.
    fn single(&self) -> Option<&Part> {
        match self.content.as_slice() {
            [only] if self.open_start == 0 && self.open_end == 0 => Some(only),
            _ => None,
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Edge {
    Start,
    End,
}

impl Edge {
    fn of(self, parts: &[Part]) -> Option<&Part> {
        match self {
            Self::Start => parts.first(),
            Self::End => parts.last(),
        }
    }
}

fn depth_of_open(parts: &[Part], edge: Edge) -> usize {
    let mut depth = 0;
    let mut parts = parts;
    while let Some(part) = edge.of(parts)
        && !part.kind.is_leaf()
    {
        depth += 1;
        parts = part.children();
    }
    depth
}

fn close_range(
    parts: &[Part],
    edge: Edge,
    depths: std::ops::Range<usize>,
    depth: usize,
    open_end: usize,
) -> Vec<Part> {
    let mut parts = parts.to_vec();
    let open_end = if parts.len() > 1 { 0 } else { open_end };
    let index = if edge == Edge::Start {
        0
    } else {
        parts.len().saturating_sub(1)
    };
    let Some(part) = parts.get(index).cloned() else {
        return parts;
    };
    let mut inner = part.children().to_vec();
    if depth + 1 < depths.end {
        inner = close_range(&inner, edge, depths.clone(), depth + 1, open_end);
    }
    if depth >= depths.start {
        let start = Match::start(part.kind);
        if edge == Edge::Start {
            let mut filled = start
                .fill_before(&inner, open_end <= depth)
                .unwrap_or_default();
            filled.append(&mut inner);
            inner = filled;
        } else {
            let state = Match {
                begun: inner.iter().any(|part| part.kind != Kind::Aside),
                ..start
            };
            inner.extend(state.fill_before(&[], true).unwrap_or_default());
        }
    }
    parts[index] = part.holding(inner);
    parts
}

/// Siblings from another program that fit nowhere as they stand get the
/// wrappers they need in the containers around the caret.
pub(super) fn normalize_siblings(content: Vec<Part>, place: &Place) -> Vec<Part> {
    if content.len() < 2 {
        return content;
    }
    'depths: for depth in (0..=place.depth()).rev() {
        let parent = place.node(depth);
        let mut state = Match::at(parent, place.index(depth));
        let mut last_wrap: Vec<Kind> = Vec::new();
        let mut result: Vec<Part> = Vec::new();
        for part in &content {
            let Some(wrap) = state.wrapping(part.kind) else {
                continue 'depths;
            };
            let joined = result.last().and_then(|sibling| {
                (!last_wrap.is_empty())
                    .then(|| add_to_sibling(&wrap, &last_wrap, part, sibling, 0))
                    .flatten()
            });
            if let Some(joined) = joined {
                *result.last_mut().expect("a sibling") = joined;
                continue;
            }
            if let Some(last) = result.last_mut() {
                *last = close_right(last, last_wrap.len());
            }
            let wrapped = with_wrappers(part.clone(), &wrap);
            state = state.after(wrapped.kind).unwrap_or(state);
            result.push(wrapped);
            last_wrap = wrap;
        }
        return result;
    }
    content
}

fn with_wrappers(part: Part, wrap: &[Kind]) -> Part {
    wrap.iter()
        .rev()
        .fold(part, |part, kind| Part::empty(*kind).holding(vec![part]))
}

fn add_to_sibling(
    wrap: &[Kind],
    last_wrap: &[Kind],
    part: &Part,
    sibling: &Part,
    depth: usize,
) -> Option<Part> {
    if wrap.get(depth)? != last_wrap.get(depth)? {
        return None;
    }
    let mut children = sibling.children().to_vec();
    if let Some(last) = children.last_mut()
        && let Some(inner) = add_to_sibling(wrap, last_wrap, part, last, depth + 1)
    {
        *last = inner;
        return Some(sibling.holding(children));
    }
    let next = wrap.get(depth + 1).copied().unwrap_or(part.kind);
    Match::at(sibling, children.len()).after(next)?;
    children.push(with_wrappers(part.clone(), &wrap[depth + 1..]));
    Some(sibling.holding(children))
}

fn close_right(part: &Part, depth: usize) -> Part {
    if depth == 0 {
        return part.clone();
    }
    let mut children = part.children().to_vec();
    if let Some(last) = children.last_mut() {
        *last = close_right(last, depth - 1);
    }
    let state = Match::at(part, part.children().len());
    children.extend(state.fill_before(&[], true).unwrap_or_default());
    part.holding(children)
}

/// A changed document, and where the content that followed the change begins.
pub(super) struct Replaced {
    pub(super) doc: Part,
    pub(super) end: usize,
    /// UTF-16 units the change put in and took out, counted as positions.
    pub(super) counts: (usize, usize),
}

/// A place found for a piece of the slice.
struct Fit {
    slice_depth: usize,
    frontier_depth: usize,
    has_parent: bool,
    inject: Vec<Part>,
    wrap: Vec<Kind>,
}

/// Places a slice into a gap, node by node. `frontier` holds the containers
/// that are open at the end of what has been placed so far.
struct Fitter<'a> {
    doc: &'a Part,
    from: Place<'a>,
    to: Place<'a>,
    unplaced: Slice,
    placed: Vec<Part>,
    frontier: Vec<Match>,
}

impl<'a> Fitter<'a> {
    fn new(doc: &'a Part, from: Place<'a>, to: Place<'a>, slice: Slice) -> Self {
        let frontier = (0..=from.depth())
            .map(|depth| Match::at(from.node(depth), from.index_after(depth)))
            .collect();
        let placed = (1..=from.depth()).rev().fold(Vec::new(), |placed, depth| {
            vec![from.node(depth).holding(placed)]
        });
        Self {
            doc,
            from,
            to,
            unplaced: slice,
            placed,
            frontier,
        }
    }

    fn depth(&self) -> usize {
        self.frontier.len() - 1
    }

    fn fit(mut self) -> Option<Replaced> {
        while self.unplaced.size() > 0 {
            if let Some(fit) = self.find() {
                self.place(fit);
            } else if !self.open_more() {
                self.drop_node();
            }
        }
        let moved = self.words_to_move();
        let placed_size = sizes(&self.placed) - self.depth() - self.from.depth();
        let mut to = self.to.clone();
        if let Some(after) = moved {
            // The words behind the gap move into the last placed block.
            let words = self.to.right(self.to.depth());
            let depth = self.depth();
            add_to(&mut self.placed, depth, words);
            to = Place::of(self.doc, after);
        }
        let to = self.close(to)?;
        let size = sizes(&self.placed) - self.from.depth() - to.depth();
        if moved.is_none() && size == 0 && self.from.at == self.to.at {
            return None;
        }
        let end = self.from.at + if moved.is_some() { placed_size } else { size };
        let surplus: usize = self.placed.iter().map(Part::surplus).sum();
        let removed = Slice::between(self.doc, self.from.at, self.to.at);
        let counts = (
            if moved.is_some() {
                let kept = self.to.end(self.to.depth()) - self.to.at;
                size - kept
            } else {
                size
            } + surplus,
            to.at - self.from.at + removed.content.iter().map(Part::surplus).sum::<usize>(),
        );
        let (open_start, open_end) = (self.from.depth(), to.depth());
        let left = join(self.from.left(0), self.placed, open_start);
        Some(Replaced {
            doc: self.doc.holding(join(left, to.right(0), open_end)),
            end,
            counts,
        })
    }

    fn find(&self) -> Option<Fit> {
        let slice = &self.unplaced;
        let mut start_depth = slice.open_start;
        let mut open_end = slice.open_end;
        let mut parts = slice.content.as_slice();
        for depth in 0..start_depth {
            let Some(first) = parts.first() else { break };
            if parts.len() > 1 {
                open_end = 0;
            }
            if first.kind.isolates() && open_end <= depth {
                start_depth = depth;
                break;
            }
            parts = first.children();
        }
        for wrapping in [false, true] {
            let deepest = if wrapping {
                slice.open_start
            } else {
                start_depth
            };
            for slice_depth in (0..=deepest).rev() {
                let parent = slice_depth
                    .checked_sub(1)
                    .and_then(|depth| content_at(&slice.content, depth).first());
                let first = content_at(&slice.content, slice_depth).first();
                for frontier_depth in (0..self.frontier.len()).rev() {
                    let state = self.frontier[frontier_depth];
                    let fit = |inject, wrap| {
                        Some(Fit {
                            slice_depth,
                            frontier_depth,
                            has_parent: parent.is_some(),
                            inject,
                            wrap,
                        })
                    };
                    if !wrapping {
                        match (first, parent) {
                            (Some(first), _) => {
                                if state.after(first.kind).is_some() {
                                    return fit(Vec::new(), Vec::new());
                                }
                                if let Some(inject) =
                                    state.fill_before(std::slice::from_ref(first), false)
                                {
                                    return fit(inject, Vec::new());
                                }
                            }
                            (None, Some(parent)) if state.of.shares_content_with(parent.kind) => {
                                return fit(Vec::new(), Vec::new());
                            }
                            (None, _) => {}
                        }
                    } else if let Some(first) = first
                        && let Some(wrap) = state.wrapping(first.kind)
                    {
                        return fit(Vec::new(), wrap);
                    }
                    if parent.is_some_and(|parent| state.after(parent.kind).is_some()) {
                        break;
                    }
                }
            }
        }
        None
    }

    fn open_more(&mut self) -> bool {
        let slice = &mut self.unplaced;
        if depth_of_open(&slice.content, Edge::Start) <= slice.open_start {
            return false;
        }
        if slice.size() > 1 && depth_of_open(&slice.content, Edge::End) > slice.open_end {
            slice.open_end += 1;
        }
        slice.open_start += 1;
        true
    }

    fn drop_node(&mut self) {
        let Slice {
            content,
            open_start,
            open_end,
        } = &self.unplaced;
        let (open_start, open_end) = (*open_start, *open_end);
        let inner = content_at(content, open_start);
        self.unplaced = if inner.len() <= 1 && open_start > 0 {
            let open_at_end = sizes(content) - open_start <= open_start + sizes(inner);
            Slice {
                content: drop_from(content, open_start - 1, 1),
                open_start: open_start - 1,
                open_end: if open_at_end {
                    open_start - 1
                } else {
                    open_end
                },
            }
        } else {
            Slice {
                content: drop_from(content, open_start, 1),
                open_start,
                open_end,
            }
        };
    }

    fn place(&mut self, fit: Fit) {
        while self.depth() > fit.frontier_depth {
            self.close_node();
        }
        for kind in fit.wrap {
            self.open_node(Part::empty(kind));
        }
        let slice = std::mem::take(&mut self.unplaced);
        let parent = fit
            .slice_depth
            .checked_sub(1)
            .and_then(|depth| content_at(&slice.content, depth).first())
            .map(|parent| parent.kind);
        let fragment = content_at(&slice.content, fit.slice_depth);
        let open_start = slice.open_start - fit.slice_depth;
        let mut state = self.frontier[fit.frontier_depth];
        let mut taken = 0;
        let mut add = fit.inject;
        state = state.through(&add).unwrap_or(state);
        // How many blocks are open at the end of the fragment. None below zero.
        let mut open_end = (sizes(fragment) + fit.slice_depth) as isize
            - (sizes(&slice.content) as isize - slice.open_end as isize);
        while let Some(next) = fragment.get(taken)
            && let Some(after) = state.after(next.kind)
        {
            taken += 1;
            // Blocks that were cut open before their first word say nothing.
            if taken > 1 || open_start == 0 || next.content_size() > 0 {
                state = after;
                let next = if state.of == Kind::Code {
                    next.unmarked()
                } else {
                    next.clone()
                };
                add.push(close_start(
                    &next,
                    if taken == 1 { open_start } else { 0 },
                    if taken == fragment.len() {
                        open_end
                    } else {
                        -1
                    },
                ));
            }
        }
        let to_end = taken == fragment.len();
        if !to_end {
            open_end = -1;
        }
        let mut open = Vec::new();
        let mut last = add.last();
        for _ in 0..open_end.max(0) {
            let Some(part) = last else { break };
            open.push(Match::at(part, part.children().len()));
            last = part.children().last();
        }
        add_to(&mut self.placed, fit.frontier_depth, add);
        self.frontier[fit.frontier_depth] = state;
        if to_end
            && open_end < 0
            && fit.has_parent
            && parent == Some(self.frontier[self.depth()].of)
            && self.frontier.len() > 1
        {
            self.close_node();
        }
        self.frontier.extend(open);
        self.unplaced = if !to_end {
            Slice {
                content: drop_from(&slice.content, fit.slice_depth, taken),
                open_start: fit.slice_depth,
                open_end: slice.open_end,
            }
        } else if fit.slice_depth == 0 {
            Slice::default()
        } else {
            Slice {
                content: drop_from(&slice.content, fit.slice_depth - 1, 1),
                open_start: fit.slice_depth - 1,
                open_end: if open_end < 0 {
                    slice.open_end
                } else {
                    fit.slice_depth - 1
                },
            }
        };
    }

    /// Whether the words behind the gap have to move into the last placed
    /// block, and where the content after their old block begins.
    fn words_to_move(&self) -> Option<usize> {
        if !self.to.parent().kind.holds_words() {
            return None;
        }
        let top = self.frontier[self.depth()];
        if !top.of.holds_words()
            || content_after(&self.to, self.to.depth(), top, false).is_none()
            || (self.to.depth() == self.depth()
                && self
                    .close_level(&self.to)
                    .is_some_and(|level| level.depth == self.depth()))
        {
            return None;
        }
        let mut depth = self.to.depth();
        let mut after = self.to.after(depth);
        while depth > 1 {
            depth -= 1;
            if after != self.to.end(depth) {
                break;
            }
            after += 1;
        }
        Some(after)
    }

    fn close_level(&self, to: &Place<'a>) -> Option<Closing<'a>> {
        'levels: for depth in (0..=self.depth().min(to.depth())).rev() {
            let drops =
                depth < to.depth() && to.end(depth + 1) == to.at + (to.depth() - (depth + 1));
            let Some(fill) = content_after(to, depth, self.frontier[depth], drops) else {
                continue;
            };
            for outer in (0..depth).rev() {
                if content_after(to, outer, self.frontier[outer], true)
                    .is_none_or(|fill| !fill.is_empty())
                {
                    continue 'levels;
                }
            }
            return Some(Closing {
                depth,
                fill,
                to: if drops {
                    Place::of(self.doc, to.after(depth + 1))
                } else {
                    to.clone()
                },
            });
        }
        None
    }

    fn close(&mut self, to: Place<'a>) -> Option<Place<'a>> {
        let Closing { depth, fill, to } = self.close_level(&to)?;
        while self.depth() > depth {
            self.close_node();
        }
        add_to(&mut self.placed, depth, fill);
        for depth in depth + 1..=to.depth() {
            let node = to.node(depth);
            let fill = Match::start(node.kind)
                .fill_before(&node.children()[to.index(depth)..], true)
                .unwrap_or_default();
            self.open_node(node.holding(fill));
        }
        Some(to)
    }

    fn open_node(&mut self, part: Part) {
        let depth = self.depth();
        if let Some(state) = self.frontier[depth].after(part.kind) {
            self.frontier[depth] = state;
        }
        self.frontier.push(Match::start(part.kind));
        add_to(&mut self.placed, depth, vec![part]);
    }

    fn close_node(&mut self) {
        let state = self.frontier.pop().expect("an open node");
        let fill = state.fill_before(&[], true).unwrap_or_default();
        let depth = self.frontier.len();
        add_to(&mut self.placed, depth, fill);
    }
}

struct Closing<'a> {
    depth: usize,
    fill: Vec<Part>,
    to: Place<'a>,
}

fn content_at(parts: &[Part], depth: usize) -> &[Part] {
    (0..depth).fold(parts, |parts, _| {
        parts.first().map_or(&[], |part| part.children())
    })
}

fn drop_from(parts: &[Part], depth: usize, count: usize) -> Vec<Part> {
    if depth == 0 {
        return parts[count.min(parts.len())..].to_vec();
    }
    let mut parts = parts.to_vec();
    if let Some(first) = parts.first_mut() {
        *first = first.holding(drop_from(first.children(), depth - 1, count));
    }
    parts
}

fn add_to(parts: &mut Vec<Part>, depth: usize, content: Vec<Part>) {
    if content.is_empty() {
        return;
    }
    if depth == 0 {
        parts.extend(content);
        return;
    }
    let last = parts.last_mut().expect("an open part");
    let mut children = last.children().to_vec();
    add_to(&mut children, depth - 1, content);
    *last = last.holding(children);
}

fn close_start(part: &Part, open_start: usize, open_end: isize) -> Part {
    if open_start == 0 {
        return part.clone();
    }
    let mut children = part.children().to_vec();
    let count = children.len();
    if open_start > 1
        && let Some(first) = children.first_mut()
    {
        *first = close_start(
            first,
            open_start - 1,
            if count == 1 { open_end - 1 } else { 0 },
        );
    }
    let start = Match::start(part.kind);
    let mut filled = start.fill_before(&children, false).unwrap_or_default();
    filled.append(&mut children);
    if open_end <= 0
        && let Some(state) = start.through(&filled)
    {
        filled.extend(state.fill_before(&[], true).unwrap_or_default());
    }
    part.holding(filled)
}

/// What has to be put in before the content behind `to` can follow, or `None`
/// if it cannot.
fn content_after(to: &Place, depth: usize, state: Match, open: bool) -> Option<Vec<Part>> {
    let node = to.node(depth);
    let index = if open {
        to.index_after(depth)
    } else {
        to.index(depth)
    };
    let rest = &node.children()[index..];
    if rest.is_empty() && !state.of.shares_content_with(node.kind) {
        return None;
    }
    let fill = state.fill_before(rest, true)?;
    (state.of != Kind::Code || !rest.iter().any(Part::is_marked)).then_some(fill)
}

fn fits_trivially(from: &Place, to: &Place, slice: &Slice) -> bool {
    slice.open_start == 0
        && slice.open_end == 0
        && from.start(from.depth()) == to.start(to.depth())
        && from.parent().can_replace(
            from.index(from.depth()),
            to.index(to.depth()),
            &slice.content,
        )
}

/// Put a slice between two positions, or `None` when that changes nothing or
/// cannot be done.
fn replace(doc: &Part, from: usize, to: usize, slice: Slice) -> Option<Replaced> {
    let size = slice.size();
    if from == to && size == 0 {
        return None;
    }
    let (start, end) = (Place::of(doc, from), Place::of(doc, to));
    if !fits_trivially(&start, &end, &slice) {
        return Fitter::new(doc, start, end, slice).fit();
    }
    let depth = start.depth();
    let surplus: usize = slice.content.iter().map(Part::surplus).sum();
    let removed = Slice::between(doc, from, to);
    let placed = (1..=depth).rev().fold(slice.content, |placed, depth| {
        vec![start.node(depth).holding(placed)]
    });
    let left = join(start.left(0), placed, depth);
    Some(Replaced {
        doc: doc.holding(join(left, end.right(0), depth)),
        end: from + size,
        counts: (
            size + surplus,
            to - from + removed.content.iter().map(Part::surplus).sum::<usize>(),
        ),
    })
}

/// Put a slice in the place of a selection as a writer would expect: a block
/// whose whole content is selected goes with it, and a copied block keeps its
/// kind where its words alone would lose it.
fn replace_range(doc: &Part, from: usize, to: usize, slice: Slice) -> Option<Replaced> {
    let (start, end) = (Place::of(doc, from), Place::of(doc, to));
    if fits_trivially(&start, &end, &slice) {
        return replace(doc, from, to, slice);
    }
    // Depths whose whole node the slice may replace. A negative depth stands
    // for the part of the node from its start to the end of the selection.
    let mut targets: Vec<isize> = covered_depths(&start, &end);
    if targets.last() == Some(&0) {
        targets.pop();
    }
    let mut preferred = -(start.depth() as isize + 1);
    targets.insert(0, preferred);
    for (steps, depth) in (1..=start.depth()).rev().enumerate() {
        let kind = start.node(depth).kind;
        if kind.defines() || kind.isolates() {
            break;
        }
        if targets.contains(&(depth as isize)) {
            preferred = depth as isize;
        } else if start.before(depth) + 1 + steps == start.at {
            targets.insert(1, -(depth as isize));
        }
    }
    let preferred_index = targets
        .iter()
        .position(|target| *target == preferred)
        .unwrap_or(0);
    let spine: Vec<Option<&Part>> = (0..=slice.open_start)
        .map(|depth| content_at(&slice.content, depth).first())
        .collect();
    // A heading or an item comes along with its words, even when the paragraph
    // around them would do.
    let mut preferred_depth = slice.open_start;
    for depth in (0..slice.open_start).rev() {
        let Some(part) = spine[depth] else { break };
        let defines = part.kind.defines();
        if defines && !part.same_markup(start.node(preferred.unsigned_abs() - 1)) {
            preferred_depth = depth;
        } else if defines || !part.kind.holds_words() {
            break;
        }
    }
    for turn in (0..=slice.open_start).rev() {
        let open = (turn + preferred_depth + 1) % (slice.open_start + 1);
        let Some(insert) = spine[open] else { continue };
        for step in 0..targets.len() {
            let target = targets[(step + preferred_index) % targets.len()];
            let depth = target.unsigned_abs();
            let index = start.index(depth - 1);
            if start
                .node(depth - 1)
                .can_replace(index, index, std::slice::from_ref(insert))
            {
                let content = close_fragment(&slice.content, 0, slice.open_start, open, None);
                return replace(
                    doc,
                    start.before(depth),
                    if target < 0 { to } else { end.after(depth) },
                    Slice {
                        content,
                        open_start: open,
                        open_end: slice.open_end,
                    },
                );
            }
        }
    }
    let (mut from, mut to) = (from, to);
    for target in targets.iter().rev() {
        if let Some(replaced) = replace(doc, from, to, slice.clone()) {
            return Some(replaced);
        }
        if *target >= 0 {
            let depth = target.unsigned_abs();
            (from, to) = (start.before(depth), end.after(depth));
        }
    }
    None
}

fn close_fragment(
    parts: &[Part],
    depth: usize,
    old_open: usize,
    new_open: usize,
    parent: Option<Kind>,
) -> Vec<Part> {
    let mut parts = parts.to_vec();
    if depth < old_open
        && let Some(first) = parts.first_mut()
    {
        let children = close_fragment(
            first.children(),
            depth + 1,
            old_open,
            new_open,
            Some(first.kind),
        );
        *first = first.holding(children);
    }
    if depth > new_open
        && let Some(parent) = parent
    {
        let start = Match::start(parent);
        let mut filled = start.fill_before(&parts, false).unwrap_or_default();
        filled.append(&mut parts);
        if let Some(state) = start.through(&filled) {
            filled.extend(state.fill_before(&[], true).unwrap_or_default());
        }
        parts = filled;
    }
    parts
}

/// The depths at which the selection covers everything a node holds.
fn covered_depths(from: &Place, to: &Place) -> Vec<isize> {
    let mut result = Vec::new();
    for depth in (0..=from.depth().min(to.depth())).rev() {
        let start = from.start(depth);
        if start + (from.depth() - depth) < from.at
            || to.end(depth) > to.at + (to.depth() - depth)
            || from.node(depth).kind.isolates()
            || to.node(depth).kind.isolates()
        {
            break;
        }
        if start == to.start(depth)
            || (depth == from.depth()
                && depth == to.depth()
                && from.parent().kind.holds_words()
                && to.parent().kind.holds_words()
                && depth > 0
                && to.start(depth - 1) + 1 == start)
        {
            result.push(depth as isize);
        }
    }
    result
}

/// The nearest place a block may stand when it cannot stand at `at` itself.
fn insert_point(doc: &Part, at: usize, part: &Part) -> Option<usize> {
    let place = Place::of(doc, at);
    let part = std::slice::from_ref(part);
    let stands = |depth: usize, index: usize| place.node(depth).can_replace(index, index, part);
    let depth = place.depth();
    if stands(depth, place.index(depth)) {
        return Some(at);
    }
    if at == place.start(depth) {
        for depth in (0..depth).rev() {
            let index = place.index(depth);
            if stands(depth, index) {
                return Some(place.before(depth + 1));
            }
            if index > 0 {
                return None;
            }
        }
    }
    if at == place.end(depth) {
        for depth in (0..depth).rev() {
            let index = place.index_after(depth);
            if stands(depth, index) {
                return Some(place.after(depth + 1));
            }
            if index < place.node(depth).children().len() {
                return None;
            }
        }
    }
    None
}

/// The caret after content that ended at `at`: beside the words it ended with
/// (`forward` false) or in whatever follows it.
fn selection_near(doc: &Part, at: usize, forward: bool) -> Option<Selection> {
    let place = Place::of(doc, at);
    [forward, !forward]
        .into_iter()
        .find_map(|forward| find_from(doc, &place, forward))
}

fn find_from(doc: &Part, place: &Place, forward: bool) -> Option<Selection> {
    if place.parent().kind.holds_words() {
        return Some(Selection::caret(place.offset()));
    }
    let depth = place.depth();
    find_in(doc, place.parent(), place.at, place.index(depth), forward).or_else(|| {
        (0..depth).rev().find_map(|depth| {
            let (at, index) = if forward {
                (place.after(depth + 1), place.index(depth) + 1)
            } else {
                (place.before(depth + 1), place.index(depth))
            };
            find_in(doc, place.node(depth), at, index, forward)
        })
    })
}

fn find_in(doc: &Part, part: &Part, at: usize, index: usize, forward: bool) -> Option<Selection> {
    if part.kind.holds_words() {
        return Some(Selection::caret(Place::of(doc, at).offset()));
    }
    let children = part.children();
    let mut at = at;
    let order: Vec<_> = if forward {
        (index..children.len()).collect()
    } else {
        (0..index).rev().collect()
    };
    for index in order {
        let child = &children[index];
        if child.kind == Kind::Object {
            let offset = Place::of(doc, if forward { at } else { at - 1 }).offset();
            return Some(Selection::new(offset, offset + 1));
        }
        if !child.kind.is_leaf() {
            let (inside, index) = if forward {
                (at + 1, 0)
            } else {
                (at - 1, child.children().len())
            };
            let found = find_in(doc, child, inside, index, forward);
            if found.is_some() {
                return found;
            }
        }
        at = if forward {
            at + child.size()
        } else {
            at - child.size()
        };
    }
    None
}

/// The document as parts, with words that stand outside every block in
/// paragraphs, and the selection as positions in it.
pub(super) struct Page {
    pub(super) doc: Part,
    pub(super) from: usize,
    pub(super) to: usize,
}

impl Page {
    pub(super) fn open(document: &RichDocument, range: std::ops::Range<usize>) -> Self {
        let doc = |children| Part::new(Kind::Doc, ElementShell::html("body"), children);
        let mut children = Part::blocks(document.nodes(), Kind::Doc);
        let mut range = range;
        // Loose words have no end of their own to count.
        let mut end = 0;
        for part in &mut children {
            let length = part.length();
            if part.implied {
                part.implied = false;
                let start = end;
                end += length - 1;
                range.start += usize::from(range.start >= end && range.start > start);
                range.end += usize::from(range.end >= end && range.end > start);
                end += 1;
            } else {
                end += length;
            }
        }
        // A selection of everything takes the first and last blocks whole.
        let everything =
            range == (0..document.text_len()) && !range.is_empty() && children.len() > 1;
        let doc = doc(children);
        if everything {
            let to = doc.content_size();
            return Self { doc, from: 0, to };
        }
        let from = position(&doc, range.start);
        let to = if range.is_empty() {
            from
        } else {
            end_position(&doc, range.end).max(from)
        };
        Self { doc, from, to }
    }

    pub(super) fn place(&self) -> Place<'_> {
        Place::of(&self.doc, self.from)
    }

    /// The selection as a slice. A table that it cuts in two is made whole.
    pub(super) fn copied(&self) -> Slice {
        let (from, to) = (self.place(), Place::of(&self.doc, self.to));
        let object = (from.parent().children().get(from.index(from.depth())))
            .filter(|part| part.kind == Kind::Object && self.to == self.from + 1);
        if let Some(object) = object {
            return Slice::new(vec![object.clone()], 0, 0);
        }
        let mut slice = Slice::between(&self.doc, self.from, self.to);
        let shared = (0..=from.depth().min(to.depth()))
            .take_while(|depth| from.start(*depth) == to.start(*depth))
            .last()
            .unwrap_or(0);
        let table = |place: &Place| {
            (shared + 1..=place.depth()).find(|depth| place.node(*depth).kind == Kind::Table)
        };
        let (first, last) = (table(&from), table(&to));
        if first.is_some() || last.is_some() {
            slice.content = slice
                .content
                .iter()
                .filter_map(|part| {
                    Part::block(&super::tables::mend_within(&part.node()), Kind::Doc)
                })
                .collect();
            slice.open_start = first.map_or(slice.open_start, |depth| depth - 1);
            slice.open_end = last.map_or(slice.open_end, |depth| depth - 1);
        }
        slice
    }

    /// Paste a slice over the selection: the new document, the caret after the
    /// pasted content, and how many positions came and went.
    pub(super) fn paste(&self, slice: &Slice) -> Option<(RichDocument, Selection, (usize, usize))> {
        let (replaced, forward) = self.placed(slice)?;
        let selection = selection_near(&replaced.doc, replaced.end, forward)
            .unwrap_or_else(|| Selection::caret(0));
        Some((
            RichDocument::new(nodes(replaced.doc.children())),
            selection,
            replaced.counts,
        ))
    }

    /// The slice in its place, and whether the caret belongs behind it.
    fn placed(&self, slice: &Slice) -> Option<(Replaced, bool)> {
        Some(if let Some(part) = slice.single() {
            let (mut from, mut to) = (self.from, self.to);
            if !part.kind.is_inline()
                && from == to
                && Place::of(&self.doc, from).parent().content_size() > 0
                && let Some(point) = insert_point(&self.doc, from, part)
            {
                (from, to) = (point, point);
            }
            let slice = Slice::new(vec![part.clone()], 0, 0);
            (
                replace_range(&self.doc, from, to, slice)?,
                !part.kind.is_inline(),
            )
        } else {
            let mut parent = None;
            let mut last = slice.content.last();
            for _ in 0..slice.open_end {
                parent = last;
                last = last.and_then(|part| part.children().last());
            }
            let words = last.map_or_else(
                || parent.is_some_and(|parent| parent.kind.holds_words()),
                |last| last.kind.is_inline(),
            );
            (
                replace_range(&self.doc, self.from, self.to, slice.clone())?,
                !words,
            )
        })
    }
}

/// Where the caret goes once an object has been put into the manuscript.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum After {
    /// To the words behind it, or else the object itself is chosen.
    Beside,
    /// To the words behind it; at the end of its container it gets some.
    Behind,
    /// Always to words of its own, so that the next key does not replace it.
    Alone,
    /// Into its own first words, those of a table's first cell.
    Within,
}

impl Page {
    /// Put objects at the caret or in the place of the selection, as the web
    /// editor's commands do: they take the place of an empty paragraph, stand
    /// before a block whose first word the selection begins with, and divide
    /// any other block.
    pub(super) fn insert(
        &self,
        objects: Vec<Part>,
        after: After,
    ) -> Option<(RichDocument, Selection, (usize, usize))> {
        let shown = |doc: &Part| RichDocument::new(nodes(doc.children()));
        if after == After::Within {
            let (Replaced { doc, counts, .. }, _) = self.placed(&Slice::new(objects, 0, 0))?;
            let selection = selection_near(&doc, self.from + 1, true)?;
            return Some((shown(&doc), selection, counts));
        }
        let place = self.place();
        let block = place.parent();
        let (mut from, mut to) = (self.from, self.to);
        if block.kind.holds_words() {
            if !block.children().is_empty() {
                from -= usize::from(from == place.start(place.depth()));
            } else if from == to && block.kind != Kind::Code {
                (from, to) = (from - 1, to + 1);
            }
        }
        // In a line of words.
        if objects.iter().all(|object| object.kind.is_inline()) {
            (from, to) = (self.from, self.to);
        }
        let several = objects.len() > 1;
        let Replaced {
            mut doc,
            end,
            counts,
        } = replace(&self.doc, from, to, Slice::new(objects, 0, 0))?;
        let mut selection = selection_near(&doc, end, false)?;
        if several && selection.is_empty() {
            // Each object goes in on its own, so the last one is chosen.
            let last = Place::of(&doc, end);
            selection = selection_near(&doc, last.before(last.depth()), false)?;
        }
        if after == After::Beside || selection.is_empty() {
            return Some((shown(&doc), selection, counts));
        }
        let place = Place::of(&doc, end);
        let next = place.parent().children().get(place.index(place.depth()));
        match next {
            Some(next) if after == After::Behind => {
                let inside = usize::from(next.kind.holds_words());
                selection = selection_near(&doc, end + inside, true)?;
            }
            _ => {
                let words = Slice::new(vec![Part::empty(Kind::Paragraph)], 0, 0);
                doc = replace(&doc, end, end, words)?.doc;
                selection = selection_near(&doc, end + 1, true)?;
            }
        }
        Some((shown(&doc), selection, counts))
    }
}

/// Where an offset of the editor lies. Beside an object that is a position of
/// its own; at the end of a block it is inside, after the last word.
fn position(doc: &Part, offset: usize) -> usize {
    fn enter(part: &Part, offset: usize, start: usize) -> usize {
        if part.kind.holds_words() {
            return start + offset.min(part.content_size());
        }
        let children = part.children();
        let last = children.iter().rposition(|child| child.length() > 0);
        let (mut cursor, mut at) = (0, start);
        for (index, child) in children.iter().enumerate() {
            let length = child.length();
            if child.kind == Kind::Object && offset == cursor {
                return at;
            }
            if !child.kind.is_leaf() && (offset < cursor + length || Some(index) == last) {
                return enter(child, offset - cursor, at + 1);
            }
            cursor += length;
            at += child.size();
        }
        at
    }
    enter(doc, offset, 0)
}

/// Where a selection that ends before `offset` ends: right behind an object if
/// that is the last thing in it.
fn end_position(doc: &Part, offset: usize) -> usize {
    let at = position(doc, offset - 1);
    let place = Place::of(doc, at);
    let depth = place.depth();
    let object = place
        .node(depth)
        .children()
        .get(place.index(depth))
        .is_some_and(|part| part.kind == Kind::Object);
    if object {
        at + 1
    } else {
        position(doc, offset)
    }
}
