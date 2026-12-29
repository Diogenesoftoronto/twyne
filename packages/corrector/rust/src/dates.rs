//! Days that never were: the thirty-first of June, and a Monday that was a Tuesday.

use crate::findings::*;
use crate::sheet::*;
use crate::tags::*;
use crate::text::*;
use crate::tokens::*;

const MONTHS: [&str; 12] = [
    "January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December",
];
const DAYS: [&str; 7] = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const LENGTHS: [u32; 12] = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/// The place in a list of a name, whole or cut short: Oct, Thurs.
fn named(names: &[&str], word: &[u8]) -> Option<usize> {
    for (n, name) in names.iter().enumerate() {
        let name = name.as_bytes();
        if word.len() >= 3 && word.len() <= name.len() && word[0] == name[0] && (word.len() == name.len() || word.len() <= 5) {
            let mut same = true;
            for i in 1..word.len() {
                same &= word[i] == name[i];
            }
            if same {
                return Some(n);
            }
        }
    }
    None
}

/// Weds is the one short form that is not how its day begins.
fn day_named(word: &[u8]) -> Option<usize> {
    if word == b"Weds" { Some(3) } else { named(&DAYS, word) }
}

/// The number a token starts with, and how many digits it has; `7th` is seven.
fn digits_of(sheet: &Sheet, i: usize) -> (u32, usize) {
    if i >= sheet.len() || sheet.t.kind[i] != kind::NUMBER {
        return (0, 0);
    }
    let text = sheet.bytes(i);
    let (mut n, mut k) = (0, 0);
    while k < text.len() && k < 5 && is_digit(text[k] as u32) {
        n = n * 10 + (text[k] - b'0') as u32;
        k += 1;
    }
    let rest = &text[k..];
    if rest.is_empty() || matches!(rest, b"st" | b"nd" | b"rd" | b"th") { (n, k) } else { (0, 0) }
}

fn year_at(sheet: &Sheet, mut i: usize) -> u32 {
    if i < sheet.len() && sheet.tag(i) == COMMA {
        i += 1;
    }
    let (n, k) = digits_of(sheet, i);
    if k == 4 && sheet.t.end[i] - sheet.t.start[i] == 4 && (1000..3000).contains(&n) { n } else { 0 }
}

fn leaps(year: u32) -> bool {
    let whole = |by: u32| year / by * by == year;
    whole(4) && !whole(100) || whole(400)
}

/// 0 for a Sunday.
fn weekday(year: u32, month: usize, day: u32) -> usize {
    const SHIFT: [u32; 12] = [0, 3, 2, 5, 0, 3, 5, 1, 4, 6, 2, 4];
    let y = if month < 2 { year - 1 } else { year };
    ((y + y / 4 - y / 100 + y / 400 + SHIFT[month] + day) % 7) as usize
}

pub fn run(sheet: &Sheet, out: &mut Vec<Finding>) {
    for i in 0..sheet.len() {
        if !sheet.t.is_word(i) || !sheet.t.has(i, flag::CAP) || !is_noun(sheet.tag(i)) {
            continue;
        }
        let Some(month) = named(&MONTHS, sheet.bytes(i)) else { continue };
        // October 7, 2014; or the 7th of October 2014
        let after = if i + 1 < sheet.len() && sheet.is_point(i + 1, 0x2E) { i + 2 } else { i + 1 };
        let (mut day, mut size) = digits_of(sheet, after);
        let (mut at, mut first) = (after, i);
        let mut year = 0;
        if size == 1 || size == 2 {
            year = year_at(sheet, after + 1);
        } else {
            at = if i > 1 && sheet.bytes(i - 1) == b"of" { i.wrapping_sub(2) } else { i.wrapping_sub(1) };
            if at >= sheet.len() {
                continue;
            }
            (day, size) = digits_of(sheet, at);
            first = at;
            if size == 1 || size == 2 {
                year = year_at(sheet, after);
            }
        }
        if size == 0 || size > 2 || day == 0 {
            continue;
        }
        // Tuesday, October 7; Tuesday the 7th
        let mut w = first;
        if w > 0 && sheet.bytes(w - 1) == b"the" {
            w -= 1;
        }
        // Tues. 7 October; but a stop after a whole name ends the sentence
        if w > 0 && (sheet.tag(w - 1) == COMMA || w > 1 && sheet.is_point(w - 1, 0x2E) && sheet.bytes(w - 2).len() < 6) {
            w -= 1;
        }
        let called = if w > 0 && sheet.t.is_word(w - 1) { day_named(sheet.bytes(w - 1)) } else { None };
        let mut length = LENGTHS[month];
        if month == 1 && year != 0 && !leaps(year) {
            length = 28;
        }
        let mut what = MONTHS[month].as_bytes().to_vec();
        if month == 1 && year != 0 {
            what.push(b' ');
            what.extend_from_slice(&digits(year as usize));
        }
        if day > length {
            // June 45 may be a year
            if day > 31 && year == 0 && called.is_none() {
                continue;
            }
            let mut f = sheet.finding(note::CALENDAR, at, at + 1, SURE);
            what.extend_from_slice(b" has ");
            what.extend_from_slice(&digits(length as usize));
            what.extend_from_slice(b" days.");
            f.args.push(sheet.bytes(at).to_vec());
            f.args.push(what);
            f.group = b"calendar".to_vec();
            out.push(f);
            continue;
        }
        // before 1753 Britain kept another calendar
        let Some(called) = called else { continue };
        if year < 1753 {
            continue;
        }
        let right = weekday(year, month, day);
        if right == called {
            continue;
        }
        let name = DAYS[right].as_bytes();
        let written = sheet.bytes(w - 1);
        // cut as short as the one it replaces
        let fix = match (written.len(), right) {
            (n, _) if n == DAYS[called].len() => name,
            (4.., 2) => &name[..4],
            (4.., 3) => b"Weds",
            (4.., 4) => &name[..5],
            _ => &name[..3],
        };
        let mut f = sheet.finding(note::CALENDAR, w - 1, w, SURE);
        let mut line = digits(day as usize);
        line.push(b' ');
        line.extend_from_slice(MONTHS[month].as_bytes());
        line.push(b' ');
        line.extend_from_slice(&digits(year as usize));
        line.extend_from_slice(b" falls on a *");
        line.extend_from_slice(name);
        line.extend_from_slice(b"*.");
        f.args.push(written.to_vec());
        f.args.push(line);
        f.fixes.push(fix.to_vec());
        f.group = b"calendar".to_vec();
        out.push(f);
    }
}
