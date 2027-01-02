use std::{
    collections::{BTreeMap, BTreeSet},
    ops::Range,
};

use super::{
    EditorError, ElementShell, Node, NodeKind, NodePath, RichDocument, Selection,
    command::empty_cell,
};

#[derive(Clone)]
pub(super) struct Cell {
    pub(super) path: NodePath,
    pub(super) row: usize,
    pub(super) column: usize,
    pub(super) rowspan: usize,
    pub(super) colspan: usize,
    node: Node,
}
struct Grid {
    table_path: NodePath,
    table: Node,
    rows: Vec<NodePath>,
    cells: Vec<Cell>,
    slots: Vec<Vec<usize>>,
    width: usize,
}

/// The cell holding a block, when it lies in a table.
pub(super) fn cell_of(document: &RichDocument, path: &[usize]) -> Option<NodePath> {
    (1..=path.len())
        .rev()
        .map(|end| &path[..end])
        .find(|path| {
            document
                .node(path)
                .and_then(Node::as_element)
                .is_some_and(|element| matches!(element.kind, NodeKind::TableCell { .. }))
        })
        .map(<[usize]>::to_vec)
}

/// The table a cell stands in.
pub(super) fn table_of(document: &RichDocument, cell: &[usize]) -> Option<NodePath> {
    (1..=cell.len())
        .rev()
        .map(|end| &cell[..end])
        .find(|path| {
            document
                .node(path)
                .and_then(Node::as_element)
                .is_some_and(|element| element.kind == NodeKind::Table)
        })
        .map(<[usize]>::to_vec)
}

/// A rectangle of cells in one table.
struct Choice {
    grid: Grid,
    rows: Range<usize>,
    columns: Range<usize>,
    /// The chosen cells in reading order, as indices into the grid.
    cells: BTreeSet<usize>,
}

impl Choice {
    fn is_whole_table(&self) -> bool {
        self.cells.len() == self.grid.cells.len()
    }

    fn paths(&self) -> impl Iterator<Item = &NodePath> {
        self.cells.iter().map(|&index| &self.grid.cells[index].path)
    }
}

/// The rectangle between the cells of two blocks. A merged cell that begins
/// outside of it is not among the chosen ones.
fn choose(document: &RichDocument, first: &[usize], last: &[usize]) -> Option<Choice> {
    let (first, last) = (cell_of(document, first)?, cell_of(document, last)?);
    let grid = grid_for(document, &first).ok()?;
    let find = |path: &NodePath| grid.cells.iter().find(|cell| cell.path == *path);
    let (first, last) = (find(&first)?, find(&last)?);
    let rows = first.row.min(last.row)..(first.row + first.rowspan).max(last.row + last.rowspan);
    let columns = first.column.min(last.column)
        ..(first.column + first.colspan).max(last.column + last.colspan);
    let cells = grid
        .cells
        .iter()
        .enumerate()
        .filter(|(_, cell)| rows.contains(&cell.row) && columns.contains(&cell.column))
        .map(|(index, _)| index)
        .collect();
    Some(Choice {
        grid,
        rows,
        columns,
        cells,
    })
}

/// The cells a selection covers when its ends lie in two cells of one table.
fn chosen(document: &RichDocument, range: &Range<usize>) -> Option<Choice> {
    if range.is_empty() {
        return None;
    }
    let first = document.block_at(range.start)?;
    let last = document.block_at(range.end)?;
    if first.path == last.path || cell_of(document, &first.path)? == cell_of(document, &last.path)?
    {
        return None;
    }
    choose(document, &first.path, &last.path)
}

impl RichDocument {
    /// The words a selection covers: one stretch, or the words of every cell
    /// it chose in a table.
    pub(crate) fn chosen_ranges(&self, range: Range<usize>) -> Vec<Range<usize>> {
        match chosen(self, &range) {
            Some(choice) => choice
                .paths()
                .filter_map(|path| {
                    let start = self.offset_of_node(path)?;
                    Some(start..start + self.node(path)?.projection_len())
                })
                .collect(),
            None => vec![range],
        }
    }

