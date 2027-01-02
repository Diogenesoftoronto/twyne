//! What is known about a word.

use crate::pack::*;
use crate::text::*;

pub mod kinds {
    /// Used in small letters.
    pub const WORD: u32 = 1;
    /// Used with a capital.
    pub const NAME: u32 = 2;
    /// Used in capitals: an abbreviation.
    pub const SHORT: u32 = 4;
    /// Written with an apostrophe: don't, o'clock.
    pub const JOINED: u32 = 8;
    pub const RARE: u32 = 16;
    /// Known only because the texts use it.
    pub const SEEN: u32 = 32;
    /// Right when a writer means it, but never offered.
    pub const QUIET: u32 = 64;
    /// Has capitals of its own: iPhone, McDonald.
    pub const SHOWN: u32 = 128;
    /// A noun that is not counted: advice, furniture.
    pub const MASS: u32 = 256;
}

/// The end of a word that belongs to another one.
pub mod clitic {
    pub const NONE: u8 = 0;
    /// Tom's: belonging to, or is, or has
    pub const S: u8 = 1;
    /// the dogs'
    pub const PLURAL: u8 = 2;
    pub const LL: u8 = 3;
    pub const D: u8 = 4;
    pub const VE: u8 = 5;
    pub const RE: u8 = 6;
    pub const NT: u8 = 7;
    pub const M: u8 = 8;
    /// goin'
    pub const DROPPED_G: u8 = 9;
}

/// Bytes kept for each word: profile (2), kinds (2), frequency, dialects,
/// sounds, and how far back its plain form is.
pub const ENTRY: usize = 8;

#[derive(Clone, Copy)]
pub struct Lexicon<'p> {
    pub words: WordList<'p>,
    entries: &'p [u8],
    shown: &'p [u8],
    far: &'p [u8],
    verbs: &'p [u8],
    nouns: &'p [u8],
    plurals: &'p [u8],
    adjectives: &'p [u8],
    spellings: &'p [u8],
}

/// A word looked up: the entry, the entry without its ending, and the ending.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Found {
    /// The word as written, or NONE.
    pub whole: u32,
    /// The word its ending hangs from; the same as `whole` without one.
    pub base: u32,
    pub ending: u8,
}

pub const UNKNOWN: Found = Found { whole: NONE, base: NONE, ending: clitic::NONE };

/// Which form of a verb.
pub mod form {
    pub const PLAIN: usize = 0;
    pub const S: usize = 1;
    pub const PAST: usize = 2;
    pub const DONE: usize = 3;
    pub const ING: usize = 4;
}

impl<'p> Lexicon<'p> {
    pub fn new(pack: &'p [u8]) -> Self {
        Lexicon {
            words: WordList::new(section(pack, b"WORD")),
            entries: section(pack, b"ENTR"),
            shown: section(pack, b"SHOW"),
            far: section(pack, b"FARL"),
            verbs: section(pack, b"VERB"),
            nouns: section(pack, b"NOUN"),
            plurals: section(pack, b"PLUR"),
            adjectives: section(pack, b"ADJS"),
            spellings: section(pack, b"SPEL"),
        }
    }

    pub fn profile(&self, word: u32) -> u32 {
        u16_at(self.entries, word as usize * ENTRY)
    }
    pub fn kinds(&self, word: u32) -> u32 {
        if word == NONE { 0 } else { u16_at(self.entries, word as usize * ENTRY + 2) }
    }
    pub fn is(&self, word: u32, kind: u32) -> bool {
        self.kinds(word) & kind != 0
    }
    /// Ten times the base-two logarithm of how often the texts use it.
    pub fn frequency(&self, word: u32) -> i32 {
        if word == NONE { 0 } else { self.entries[word as usize * ENTRY + 4] as i32 }
    }
    /// 0: not a spelling used there; 1: the usual one; 2: also right.
    pub fn at_home(&self, word: u32, dialect: u8) -> u8 {
        self.entries[word as usize * ENTRY + 5] >> (dialect * 2) & 3
    }
    /// How many syllables, or 0 when that is not known.
    pub fn beats(&self, word: u32) -> u32 {
        if word == NONE { 0 } else { (self.entries[word as usize * ENTRY + 6] & 15) as u32 }
    }
    /// 1: starts with a vowel sound; 2: does not; 0: not known.
    pub fn opening(&self, word: u32) -> u8 {
        if word == NONE { 0 } else { self.entries[word as usize * ENTRY + 6] >> 4 }
    }
    /// The plain form: went is go, houses is house.
    pub fn plain(&self, word: u32) -> u32 {
        if word == NONE {
            return NONE;
        }
        let back = i8_at(self.entries, word as usize * ENTRY + 7);
        if back != -128 {
            return (word as i32 - back) as u32;
        }
        let at = search(self.far, 8, word);
        if at == NONE { word } else { u32_at(self.far, at as usize * 8 + 4) }
    }

