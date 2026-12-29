//! How a table and its cells look: widths, places, captions, styles and the
//! formats of cells. They are read and written in the web editor's form, so a
//! manuscript looks the same in both.

use std::fmt;

use super::{ElementShell, Node, NodeKind, model::Element};

macro_rules! names {
    ($(#[$note:meta])* $name:ident { $($variant:ident = $text:literal),+ $(,)? }) => {
        $(#[$note])*
        #[derive(Clone, Copy, Debug, PartialEq, Eq)]
        pub enum $name { $($variant),+ }

        impl $name {
            pub const ALL: &'static [Self] = &[$(Self::$variant),+];

            pub fn name(self) -> &'static str {
                match self { $(Self::$variant => $text),+ }
            }

            pub fn named(name: &str) -> Option<Self> {
                Self::ALL.iter().copied().find(|value| value.name() == name)
            }
        }
    };
}

names!(
    /// Where a table stands between the margins, or words in a cell.
    TableAlign { Left = "left", Center = "center", Right = "right" }
);
names!(TableStyle {
    Plain = "plain",
    Grid = "grid",
    BandedRows = "banded-rows",
    Minimal = "minimal",
});
names!(
    /// Where words stand in a tall cell.
    CellPlace { Top = "top", Middle = "middle", Bottom = "bottom" }
);
names!(CellBorder {
    None = "none",
    Solid = "solid",
    Dashed = "dashed",
    Dotted = "dotted",
    Double = "double",
});
names!(CellPreset {
    Plain = "plain",
    Grid = "grid",
    BandedRows = "banded-rows",
    Minimal = "minimal",
    Header = "header",
    Accent = "accent",
});

impl CellPreset {
    pub fn label(self) -> &'static str {
        match self {
            Self::Plain => "Plain",
            Self::Grid => "Grid",
            Self::BandedRows => "Banded",
            Self::Minimal => "Minimal",
            Self::Header => "Header",
            Self::Accent => "Accent",
        }
    }

    fn format(self) -> CellFormat {
        const LINE: &str = "#d6d0c6";
        let mut format = CellFormat {
            preset: Some(self),
            ..CellFormat::default()
        };
        let mut lined = |color: &str| {
            format.border_color = Some(color.into());
            format.border = Some(CellBorder::Solid);
            format.border_width = Some(1);
        };
        match self {
            Self::Plain => {}
            Self::Grid => lined(LINE),
            Self::BandedRows => {
                lined(LINE);
                format.background = Some("#f3eee5".into());
            }
            Self::Minimal => {
                format.border = Some(CellBorder::None);
                format.border_width = Some(0);
            }
            Self::Header => {
                lined(LINE);
                format.background = Some("#e8e1d5".into());
                format.align = Some(TableAlign::Center);
                format.place = Some(CellPlace::Middle);
            }
            Self::Accent => {
                lined("#d4a017");
                format.background = Some("#fbeaa8".into());
                format.place = Some(CellPlace::Middle);
            }
        }
        format
    }
}

/// A table's width as the writer set it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TableWidth {
    Auto,
    /// Hundredths of a percent of the page.
    Share(u16),
    Pixels(u16),
}

impl TableWidth {
    pub const LEAST_PIXELS: f32 = 120.;
    pub const MOST_PIXELS: f32 = 2400.;

    pub fn percent(share: f32) -> Self {
        Self::Share((share.clamp(10., 100.) * 100.).round() as u16)
    }

    pub fn parse(value: &str) -> Option<Self> {
        let value = value.trim().to_lowercase();
        if value == "auto" {
            return Some(Self::Auto);
        }
        let (number, share) = match value.strip_suffix('%') {
            Some(number) => (number, true),
            None => (value.strip_suffix("px")?, false),
        };
        let number = number.trim_end();
        let digits = number.strip_prefix('-').unwrap_or(number);
        if digits.is_empty()
            || !digits.starts_with(|first: char| first.is_ascii_digit())
            || digits.ends_with('.')
            || !digits
                .chars()
                .all(|digit| digit.is_ascii_digit() || digit == '.')
        {
            return None;
        }
        let number: f32 = number.parse().ok()?;
        Some(if share {
            Self::percent(number)
        } else {
            Self::Pixels(number.clamp(Self::LEAST_PIXELS, Self::MOST_PIXELS).round() as u16)
        })
    }
}

