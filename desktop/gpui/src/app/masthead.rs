//! The desk's letterhead: the drawer, the name of the paper, the folio's three
//! sections (Brief, House, Desk) and the tools of the room.

use super::*;
use twyne_desktop::{chrome::tracked_text, theme::SERIF_FONT, view_state::DeskHeaderLayout};

/// The sections of a folio, in the order of its binder.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum BinderTab {
    Brief,
    House,
    Desk,
}

impl WritingRoom {
    pub(super) fn header(&self, window: &Window, cx: &mut Context<Self>) -> impl IntoElement {
        let colors = *palette(cx);
        let compact = self.desk.preferences.desk_header_layout == DeskHeaderLayout::Compact;
        // A narrow compact header has no room for the name.
        let named = !compact || window.viewport_size().width > px(640.);
        let size = if compact { 16. } else { 24. };
        let name = div()
            .id("masthead-wordmark")
            .test_support()
            .role(Role::Label)
            .aria_label("TWYNE")
            .flex_none()
            .child(tracked_text(
                "TWYNE",
                Font {
                    weight: FontWeight::BOLD,
                    ..font(DISPLAY_FONT)
                },
                size,
                size * 0.06,
                colors.ink,
                size,
            ));
        let row = div()
            .flex()
            .items_center()
            .w_full()
            .h(px(40.))
            .child(
                div().ml(px(8.)).child(
                    self.icon_button("toggle-library", "Toggle the drawer sidebar", cx)
                        .child(assets::drawer_icon())
                        .on_click(cx.listener(|this, _, _, cx| this.toggle_drawer(cx))),
                ),
            )
            .map(|row| {
                if compact {
                    row.gap(px(8.)).when(named, |row| row.child(name)).child(
                        div()
                            .flex_1()
                            .min_w_0()
                            .h_full()
                            .border_x_1()
                            .border_color(rgb(colors.rule))
                            .child(self.binder(BinderTab::Desk, 40., cx)),
                    )
                } else {
                    row.child(div().flex_1().min_w_0().flex().justify_center().child(name))
                }
            })
            .child(
                div()
                    .flex()
                    .flex_none()
                    .items_center()
                    .gap(px(8.))
                    .mr(px(8.))
                    .child(self.account_menu(cx))
                    .child(
                        self.icon_button("toggle-notebook", "Toggle the editorial board panel", cx)
                            .child(assets::editorial_board_icon())
                            .on_click(
                                cx.listener(|this, _, window, cx| this.toggle_notebook(window, cx)),
                            ),
                    )
                    .child(file_menu_button(cx).dropdown_menu(|menu, _, _| {
                        menu.menu("Dossier & House context", Box::new(OpenHouse))
                            .separator()
                            .menu("Save", Box::new(SaveDraft))
                            .menu("Import…", Box::new(ImportDraft))
                            .menu("Export…", Box::new(ExportDraft))
                            .menu("Export with notebook…", Box::new(ExportNative))
                            .separator()
                            .menu("Duplicate", Box::new(DuplicateDraft))
                            .menu("Archive / restore", Box::new(ArchiveDraft))
                    })),
            );
        div()
            .id("masthead")
            .test_support()
            .flex()
            .flex_col()
            .flex_shrink_0()
            .border_b_1()
            .border_color(rgb(colors.rule))
            .bg(rgb(colors.paper))
            .child(row)
            .when(!compact, |header| {
                header.child(
                    div()
                        .border_y_1()
                        .border_color(rgb(colors.rule))
                        .child(self.binder(BinderTab::Desk, 36., cx)),
                )
            })
    }

    fn icon_button(
        &self,
        id: &'static str,
        name: &'static str,
        cx: &App,
    ) -> gpui_kit::base::Button {
        let colors = *palette(cx);
        gpui_kit::base::Button::new(id)
            .accessibility_label(name)
            .size(px(30.))
            .p(px(6.))
            .rounded(px(2.))
            .text_color(rgb(colors.ink_light))
            .hover(move |style| {
                style
                    .text_color(rgb(colors.vermilion))
                    .bg(rgb(colors.sidebar))
            })
            .tooltip(move |window, cx| {
                gpui_kit::component::tooltip::Tooltip::new(name).build(window, cx)
            })
    }

    /// From the folio's brief or its house back to the page.
    pub(super) fn back_to_desk(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.flush_house(window, cx).is_err()
            || self.flush(cx).is_err()
            || self.retire_dossier(cx).is_err()
        {
            return;
        }
        self.house_route = false;
        self.library_route = false;
        self.focus_writing(window, cx);
        cx.notify();
    }

    /// The way between a folio's brief, its house and its desk.
    pub(super) fn binder(
        &self,
        current: BinderTab,
        height: f32,
        cx: &mut Context<Self>,
    ) -> impl IntoElement + use<> {
        let colors = *palette(cx);
        let unfiled = self
            .active_document()
            .workspace
            .as_deref()
            .is_none_or(|workspace| workspace.brief.is_none());
        let tabs = [
            (BinderTab::Brief, "binder-brief", "Brief"),
            (BinderTab::House, "binder-house", "House"),
            (BinderTab::Desk, "binder-desk", "Desk"),
        ];
        let last = tabs.len() - 1;
        div()
            .id("folio-binder")
            .test_support()
            .role(Role::Navigation)
            .aria_label("Folio binder")
            .flex()
            .w_full()
            .h(px(height))
            .bg(rgb(colors.sidebar))
            .children(
                tabs.into_iter()
                    .enumerate()
                    .map(|(index, (tab, id, label))| {
                        let here = tab == current;
                        let ink = if here {
                            colors.ink
                        } else if tab == BinderTab::Brief && unfiled {
                            colors.vermilion
                        } else {
                            colors.ink_light
                        };
                        gpui_kit::base::Button::new(id)
                            .role(Role::Link)
                            .accessibility_label(label)
                            .selected(here)
                            .relative()
                            .flex_1()
                            .min_w_0()
                            .h_full()
                            .justify_center()
                            .when(index < last, |tab| {
                                tab.border_r_1().border_color(rgb(colors.rule))
                            })
                            .font_family(SERIF_FONT)
                            .font_weight(if here {
                                FontWeight::BOLD
                            } else {
                                FontWeight::SEMIBOLD
                            })
                            .text_size(px(14.))
                            .line_height(px(16.8))
                            .text_color(rgb(ink))
                            .map(|tab| {
                                if here {
                                    tab.bg(rgb(colors.page)).child(
                                        div()
                                            .absolute()
                                            .top_0()
                                            .left_0()
                                            .right_0()
                                            .h(px(2.))
                                            .bg(rgb(colors.vermilion)),
                                    )
                                } else {
                                    tab.hover(move |style| {
                                        style.bg(rgb(colors.paper_soft)).text_color(rgb(colors.ink))
                                    })
                                }
                            })
                            .child(label)
                            .when(!here, |button| {
                                button.on_click(cx.listener(move |this, _, window, cx| match tab {
                                    BinderTab::Brief => this.open_dossier(window, cx),
                                    BinderTab::House => this.open_house(window, cx),
                                    BinderTab::Desk => this.back_to_desk(window, cx),
                                }))
                            })
                            .map(|button| focus_outline(button, -3., 2., colors.vermilion))
                    }),
            )
    }
}
