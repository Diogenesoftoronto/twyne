//! What typing turns into: smart punctuation, marks, headings, lists, quotes,
//! rules and code. The patterns are the web editor's own and run in an
//! ECMAScript engine, so both editors read the same keys the same way.
//! `fixtures/editor/typing-web-reference.json` records the web's answers and
//! `input_rules_tests.rs` replays every one.
//!
//! A rule is a second step after the typed text, so Undo, or Backspace right
//! after it, gives the writer the characters they typed.

use std::{ops::Range, sync::LazyLock};

use regress::Regex;

use super::{
    BlockObject, CommandOutcome, EditDelta, EditorError, ElementShell, Mark, MarkKind, Node,
    NodeKind, OBJECT_REPLACEMENT_CHARACTER, RichDocument, RichEditor, Selection,
    code_block::{framed, suited, words},
    links,
    structure::{self, Wrapper},
    transaction::{mark_range, replace_text, replacement_delta, retag_block},
};

/// How far back a rule reads, as in the web editor.
const REACH: usize = 500;

#[derive(Clone, Copy)]
enum Action {
    /// Put this where the pattern's group is, or the whole match without one.
    Text(&'static str),
    Mark(MarkKind),
    Heading,
    Quote,
    Bullets,
    Numbers,
    Task,
    Line,
    Code,
}

const PATTERNS: &[(&str, Action)] = &[
    (r"--$", Action::Text("—")),
    (r"\.\.\.$", Action::Text("…")),
    (
        r#"(?:^|[\s{[(<'"\u2018\u201C])(")$"#,
        Action::Text("\u{201c}"),
    ),
    (r#""$"#, Action::Text("\u{201d}")),
    (
        r#"(?:^|[\s{[(<'"\u2018\u201C])(')$"#,
        Action::Text("\u{2018}"),
    ),
    (r"'$", Action::Text("\u{2019}")),
    (r"<-$", Action::Text("←")),
    (r"->$", Action::Text("→")),
    (r"\(c\)$", Action::Text("©")),
    (r"\(tm\)$", Action::Text("™")),
    (r"\(sm\)$", Action::Text("℠")),
    (r"\(r\)$", Action::Text("®")),
    (r"(?:^|\s)(1\/2)\s$", Action::Text("½")),
    (r"\+\/-$", Action::Text("±")),
    (r"!=$", Action::Text("≠")),
    (r"<<$", Action::Text("«")),
    (r">>$", Action::Text("»")),
    (r"\d+\s?([*x])\s?\d+$", Action::Text("×")),
    (r"\^2$", Action::Text("²")),
    (r"\^3$", Action::Text("³")),
    (r"(?:^|\s)(1\/4)\s$", Action::Text("¼")),
    (r"(?:^|\s)(3\/4)\s$", Action::Text("¾")),
    (
        r"(?:^|\s)(\*\*(?!\s+\*\*)((?:[^*]+))\*\*(?!\s+\*\*))$",
        Action::Mark(MarkKind::Bold),
    ),
    (
        r"(?:^|\s)(__(?!\s+__)((?:[^_]+))__(?!\s+__))$",
        Action::Mark(MarkKind::Bold),
    ),
    (
        r"(?:^|\s)(\*(?!\s+\*)((?:[^*]+))\*(?!\s+\*))$",
        Action::Mark(MarkKind::Italic),
    ),
    (
        r"(?:^|\s)(_(?!\s+_)((?:[^_]+))_(?!\s+_))$",
        Action::Mark(MarkKind::Italic),
    ),
    (
        r"(?:^|\s)(~~(?!\s+~~)((?:[^~]+))~~(?!\s+~~))$",
        Action::Mark(MarkKind::Strike),
    ),
    (
        r"(?:^|\s)(==(?!\s+==)((?:[^=]+))==(?!\s+==))$",
        Action::Mark(MarkKind::Highlight),
    ),
    (r"`([^`]+)`(?!`)$", Action::Mark(MarkKind::Code)),
    (r"^(#{1,3})\s$", Action::Heading),
    (r"^\s*>\s$", Action::Quote),
    (r"^\s*([-+*])\s$", Action::Bullets),
    (r"^(\d+)\.\s$", Action::Numbers),
    (r"^\s*(\[([( |x])?\])\s$", Action::Task),
    (r"^(?:---|—-|___\s|\*\*\*\s)$", Action::Line),
    (r"^```([a-z]+)?[\s\n]$", Action::Code),
    (r"^~~~([a-z]+)?[\s\n]$", Action::Code),
];

struct Rule {
    pattern: Regex,
    action: Action,
}

static RULES: LazyLock<Vec<Rule>> = LazyLock::new(|| {
    PATTERNS
        .iter()
        .map(|(pattern, action)| Rule {
            pattern: Regex::new(pattern).expect("a written pattern compiles"),
            action: *action,
        })
        .collect()
});

/// The same patterns in words that were pasted, wherever they stand.
static SIGNS: LazyLock<Vec<(Regex, MarkKind)>> = LazyLock::new(|| {
    let sign = |(pattern, action): &(&str, Action)| match action {
        Action::Mark(kind) => {
            let pattern = pattern.trim_end_matches('$');
            Some((
                Regex::new(pattern).expect("a written pattern compiles"),
                *kind,
            ))
        }
        _ => None,
    };
    let (mut code, mut marks): (Vec<_>, Vec<_>) = PATTERNS
        .iter()
        .filter_map(sign)
        .partition(|(_, kind)| *kind == MarkKind::Code);
    // The web reads bold signs, then code, then the others.
    let others = marks.split_off(2);
    marks.append(&mut code);
    marks.extend(others);
    marks
});

/// Pasted words after their signs were read.
pub(super) struct Read {
    pub(super) document: RichDocument,
    /// Where they end now.
    pub(super) end: usize,
    pub(super) delta: EditDelta,
}

/// Turn the signs in pasted words into the marks they stand for: `**bold**`
/// becomes bold. `None` when there are none.
pub(super) fn read_signs(document: &RichDocument, pasted: Range<usize>) -> Option<Read> {
    let mut read: Option<Read> = None;
    for (pattern, kind) in SIGNS.iter() {
        let (current, end) = read
            .as_ref()
            .map_or((document, pasted.end), |read| (&read.document, read.end));
        let mut found = Vec::new();
        for block in current.blocks_in_range(pasted.start..end) {
            let range = block.range.start.max(pasted.start)..block.range.end.min(end);
            if block.kind.is_atom() || block.kind == NodeKind::CodeBlock || range.is_empty() {
                continue;
            }
            let Ok(text) = current.text_in_range(range.clone()) else {
                continue;
            };
            for matched in pattern.find_iter(&text) {
                let words = matched.group(2).or_else(|| matched.group(1));
                let doubled = *kind == MarkKind::Code && text[..matched.start()].ends_with('`');
                if let Some(words) = words.filter(|_| !doubled) {
                    let at = range.start + text[..matched.start()].chars().count();
                    let whole = text[matched.range()].to_owned();
                    let words = words.start - matched.start()..words.end - matched.start();
                    found.push((at, whole, words));
                }
            }
        }
        for (at, whole, words) in found.into_iter().rev() {
            let (current, end) = read
                .as_ref()
                .map_or((document, pasted.end), |read| (&read.document, read.end));
            let place = Place {
                document: current,
                range: at..at + whole.chars().count(),
                matched: &whole,
                enter: false,
            };
            if whole.contains(OBJECT_REPLACEMENT_CHARACTER) {
                continue;
            }
            if let Some(answer) = place.mark(*kind, words) {
                let removed = current.text_len() - answer.document.text_len();
                let delta = read.as_ref().map(|read| read.delta).unwrap_or_default();
                read = Some(Read {
                    document: answer.document,
                    end: end - removed,
                    delta: delta.with(answer.delta.unwrap_or_default()),
                });
            }
        }
    }
    read
}

struct Answer {
    document: RichDocument,
    selection: Selection,
    /// The mark a finished passage has and the words after it do not.
    ended: Option<MarkKind>,
    delta: Option<EditDelta>,
    /// The sign that took the place of typed characters. An Enter that asked
    /// for one still divides the text.
    sign: Option<String>,
}

/// The rule that the text before `caret` answers, once `typed` ends it. With
/// `enter` the typed text is a line break that is not in the document.
fn answer(document: &RichDocument, caret: usize, typed: &str, enter: bool) -> Option<Answer> {
    // No pattern ends with a letter, which is what most typing is.
    if typed.chars().last().is_none_or(char::is_alphabetic) {
        return None;
    }
    let block = document.block_at(caret)?;
    let element = block.node.as_element()?;
    if block.start > caret || element.kind == NodeKind::CodeBlock {
        return None;
    }
    let start = caret - if enter { 0 } else { typed.chars().count() };
    if beside_code(
        &words(element),
        start.checked_sub(block.start)?,
        caret - block.start,
    ) {
        return None;
    }
    let known = document
        .text_in_range(block.start.max(start.saturating_sub(REACH))..start)
        .ok()?;
    let text = [known.as_str(), typed].concat();
    RULES.iter().find_map(|rule| {
        let found = rule.pattern.find(&text)?;
        let matched = &text[found.range()];
        let from = start + typed.chars().count() - matched.chars().count();
        let group = |index: usize| {
            found
                .group(index)
                .map(|range| range.start - found.start()..range.end - found.start())
        };
        let place = Place {
            document,
            range: from..caret,
            matched,
            enter,
        };
        // A note or an equation is no part of a pattern's words.
        if matched.contains(OBJECT_REPLACEMENT_CHARACTER) {
            return None;
        }
        match rule.action {
            Action::Text(sign) => place.sign(sign, group(1)),
            Action::Mark(MarkKind::Code) if text[..found.start()].ends_with('`') => None,
            Action::Mark(kind) => place.mark(kind, group(2).or_else(|| group(1))?),
            action => place.block(action, group(1).map(|range| &matched[range])),
        }
    })
}

/// Rules leave code alone: that of the words before the typed text, or of
/// those after it at the start of a paragraph.
fn beside_code(words: &[super::model::InlineFragment], start: usize, caret: usize) -> bool {
    let mut cursor = 0;
    for word in words {
        let end = cursor + word.len();
        let beside = if start > 0 {
            cursor < start && end >= start
        } else {
            cursor >= caret && end > cursor
        };
        if beside {
            return word.marks().contains(&Mark::Code);
        }
        cursor = end;
    }
    false
}

/// Where a pattern matched: the text it covers and that text's place.
struct Place<'a> {
    document: &'a RichDocument,
    range: Range<usize>,
    matched: &'a str,
    enter: bool,
}

impl Place<'_> {
    fn at(&self, byte: usize) -> usize {
        self.range.start + self.matched[..byte].chars().count()
    }

