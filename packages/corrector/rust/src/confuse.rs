//! Words written for one another: their, there; form, from; affect, effect.
//!
//! Each word of a set has weights over what the three words on either side mean
//! and can be, and over what the whole sentence is about. When another word of
//! the set suits the place much better than the one written, it is a finding.

use crate::pack::*;
use crate::tags::COUNT;
use crate::tagger::Reading;
use crate::vectors::*;
use crate::words::*;

/// Words looked at on each side.
pub const REACH: usize = 3;
pub const PLACES: usize = REACH * 2;
/// Numbers for each neighbour, and altogether.
pub const NEAR: usize = DIM + COUNT;
pub const NUMBERS: usize = PLACES * NEAR + DIM;

/// The rows of the three words before and the three after.
pub fn neighbours(r: &Reading, from: usize, to: usize, i: usize) -> [u32; PLACES] {
    let mut out = [EDGE as u32; PLACES];
    for k in 0..REACH {
        if i >= from + k + 1 {
            out[REACH - 1 - k] = r.row[i - k - 1];
        }
        if i + k + 1 < to {
            out[REACH + k] = r.row[i + k + 1];
        }
    }
    out
}

/// What the rest of the sentence is about: the mean of its vectors.
pub fn mean(words: &Words, r: &Reading, from: usize, to: usize, i: usize) -> Vector {
    let mut m = ZERO;
    for j in from..to {
        if j == i || (r.row[j] as usize) < FIRST_WORD {
            continue;
        }
        let v = words.vector(r.row[j] as usize);
        for k in 0..DIM {
            m[k] += v[k];
        }
    }
    scale(&mut m, LENGTH);
    for k in 0..DIM {
        m[k] = m[k].clamp(-127, 127);
    }
    m
}

/// One word's place in a set.
pub const RECORD: usize = 20;

#[derive(Clone, Copy)]
pub struct Confusables<'p> {
    /// Sorted by word: word, set, member, how many members, first weight row.
    index: &'p [u8],
    /// For each member: a scale, an offset, then the weights, a byte each.
    weights: &'p [u8],
    /// How far ahead another word must be, for each pair of members.
    margins: &'p [u8],
}

pub const ROW: usize = 8 + NUMBERS;

impl<'p> Confusables<'p> {
    pub fn new(pack: &'p [u8]) -> Self {
        Confusables { index: section(pack, b"CNFI"), weights: section(pack, b"CNFW"), margins: section(pack, b"CNFM") }
    }

    /// The first record for a word, or NONE.
    pub fn first(&self, word: u32) -> u32 {
        crate::lexicon::search(self.index, RECORD, word)
    }
    pub fn count(&self) -> usize {
        self.index.len() / RECORD
    }
    pub fn field(&self, record: usize, field: usize) -> u32 {
        u32_at(self.index, record * RECORD + field * 4)
    }

    /// How well a member suits the place, in 64ths of a bit.
    pub fn score(&self, row: usize, words: &Words, near: &[u32; PLACES], mean: &Vector) -> i32 {
        let at = row * ROW;
        let grain = u32_at(self.weights, at) as i64;
        let offset = u32_at(self.weights, at + 4) as i32;
        let w = at + 8;
        let mut sum = 0i32;
        for p in 0..PLACES {
            let r = near[p] as usize;
            let v = &words.vectors[r * DIM..r * DIM + DIM];
            let from = w + p * NEAR;
            for k in 0..DIM {
                sum += i8_at(self.weights, from + k) * v[k];
            }
            let s = &words.share[r * COUNT..r * COUNT + COUNT];
            for k in 0..COUNT {
                if s[k] != 0 {
                    sum += i8_at(self.weights, from + DIM + k) * s[k] as i32;
                }
            }
        }
        for k in 0..DIM {
            sum += i8_at(self.weights, w + PLACES * NEAR + k) * mean[k];
        }
        ((sum as i64 * grain) >> 20) as i32 + offset
    }

    /// The lead `other` needs over the word written.
    pub fn margin(&self, set: usize, written: usize, other: usize) -> i32 {
        u16_at(self.margins, (set * 16 + written * 4 + other) * 2) as i32
    }
}
