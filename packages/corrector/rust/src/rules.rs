//! Patterns: a line of `data/rules.txt`, matched against the words and tags of a
//! sentence.
//!
//! Each rule hangs from its rarest word, so a sentence is only ever tried
//! against the rules it could possibly meet.

use crate::findings::*;
use crate::lexicon::*;
use crate::pack::*;
use crate::sheet::*;
use crate::text::*;
use crate::tokens::*;
use crate::vectors::*;

/// What a step asks of a token.
pub mod ask {
    /// one of a run of words
    pub const WORDS: u32 = 0;
    /// one of some tags
    pub const TAGS: u32 = 1;
    /// a word of a run, with one of some tags
    pub const BOTH: u32 = 2;
    /// this very mark
    pub const POINT: u32 = 3;
    /// any word
    pub const ANY: u32 = 4;
    /// a word near in meaning to a given one
    pub const NEAR: u32 = 5;
    /// one of some tags, but no word of a run
    pub const BUT: u32 = 6;
}

/// Numbers kept for each step: what it asks and how often (one byte each: ask,
/// not, least, most), where its words start, how many, and two halves of a set
/// of tags. For a mark, the second number is the mark; for a word near another,
/// the row of its vector and how near, in thousandths.
pub const STEP: usize = 20;
/// For each rule: note, steps (first, count), the hook step, the span (first,
/// last), flags, fixes (start, count), arguments (start, count).
pub const RULE: usize = 32;

pub mod mark {
    /// only at the start of a sentence
    pub const START: u32 = 1;
    /// only at the end of one
    pub const END: u32 = 2;
    /// not in speech
    pub const QUIET: u32 = 4;
    /// the shown fix is only a thought
    pub const PERHAPS: u32 = 8;
    pub const SURE: u32 = 16;
    /// the words must be in small letters, or start the sentence
    pub const NOT_NAMES: u32 = 32;
}

/// Added to a word that owns something: `tom's`, `dogs'`.
pub const OWNS: u32 = 0x8000_0000;
pub const OWN: u32 = 0x4000_0000;

/// A word as the patterns know it.
fn as_written(f: &Found) -> u32 {
    if f.whole != NONE || f.base == NONE {
        return f.whole;
    }
    match f.ending {
        clitic::S => f.base | OWNS,
        clitic::PLURAL => f.base | OWN,
        _ => NONE,
    }
}

#[derive(Clone, Copy)]
pub struct Rules<'p> {
    rules: &'p [u8],
    steps: &'p [u8],
    words: &'p [u8],
    /// (word, rule), sorted
    hooks: &'p [u8],
    text: &'p [u8],
    vectors: &'p [u8],
}

/// Where each step of a match landed: first token, and one past its last.
pub type Landing = Vec<(u32, u32)>;

struct Rule {
    note: usize,
    first: usize,
    count: usize,
    hook: usize,
    span: (usize, usize),
    flags: u32,
    fixes: (usize, usize),
    args: (usize, usize),
}

impl<'p> Rules<'p> {
    pub fn new(pack: &'p [u8]) -> Self {
        Rules {
            rules: section(pack, b"RULE"),
            steps: section(pack, b"RSTP"),
            words: section(pack, b"RWRD"),
            hooks: section(pack, b"RHOK"),
            text: section(pack, b"RTXT"),
            vectors: section(pack, b"RVEC"),
        }
    }

    pub fn count(&self) -> usize {
        self.rules.len() / RULE
    }

    fn rule(&self, i: usize) -> Rule {
        let at = i * RULE;
        let n = |k: usize| u16_at(self.rules, at + k * 2) as usize;
        Rule {
            note: n(0),
            first: u32_at(self.rules, at + 4) as usize,
            count: n(1),
            hook: n(4),
            span: (n(5), n(6)),
            flags: n(7) as u32,
            fixes: (u32_at(self.rules, at + 16) as usize, u32_at(self.rules, at + 20) as usize),
            args: (u32_at(self.rules, at + 24) as usize, u32_at(self.rules, at + 28) as usize),
        }
    }