    fn sign(&self, sign: &str, group: Option<Range<usize>>) -> Option<Answer> {
        let (start, rest) = match group {
            Some(group) => (self.at(group.start), &self.matched[group.end..]),
            None => (self.range.start, ""),
        };
        let rest = if self.enter {
            rest.trim_end_matches('\n')
        } else {
            rest
        };
        let words = [sign, rest].concat();
        let range = start..self.range.end;
        let delta = replacement_delta(self.document, range.clone(), &words);
        let (document, selection) = replace_text(self.document, range, &words, None).ok()?;
        Some(Answer {
            document,
            selection,
            ended: None,
            delta,
            sign: Some(words),
        })
    }

    fn mark(&self, kind: MarkKind, words: Range<usize>) -> Option<Answer> {
        let lead = self.matched.len() - self.matched.trim_start().len();
        if self.matched[lead..].contains('\n') {
            return None;
        }
        let (start, end) = (self.at(lead), self.at(words.end));
        let first = self.at(words.start);
        if kind != MarkKind::Code && has_code(self.document, first..self.range.end) {
            return None;
        }
        let mark = match kind {
            MarkKind::Bold => Mark::Bold,
            MarkKind::Italic => Mark::Italic,
            MarkKind::Strike => Mark::Strike,
            MarkKind::Highlight => Mark::Highlight(String::new()),
            MarkKind::Code => Mark::Code,
            _ => return None,
        };
        let (document, _) = replace_text(self.document, end..self.range.end, "", None).ok()?;
        let (document, _) = replace_text(&document, start..first, "", None).ok()?;
        let range = start..start + (end - first);
        Some(Answer {
            document: mark_range(&document, &range, mark),
            selection: Selection::caret(range.end),
            ended: Some(kind),
            delta: Some(EditDelta {
                inserted_utf16: 0,
                deleted_utf16: (first - start) + (self.range.end - end),
            }),
            sign: None,
        })
    }

