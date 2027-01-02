//! Where the table tools live: beside the table the caret is in, while the
//! page is there to be written on.
use super::*;
use gpui_kit::AnyElement;
use twyne_desktop::table_tools::{self, TableTools, TableToolsEvent};

#[derive(Default)]
pub(super) struct TableHost {
    tools: Option<Entity<TableTools>>,
    subscription: Option<Subscription>,
}

impl WritingRoom {
    pub(super) fn table_overlay(
        &mut self,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Option<AnyElement> {
        let editor = self
            .rich
            .clone()
            .filter(|_| self.page_can_be_written_on())?;
        let own = |tools: &&Entity<TableTools>| *tools.read(cx).editor() == editor;
        let tools = match self.table.tools.as_ref().filter(own) {
            Some(tools) => tools.clone(),
            None => {
                self.table = TableHost::default();
                editor.read(cx).table_state()?;
                let tools = cx.new(|cx| TableTools::new(editor, window, cx));
                self.table.subscription = Some(cx.subscribe(
                    &tools,
                    |this, _, TableToolsEvent::Refused(reason): &TableToolsEvent, cx| {
                        this.error = Some(reason.clone());
                        cx.notify();
                    },
                ));
                self.table.tools = Some(tools.clone());
                tools
            }
        };
        table_tools::overlay(&tools, self.writing_scroll.bounds(), cx)
    }
}