    /// The paths of the cells a selection chose in a table.
    pub(crate) fn chosen_cells(&self, range: &Range<usize>) -> Vec<NodePath> {
        chosen(self, range).map_or_else(Vec::new, |choice| choice.paths().cloned().collect())
    }
}

/// Give one of the chosen cells new words and empty the others. The table
/// keeps its shape.
fn rewrite_cells(
    document: &RichDocument,
    choice: &Choice,
    into: &[usize],
    words: Vec<Node>,
) -> Result<RichDocument, EditorError> {
    let edits = choice
        .paths()
        .map(|path| {
            let cell = document
                .node(path)
                .and_then(Node::as_element)
                .expect("a chosen cell");
            let words = if path == into {
                words.clone()
            } else {
                vec![Node::paragraph(Vec::new())]
            };
            (path.clone(), Some(Node::element(cell.shell.clone(), words)))
        })
        .collect();
    let edited = rewrite(
        &choice.grid.table,
        &mut choice.grid.table_path.clone(),
        &edits,
        &BTreeMap::new(),
    )
    .expect("the table stays");
    document
        .replace_node(&choice.grid.table_path, vec![edited])
        .ok_or(EditorError::MissingTextBlock)
}

/// Replace the words of the cells between two blocks. The first takes the new
/// ones.
pub(super) fn replace_cells(
    document: &RichDocument,
    first: &[usize],
    last: &[usize],
    words: Vec<Node>,
) -> Result<RichDocument, EditorError> {
    let choice = choose(document, first, last).ok_or(EditorError::UnsupportedStructure(
        "This table has an irregular shape; change its cells one at a time",
    ))?;
    let into = choice.paths().next().expect("a chosen cell").clone();
    rewrite_cells(document, &choice, &into, words)
}

/// Type over chosen cells, or cut them. The cell where the choice ended takes
/// the words, as on the web.
pub(super) fn retype(
    document: &RichDocument,
    selection: Selection,
    words: impl FnOnce() -> Vec<Node>,
) -> Option<Result<(RichDocument, Selection), EditorError>> {
    let choice = chosen(document, &selection.range())?;
    let into = cell_of(document, &document.block_at(selection.head)?.path)?;
    Some(
        rewrite_cells(document, &choice, &into, words()).and_then(|document| {
            let end = end_of_words(&document, &into).ok_or(EditorError::MissingTextBlock)?;
            Ok((document, Selection::caret(end)))
        }),
    )
}

/// Deleting every cell of a table deletes the table. Cutting or typing over
/// them keeps it.
pub(super) fn delete_whole(
    document: &RichDocument,
    range: &Range<usize>,
) -> Option<(RichDocument, Selection)> {
    let choice = chosen(document, range).filter(Choice::is_whole_table)?;
    let start = document.offset_of_node(&choice.grid.table_path)?;
    let document = remove_table(document, &choice.grid.table_path).ok()?;
    let start = start.min(document.text_len());
    Some((document, Selection::caret(start)))
}

/// Empty the chosen cells. They stay chosen.
pub(super) fn empty(
    document: &RichDocument,
    selection: Selection,
) -> Option<Result<(RichDocument, Selection), EditorError>> {
    let choice = chosen(document, &selection.range())?;
    let cell = |offset| cell_of(document, &document.block_at(offset)?.path);
    let (anchor, head) = (cell(selection.anchor)?, cell(selection.head)?);
    Some(
        rewrite_cells(document, &choice, &head, vec![Node::paragraph(Vec::new())]).and_then(
            |document| {
                let words =
                    |path| words_within(&document, path).ok_or(EditorError::MissingTextBlock);
                let selection = Selection::new(words(&anchor)?.start, words(&head)?.end);
                Ok((document, selection))
            },
        ),
    )
}

