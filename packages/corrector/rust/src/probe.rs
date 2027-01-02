//! One step of the reading laid open, for holding the two versions of the
//! corrector against each other: `conformance/compare.ts` asks both the same and
//! expects the same bytes.

use crate::api::Request;
use crate::findings::*;
use crate::grammar;
use crate::points;
use crate::slips;
use crate::spell::*;
use crate::style;
use crate::tokens::*;
use crate::vectors::*;
use crate::whole::digest;

/// Which step.
pub mod step {
    pub const TOKENS: u32 = 0;
    pub const TAGS: u32 = 1;
    pub const SLIPS: u32 = 2;
    pub const RULES: u32 = 3;
    pub const GRAMMAR: u32 = 4;
    pub const POINTS: u32 = 5;
    pub const DATES: u32 = 6;
    pub const STYLE: u32 = 7;
    pub const DIGEST: u32 = 8;
    pub const GUESSES: u32 = 9;
}

fn line(out: &mut Vec<u8>, numbers: &[i64]) {
    for (i, &n) in numbers.iter().enumerate() {
        if i > 0 {
            out.push(b' ');
        }
        if n < 0 {
            out.push(b'-');
        }
        number(n.unsigned_abs() as u32, out);
    }
    out.push(b'\n');
}

/// In: the step, dialect, kept words, the sort of paragraph and its text. Out:
/// lines of numbers, findings as JSON a line, or a digest.
pub fn probe(pack: &[u8], request: &[u8]) -> Vec<u8> {
    let mut r = Request { bytes: request, at: 0 };
    let what = r.number();
    let mut desk = r.desk(pack);
    let sort = r.number() as u8;
    let text = r.text();
    let mut out = Vec::new();
    if what == step::TOKENS {
        let t = tokenize(text);
        for i in 0..t.len() {
            line(&mut out, &[t.start[i] as i64, t.end[i] as i64, t.kind[i] as i64, t.gap[i] as i64, t.flags[i] as i64, t.point[i] as i64]);
        }
        for &s in &t.sentences {
            line(&mut out, &[s as i64]);
        }
        return out;
    }
    if what == step::GUESSES {
        for g in guess(&desk.book, &desk.gap, &desk.hands, &mut desk.words, text, None, &ZERO, desk.dialect, false, 8) {
            out.extend_from_slice(&g.text);
            out.push(b' ');
            line(&mut out, &[g.word as i64, g.score as i64]);
        }
        return out;
    }
    let sheet = desk.read(text, sort, 0);
    if what == step::TAGS {
        for i in 0..sheet.len() {
            let row = sheet.r.row[i] as usize;
            let f = desk.words.found[row];
            let mut meaning = 0i64;
            for (k, &v) in desk.words.vector(row).iter().enumerate() {
                meaning += v as i64 * (k as i64 + 1);
            }
            line(&mut out, &[row as i64, sheet.r.shape[i] as i64, sheet.r.tag[i] as i64, sheet.r.sure[i] as i64, f.whole as i64, f.base as i64, f.ending as i64, meaning]);
        }
        return out;
    }
    if what == step::DIGEST {
        return digest(&desk, &sheet);
    }
    let mut found = Vec::new();
    let mut names = Vec::new();
    match what {
        step::SLIPS => slips::run(&mut desk, &sheet, &mut found, &mut names),
        step::RULES => {
            let rules = desk.rules;
            for s in 0..sheet.t.sentences.len().saturating_sub(1) {
                rules.run(&desk, &sheet, sheet.t.sentences[s] as usize, sheet.t.sentences[s + 1] as usize, &mut found);
            }
        }
        step::GRAMMAR => grammar::run(&mut desk, &sheet, &mut found),
        step::POINTS => points::run(&desk, &sheet, &mut found),
        step::DATES => crate::dates::run(&sheet, &mut found),
        step::STYLE => style::run(&mut desk, &sheet, &mut found),
        _ => {}
    }
    for f in &found {
        write(f, &desk.notes, &mut out);
        out.push(b'\n');
    }
    for name in &names {
        out.extend_from_slice(name);
        out.push(b'\n');
    }
    out
}
