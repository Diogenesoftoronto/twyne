//! Which part of speech each word is, here.
//!
//! Each tag a word can have starts with how usual it is for that word, then
//! gains or loses for what stands within two words of it: their meaning, their
//! own usual tags, their shape. The best run through the sentence wins.

use crate::pack::*;
use crate::tags::*;
use crate::tokens::*;
use crate::vectors::DIM;
use crate::words::*;

/// What one neighbour tells: its vector, its usual tags, its shape.
pub const TELLS: usize = DIM + COUNT + SHAPES;
pub const SHAPES: usize = 16;
pub const WINDOW: usize = 5;
pub const WEIGHTS: usize = TELLS * WINDOW + 1;

pub mod shape {
    pub const CAPITAL: u16 = 1;
    pub const CAPITALS: u16 = 2;
    pub const INNER: u16 = 4;
    pub const START: u16 = 8;
    pub const SPEECH: u16 = 16;
    pub const HYPHEN_LEFT: u16 = 32;
    pub const HYPHEN_RIGHT: u16 = 64;
    pub const UNKNOWN: u16 = 128;
    pub const S: u16 = 256;
    pub const VERB_ENDING: u16 = 512;
    pub const NOT: u16 = 1024;
    pub const TAIL: u16 = 2048;
    pub const NUMBER: u16 = 4096;
    pub const ODD: u16 = 8192;
    pub const AFTER_POINT: u16 = 16384;
    pub const BEFORE_POINT: u16 = 32768;
}

/// A tag whose cost is past this is not a tag the word can have.
pub const CANNOT: u8 = 118;

#[derive(Default)]
pub struct Reading {
    /// Which row of `Words` each token is.
    pub row: Vec<u32>,
    pub shape: Vec<u16>,
    pub tag: Vec<u8>,
    /// How far the tag is ahead of the next best, in 64ths of a bit; large when
    /// there was no choice.
    pub sure: Vec<i32>,
}

pub fn shape_of(t: &Tokens, words: &Words, i: usize, row: usize) -> u16 {
    let mut s = 0;
    let k = t.kind[i];
    let start = t.has(i, flag::START);
    if t.has(i, flag::CAP) && !start {
        s |= shape::CAPITAL;
    }
    if t.has(i, flag::CAPS) {
        s |= shape::CAPITALS;
    }
    if t.has(i, flag::INNER) {
        s |= shape::INNER;
    }
    if start {
        s |= shape::START;
    }
    if t.has(i, flag::SPEECH) {
        s |= shape::SPEECH;
    }
    let point = |j: usize| t.kind[j] == kind::POINT;
    if i > 0 && point(i - 1) {
        s |= if t.gap[i] == gap::NONE && t.point[i - 1] == 0x2D && t.gap[i - 1] == gap::NONE { shape::HYPHEN_LEFT } else { shape::AFTER_POINT };
    }
    if i + 1 < t.len() && point(i + 1) {
        let hyphen = t.point[i + 1] == 0x2D && t.gap[i + 1] == gap::NONE && i + 2 < t.len() && t.gap[i + 2] == gap::NONE;
        s |= if hyphen { shape::HYPHEN_RIGHT } else { shape::BEFORE_POINT };
    }
    match k {
        kind::NUMBER => s |= shape::NUMBER,
        kind::MIXED | kind::FOREIGN => s |= shape::ODD,
        kind::WORD => {
            let f = words.found[row];
            if f.base == NONE {
                s |= shape::UNKNOWN;
            }
            if f.whole == NONE {
                use crate::lexicon::clitic::*;
                s |= match f.ending {
                    S => shape::S,
                    LL | D | VE | RE | M => shape::VERB_ENDING,
                    NT => shape::NOT,
                    PLURAL | DROPPED_G => shape::TAIL,
                    _ => 0,
                };
            }
        }
        _ => {}
    }
    s
}

#[derive(Clone, Copy)]
pub struct Tagger<'p> {
    /// 36 rows of `WEIGHTS` two-byte weights.
    weights: &'p [u8],
    /// 44 by 44: from, to.
    follows: &'p [u8],
}

/// Weights are kept in 1/2048ths, features run to 127; the total is brought back
/// to 64ths of a bit.
const SHIFT: i32 = 11;

impl<'p> Tagger<'p> {
    pub fn new(pack: &'p [u8]) -> Self {
        Tagger { weights: section(pack, b"TAGW"), follows: section(pack, b"TAGF") }
    }