    fn block(&self, action: Action, group: Option<&str>) -> Option<Answer> {
        let caret = self.range.start;
        let (document, _) = replace_text(self.document, self.range.clone(), "", None).ok()?;
        let document = structure::paragraphs_for(&document, Selection::caret(caret));
        let block = document.block_at(caret)?;
        let element = block.node.as_element()?;
        let wrap = |wrapper| structure::wrap_typed(&document, caret, wrapper);
        let mut selection = Selection::caret(caret);
        let document = match action {
            Action::Quote => wrap(Wrapper::Quote)?,
            Action::Bullets => wrap(Wrapper::Bullets)?,
            Action::Numbers => wrap(Wrapper::Numbers(group?.parse().ok()?))?,
            Action::Task => wrap(Wrapper::Task {
                done: group?.contains('x'),
            })?,
            // The first line of an item is a paragraph and stays one.
            _ if structure::heads_item(&document, selection) => return None,
            Action::Heading => {
                let level = group?.len();
                document.replace_node(
                    &block.path,
                    vec![retag_block(element, &format!("h{level}"))],
                )?
            }
            Action::Line => {
                selection = Selection::caret(caret + 1);
                let line = BlockObject::HorizontalRule.node().ok()?;
                document.replace_node(&block.path, vec![line, block.node.clone()])?
            }
            Action::Code => {
                let mut frame = ElementShell::html("code");
                if let Some(language) = group {
                    frame.set_attr("class", format!("language-{language}"));
                }
                let words = suited(words(element), &element.kind, &NodeKind::CodeBlock);
                document.replace_node(
                    &block.path,
                    vec![Node::element(
                        ElementShell::html("pre"),
                        framed(frame, &words),
                    )],
                )?
            }
            Action::Text(_) | Action::Mark(_) => return None,
        };
        Some(Answer {
            document,
            selection,
            ended: None,
            delta: None,
            sign: None,
        })
    }
}

