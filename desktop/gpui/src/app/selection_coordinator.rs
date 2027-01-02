//! What the writer can do with a chosen passage: which actions this desk
//! offers now, and who carries them out.

use super::*;
use gpui_kit::AnyElement;
use twyne_desktop::{
    gen_ui::seed::ToolKind,
    selection_slip::{self, Offers, SelectionAction, SelectionSlip, SelectionSlipEvent},
};

#[derive(Default)]
pub(super) struct SelectionHost {
    slip: Option<Entity<SelectionSlip>>,
    subscriptions: Vec<Subscription>,
}

impl WritingRoom {
    pub(super) fn selection_overlay(
        &mut self,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Option<AnyElement> {
        let editor = self
            .rich
            .clone()
            .filter(|_| self.page_can_be_written_on())?;
        let slip = match &self.selection.slip {
            Some(slip) if *slip.read(cx).editor() == editor => slip.clone(),
            _ => self.lay_out_slip(editor, window, cx),
        };
        // One card at a time belongs to a passage.
        if self.inline_margin_visible() || slip.read(cx).editor().read(cx).notes_has_popup() {
            return None;
        }
        let offers = self.selection_offers(cx);
        slip.update(cx, |slip, cx| slip.offer(offers, cx));
        selection_slip::overlay(&slip, self.writing_scroll.bounds(), cx)
    }

    fn lay_out_slip(
        &mut self,
        editor: Entity<RichEditorView>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Entity<SelectionSlip> {
        let slip = cx.new(|cx| SelectionSlip::new(editor, cx));
        self.selection.subscriptions = vec![
            cx.observe(&slip, |_, _, cx| cx.notify()),
            cx.subscribe_in(&slip, window, |this, slip, event, window, cx| match event {
                SelectionSlipEvent::Run(action) => this.run_on_passage(*action, window, cx),
                SelectionSlipEvent::Ask(_) => {}
                SelectionSlipEvent::Dismissed => {
                    if slip.read(cx).passage().is_none() {
                        this.focus_writing(window, cx);
                    }
                }
                SelectionSlipEvent::Back => this.focus_writing(window, cx),
            }),
        ];
        self.selection.slip = Some(slip.clone());
        slip
    }

    fn selection_offers(&self, cx: &App) -> Offers {
        Offers {
            compare: self.native_tools_ready(cx) && !self.desk.zen,
            comment: true,
            ..Offers::default()
        }
    }

    fn run_on_passage(
        &mut self,
        action: SelectionAction,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let Some(slip) = self.selection.slip.clone() else {
            return;
        };
        let Some((range, text)) = slip.read(cx).passage() else {
            return;
        };
        match action {
            SelectionAction::Comment => {
                self.compose_margin(Selection::new(range.start, range.end), window, cx);
            }
            SelectionAction::Compare => {
                slip.update(cx, SelectionSlip::dismiss);
                self.open_native_tool(ToolKind::SentenceLab, Some(&text), window, cx);
            }
            SelectionAction::ReadAlong
            | SelectionAction::Alternatives
            | SelectionAction::Sources
            | SelectionAction::Threads => {}
        }
    }

    /// Alt-F10 brings the keyboard from the page to the slip.
    pub(super) fn focus_selection_slip(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if let Some(slip) = self.selection.slip.clone() {
            slip.update(cx, |slip, cx| slip.take_keyboard(window, cx));
        }
    }

    /// Escape on the page puts the slip away. False when there is none.
    pub(super) fn dismiss_selection_slip(&mut self, cx: &mut Context<Self>) -> bool {
        let Some(slip) = self.selection.slip.clone() else {
            return false;
        };
        let shown = slip.read(cx).passage().is_some();
        if shown {
            slip.update(cx, SelectionSlip::dismiss);
        }
        shown
    }
}
