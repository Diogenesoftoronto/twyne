//! The commands of the table tools, as the web editor's table library carries
//! them out. A command takes the table apart, changes its rows and cells while
//! it follows both ends of the selection, and puts it together again. Cells it
//! does not touch stay the same nodes.

use std::ops::Range;

use super::{
    EditorError, ElementShell, Node, NodePath, RichDocument, Selection, TableCommand,
    command::empty_cell,
    model::Element,
    table_format::{
        self, CellChange, CellFormat, CommonFormat, TableFormat, column_widths, equal_columns,
        set_column_widths,
    },
    tables::{self, is_cell},
};

#[derive(Clone)]
struct Row {
    /// The part of the table the row stands in, `thead` for one.
    section: Option<(usize, ElementShell)>,
    shell: ElementShell,
    cells: Vec<Node>,
    /// Whatever else the row holds stays at its end.
    rest: Vec<Node>,
}

/// A table taken apart.
struct Sheet {
    shell: ElementShell,
    around: Vec<Node>,
    rows: Vec<Row>,
    ends: [End; 2],
}

/// An end of the selection, followed while the table changes under it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum End {
    /// In the words of a cell.
    Words { row: usize, cell: usize, at: usize },
    /// A chosen cell, or the place where it stood in its row.
    Cell { row: usize, cell: usize },
    /// Between rows, where a row stood.
    Row { row: usize },
}

/// Which cell fills each place of the grid, as row and index in the row.
struct Map {
    width: usize,
    height: usize,
    places: Vec<(usize, usize)>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Rect {
    top: usize,
    left: usize,
    bottom: usize,
    right: usize,
}

fn spans(cell: &Node) -> (usize, usize) {
    let shell = &cell.as_element().expect("a cell").shell;
    let span = |name| {
        shell
            .attr(name)
            .and_then(|value| value.parse::<usize>().ok())
            .unwrap_or(1)
    };
    (span("rowspan"), span("colspan").max(1))
}

fn is_head(cell: &Node) -> bool {
    cell.as_element()
        .is_some_and(|element| element.shell.tag == "th")
}

fn reshelled(cell: &Node, change: impl FnOnce(&mut ElementShell)) -> Node {
    let element = cell.as_element().expect("a cell");
    let mut shell = element.shell.clone();
    change(&mut shell);
    if shell == element.shell {
        return cell.clone();
    }
    Node::element(shell, element.children.clone())
}

fn set_span(shell: &mut ElementShell, name: &str, span: usize) {
    if span == 1 {
        shell.remove_attr(name);
    } else {
        shell.set_attr(name, span.to_string());
    }
}

fn taller(cell: &Node, rows: usize) -> Node {
    reshelled(cell, |shell| set_span(shell, "rowspan", rows))
}

/// A cell over other columns: its widths follow the columns it keeps.
fn wider(cell: &Node, columns: usize, widths: impl FnOnce(&mut Vec<Option<u16>>)) -> Node {
    reshelled(cell, |shell| {
        set_span(shell, "colspan", columns);
        if let Some(mut own) = column_widths(shell) {
            widths(&mut own);
            set_column_widths(shell, Some(&own));
        }
    })
}

/// One paragraph without words.
fn is_empty(cell: &Node) -> bool {
    let element = cell.as_element().expect("a cell");
    match element.children.as_slice() {
        [] => true,
        [only] => {
            only.projection_len() == 1
                && only
                    .as_element()
                    .is_some_and(|element| element.is_text_block)
        }
        _ => false,
    }
}

impl Map {
    fn of(sheet: &Sheet) -> Result<Self, EditorError> {
        let height = sheet.rows.len();
        if height == 0 || height > 100 {
            return Err(EditorError::InvalidTableSize);
        }
        let mut places: Vec<Vec<Option<(usize, usize)>>> = vec![Vec::new(); height];
        for (row, cells) in sheet.rows.iter().enumerate() {
            let mut column = 0;
            for (index, cell) in cells.cells.iter().enumerate() {
                while places[row].get(column).is_some_and(Option::is_some) {
                    column += 1;
                }
                let (rowspan, colspan) = spans(cell);
                if column + colspan > 100 {
                    return Err(EditorError::InvalidTableSize);
                }
                let rowspan = match rowspan {
                    0 => height - row,
                    rowspan => rowspan.min(height - row),
                };
                for reached in &mut places[row..row + rowspan] {
                    reached.resize(reached.len().max(column + colspan), None);
                    for place in &mut reached[column..column + colspan] {
                        if place.replace((row, index)).is_some() {
                            return Err(EditorError::UnsupportedStructure(
                                "This table has overlapping merged cells",
                            ));
                        }
                    }
                }
                column += colspan;
            }
        }
        let width = places.iter().map(Vec::len).max().unwrap_or(0);
        if width == 0 {
            return Err(EditorError::InvalidTableSize);
        }
        let whole = places
            .iter()
            .all(|row| row.len() == width && row.iter().all(Option::is_some));
        if !whole {
            return Err(EditorError::UnsupportedStructure(
                "This table has an incomplete grid; its contents were preserved",
            ));
        }
        Ok(Self {
            width,
            height,
            places: places.into_iter().flatten().flatten().collect(),
        })
    }