    fn tell(&self, at: usize, words: &Words, row: usize, shape: u16, own: bool) -> i32 {
        let mut sum = 0i32;
        let v = &words.vectors[row * DIM..row * DIM + DIM];
        for k in 0..DIM {
            sum += i16_at(self.weights, at + k * 2) * v[k];
        }
        if !own {
            let share = &words.share[row * COUNT..row * COUNT + COUNT];
            for k in 0..COUNT {
                if share[k] != 0 {
                    sum += i16_at(self.weights, at + (DIM + k) * 2) * share[k] as i32;
                }
            }
        }
        for k in 0..SHAPES {
            if shape >> k & 1 != 0 {
                sum += i16_at(self.weights, at + (DIM + COUNT + k) * 2) * 127;
            }
        }
        sum
    }

    /// How well `tag` suits a word with this row between these neighbours.
    pub fn suits(&self, words: &Words, r: &Reading, from: usize, to: usize, i: usize, row: usize, shape: u16, tag: usize) -> i32 {
        let base = tag * WEIGHTS * 2;
        let mut sum = 0i32;
        for w in 0..WINDOW {
            let at = base + w * TELLS * 2;
            let j = i + w;
            sum += if w == 2 {
                self.tell(at, words, row, shape, true)
            } else if j < from + 2 || j >= to + 2 {
                self.tell(at, words, EDGE, 0, false)
            } else {
                let j = j - 2;
                self.tell(at, words, r.row[j] as usize, r.shape[j], false)
            };
        }
        (sum >> SHIFT) + i16_at(self.weights, base + (WEIGHTS - 1) * 2) - words.prior[row * WORDS + tag] as i32 * 64 / 12
    }

    pub fn step(&self, from: usize, to: usize) -> i32 {
        i16_at(self.follows, (from * COUNT + to) * 2)
    }

    /// Tag one sentence, tokens `from..to`, whose rows and shapes are set.
    pub fn read(&self, words: &Words, r: &mut Reading, from: usize, to: usize) {
        let n = to - from;
        if n == 0 {
            return;
        }
        // choices[k]: (tag, best score of a run ending here, which choice before)
        let mut tags: Vec<u8> = Vec::with_capacity(n * 4);
        let mut best: Vec<i32> = Vec::with_capacity(n * 4);
        let mut back: Vec<u32> = Vec::with_capacity(n * 4);
        let mut own: Vec<i32> = Vec::with_capacity(n * 4);
        let mut starts: Vec<u32> = Vec::with_capacity(n + 1);
        for i in from..to {
            starts.push(tags.len() as u32);
            let row = r.row[i] as usize;
            if row < EDGE {
                tags.push((WORDS + row) as u8);
                own.push(0);
            } else {
                let mut any = false;
                for t in 0..WORDS {
                    if words.prior[row * WORDS + t] < CANNOT {
                        tags.push(t as u8);
                        own.push(if self.weights.is_empty() { -(words.prior[row * WORDS + t] as i32) } else { self.suits(words, r, from, to, i, row, r.shape[i], t) });
                        any = true;
                    }
                }
                if !any {
                    tags.push(NN);
                    own.push(0);
                }
            }
            let here = starts[i - from] as usize;
            for k in here..tags.len() {
                let (mut top, mut whence) = (i32::MIN, 0u32);
                if i == from {
                    top = self.step_or_none(STOP, tags[k]);
                } else {
                    for p in starts[i - from - 1] as usize..here {
                        let s = best[p] + self.step_or_none(tags[p], tags[k]);
                        if s > top {
                            top = s;
                            whence = p as u32;
                        }
                    }
                }
                best.push(top + own[k]);
                back.push(whence);
            }
        }
        starts.push(tags.len() as u32);
        let mut k = starts[n - 1] as usize;
        for p in k..tags.len() {
            if best[p] > best[k] {
                k = p;
            }
        }
        for i in (0..n).rev() {
            let (a, b) = (starts[i] as usize, starts[i + 1] as usize);
            r.tag[from + i] = tags[k];
            // How far ahead, with the neighbours as they were chosen.
            let after = if i + 1 < n { Some(r.tag[from + i + 1]) } else { None };
            let before = if i > 0 { tags[back[k] as usize] } else { STOP };
            let score = |q: usize| own[q] + self.step_or_none(before, tags[q]) + after.map_or(0, |a| self.step_or_none(tags[q], a));
            let mut next = i32::MIN;
            for q in a..b {
                if q != k {
                    next = next.max(score(q));
                }
            }
            r.sure[from + i] = if next == i32::MIN { 9999 } else { score(k) - next };
            k = back[k] as usize;
        }
    }

    fn step_or_none(&self, from: u8, to: u8) -> i32 {
        if self.follows.is_empty() { 0 } else { self.step(from as usize, to as usize) }
    }
}
