//! Tables on the page: drawing them, choosing their cells with the pointer and
//! dragging the edges of their columns.

use gpui_kit::{GridTrack, canvas};

use super::{objects::*, *};
use crate::editor::{
    Element,
    table_format::{
        self, CellBorder, CellFormat, CellPlace, LEAST_COLUMN, TableAlign, TableFormat, TableStyle,
        TableWidth,
    },
    tables,
};

/// How near the pointer must come to the edge of a column to take it.
const EDGE: Pixels = px(5.);

/// A cell with its words and its table.
struct CellAround {
    path: NodePath,
    table: NodePath,
    words: Range<usize>,
}

/// The right edge of a column.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(super) struct ColumnEdge {
    table: NodePath,
    column: usize,
}

/// An edge on its way to another place.
pub(super) struct ColumnDrag {
    edge: ColumnEdge,
    from: Pixels,
    width: f32,
    now: f32,
}

/// Where a table and its cells were drawn last.
#[derive(Default)]
pub(super) struct TableBounds {
    tables: HashMap<NodePath, Bounds<Pixels>>,
    cells: HashMap<NodePath, DrawnCell>,
}

#[cfg(test)]
impl TableBounds {
    pub(super) fn cell(&self, path: &[usize]) -> Bounds<Pixels> {
        self.cells[path].bounds
    }
}

#[derive(Clone)]
struct DrawnCell {
    table: NodePath,
    columns: Range<usize>,
    bounds: Bounds<Pixels>,
}

