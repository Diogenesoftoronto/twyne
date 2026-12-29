//! Everything in the manuscript that is not a line of words: lists, quotations,
//! tables, pictures and ornaments, and the room between blocks. The numbers are
//! the web editor's; `view_geometry_tests.rs` holds them to a recording of it.

use gpui_kit::{Role, Toggled};

use super::{pictures::picture, table_view::table, *};
use crate::editor::{Element, ListKind, MathDisplay};

impl TypographyContext {
    /// Type size and line height of ordinary paragraphs.
    pub(super) fn measure(self) -> (f32, f32) {
        match self {
            Self::Body => (18., 32.4),
            Self::Quote => (22.5, 34.875),
            Self::TableBody => (15.2, 27.36),
            Self::TableHeader => (11.2, 20.16),
        }
    }

    pub(super) fn family(self) -> &'static str {
        match self {
            Self::Body => SERIF_FONT,
            Self::Quote => DISPLAY_FONT,
            Self::TableBody => SANS_FONT,
            Self::TableHeader => TYPEWRITER_FONT,
        }
    }

    /// How far the letters reach above and below the baseline.
    fn extent(self) -> (f32, f32) {
        let (size, _) = self.measure();
        let (ascent, descent) = extent(self.family());
        (ascent * size, descent * size)
    }

    /// The baseline of a line, measured from its top.
    fn baseline(self) -> f32 {
        let (_, line) = self.measure();
        let (ascent, descent) = self.extent();
        (line - ascent - descent) / 2. + ascent
    }
}