    /// Does token `i` answer step `s`?
    fn answers(&self, desk: &Desk, sheet: &Sheet, s: usize, i: usize) -> bool {
        let at = s * STEP;
        let head = u32_at(self.steps, at);
        let (what, not) = (head & 255, head >> 8 & 255 != 0);
        let t = &sheet.t;
        if what == ask::POINT {
            return (t.kind[i] == kind::POINT && t.point[i] == u32_at(self.steps, at + 4)) != not;
        }
        if t.kind[i] == kind::POINT || t.kind[i] == kind::SYMBOL || t.kind[i] == kind::LINK {
            let tag = sheet.r.tag[i] as u32;
            let half = if tag < 32 { u32_at(self.steps, at + 12) } else { u32_at(self.steps, at + 16) };
            return (what == ask::TAGS && t.kind[i] == kind::POINT && half >> (tag & 31) & 1 != 0) != not;
        }
        let mut yes = true;
        if what == ask::NEAR {
            let row = u32_at(self.steps, at + 4) as usize * DIM;
            let mut v = ZERO;
            for k in 0..DIM {
                v[k] = i8_at(self.vectors, row + k);
            }
            yes = alike(&v, desk.words.vector(sheet.r.row[i] as usize)) >= u32_at(self.steps, at + 8) as i32;
        }
        if what == ask::WORDS || what == ask::BOTH || what == ask::BUT {
            let word = as_written(&desk.words.found[sheet.r.row[i] as usize]);
            let from = u32_at(self.steps, at + 4) as usize;
            let count = u32_at(self.steps, at + 8) as usize;
            yes = (word != NONE && holds(self.words, from, count, word)) != (what == ask::BUT);
        }
        if yes && what != ask::WORDS && what != ask::ANY && what != ask::NEAR {
            let tag = sheet.r.tag[i] as u32;
            let half = if tag < 32 { u32_at(self.steps, at + 12) } else { u32_at(self.steps, at + 16) };
            yes = half >> (tag & 31) & 1 != 0;
        }
        yes != not
    }

    /// Match steps `s..end` from token `i`; `land` holds what is already set.
    #[allow(clippy::too_many_arguments)]
    fn follow(&self, desk: &Desk, sheet: &Sheet, s: usize, end: usize, i: usize, to: usize, land: &mut Landing) -> bool {
        if s == end {
            return true;
        }
        let head = u32_at(self.steps, s * STEP);
        let (least, most) = ((head >> 16 & 255) as usize, (head >> 24 & 255) as usize);
        // nothing is not this either
        if i >= to && head >> 8 & 255 != 0 {
            land.push((i as u32, i as u32));
            if self.follow(desk, sheet, s + 1, end, i, to, land) {
                return true;
            }
            land.pop();
            return false;
        }
        let mut n = 0;
        while n < most && i + n < to && self.answers(desk, sheet, s, i + n) {
            n += 1;
        }
        // take as much as we can, then give back
        loop {
            if n < least {
                return false;
            }
            land.push((i as u32, (i + n) as u32));
            if self.follow(desk, sheet, s + 1, end, i + n, to, land) {
                return true;
            }
            land.pop();
            if n == 0 {
                return false;
            }
            n -= 1;
        }
    }

    /// Try one rule with its hook at token `i`.
    fn meet(&self, desk: &Desk, sheet: &Sheet, r: &Rule, from: usize, to: usize, i: usize) -> Option<Landing> {
        // every step before the hook takes exactly one token
        if i < from + r.hook {
            return None;
        }
        let start = i - r.hook;
        if r.flags & mark::START != 0 && start != first_word(sheet, from, to) {
            return None;
        }
        let mut land = Vec::with_capacity(r.count);
        if !self.follow(desk, sheet, r.first, r.first + r.count, start, to, &mut land) {
            return None;
        }
        if r.flags & mark::END != 0 {
            let end = land[r.count - 1].1 as usize;
            if end < to && !(sheet.t.kind[end] == kind::POINT && is_stop(sheet.t.point[end])) {
                return None;
            }
        }
        Some(land)
    }

    pub fn run(&self, desk: &Desk, sheet: &Sheet, from: usize, to: usize, out: &mut Vec<Finding>) {
        for i in from..to {
            let row = sheet.r.row[i] as usize;
            if row < crate::words::FIRST_WORD {
                continue;
            }
            let word = as_written(&desk.words.found[row]);
            if word == NONE {
                continue;
            }
            let hook = search(self.hooks, 8, word);
            if hook == NONE {
                continue;
            }
            let mut at = hook as usize * 8;
            while at < self.hooks.len() && u32_at(self.hooks, at) == word {
                let r = self.rule(u32_at(self.hooks, at + 4) as usize);
                at += 8;
                let Some(land) = self.meet(desk, sheet, &r, from, to, i) else { continue };
                self.tell(desk, sheet, &r, &land, out);
            }
        }
    }