impl fmt::Display for TableWidth {
    fn fmt(&self, to: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Auto => write!(to, "auto"),
            Self::Share(share) => write!(to, "{}%", f32::from(*share) / 100.),
            Self::Pixels(pixels) => write!(to, "{pixels}px"),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct TableFormat {
    pub width: Option<TableWidth>,
    pub align: TableAlign,
    pub caption: Option<String>,
    pub style: Option<TableStyle>,
}

pub const CAPTION_LENGTH: usize = 500;

/// A caption is one line without spaces around it.
pub fn caption(words: &str) -> Option<String> {
    let line = words.split_whitespace().collect::<Vec<_>>().join(" ");
    let line: String = line.chars().take(CAPTION_LENGTH).collect();
    (!line.is_empty()).then_some(line)
}

fn write_words(nodes: &[Node], words: &mut String) {
    for node in nodes {
        match node.as_element() {
            Some(element) => write_words(&element.children, words),
            None => words.push_str(node.as_text().unwrap_or_default()),
        }
    }
}

fn is_caption(node: &Node) -> bool {
    node.as_element()
        .is_some_and(|element| element.shell.tag == "caption")
}

impl TableFormat {
    pub fn of(table: &Element) -> Self {
        let shell = &table.shell;
        let words = table
            .children
            .iter()
            .find(|child| is_caption(child))
            .and_then(Node::as_element)
            .map(|caption| {
                let mut words = String::new();
                write_words(&caption.children, &mut words);
                words
            })
            .or_else(|| shell.attr("data-table-caption").map(str::to_owned));
        let width = match shell
            .attr("data-table-width")
            .filter(|width| !width.is_empty())
        {
            Some(width) => TableWidth::parse(width),
            // Where every column has a width, the table's own is only their
            // sum written down. Nobody chose it.
            None => shell
                .style("width")
                .as_deref()
                .and_then(TableWidth::parse)
                .filter(|width| Some(*width) != total_width(table)),
        };
        let align = shell
            .attr("data-table-alignment")
            .and_then(TableAlign::named)
            .or_else(|| {
                let margin = |side| {
                    shell
                        .style(side)
                        .map(|value| value.trim().to_lowercase())
                        .unwrap_or_default()
                };
                let none = |margin: &str| matches!(margin, "0" | "0px");
                match (margin("margin-left"), margin("margin-right")) {
                    (left, right) if left == "auto" && none(&right) => Some(TableAlign::Right),
                    (left, right) if left == "auto" && right == "auto" => Some(TableAlign::Center),
                    _ => None,
                }
            });
        Self {
            width,
            align: align.unwrap_or(TableAlign::Left),
            caption: words.as_deref().and_then(caption),
            style: shell.attr("data-table-style").and_then(TableStyle::named),
        }
    }

    /// The table with this format: its attributes, its size and place, its
    /// caption and the widths of its columns, as the web editor writes them.
    pub(super) fn written(&self, table: &Element, columns: &[Option<u16>]) -> Node {
        let mut shell = table.shell.clone();
        let mut set = |name: &str, value: Option<String>| match value {
            Some(value) => shell.set_attr(name, value),
            None => shell.remove_attr(name),
        };
        set(
            "data-table-width",
            self.width.map(|width| width.to_string()),
        );
        set("data-table-alignment", Some(self.align.name().into()));
        set("data-table-caption", self.caption.clone());
        set(
            "data-table-style",
            self.style.map(|style| style.name().into()),
        );
        for property in ["width", "min-width", "margin-left", "margin-right"] {
            shell.set_style(property, None);
        }
        let total: u32 = columns
            .iter()
            .map(|width| u32::from(width.unwrap_or(LEAST_COLUMN)))
            .sum();
        match self.width {
            Some(width) => shell.set_style("width", Some(&width.to_string())),
            None if columns.iter().all(Option::is_some) => {
                shell.set_style("width", Some(&format!("{total}px")));
            }
            None => shell.set_style("min-width", Some(&format!("{total}px"))),
        }
        let (left, right) = match self.align {
            TableAlign::Left => ("0", "auto"),
            TableAlign::Center => ("auto", "auto"),
            TableAlign::Right => ("auto", "0"),
        };
        shell.set_style("margin-left", Some(left));
        shell.set_style("margin-right", Some(right));

        let mut children = Vec::with_capacity(table.children.len() + 2);
        if let Some(words) = &self.caption {
            let mut shell = ElementShell::html("caption");
            shell.set_attr("data-table-caption", "true");
            children.push(Node::element(shell, vec![Node::text(words.as_str())]));
        }
        let columns = columns.iter().map(|width| {
            let mut shell = ElementShell::html("col");
            match width {
                Some(width) => {
                    shell.set_style("width", Some(&format!("{}px", (*width).max(LEAST_COLUMN))))
                }
                None => shell.set_style("min-width", Some(&format!("{LEAST_COLUMN}px"))),
            }
            Node::element(shell, Vec::new())
        });
        children.push(Node::element(
            ElementShell::html("colgroup"),
            columns.collect(),
        ));
        children.extend(
            table
                .children
                .iter()
                .filter(|child| {
                    !is_caption(child)
                        && child
                            .as_element()
                            .is_none_or(|element| element.shell.tag != "colgroup")
                })
                .cloned(),
        );
        Node::element(shell, children)
    }
}

/// What the columns of a table add up to when each of them has a width.
fn total_width(table: &Element) -> Option<TableWidth> {
    let row = table.children.iter().find_map(|child| {
        let child = child.as_element()?;
        match child.kind {
            NodeKind::TableRow => Some(child),
            NodeKind::TableSection => child
                .children
                .iter()
                .filter_map(Node::as_element)
                .find(|row| row.kind == NodeKind::TableRow),
            _ => None,
        }
    })?;
    let mut total = 0;
    for cell in row.children.iter().filter_map(Node::as_element) {
        for width in column_widths(&cell.shell)? {
            total += u32::from(width?);
        }
    }
    TableWidth::parse(&format!("{total}px"))
}

/// The least width of a column, and what a column without a width counts for.
pub const LEAST_COLUMN: u16 = 40;

/// `columns` equal widths that fill `total`; the first ones take the odd
/// pixels.
pub fn equal_columns(columns: usize, total: u32) -> Vec<u16> {
    let count = columns.max(1) as u32;
    let total = total.max(count * u32::from(LEAST_COLUMN));
    (0..columns as u32)
        .map(|column| (total / count + u32::from(column < total % count)) as u16)
        .collect()
}

/// The format of one cell. Anything unset follows the table's style.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct CellFormat {
    pub background: Option<String>,
    pub align: Option<TableAlign>,
    pub place: Option<CellPlace>,
    pub border_color: Option<String>,
    pub border: Option<CellBorder>,
    pub border_width: Option<u8>,
    pub preset: Option<CellPreset>,
}

/// A colour as `#rrggbb`.
pub fn hex_color(value: &str) -> Option<String> {
    let value = value.trim();
    let digits = value.strip_prefix('#').unwrap_or(value);
    if !digits.chars().all(|digit| digit.is_ascii_hexdigit()) {
        return None;
    }
    let digits = match digits.len() {
        3 => digits.chars().flat_map(|digit| [digit, digit]).collect(),
        6 => digits.to_owned(),
        _ => return None,
    };
    Some(format!("#{}", digits.to_lowercase()))
}

fn rgb_color(value: &str) -> Option<String> {
    let numbers = value.trim().strip_prefix("rgb(")?.strip_suffix(')')?;
    let numbers = numbers
        .split([',', ' '])
        .filter(|part| !part.is_empty())
        .map(|part| part.parse::<u8>().ok())
        .collect::<Option<Vec<_>>>()?;
    let [red, green, blue] = numbers.as_slice() else {
        return None;
    };
    Some(format!("#{red:02x}{green:02x}{blue:02x}"))
}

fn border_width(value: &str) -> Option<u8> {
    let value = value.trim().to_lowercase();
    let number = value.strip_suffix("px").unwrap_or(&value);
    if !number.starts_with(|first: char| first.is_ascii_digit()) {
        return None;
    }
    let width: f32 = number.parse().ok()?;
    Some(width.round().clamp(0., 12.) as u8)
}

impl CellFormat {
    /// Read from a cell, whether an editor like this one or another program
    /// wrote it.
    pub fn of(cell: &ElementShell) -> Self {
        let own = |name: &str| cell.attr(name).filter(|value| !value.is_empty());
        let color = |name: &str, property: &str, old: Option<&str>| {
            own(name)
                .map(str::to_owned)
                .or_else(|| cell.style(property))
                .or_else(|| cell.attr(old?).map(str::to_owned))
                .and_then(|value| hex_color(&value).or_else(|| rgb_color(&value)))
        };
        let word = |name: &str, property: &str, old: &str| {
            own(name)
                .map(str::to_owned)
                .or_else(|| cell.style(property))
                .or_else(|| cell.attr(old).map(str::to_owned))
                .unwrap_or_default()
        };
        Self {
            background: color("data-cell-background", "background-color", Some("bgcolor")),
            align: TableAlign::named(&word(
                "data-cell-horizontal-alignment",
                "text-align",
                "align",
            )),
            place: CellPlace::named(&word(
                "data-cell-vertical-alignment",
                "vertical-align",
                "valign",
            )),
            border_color: color("data-cell-border-color", "border-color", None),
            border: cell
                .attr("data-cell-border-style")
                .map(str::to_owned)
                .or_else(|| cell.style("border-style"))
                .and_then(|style| CellBorder::named(&style)),
            border_width: cell
                .attr("data-cell-border-width")
                .map(str::to_owned)
                .or_else(|| cell.style("border-width"))
                .and_then(|width| border_width(&width)),
            preset: cell
                .attr("data-cell-style-preset")
                .and_then(CellPreset::named),
        }
    }

