//! What a word means, as 96 whole numbers.
//!
//! The vectors are published static embeddings, one for each piece of a word.
//! A word is the longest pieces that spell it; its vector is their weighted sum,
//! brought back to one fixed length. Two words mean alike when the product of
//! their vectors is large.

use crate::pack::*;
use crate::text::*;

pub const DIM: usize = 96;
/// The length every word's vector has.
pub const LENGTH: i32 = 256;

pub type Vector = [i32; DIM];
pub const ZERO: Vector = [0; DIM];

#[derive(Clone, Copy)]
pub struct Vectors<'p> {
    first: WordList<'p>,
    later: WordList<'p>,
    weights: &'p [u8],
    rows: &'p [u8],
}

pub fn root(n: i64) -> i64 {
    if n <= 0 {
        return 0;
    }
    let mut x = 1i64;
    while x * x < n {
        x *= 2;
    }
    loop {
        let y = (x + n / x) / 2;
        if y >= x {
            return x;
        }
        x = y;
    }
}

/// Bring a sum of vectors to `length`. A sum of nothing stays nothing.
pub fn scale(v: &mut Vector, length: i32) {
    let mut square = 0i64;
    for i in 0..DIM {
        square += v[i] as i64 * v[i] as i64;
    }
    let size = root(square);
    if size == 0 {
        return;
    }
    for i in 0..DIM {
        let n = v[i] as i64 * length as i64;
        // round to the nearest, the same way on both sides of nought
        v[i] = (if n >= 0 { (n + size / 2) / size } else { -((-n + size / 2) / size) }) as i32;
    }
}

pub fn dot(a: &Vector, b: &Vector) -> i32 {
    let mut sum = 0;
    for i in 0..DIM {
        sum += a[i] * b[i];
    }
    sum
}

/// How alike two word vectors are, in thousandths: 1000 the same, 0 unrelated.
pub fn alike(a: &Vector, b: &Vector) -> i32 {
    (dot(a, b) as i64 * 1000 / (LENGTH as i64 * LENGTH as i64)) as i32
}

impl<'p> Vectors<'p> {
    pub fn new(pack: &'p [u8]) -> Self {
        Vectors {
            first: WordList::new(section(pack, b"PIEC")),
            later: WordList::new(section(pack, b"PIEL")),
            weights: section(pack, b"VWGT"),
            rows: section(pack, b"VROW"),
        }
    }

    fn add(&self, row: usize, v: &mut Vector) {
        let weight = self.weights[row] as i32;
        let at = row * DIM;
        for i in 0..DIM {
            v[i] += i8_at(self.rows, at + i) * weight;
        }
    }

    /// The vector of a key, or nothing but noughts for a word with no letters.
    pub fn of(&self, key: &[u8]) -> Vector {
        let mut v = ZERO;
        let mut word = Vec::with_capacity(key.len());
        let mut i = 0;
        while i < key.len() {
            let (c, n) = decode(key, i);
            i += n;
            match c {
                0x27 | 0x2D => {
                    self.spell(&word, &mut v);
                    word.clear();
                }
                0xE6 => word.extend_from_slice(b"ae"),
                0x153 => word.extend_from_slice(b"oe"),
                0xDF => word.extend_from_slice(b"ss"),
                _ => push_char(&mut word, plain(c)),
            }
        }
        self.spell(&word, &mut v);
        scale(&mut v, LENGTH);
        for i in 0..DIM {
            v[i] = v[i].clamp(-127, 127);
        }
        v
    }

    fn spell(&self, word: &[u8], v: &mut Vector) {
        let mut at = 0;
        while at < word.len() {
            let list = if at == 0 { &self.first } else { &self.later };
            let mut end = word.len().min(at + 24);
            let mut row = NONE;
            while end > at {
                row = list.find(&word[at..end]);
                if row != NONE {
                    break;
                }
                end -= 1;
            }
            if row == NONE {
                at += 1;
                continue;
            }
            self.add(if at == 0 { row as usize } else { self.first.count + row as usize }, v);
            at = end;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn whole_roots() {
        for n in [0i64, 1, 2, 3, 4, 15, 16, 17, 99, 100, 1 << 40, (1 << 40) + 1] {
            let r = root(n);
            assert!(r * r <= n && (r + 1) * (r + 1) > n, "{n} {r}");
        }
    }

    #[test]
    fn scaling_keeps_direction() {
        let mut v = ZERO;
        v[0] = 3000;
        v[1] = -4000;
        scale(&mut v, 256);
        assert_eq!((v[0], v[1]), (154, -205));
        let mut none = ZERO;
        scale(&mut none, 256);
        assert_eq!(none, ZERO);
    }
}
