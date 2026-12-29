//! Everything worth knowing about each different word of the text in hand,
//! worked out once.

use crate::lexicon::*;
use crate::pack::*;
use crate::tags::*;
use crate::text::*;
use crate::tokens::*;
use crate::vectors::*;

/// Rows before the words: one for each kind of point, then the edge of a
/// sentence.
pub const EDGE: usize = 8;
pub const FIRST_WORD: usize = 9;

/// Which of the special profiles.
mod special {
    pub const NUMBER: usize = 0;
    pub const MIXED: usize = 1;
    pub const FOREIGN: usize = 2;
    pub const NOUN_S: usize = 3;
    pub const PRONOUN_S: usize = 4;
    pub const PLURAL: usize = 5;
    pub const NOUN_VERB: usize = 6;
    pub const PRONOUN_VERB: usize = 7;
    /// turn'd, call'd
    pub const OLD_ED: usize = 8;
}

pub struct Words {
    slots: Vec<u32>,
    pub keys: Vec<u8>,
    pub from: Vec<u32>,
    pub to: Vec<u32>,
    class: Vec<u8>,
    pub found: Vec<Found>,
    /// -12 log2 p of each tag, 36 a word.
    pub prior: Vec<u8>,
    /// 127 p of each tag, 44 a word.
    pub share: Vec<u8>,
    /// 96 a word.
    pub vectors: Vec<i32>,
}

fn hash(key: &[u8], class: u8) -> u32 {
    let mut h = 2166136261u32;
    for &b in key {
        h = (h ^ b as u32).wrapping_mul(16777619);
    }
    (h ^ class as u32).wrapping_mul(16777619)
}

impl Default for Words {
    fn default() -> Self {
        let mut w = Words {
            slots: vec![NONE; 1024],
            keys: Vec::new(),
            from: Vec::new(),
            to: Vec::new(),
            class: Vec::new(),
            found: Vec::new(),
            prior: Vec::new(),
            share: Vec::new(),
            vectors: Vec::new(),
        };
        for row in 0..FIRST_WORD {
            w.from.push(0);
            w.to.push(0);
            w.class.push(255);
            w.found.push(UNKNOWN);
            w.prior.extend_from_slice(&[255; WORDS]);
            let at = w.share.len();
            w.share.extend_from_slice(&[0; COUNT]);
            w.share[at + if row == EDGE { STOP as usize } else { WORDS + row }] = 127;
            w.vectors.extend_from_slice(&ZERO);
        }
        w
    }
}

pub struct Book<'p> {
    pub lexicon: Lexicon<'p>,
    pub vectors: Vectors<'p>,
    profiles: &'p [u8],
    ends: WordList<'p>,
    end_profiles: &'p [u8],
    special: &'p [u8],
    share: &'p [u8],
}

impl<'p> Book<'p> {
    pub fn new(pack: &'p [u8]) -> Self {
        Book {
            lexicon: Lexicon::new(pack),
            vectors: Vectors::new(pack),
            profiles: section(pack, b"PROF"),
            ends: WordList::new(section(pack, b"ENDS")),
            end_profiles: section(pack, b"ENDP"),
            special: section(pack, b"KNDP"),
            share: section(pack, b"PROB"),
        }
    }

    /// The profile for a word nobody listed, from its last letters.
    fn by_ending(&self, key: &[u8], class: u8) -> u32 {
        let mark = if class == CAPITAL { b'^' } else { b'~' };
        // where the last four letters start
        let mut starts = [key.len(); 5];
        let mut at = key.len();
        let mut n = 0;
        while n < 4 && at > 0 {
            at -= 1;
            while at > 0 && key[at] & 0xC0 == 0x80 {
                at -= 1;
            }
            n += 1;
            starts[n] = at;
        }
        let mut word = Vec::new();
        loop {
            word.clear();
            word.push(mark);
            word.extend_from_slice(&key[starts[n]..]);
            let row = self.ends.find(&word);
            if row != NONE {
                return u32_at(self.end_profiles, row as usize * 4);
            }
            if n == 0 {
                return 0;
            }
            n -= 1;
        }
    }
}

/// Classes a key is kept apart by: with a capital in the middle of a sentence it
/// may be another word.
const SMALL: u8 = 0;
const CAPITAL: u8 = 1;
const NUMBER: u8 = 2;
const MIXED: u8 = 3;
const FOREIGN: u8 = 4;

impl Words {
    pub fn len(&self) -> usize {
        self.from.len()
    }
    pub fn is_empty(&self) -> bool {
        self.from.is_empty()
    }
    pub fn key(&self, row: usize) -> &[u8] {
        &self.keys[self.from[row] as usize..self.to[row] as usize]
    }
    pub fn vector(&self, row: usize) -> &Vector {
        self.vectors[row * DIM..row * DIM + DIM].try_into().unwrap()
    }