/// Cells on their way into a table, all rows equally wide.
struct Cells {
    width: usize,
    rows: Vec<Vec<Node>>,
}

impl Cells {
    fn of_table(table: &Node) -> Option<Self> {
        let table = mended(table);
        let document = RichDocument::new(vec![table]);
        let grid = grid_for(&document, &[0]).ok()?;
        let mut rows = vec![Vec::new(); grid.rows.len()];
        for cell in &grid.cells {
            rows[cell.row].push(cell.node.clone());
        }
        Some(Self {
            width: grid.width,
            rows,
        })
    }

    /// Repeat or clip the cells to fill a rectangle.
    fn filling(self, width: usize, height: usize) -> Self {
        let mut covered = vec![0; height.max(self.rows.len())];
        let source = self.rows.len();
        let rows = (0..height)
            .map(|row| {
                let cells = &self.rows[row % source];
                if row % source == 0 {
                    covered[row..].fill(0);
                }
                let mut column = covered[row];
                let mut filled = Vec::new();
                for cell in cells.iter().cycle() {
                    if column >= width {
                        break;
                    }
                    let shell = &cell.as_element().expect("cell").shell;
                    let colspan = span(shell, "colspan", 1).clamp(1, width - column);
                    let rowspan = span(shell, "rowspan", 1).clamp(1, height - row);
                    for below in covered.iter_mut().skip(row + 1).take(rowspan - 1) {
                        *below += colspan;
                    }
                    filled.push(with_spans(cell, rowspan, colspan));
                    column += colspan;
                }
                filled
            })
            .collect();
        Self { width, rows }
    }
}

/// Paste into chosen cells, or paste copied cells from the caret's cell on.
/// `None` when neither applies and the content goes in as usual.
pub(super) fn paste(
    document: &RichDocument,
    range: &Range<usize>,
    copied: Option<Node>,
    blocks: impl FnOnce() -> Vec<Node>,
) -> Option<Result<(RichDocument, Selection), EditorError>> {
    let cells = copied.as_ref().and_then(Cells::of_table);
    let (grid, top, left, cells) = if let Some(choice) = chosen(document, range) {
        let cells = cells.unwrap_or_else(|| Cells {
            width: 1,
            rows: vec![vec![Node::element(ElementShell::html("td"), blocks())]],
        });
        let cells = cells.filling(choice.columns.len(), choice.rows.len());
        (choice.grid, choice.rows.start, choice.columns.start, cells)
    } else {
        let cells = cells?;
        let path = cell_of(document, &document.block_at(range.start)?.path)?;
        let grid = match grid_for(document, &path) {
            Ok(grid) => grid,
            Err(error) => return Some(Err(error)),
        };
        let cell = grid.cells.iter().find(|cell| cell.path == path)?;
        let (top, left) = (cell.row, cell.column);
        (grid, top, left, cells)
    };
    Some(insert_cells(document, grid, top, left, cells))
}