    fn at(&self, row: usize, column: usize) -> (usize, usize) {
        self.places[row * self.width + column]
    }

    fn rect(&self, cell: (usize, usize)) -> Option<Rect> {
        let first = self.places.iter().position(|place| *place == cell)?;
        let last = self.places.iter().rposition(|place| *place == cell)?;
        Some(Rect {
            top: first / self.width,
            left: first % self.width,
            bottom: last / self.width + 1,
            right: last % self.width + 1,
        })
    }

    fn between(first: Rect, last: Rect) -> Rect {
        Rect {
            top: first.top.min(last.top),
            left: first.left.min(last.left),
            bottom: first.bottom.max(last.bottom),
            right: first.right.max(last.right),
        }
    }

    /// The cells that begin in a rectangle, in reading order.
    fn cells(&self, rect: Rect) -> Vec<(usize, usize)> {
        let mut cells = Vec::new();
        for row in rect.top..rect.bottom {
            for column in rect.left..rect.right {
                let cell = self.at(row, column);
                let from_left =
                    column == rect.left && column > 0 && self.at(row, column - 1) == cell;
                let from_above = row == rect.top && row > 0 && self.at(row - 1, column) == cell;
                if !cells.contains(&cell) && !from_left && !from_above {
                    cells.push(cell);
                }
            }
        }
        cells
    }

    /// Whether a merged cell lies across the edge of a rectangle.
    fn is_crossed(&self, rect: Rect) -> bool {
        let across = |row: usize| {
            rect.left > 0 && self.at(row, rect.left) == self.at(row, rect.left - 1)
                || rect.right < self.width
                    && self.at(row, rect.right - 1) == self.at(row, rect.right)
        };
        let down = |column: usize| {
            rect.top > 0 && self.at(rect.top, column) == self.at(rect.top - 1, column)
                || rect.bottom < self.height
                    && self.at(rect.bottom - 1, column) == self.at(rect.bottom, column)
        };
        (rect.top..rect.bottom).any(across) || (rect.left..rect.right).any(down)
    }

    /// Where a new cell of a column goes among the cells of a row.
    fn index_at(&self, sheet: &Sheet, row: usize, column: usize) -> usize {
        (column..self.width)
            .map(|column| self.at(row, column))
            .find(|(own, _)| *own == row)
            .map_or(sheet.rows[row].cells.len(), |(_, index)| index)
    }
}

impl Sheet {
    fn open(table: &Element) -> Self {
        let mut around = Vec::new();
        let mut rows = Vec::new();
        let mut row = |node: &Node, section: Option<(usize, ElementShell)>| {
            let Some(element) = node
                .as_element()
                .filter(|element| element.kind == super::NodeKind::TableRow)
            else {
                return false;
            };
            let (cells, rest) = element.children.iter().cloned().partition(is_cell);
            rows.push(Row {
                section,
                shell: element.shell.clone(),
                cells,
                rest,
            });
            true
        };
        for (index, child) in table.children.iter().enumerate() {
            match child.as_element() {
                Some(section) if section.kind == super::NodeKind::TableSection => {
                    for node in &section.children {
                        row(node, Some((index, section.shell.clone())));
                    }
                }
                _ if row(child, None) => {}
                _ => around.push(child.clone()),
            }
        }
        Self {
            shell: table.shell.clone(),
            around,
            rows,
            ends: [End::Row { row: 0 }; 2],
        }
    }

    /// The table put together, with its frame in the web editor's form.
    fn closed(&self, format: &TableFormat) -> Node {
        let mut children = self.around.clone();
        let mut open: Option<((usize, ElementShell), Vec<Node>)> = None;
        for row in &self.rows {
            let mut cells = row.cells.clone();
            cells.extend(row.rest.iter().cloned());
            let node = Node::element(row.shell.clone(), cells);
            match (&row.section, &mut open) {
                (Some(section), Some((own, rows))) if own.0 == section.0 => rows.push(node),
                (Some(section), _) => {
                    if let Some(((_, shell), rows)) = open.replace((section.clone(), vec![node])) {
                        children.push(Node::element(shell, rows));
                    }
                }
                (None, _) => {
                    if let Some(((_, shell), rows)) = open.take() {
                        children.push(Node::element(shell, rows));
                    }
                    children.push(node);
                }
            }
        }
        if let Some(((_, shell), rows)) = open {
            children.push(Node::element(shell, rows));
        }
        let table = Node::element(self.shell.clone(), children);
        let columns: Vec<_> = self.rows[0]
            .cells
            .iter()
            .flat_map(|cell| {
                let own = column_widths(&cell.as_element().expect("a cell").shell);
                (0..spans(cell).1).map(move |column| {
                    own.as_ref()
                        .and_then(|own| own.get(column).copied().flatten())
                })
            })
            .collect();
        format.written(table.as_element().expect("a table"), &columns)
    }

    fn cell(&self, (row, index): (usize, usize)) -> &Node {
        &self.rows[row].cells[index]
    }

    fn change(&mut self, (row, index): (usize, usize), change: impl FnOnce(&Node) -> Node) {
        let cell = &mut self.rows[row].cells[index];
        *cell = change(cell);
    }

