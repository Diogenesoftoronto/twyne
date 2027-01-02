//! Scales of meaning: plain to formal, cool to warm, unseen to seen.
//!
//! A scale is the way from one group of words to another among the vectors. The
//! groups are listed in `data/anchors.txt`; the build works the scales out.

use crate::pack::*;
use crate::vectors::*;
use crate::words::*;

/// From plain to formal.
pub const MANNER: usize = 0;
/// From cool to warm.
pub const WARMTH: usize = 1;
/// From what is only thought to what can be seen and touched.
pub const SIGHT: usize = 2;
/// Not a scale but a place: words for people, and words for time.
pub const PERSON: usize = 3;
pub const TIME: usize = 4;
pub const SCALES: usize = 5;

#[derive(Clone, Copy)]
pub struct Scales<'p> {
    bytes: &'p [u8],
}

impl<'p> Scales<'p> {
    pub fn new(pack: &'p [u8]) -> Self {
        Scales { bytes: section(pack, b"ANCH") }
    }

    /// Where a word stands on a scale, in thousandths.
    pub fn place(&self, scale: usize, v: &Vector) -> i32 {
        if self.bytes.is_empty() {
            return 0;
        }
        let mut sum = 0i64;
        for i in 0..DIM {
            sum += (i16_at(self.bytes, (scale * DIM + i) * 2) * v[i]) as i64;
        }
        (sum * 1000 / (LENGTH as i64 * LENGTH as i64)) as i32
    }

    pub fn of(&self, scale: usize, words: &Words, row: usize) -> i32 {
        self.place(scale, words.vector(row))
    }
}