    /// Exactly this key.
    pub fn find(&self, key: &[u8]) -> u32 {
        self.words.find(key)
    }

    /// The key, allowing for an ending and for accents nobody listed.
    pub fn look_up(&self, key: &[u8]) -> Found {
        let whole = self.find(key);
        if whole != NONE {
            return Found { whole, base: whole, ending: clitic::NONE };
        }
        let (stem, ending) = split_ending(key);
        if ending != clitic::NONE {
            let mut base = self.find(&key[..stem]);
            if base == NONE {
                base = self.find_plain(&key[..stem]);
            }
            if ending == clitic::DROPPED_G {
                let mut full = key[..stem].to_vec();
                full.push(b'g');
                base = self.find(&full);
            }
            return Found { whole: NONE, base, ending };
        }
        let base = self.find_plain(key);
        Found { whole: base, base, ending: clitic::NONE }
    }

    /// Without its accents, when it has any.
    fn find_plain(&self, key: &[u8]) -> u32 {
        let mut simple = Vec::new();
        let mut i = 0;
        let mut accents = false;
        while i < key.len() {
            let (c, n) = decode(key, i);
            accents |= c >= 0x80;
            i += n;
            match c {
                0xE6 => simple.extend_from_slice(b"ae"),
                0x153 => simple.extend_from_slice(b"oe"),
                0xDF => simple.extend_from_slice(b"ss"),
                _ => push_char(&mut simple, plain(c)),
            }
        }
        if accents { self.find(&simple) } else { NONE }
    }

    /// How the word is written when nothing asks for more: iPhone, Monday, cat.
    pub fn show(&self, word: u32, out: &mut Vec<u8>) {
        self.words.word(word, out);
        let kinds = self.kinds(word);
        if kinds & kinds::WORD != 0 {
            return;
        }
        if kinds & kinds::SHOWN != 0 {
            let at = search(self.shown_index(), 8, word);
            if at != NONE {
                let from = u32_at(self.shown_index(), at as usize * 8 + 4) as usize;
                let size = self.shown[from] as usize;
                out.clear();
                out.extend_from_slice(&self.shown[from + 1..from + 1 + size]);
            }
        } else if kinds & kinds::NAME != 0 {
            raise(out);
        }
    }