    /// Is one of the words asked for part of a name here? The Don't Quit Podcast; an IT meeting.
    fn in_name(&self, desk: &Desk, sheet: &Sheet, r: &Rule, land: &Landing) -> bool {
        let (from, to) = sheet.sentence(land[0].0 as usize);
        let (mut words, mut raised, mut capitals) = (0, 0, 0);
        for i in from..to {
            if sheet.t.is_word(i) {
                words += 1;
                raised += sheet.t.has(i, flag::CAP) as usize;
                capitals += (sheet.t.has(i, flag::CAPS) && sheet.t.end[i] - sheet.t.start[i] > 1) as usize;
            }
        }
        // a heading, or somebody shouting
        if raised * 2 > words {
            return false;
        }
        for k in 0..r.count {
            let head = u32_at(self.steps, (r.first + k) * STEP);
            if !matches!(head & 255, ask::WORDS | ask::BOTH) || head >> 8 & 255 != 0 {
                continue;
            }
            for i in land[k].0 as usize..land[k].1 as usize {
                if !sheet.t.is_word(i) || !sheet.t.has(i, flag::CAP) {
                    continue;
                }
                let key = sheet.key(desk, i);
                if sheet.t.has(i, flag::CAPS) && key.len() > 1 {
                    if capitals < 3 && !desk.book.lexicon.is(sheet.found(desk, i).base, kinds::SHORT) || sheet.t.end[i] - sheet.t.start[i] == 2 {
                        return true;
                    }
                } else if !sheet.t.has(i, flag::START) && key[0] != b'i' && !desk.book.lexicon.is(sheet.found(desk, i).base, kinds::NAME) {
                    return true;
                }
            }
        }
        false
    }

    fn tell(&self, desk: &Desk, sheet: &Sheet, r: &Rule, land: &Landing, out: &mut Vec<Finding>) {
        let (a, b) = (land[r.span.0].0 as usize, land[r.span.1].1 as usize);
        if a >= b {
            return;
        }
        let speech = sheet.t.has(a, flag::SPEECH);
        if speech && r.flags & mark::QUIET != 0 {
            return;
        }
        if self.in_name(desk, sheet, r, land) {
            return;
        }
        if r.flags & mark::NOT_NAMES != 0 {
            for i in a..b {
                if named(desk, sheet, i) {
                    return;
                }
            }
        }
        let mut f = Finding {
            note: r.note,
            from: sheet.t.start[a],
            to: sheet.t.end[b - 1],
            sure: if r.flags & mark::SURE != 0 { SURE } else if r.flags & mark::PERHAPS != 0 { PERHAPS } else { LIKELY },
            ..Finding::default()
        };
        let mut at = r.fixes.0;
        for _ in 0..r.fixes.1 {
            let mut fix = Vec::new();
            if self.write(desk, sheet, at, land, &mut fix) {
                like(sheet, a, b, &mut fix);
                if fix != sheet.text[f.from as usize..f.to as usize] {
                    f.fixes.push(fix);
                }
            }
            at += 1 + self.text[at] as usize;
        }
        if r.fixes.1 > 0 && f.fixes.is_empty() {
            return;
        }
        at = r.args.0;
        for _ in 0..r.args.1 {
            let mut arg = Vec::new();
            if !self.write(desk, sheet, at, land, &mut arg) {
                return;
            }
            f.args.push(arg);
            at += 1 + self.text[at] as usize;
        }
        // {0} is what was written and {1} the first fix, unless the rule says.
        if r.args.1 == 0 {
            f.args.push(sheet.text[f.from as usize..f.to as usize].to_vec());
            f.args.push(f.fixes.first().cloned().unwrap_or_default());
        }
        key_of(&sheet.text[f.from as usize..f.to as usize], &mut f.group);
        // written for one another: say what each is for
        if f.note == note::SLIP && b == a + 1 && f.fixes.len() == 1 && sheet.t.is_word(a) {
            let mut meant = Vec::new();
            key_of(&f.fixes[0], &mut meant);
            let why = crate::slips::told_apart(desk, sheet.found(desk, a).whole, desk.book.lexicon.find(&meant));
            if !why.is_empty() {
                f.note = note::CONFUSED;
                f.args.push(why.to_vec());
            }
        }
        opening(sheet, a, b, &mut f);
        out.push(f);
    }

