//! Reading HTML from the clipboard.
//!
//! A manuscript is stored as HTML this editor wrote; what other programs put
//! on the clipboard is any HTML at all. The web editor reads it with
//! ProseMirror's `DOMParser`, which looks for the blocks and marks a manuscript
//! can hold, finds a place for each, and passes over the rest. This is the
//! same reading: a page's layout, classes and scripts stay behind, its words,
//! headings, lists, tables and links come along.

use super::{
    EditorError, ElementShell, Mark, Node, NodeData, NodeKind, RunContent,
    fit::{Kind, Match, Part, Slice},
    html,
    model::InlineFragment,
    table_format,
};

/// Elements that end a line of words. Unknown ones hold their content without
/// becoming anything themselves.
const BLOCK_TAGS: [&str; 33] = [
    "address",
    "article",
    "aside",
    "blockquote",
    "body",
    "canvas",
    "dd",
    "div",
    "dl",
    "fieldset",
    "figcaption",
    "figure",
    "footer",
    "form",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "header",
    "hgroup",
    "hr",
    "li",
    "noscript",
    "ol",
    "output",
    "p",
    "pre",
    "section",
    "table",
    "tfoot",
    "ul",
];
const IGNORED_TAGS: [&str; 6] = ["head", "noscript", "object", "script", "style", "title"];
/// Inside these a last `<br>` is a line break of its own.
const INLINE_PARENTS: [&str; 26] = [
    "a", "abbr", "acronym", "b", "cite", "code", "del", "em", "i", "ins", "kbd", "label", "output",
    "q", "ruby", "s", "samp", "span", "strong", "sub", "sup", "time", "u", "tt", "var", "font",
];

fn is_space(character: char) -> bool {
    matches!(character, ' ' | '\t' | '\r' | '\n' | '\u{c}')
}

/// Read clipboard HTML. An editor like this one says how it cut its copy open;
/// from any other program the content comes as it stands, and `true`.
pub(super) fn read(html: &str) -> Result<(Slice, bool), EditorError> {
    let mut nodes = html::raw_nodes(&wrapped(html))?;
    if let Some(context) = first_tag(html).and_then(|tag| table_context(&tag)) {
        // The browser drops a cell that stands outside a table.
        for _ in context {
            if let Some(inner) = nodes.iter().find_map(Node::as_element) {
                nodes = inner.children.clone();
            }
        }
    }
    let annotation = nodes.iter().find_map(annotation);
    let origin = annotation.as_deref().and_then(Origin::parse);
    if let Some(origin) = &origin {
        for _ in 0..origin.wrappers {
            if let Some(inner) = nodes.iter().find_map(Node::as_element) {
                nodes = inner.children.clone();
            }
        }
    }
    let styles = Styles::of(&nodes);
    let mut reader = Reader {
        contexts: vec![Context {
            id: 0,
            kind: None,
            part: None,
            solid: true,
            state: None,
            keeps_space: origin.is_some(),
            verbatim: false,
            open_left: true,
            content: Vec::new(),
        }],
        open: 0,
        next_id: 1,
        needs_block: false,
        keeps_space: false,
        ours: origin.is_some(),
        styles,
    };
    reader.children(&nodes, "body", &[]);
    let content = reader.finish();
    Ok(match origin {
        Some(origin) => {
            let slice = Slice::new(content, usize::MAX, usize::MAX);
            let slice = slice.closed(origin.open_start, origin.open_end);
            (origin.with_context(slice), false)
        }
        None => (Slice::new(content, 0, 0), true),
    })
}

/// A cell or row alone gets the table around it that the parser asks for.
fn wrapped(html: &str) -> String {
    let Some(context) = first_tag(html).and_then(|tag| table_context(&tag)) else {
        return html.to_owned();
    };
    let open: String = context.iter().map(|tag| format!("<{tag}>")).collect();
    let close: String = context
        .iter()
        .rev()
        .map(|tag| format!("</{tag}>"))
        .collect();
    format!("{open}{html}{close}")
}

fn table_context(tag: &str) -> Option<&'static [&'static str]> {
    Some(match tag {
        "thead" | "tbody" | "tfoot" | "caption" | "colgroup" => &["table"],
        "col" => &["table", "colgroup"],
        "tr" => &["table", "tbody"],
        "td" | "th" => &["table", "tbody", "tr"],
        _ => return None,
    })
}