/// Put cells over a rectangle of a table that begins at `top`, `left`. The
/// table grows when they need more room, and merged cells that reach into the
/// rectangle are divided at its edge.
fn insert_cells(
    document: &RichDocument,
    grid: Grid,
    top: usize,
    left: usize,
    cells: Cells,
) -> Result<(RichDocument, Selection), EditorError> {
    let (bottom, right) = (top + cells.rows.len(), left + cells.width);
    if bottom > 100 || right > 100 {
        return Err(EditorError::InvalidTableSize);
    }
    let is_head = |node: &Node| {
        node.as_element()
            .is_some_and(|element| element.shell.tag == "th")
    };
    let (height, width) = (grid.rows.len(), grid.width);
    let mut placed: Vec<_> = grid.cells.clone();
    let place = |row, column, rowspan, colspan, node| Cell {
        path: Vec::new(),
        row,
        column,
        rowspan,
        colspan,
        node,
    };
    for row in 0..height {
        let last = grid.cells.iter().rfind(|cell| cell.row == row);
        let head = last.is_some_and(|cell| is_head(&cell.node));
        placed.extend((width..right).map(|column| place(row, column, 1, 1, empty_cell(head))));
    }
    for row in height..bottom {
        placed.extend((0..width.max(right)).map(|column| {
            let head = column < width && is_head(&grid.cells[grid.slots[height - 1][column]].node);
            place(row, column, 1, 1, empty_cell(head))
        }));
    }
    let empty = |cell: &Cell| {
        let shell = cell.node.as_element().expect("cell").shell.clone();
        Node::element(shell, vec![Node::paragraph(Vec::new())])
    };
    for edge in [top, bottom] {
        for index in 0..placed.len() {
            let cell = placed[index].clone();
            let crosses = cell.column < right && cell.column + cell.colspan > left;
            if crosses && cell.row < edge && cell.row + cell.rowspan > edge {
                placed[index].rowspan = edge - cell.row;
                let rest = cell.row + cell.rowspan - edge;
                placed.push(place(edge, cell.column, rest, cell.colspan, empty(&cell)));
            }
        }
    }
    for edge in [left, right] {
        for index in 0..placed.len() {
            let cell = placed[index].clone();
            let crosses = cell.row < bottom && cell.row + cell.rowspan > top;
            if crosses && cell.column < edge && cell.column + cell.colspan > edge {
                placed[index].colspan = edge - cell.column;
                let rest = cell.column + cell.colspan - edge;
                placed.push(place(cell.row, edge, cell.rowspan, rest, empty(&cell)));
            }
        }
    }
    placed.retain(|cell| {
        !((top..bottom).contains(&cell.row) && (left..right).contains(&cell.column))
    });
    let mut covered = vec![left; bottom - top];
    for (offset, row) in cells.rows.into_iter().enumerate() {
        for node in row {
            let shell = &node.as_element().expect("cell").shell;
            let (rowspan, colspan) = (span(shell, "rowspan", 1), span(shell, "colspan", 1));
            let column = covered[offset];
            for reached in covered.iter_mut().skip(offset).take(rowspan) {
                *reached += colspan;
            }
            placed.push(place(top + offset, column, rowspan, colspan, node));
        }
    }
    placed.sort_by_key(|cell| (cell.row, cell.column));

    // Rows take their cells back; anything else a row held stays at its end.
    let mut rows = vec![Vec::new(); height.max(bottom)];
    let (mut first, mut last) = ((top, 0), (top, 0));
    for cell in &placed {
        let place = (cell.row, rows[cell.row].len());
        if (cell.row, cell.column) == (top, left) {
            first = place;
        }
        if (cell.row..cell.row + cell.rowspan).contains(&(bottom - 1))
            && (cell.column..cell.column + cell.colspan).contains(&(right - 1))
        {
            last = place;
        }
        rows[cell.row].push(with_spans(&cell.node, cell.rowspan, cell.colspan));
    }
    let mut added: Vec<_> = rows
        .split_off(height)
        .into_iter()
        .map(|cells| Node::element(ElementShell::html("tr"), cells))
        .collect();
    let mut result = document.clone();
    for (path, mut children) in grid.rows.iter().zip(rows).rev() {
        let row = document
            .node(path)
            .and_then(Node::as_element)
            .expect("table row");
        children.extend(row.children.iter().filter(|child| !is_cell(child)).cloned());
        let mut replacements = vec![Node::element(row.shell.clone(), children)];
        replacements.append(&mut added);
        result = result
            .replace_node(path, replacements)
            .ok_or(EditorError::MissingTextBlock)?;
    }
    let path = |(row, index): (usize, usize)| {
        let mut path = grid.rows[row.min(height - 1)].clone();
        *path.last_mut().expect("row index") += row.saturating_sub(height - 1);
        path.push(index);
        path
    };
    let missing = EditorError::MissingTextBlock;
    let start = result.offset_of_node(&path(first)).ok_or(missing.clone())?;
    let end = end_of_words(&result, &path(last)).ok_or(missing)?;
    Ok((result, Selection::new(start, end)))
}