/// Columns take the width the writer gave them; the others share what is left.
/// Neighbouring cells share one line between them, drawn over the cells.
pub(super) fn table(
    node: &Node,
    element: &Element,
    path: &[usize],
    start: usize,
    renderer: &RichRender<'_>,
) -> Option<gpui_kit::Div> {
    let colors = *theme::palette(renderer.cx);
    let document = renderer.state.document();
    let (columns, cells) = tables::cell_places(document, path)?;
    let format = TableFormat::of(element);
    let mut widths = vec![None; columns];
    for cell in cells.iter().filter(|cell| cell.row == 0) {
        let shell = &document.node(&cell.path)?.as_element()?.shell;
        let own = table_format::column_widths(shell).unwrap_or_default();
        for (width, own) in widths[cell.column..].iter_mut().zip(own) {
            *width = own.map(f32::from);
        }
    }
    let state = renderer.state;
    let dragged = state
        .column_drag
        .as_ref()
        .filter(|drag| drag.edge.table == path);
    if let Some(drag) = dragged {
        widths[drag.edge.column] = Some(drag.now);
    }
    let edge = dragged
        .map(|drag| &drag.edge)
        .or(state.over_edge.as_ref())
        .filter(|edge| edge.table == path);
    let least: f32 = widths.iter().map(|width| width.unwrap_or(48.)).sum();
    let fixed = widths.iter().all(Option::is_some);
    let tracks: Vec<_> = widths
        .iter()
        .map(|width| match width {
            Some(width) => GridTrack::Length(px(*width)),
            None => GridTrack::Fraction(1.),
        })
        .collect();

    let mut grid = div().w_full().p(px(0.5)).grid().grid_col_tracks(tracks);
    let mut lines = Vec::new();
    let mut offsets = HashMap::new();
    let mut offset = start;
    collect_cells(node, &mut path.to_vec(), &mut offset, &mut offsets);
    for cell in &cells {
        let node = document.node(&cell.path)?;
        let element = node.as_element()?;
        let shell = &element.shell;
        let own = CellFormat::of(shell);
        let header = matches!(element.kind, NodeKind::TableCell { header: true });
        let set = if header {
            TypographyContext::TableHeader
        } else {
            TypographyContext::TableBody
        };
        let em = set.measure().0;
        let start = *offsets.get(&cell.path)?;
        let background = own
            .background
            .as_deref()
            .and_then(parse_color)
            .or_else(|| header.then(|| rgb(colors.sidebar).into()))
            .or_else(|| {
                (format.style == Some(TableStyle::BandedRows) && cell.row % 2 == 1)
                    .then(|| rgb(colors.paper_soft).into())
            });
        let columns = cell.column..cell.column + cell.colspan;
        let area = |this: gpui_kit::Div| {
            this.col_start(columns.start as i16 + 1)
                .col_end(columns.end as i16 + 1)
                .row_start(cell.row as i16 + 1)
                .row_end((cell.row + cell.rowspan) as i16 + 1)
                .relative()
        };
        let content = if element.is_text_block {
            vec![render_node_in(
                node,
                cell.path.clone(),
                start,
                Place::PAGE,
                renderer,
            )]
        } else {
            stack(element, &cell.path, start, Place::PAGE, renderer)
        };
        let ground = drawn_cell(
            &state.table_bounds,
            path,
            cell.path.clone(),
            columns.clone(),
        );
        grid = grid.child(
            area(div())
                .min_w(px(0.))
                .flex()
                .flex_col()
                .py(px(0.55 * em + 0.5))
                .px(px(0.8 * em + 0.5))
                .map(|this| match own.place {
                    Some(CellPlace::Middle) => this.justify_center(),
                    Some(CellPlace::Bottom) => this.justify_end(),
                    _ => this,
                })
                .when_some(background, |this, color| this.bg(color))
                .child(ground)
                .children(content),
        );
        let chosen = state.chosen_cells.contains(&cell.path);
        let near = edge.is_some_and(|edge| edge.column + 1 == columns.end);
        lines.push(
            area(div())
                .when_some(cell_line(&own, format.style, &colors), |this, line| {
                    this.child(line)
                })
                .when(chosen, |this| {
                    this.child(
                        div()
                            .absolute()
                            .inset_0()
                            .bg(rgb(colors.vermilion).opacity(0.08)),
                    )
                })
                .when(near, |this| {
                    this.child(
                        div()
                            .absolute()
                            .top_0()
                            .bottom(px(-1.))
                            .right(px(-1.))
                            .w(px(3.))
                            .bg(rgb(colors.vermilion).opacity(0.55)),
                    )
                }),
        );
    }
    let mut table = column().my(px(15.2)).relative();
    table = match format.width {
        Some(TableWidth::Share(share)) => table.w(relative(f32::from(share) / 10_000.)),
        Some(TableWidth::Pixels(width)) => table.w(px(f32::from(width))),
        _ if fixed => table.w(px(least + 1.)),
        _ => table.min_w(px(least)),
    };
    table = match format.align {
        TableAlign::Center => table.mx_auto(),
        TableAlign::Right => table.ml_auto(),
        TableAlign::Left => table,
    };
    let caption = format.caption.map(|caption| {
        div()
            .pt(px(5.6))
            .pb(px(9.6))
            .font_family(SERIF_FONT)
            .italic()
            .text_size(px(13.12))
            .line_height(px(1.8 * 13.12))
            .text_color(rgb(colors.ink_muted))
            .child(caption)
    });
    let bounds = state.table_bounds.clone();
    let own_path = path.to_vec();
    let ground = canvas(
        move |own, _, _| {
            bounds.borrow_mut().tables.insert(own_path, own);
        },
        |_, _, _, _| {},
    )
    .absolute()
    .size_full();
    Some(
        column().child(
            column()
                .id(key("twyne-table", path))
                .overflow_x_scroll()
                .child(
                    table
                        .flex_none()
                        .child(ground)
                        .children(caption)
                        .child(grid.children(lines)),
                ),
        ),
    )
}

/// Remembers where a cell stands without drawing anything.
fn drawn_cell(
    bounds: &Rc<RefCell<TableBounds>>,
    table: &[usize],
    cell: NodePath,
    columns: Range<usize>,
) -> impl IntoElement {
    let bounds = bounds.clone();
    let table = table.to_vec();
    canvas(
        move |own, _, _| {
            let drawn = DrawnCell {
                table,
                columns,
                bounds: own,
            };
            bounds.borrow_mut().cells.insert(cell, drawn);
        },
        |_, _, _, _| {},
    )
    .absolute()
    .inset_0()
}