fn first_tag(html: &str) -> Option<String> {
    let mut rest = html;
    loop {
        let start = rest.find('<')? + 1;
        rest = &rest[start..];
        let tag: String = rest
            .chars()
            .take_while(char::is_ascii_alphanumeric)
            .collect::<String>()
            .to_ascii_lowercase();
        if !tag.is_empty() && tag != "meta" {
            return Some(tag);
        }
    }
}

fn annotation(node: &Node) -> Option<String> {
    let element = node.as_element()?;
    element
        .shell
        .attr("data-pm-slice")
        .map(str::to_owned)
        .or_else(|| element.children.iter().find_map(annotation))
}

/// What ProseMirror writes beside a copied slice: how deep it was cut open,
/// and the containers around it.
struct Origin {
    open_start: usize,
    open_end: usize,
    wrappers: usize,
    context: Vec<(String, serde_json::Value)>,
}

impl Origin {
    fn parse(annotation: &str) -> Option<Self> {
        let (start, rest) = annotation.split_once(' ')?;
        let (end, rest) = rest.split_once(' ')?;
        let (wrappers, context) = match rest.strip_prefix('-').and_then(|rest| rest.split_once(' '))
        {
            Some((wrappers, context)) => (wrappers.parse().ok()?, context),
            None => (0, rest),
        };
        let context = serde_json::from_str::<Vec<serde_json::Value>>(context).unwrap_or_default();
        Some(Self {
            open_start: start.parse().ok()?,
            open_end: end.parse().ok()?,
            wrappers: std::cmp::min(wrappers, 8),
            context: context
                .as_chunks::<2>()
                .0
                .iter()
                .filter_map(|[name, attrs]| Some((name.as_str()?.to_owned(), attrs.clone())))
                .collect(),
        })
    }

    fn with_context(&self, slice: Slice) -> Slice {
        let mut slice = slice;
        if slice.size() == 0 {
            return slice;
        }
        for (name, attributes) in self.context.iter().rev() {
            let Some(part) = container(name, attributes) else {
                break;
            };
            let start = Match::start(part.kind);
            let content = std::mem::take(&mut slice.content);
            if start
                .fill_before(&content, false)
                .is_none_or(|fill| !fill.is_empty())
            {
                slice.content = content;
                break;
            }
            slice.content = vec![part.holding(content)];
            slice.open_start += 1;
            slice.open_end += 1;
        }
        slice
    }
}

/// A container named as the web editor names it, with its attributes.
fn container(name: &str, attributes: &serde_json::Value) -> Option<Part> {
    let kind = match name {
        "blockquote" => Kind::Quote,
        "bulletList" => Kind::Bullets,
        "orderedList" => Kind::Numbers,
        "listItem" => Kind::Item,
        "taskList" => Kind::Tasks,
        "taskItem" => Kind::Task,
        "table" => Kind::Table,
        "tableRow" => Kind::Row,
        "tableCell" | "tableHeader" => Kind::Cell,
        _ => return None,
    };
    let mut part = Part::empty(kind);
    let number = |name: &str| attributes.get(name).and_then(serde_json::Value::as_u64);
    let shell = part.shell_mut();
    match name {
        "tableHeader" => shell.tag = "th".into(),
        "taskItem" => {
            let checked = attributes
                .get("checked")
                .and_then(serde_json::Value::as_bool);
            shell.set_attr(
                "data-checked",
                if checked == Some(true) {
                    "true"
                } else {
                    "false"
                },
            );
        }
        "orderedList" => {
            if let Some(start) = number("start").filter(|start| *start != 1) {
                shell.set_attr("start", start.to_string());
            }
        }
        _ => {}
    }
    if kind == Kind::Cell {
        for name in ["colspan", "rowspan"] {
            if let Some(span) = number(name).filter(|span| *span > 1) {
                shell.set_attr(name, span.to_string());
            }
        }
    }
    Some(part)
}