/// Where the words of a container end: before the line end that closes its
/// last paragraph, or after its last object.
fn end_of_words(document: &RichDocument, path: &[usize]) -> Option<usize> {
    let end = document.offset_of_node(path)? + document.node(path)?.projection_len();
    let closes = document
        .block_at(end.checked_sub(1)?)
        .is_some_and(|block| block.start + block.node.payload_len() == end - 1);
    Some(end - usize::from(closes))
}

/// The words of a container from the first to the last.
pub(super) fn words_within(document: &RichDocument, path: &[usize]) -> Option<Range<usize>> {
    let start = document.offset_of_node(path)?;
    Some(start..end_of_words(document, path)?)
}

pub(super) fn is_cell(node: &Node) -> bool {
    node.as_element()
        .is_some_and(|element| matches!(element.kind, NodeKind::TableCell { .. }))
}

/// A table of the chosen cells alone, or the whole table with its format. A
/// merged cell that reaches out of the choice is cut at its edge; one that
/// begins outside of it leaves an empty cell.
pub(super) fn copied(document: &RichDocument, range: &Range<usize>) -> Option<Node> {
    let choice = chosen(document, range)?;
    if choice.is_whole_table() {
        return Some(choice.grid.table);
    }
    let Choice {
        grid,
        rows,
        columns,
        ..
    } = &choice;
    let mut seen = BTreeSet::new();
    let rows = rows
        .clone()
        .map(|row| {
            let shell = &document.node(&grid.rows[row])?.as_element()?.shell;
            let cells = columns
                .clone()
                .filter_map(|column| {
                    let index = grid.slots[row][column];
                    seen.insert(index).then(|| &grid.cells[index])
                })
                .map(|cell| {
                    let bottom = (cell.row + cell.rowspan).min(rows.end);
                    let right = (cell.column + cell.colspan).min(columns.end);
                    let (top, left) = (cell.row.max(rows.start), cell.column.max(columns.start));
                    let node = if (top, left) == (cell.row, cell.column) {
                        cell.node.clone()
                    } else {
                        let shell = cell.node.as_element().expect("a cell").shell.clone();
                        Node::element(shell, vec![Node::paragraph(Vec::new())])
                    };
                    with_spans(&node, bottom - top, right - left)
                })
                .collect();
            Some(Node::element(shell.clone(), cells))
        })
        .collect::<Option<Vec<_>>>()?;
    Some(Node::element(
        ElementShell::html("table"),
        vec![Node::element(ElementShell::html("tbody"), rows)],
    ))
}

/// Mend the tables a slice of the manuscript cut through.
pub(super) fn mend_within(node: &Node) -> Node {
    let Some(element) = node.as_element() else {
        return node.clone();
    };
    if element.kind == NodeKind::Table {
        return mended(node);
    }
    if element.is_text_block || element.kind.is_atom() {
        return node.clone();
    }
    let children = element.children.iter().map(mend_within).collect();
    Node::element(element.shell.clone(), children)
}

/// Give short rows the cells they lack, so that the table is a full grid.
pub(super) fn mended(table: &Node) -> Node {
    let document = RichDocument::new(vec![table.clone()]);
    let mut rows = Vec::new();
    collect_rows(table, &mut vec![0], &mut rows);
    let mut covered = vec![0; rows.len()];
    for (row, path) in rows.iter().enumerate() {
        let Some(element) = document.node(path).and_then(Node::as_element) else {
            continue;
        };
        for cell in element.children.iter().filter(|child| is_cell(child)) {
            let shell = &cell.as_element().expect("cell").shell;
            let colspan = span(shell, "colspan", 1).max(1);
            let rowspan = match span(shell, "rowspan", 1) {
                0 => rows.len() - row,
                rowspan => rowspan,
            };
            for reached in covered.iter_mut().skip(row).take(rowspan) {
                *reached += colspan;
            }
        }
    }
    let width = covered.iter().copied().max().unwrap_or(0);
    let missing = rows
        .into_iter()
        .zip(covered)
        .filter(|(_, covered)| *covered < width)
        .map(|(path, covered)| {
            let cells = (covered..width).map(|_| (usize::MAX, empty_cell(false)));
            (path, cells.collect())
        })
        .collect::<BTreeMap<_, Vec<_>>>();
    if missing.is_empty() {
        return table.clone();
    }
    rewrite(table, &mut vec![0], &BTreeMap::new(), &missing).expect("the table stays")
}

