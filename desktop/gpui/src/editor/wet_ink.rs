//! Words the writer has just set keep a wetter ink until the draft is stored
//! on this device; then they dry. Ink that stays wet says that the save has
//! not landed.

use std::{mem, ops::Range};

use super::{Node, NodeKind, RichDocument};

/// Long insertions are not fresh ink; only words set by hand are.
const MAX_SPAN: usize = 400;
/// A burst rarely touches more places than this before a save lands.
const MAX_RANGES: usize = 48;

/// One stretch of a page that another took the place of.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Change {
    pub from: usize,
    pub removed: usize,
    pub added: usize,
}

impl Change {
    /// What differs between two states of a page. The states share every part
    /// that did not change, so only what did is read. No change starts behind
    /// `caret`: a second "l" set after the first is the second one.
    pub fn between(before: &RichDocument, after: &RichDocument, caret: usize) -> Option<Self> {
        let (mut old, mut new) = (before.nodes(), after.nodes());
        let mut from = 0;
        loop {
            while let ([first, old_rest @ ..], [other, new_rest @ ..]) = (old, new)
                && first.is_shared_with(other)
                && from + first.projection_len() <= caret
            {
                from += first.projection_len();
                (old, new) = (old_rest, new_rest);
            }
            while let ([old_rest @ .., last], [new_rest @ .., other]) = (old, new)
                && last.is_shared_with(other)
            {
                (old, new) = (old_rest, new_rest);
            }
            let ([one], [other]) = (old, new) else { break };
            let (Some(one), Some(other)) = (one.as_element(), other.as_element()) else {
                break;
            };
            if one.kind != other.kind
                || one.is_text_block != other.is_text_block
                || one.kind.is_atom()
                || matches!(one.kind, NodeKind::NonContent | NodeKind::HardBreak)
            {
                break;
            }
            (old, new) = (&one.children, &other.children);
        }
        let words = |nodes: &[Node]| {
            let mut words = String::new();
            for node in nodes {
                node.write_editing_text(&mut words);
            }
            words.chars().collect::<Vec<_>>()
        };
        let (old, new) = (words(old), words(new));
        let same = |(one, other): &(&char, &char)| one == other;
        let front = old
            .iter()
            .zip(&new)
            .take(caret.saturating_sub(from))
            .take_while(same)
            .count();
        let back = old[front..]
            .iter()
            .rev()
            .zip(new[front..].iter().rev())
            .take_while(same)
            .count();
        let (removed, added) = (old.len() - front - back, new.len() - front - back);
        (removed + added > 0).then_some(Self {
            from: from + front,
            removed,
            added,
        })
    }

    /// Where a place on the old page is on the new one. A place at an
    /// insertion goes behind it, or stays before it.
    fn map(&self, position: usize, behind: bool) -> usize {
        let end = self.from + self.removed;
        if position < self.from {
            return position;
        }
        if position > end {
            return position - self.removed + self.added;
        }
        let behind = if self.removed == 0 {
            behind
        } else if position == self.from {
            false
        } else {
            position == end || behind
        };
        self.from + if behind { self.added } else { 0 }
    }
}

/// Stretches of the page in scalar offsets.
#[derive(Clone, Debug, Default)]
pub struct WetInk {
    wet: Vec<Range<usize>>,
    /// On its way to the disk, and as wet as the rest.
    storing: Vec<Range<usize>>,
    drying: Vec<Range<usize>>,
}

/// Sorted, with touching stretches run together.
fn merged(mut ranges: Vec<Range<usize>>) -> Vec<Range<usize>> {
    ranges.retain(|range| range.start < range.end);
    ranges.sort_by_key(|range| range.start);
    let mut merged: Vec<Range<usize>> = Vec::with_capacity(ranges.len());
    for range in ranges {
        match merged.last_mut() {
            Some(last) if range.start <= last.end => last.end = last.end.max(range.end),
            _ => merged.push(range),
        }
    }
    // The ink that has been on the page longest reads as set.
    merged.split_off(merged.len().saturating_sub(MAX_RANGES))
}

impl WetInk {
    pub fn is_dry(&self) -> bool {
        self.wet.is_empty() && self.storing.is_empty() && self.drying.is_empty()
    }

    /// The ink goes with its words, and words set by hand are wet.
    pub fn follow(&mut self, change: Change, by_hand: bool) {
        for ranges in [&mut self.wet, &mut self.storing, &mut self.drying] {
            for range in ranges.iter_mut() {
                *range = change.map(range.start, true)..change.map(range.end, false);
            }
            ranges.retain(|range| range.start < range.end);
        }
        if by_hand && (1..=MAX_SPAN).contains(&change.added) {
            self.wet.push(change.from..change.from + change.added);
            self.wet = merged(mem::take(&mut self.wet));
        }
    }

    /// The page as it is now is being stored.
    pub fn capture(&mut self) {
        self.storing.append(&mut self.wet);
        self.storing = merged(mem::take(&mut self.storing));
    }

    /// What was captured is on the disk. False when nothing was wet.
    pub fn stored(&mut self) -> bool {
        if self.storing.is_empty() {
            return false;
        }
        self.drying = mem::take(&mut self.storing);
        true
    }