    /// Write a template: bytes as they are; 1 and a step for the words that
    /// step took; 2, a step and a form for the word in that form. False when a
    /// form is not known.
    fn write(&self, desk: &Desk, sheet: &Sheet, at: usize, land: &Landing, out: &mut Vec<u8>) -> bool {
        let size = self.text[at] as usize;
        let t = &self.text[at + 1..at + 1 + size];
        let mut i = 0;
        while i < t.len() {
            match t[i] {
                1 => {
                    let (a, b) = land[t[i + 1] as usize];
                    if a == b {
                        // nothing there: drop the space that would have led to it
                        if out.last() == Some(&b' ') {
                            out.pop();
                        }
                    } else {
                        out.extend_from_slice(&sheet.text[sheet.t.start[a as usize] as usize..sheet.t.end[b as usize - 1] as usize]);
                    }
                    i += 2;
                }
                2 => {
                    let (a, b) = land[t[i + 1] as usize];
                    if a == b {
                        return false;
                    }
                    let found = desk.words.found[sheet.r.row[a as usize] as usize];
                    let word = inflect(desk, found.base, t[i + 2]);
                    if word == NONE {
                        return false;
                    }
                    let mut s = Vec::new();
                    desk.book.lexicon.show(word, &mut s);
                    out.extend_from_slice(&s);
                    i += 3;
                }
                b => {
                    out.push(b);
                    i += 1;
                }
            }
        }
        true
    }
}

/// A capital that says this is a name, not the word itself.
pub fn named(desk: &Desk, sheet: &Sheet, i: usize) -> bool {
    if !sheet.t.has(i, flag::CAP) || sheet.t.has(i, flag::START | flag::CAPS) {
        return false;
    }
    let key = sheet.key(desk, i);
    key != b"i" && !key.starts_with(b"i'")
}

/// When the first words of a sentence are taken out, the next takes a capital.
pub fn opening(sheet: &Sheet, from: usize, to: usize, f: &mut Finding) {
    if f.fixes.len() != 1 || !f.fixes[0].is_empty() || !sheet.t.has(from, flag::CAP | flag::START) || to >= sheet.len() || !sheet.t.is_word(to) {
        return;
    }
    if !sheet.t.has(from, flag::START) {
        return;
    }
    f.to = sheet.t.end[to];
    let mut fix = sheet.bytes(to).to_vec();
    raise(&mut fix);
    f.fixes[0] = fix;
}

fn holds(list: &[u8], from: usize, count: usize, word: u32) -> bool {
    let (mut low, mut high) = (from, from + count);
    while low < high {
        let mid = (low + high) / 2;
        if u32_at(list, mid * 4) < word {
            low = mid + 1;
        } else {
            high = mid;
        }
    }
    low < from + count && u32_at(list, low * 4) == word
}

/// Forms a template can ask for: 0 to 4 as `lexicon::form`, then one, many,
/// more, most, and the word that says how.
pub fn inflect(desk: &Desk, word: u32, form: u8) -> u32 {
    let lexicon = &desk.book.lexicon;
    if word == NONE {
        return NONE;
    }
    match form {
        0..=4 => {
            let plain = if lexicon.is_verb(word) { word } else { lexicon.plain(word) };
            lexicon.verb(plain, form as usize, desk.dialect)
        }
        5 => {
            let one = lexicon.singular(word);
            if one != NONE { one } else { word }
        }
        6 => lexicon.plural(word),
        7 => lexicon.compared(word, 1),
        8 => lexicon.compared(word, 2),
        9 => {
            let mut key = Vec::new();
            lexicon.words.word(word, &mut key);
            manner(&mut key);
            lexicon.find(&key)
        }
        _ => NONE,
    }
}

/// happy, happily; gentle, gently; tragic, tragically
pub fn manner(key: &mut Vec<u8>) {
    let n = key.len();
    if key.ends_with(b"ly") {
        return;
    }
    if key.ends_with(b"y") && n > 3 {
        key[n - 1] = b'i';
    } else if key.ends_with(b"le") {
        key.truncate(n - 2);
    } else if key.ends_with(b"ic") {
        key.extend_from_slice(b"al");
    }
    key.extend_from_slice(b"ly");
}