/// Take a table out. Its container keeps at least one paragraph to write in.
pub(super) fn remove_table(
    document: &RichDocument,
    path: &[usize],
) -> Result<RichDocument, EditorError> {
    let missing = EditorError::MissingTextBlock;
    let without = document
        .replace_node(path, Vec::new())
        .ok_or(missing.clone())?;
    let parent = &path[..path.len() - 1];
    let siblings = if parent.is_empty() {
        without.nodes()
    } else {
        without
            .node(parent)
            .and_then(Node::as_element)
            .map_or(&[][..], |element| element.children.as_slice())
    };
    if siblings.iter().any(|node| node.projection_len() > 0) {
        return Ok(without);
    }
    document
        .replace_node(path, vec![Node::paragraph(Vec::new())])
        .ok_or(missing)
}

/// How many columns a table has, and where each of its cells stands. A table
/// with short rows has empty places; one with cells that overlap has no answer.
pub(super) fn cell_places(document: &RichDocument, table: &[usize]) -> Option<(usize, Vec<Cell>)> {
    let mut rows = Vec::new();
    collect_rows(document.node(table)?, &mut table.to_vec(), &mut rows);
    let (cells, _, width) = place_cells(document, &rows).ok()?;
    (width > 0).then_some((width, cells))
}

/// The cells of some rows, which of them fills each place, and the width.
type Placed = (Vec<Cell>, Vec<Vec<Option<usize>>>, usize);

fn place_cells(document: &RichDocument, rows: &[NodePath]) -> Result<Placed, EditorError> {
    let mut slots = vec![Vec::<Option<usize>>::new(); rows.len()];
    let mut cells = Vec::new();
    let mut width = 0;
    for (row, path) in rows.iter().enumerate() {
        let element = document
            .node(path)
            .and_then(Node::as_element)
            .expect("table row");
        let mut column = 0;
        for (child, node) in element.children.iter().enumerate() {
            let Some(element) = node
                .as_element()
                .filter(|element| matches!(element.kind, NodeKind::TableCell { .. }))
            else {
                continue;
            };
            while slots[row].get(column).is_some_and(Option::is_some) {
                column += 1;
            }
            let colspan = span(&element.shell, "colspan", 1).max(1);
            let rowspan_raw = span(&element.shell, "rowspan", 1);
            let rowspan = if rowspan_raw == 0 {
                rows.len() - row
            } else {
                rowspan_raw.min(rows.len() - row).max(1)
            };
            if column + colspan > 100 {
                return Err(EditorError::InvalidTableSize);
            }
            let index = cells.len();
            for slot_row in slots.iter_mut().skip(row).take(rowspan) {
                slot_row.resize(slot_row.len().max(column + colspan), None);
                for slot in slot_row.iter_mut().skip(column).take(colspan) {
                    if slot.is_some() {
                        return Err(EditorError::UnsupportedStructure(
                            "This table has overlapping merged cells",
                        ));
                    }
                    *slot = Some(index);
                }
            }
            let mut cell_path = path.clone();
            cell_path.push(child);
            cells.push(Cell {
                path: cell_path,
                row,
                column,
                rowspan,
                colspan,
                node: node.clone(),
            });
            width = width.max(column + colspan);
            column += colspan;
        }
    }
    Ok((cells, slots, width))
}