    fn follow(&mut self, step: impl Fn(End) -> End) {
        self.ends = self.ends.map(step);
    }

    fn insert_cell(&mut self, row: usize, index: usize, node: Node) {
        self.rows[row].cells.insert(index, node);
        self.follow(|end| match end {
            End::Words { row: own, cell, at } if own == row && cell >= index => End::Words {
                row,
                cell: cell + 1,
                at,
            },
            End::Cell { row: own, cell } if own == row && cell >= index => End::Cell {
                row,
                cell: cell + 1,
            },
            end => end,
        });
    }

    fn remove_cell(&mut self, (row, index): (usize, usize)) {
        self.rows[row].cells.remove(index);
        self.follow(|end| match end {
            End::Words { row: own, cell, .. } if own == row && cell == index => {
                End::Cell { row, cell }
            }
            End::Words { row: own, cell, at } if own == row && cell > index => End::Words {
                row,
                cell: cell - 1,
                at,
            },
            End::Cell { row: own, cell } if own == row && cell > index => End::Cell {
                row,
                cell: cell - 1,
            },
            end => end,
        });
    }

    fn insert_row(&mut self, at: usize, cells: Vec<Node>) {
        let beside = &self.rows[at.min(self.rows.len() - 1)];
        // A new last row stands with the row above it, any other with the row
        // it pushes down, unless that begins a part of the table.
        let beside = match at.checked_sub(1) {
            Some(above) if self.rows[above].section.is_some() => &self.rows[above],
            _ => beside,
        };
        let row = Row {
            section: beside.section.clone(),
            shell: ElementShell::html("tr"),
            cells,
            rest: Vec::new(),
        };
        self.rows.insert(at, row);
        self.follow(|end| match end {
            End::Words {
                row,
                cell,
                at: words,
            } if row >= at => End::Words {
                row: row + 1,
                cell,
                at: words,
            },
            End::Cell { row, cell } if row >= at => End::Cell { row: row + 1, cell },
            End::Row { row } if row >= at => End::Row { row: row + 1 },
            end => end,
        });
    }

    fn take_row(&mut self, at: usize) -> Row {
        let taken = self.rows.remove(at);
        self.follow(|end| match end {
            End::Words { row, .. } | End::Cell { row, .. } if row == at => End::Row { row },
            End::Words {
                row,
                cell,
                at: words,
            } if row > at => End::Words {
                row: row - 1,
                cell,
                at: words,
            },
            End::Cell { row, cell } if row > at => End::Cell { row: row - 1, cell },
            End::Row { row } if row > at => End::Row { row: row - 1 },
            end => end,
        });
        taken
    }

    // The commands themselves, each named after the one it follows in
    // `prosemirror-tables`.

    fn add_row(&mut self, map: &Map, row: usize) {
        let is_header =
            |own: usize| (0..map.width).all(|column| is_head(self.cell(map.at(own, column))));
        let mut beside = Some(row.saturating_sub(1));
        if is_header(row.saturating_sub(1)) {
            beside = (row != 0 && row != map.height).then_some(row);
        }
        let mut cells = Vec::new();
        let mut taller_cells = Vec::new();
        let mut column = 0;
        while column < map.width {
            let above = row
                .checked_sub(1)
                .filter(|_| row < map.height)
                .map(|above| map.at(above, column));
            if above.is_some_and(|above| above == map.at(row, column)) {
                let cell = map.at(row, column);
                taller_cells.push(cell);
                column += spans(self.cell(cell)).1;
                continue;
            }
            let head = beside.is_some_and(|beside| is_head(self.cell(map.at(beside, column))));
            cells.push(empty_cell(head));
            column += 1;
        }
        for cell in taller_cells {
            self.change(cell, |cell| taller(cell, spans(cell).0 + 1));
        }
        self.insert_row(row, cells);
    }

    fn remove_row(&mut self, map: &Map, row: usize) {
        let mut seen = Vec::new();
        let mut shorter = Vec::new();
        let mut lower = Vec::new();
        let mut column = 0;
        while column < map.width {
            let place = map.at(row, column);
            if !seen.contains(&place) {
                seen.push(place);
                if row > 0 && place == map.at(row - 1, column) {
                    shorter.push(place);
                    column += spans(self.cell(place)).1 - 1;
                } else if row + 1 < map.height && place == map.at(row + 1, column) {
                    let cell = self.cell(place);
                    lower.push((
                        map.index_at(self, row + 1, column),
                        taller(cell, spans(cell).0 - 1),
                    ));
                    column += spans(cell).1 - 1;
                }
            }
            column += 1;
        }
        for cell in shorter {
            self.change(cell, |cell| taller(cell, spans(cell).0 - 1));
        }
        self.take_row(row);
        for (added, (index, cell)) in lower.into_iter().enumerate() {
            self.insert_cell(row, index + added, cell);
        }
    }