/// The names the web editor gives the containers a native slice lies in.
pub(super) fn container_name(shell: &ElementShell, kind: Kind) -> Option<serde_json::Value> {
    use serde_json::{Value, json};
    let number = |name: &str| {
        shell
            .attr(name)
            .and_then(|value| value.parse::<u64>().ok())
            .unwrap_or(1)
    };
    let (name, attributes) = match kind {
        Kind::Quote => ("blockquote", Value::Null),
        Kind::Bullets => ("bulletList", Value::Null),
        Kind::Numbers => (
            "orderedList",
            json!({ "start": number("start"), "type": null }),
        ),
        Kind::Item => ("listItem", Value::Null),
        Kind::Tasks => ("taskList", Value::Null),
        Kind::Task => (
            "taskItem",
            json!({ "checked": shell.attr("data-checked") == Some("true") }),
        ),
        Kind::Table => ("table", Value::Null),
        Kind::Row => ("tableRow", Value::Null),
        Kind::Cell => (
            if shell.tag == "th" {
                "tableHeader"
            } else {
                "tableCell"
            },
            json!({ "colspan": number("colspan"), "rowspan": number("rowspan") }),
        ),
        _ => return None,
    };
    Some(json!([name, attributes]))
}

/// The class rules of a copied document that say something about its letters.
#[derive(Default)]
struct Styles {
    rules: Vec<(String, String)>,
}

impl Styles {
    fn of(nodes: &[Node]) -> Self {
        fn collect(nodes: &[Node], depth: usize, sheets: &mut String) {
            for element in nodes.iter().filter_map(Node::as_element) {
                if element.shell.tag == "style" {
                    for text in element.children.iter().filter_map(Node::as_text) {
                        sheets.push_str(text);
                        sheets.push('\n');
                    }
                } else if depth < 4 {
                    collect(&element.children, depth + 1, sheets);
                }
            }
        }
        let mut sheets = String::new();
        collect(nodes, 0, &mut sheets);
        let sheet = without_comments(&sheets.replace("<!--", "").replace("-->", ""));
        let mut rules = Vec::new();
        for rule in sheet.split('}') {
            let Some((selectors, declarations)) = rule.split_once('{') else {
                continue;
            };
            // Rules inside another one are for print or for narrow screens.
            if selectors.contains('@') || declarations.contains('{') {
                continue;
            }
            for selector in selectors.split(',').map(str::trim) {
                let simple = !selector.is_empty()
                    && selector.chars().all(|character| {
                        character.is_alphanumeric() || matches!(character, '.' | '-' | '_')
                    });
                if simple && rules.len() < 2000 {
                    rules.push((selector.to_owned(), declarations.trim().to_owned()));
                }
            }
        }
        Self { rules }
    }

    /// What applies to an element: its own style, then the sheets' rules, as
    /// the web editor writes them into the element.
    fn style(&self, shell: &ElementShell) -> ElementShell {
        let mut styled = shell.clone();
        let classes: Vec<_> = shell
            .attr("class")
            .unwrap_or_default()
            .split_whitespace()
            .collect();
        for (selector, declarations) in &self.rules {
            let mut parts = selector.split('.');
            let tag = parts.next().unwrap_or_default();
            if (tag.is_empty() || tag.eq_ignore_ascii_case(&shell.tag))
                && parts.all(|class| classes.contains(&class))
            {
                let own = styled.attr("style").unwrap_or_default().to_owned();
                styled.set_attr("style", format!("{own}; {declarations}"));
            }
        }
        styled
    }
}

fn without_comments(sheet: &str) -> String {
    let mut result = String::with_capacity(sheet.len());
    let mut rest = sheet;
    while let Some((before, after)) = rest.split_once("/*") {
        result.push_str(before);
        rest = after.split_once("*/").map_or("", |(_, rest)| rest);
    }
    result.push_str(rest);
    result
}

/// What an element of the page becomes.
enum Rule {
    Ignored,
    /// Nothing itself; its content is read in its place.
    Transparent,
    Mark(ElementShell),
    Block(Box<Part>),
    Leaf(Box<Part>),
}

struct Context {
    id: usize,
    /// `None` is the open slice around everything.
    kind: Option<Kind>,
    part: Option<Part>,
    /// Stands in the page itself; one that was only made to fit is left again
    /// for the next block.
    solid: bool,
    state: Option<Match>,
    keeps_space: bool,
    verbatim: bool,
    open_left: bool,
    content: Vec<Part>,
}