fn grid_for(document: &RichDocument, cell_path: &[usize]) -> Result<Grid, EditorError> {
    let mut table_path = cell_path.to_vec();
    while !table_path.is_empty() {
        if document
            .node(&table_path)
            .and_then(Node::as_element)
            .is_some_and(|element| element.kind == NodeKind::Table)
        {
            break;
        }
        table_path.pop();
    }
    let table = document
        .node(&table_path)
        .cloned()
        .ok_or(EditorError::UnsupportedStructure(
            "The selected cell has no table",
        ))?;
    let mut rows = Vec::new();
    collect_rows(&table, &mut table_path.clone(), &mut rows);
    if rows.is_empty() || rows.len() > 100 {
        return Err(EditorError::InvalidTableSize);
    }
    let (cells, slots, width) = place_cells(document, &rows)?;
    if width == 0
        || slots
            .iter()
            .any(|row| row.len() != width || row.iter().any(Option::is_none))
    {
        return Err(EditorError::UnsupportedStructure(
            "This table has an incomplete grid; its contents were preserved",
        ));
    }
    Ok(Grid {
        table_path,
        table,
        rows,
        cells,
        slots: slots
            .into_iter()
            .map(|row| row.into_iter().map(Option::unwrap).collect())
            .collect(),
        width,
    })
}

pub(super) fn collect_rows(node: &Node, path: &mut NodePath, rows: &mut Vec<NodePath>) {
    let Some(element) = node.as_element() else {
        return;
    };
    if element.kind == NodeKind::TableRow {
        rows.push(path.clone());
        return;
    }
    for (index, child) in element.children.iter().enumerate() {
        if child
            .as_element()
            .is_some_and(|element| element.kind == NodeKind::Table)
        {
            continue;
        }
        path.push(index);
        collect_rows(child, path, rows);
        path.pop();
    }
}

fn span(shell: &ElementShell, name: &str, fallback: usize) -> usize {
    shell
        .attr(name)
        .and_then(|value| value.parse().ok())
        .unwrap_or(fallback)
}

fn with_spans(node: &Node, rowspan: usize, colspan: usize) -> Node {
    let element = node.as_element().expect("cell");
    let mut shell = element.shell.clone();
    for (name, span) in [("rowspan", rowspan), ("colspan", colspan)] {
        if span == 1 {
            shell.remove_attr(name);
        } else {
            shell.set_attr(name, span.to_string());
        }
    }
    // Column widths describe individual logical columns. A changed colspan
    // must not retain a stale width vector with a different column count.
    if colspan != span(&element.shell, "colspan", 1) {
        shell.remove_attr("colwidth");
    }
    Node::element(shell, element.children.clone())
}

fn rewrite(
    node: &Node,
    path: &mut NodePath,
    edits: &BTreeMap<NodePath, Option<Node>>,
    insertions: &BTreeMap<NodePath, Vec<(usize, Node)>>,
) -> Option<Node> {
    if let Some(edit) = edits.get(path) {
        return edit.clone();
    }
    let Some(element) = node.as_element() else {
        return Some(node.clone());
    };
    if element.kind.is_atom() {
        return Some(node.clone());
    }
    let mut children = Vec::new();
    let additions = insertions.get(path);
    for (index, child) in element.children.iter().enumerate() {
        if let Some(additions) = additions {
            children.extend(
                additions
                    .iter()
                    .filter(|(at, _)| *at == index)
                    .map(|(_, node)| node.clone()),
            );
        }
        path.push(index);
        if let Some(child) = rewrite(child, path, edits, insertions) {
            children.push(child);
        }
        path.pop();
    }
    if let Some(additions) = additions {
        children.extend(
            additions
                .iter()
                .filter(|(at, _)| *at >= element.children.len())
                .map(|(_, node)| node.clone()),
        );
    }
    Some(Node::element(element.shell.clone(), children))
}