    fn add_column(&mut self, map: &Map, column: usize) {
        let is_header =
            |own: usize| (0..map.height).all(|row| is_head(self.cell(map.at(row, own))));
        let mut beside = Some(column.saturating_sub(1));
        if is_header(column.saturating_sub(1)) {
            beside = (column != 0 && column != map.width).then_some(column);
        }
        let mut row = 0;
        while row < map.height {
            let place = (column < map.width).then(|| map.at(row, column));
            if column > 0 && place.is_some_and(|place| map.at(row, column - 1) == place) {
                let place = place.expect("a place");
                let left = map.rect(place).expect("a cell of the grid").left;
                self.change(place, |cell| {
                    wider(cell, spans(cell).1 + 1, |widths| {
                        widths.insert((column - left).min(widths.len()), None);
                    })
                });
                row += spans(self.cell(place)).0.max(1);
                continue;
            }
            let head = beside.is_some_and(|beside| is_head(self.cell(map.at(row, beside))));
            let index = map.index_at(self, row, column);
            self.insert_cell(row, index, empty_cell(head));
            row += 1;
        }
    }

    fn remove_column(&mut self, map: &Map, column: usize) {
        let mut row = 0;
        while row < map.height {
            let place = map.at(row, column);
            let (rowspan, colspan) = spans(self.cell(place));
            let reaches = column > 0 && map.at(row, column - 1) == place
                || column + 1 < map.width && map.at(row, column + 1) == place;
            if reaches {
                let left = map.rect(place).expect("a cell of the grid").left;
                self.change(place, |cell| {
                    wider(cell, colspan - 1, |widths| {
                        if column - left < widths.len() {
                            widths.remove(column - left);
                        }
                    })
                });
            } else {
                self.remove_cell(place);
            }
            row += rowspan.max(1);
        }
    }

    fn merge(&mut self, map: &Map, rect: Rect) -> Result<(), EditorError> {
        let cells = map.cells(rect);
        if map.is_crossed(rect) || cells.len() < 2 {
            return Err(EditorError::UnsupportedStructure(
                "Choose two or more whole cells to merge",
            ));
        }
        let first = cells[0];
        let mut content = Vec::new();
        for cell in &cells[1..] {
            let node = self.cell(*cell);
            if !is_empty(node) {
                content.extend(words_of(node));
            }
        }
        for cell in cells[1..].iter().rev() {
            self.remove_cell(*cell);
        }
        let width = rect.right - rect.left;
        self.change(first, |cell| {
            let own = spans(cell).1;
            let cell = wider(cell, width, |widths| widths.resize(width.max(own), None));
            let cell = taller(&cell, rect.bottom - rect.top);
            if content.is_empty() {
                return cell;
            }
            let mut words = if is_empty(&cell) {
                Vec::new()
            } else {
                words_of(&cell)
            };
            words.append(&mut content);
            let shell = cell.as_element().expect("a cell").shell.clone();
            Node::element(shell, words)
        });
        self.ends = [End::Cell {
            row: first.0,
            cell: first.1,
        }; 2];
        Ok(())
    }

    fn split(&mut self, map: &Map, place: (usize, usize)) {
        let rect = map.rect(place).expect("a cell of the grid");
        let cell = self.cell(place).clone();
        let element = cell.as_element().expect("a cell");
        let widths = column_widths(&element.shell);
        let piece = |offset: usize, children: Vec<Node>| {
            let mut shell = element.shell.clone();
            shell.remove_attr("rowspan");
            shell.remove_attr("colspan");
            let own = widths
                .as_ref()
                .and_then(|widths| widths.get(offset).copied().flatten());
            set_column_widths(&mut shell, Some(&[own]));
            Node::element(shell, children)
        };
        for row in rect.top..rect.bottom {
            let mut index = match row == rect.top {
                true => place.1 + 1,
                false => map.index_at(self, row, rect.left),
            };
            for column in rect.left..rect.right {
                if (row, column) == (rect.top, rect.left) {
                    continue;
                }
                let empty = vec![Node::paragraph(Vec::new())];
                self.insert_cell(row, index, piece(column - rect.left, empty));
                index += 1;
            }
        }
        self.rows[place.0].cells[place.1] = piece(0, element.children.clone());
    }

    /// The first row or column becomes a header, or ends being one. The corner
    /// belongs to both.
    fn toggle_header(&mut self, map: &Map, column: bool) {
        let all = |right: usize, bottom: usize| {
            let rect = Rect {
                top: 0,
                left: 0,
                bottom,
                right,
            };
            map.cells(rect)
                .into_iter()
                .all(|cell| is_head(self.cell(cell)))
        };
        let (row_on, column_on) = (all(map.width, 1), all(1, map.height));
        let (rect, on) = if column {
            let top = usize::from(row_on);
            (
                Rect {
                    top: top.min(map.height),
                    left: 0,
                    bottom: map.height,
                    right: 1,
                },
                column_on,
            )
        } else {
            let left = usize::from(column_on);
            (
                Rect {
                    top: 0,
                    left: left.min(map.width),
                    bottom: 1,
                    right: map.width,
                },
                row_on,
            )
        };
        for cell in map.cells(rect) {
            self.change(cell, |cell| {
                reshelled(cell, |shell| {
                    shell.tag = if on { "td" } else { "th" }.into();
                })
            });
        }
    }