impl Context {
    /// The wrappers a node needs to stand here.
    fn wrapping(&mut self, kind: Kind) -> Option<Vec<Kind>> {
        let Some(own) = self.kind else {
            return Some(Vec::new());
        };
        if self.state.is_none() {
            let start = Match::start(own);
            let probe = [Part::empty(kind)];
            if let Some(fill) = start.fill_before(&probe, false) {
                self.state = Some(
                    fill.iter()
                        .try_fold(start, |state, part| state.after(part.kind))
                        .unwrap_or(start),
                );
            } else {
                let wrap = start.wrapping(kind)?;
                self.state = Some(start);
                return Some(wrap);
            }
        }
        self.state?.wrapping(kind)
    }

    fn finish(mut self, open_end: bool) -> Vec<Part> {
        if !self.keeps_space {
            let trimmed = self.content.last().and_then(|part| {
                let fragment = part.fragment()?;
                let RunContent::Text(text) = &fragment.content else {
                    return None;
                };
                let kept = text.trim_end_matches(is_space);
                (kept.len() < text.len()).then(|| Part::words(kept, fragment.wrappers.clone()))
            });
            if let Some(trimmed) = trimmed {
                self.content.pop();
                if trimmed.size() > 0 {
                    self.content.push(trimmed);
                }
            }
        }
        if !open_end && let Some(state) = self.state {
            self.content
                .extend(state.fill_before(&[], true).unwrap_or_default());
        }
        match self.part {
            Some(part) => vec![part.holding(self.content)],
            None => self.content,
        }
    }
}

struct Reader {
    contexts: Vec<Context>,
    open: usize,
    next_id: usize,
    needs_block: bool,
    keeps_space: bool,
    /// Copied from an editor like this one: its own data comes along.
    ours: bool,
    styles: Styles,
}

impl Reader {
    fn finish(mut self) -> Vec<Part> {
        self.open = 0;
        self.close_extra(true);
        self.contexts.remove(0).finish(true)
    }

    fn children(&mut self, nodes: &[Node], parent: &str, marks: &[ElementShell]) {
        for (index, node) in nodes.iter().enumerate() {
            match node.data() {
                NodeData::Text(text) => {
                    let after_break = index
                        .checked_sub(1)
                        .and_then(|before| nodes[before].as_element())
                        .is_some_and(|element| element.kind == NodeKind::HardBreak);
                    self.text(text, parent, after_break, marks);
                }
                NodeData::Element(_) => {
                    self.element(node, parent, index + 1 == nodes.len(), marks);
                }
                NodeData::Comment(_) => {}
            }
        }
    }

    fn text(&mut self, text: &str, parent: &str, after_break: bool, marks: &[ElementShell]) {
        let last_open = self.open + 1 == self.contexts.len();
        let top = &self.contexts[self.open];
        let (verbatim, keeps) = (top.verbatim, self.keeps_space || top.keeps_space);
        let in_words = match (top.kind, top.content.first()) {
            (Some(kind), _) => kind.holds_words(),
            (None, Some(first)) => first.kind.is_inline(),
            (None, None) => !BLOCK_TAGS.contains(&parent),
        };
        if !verbatim && !in_words && text.chars().all(is_space) {
            return;
        }
        if verbatim {
            self.words(&text.replace("\r\n", "\n").replace('\r', "\n"), marks);
            return;
        }
        if keeps {
            if text.contains(['\r', '\n'])
                && self.contexts[self.open].wrapping(Kind::Inline).is_some()
            {
                for (index, line) in text.replace("\r\n", "\n").split(['\n', '\r']).enumerate() {
                    if index > 0 {
                        self.insert(line_break(marks), marks, true);
                    }
                    self.words(line, marks);
                }
            } else {
                self.words(
                    &text.replace("\r\n", "\n").replace(['\r', '\n'], " "),
                    marks,
                );
            }
            return;
        }
        let mut value = String::with_capacity(text.len());
        for character in text.chars() {
            if !is_space(character) {
                value.push(character);
            } else if !value.ends_with(' ') {
                value.push(' ');
            }
        }
        if value.starts_with(' ') && last_open {
            let before = top.content.last().map(|part| {
                part.fragment().is_some_and(|fragment| {
                    matches!(&fragment.content, RunContent::Text(text) if text.ends_with(is_space))
                })
            });
            if after_break || before.unwrap_or(true) {
                value.remove(0);
            }
        }
        self.words(&value, marks);
    }

    fn words(&mut self, text: &str, marks: &[ElementShell]) {
        if !text.is_empty() {
            let blank = text.chars().all(char::is_whitespace);
            self.insert(Part::words(text, Vec::new()), marks, blank);
        }
    }

