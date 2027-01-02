//! A paragraph on the desk, read and ready to be marked.

use crate::confuse::*;
use crate::findings::*;
use crate::lexicon::*;
use crate::pack::*;
use crate::rules::*;
use crate::scales::*;
use crate::spell::*;
use crate::tagger::*;
use crate::tags::*;
use crate::text::*;
use crate::tokens::*;
use crate::words::*;

/// What sort of paragraph it is.
pub mod sort {
    pub const PARAGRAPH: u8 = 0;
    pub const HEADING: u8 = 1;
    pub const ITEM: u8 = 2;
    pub const VERSE: u8 = 3;
    pub const QUOTATION: u8 = 4;
}

/// Everything the reading needs, laid out once.
pub struct Desk<'p> {
    pub book: Book<'p>,
    pub tagger: Tagger<'p>,
    pub gap: Gap<'p>,
    pub hands: Hands,
    pub confusables: Confusables<'p>,
    pub sets: &'p [u8],
    pub rules: Rules<'p>,
    pub notes: Notes<'p>,
    pub slips: WordList<'p>,
    pub slip_fixes: &'p [u8],
    pub words: Words,
    pub scales: Scales<'p>,
    /// The type case: words that could stand for one another.
    pub case: &'p [u8],
    /// 0 US, 1 GB, 2 CA, 3 AU
    pub dialect: u8,
    /// Names from the story and words the writer has kept, sorted.
    pub kept: Vec<Vec<u8>>,
}

impl<'p> Desk<'p> {
    pub fn new(pack: &'p [u8], dialect: u8) -> Self {
        Desk {
            book: Book::new(pack),
            tagger: Tagger::new(pack),
            gap: Gap::new(pack),
            hands: Hands::default(),
            confusables: Confusables::new(pack),
            sets: section(pack, b"CNFN"),
            rules: Rules::new(pack),
            notes: Notes::new(pack),
            slips: WordList::new(section(pack, b"SLIP")),
            slip_fixes: section(pack, b"SLPF"),
            words: Words::default(),
            scales: Scales::new(pack),
            case: section(pack, b"CASE"),
            dialect,
            kept: Vec::new(),
        }
    }

    pub fn is_kept(&self, key: &[u8]) -> bool {
        let (mut low, mut high) = (0, self.kept.len());
        while low < high {
            let mid = (low + high) / 2;
            if before(&self.kept[mid], key) {
                low = mid + 1;
            } else {
                high = mid;
            }
        }
        low < self.kept.len() && self.kept[low] == key
    }

    pub fn read<'t>(&mut self, text: &'t [u8], sort: u8, number: u32) -> Sheet<'t> {
        let t = tokenize(text);
        let n = t.len();
        let mut r = Reading { row: Vec::with_capacity(n), shape: Vec::with_capacity(n), tag: vec![0; n], sure: vec![0; n] };
        for i in 0..n {
            r.row.push(self.words.row(&self.book, text, &t, i) as u32);
        }
        for i in 0..n {
            r.shape.push(shape_of(&t, &self.words, i, r.row[i] as usize));
        }
        for s in 0..t.sentences.len().saturating_sub(1) {
            self.tagger.read(&self.words, &mut r, t.sentences[s] as usize, t.sentences[s + 1] as usize);
        }
        Sheet { text, t, r, sort, number }
    }
}

pub struct Sheet<'t> {
    pub text: &'t [u8],
    pub t: Tokens,
    pub r: Reading,
    pub sort: u8,
    /// Its place among the paragraphs in hand.
    pub number: u32,
}