    /// `count`, then (word, where its spelling starts) pairs, then the spellings.
    fn shown_index(&self) -> &'p [u8] {
        if self.shown.len() < 4 { &[] } else { &self.shown[4..4 + u32_at(self.shown, 0) as usize * 8] }
    }

    /// One form of a verb, given any of its forms' plain word. The usual form
    /// for the dialect; NONE when the verb is not known.
    pub fn verb(&self, plain: u32, form: usize, dialect: u8) -> u32 {
        let mut best = NONE;
        let first = search(self.verbs, 20, plain);
        if first == NONE {
            return NONE;
        }
        let mut at = first as usize * 20;
        while at < self.verbs.len() && u32_at(self.verbs, at) == plain {
            let word = u32_at(self.verbs, at + form * 4);
            if word != NONE && (best == NONE || (self.at_home(best, dialect) != 1 && self.at_home(word, dialect) == 1)) {
                best = word;
            }
            at += 20;
        }
        best
    }
    pub fn is_verb(&self, plain: u32) -> bool {
        search(self.verbs, 20, plain) != NONE
    }

    /// The plural, or NONE.
    pub fn plural(&self, singular: u32) -> u32 {
        let at = search(self.nouns, 8, singular);
        if at == NONE { NONE } else { u32_at(self.nouns, at as usize * 8 + 4) }
    }
    /// The singular of a plural noun, or NONE.
    pub fn singular(&self, plural: u32) -> u32 {
        let at = search(self.plurals, 8, plural);
        if at == NONE { NONE } else { u32_at(self.plurals, at as usize * 8 + 4) }
    }

    /// `more` 1: larger; 2: largest.
    pub fn compared(&self, plain: u32, more: usize) -> u32 {
        let at = search(self.adjectives, 12, plain);
        if at == NONE { NONE } else { u32_at(self.adjectives, at as usize * 12 + more * 4) }
    }

    /// The same word as this dialect spells it, or NONE.
    pub fn spelled(&self, word: u32, dialect: u8) -> u32 {
        let at = search(self.spellings, 20, word);
        if at == NONE { NONE } else { u32_at(self.spellings, at as usize * 20 + 4 + dialect as usize * 4) }
    }
}

/// The first record whose leading number is `want`, in records of `size` bytes
/// sorted by it.
pub fn search(records: &[u8], size: usize, want: u32) -> u32 {
    let (mut low, mut high) = (0, records.len() / size);
    while low < high {
        let mid = (low + high) / 2;
        if u32_at(records, mid * size) < want {
            low = mid + 1;
        } else {
            high = mid;
        }
    }
    if low * size < records.len() && u32_at(records, low * size) == want { low as u32 } else { NONE }
}

/// Where a key's stem ends, and which ending follows it.
pub fn split_ending(key: &[u8]) -> (usize, u8) {
    let n = key.len();
    if n < 3 {
        return (n, clitic::NONE);
    }
    if key[n - 1] == b'\'' {
        return match key[n - 2] {
            b's' | b'x' | b'z' => (n - 1, clitic::PLURAL),
            b'n' if n >= 4 && key[n - 3] == b'i' => (n - 1, clitic::DROPPED_G),
            _ => (n, clitic::NONE),
        };
    }
    if key[n - 2] == b'\'' {
        return match key[n - 1] {
            b's' => (n - 2, clitic::S),
            b'd' => (n - 2, clitic::D),
            b'm' => (n - 2, clitic::M),
            b't' if n > 3 && key[n - 3] == b'n' => (n - 3, clitic::NT),
            _ => (n, clitic::NONE),
        };
    }
    if n > 3 && key[n - 3] == b'\'' {
        return match (key[n - 2], key[n - 1]) {
            (b'l', b'l') => (n - 3, clitic::LL),
            (b'v', b'e') => (n - 3, clitic::VE),
            (b'r', b'e') => (n - 3, clitic::RE),
            _ => (n, clitic::NONE),
        };
    }
    (n, clitic::NONE)
}

/// Give a word its capital.
pub fn raise(word: &mut Vec<u8>) {
    if word.is_empty() {
        return;
    }
    let (c, n) = decode(word, 0);
    let mut out = Vec::with_capacity(word.len());
    push_char(&mut out, upper(c));
    out.extend_from_slice(&word[n..]);
    *word = out;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn endings() {
        let split = |w: &str| {
            let (at, e) = split_ending(w.as_bytes());
            (w[..at].to_string(), e)
        };
        assert_eq!(split("tom's"), ("tom".into(), clitic::S));
        assert_eq!(split("dogs'"), ("dogs".into(), clitic::PLURAL));
        assert_eq!(split("goin'"), ("goin".into(), clitic::DROPPED_G));
        assert_eq!(split("would've"), ("would".into(), clitic::VE));
        assert_eq!(split("didn't"), ("did".into(), clitic::NT));
        assert_eq!(split("rock"), ("rock".into(), clitic::NONE));
        assert_eq!(split("an"), ("an".into(), clitic::NONE));
    }
}
