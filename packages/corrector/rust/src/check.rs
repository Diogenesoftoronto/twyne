//! A paragraph read from first pass to last.

use crate::dates;
use crate::findings::*;
use crate::grammar;
use crate::points;
use crate::sheet::*;
use crate::slips;
use crate::style;
use crate::tokens::*;

/// Read one paragraph and add what is found to `out`.
pub fn paragraph(desk: &mut Desk, sheet: &Sheet, out: &mut Vec<Finding>, names: &mut Vec<Vec<u8>>) {
    let first = out.len();
    let mut found = Vec::new();
    slips::run(desk, sheet, &mut found, names);
    let rules = desk.rules;
    for s in 0..sheet.t.sentences.len().saturating_sub(1) {
        rules.run(desk, sheet, sheet.t.sentences[s] as usize, sheet.t.sentences[s + 1] as usize, &mut found);
    }
    grammar::run(desk, sheet, &mut found);
    points::run(desk, sheet, &mut found);
    dates::run(sheet, &mut found);
    style::run(desk, sheet, &mut found);
    for mut f in found {
        f.block = sheet.number;
        soften(desk, sheet, &mut f);
        out.push(f);
    }
    settle(desk, out, first);
}

/// People speak as they please: in speech a fault of grammar is only a thought.
fn soften(desk: &Desk, sheet: &Sheet, f: &mut Finding) {
    if desk.notes.pass(f.note) != pass::GRAMMAR {
        return;
    }
    let mut i = 0;
    while i < sheet.len() && sheet.t.end[i] <= f.from {
        i += 1;
    }
    if i < sheet.len() && sheet.t.has(i, flag::SPEECH) {
        f.sure = PERHAPS;
    }
}

/// How much a finding matters when two want the same words.
fn weight(desk: &Desk, f: &Finding) -> u32 {
    let pass = desk.notes.pass(f.note) as u32;
    // what is wrong comes before what could be better
    let kind = if pass <= pass::POINTS as u32 { 1000 } else { 0 };
    kind + f.sure as u32 * 100 + (f.to - f.from).min(90)
}

/// Notes about a whole sentence stand beside those about its words.
fn wide(note: usize) -> bool {
    matches!(note, note::SAME_MEANING | note::REGISTER | note::RHYTHM | note::TENSE)
}

/// In order, and no two over the same words: the one that matters more stays.
pub fn settle(desk: &Desk, out: &mut Vec<Finding>, first: usize) {
    let mut rest: Vec<Finding> = out.drain(first..).collect();
    // by weight, then by place
    sort_by(&mut rest, |a, b| {
        let (x, y) = (weight(desk, a), weight(desk, b));
        if x != y { x > y } else { a.from < b.from }
    });
    let mut kept: Vec<Finding> = Vec::new();
    for f in rest {
        let mut free = true;
        for k in &kept {
            if wide(f.note) != wide(k.note) {
                continue;
            }
            if f.from < k.to && k.from < f.to || f.from == k.from && f.to == k.to {
                free = false;
                break;
            }
        }
        if free {
            kept.push(f);
        }
    }
    sort_by(&mut kept, |a, b| a.from < b.from);
    out.extend(kept);
}

/// A plain merge sort, so that both versions of the corrector order alike.
pub fn sort_by<T: Clone>(list: &mut Vec<T>, before: impl Fn(&T, &T) -> bool + Copy) {
    let n = list.len();
    if n < 2 {
        return;
    }
    let mut right = list.split_off(n / 2);
    sort_by(list, before);
    sort_by(&mut right, before);
    let left = std::mem::take(list);
    let (mut a, mut b) = (0, 0);
    while a < left.len() || b < right.len() {
        if b >= right.len() || a < left.len() && !before(&right[b], &left[a]) {
            list.push(left[a].clone());
            a += 1;
        } else {
            list.push(right[b].clone());
            b += 1;
        }
    }
}