    fn element(&mut self, node: &Node, parent: &str, last: bool, marks: &[ElementShell]) {
        let element = node.as_element().expect("an element");
        let shell = self.styles.style(&element.shell);
        let name = shell.tag.clone();
        let outer_space = self.keeps_space;
        if name == "pre"
            || shell
                .style("white-space")
                .is_some_and(|value| value.contains("pre"))
        {
            self.keeps_space = true;
        }
        let ends_block = name == "br" && last && !INLINE_PARENTS.contains(&parent);
        match self.rule(node, &shell) {
            Rule::Ignored => {}
            _ if ends_block => {
                // Even an empty line needs its paragraph.
                let holds_words = self.contexts[self.open].kind.is_some_and(Kind::holds_words);
                if !holds_words {
                    self.find_place(Kind::Words, true);
                }
            }
            Rule::Transparent => {
                let top = self.contexts[self.open].id;
                let mut around = top;
                let outer_need = self.needs_block;
                let block = BLOCK_TAGS.contains(&name.as_str());
                if block {
                    let current = &self.contexts[self.open];
                    if self.open > 0
                        && current
                            .content
                            .first()
                            .is_some_and(|part| part.kind.is_inline())
                    {
                        self.open -= 1;
                        around = self.contexts[self.open].id;
                    }
                    if self.contexts[self.open].kind.is_none() {
                        self.needs_block = true;
                    }
                }
                let marks = styled_marks(&shell, marks);
                self.children(&element.children, &name, &marks);
                if block {
                    self.sync(around);
                }
                self.needs_block = outer_need;
            }
            Rule::Mark(mark) => {
                let marks = with_mark(&styled_marks(&shell, marks), mark);
                self.children(&element.children, &name, &marks);
            }
            Rule::Leaf(part) => {
                let marks = styled_marks(&shell, marks);
                let is_break = name == "br";
                self.insert(*part, &marks, is_break);
            }
            Rule::Block(part) => {
                let marks = styled_marks(&shell, marks);
                let kind = part.kind;
                let entered = self.find_place(kind, false).is_some();
                if entered {
                    self.enter(*part, true);
                }
                let start = self.contexts[self.open].id;
                match kind {
                    Kind::Bullets | Kind::Numbers | Kind::Tasks => {
                        self.children(&lists_in_items(&element.children), &name, &marks);
                    }
                    Kind::Task => {
                        let content = task_content(&element.children);
                        self.children(&content, &name, &marks);
                    }
                    Kind::Table => {
                        // A caption and the widths of columns are no rows.
                        let (aside, mut rows): (Vec<_>, Vec<_>) =
                            element.children.iter().cloned().partition(|child| {
                                child.as_element().is_some_and(|element| {
                                    matches!(element.shell.tag.as_str(), "caption" | "colgroup")
                                })
                            });
                        if entered && self.ours {
                            let content = &mut self.contexts[self.open].content;
                            content.extend(aside.into_iter().map(Part::aside));
                        } else {
                            rows = table_format::with_column_widths(&rows, &aside);
                        }
                        self.children(&rows, &name, &marks);
                    }
                    _ => self.children(&element.children, &name, &marks),
                }
                if entered && self.sync(start) {
                    self.open -= 1;
                }
            }
        }
        self.keeps_space = outer_space;
    }