    /// Every cell takes the width its column has: the first one written in it,
    /// or the first that two cells agree on.
    fn settle_widths(&mut self) {
        let Ok(map) = Map::of(self) else {
            return;
        };
        let mut columns: Vec<Option<(u16, usize)>> = vec![None; map.width];
        let whole = Rect {
            top: 0,
            left: 0,
            bottom: map.height,
            right: map.width,
        };
        for place in map.cells(whole) {
            let shell = &self.cell(place).as_element().expect("a cell").shell;
            let Some(widths) = column_widths(shell) else {
                continue;
            };
            let rect = map.rect(place).expect("a cell of the grid");
            for (column, width) in (rect.left..rect.right).zip(widths) {
                let Some(width) = width else { continue };
                for _ in rect.top..rect.bottom {
                    match &mut columns[column] {
                        Some((own, times)) if *own == width => *times += 1,
                        Some((_, times)) if *times > 1 => {}
                        own => *own = Some((width, 1)),
                    }
                }
            }
        }
        self.set_widths(&map, |column| columns[column].map(|(width, _)| width));
    }

    fn set_widths(&mut self, map: &Map, width: impl Fn(usize) -> Option<u16>) {
        let whole = Rect {
            top: 0,
            left: 0,
            bottom: map.height,
            right: map.width,
        };
        for place in map.cells(whole) {
            let rect = map.rect(place).expect("a cell of the grid");
            self.change(place, |cell| {
                reshelled(cell, |shell| {
                    let mut own = column_widths(shell).unwrap_or_default();
                    own.resize(rect.right - rect.left, None);
                    for (offset, own) in own.iter_mut().enumerate() {
                        *own = width(rect.left + offset).or(*own);
                    }
                    set_column_widths(shell, Some(&own));
                })
            });
        }
    }
}

/// What a cell holds, as blocks.
fn words_of(cell: &Node) -> Vec<Node> {
    let element = cell.as_element().expect("a cell");
    if element.is_text_block {
        return vec![Node::paragraph(element.children.clone())];
    }
    element.children.clone()
}

/// The table around the selection, with both ends found in it.
struct Opened {
    path: NodePath,
    format: TableFormat,
    sheet: Sheet,
    map: Map,
    /// The chosen cells, or the caret's.
    rect: Rect,
    chosen: bool,
}

fn open(document: &RichDocument, selection: Selection) -> Result<Opened, EditorError> {
    let outside = EditorError::UnsupportedStructure("Put the cursor in a table first");
    let place = |offset| {
        let path = document.block_at(offset)?.path;
        tables::cell_of(document, &path)
    };
    let range = selection.range();
    let first = place(selection.anchor).ok_or(outside.clone())?;
    let head = place(selection.head).ok_or(outside.clone())?;
    let path = tables::table_of(document, &first).ok_or(outside.clone())?;
    if tables::table_of(document, &head).as_ref() != Some(&path) {
        return Err(EditorError::UnsupportedStructure(
            "The selection reaches out of the table",
        ));
    }
    let mended = tables::mended(document.node(&path).ok_or(outside.clone())?);
    let table = mended.as_element().ok_or(outside.clone())?;
    let mut sheet = Sheet::open(table);
    let map = Map::of(&sheet)?;
    let mut rows = Vec::new();
    tables::collect_rows(&mended, &mut path.clone(), &mut rows);
    let locate = |cell: &NodePath| {
        let (index, row) = cell.split_last()?;
        let row_index = rows.iter().position(|own| own == row)?;
        let children = &document.node(row)?.as_element()?.children;
        let index = children[..*index]
            .iter()
            .filter(|child| is_cell(child))
            .count();
        Some((row_index, index))
    };
    let (anchor, last) = (
        locate(&first).ok_or(outside.clone())?,
        locate(&head).ok_or(outside.clone())?,
    );
    let chosen = first != head && !range.is_empty();
    let end = |(row, cell): (usize, usize), path: &NodePath, offset: usize| {
        if chosen {
            return End::Cell { row, cell };
        }
        let start = document.offset_of_node(path).unwrap_or(offset);
        End::Words {
            row,
            cell,
            at: offset - start,
        }
    };
    sheet.ends = [
        end(anchor, &first, selection.anchor),
        end(last, &head, selection.head),
    ];
    let cells = [map.rect(anchor), map.rect(last)];
    let [Some(first), Some(last)] = cells else {
        return Err(outside);
    };
    Ok(Opened {
        format: TableFormat::of(table),
        path,
        rect: Map::between(first, last),
        sheet,
        map,
        chosen,
    })
}

/// What can be done with the table at the selection.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct TableState {
    pub path: NodePath,
    pub format: TableFormat,
    pub cells: CommonFormat,
    pub columns: usize,
    pub merge: bool,
    pub split: bool,
}

impl RichDocument {
    /// The table around a selection and the format of its chosen cells.
    pub fn table_at(&self, selection: Selection) -> Option<TableState> {
        let opened = open(self, selection).ok()?;
        let Opened {
            sheet, map, rect, ..
        } = &opened;
        let cells = map.cells(*rect);
        let formats: Vec<_> = cells
            .iter()
            .map(|cell| CellFormat::of(&sheet.cell(*cell).as_element().expect("a cell").shell))
            .collect();
        Some(TableState {
            merge: opened.chosen && !map.is_crossed(*rect),
            split: !opened.chosen && spans(sheet.cell(cells[0])) != (1, 1),
            cells: CommonFormat::of(&formats),
            columns: map.width,
            path: opened.path.clone(),
            format: opened.format,
        })
    }
}