/// Ascent and descent of the manuscript's faces, as shares of the type size.
fn extent(family: &str) -> (f32, f32) {
    match family {
        DISPLAY_FONT => (0.97, 0.27),
        SANS_FONT => (0.992, 0.31),
        TYPEWRITER_FONT => (0.703, 0.297),
        _ => (1.006, 0.274),
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Holder {
    Page,
    List,
    Item,
    Other,
}

/// Where a block sits: what holds it, how its words are set, and how many
/// lists of each kind are around it.
#[derive(Clone, Copy)]
pub(super) struct Place {
    holder: Holder,
    set: TypographyContext,
    lists: u8,
    bullets: u8,
    numbers: u8,
}

impl Place {
    pub(super) const PAGE: Self = Self {
        holder: Holder::Page,
        set: TypographyContext::Body,
        lists: 0,
        bullets: 0,
        numbers: 0,
    };

    fn within(self, element: &Element) -> Self {
        let mut place = Self {
            holder: Holder::Other,
            ..self
        };
        match element.kind {
            NodeKind::BlockQuote => place.set = TypographyContext::Quote,
            NodeKind::TableCell { header: true } => place.set = TypographyContext::TableHeader,
            NodeKind::TableCell { header: false } => place.set = TypographyContext::TableBody,
            NodeKind::List(kind) => {
                place.holder = Holder::List;
                place.lists += 1;
                place.bullets += u8::from(kind == ListKind::Bullet);
                place.numbers += u8::from(kind == ListKind::Ordered);
            }
            NodeKind::ListItem { task: false } => place.holder = Holder::Item,
            _ => {}
        }
        place
    }

    fn em(self) -> f32 {
        self.set.measure().0
    }
}

/// The room a block keeps above and below itself.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub(super) struct Space {
    pub(super) above: f32,
    pub(super) below: f32,
}

fn own_space(node: &Node, place: Place) -> Space {
    let Some(element) = node.as_element() else {
        return Space::default();
    };
    let em = place.em();
    let (above, below) = match element.kind {
        NodeKind::Paragraph => match place.holder {
            Holder::Page => (0., 0.85 * em),
            Holder::Item => (0., 0.),
            _ => (0., 0.45 * em),
        },
        NodeKind::Heading(1) => (48., 18.),
        NodeKind::Heading(2) => (36., 9.6),
        NodeKind::Heading(3) => (19.2, 4.8),
        NodeKind::List(_) if place.lists > 0 => (0.3 * em, 0.),
        NodeKind::List(_) => (0., 0.85 * em),
        NodeKind::BlockQuote => (1.5 * em, 1.5 * em),
        NodeKind::Table => (em, em),
        NodeKind::Image => (1.4 * em, 1.4 * em),
        NodeKind::HorizontalRule => (2. * em, 2. * em),
        NodeKind::Math(_) | NodeKind::Mermaid => (16., 16.),
        NodeKind::RawTypst(_) => (12., 12.),
        _ => (0., 0.),
    };
    // A paragraph's own spacing is kept in points.
    let set = |name, usual: f32| {
        element
            .shell
            .attr(name)
            .and_then(|value| value.parse::<f32>().ok())
            .map_or(usual, |points| points * 4. / 3.)
    };
    if element.is_text_block {
        Space {
            above: set("data-space-before", above),
            below: set("data-space-after", below),
        }
    } else {
        Space { above, below }
    }
}

/// Containers without an edge of their own let their first and last block's
/// space through to the outside.
fn is_open(element: &Element) -> bool {
    !element.is_text_block
        && matches!(
            element.kind,
            NodeKind::List(_) | NodeKind::ListItem { task: false } | NodeKind::UnknownBlock
        )
}

fn is_shown(node: &Node) -> bool {
    node.as_element()
        .is_some_and(|element| element.kind != NodeKind::NonContent)
}

pub(super) fn space(node: &Node, place: Place) -> Space {
    let mut space = own_space(node, place);
    if let Some(element) = node.as_element().filter(|element| is_open(element)) {
        let inside = place.within(element);
        let mut blocks = element.children.iter().filter(|child| is_shown(child));
        let first = blocks.next();
        let last = blocks.next_back().or(first);
        if let Some(first) = first {
            space.above = space.above.max(self::space(first, inside).above);
        }
        if let Some(last) = last {
            space.below = space.below.max(self::space(last, inside).below);
        }
    }
    space
}

/// The distance between two neighbours, who share the room they keep. A part
/// title spans the page and keeps its room to itself.
pub(super) fn gap(previous: &Node, node: &Node, place: Place) -> f32 {
    let (before, after) = (space(previous, place).below, space(node, place).above);
    let is = |node: &Node, kind: NodeKind| {
        node.as_element()
            .is_some_and(|element| element.kind == kind)
    };
    let part = NodeKind::Heading(1);
    if place.holder == Holder::Page && (is(previous, part.clone()) || is(node, part)) {
        return before + after;
    }
    let shared = before.max(after);
    match place.holder {
        Holder::List if place.lists > 1 => shared.max(0.3 * place.em()),
        Holder::List => shared.max(0.4 * place.em()),
        Holder::Item if is(previous, NodeKind::Paragraph) && is(node, NodeKind::Paragraph) => {
            shared.max(0.65 * place.em())
        }
        _ => shared,
    }
}

/// The room above a block of the page beyond what the block before it keeps
/// below itself.
pub(super) fn room_above(nodes: &[Node], index: usize) -> f32 {
    match index.checked_sub(1) {
        Some(previous) => {
            gap(&nodes[previous], &nodes[index], Place::PAGE)
                - space(&nodes[previous], Place::PAGE).below
        }
        None => space(&nodes[index], Place::PAGE).above,
    }
}

/// A container's blocks, each at its distance from the one before.
pub(super) fn stack(
    element: &Element,
    path: &[usize],
    mut start: usize,
    place: Place,
    renderer: &RichRender<'_>,
) -> Vec<AnyElement> {
    let inside = place.within(element);
    let closed = !is_open(element);
    let last = element.children.iter().rposition(is_shown);
    let mut previous = None;
    let mut blocks = Vec::new();
    for (index, child) in element.children.iter().enumerate() {
        if is_shown(child) {
            let above = match previous {
                Some(previous) => gap(previous, child, inside),
                None if closed => space(child, inside).above,
                None => 0.,
            };
            let below = if closed && last == Some(index) {
                space(child, inside).below
            } else {
                0.
            };
            blocks.push(
                div()
                    .w_full()
                    .mt(px(above))
                    .mb(px(below))
                    .child(render_node_in(
                        child,
                        [path, &[index]].concat(),
                        start,
                        inside,
                        renderer,
                    ))
                    .into_any_element(),
            );
            previous = Some(child);
        }
        start += child.projection_len();
    }
    blocks
}

pub(super) fn column() -> gpui_kit::Div {
    div().w_full().flex().flex_col()
}

pub(super) fn key(name: &str, path: &[usize]) -> SharedString {
    let path: Vec<_> = path.iter().map(usize::to_string).collect();
    format!("{name}-{}", path.join(".")).into()
}

/// Any block that is not a paragraph, without the room around it.
pub(super) fn render(
    node: &Node,
    path: NodePath,
    start: usize,
    place: Place,
    renderer: &RichRender<'_>,
) -> AnyElement {
    let colors = *theme::palette(renderer.cx);
    let Some(element) = node.as_element() else {
        return div().into_any_element();
    };
    if element.kind.is_atom() {
        let selected = renderer.state.selection().range() == (start..start + 1);
        return object(node, element, path, start, renderer)
            .map(|object| {
                let view = renderer.entity.clone();
                // The others take the pointer themselves: `drag::measure`, and
                // an ornament that hangs out of its line.
                let whole = matches!(element.kind, NodeKind::RawTypst(_) | NodeKind::Opaque);
                div()
                    .w_full()
                    .relative()
                    .when(whole, |this| {
                        this.on_mouse_down(MouseButton::Left, move |event, window, cx| {
                            view.update(cx, |view, cx| view.choose_object(start, event, window, cx))
                        })
                    })
                    .child(object)
                    // A picture shows its own outline.
                    .when(selected && element.kind != NodeKind::Image, |this| {
                        this.child(outline(colors.vermilion))
                    })
                    .into_any_element()
            })
            .unwrap_or_else(|| div().w_full().h(px(0.)).into_any_element());
    }
    match element.kind {
        NodeKind::List(kind) => list(kind, element, &path, start, place, renderer),
        NodeKind::Table => table(node, element, &path, start, renderer)
            .unwrap_or_else(|| column().children(stack(element, &path, start, place, renderer)))
            .into_any_element(),
        NodeKind::BlockQuote => column()
            .border_l(px(3.))
            .border_color(rgb(colors.vermilion))
            .px(px(1.25 * 22.5))
            .py(px(0.4 * 22.5))
            .children(stack(element, &path, start, place, renderer))
            .into_any_element(),
        _ => column()
            .children(stack(element, &path, start, place, renderer))
            .into_any_element(),
    }
}

pub(super) fn outline(color: u32) -> gpui_kit::Div {
    div()
        .absolute()
        .inset(px(-2.))
        .border_2()
        .border_color(rgb(color))
}

fn list(
    kind: ListKind,
    element: &Element,
    path: &[usize],
    mut start: usize,
    place: Place,
    renderer: &RichRender<'_>,
) -> AnyElement {
    let inside = place.within(element);
    let em = place.em();
    let mut number = element
        .shell
        .attr("start")
        .and_then(|value| value.parse::<i64>().ok())
        .unwrap_or(1);
    let mut previous = None;
    let mut items = Vec::new();
    for (index, child) in element.children.iter().enumerate() {
        if let Some(item) = child.as_element().filter(|_| is_shown(child)) {
            let path = [path, &[index]].concat();
            let above = previous.map_or(0., |previous| gap(previous, child, inside));
            let is_item = matches!(item.kind, NodeKind::ListItem { .. });
            let blocks = if item.is_text_block || !is_item {
                vec![render_node_in(child, path.clone(), start, inside, renderer)]
            } else {
                stack(item, &path, start, inside, renderer)
            };
            let row = if !is_item {
                column().children(blocks)
            } else if kind == ListKind::Task {
                let checked = item.shell.attr("data-checked") == Some("true");
                div()
                    .w_full()
                    .flex()
                    .items_start()
                    .gap(px(0.55 * em))
                    .pl(px(0.15 * em))
                    .child(task_box(&path, checked, em, renderer))
                    .child(column().flex_1().min_w(px(0.)).children(blocks))
            } else {
                let marker = if kind == ListKind::Ordered {
                    number_marker(number, inside, renderer)
                } else {
                    bullet(inside, renderer)
                };
                column()
                    .relative()
                    .pl(px(0.15 * em))
                    .child(marker)
                    .children(blocks)
            };
            number += i64::from(is_item);
            items.push(div().w_full().mt(px(above)).child(row));
            previous = Some(child);
        }
        start += child.projection_len();
    }
    let indent = if kind == ListKind::Task { 0.2 } else { 1.6 };
    column()
        .pl(px(indent * em))
        .children(items)
        .into_any_element()
}

/// A disc, a circle or a square by depth, hung where browsers hang them: the
/// size and distance follow the letters' ascent in whole pixels.
fn bullet(place: Place, renderer: &RichRender<'_>) -> AnyElement {
    let ink = rgb(theme::palette(renderer.cx).ink_muted);
    let (ascent, descent) = place.set.extent();
    let (ascent, descent) = (ascent.round(), descent.round());
    let reach = (ascent * 2. / 3.).floor();
    let size = px(((reach + 1.) / 2.).floor());
    let top =
        (place.set.measure().1 - ascent - descent) / 2. + (3. * (ascent - reach) / 2.).floor();
    let mark = div()
        .absolute()
        .left(px(0.15 * place.em() - reach - 7.))
        .top(px(top))
        .size(size);
    match place.bullets {
        0 | 1 => mark.rounded_full().bg(ink),
        2 => mark.rounded_full().border_1().border_color(ink),
        _ => mark.bg(ink),
    }
    .into_any_element()
}

/// 1. then a. then i., in typewriter figures that end just before the words.
fn number_marker(number: i64, place: Place, renderer: &RichRender<'_>) -> AnyElement {
    let colors = *theme::palette(renderer.cx);
    let (em, line) = place.set.measure();
    let size = 0.85 * em;
    let (ascent, descent) = extent(TYPEWRITER_FONT);
    let baseline = (line - (ascent + descent) * size) / 2. + ascent * size;
    let text = match place.numbers {
        0 | 1 => number.to_string(),
        2 => alphabetic(number),
        _ => roman(number),
    };
    let room = 6. * em;
    div()
        .absolute()
        .left(px(0.15 * em - room))
        .top(px(place.set.baseline() - baseline))
        .w(px(room))
        .pr(px(0.293 * size))
        .flex()
        .justify_end()
        .whitespace_nowrap()
        .font_family(TYPEWRITER_FONT)
        .text_size(px(size))
        .line_height(px(line))
        .text_color(rgb(colors.ink_muted))
        .child(format!("{text}."))
        .into_any_element()
}

fn alphabetic(number: i64) -> String {
    let mut rest = number;
    if rest < 1 {
        return number.to_string();
    }
    let mut letters = Vec::new();
    while rest > 0 {
        rest -= 1;
        letters.push(char::from(b'a' + (rest % 26) as u8));
        rest /= 26;
    }
    letters.iter().rev().collect()
}

fn roman(number: i64) -> String {
    if !(1..4000).contains(&number) {
        return number.to_string();
    }
    let mut rest = number;
    let mut text = String::new();
    for (value, sign) in [
        (1000, "m"),
        (900, "cm"),
        (500, "d"),
        (400, "cd"),
        (100, "c"),
        (90, "xc"),
        (50, "l"),
        (40, "xl"),
        (10, "x"),
        (9, "ix"),
        (5, "v"),
        (4, "iv"),
        (1, "i"),
    ] {
        while rest >= value {
            text.push_str(sign);
            rest -= value;
        }
    }
    text
}

fn task_box(path: &[usize], checked: bool, em: f32, renderer: &RichRender<'_>) -> AnyElement {
    let colors = *theme::palette(renderer.cx);
    let view = renderer.entity.clone();
    let item = path.to_vec();
    let edge = if checked {
        colors.vermilion
    } else {
        colors.ink_muted
    };
    div()
        .w(px(24.))
        .h(px(24.))
        .mt(px(0.08 * em))
        .flex_none()
        .flex()
        .items_center()
        .justify_center()
        .child(
            div()
                .id(key("twyne-task", path))
                .test_support()
                .role(Role::CheckBox)
                .aria_label("Task done")
                .aria_toggled(if checked {
                    Toggled::True
                } else {
                    Toggled::False
                })
                .size(px(18.))
                .flex()
                .items_center()
                .justify_center()
                .border_1()
                .border_color(rgb(edge))
                .rounded(px(3.))
                .bg(rgb(if checked {
                    colors.vermilion
                } else {
                    colors.paper
                }))
                .font_family(SANS_FONT)
                .text_size(px(11.))
                .line_height(px(16.))
                .text_color(rgb(colors.paper))
                .when(checked, |this| this.child("✓"))
                .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
                .when(!renderer.state.is_read_only(), |this| {
                    this.cursor(CursorStyle::PointingHand)
                        .hover(|style| style.border_color(rgb(colors.vermilion)))
                        .on_click(move |_, window, cx| {
                            view.update(cx, |this, cx| {
                                let attributes =
                                    vec![("data-checked".into(), Some((!checked).to_string()))];
                                let command = Command::SetAttributes {
                                    path: item.clone(),
                                    attributes,
                                };
                                this.dispatch(command, window, cx);
                                window.focus(&this.focus, cx);
                            });
                        })
                }),
        )
        .into_any_element()
}

/// An object of its own: picture, ornament, equation, diagram or source.
/// `None` for one that has no body on the page.
fn object(
    node: &Node,
    element: &Element,
    path: NodePath,
    start: usize,
    renderer: &RichRender<'_>,
) -> Option<AnyElement> {
    let colors = *theme::palette(renderer.cx);
    let equation = || div().w_full().py(px(12.)).px(px(16.));
    Some(match element.kind {
        NodeKind::Math(MathDisplay::Block) if renderer.state.math_form_at(&path).is_some() => {
            // The equation's own frame holds its open form; nothing is drawn
            // under it.
            equation()
                .child(renderer.state.math_form_at(&path)?)
                .into_any_element()
        }
        NodeKind::Math(_) | NodeKind::Mermaid => equation()
            .child(BlockElement {
                view: renderer.entity.clone(),
                block: renderer.state.cached_block(node, path),
                global_start: start,
                initial: false,
                placement: None,
            })
            .into_any_element(),
        NodeKind::Image => picture(node, element, path, start, renderer),
        NodeKind::HorizontalRule => div()
            .w_full()
            .h(px(0.))
            .relative()
            .child(
                div()
                    .absolute()
                    .top_0()
                    .left_0()
                    .w_full()
                    // The web spaces the ornament like a letter.
                    .pr(px(8.8))
                    .text_center()
                    .font_family(SERIF_FONT)
                    .text_size(px(17.6))
                    .line_height(px(1.8 * 17.6))
                    .text_color(rgb(colors.vermilion))
                    .on_mouse_down(MouseButton::Left, {
                        let view = renderer.entity.clone();
                        move |event, window, cx| {
                            view.update(cx, |view, cx| view.choose_object(start, event, window, cx))
                        }
                    })
                    .child("❦"),
            )
            .into_any_element(),
        // Page breaks show only between sheets.
        NodeKind::PageBreak => return None,
        _ => {
            let source = ["data-typst-source", "data-latex", "data-mermaid-source"]
                .iter()
                .find_map(|name| element.shell.attr(name))
                .unwrap_or("");
            div()
                .w_full()
                .p(px(12.))
                .border_1()
                .border_color(rgb(colors.rule))
                .bg(rgb(colors.paper_soft))
                .font_family(MONO_FONT)
                .text_size(px(13.))
                .text_color(rgb(colors.ink_muted))
                .child(source.to_string())
                .into_any_element()
        }
    })
}