/// Where the words of every cell begin.
fn collect_cells(
    node: &Node,
    path: &mut NodePath,
    offset: &mut usize,
    cells: &mut HashMap<NodePath, usize>,
) {
    let Some(element) = node.as_element() else {
        *offset += node.projection_len();
        return;
    };
    if matches!(element.kind, NodeKind::TableCell { .. }) {
        cells.insert(path.clone(), *offset);
        *offset += node.projection_len();
        return;
    }
    if element.is_text_block || element.kind.is_atom() {
        *offset += node.projection_len();
        return;
    }
    for (index, child) in element.children.iter().enumerate() {
        path.push(index);
        collect_cells(child, path, offset, cells);
        path.pop();
    }
}

/// The line around a cell, half of it on either side of the cell's edge.
fn cell_line(
    cell: &CellFormat,
    style: Option<TableStyle>,
    colors: &theme::Palette,
) -> Option<gpui_kit::Div> {
    if cell.border == Some(CellBorder::None) || cell.border_width == Some(0) {
        return None;
    }
    let own = cell.border.is_some() || cell.border_color.is_some() || cell.border_width.is_some();
    if style == Some(TableStyle::Plain) && !own {
        return None;
    }
    let width = f32::from(cell.border_width.unwrap_or(1));
    let color = cell
        .border_color
        .as_deref()
        .and_then(parse_color)
        .unwrap_or_else(|| rgb(colors.rule).into());
    let around = |inset: f32| div().absolute().inset(px(inset)).border_color(color);
    let line = around(-width / 2.);
    Some(match cell.border {
        Some(CellBorder::Dashed | CellBorder::Dotted) => line.border(px(width)).border_dashed(),
        // Three parts: a line, the ground between, and a line.
        Some(CellBorder::Double) if width >= 3. => {
            let part = (width / 3.).floor();
            line.border(px(part))
                .child(around(width - 2. * part).border(px(part)))
        }
        _ if style == Some(TableStyle::Minimal) && !own => line.border_b(px(width)),
        _ => line.border(px(width)),
    })
}

impl RichEditorView {
    /// The table around the selection, for the tools that work on it.
    pub fn table_state(&self) -> Option<crate::editor::TableState> {
        self.document().table_at(self.selection())
    }

    /// Where a table was drawn last.
    pub fn table_bounds(&self, table: &[usize]) -> Option<Bounds<Pixels>> {
        self.table_bounds.borrow().tables.get(table).copied()
    }

    /// Equal columns need the width the table has on the page.
    pub fn table_width(&self, table: &[usize]) -> Option<u16> {
        let width = f32::from(self.table_bounds(table)?.size.width);
        Some(width.round().clamp(0., TableWidth::MOST_PIXELS) as u16)
    }

    pub(super) fn edge_at(&self, position: Point<Pixels>) -> Option<ColumnEdge> {
        if self.is_read_only() {
            return None;
        }
        let drawn = self.table_bounds.borrow();
        let near = drawn.cells.values().find_map(|cell| {
            let DrawnCell {
                bounds,
                columns,
                table,
            } = cell;
            if position.y < bounds.top() || position.y > bounds.bottom() {
                return None;
            }
            let column = if (position.x - bounds.right()).abs() <= EDGE {
                columns.end - 1
            } else if (position.x - bounds.left()).abs() <= EDGE {
                columns.start.checked_sub(1)?
            } else {
                return None;
            };
            Some(ColumnEdge {
                table: table.clone(),
                column,
            })
        });
        near.filter(|edge| {
            // Only what is still in the manuscript, and in sight.
            self.document()
                .node(&edge.table)
                .and_then(Node::as_element)
                .is_some_and(|element| element.kind == NodeKind::Table)
                && self
                    .drag_viewport()
                    .is_none_or(|viewport| viewport.contains(&position))
        })
    }