/// Carry out a command on the table around the selection.
pub(super) fn apply(
    document: &RichDocument,
    selection: Selection,
    command: TableCommand,
) -> Result<(RichDocument, Selection), EditorError> {
    let Opened {
        path,
        mut format,
        mut sheet,
        map,
        rect,
        chosen,
    } = open(document, selection)?;
    let whole_rows = rect.left == 0 && rect.right == map.width;
    let whole_columns = rect.top == 0 && rect.bottom == map.height;
    // Deleting all there is of a table is left to its own command.
    let mut deletes = false;
    match command {
        TableCommand::AddRowBefore | TableCommand::AddRowAfter => {
            if map.height >= 100 {
                return Err(EditorError::InvalidTableSize);
            }
            let above = command == TableCommand::AddRowBefore;
            sheet.add_row(&map, if above { rect.top } else { rect.bottom });
        }
        TableCommand::AddColumnBefore | TableCommand::AddColumnAfter => {
            if map.width >= 100 {
                return Err(EditorError::InvalidTableSize);
            }
            let left = command == TableCommand::AddColumnBefore;
            sheet.add_column(&map, if left { rect.left } else { rect.right });
        }
        TableCommand::DeleteRow | TableCommand::DeleteColumn => {
            let rows = command == TableCommand::DeleteRow;
            if (rows && whole_columns) || (!rows && whole_rows) {
                return Ok((document.clone(), selection));
            }
            deletes = true;
            let range = if rows {
                rect.top..rect.bottom
            } else {
                rect.left..rect.right
            };
            for index in range.rev() {
                let map = Map::of(&sheet)?;
                if rows {
                    sheet.remove_row(&map, index);
                } else {
                    sheet.remove_column(&map, index);
                }
            }
        }
        TableCommand::DeleteTable => return delete(document, &path),
        TableCommand::MergeCells => sheet.merge(&map, rect)?,
        TableCommand::SplitCell => {
            let cells = map.cells(rect);
            if cells.len() != 1 || spans(sheet.cell(cells[0])) == (1, 1) {
                return Ok((document.clone(), selection));
            }
            sheet.split(&map, cells[0]);
        }
        TableCommand::ToggleHeaderRow => sheet.toggle_header(&map, false),
        TableCommand::ToggleHeaderColumn => sheet.toggle_header(&map, true),
        TableCommand::DistributeColumns { width } => {
            if map.width < 2 {
                return Ok((document.clone(), selection));
            }
            let own = || {
                (0..map.width)
                    .map(|column| own_width(&sheet, &map, column))
                    .sum::<Option<u32>>()
            };
            let set = match format.width {
                Some(table_format::TableWidth::Pixels(width)) => Some(u32::from(width)),
                _ => None,
            };
            let total = width
                .map(u32::from)
                .or(set)
                .or_else(own)
                .unwrap_or(map.width as u32 * 120);
            let widths = equal_columns(map.width, total);
            sheet.set_widths(&map, |column| Some(widths[column]));
        }
        TableCommand::Width(width) => format.width = width,
        TableCommand::Align(align) => format.align = align,
        TableCommand::Style(style) => format.style = style,
        TableCommand::Caption(words) => {
            format.caption = words.as_deref().and_then(table_format::caption);
        }
        TableCommand::Cells(change) => change_cells(&mut sheet, &map.cells(rect), &change),
    }
    sheet.settle_widths();
    let edited = sheet.closed(&format);
    let result = document
        .replace_node(&path, vec![edited])
        .ok_or(EditorError::MissingTextBlock)?;
    let selection = resolve(
        &result,
        &path,
        &sheet,
        chosen,
        deletes,
        whole_rows,
        whole_columns,
    )?;
    Ok((result, selection))
}

fn table_at<'a>(document: &'a RichDocument, path: &[usize]) -> Result<&'a Element, EditorError> {
    document
        .node(path)
        .and_then(Node::as_element)
        .filter(|element| element.kind == super::NodeKind::Table)
        .ok_or(EditorError::UnsupportedStructure("This is no table"))
}

/// Give one column a width. Nothing else in the table moves, so the selection
/// stands where it stood.
pub(super) fn resize_column(
    document: &RichDocument,
    path: &[usize],
    column: usize,
    width: u16,
) -> Result<RichDocument, EditorError> {
    let table = table_at(document, path)?;
    let mut sheet = Sheet::open(table);
    let map = Map::of(&sheet)?;
    let width = width.max(table_format::LEAST_COLUMN);
    sheet.set_widths(&map, |own| (own == column).then_some(width));
    document
        .replace_node(path, vec![sheet.closed(&TableFormat::of(table))])
        .ok_or(EditorError::MissingTextBlock)
}

pub(super) fn caption(
    document: &RichDocument,
    path: &[usize],
    words: Option<&str>,
) -> Result<RichDocument, EditorError> {
    let table = table_at(document, path)?;
    let mut format = TableFormat::of(table);
    format.caption = words.and_then(table_format::caption);
    document
        .replace_node(path, vec![Sheet::open(table).closed(&format)])
        .ok_or(EditorError::MissingTextBlock)
}