    fn rule(&self, node: &Node, shell: &ElementShell) -> Rule {
        let element = node.as_element().expect("an element");
        if IGNORED_TAGS.contains(&shell.tag.as_str()) {
            return Rule::Ignored;
        }
        let block = |kind| {
            Rule::Block(Box::new(Part::new(
                kind,
                self.block_shell(kind, shell),
                Vec::new(),
            )))
        };
        match &element.kind {
            NodeKind::Paragraph => block(Kind::Paragraph),
            NodeKind::Heading(1..=3) => block(Kind::Heading),
            NodeKind::BlockQuote => block(Kind::Quote),
            NodeKind::List(_) => block(match (shell.tag.as_str(), shell.attr("data-type")) {
                ("ol", _) => Kind::Numbers,
                (_, Some("taskList")) => Kind::Tasks,
                _ => Kind::Bullets,
            }),
            NodeKind::ListItem { task } => block(if *task { Kind::Task } else { Kind::Item }),
            NodeKind::Table if !self.ours => Rule::Block(Box::new(Part::new(
                Kind::Table,
                table_format::adopted(element),
                Vec::new(),
            ))),
            NodeKind::Table => block(Kind::Table),
            NodeKind::TableRow => block(Kind::Row),
            NodeKind::TableCell { .. } => block(Kind::Cell),
            NodeKind::CodeBlock => Rule::Block(Box::new(Part::code(
                &self.block_shell(Kind::Code, shell),
                &element.children,
            ))),
            NodeKind::HardBreak => Rule::Leaf(Box::new(line_break(&[]))),
            NodeKind::Image => match picture(element, shell) {
                Some(picture) => Rule::Leaf(Box::new(
                    Part::block(&picture, Kind::Doc).expect("a picture is a block"),
                )),
                None => Rule::Transparent,
            },
            NodeKind::HorizontalRule
            | NodeKind::PageBreak
            | NodeKind::Mermaid
            | NodeKind::Math(_)
            | NodeKind::RawTypst(_)
            | NodeKind::Note(_) => {
                let node = if element.kind == NodeKind::HorizontalRule {
                    Node::element(ElementShell::html("hr"), Vec::new())
                } else {
                    without_annotation(node)
                };
                Rule::Leaf(Box::new(Part::block(&node, Kind::Doc).unwrap_or_else(
                    || {
                        Part::leaf(InlineFragment {
                            content: RunContent::Object(node),
                            wrappers: Vec::new(),
                        })
                    },
                )))
            }
            NodeKind::UnknownBlock if shell.attr("data-role").is_some() && self.ours => {
                block(Kind::Role)
            }
            _ => self.mark(shell).map_or(Rule::Transparent, Rule::Mark),
        }
    }

    /// The attributes of a block a manuscript has a use for.
    fn block_shell(&self, kind: Kind, shell: &ElementShell) -> ElementShell {
        if self.ours {
            let mut shell = shell.clone();
            shell.remove_attr("data-pm-slice");
            return shell;
        }
        let mut result = ElementShell::html(shell.tag.clone());
        let mut keep = |name: &str, accepts: fn(&str) -> bool| {
            if let Some(value) = shell.attr(name).filter(|value| accepts(value)) {
                result.set_attr(name, value);
            }
        };
        let number = |value: &str| value.parse::<u16>().is_ok_and(|value| value <= 1000);
        match kind {
            Kind::Numbers => keep("start", |value| {
                value != "1" && value.parse::<i32>().is_ok()
            }),
            Kind::Cell => {
                keep("colspan", number);
                keep("rowspan", number);
                keep("colwidth", |_| true);
                table_format::CellFormat::of(shell).write(&mut result);
            }
            Kind::Tasks => keep("data-type", |_| true),
            Kind::Task => {
                keep("data-type", |_| true);
                keep("data-checked", |_| true);
            }
            Kind::Paragraph | Kind::Heading => {
                if let Some(value) = shell.style("text-align").filter(|value| {
                    matches!(value.as_str(), "left" | "center" | "right" | "justify")
                }) {
                    result.set_style("text-align", Some(&value));
                }
                if let Some(value) = shell.style("line-height").filter(|value| {
                    value
                        .parse::<f32>()
                        .is_ok_and(|value| (1. ..=2.).contains(&value))
                }) {
                    result.set_style("line-height", Some(&value));
                }
            }
            _ => {}
        }
        result
    }

    fn mark(&self, shell: &ElementShell) -> Option<ElementShell> {
        let plain = |tag: &str| Some(ElementShell::html(tag));
        match shell.tag.as_str() {
            "strong" => plain("strong"),
            "b" if shell.style("font-weight").as_deref() != Some("normal") => plain("strong"),
            "em" | "i" => plain("em"),
            "u" => plain("u"),
            "s" | "del" | "strike" => plain("s"),
            "code" => plain("code"),
            "sub" => plain("sub"),
            "sup" => plain("sup"),
            "a" => {
                let href = shell.attr("href").filter(|href| is_allowed(href))?;
                let mut link = if self.ours {
                    shell.clone()
                } else {
                    Mark::Link { href: href.into() }.shell()
                };
                if let Some(title) = shell.attr("title") {
                    link.set_attr("title", title);
                }
                Some(link)
            }
            "mark" if self.ours => Some(shell.clone()),
            "mark" => {
                let color = shell
                    .attr("data-color")
                    .map(str::to_owned)
                    .or_else(|| shell.style("background-color"));
                Some(Mark::Highlight(color.unwrap_or_default()).shell())
            }
            "span" => {
                let reviewed = [
                    "data-comment-id",
                    "data-persona-note-id",
                    "data-suggestion-id",
                ]
                .iter()
                .any(|name| shell.attr(name).is_some());
                if self.ours && reviewed {
                    return Some(shell.clone());
                }
                let mut span = ElementShell::html("span");
                for property in ["background-color", "color", "font-family", "font-size"] {
                    if let Some(value) = shell.style(property) {
                        span.set_style(property, Some(&value));
                    }
                }
                span.attr("style").is_some().then_some(span)
            }
            _ => None,
        }
    }

