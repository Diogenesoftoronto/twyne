//! The pack: every word, vector, weight and rule, in one little-endian file that
//! is read where it lies.
//!
//! `TWCR`, a version, a count, then for each section a four-letter name, where it
//! starts and how long it is. Sections start on a multiple of four.

pub const VERSION: u32 = 1;
pub const NONE: u32 = u32::MAX;

pub fn u16_at(d: &[u8], at: usize) -> u32 {
    d[at] as u32 | (d[at + 1] as u32) << 8
}
pub fn i16_at(d: &[u8], at: usize) -> i32 {
    let v = u16_at(d, at) as i32;
    if v >= 0x8000 { v - 0x10000 } else { v }
}
pub fn u32_at(d: &[u8], at: usize) -> u32 {
    d[at] as u32 | (d[at + 1] as u32) << 8 | (d[at + 2] as u32) << 16 | (d[at + 3] as u32) << 24
}
pub fn i8_at(d: &[u8], at: usize) -> i32 {
    let v = d[at] as i32;
    if v >= 128 { v - 256 } else { v }
}

/// The bytes of a section, or nothing when the pack does not have it.
pub fn section<'p>(pack: &'p [u8], name: &[u8; 4]) -> &'p [u8] {
    if pack.len() < 12 || &pack[0..4] != b"TWCR" || u32_at(pack, 4) != VERSION {
        return &[];
    }
    let count = u32_at(pack, 8) as usize;
    for i in 0..count {
        let at = 12 + i * 12;
        if at + 12 > pack.len() {
            return &[];
        }
        if &pack[at..at + 4] == name {
            let from = u32_at(pack, at + 4) as usize;
            let size = u32_at(pack, at + 8) as usize;
            if from + size > pack.len() {
                return &[];
            }
            return &pack[from..from + size];
        }
    }
    &[]
}

/// How many keys share a block of a word list.
pub const BLOCK: usize = 16;

/// A sorted word list. Each block of sixteen starts with a whole word; the rest
/// say how much of the word before they keep. A word's number is its place.
#[derive(Clone, Copy)]
pub struct WordList<'p> {
    pub count: usize,
    starts: &'p [u8],
    bytes: &'p [u8],
}

impl<'p> WordList<'p> {
    /// `count`, then where each block starts, then the blocks.
    pub fn new(section: &'p [u8]) -> Self {
        if section.len() < 4 {
            return WordList { count: 0, starts: &[], bytes: &[] };
        }
        let count = u32_at(section, 0) as usize;
        let blocks = count.div_ceil(BLOCK);
        WordList { count, starts: &section[4..4 + blocks * 4], bytes: &section[4 + blocks * 4..] }
    }

    fn block_at(&self, block: usize) -> usize {
        u32_at(self.starts, block * 4) as usize
    }

    pub fn find(&self, key: &[u8]) -> u32 {
        if self.count == 0 {
            return NONE;
        }
        // the last block whose first word is not after the key
        let (mut low, mut high) = (0, self.starts.len() / 4);
        while low + 1 < high {
            let mid = (low + high) / 2;
            let at = self.block_at(mid);
            let size = self.bytes[at] as usize;
            if before(key, &self.bytes[at + 1..at + 1 + size]) {
                high = mid;
            } else {
                low = mid;
            }
        }
        let mut at = self.block_at(low);
        let first = self.bytes[at] as usize;
        let word = &self.bytes[at + 1..at + 1 + first];
        if word == key {
            return (low * BLOCK) as u32;
        }
        // `same` is how many bytes of the key the word before agreed with.
        let mut same = agree(word, key);
        at += 1 + first;
        let end = self.count.min((low + 1) * BLOCK);
        for i in low * BLOCK + 1..end {
            let keep = self.bytes[at] as usize;
            let size = self.bytes[at + 1] as usize;
            let rest = &self.bytes[at + 2..at + 2 + size];
            at += 2 + size;
            if keep < same {
                // The list has moved past anything the key could be.
                return NONE;
            }
            if keep > same {
                continue;
            }
            let more = agree(rest, &key[keep..]);
            same = keep + more;
            if same == key.len() && more == size {
                return i as u32;
            }
        }
        NONE
    }

    /// Write word number `i` into `out`.
    pub fn word(&self, i: u32, out: &mut Vec<u8>) {
        out.clear();
        let i = i as usize;
        if i >= self.count {
            return;
        }
        let mut at = self.block_at(i / BLOCK);
        let first = self.bytes[at] as usize;
        out.extend_from_slice(&self.bytes[at + 1..at + 1 + first]);
        at += 1 + first;
        for _ in 0..i % BLOCK {
            let keep = self.bytes[at] as usize;
            let size = self.bytes[at + 1] as usize;
            out.truncate(keep);
            out.extend_from_slice(&self.bytes[at + 2..at + 2 + size]);
            at += 2 + size;
        }
    }

    /// The raw block bytes and where a block starts in them, for walking the
    /// whole list in order.
    pub fn block(&self, block: usize) -> (&'p [u8], usize) {
        (self.bytes, self.block_at(block))
    }
}

fn agree(a: &[u8], b: &[u8]) -> usize {
    let n = a.len().min(b.len());
    let mut i = 0;
    while i < n && a[i] == b[i] {
        i += 1;
    }
    i
}

pub fn before(a: &[u8], b: &[u8]) -> bool {
    let i = agree(a, b);
    if i == b.len() { false } else { i == a.len() || a[i] < b[i] }
}

#[cfg(test)]
mod tests {
    use super::*;

    pub fn front_code(words: &[&str]) -> Vec<u8> {
        let mut starts = Vec::new();
        let mut bytes: Vec<u8> = Vec::new();
        for (i, w) in words.iter().enumerate() {
            let w = w.as_bytes();
            if i % BLOCK == 0 {
                starts.extend_from_slice(&(bytes.len() as u32).to_le_bytes());
                bytes.push(w.len() as u8);
                bytes.extend_from_slice(w);
            } else {
                let keep = agree(words[i - 1].as_bytes(), w);
                bytes.push(keep as u8);
                bytes.push((w.len() - keep) as u8);
                bytes.extend_from_slice(&w[keep..]);
            }
        }
        let mut out = (words.len() as u32).to_le_bytes().to_vec();
        out.extend(starts);
        out.extend(bytes);
        out
    }

    #[test]
    fn finds_every_word_and_nothing_else() {
        let mut words: Vec<String> = Vec::new();
        for a in "abcdefghij".chars() {
            for b in ["", "a", "ab", "abc", "b", "bc", "ca"] {
                words.push(format!("{a}{b}"));
            }
        }
        words.sort();
        let list: Vec<&str> = words.iter().map(String::as_str).collect();
        let bytes = front_code(&list);
        let l = WordList::new(&bytes);
        let mut out = Vec::new();
        for (i, w) in words.iter().enumerate() {
            assert_eq!(l.find(w.as_bytes()), i as u32, "{w}");
            l.word(i as u32, &mut out);
            assert_eq!(out, w.as_bytes());
        }
        for w in ["", "aabb", "0", "z", "ac", "jcab", "jc", "abcd"] {
            assert_eq!(l.find(w.as_bytes()), NONE, "{w}");
        }
        assert_eq!(WordList::new(&[]).find(b"a"), NONE);
    }
}