    pub(super) fn take_edge(&mut self, position: Point<Pixels>, cx: &mut Context<Self>) -> bool {
        let Some(edge) = self.edge_at(position) else {
            return false;
        };
        let width = {
            let drawn = self.table_bounds.borrow();
            let own =
                |cell: &&DrawnCell| cell.table == edge.table && cell.columns.end == edge.column + 1;
            drawn
                .cells
                .values()
                .filter(own)
                .map(|cell| f32::from(cell.bounds.size.width) / cell.columns.len() as f32)
                .reduce(f32::min)
        };
        let Some(width) = width else {
            return false;
        };
        self.over_edge = None;
        self.column_drag = Some(ColumnDrag {
            edge,
            from: position.x,
            width,
            now: width,
        });
        cx.notify();
        true
    }

    pub(super) fn drag_edge(&mut self, position: Point<Pixels>, cx: &mut Context<Self>) -> bool {
        let Some(drag) = &mut self.column_drag else {
            return false;
        };
        let width = drag.width + f32::from(position.x - drag.from);
        let width = width.round().max(f32::from(LEAST_COLUMN));
        if drag.now != width {
            drag.now = width;
            cx.notify();
        }
        true
    }

    pub(super) fn drop_edge(&mut self, window: &mut Window, cx: &mut Context<Self>) -> bool {
        let Some(drag) = self.column_drag.take() else {
            return false;
        };
        if (drag.now - drag.width).abs() >= 0.5 {
            self.dispatch(
                Command::ResizeColumn {
                    table: drag.edge.table,
                    column: drag.edge.column,
                    width: drag.now as u16,
                },
                window,
                cx,
            );
        }
        cx.notify();
        true
    }

    /// Escape lets go of an edge and leaves the column as it was.
    pub(super) fn cancel_edge(&mut self, cx: &mut Context<Self>) -> bool {
        let dragging = self.column_drag.take().is_some();
        if dragging {
            cx.notify();
        }
        dragging
    }

    /// The cell around a place, when it lies in a table.
    fn cell_around(&self, offset: usize) -> Option<CellAround> {
        let document = self.document();
        let path = tables::cell_of(document, &document.block_at_offset(offset)?.path)?;
        Some(CellAround {
            words: tables::words_within(document, &path)?,
            table: tables::table_of(document, &path)?,
            path,
        })
    }

    /// Three clicks in a table choose all words of the cell.
    pub(super) fn cell_words(&self, offset: usize) -> Option<Range<usize>> {
        Some(self.cell_around(offset)?.words)
    }

    /// The cell under the pointer: also the empty ground below its words
    /// belongs to it.
    pub(super) fn cell_at(&self, position: Point<Pixels>) -> Option<NodePath> {
        let drawn = self.table_bounds.borrow();
        drawn
            .cells
            .iter()
            .filter(|(_, cell)| cell.bounds.contains(&position))
            .map(|(path, _)| path)
            .max_by_key(|path| path.len())
            .cloned()
    }

    /// A choice that began in a table stays in it. Once the pointer leaves,
    /// the last cells stay chosen, or all of the one it began in.
    pub(super) fn held_in_table(&self, origin: usize, reached: usize) -> Option<Selection> {
        let first = self.cell_around(origin)?;
        let inside = self
            .cell_around(reached)
            .is_some_and(|cell| cell.table == first.table || cell.path.starts_with(&first.path));
        if inside {
            return None;
        }
        let selection = self.selection();
        Some(if self.has_chosen_cells() {
            selection
        } else {
            Selection::new(first.words.start, first.words.end)
        })
    }