    fn find_place(&mut self, kind: Kind, cautious: bool) -> Option<()> {
        let mut route: Option<(Vec<Kind>, usize)> = None;
        let mut penalty = 0;
        for depth in (0..=self.open).rev() {
            let context = &mut self.contexts[depth];
            if let Some(found) = context.wrapping(kind)
                && route
                    .as_ref()
                    .is_none_or(|(route, _)| route.len() > found.len() + penalty)
            {
                let direct = found.is_empty();
                route = Some((found, context.id));
                if direct {
                    break;
                }
            }
            if context.solid {
                if cautious {
                    break;
                }
                penalty += 2;
            }
        }
        let (route, id) = route?;
        self.sync(id);
        for kind in route {
            self.enter(Part::empty(kind), false);
        }
        Some(())
    }

    fn insert(&mut self, part: Part, marks: &[ElementShell], cautious: bool) -> bool {
        if part.kind.is_inline() && self.needs_block && self.contexts[self.open].kind.is_none() {
            self.enter(Part::empty(Kind::Paragraph), false);
        }
        if self.find_place(part.kind, cautious).is_none() {
            return false;
        }
        self.close_extra(false);
        let top = &mut self.contexts[self.open];
        top.state = top.state.and_then(|state| state.after(part.kind));
        let marks = if top.kind == Some(Kind::Code) {
            &[]
        } else {
            marks
        };
        top.content.push(part.marked(marks));
        true
    }

    fn enter(&mut self, part: Part, solid: bool) {
        self.close_extra(false);
        let kind = part.kind;
        let top = &mut self.contexts[self.open];
        top.state = top.state.and_then(|state| state.after(kind));
        let open_left = top.open_left && top.content.is_empty();
        let context = Context {
            id: self.next_id,
            kind: Some(kind),
            part: Some(part),
            solid,
            state: (!open_left).then(|| Match::start(kind)),
            keeps_space: kind == Kind::Code || top.keeps_space,
            verbatim: kind == Kind::Code || top.verbatim,
            open_left,
            content: Vec::new(),
        };
        self.next_id += 1;
        self.contexts.push(context);
        self.open += 1;
    }

    /// Finish the blocks above the open one.
    fn close_extra(&mut self, open_end: bool) {
        while self.contexts.len() > self.open + 1 {
            let context = self.contexts.pop().expect("an open context");
            let parts = context.finish(open_end);
            self.contexts
                .last_mut()
                .expect("the open slice")
                .content
                .extend(parts);
        }
    }

    fn sync(&mut self, id: usize) -> bool {
        for depth in (0..=self.open).rev() {
            if self.contexts[depth].id == id {
                self.open = depth;
                return true;
            }
            if self.keeps_space {
                self.contexts[depth].keeps_space = true;
            }
        }
        false
    }
}

fn line_break(marks: &[ElementShell]) -> Part {
    Part::leaf(InlineFragment {
        content: RunContent::HardBreak,
        wrappers: marks.to_vec(),
    })
}