    pub(super) fn write(&self, cell: &mut ElementShell) {
        for old in ["bgcolor", "align", "valign"] {
            cell.remove_attr(old);
        }
        let mut set = |name: &str, property: Option<&str>, value: Option<String>, unit: &str| {
            if let Some(property) = property {
                let value = value.as_ref().map(|value| format!("{value}{unit}"));
                cell.set_style(property, value.as_deref());
            }
            match value {
                Some(value) => cell.set_attr(name, value),
                None => cell.remove_attr(name),
            }
        };
        let name = |name: &'static str| name.to_owned();
        set(
            "data-cell-background",
            Some("background-color"),
            self.background.clone(),
            "",
        );
        set(
            "data-cell-horizontal-alignment",
            Some("text-align"),
            self.align.map(|align| name(align.name())),
            "",
        );
        set(
            "data-cell-vertical-alignment",
            Some("vertical-align"),
            self.place.map(|place| name(place.name())),
            "",
        );
        set(
            "data-cell-border-color",
            Some("border-color"),
            self.border_color.clone(),
            "",
        );
        set(
            "data-cell-border-style",
            Some("border-style"),
            self.border.map(|border| name(border.name())),
            "",
        );
        set(
            "data-cell-border-width",
            Some("border-width"),
            self.border_width.map(|width| width.to_string()),
            "px",
        );
        set(
            "data-cell-style-preset",
            None,
            self.preset.map(|preset| name(preset.name())),
            "",
        );
    }
}

/// One change to the format of cells. Any of them but a preset ends the
/// preset the cells had.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum CellChange {
    Background(Option<String>),
    Align(Option<TableAlign>),
    Place(Option<CellPlace>),
    BorderColor(Option<String>),
    Border(Option<CellBorder>),
    BorderWidth(Option<u8>),
    Preset(CellPreset),
    Clear,
}