    /// What was captured did not get there.
    pub fn lost(&mut self) {
        self.wet.append(&mut self.storing);
        self.wet = merged(mem::take(&mut self.wet));
    }

    /// The ink is dry.
    pub fn settle(&mut self) {
        self.drying.clear();
    }

    /// The wet parts of a stretch, then the drying ones.
    pub fn within(&self, range: &Range<usize>) -> [Vec<Range<usize>>; 2] {
        let cut = |ranges: &[Range<usize>]| {
            ranges
                .iter()
                .map(|own| own.start.max(range.start)..own.end.min(range.end))
                .filter(|own| own.start < own.end)
                .collect::<Vec<_>>()
        };
        let mut wet = cut(&self.wet);
        wet.extend(cut(&self.storing));
        [wet, cut(&self.drying)]
    }
}

#[cfg(test)]
mod tests {
    use super::super::{Command, RichEditor, Selection, structure_tests::marked};
    use super::*;

    /// What a command changed, and the words that came in with it.
    fn change(page: &mut RichEditor, command: Command) -> (Change, String) {
        let before = page.document().clone();
        let caret = page.selection().range().start;
        page.execute(command).unwrap();
        let change = Change::between(&before, page.document(), caret).unwrap();
        let words = page.document().editing_text();
        let words = words.chars().skip(change.from).take(change.added).collect();
        (change, words)
    }

    #[test]
    fn a_change_is_found_where_it_was_made() {
        let mut page = marked("<p>One</p><ul><li><p>hel¦lo</p></li></ul><p>End</p>");
        let (found, words) = change(&mut page, Command::Type("l".into()));
        assert_eq!((found.from, found.removed, found.added), (7, 0, 1));
        assert_eq!(words, "l");
        let (found, words) = change(&mut page, Command::Type("p and ".into()));
        assert_eq!((found.from, words.as_str()), (8, "p and "));
        // Over a selection that reaches into the next paragraph.
        page.set_selection(Selection::new(5, 16)).unwrap();
        let (found, words) = change(&mut page, Command::Type("X".into()));
        assert_eq!((found.from, found.removed), (5, 11));
        assert_eq!(words, "X");
        let before = page.document().clone();
        let whole = Selection::new(0, before.text_len());
        page.set_selection(whole).unwrap();
        page.execute(Command::from_id("format.bold").unwrap())
            .unwrap();
        assert_eq!(Change::between(&before, page.document(), usize::MAX), None);
    }

    /// Where the ink is wet and where it dries, within a stretch.
    fn seen(ink: &WetInk, range: Range<usize>) -> [Vec<[usize; 2]>; 2] {
        ink.within(&range).map(|ranges| {
            let ends = |range: &Range<usize>| [range.start, range.end];
            ranges.iter().map(ends).collect()
        })
    }

    #[test]
    fn ink_goes_with_its_words() {
        let mut ink = WetInk::default();
        let insert = |from, added| Change {
            from,
            removed: 0,
            added,
        };
        for from in 4..8 {
            ink.follow(insert(from, 1), true);
        }
        assert_eq!(seen(&ink, 0..100), [vec![[4, 8]], vec![]]);
        ink.follow(insert(0, 4), false);
        assert_eq!(seen(&ink, 0..100), [vec![[8, 12]], vec![]]);
        // Words put in without a hand stay dry, inside the stroke as well.
        ink.follow(insert(12, 3), false);
        assert_eq!(seen(&ink, 0..100), [vec![[8, 12]], vec![]]);
        let take_out = Change {
            from: 6,
            removed: 4,
            added: 0,
        };
        ink.follow(take_out, true);
        assert_eq!(seen(&ink, 0..100), [vec![[6, 8]], vec![]]);
        ink.follow(insert(20, MAX_SPAN + 1), true);
        assert_eq!(seen(&ink, 0..7), [vec![[6, 7]], vec![]]);
        assert!(seen(&ink, 8..900).concat().is_empty());
    }

    #[test]
    fn only_what_was_stored_dries() {
        let mut ink = WetInk::default();
        let word = |from| Change {
            from,
            removed: 0,
            added: 2,
        };
        ink.follow(word(0), true);
        ink.capture();
        ink.follow(word(10), true);
        assert_eq!(seen(&ink, 0..20), [vec![[10, 12], [0, 2]], vec![]]);
        assert!(ink.stored());
        assert_eq!(seen(&ink, 0..20), [vec![[10, 12]], vec![[0, 2]]]);
        ink.settle();
        ink.capture();
        ink.lost();
        assert_eq!(seen(&ink, 0..20), [vec![[10, 12]], vec![]]);
        ink.capture();
        assert!(ink.stored());
        assert!(!ink.stored());
        ink.settle();
        assert!(ink.is_dry());
        for place in 0..MAX_RANGES + 5 {
            ink.follow(word(place * 10), true);
        }
        let [wet, _] = ink.within(&(0..usize::MAX));
        assert_eq!((wet.len(), wet[0].start), (MAX_RANGES, 50));
    }
}
