//! Registry keyboard bindings for the structural commands shown in slash hints.
use super::*;
use crate::editor::{BlockObject, ListKind, TableCommand};
use gpui_kit::{Action, InteractiveElement};

/// A key that stands for one command.
#[derive(Clone, PartialEq, Action)]
#[action(namespace = twyne_editor_commands, no_json)]
struct Run(&'static str);

/// Chords the web editor has beside those of the slash hints. Its keys for
/// words set left and in the middle, Mod-Shift-l and Mod-Shift-e, open the
/// folios and the export here.
const KEYS: [(&str, &str); 15] = [
    ("shift-x", "format.strike"),
    ("shift-s", "format.strike"),
    ("e", "format.code"),
    ("shift-h", "format.highlight"),
    (".", "format.superscript"),
    (",", "format.subscript"),
    ("\\", "format.clear"),
    ("alt-0", "paragraph.plain"),
    ("shift-9", "paragraph.task-list"),
    ("shift-r", "paragraph.align-right"),
    ("shift-j", "paragraph.justify"),
    ("alt-backspace", "table.delete-row"),
    ("alt-delete", "table.delete-row"),
    ("alt-shift-backspace", "table.delete-table"),
    ("alt-shift-delete", "table.delete-table"),
];

impl Run {
    fn command(&self) -> Option<Command> {
        match self.0 {
            "format.code" => Some(Command::ToggleMark(Mark::Code)),
            "paragraph.plain" => Some(Command::SetParagraph),
            "table.delete-row" => Some(Command::Table(TableCommand::DeleteRow)),
            "table.delete-table" => Some(Command::Table(TableCommand::DeleteTable)),
            id => Command::from_id(id),
        }
    }
}

gpui_kit::actions!(
    twyne_editor_commands,
    [
        HeadingOne,
        HeadingTwo,
        HeadingThree,
        BulletList,
        NumberedList,
        PullQuote,
        CodeBlock,
        PageBreak
    ]
);

pub(super) fn init(cx: &mut App) {
    #[cfg(target_os = "macos")]
    let primary = "cmd";
    #[cfg(not(target_os = "macos"))]
    let primary = "ctrl";
    cx.bind_keys(KEYS.map(|(chord, id)| {
        KeyBinding::new(
            &format!("{primary}-{chord}"),
            Run(id),
            Some(EDITOR_KEY_CONTEXT),
        )
    }));
    macro_rules! bind {
        ($id:literal, $action:ident) => {
            if let Some(chord) = crate::insert_menu::commands()
                .iter()
                .find(|command| command.id == $id)
                .and_then(|command| command.keybinding.as_ref())
            {
                let chord = chord.replace("Mod", primary).to_ascii_lowercase();
                cx.bind_keys([KeyBinding::new(&chord, $action, Some(EDITOR_KEY_CONTEXT))]);
            }
        };
    }
    bind!("paragraph.heading-1", HeadingOne);
    bind!("paragraph.heading-2", HeadingTwo);
    bind!("paragraph.heading-3", HeadingThree);
    bind!("paragraph.bullet-list", BulletList);
    bind!("paragraph.numbered-list", NumberedList);
    bind!("paragraph.blockquote", PullQuote);
    bind!("paragraph.code-block", CodeBlock);
    bind!("insert.page-break", PageBreak);
}

impl RichEditorView {
    pub(super) fn shortcut_handlers<E: InteractiveElement>(
        &self,
        element: E,
        cx: &mut Context<Self>,
    ) -> E {
        element
            .on_action(
                cx.listener(|this, run: &Run, window, cx| match run.command() {
                    Some(command) => this.run_shortcut(command, window, cx),
                    None => cx.propagate(),
                }),
            )
            .on_action(cx.listener(|this, _: &HeadingOne, window, cx| {
                this.run_shortcut(Command::ToggleHeading(1), window, cx)
            }))
            .on_action(cx.listener(|this, _: &HeadingTwo, window, cx| {
                this.run_shortcut(Command::ToggleHeading(2), window, cx)
            }))
            .on_action(cx.listener(|this, _: &HeadingThree, window, cx| {
                this.run_shortcut(Command::ToggleHeading(3), window, cx)
            }))
            .on_action(cx.listener(|this, _: &BulletList, window, cx| {
                this.run_shortcut(Command::ToggleList(ListKind::Bullet), window, cx)
            }))
            .on_action(cx.listener(|this, _: &NumberedList, window, cx| {
                this.run_shortcut(Command::ToggleList(ListKind::Ordered), window, cx)
            }))
            .on_action(cx.listener(|this, _: &PullQuote, window, cx| {
                this.run_shortcut(Command::ToggleBlockQuote, window, cx)
            }))
            .on_action(cx.listener(|this, _: &CodeBlock, window, cx| {
                this.run_shortcut(Command::ToggleCodeBlock, window, cx)
            }))
            .on_action(cx.listener(|this, _: &PageBreak, window, cx| {
                this.run_page_break_shortcut(window, cx)
            }))
    }
    fn run_shortcut(&mut self, command: Command, window: &mut Window, cx: &mut Context<Self>) {
        if self.is_composing() {
            cx.propagate();
            return;
        }
        let _ = self.execute(command, window, cx);
    }
    fn run_page_break_shortcut(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.is_composing() {
            cx.propagate();
            return;
        }
        if let Ok(outcome) = self.execute(Command::ExitCodeBlock, window, cx)
            && !outcome.document_changed
        {
            let _ = self.execute(Command::InsertBlock(BlockObject::PageBreak), window, cx);
        }
    }
}