impl CellChange {
    pub(super) fn applied(&self, format: &CellFormat) -> CellFormat {
        let mut format = CellFormat {
            preset: None,
            ..format.clone()
        };
        match self {
            Self::Background(color) => format.background = color.as_deref().and_then(hex_color),
            Self::Align(align) => format.align = *align,
            Self::Place(place) => format.place = *place,
            Self::BorderColor(color) => {
                format.border_color = color.as_deref().and_then(hex_color);
            }
            Self::Border(border) => format.border = *border,
            Self::BorderWidth(width) => format.border_width = width.map(|width| width.min(12)),
            Self::Preset(preset) => return preset.format(),
            Self::Clear => return CellFormat::default(),
        }
        format
    }
}

/// What chosen cells have in common. `None` where they differ.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct CommonFormat {
    pub cells: usize,
    pub background: Option<Option<String>>,
    pub align: Option<Option<TableAlign>>,
    pub place: Option<Option<CellPlace>>,
    pub border_color: Option<Option<String>>,
    pub border: Option<Option<CellBorder>>,
    pub border_width: Option<Option<u8>>,
    pub preset: Option<Option<CellPreset>>,
}

impl CommonFormat {
    pub fn of(formats: &[CellFormat]) -> Self {
        fn common<T: Clone + PartialEq>(
            formats: &[CellFormat],
            part: impl Fn(&CellFormat) -> T,
        ) -> Option<T> {
            let first = part(formats.first()?);
            formats[1..]
                .iter()
                .all(|format| part(format) == first)
                .then_some(first)
        }
        Self {
            cells: formats.len(),
            background: common(formats, |format| format.background.clone()),
            align: common(formats, |format| format.align),
            place: common(formats, |format| format.place),
            border_color: common(formats, |format| format.border_color.clone()),
            border: common(formats, |format| format.border),
            border_width: common(formats, |format| format.border_width),
            preset: common(formats, |format| format.preset),
        }
    }
}

