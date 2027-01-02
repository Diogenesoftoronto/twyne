//! A panel laid over the page beside something drawn in the same frame. It
//! asks where that stands only then, so it keeps up while the page scrolls.

use gpui_kit::prelude::*;
use gpui_kit::{
    AnyElement, App, AvailableSpace, Bounds, Element, ElementId, GlobalElementId,
    InspectorElementId, LayoutId, Pixels, Point, Size, Style, Window, deferred, point, px, size,
};

/// What a panel must fit into.
#[derive(Clone, Copy, Debug)]
pub struct Room {
    /// What it stands beside.
    pub anchor: Bounds<Pixels>,
    pub window: Size<Pixels>,
}

type Anchor = Box<dyn Fn(&App) -> Option<Bounds<Pixels>>>;
type Place = Box<dyn Fn(Room, Size<Pixels>) -> Point<Pixels>>;

struct Floating {
    anchor: Anchor,
    width: Pixels,
    place: Place,
    panel: AnyElement,
}

/// Lay a panel beside what `anchor` finds in this frame, or nowhere while it
/// finds nothing. `place` answers with the panel's corner for its size.
pub fn floating(
    anchor: impl Fn(&App) -> Option<Bounds<Pixels>> + 'static,
    width: Pixels,
    place: impl Fn(Room, Size<Pixels>) -> Point<Pixels> + 'static,
    priority: usize,
    panel: impl IntoElement,
) -> AnyElement {
    deferred(Floating {
        anchor: Box::new(anchor),
        width,
        place: Box::new(place),
        panel: panel.into_any_element(),
    })
    .priority(priority)
    .into_any_element()
}

/// Above `anchor` where the panel fits there, else below it, and always
/// within `page`.
pub fn above_or_below(
    anchor: Bounds<Pixels>,
    page: Bounds<Pixels>,
    extent: Size<Pixels>,
    gap: Pixels,
) -> Point<Pixels> {
    let margin = px(8.);
    let left = (anchor.center().x - extent.width / 2.)
        .min(page.right() - extent.width - margin)
        .max(page.left() + margin);
    let above = anchor.top() - gap - extent.height;
    let top = if above >= page.top() + margin {
        above
    } else {
        (anchor.bottom() + gap)
            .min(page.bottom() - extent.height - margin)
            .max(page.top() + margin)
    };
    point(left, top)
}

impl IntoElement for Floating {
    type Element = Self;
    fn into_element(self) -> Self {
        self
    }
}

impl Element for Floating {
    type RequestLayoutState = ();
    type PrepaintState = bool;

    fn id(&self) -> Option<ElementId> {
        None
    }

    fn source_location(&self) -> Option<&'static core::panic::Location<'static>> {
        None
    }

    fn request_layout(
        &mut self,
        _: Option<&GlobalElementId>,
        _: Option<&InspectorElementId>,
        window: &mut Window,
        cx: &mut App,
    ) -> (LayoutId, ()) {
        let style = Style {
            size: size(px(0.).into(), px(0.).into()),
            ..Default::default()
        };
        (window.request_layout(style, Vec::new(), cx), ())
    }

    fn prepaint(
        &mut self,
        _: Option<&GlobalElementId>,
        _: Option<&InspectorElementId>,
        _: Bounds<Pixels>,
        _: &mut (),
        window: &mut Window,
        cx: &mut App,
    ) -> bool {
        let Some(anchor) = (self.anchor)(cx) else {
            return false;
        };
        let room = Room {
            anchor,
            window: window.viewport_size(),
        };
        let width = self.width.min(room.window.width - px(16.)).max(px(0.));
        let extent = self.panel.layout_as_root(
            size(AvailableSpace::Definite(width), AvailableSpace::MinContent),
            window,
            cx,
        );
        let corner = (self.place)(room, extent);
        self.panel.prepaint_at(corner, window, cx);
        true
    }

    fn paint(
        &mut self,
        _: Option<&GlobalElementId>,
        _: Option<&InspectorElementId>,
        _: Bounds<Pixels>,
        _: &mut (),
        shown: &mut bool,
        window: &mut Window,
        cx: &mut App,
    ) {
        if *shown {
            self.panel.paint(window, cx);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_panel_stands_above_what_it_belongs_to_or_below_it() {
        let page = Bounds::new(point(px(100.), px(80.)), size(px(700.), px(600.)));
        let panel = size(px(300.), px(100.));
        let at = |x: f32, y: f32, width: f32, height: f32| {
            let anchor = Bounds::new(point(px(x), px(y)), size(px(width), px(height)));
            let corner = above_or_below(anchor, page, panel, px(8.));
            (f32::from(corner.x), f32::from(corner.y))
        };
        // Room above, centred on it.
        assert_eq!(at(300., 300., 200., 50.), (250., 192.));
        // No room above: below.
        assert_eq!(at(300., 150., 200., 50.), (250., 208.));
        // Neither fits: the end of the page, over the foot of a tall table.
        assert_eq!(at(300., 100., 200., 900.), (250., 572.));
        // Never off the page at the sides.
        assert_eq!(at(100., 300., 40., 50.).0, 108.);
        assert_eq!(at(760., 300., 40., 50.).0, 492.);
    }
}