fn has_code(document: &RichDocument, range: Range<usize>) -> bool {
    let Some(block) = document.block_at(range.start) else {
        return false;
    };
    let Some(element) = block.node.as_element() else {
        return false;
    };
    let mut cursor = block.start;
    words(element).iter().any(|word| {
        let start = cursor;
        cursor += word.len();
        start < range.end && cursor > range.start && word.marks().contains(&Mark::Code)
    })
}

impl RichEditor {
    /// Text from the keyboard or an input method, and what it turns into.
    pub(super) fn type_text(&mut self, text: &str) -> Result<CommandOutcome, EditorError> {
        // One group holds the typed text and the link it may complete.
        self.begin_history_group();
        let typed = self.type_words(text);
        self.end_history_group();
        typed
    }

    fn type_words(&mut self, text: &str) -> Result<CommandOutcome, EditorError> {
        let mut outcome = self.execute(super::Command::InsertText(text.into()))?;
        if self.settle_links(text)? {
            return Ok(outcome);
        }
        let caret = self.selection().head;
        if let Some(answer) = answer(self.document(), caret, text, false) {
            let sign = answer.sign.clone();
            let answered = self.apply(answer)?;
            outcome.edit_delta = match (outcome.edit_delta, answered.edit_delta) {
                (Some(typed), Some(answered)) => Some(typed.with(answered)),
                (typed, answered) => typed.or(answered),
            };
            if let Some(sign) = sign
                && self.settle_links(&sign)?
            {
                self.remember_answer();
            }
        }
        Ok(outcome)
    }

    /// White space, or a sign that counts as such, ends an address: the word
    /// before it becomes a link, and the space is no part of one.
    fn settle_links(&mut self, typed: &str) -> Result<bool, EditorError> {
        let caret = self.selection().head;
        let blanks = links::trailing_space(typed);
        if blanks == 0 || self.in_code(caret) {
            return Ok(false);
        }
        let mut settled = links::unlink_space(self.document(), typed, caret);
        if settled.is_some() {
            self.end_stored_mark(MarkKind::Link);
        }
        let document = settled.as_ref().unwrap_or(self.document());
        if let Some(linked) = links::link_word_before(document, caret - blanks) {
            settled = Some(linked);
        }
        let Some(document) = settled else {
            return Ok(false);
        };
        self.publish(document, Selection::caret(caret), None)?;
        Ok(true)
    }

    /// Enter may finish a pattern too. `None` leaves it an ordinary Enter.
    pub(super) fn answer_enter(&mut self) -> Result<Option<CommandOutcome>, EditorError> {
        let caret = self.selection().head;
        let Some(answer) = answer(self.document(), caret, "\n", true) else {
            return Ok(None);
        };
        let goes_on = answer.sign.is_some();
        let outcome = self.apply(answer)?;
        Ok((!goes_on).then_some(outcome))
    }

    fn apply(&mut self, answer: Answer) -> Result<CommandOutcome, EditorError> {
        // What was typed is a step of its own, so Undo gives it back.
        self.close_history_step();
        let outcome = self.publish(answer.document, answer.selection, answer.delta)?;
        if let Some(kind) = answer.ended {
            self.end_mark(kind);
        }
        self.remember_answer();
        Ok(outcome)
    }

    fn in_code(&self, caret: usize) -> bool {
        self.document().block_at(caret).is_some_and(|block| {
            block
                .node
                .as_element()
                .is_some_and(|element| element.kind == NodeKind::CodeBlock)
        })
    }
}