/// The marks an element's style adds or takes away.
fn styled_marks(shell: &ElementShell, marks: &[ElementShell]) -> Vec<ElementShell> {
    let mut marks = marks.to_vec();
    if shell.attr("style").is_none() {
        return marks;
    }
    let drop = |marks: &mut Vec<ElementShell>, tag: &str| marks.retain(|mark| mark.tag != tag);
    if let Some(weight) = shell.style("font-weight") {
        if weight == "400" {
            drop(&mut marks, "strong");
        } else if matches!(weight.as_str(), "bold" | "bolder")
            || weight.parse::<u16>().is_ok_and(|weight| weight >= 500)
        {
            marks = with_mark(&marks, ElementShell::html("strong"));
        }
    }
    match shell.style("font-style").as_deref() {
        Some("normal") => drop(&mut marks, "em"),
        Some("italic") => marks = with_mark(&marks, ElementShell::html("em")),
        _ => {}
    }
    let decoration = shell
        .style("text-decoration")
        .or_else(|| shell.style("text-decoration-line"))
        .unwrap_or_default();
    if decoration.contains("line-through") {
        marks = with_mark(&marks, ElementShell::html("s"));
    }
    if decoration.contains("underline") {
        marks = with_mark(&marks, ElementShell::html("u"));
    }
    match shell.style("vertical-align").as_deref() {
        Some("sub") => marks = with_mark(&marks, ElementShell::html("sub")),
        Some("super") => marks = with_mark(&marks, ElementShell::html("sup")),
        _ => {}
    }
    marks
}

/// Code carries no other marks, and any other mark only once.
fn with_mark(marks: &[ElementShell], mark: ElementShell) -> Vec<ElementShell> {
    if marks.iter().any(|mark| mark.tag == "code") {
        return marks.to_vec();
    }
    if mark.tag == "code" {
        return vec![mark];
    }
    let mut marks = marks.to_vec();
    if mark.tag != "span" {
        marks.retain(|other| other.tag != mark.tag);
    }
    marks.push(mark);
    marks
}

/// Addresses a link may lead to.
fn is_allowed(href: &str) -> bool {
    let href: String = href
        .chars()
        .filter(|character| !character.is_control() && !character.is_whitespace())
        .collect();
    let Some(end) = href.find(|character: char| {
        !character.is_ascii_alphanumeric() && !matches!(character, '+' | '.' | '-')
    }) else {
        return true;
    };
    !href[end..].starts_with(':')
        || matches!(
            href[..end].to_ascii_lowercase().as_str(),
            "http"
                | "https"
                | "ftp"
                | "ftps"
                | "mailto"
                | "tel"
                | "callto"
                | "sms"
                | "cid"
                | "xmpp"
        )
}

/// Some programs put a nested list beside its item instead of inside it.
fn lists_in_items(children: &[Node]) -> Vec<Node> {
    let mut result: Vec<Node> = Vec::with_capacity(children.len());
    let mut item: Option<usize> = None;
    for child in children {
        let tag = child.as_element().map(|element| element.shell.tag.as_str());
        match (tag, item) {
            (Some("ul" | "ol"), Some(index)) => {
                let before = result[index].as_element().expect("an item");
                let mut children = before.children.clone();
                children.push(child.clone());
                result[index] = Node::element(before.shell.clone(), children);
            }
            (Some("li"), _) => {
                item = Some(result.len());
                result.push(child.clone());
            }
            (tag, _) => {
                if tag.is_some() {
                    item = None;
                }
                result.push(child.clone());
            }
        }
    }
    result
}

/// A task keeps its words in a box beside the checkbox.
fn task_content(children: &[Node]) -> Vec<Node> {
    children
        .iter()
        .find_map(|child| {
            child
                .as_element()
                .filter(|element| element.shell.tag == "div")
                .map(|element| element.children.clone())
        })
        .unwrap_or_else(|| {
            children
                .iter()
                .filter(|child| {
                    child
                        .as_element()
                        .is_none_or(|element| element.shell.tag != "label")
                })
                .cloned()
                .collect()
        })
}

fn without_annotation(node: &Node) -> Node {
    let element = node.as_element().expect("an element");
    if element.shell.attr("data-pm-slice").is_none() {
        return node.clone();
    }
    let mut shell = element.shell.clone();
    shell.remove_attr("data-pm-slice");
    Node::element(shell, element.children.clone())
}

/// A picture with an address. Any other figure is only a frame.
fn picture(element: &super::Element, shell: &ElementShell) -> Option<Node> {
    if shell.attr("data-type") == Some("image") {
        return Some(without_annotation(&Node::element(
            element.shell.clone(),
            element.children.clone(),
        )));
    }
    if shell.tag != "img" {
        return None;
    }
    let source = shell.attr("src").filter(|source| !source.is_empty())?;
    let image = super::ImageAttributes {
        src: source.into(),
        alt: shell.attr("alt").unwrap_or_default().into(),
        ..Default::default()
    };
    Some(image.node())
}