impl<'t> Sheet<'t> {
    pub fn len(&self) -> usize {
        self.t.len()
    }
    pub fn is_empty(&self) -> bool {
        self.t.is_empty()
    }
    pub fn bytes(&self, i: usize) -> &'t [u8] {
        if i < self.len() { self.t.bytes(self.text, i) } else { b"" }
    }
    /// The key of token `i`, or nothing for a mark and past the end.
    pub fn key<'d>(&self, desk: &'d Desk, i: usize) -> &'d [u8] {
        if i < self.len() { desk.words.key(self.r.row[i] as usize) } else { b"" }
    }
    pub fn one_of(&self, desk: &Desk, i: usize, list: &str) -> bool {
        self.t.is_word(i) && listed(list, self.key(desk, i))
    }
    pub fn is_point(&self, i: usize, mark: u32) -> bool {
        self.point(i) && self.t.point[i] == mark
    }
    pub fn point(&self, i: usize) -> bool {
        i < self.len() && self.t.kind[i] == kind::POINT
    }
    pub fn speech(&self, i: usize) -> bool {
        self.t.has(i, flag::SPEECH)
    }
    /// Past the end there is nothing, and nothing is `OTHER`.
    pub fn tag(&self, i: usize) -> u8 {
        if i < self.r.tag.len() { self.r.tag[i] } else { OTHER }
    }
    pub fn tagged(&self, i: usize, tags: &[u8]) -> bool {
        tags.contains(&self.tag(i))
    }
    /// A capital that the start of the sentence does not explain.
    pub fn is_name(&self, i: usize) -> bool {
        self.t.has(i, flag::CAP) && !self.t.has(i, flag::START)
    }
    pub fn found(&self, desk: &Desk, i: usize) -> Found {
        desk.words.found[self.r.row[i] as usize]
    }
    /// Words between two tokens, marks left out.
    pub fn words(&self, from: usize, to: usize) -> usize {
        let mut n = 0;
        for i in from..to {
            if self.t.kind[i] != kind::POINT {
                n += 1;
            }
        }
        n
    }
    pub fn finding(&self, note: usize, from: usize, to: usize, sure: u8) -> Finding {
        Finding { note, block: self.number, from: self.t.start[from], to: self.t.end[to - 1], sure, ..Finding::default() }
    }
    /// The sentence token `i` is in: its first token, and the one after its last.
    pub fn sentence(&self, i: usize) -> (usize, usize) {
        let s = &self.t.sentences;
        let mut k = 0;
        while k + 2 < s.len() && s[k + 1] as usize <= i {
            k += 1;
        }
        if s.len() < 2 { (0, self.len()) } else { (s[k] as usize, s[k + 1] as usize) }
    }
    pub fn slice(&self, from: usize, to: usize) -> &'t [u8] {
        &self.text[self.t.start[from] as usize..self.t.end[to - 1] as usize]
    }
}

pub fn is_noun(tag: u8) -> bool {
    matches!(tag, NN | NNS | NNP | NNPS)
}
/// A verb with a tense, or one that stands for it.
pub fn is_finite(tag: u8) -> bool {
    matches!(tag, VBD | VBP | VBZ | MD | PRV | NVC)
}
pub fn is_verb(tag: u8) -> bool {
    matches!(tag, VB | VBD | VBG | VBN | VBP | VBZ)
}

/// The first token of the sentence that is not a mark.
pub fn first_word(sheet: &Sheet, from: usize, to: usize) -> usize {
    let mut i = from;
    while i < to && sheet.point(i) {
        i += 1;
    }
    i
}

/// Dress a correction as the words it replaces were dressed.
pub fn like(sheet: &Sheet, from: usize, to: usize, fix: &mut Vec<u8>) {
    let t = &sheet.t;
    let mut capitals = true;
    let mut letters = 0;
    for i in from..to {
        if t.kind[i] == kind::WORD {
            letters += t.end[i] - t.start[i];
            if !t.has(i, flag::CAPS) && !(t.has(i, flag::CAP) && t.end[i] - t.start[i] == 1) {
                capitals = false;
            }
        }
    }
    if capitals && letters > 1 {
        let mut out = Vec::with_capacity(fix.len());
        let mut i = 0;
        while i < fix.len() {
            let (c, n) = decode(fix, i);
            push_char(&mut out, upper(c));
            i += n;
        }
        *fix = out;
    } else if t.has(from, flag::CAP) && (t.has(from, flag::START) || !is_i(sheet.bytes(from))) {
        raise(fix);
    }
    curl(sheet, fix);
}

/// `I` and `I'm` are capitals wherever they stand.
fn is_i(word: &[u8]) -> bool {
    word[0] == b'I' && (word.len() == 1 || word[1] == b'\'' || word[1] == 0xE2)
}

/// Curly apostrophes where the paragraph uses them.
pub fn curl(sheet: &Sheet, fix: &mut Vec<u8>) {
    if !fix.contains(&b'\'') || !uses_curly(sheet.text) {
        return;
    }
    let mut out = Vec::with_capacity(fix.len() + 2);
    for &b in fix.iter() {
        if b == b'\'' {
            out.extend_from_slice("’".as_bytes());
        } else {
            out.push(b);
        }
    }
    *fix = out;
}

pub fn uses_curly(text: &[u8]) -> bool {
    let mut i = 0;
    while i + 2 < text.len() {
        if text[i] == 0xE2 && text[i + 1] == 0x80 && matches!(text[i + 2], 0x98 | 0x99 | 0x9C | 0x9D) {
            return true;
        }
        i += 1;
    }
    // with no quotation mark at all, the typeset form is the better guess
    !text.contains(&b'\'') && !text.contains(&b'"')
}

pub fn small(word: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(word.len());
    let mut i = 0;
    while i < word.len() {
        let (c, n) = decode(word, i);
        push_char(&mut out, if i == 0 { lower(c) } else { c });
        i += n;
    }
    out
}