fn own_width(sheet: &Sheet, map: &Map, column: usize) -> Option<u32> {
    (0..map.height)
        .rev()
        .find_map(|row| {
            let place = map.at(row, column);
            let left = map.rect(place)?.left;
            let widths = column_widths(&sheet.cell(place).as_element()?.shell)?;
            widths.get(column - left).copied().flatten()
        })
        .filter(|width| *width >= table_format::LEAST_COLUMN)
        .map(u32::from)
}

fn change_cells(sheet: &mut Sheet, cells: &[(usize, usize)], change: &CellChange) {
    for cell in cells {
        sheet.change(*cell, |cell| {
            let format = CellFormat::of(&cell.as_element().expect("a cell").shell);
            let next = change.applied(&format);
            if next == format {
                return cell.clone();
            }
            reshelled(cell, |shell| next.write(shell))
        });
    }
}

fn delete(
    document: &RichDocument,
    path: &[usize],
) -> Result<(RichDocument, Selection), EditorError> {
    let start = document
        .offset_of_node(path)
        .ok_or(EditorError::MissingTextBlock)?;
    let result = tables::remove_table(document, path)?;
    let caret = result
        .blocks()
        .into_iter()
        .find(|block| block.range.start >= start)
        .map_or_else(
            || result.text_len().saturating_sub(1),
            |block| block.range.start,
        );
    Ok((result, Selection::caret(caret)))
}

/// Where the selection stands in the changed table.
fn resolve(
    document: &RichDocument,
    path: &[usize],
    sheet: &Sheet,
    chosen: bool,
    deletes: bool,
    whole_rows: bool,
    whole_columns: bool,
) -> Result<Selection, EditorError> {
    let missing = EditorError::MissingTextBlock;
    let mut rows = Vec::new();
    let table = document.node(path).ok_or(missing.clone())?;
    tables::collect_rows(table, &mut path.to_vec(), &mut rows);
    let words = |(row, cell): (usize, usize)| -> Option<Range<usize>> {
        let mut path = rows.get(row)?.clone();
        let children = &document.node(&path)?.as_element()?.children;
        let index = children
            .iter()
            .enumerate()
            .filter(|(_, child)| is_cell(child))
            .nth(cell)?
            .0;
        path.push(index);
        tables::words_within(document, &path)
    };
    let exists = |(row, cell): (usize, usize)| {
        sheet
            .rows
            .get(row)
            .is_some_and(|row| cell < row.cells.len())
    };
    let places: Vec<_> = sheet
        .rows
        .iter()
        .enumerate()
        .flat_map(|(row, own)| (0..own.cells.len()).map(move |cell| (row, cell)))
        .collect();
    // Where the words after a place begin, and where those before it end.
    let after = |place: (usize, usize)| {
        let cell = places.iter().find(|own| **own >= place)?;
        words(*cell).map(|words| words.start)
    };
    let before = |place: (usize, usize)| {
        let cell = places.iter().rfind(|own| **own < place)?;
        words(*cell).map(|words| words.end)
    };
    let near = |row: usize, cell: usize| after((row, cell)).or_else(|| before((row, cell)));
    if chosen && let [End::Cell { row, cell }, End::Cell { row: r, cell: c }] = sheet.ends {
        let (mut anchor, mut head) = ((row, cell), (r, c));
        if exists(anchor) && exists(head) {
            let map = Map::of(sheet)?;
            if whole_rows || whole_columns {
                (anchor, head) = stretched(&map, anchor, head, whole_rows);
            }
            let (Some(first), Some(last)) = (words(anchor), words(head)) else {
                return Err(missing);
            };
            // A single cell is chosen by its words.
            return Ok(Selection::new(first.start, last.end));
        }
        if !deletes {
            return Err(missing);
        }
    }
    // Of a deleted choice the ends draw together until they meet words.
    let gone = |end| match end {
        End::Cell { row, cell } => (row, cell),
        End::Row { row } | End::Words { row, .. } => (row, 0),
    };
    if chosen && deletes {
        let [anchor, head] = sheet.ends.map(gone);
        let ends = if anchor < head {
            (
                after(anchor).or_else(|| before(anchor)),
                before(head).or_else(|| after(head)),
            )
        } else {
            (
                before(anchor).or_else(|| after(anchor)),
                after(head).or_else(|| before(head)),
            )
        };
        let (Some(first), Some(last)) = ends else {
            return Err(missing);
        };
        let crossed = (first < last) != (anchor < head);
        return Ok(Selection::new(if crossed { last } else { first }, last));
    }
    let end = |end: End| match end {
        End::Words { row, cell, at } => {
            let mut path = rows.get(row)?.clone();
            let children = &document.node(&path)?.as_element()?.children;
            let index = children
                .iter()
                .enumerate()
                .filter(|(_, child)| is_cell(child))
                .nth(cell)?
                .0;
            path.push(index);
            let start = document.offset_of_node(&path)?;
            Some(start + at)
        }
        End::Cell { row, cell } => near(row, cell),
        End::Row { row } => near(row, 0),
    };
    let [anchor, head] = sheet.ends;
    let head_at = end(head).ok_or(missing.clone())?;
    let anchor_at = match anchor {
        End::Words { .. } => end(anchor).ok_or(missing)?,
        _ => head_at,
    };
    Ok(Selection::new(anchor_at, head_at))
}

