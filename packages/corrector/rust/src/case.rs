//! The type case: words that could stand where this one stands.
//!
//! The pack holds, for each word, the few that WordNet and the vectors put
//! beside it. Here they are bent to the form the sentence needs, set in order
//! by how well they suit what the sentence speaks of, and placed on the scales.

use crate::grammar::{opening_of, show};
use crate::lexicon::*;
use crate::pack::*;
use crate::rules::inflect;
use crate::scales::*;
use crate::sheet::*;
use crate::tags::*;
use crate::vectors::*;

/// How a word stands to the one it could replace.
pub mod kin {
    pub const SAME: u32 = 0;
    pub const NEAR: u32 = 1;
    /// A particular kind of it.
    pub const KIND: u32 = 2;
    /// Something wider.
    pub const WIDER: u32 = 3;
    pub const NAMES: [&str; 4] = ["same", "near", "kind", "wider"];
}

#[derive(Clone, Debug)]
pub struct Choice {
    pub word: Vec<u8>,
    /// What to put in place of the text from `from` on: with its article, when
    /// that must change too.
    pub from: u32,
    pub fix: Vec<u8>,
    pub kin: u32,
    pub manner: i32,
    pub warmth: i32,
    pub sight: i32,
    /// How much better than the word itself it suits the sentence.
    pub suits: i32,
    /// How near it lies to the word itself, in thousandths.
    pub near: i32,
    /// How often it is used, as the lexicon counts.
    pub often: i32,
}

/// The part of speech, and the form the sentence needs.
fn part_of(tag: u8) -> Option<(u32, u8)> {
    Some(match tag {
        NN => (0, 5),
        NNS => (0, 6),
        VB | VBP => (1, 0),
        VBZ => (1, 1),
        VBD => (1, 2),
        VBN => (1, 3),
        VBG => (1, 4),
        JJ => (2, 255),
        JJR => (2, 7),
        JJS => (2, 8),
        RB => (3, 255),
        _ => return None,
    })
}

/// Where the list for a word starts, or NONE. `count`, then (word x 4 + part,
/// where its list is) pairs, then the lists: how many, then three bytes each.
fn list(case: &[u8], word: u32, part: u32) -> u32 {
    if case.len() < 4 {
        return NONE;
    }
    let n = u32_at(case, 0) as usize;
    let at = search(&case[4..4 + n * 8], 8, word * 4 + part);
    if at == NONE { NONE } else { 4 + n as u32 * 8 + u32_at(case, 8 + at as usize * 8) }
}

/// What the sentence speaks of, without the word itself.
fn about(desk: &Desk, sheet: &Sheet, from: usize, to: usize, but: usize) -> Vector {
    let mut sum = ZERO;
    for i in from..to {
        if i != but && crate::style::carries(desk, sheet, i) {
            let v = desk.words.vector(sheet.r.row[i] as usize);
            for d in 0..DIM {
                sum[d] += v[d];
            }
        }
    }
    scale(&mut sum, LENGTH);
    sum
}

/// The words that could stand at token `i`, the best first.
pub fn choices(desk: &mut Desk, sheet: &Sheet, i: usize, most: usize) -> Vec<Choice> {
    let mut out = Vec::new();
    let f = sheet.found(desk, i);
    if f.whole == NONE {
        return out;
    }
    let Some((part, form)) = part_of(sheet.tag(i)) else { return out };
    let mut plain = desk.book.lexicon.plain(f.whole);
    if part == 0 {
        let one = desk.book.lexicon.singular(f.whole);
        if one != NONE {
            plain = one;
        }
    }
    let at = list(desk.case, plain, part);
    if at == NONE {
        return out;
    }
    let (from, to) = sheet.sentence(i);
    let about = about(desk, sheet, from, to, i);
    let itself = *desk.words.vector(sheet.r.row[i] as usize);
    let ours = alike(&about, &itself);
    let count = desk.case[at as usize] as usize;
    let mut ranks: Vec<i32> = Vec::new();
    // no word twice, and never the word itself: enquiry and inquiry are one here
    let mut met = vec![f.whole];
    for k in 0..count {
        let p = at as usize + 1 + k * 3;
        let both = desk.case[p] as u32 | (desk.case[p + 1] as u32) << 8 | (desk.case[p + 2] as u32) << 16;
        let (other, kin) = (both >> 2, both & 3);
        // bigger is no word for big
        if part >= 2 && desk.book.lexicon.plain(other) != other {
            continue;
        }
        // bent to fit, and spelled as this house spells
        let mut w = if form == 255 { other } else { inflect(desk, other, form) };
        if w == NONE {
            continue;
        }
        if desk.book.lexicon.at_home(w, desk.dialect) == 0 {
            let home = desk.book.lexicon.spelled(w, desk.dialect);
            if home == NONE {
                continue;
            }
            w = home;
        }
        if met.contains(&w) {
            continue;
        }
        met.push(w);
        let mut word = show(desk, w);
        let mut key = Vec::new();
        desk.book.lexicon.words.word(w, &mut key);
        let row = desk.words.row_for(&desk.book, &key);
        let v = *desk.words.vector(row);
        let suits = alike(&about, &v) - ours;
        let (from, fix) = dress(desk, sheet, i, w, &mut word);
        // the list is in order already; the sentence may move a word a few places
        let rank = suits / 3 - k as i32 * 30;
        let mut place = ranks.len();
        while place > 0 && ranks[place - 1] < rank {
            place -= 1;
        }
        ranks.insert(place, rank);
        out.insert(
            place,
            Choice {
                word,
                from,
                fix,
                kin,
                manner: desk.scales.place(MANNER, &v),
                warmth: desk.scales.place(WARMTH, &v),
                sight: desk.scales.place(SIGHT, &v),
                suits,
                near: alike(&itself, &v),
                often: desk.book.lexicon.frequency(w),
            },
        );
    }
    out.truncate(most);
    out
}

/// In the capitals of the word it replaces, and with a or an before it.
fn dress(desk: &Desk, sheet: &Sheet, i: usize, w: u32, word: &mut Vec<u8>) -> (u32, Vec<u8>) {
    like(sheet, i, i + 1, word);
    let from = sheet.t.start[i];
    if i == 0 || !sheet.one_of(desk, i - 1, " a an ") {
        return (from, word.clone());
    }
    let sound = opening_of(desk, w);
    let an = sheet.one_of(desk, i - 1, " an ");
    if sound == 0 || (sound == 1) == an {
        return (from, word.clone());
    }
    let mut fix = if sound == 1 { b"an".to_vec() } else { b"a".to_vec() };
    like(sheet, i - 1, i, &mut fix);
    // An at the start is a capital; A alone is not all capitals
    if sheet.t.has(i - 1, crate::tokens::flag::CAP) {
        raise(&mut fix);
    }
    fix.push(b' ');
    fix.extend_from_slice(word);
    (sheet.t.start[i - 1], fix)
}