    /// Where a table lies ahead, its nearest cell in a column of the page.
    pub(super) fn cell_in_column(&self, near: &[usize], x: Pixels) -> Option<NodePath> {
        let drawn = self.table_bounds.borrow();
        let near = drawn
            .cells
            .iter()
            .filter(|(path, _)| near.starts_with(path))
            .max_by_key(|(path, _)| path.len())?
            .1;
        let in_row = |cell: &DrawnCell| {
            cell.table == near.table
                && cell.bounds.top() < near.bounds.bottom()
                && near.bounds.top() < cell.bounds.bottom()
        };
        drawn
            .cells
            .iter()
            .find(|(_, cell)| in_row(cell) && cell.bounds.left() <= x && x < cell.bounds.right())
            .map(|(path, _)| path.clone())
    }

    fn has_chosen_cells(&self) -> bool {
        let range = self.selection().range();
        !self.document().chosen_cells(&range).is_empty()
    }

    fn cell_beside(&self, cell: &CellAround, vertical: bool, forward: bool) -> Option<CellAround> {
        let (_, cells) = tables::cell_places(self.document(), &cell.table)?;
        let own = cells.iter().find(|own| own.path == cell.path)?;
        let (row, column) = match (vertical, forward) {
            (false, false) => (own.row, own.column.checked_sub(1)?),
            (false, true) => (own.row, own.column + own.colspan),
            (true, false) => (own.row.checked_sub(1)?, own.column),
            (true, true) => (own.row + own.rowspan, own.column),
        };
        let next = cells.iter().find(|cell| {
            (cell.row..cell.row + cell.rowspan).contains(&row)
                && (cell.column..cell.column + cell.colspan).contains(&column)
        })?;
        Some(CellAround {
            words: tables::words_within(self.document(), &next.path)?,
            path: next.path.clone(),
            table: cell.table.clone(),
        })
    }

    /// The arrow keys in a table. From chosen cells an arrow goes back to the
    /// words of the last one or to those before it. Up and down leave a cell
    /// at its edge for the one above or below. With Shift they choose by cell.
    /// `false` leaves the key to the words around the caret.
    pub(super) fn arrow_in_table(
        &mut self,
        vertical: bool,
        forward: bool,
        extend: bool,
        cx: &mut Context<Self>,
    ) -> bool {
        let selection = self.selection();
        let Some(cell) = self.cell_around(selection.head) else {
            return false;
        };
        let chosen = self.has_chosen_cells();
        if chosen && !extend {
            let start = cell.words.start;
            self.move_or_choose(
                if forward {
                    start
                } else {
                    start.saturating_sub(1)
                },
                cx,
            );
            return true;
        }
        let edge = if forward {
            cell.words.end
        } else {
            cell.words.start
        };
        let at_edge = if vertical {
            let line = |offset| self.position_for_offset(offset);
            match (line(selection.head), line(edge)) {
                (Some((own, height)), Some((edge, _))) => (own.y - edge.y).abs() < height / 2.,
                _ => false,
            }
        } else {
            selection.head == edge
        };
        let next = self.cell_beside(&cell, vertical, forward);
        if extend {
            let Some(anchor) = self
                .cell_around(selection.anchor)
                .filter(|anchor| anchor.table == cell.table && (chosen || at_edge))
            else {
                return false;
            };
            let Some(next) = next else {
                return chosen;
            };
            let words = if next.path < anchor.path {
                Selection::new(anchor.words.end, next.words.start)
            } else {
                Selection::new(anchor.words.start, next.words.end)
            };
            let _ = self.set_selection(words, cx);
            return true;
        }
        if !vertical || !at_edge || !selection.is_empty() {
            return false;
        }
        let document = self.document();
        let target = match next {
            Some(next) => next.words.start,
            None => {
                let Some(start) = document.offset_of_node(&cell.table) else {
                    return false;
                };
                let length = document.node(&cell.table).map_or(0, Node::projection_len);
                if forward {
                    (start + length).min(document.text_len().saturating_sub(1))
                } else {
                    start.saturating_sub(1)
                }
            }
        };
        self.move_or_choose(target, cx);
        true
    }
}