/// Whole rows or columns stay whole when the table grows.
fn stretched(
    map: &Map,
    anchor: (usize, usize),
    head: (usize, usize),
    rows: bool,
) -> ((usize, usize), (usize, usize)) {
    let (Some(first), Some(last)) = (map.rect(anchor), map.rect(head)) else {
        return (anchor, head);
    };
    if rows {
        if first.left <= last.left {
            (map.at(first.top, 0), map.at(last.top, map.width - 1))
        } else {
            (map.at(first.top, map.width - 1), map.at(last.top, 0))
        }
    } else if first.top <= last.top {
        (map.at(0, first.left), map.at(map.height - 1, last.left))
    } else {
        (map.at(map.height - 1, first.left), map.at(0, last.left))
    }
}

/// Put the words of every chosen cell in a list or a quote, each cell as a
/// page of its own. Only when all of them have it already do they lose it.
/// The web editor changes one cell of the choice.
pub(super) fn toggle_in_cells(
    document: &RichDocument,
    selection: Selection,
    kind: &super::NodeKind,
) -> Option<Result<RichDocument, EditorError>> {
    let paths = document.chosen_cells(&selection.range());
    if paths.is_empty() {
        return None;
    }
    let has = |page: &RichDocument| {
        page.nodes()
            .iter()
            .filter_map(Node::as_element)
            .all(|element| element.kind == *kind)
    };
    let pages: Vec<_> = paths
        .iter()
        .filter_map(|path| Some((path, RichDocument::new(words_of(document.node(path)?)))))
        .collect();
    let all = pages.iter().all(|(_, page)| has(page));
    let changed = pages.iter().filter(|(_, page)| all || !has(page)).try_fold(
        document.clone(),
        |document, (path, page)| {
            let whole = Selection::new(0, page.text_len().saturating_sub(1));
            let page = match kind {
                super::NodeKind::List(kind) => super::structure::toggle_list(page, whole, *kind)?,
                _ => super::structure::toggle_quote(page, whole)?,
            };
            let shell = &document
                .node(path)
                .and_then(Node::as_element)
                .ok_or(EditorError::MissingTextBlock)?
                .shell;
            document
                .replace_node(
                    path,
                    vec![Node::element(shell.clone(), page.nodes().to_vec())],
                )
                .ok_or(EditorError::MissingTextBlock)
        },
    );
    Some(changed)
}

/// Enter with chosen cells opens a new paragraph below the words of the one
/// where the choice ended.
pub(super) fn enter(
    document: &RichDocument,
    selection: Selection,
) -> Option<(RichDocument, Selection)> {
    if document.chosen_cells(&selection.range()).is_empty() {
        return None;
    }
    let path = tables::cell_of(document, &document.block_at(selection.head)?.path)?;
    let cell = document.node(&path)?;
    let mut words = words_of(cell);
    words.push(Node::paragraph(Vec::new()));
    let shell = cell.as_element()?.shell.clone();
    let document = document.replace_node(&path, vec![Node::element(shell, words)])?;
    let caret = tables::words_within(&document, &path)?.end;
    Some((document, Selection::caret(caret)))
}

/// The words of the next cell or the one before, which Tab chooses. After the
/// last cell there is none.
pub(super) fn beside(
    document: &RichDocument,
    selection: Selection,
    forward: bool,
) -> Option<Option<Selection>> {
    let place = |offset| tables::cell_of(document, &document.block_at(offset)?.path);
    let (anchor, head) = (place(selection.anchor)?, place(selection.head)?);
    let own = if anchor > head { anchor } else { head };
    let table = tables::table_of(document, &own)?;
    let mut rows = Vec::new();
    tables::collect_rows(document.node(&table)?, &mut table.clone(), &mut rows);
    let cells: Vec<NodePath> = rows
        .iter()
        .flat_map(|row| {
            let children = document
                .node(row)
                .and_then(Node::as_element)
                .map_or(&[][..], |row| row.children.as_slice());
            children
                .iter()
                .enumerate()
                .filter(|(_, child)| is_cell(child))
                .map(|(index, _)| {
                    let mut path = row.clone();
                    path.push(index);
                    path
                })
        })
        .collect();
    let index = cells.iter().position(|cell| *cell == own)?;
    let next = if forward {
        cells.get(index + 1)
    } else {
        index.checked_sub(1).map(|index| &cells[index])
    };
    Some(next.and_then(|cell| {
        tables::words_within(document, cell).map(|words| Selection::new(words.start, words.end))
    }))
}

/// Give the tables of pasted content the frame the web editor writes.
pub(super) fn framed(node: &Node) -> Node {
    let Some(element) = node.as_element() else {
        return node.clone();
    };
    if element.is_text_block || element.kind.is_atom() {
        return node.clone();
    }
    if element.kind == super::NodeKind::Table {
        let sheet = Sheet::open(element);
        return if sheet.rows.is_empty() {
            node.clone()
        } else {
            sheet.closed(&TableFormat::of(element))
        };
    }
    let children = element.children.iter().map(framed).collect();
    Node::element(element.shell.clone(), children)
}