    /// The row for token `i`.
    pub fn row(&mut self, book: &Book, text: &[u8], t: &Tokens, i: usize) -> usize {
        let class = match t.kind[i] {
            kind::POINT => return point_class(t, i) as usize - WORDS,
            kind::LINK | kind::SYMBOL => return OTHER as usize - WORDS,
            kind::NUMBER => NUMBER,
            kind::MIXED => MIXED,
            kind::FOREIGN => FOREIGN,
            _ if t.has(i, flag::CAP) && !t.has(i, flag::START) => CAPITAL,
            _ => SMALL,
        };
        let mut key = Vec::with_capacity(16);
        key_of(t.bytes(text, i), &mut key);
        if t.has(i, flag::DOTTED) {
            let mut bare = Vec::with_capacity(key.len());
            for &b in &key {
                if b != b'.' {
                    bare.push(b);
                }
            }
            key = bare;
        }
        self.row_of(book, &key, class)
    }

    /// The row for a word we have in mind, in small letters.
    pub fn row_for(&mut self, book: &Book, key: &[u8]) -> usize {
        self.row_of(book, key, SMALL)
    }

    fn row_of(&mut self, book: &Book, key: &[u8], class: u8) -> usize {
        let mask = self.slots.len() - 1;
        let mut slot = hash(key, class) as usize & mask;
        while self.slots[slot] != NONE {
            let row = self.slots[slot] as usize;
            if self.class[row] == class && self.key(row) == key {
                return row;
            }
            slot = (slot + 1) & mask;
        }
        let row = self.len();
        self.slots[slot] = row as u32;
        self.from.push(self.keys.len() as u32);
        self.keys.extend_from_slice(key);
        self.to.push(self.keys.len() as u32);
        self.class.push(class);
        self.describe(book, key, class);
        if self.len() * 2 > self.slots.len() {
            self.grow();
        }
        row
    }

    fn describe(&mut self, book: &Book, key: &[u8], class: u8) {
        let lexicon = &book.lexicon;
        let mut found = UNKNOWN;
        let special = |i: usize| u32_at(book.special, i * 4);
        let profile = match class {
            NUMBER => special(special::NUMBER),
            MIXED => special(special::MIXED),
            FOREIGN => special(special::FOREIGN),
            _ => {
                found = lexicon.look_up(key);
                if found.whole != NONE {
                    lexicon.profile(found.whole)
                } else if found.ending == clitic::NONE {
                    book.by_ending(key, class)
                } else {
                    self.hung(book, found, key, class)
                }
            }
        };
        self.found.push(found);
        if book.profiles.is_empty() {
            self.prior.extend_from_slice(&[60; WORDS]);
            self.share.extend_from_slice(&[0; COUNT]);
        } else {
            let at = profile as usize * WORDS;
            for t in 0..WORDS {
                self.prior.push(book.profiles[at + t]);
            }
            for t in 0..WORDS {
                self.share.push(book.share[book.profiles[at + t] as usize]);
            }
            self.share.extend_from_slice(&[0; COUNT - WORDS]);
        }
        let v = if class == NUMBER || class == FOREIGN { ZERO } else { book.vectors.of(word_part(key, found)) };
        self.vectors.extend_from_slice(&v);
    }

    /// The profile of a word with an ending: Tom's, they'll, goin'.
    fn hung(&self, book: &Book, found: Found, key: &[u8], class: u8) -> u32 {
        let special = |i: usize| u32_at(book.special, i * 4);
        let (stem, _) = split_ending(key);
        let base = if found.base != NONE { book.lexicon.profile(found.base) } else { book.by_ending(&key[..stem], class) };
        let at = base as usize * WORDS;
        let p = |t: u8| book.profiles[at + t as usize];
        let least = p(PRP).min(p(WP)).min(p(EX)).min(p(DT)).min(p(WRB)).min(p(WDT));
        match found.ending {
            clitic::NT | clitic::DROPPED_G => base,
            clitic::PLURAL => special(special::PLURAL),
            clitic::S if least < 24 => special(special::PRONOUN_S),
            clitic::S => special(special::NOUN_S),
            _ if least < 24 => special(special::PRONOUN_VERB),
            clitic::D if p(VB).min(p(VBP)) < p(NN).min(p(NNP)) => special(special::OLD_ED),
            _ => special(special::NOUN_VERB),
        }
    }

    fn grow(&mut self) {
        let size = self.slots.len() * 2;
        self.slots = vec![NONE; size];
        for row in FIRST_WORD..self.len() {
            let mut slot = hash(self.key(row), self.class[row]) as usize & (size - 1);
            while self.slots[slot] != NONE {
                slot = (slot + 1) & (size - 1);
            }
            self.slots[slot] = row as u32;
        }
    }
}

/// The part of a key that means something: Tom's is Tom.
fn word_part(key: &[u8], found: Found) -> &[u8] {
    if found.whole == NONE && found.ending != clitic::NONE { &key[..split_ending(key).0] } else { key }
}

pub fn point_class(t: &Tokens, i: usize) -> u8 {
    let c = t.point[i];
    if t.has(i, flag::OPENS) {
        return OPEN;
    }
    if t.has(i, flag::CLOSES) {
        return CLOSE;
    }
    match c {
        _ if is_stop(c) => STOP,
        0x2C => COMMA,
        0x2D => DASH,
        _ if is_dash(c) => DASH,
        0x3A | 0x3B => COLON,
        _ if is_opening_bracket(c) || is_closing_bracket(c) => BRACKET,
        _ => OTHER,
    }
}