/// The widths of a cell's columns, where the writer has set them.
pub(super) fn column_widths(cell: &ElementShell) -> Option<Vec<Option<u16>>> {
    let widths = cell.attr("colwidth")?;
    Some(
        widths
            .split(',')
            .map(|width| {
                let width = width.trim().parse::<f32>().ok()?;
                (width > 0.).then_some(width.round().min(10_000.) as u16)
            })
            .collect(),
    )
}

pub(super) fn set_column_widths(cell: &mut ElementShell, widths: Option<&[Option<u16>]>) {
    match widths.filter(|widths| widths.iter().any(Option::is_some)) {
        Some(widths) => cell.set_attr(
            "colwidth",
            widths
                .iter()
                .map(|width| width.unwrap_or(0).to_string())
                .collect::<Vec<_>>()
                .join(","),
        ),
        None => cell.remove_attr("colwidth"),
    }
}

/// A table of another program keeps the look a manuscript can hold.
pub(super) fn adopted(table: &Element) -> ElementShell {
    let format = TableFormat::of(table);
    let mut shell = ElementShell::html("table");
    if let Some(width) = format.width {
        shell.set_attr("data-table-width", width.to_string());
    }
    shell.set_attr("data-table-alignment", format.align.name());
    if let Some(caption) = &format.caption {
        shell.set_attr("data-table-caption", caption.as_str());
    }
    if let Some(style) = format.style {
        shell.set_attr("data-table-style", style.name());
    }
    shell
}

/// Other programs keep the widths of columns beside the rows. Give them to the
/// cells, which hold them in a manuscript.
pub(super) fn with_column_widths(rows: &[Node], aside: &[Node]) -> Vec<Node> {
    let widths: Vec<Option<u16>> = aside
        .iter()
        .filter_map(Node::as_element)
        .filter(|element| element.shell.tag == "colgroup")
        .flat_map(|group| group.children.iter().filter_map(Node::as_element))
        .map(|column| {
            let width = column.shell.attr("width")?.trim();
            let width = width.strip_suffix("px").unwrap_or(width);
            let width = width
                .parse::<f32>()
                .ok()?
                .round()
                .min(TableWidth::MOST_PIXELS);
            (width > 0.).then(|| (width as u16).max(LEAST_COLUMN))
        })
        .collect();
    if !widths.iter().any(Option::is_some) {
        return rows.to_vec();
    }
    fn widened(node: &Node, widths: &[Option<u16>]) -> Node {
        let Some(element) = node.as_element() else {
            return node.clone();
        };
        let mut children = Vec::with_capacity(element.children.len());
        let mut column = 0;
        for child in &element.children {
            let cell = child
                .as_element()
                .filter(|child| matches!(child.kind, NodeKind::TableCell { .. }));
            let Some(cell) = cell else {
                children.push(match element.kind {
                    NodeKind::TableSection => widened(child, widths),
                    _ => child.clone(),
                });
                continue;
            };
            let span = cell
                .shell
                .attr("colspan")
                .and_then(|span| span.parse::<usize>().ok())
                .unwrap_or(1)
                .clamp(1, 100);
            let own: Vec<_> = (column..column + span)
                .map(|column| widths.get(column).copied().flatten())
                .collect();
            column += span;
            if cell.shell.attr("colwidth").is_some() {
                children.push(child.clone());
                continue;
            }
            let mut shell = cell.shell.clone();
            set_column_widths(&mut shell, Some(&own));
            children.push(Node::element(shell, cell.children.clone()));
        }
        Node::element(element.shell.clone(), children)
    }
    rows.iter().map(|row| widened(row, &widths)).collect()
}
