//! From bytes to words, points and sentences.

use crate::text::*;

pub mod kind {
    /// Letters, with any apostrophes inside them.
    pub const WORD: u8 = 1;
    /// Digits, with an ordinal, unit or plural ending if there is one.
    pub const NUMBER: u8 = 2;
    /// A punctuation mark, or a run of the same one.
    pub const POINT: u8 = 3;
    /// Letters and digits together: a part number, a formula.
    pub const MIXED: u8 = 4;
    /// An address, a handle or a tag.
    pub const LINK: u8 = 5;
    pub const SYMBOL: u8 = 6;
    /// A word in another script.
    pub const FOREIGN: u8 = 7;
}

/// What stood before a token.
pub mod gap {
    pub const NONE: u8 = 0;
    pub const SPACE: u8 = 1;
    pub const SPACES: u8 = 2;
    pub const BREAK: u8 = 3;
    pub const OTHER: u8 = 4;
}

pub mod flag {
    pub const CAP: u16 = 1;
    /// Every letter is a capital, and there are at least two.
    pub const CAPS: u16 = 2;
    /// A capital after a small letter.
    pub const INNER: u16 = 4;
    /// Between speech marks.
    pub const SPEECH: u16 = 8;
    /// The first word of its sentence.
    pub const START: u16 = 16;
    pub const OPENS: u16 = 32;
    pub const CLOSES: u16 = 64;
    /// The word ends in an apostrophe: dogs', runnin'.
    pub const TAIL: u16 = 128;
    /// An abbreviation written with its own full stops: U.S., e.g.
    pub const DOTTED: u16 = 256;
}

#[derive(Default, Clone)]
pub struct Tokens {
    pub start: Vec<u32>,
    pub end: Vec<u32>,
    pub kind: Vec<u8>,
    pub gap: Vec<u8>,
    pub flags: Vec<u16>,
    /// The mark itself, for a point; 0 otherwise.
    pub point: Vec<u32>,
    /// Where each sentence begins, as a token, with one past the last at the end.
    pub sentences: Vec<u32>,
}

impl Tokens {
    pub fn len(&self) -> usize {
        self.start.len()
    }
    pub fn is_empty(&self) -> bool {
        self.start.is_empty()
    }
    pub fn bytes<'t>(&self, text: &'t [u8], i: usize) -> &'t [u8] {
        &text[self.start[i] as usize..self.end[i] as usize]
    }
    pub fn has(&self, i: usize, flag: u16) -> bool {
        i < self.flags.len() && self.flags[i] & flag != 0
    }
    pub fn is_word(&self, i: usize) -> bool {
        i < self.kind.len() && self.kind[i] == kind::WORD
    }
    fn push(&mut self, start: usize, end: usize, kind: u8, gap: u8, flags: u16, point: u32) {
        self.start.push(start as u32);
        self.end.push(end as u32);
        self.kind.push(kind);
        self.gap.push(gap);
        self.flags.push(flags);
        self.point.push(point);
    }
}

/// Small word sets are one string with a space round every word.
pub fn listed(list: &str, word: &[u8]) -> bool {
    let list = list.as_bytes();
    let n = word.len();
    if n == 0 || list.len() < n + 2 {
        return false;
    }
    let mut i = 0;
    while i + n + 1 < list.len() {
        if list[i] == b' ' && list[i + n + 1] == b' ' && &list[i + 1..i + 1 + n] == word {
            return true;
        }
        i += 1;
    }
    false
}

/// Words that open with an apostrophe because something was dropped.
const ELISIONS: &str = " 'em 'tis 'twas 'twere 'twill 'twould 'til 'till 'cause 'cos 'cuz 'bout 'round 'neath 'n 'im 'er 'ere 'e 'is 'ow 'appen 'nuff 'sup 'kay 'gainst 'fraid 'less 'specially 'tude 'mong 'pon ";
/// Endings a number can carry and still be a number.
const NUMBER_ENDS: &str = " st nd rd th s 's am pm k m bn kg g mg km cm mm ft in lb lbs oz mph kph px pt em x d c f gb mb kb tb hz khz mhz ghz w kw v a mm² ";
/// Never the end of a sentence, however capital the next word.
const TITLES: &str = " mr mrs ms mx dr prof st sir sgt capt col gen lt cmdr adm maj cpl pte rev fr hon gov sen rep pres supt insp det messrs mme mlle vs v cf fig figs no nos vol vols pp ch sec eds ed trans ca approx dept univ mt ft ave blvd rd e.g i.e viz al ";
/// The end of a sentence only when a capital follows.
const CLIPPED: &str = " etc inc ltd co corp llc plc jr sr esq a.m p.m u.s u.k u.n u.s.a d.c b.c a.d jan feb mar apr jun jul aug sep sept oct nov dec mon tue tues wed thu thur thurs fri sat sun min max est ph.d m.d b.a m.a p.s ";
/// A word shortened with a full stop, whatever follows it.
pub fn is_clipped(key: &[u8]) -> bool {
    listed(TITLES, key) || listed(CLIPPED, key)
}
const DOMAINS: &str = " com org net edu gov io co uk ai app dev info biz me tv us ca au eu de fr nz ie ";
/// Verbs that carry speech, as a story uses them.
pub const SPEECH_VERBS: &str = " said says say asked asks ask replied replies answered answers added adds whispered whispers murmured murmurs muttered mutters shouted shouts yelled yells cried cries called calls snapped snaps sighed sighs laughed laughs told tells screamed screams hissed hisses growled growls mumbled mumbles stammered stammers continued continues began begins agreed agrees insisted insists demanded demands repeated repeats suggested suggests admitted admits announced announces declared declares explained explains exclaimed exclaims interrupted interrupts interjected objected objects offered offers ordered orders pleaded pleads protested protests remarked remarks responded responds roared roars wondered wonders warned warns wrote writes observed observes concluded concludes conceded breathed breathes grunted grunts groaned groans barked barks begged begs croaked gasped gasps moaned moans purred quipped retorted sneered sobbed spat teased thought thinks urged vowed wailed whimpered whined ";

fn ends_link(c: u32) -> bool {
    matches!(
        c,
        0x2E | 0x2C | 0x3B | 0x3A | 0x21 | 0x3F | 0x29 | 0x5D | 0x7D | 0x22 | 0x27 | 0x2019 | 0x201D | 0x2026 | 0x2A
    )
}

/// Where the address starting at `i` ends, if one starts there.
fn link_at(text: &[u8], i: usize) -> Option<usize> {
    let first = text[i];
    let mut end = i;
    let (mut at, mut slash, mut dot) = (0, false, 0);
    while end < text.len() {
        let (c, n) = decode(text, end);
        if is_space(c) || c == 0x2014 || c == 0x2013 {
            break;
        }
        match c {
            0x40 => at = end,
            0x2F if end > i && text[end - 1] == b'/' && end - i > 2 && text[end - 2] == b':' => slash = true,
            0x2E => dot = end,
            _ => {}
        }
        end += n;
    }
    while end > i {
        let c = decode_before(text, end);
        if !ends_link(c) {
            break;
        }
        end -= if c < 0x80 { 1 } else { 3 };
    }
    if end <= i + 1 {
        return None;
    }
    let run = &text[i..end];
    if slash || run.starts_with(b"www.") {
        return Some(end);
    }
    if first == b'@' || first == b'#' {
        let (c, _) = decode(text, i + 1);
        return if is_latin(c) { Some(end) } else { None };
    }
    if at > i && dot > at && end > dot + 1 {
        return Some(end);
    }
    // word.tld, with nothing after it but a path
    let mut j = i;
    let mut last = 0;
    while j < end && text[j] != b'/' {
        if text[j] == b'.' {
            last = j;
        }
        j += 1;
    }
    if last > i + 1 && j > last + 1 {
        let name = &text[i..last];
        let clean = name.iter().all(|b| b.is_ascii_alphanumeric() || *b == b'-' || *b == b'.');
        if clean && text[last + 1..j].iter().all(u8::is_ascii_lowercase) && listed(DOMAINS, &text[last + 1..j]) {
            return Some(end);
        }
    }
    None
}

/// The end of an elided word that opens with the apostrophe at `i`.
fn elision_at(text: &[u8], i: usize, after: usize) -> Option<usize> {
    let mut j = after;
    let mut key = vec![b'\''];
    while j < text.len() {
        let (c, n) = decode(text, j);
        if !is_latin(c) {
            break;
        }
        push_char(&mut key, lower(c));
        j += n;
        if key.len() > 12 {
            return None;
        }
    }
    let _ = i;
    if listed(ELISIONS, &key) { Some(j) } else { None }
}

/// '90s, '68
fn short_year_at(text: &[u8], after: usize) -> Option<usize> {
    let two = text.get(after..after + 2)?;
    if !two[0].is_ascii_digit() || !two[1].is_ascii_digit() {
        return None;
    }
    let mut j = after + 2;
    if text.get(j) == Some(&b's') {
        j += 1;
    }
    match text.get(j) {
        Some(b) if b.is_ascii_alphanumeric() => None,
        _ => Some(j),
    }
}

/// U.S., e.g., J.R.R. — single letters, each with its own stop.
fn dotted_at(text: &[u8], i: usize) -> Option<usize> {
    let mut j = i;
    let mut letters = 0;
    while j + 1 < text.len() && text[j].is_ascii_alphabetic() && text[j + 1] == b'.' {
        letters += 1;
        j += 2;
    }
    if letters >= 2 {
        if j < text.len() && text[j].is_ascii_alphabetic() && !text.get(j + 1).is_some_and(u8::is_ascii_alphabetic) {
            j += 1;
        } else if j < text.len() && text[j].is_ascii_alphabetic() {
            return None;
        }
        return Some(j);
    }
    None
}

fn word_flags(text: &[u8], start: usize, end: usize) -> u16 {
    let mut i = start;
    let (mut letters, mut capitals, mut small_seen, mut inner, mut first) = (0, 0, false, false, false);
    while i < end {
        let (c, n) = decode(text, i);
        i += n;
        if !is_letter(c) {
            continue;
        }
        letters += 1;
        if is_upper(c) {
            capitals += 1;
            if letters == 1 {
                first = true;
            }
            if small_seen {
                inner = true;
            }
        } else {
            small_seen = true;
        }
    }
    let mut flags = 0;
    if first {
        flags |= flag::CAP;
    }
    if capitals >= 2 && capitals == letters {
        flags |= flag::CAPS;
    } else if inner {
        flags |= flag::INNER;
    }
    flags
}

/// Marks that belong together when repeated.
fn runs(c: u32) -> bool {
    matches!(c, 0x2E | 0x2D | 0x21 | 0x3F | 0x2A | 0x5F | 0x3D | 0x7E | 0xB7)
}

fn is_point(c: u32) -> bool {
    (0x21..=0x2F).contains(&c)
        || (0x3A..=0x40).contains(&c)
        || (0x5B..=0x60).contains(&c)
        || (0x7B..=0x7E).contains(&c)
        || (0x2010..=0x2027).contains(&c)
        || (0x2030..=0x205E).contains(&c)
        || matches!(c, 0xA1 | 0xA3 | 0xA5 | 0xA7 | 0xAB | 0xB0 | 0xB6 | 0xB7 | 0xBB | 0xBF | 0x20AC)
}

pub fn is_dash(c: u32) -> bool {
    matches!(c, 0x2012..=0x2015)
}
pub fn is_closing_bracket(c: u32) -> bool {
    matches!(c, 0x29 | 0x5D | 0x7D)
}
pub fn is_opening_bracket(c: u32) -> bool {
    matches!(c, 0x28 | 0x5B | 0x7B)
}
fn is_double_quote(c: u32) -> bool {
    matches!(c, 0x22 | 0x201C | 0x201D | 0x201E | 0xAB | 0xBB)
}
/// A mark that can end a sentence.
pub fn is_stop(c: u32) -> bool {
    matches!(c, 0x2E | 0x21 | 0x3F | 0x2026)
}

pub fn tokenize(text: &[u8]) -> Tokens {
    let mut t = Tokens::default();
    let mut i = 0;
    let mut before = gap::NONE;
    while i < text.len() {
        let (c, n) = decode(text, i);
        if is_space(c) {
            before = match (c, before) {
                (0x0A | 0x0D | 0x0B | 0x0C, _) | (_, gap::BREAK) => gap::BREAK,
                (0x20, gap::NONE) => gap::SPACE,
                (0x20, gap::SPACE | gap::SPACES) => gap::SPACES,
                (_, _) => gap::OTHER,
            };
            i += n;
            continue;
        }
        let start = i;
        if is_letter(c) || is_digit(c) || c == 0x40 || c == 0x23 {
            if let Some(end) = link_at(text, i) {
                t.push(start, end, kind::LINK, before, 0, 0);
                i = end;
                before = gap::NONE;
                continue;
            }
        }
        if c < 0x80 && is_letter(c) {
            if let Some(end) = dotted_at(text, i) {
                t.push(start, end, kind::WORD, before, word_flags(text, start, end) | flag::DOTTED, 0);
                i = end;
                before = gap::NONE;
                continue;
            }
        }
        if is_apostrophe(c) {
            if let Some(end) = short_year_at(text, i + n) {
                t.push(start, end, kind::NUMBER, before, 0, 0);
                i = end;
                before = gap::NONE;
                continue;
            }
            if let Some(end) = elision_at(text, i, i + n) {
                t.push(start, end, kind::WORD, before, word_flags(text, start, end), 0);
                i = end;
                before = gap::NONE;
                continue;
            }
        }
        if is_letter(c) || is_digit(c) {
            let (mut letters, mut digits, mut foreign) = (false, false, false);
            let mut j = i;
            let mut previous = 0;
            let mut tail = 0;
            while j < text.len() {
                let (c, n) = decode(text, j);
                let next = if j + n < text.len() { decode(text, j + n).0 } else { 0 };
                if is_letter(c) {
                    if digits && !letters {
                        tail = j;
                    }
                    letters = true;
                    foreign |= is_foreign(c);
                } else if is_digit(c) {
                    digits = true;
                } else if c == 0xAD {
                    // a soft hyphen is part of the word it breaks
                } else if is_apostrophe(c) && (is_letter(previous) || is_digit(previous)) && is_letter(next) {
                    if digits && !letters {
                        tail = j;
                    }
                } else if (c == 0x2E || c == 0x2C) && is_digit(previous) && is_digit(next) && !letters {
                } else {
                    break;
                }
                previous = c;
                j += n;
            }
            let what = if foreign {
                kind::FOREIGN
            } else if !digits {
                kind::WORD
            } else if !letters {
                kind::NUMBER
            } else {
                let mut key = Vec::new();
                key_of(&text[tail..j], &mut key);
                if tail > start && listed(NUMBER_ENDS, &key) { kind::NUMBER } else { kind::MIXED }
            };
            t.push(start, j, what, before, word_flags(text, start, j), 0);
            i = j;
            before = gap::NONE;
            continue;
        }
        let mut end = i + n;
        if runs(c) {
            while end < text.len() && decode(text, end) == (c, n) {
                end += n;
            }
        }
        if is_point(c) {
            t.push(start, end, kind::POINT, before, 0, c);
        } else {
            t.push(start, end, kind::SYMBOL, before, 0, 0);
        }
        i = end;
        before = gap::NONE;
    }
    pair_quotes(text, &mut t);
    find_sentences(text, &mut t);
    t
}

/// Decide what every quotation mark is: opening, closing, or an apostrophe that
/// belongs to the word before it.
fn pair_quotes(text: &[u8], t: &mut Tokens) {
    let n = t.len();
    let mut keep = vec![true; n];
    let glued = |t: &Tokens, i: usize| i < n && t.gap[i] == gap::NONE;
    // (token, single?) of each open mark
    let mut open: Vec<(usize, bool)> = Vec::new();
    let mut spans: Vec<(usize, usize)> = Vec::new();
    for i in 0..n {
        if t.kind[i] != kind::POINT {
            continue;
        }
        let c = t.point[i];
        let single = is_apostrophe(c);
        if !single && !is_double_quote(c) {
            continue;
        }
        let from_left = i == 0
            || t.gap[i] != gap::NONE
            || is_opening_bracket(t.point[i - 1])
            || is_dash(t.point[i - 1])
            || t.has(i - 1, flag::OPENS);
        let to_right = glued(t, i + 1);
        let top = open.last().copied();
        let opens = match c {
            0x201C | 0x201E | 0xAB | 0x2018 => true,
            0x201D | 0xBB => false,
            0x2019 | 0x2BC => false,
            _ => from_left && to_right && !(top.is_some_and(|(_, s)| s == single) && !single && i > 0 && t.gap[i] == gap::NONE),
        };
        if opens {
            t.flags[i] |= flag::OPENS;
            open.push((i, single));
            continue;
        }
        if single {
            let word_before = i > 0 && t.gap[i] == gap::NONE && t.kind[i - 1] == kind::WORD;
            let depth = open.iter().rposition(|&(_, s)| s);
            let last = if i > 0 { text[t.end[i - 1] as usize - 1].to_ascii_lowercase() } else { 0 };
            // dogs' and runnin' keep their apostrophe unless the speech ends here
            let owns = word_before && (last == b's' || last == b'z' || last == b'n' || last == b'x' || last == b'o' || last == b'd');
            let closes = depth.is_some() && !(owns && i + 1 < n && t.gap[i + 1] != gap::NONE && t.kind[i + 1] == kind::WORD && closes_later(t, i + 1));
            if !closes {
                if word_before {
                    keep[i] = false;
                    t.end[i - 1] = t.end[i];
                    t.flags[i - 1] |= flag::TAIL;
                }
                continue;
            }
            let at = depth.unwrap();
            spans.push((open[at].0, i));
            open.truncate(at);
        } else if let Some(at) = open.iter().rposition(|&(_, s)| !s) {
            spans.push((open[at].0, i));
            open.truncate(at);
        }
        t.flags[i] |= flag::CLOSES;
    }
    // Speech that runs on into the next paragraph is left open on purpose.
    if let Some(&(at, _)) = open.first() {
        spans.push((at, n));
    }
    for (from, to) in spans {
        let words = (from + 1..to).filter(|&i| t.kind[i] == kind::WORD).count();
        let pointed = to > from + 1 && to < n && t.kind[to - 1] == kind::POINT;
        if words >= 3 || pointed || to == n {
            for i in from + 1..to {
                t.flags[i] |= flag::SPEECH;
            }
        }
    }
    if keep.iter().all(|&k| k) {
        return;
    }
    let mut k = 0;
    for i in 0..n {
        if keep[i] {
            t.start[k] = t.start[i];
            t.end[k] = t.end[i];
            t.kind[k] = t.kind[i];
            t.gap[k] = t.gap[i];
            t.flags[k] = t.flags[i];
            t.point[k] = t.point[i];
            k += 1;
        }
    }
    t.start.truncate(k);
    t.end.truncate(k);
    t.kind.truncate(k);
    t.gap.truncate(k);
    t.flags.truncate(k);
    t.point.truncate(k);
}

/// Is there a surer closing mark further on, before another speech opens?
fn closes_later(t: &Tokens, from: usize) -> bool {
    for i in from..t.len() {
        if t.kind[i] != kind::POINT || !is_apostrophe(t.point[i]) {
            continue;
        }
        if t.point[i] == 0x2018 {
            return false;
        }
        if t.gap[i] == gap::NONE && i > 0 && t.kind[i - 1] == kind::POINT {
            return true;
        }
    }
    false
}

fn find_sentences(text: &[u8], t: &mut Tokens) {
    let n = t.len();
    let mut starts = vec![0u32];
    let mut key = Vec::new();
    let mut i = 0;
    while i < n {
        let dotted_end = t.has(i, flag::DOTTED) && text[t.end[i] as usize - 1] == b'.';
        let stop = t.kind[i] == kind::POINT && is_stop(t.point[i]);
        if !stop && !dotted_end {
            i += 1;
            continue;
        }
        // Take everything that closes along with the stop.
        let mut j = i + 1;
        let mut quoted = false;
        while j < n
            && t.gap[j] == gap::NONE
            && t.kind[j] == kind::POINT
            && (is_stop(t.point[j]) || is_closing_bracket(t.point[j]) || t.has(j, flag::CLOSES))
        {
            quoted |= t.has(j, flag::CLOSES);
            j += 1;
        }
        if j >= n {
            break;
        }
        let small = t.kind[j] == kind::WORD && t.flags[j] & flag::CAP == 0;
        let glued = t.gap[j] == gap::NONE;
        let mut ends = !small;
        if glued {
            // "word.Next" is a slip, "3.5" and "file.txt" are not.
            ends = !small && t.kind[j] == kind::WORD && i > 0 && t.is_word(i - 1) && t.end[i - 1] - t.start[i - 1] > 1 && !dotted_end;
        }
        let single = stop && t.point[i] == 0x2E && t.end[i] - t.start[i] == 1;
        if ends && (single || dotted_end) && j == i + 1 {
            let at = if dotted_end { i } else { i.wrapping_sub(1) };
            if at < n && t.kind[at] == kind::WORD && (dotted_end || t.gap[i] == gap::NONE) {
                let mut word = t.bytes(text, at);
                if dotted_end {
                    word = &word[..word.len() - 1];
                }
                key_of(word, &mut key);
                let initial = key.len() == 1 && t.has(at, flag::CAP) && key[0] != b'i';
                if listed(TITLES, &key) || initial {
                    ends = false;
                } else if dotted_end && !listed(CLIPPED, &key) {
                    ends = false;
                }
            }
        }
        if ends && quoted && !glued && t.kind[j] == kind::WORD {
            // “Stop!” Mara said.
            for k in j..n.min(j + 3) {
                if t.kind[k] != kind::WORD {
                    break;
                }
                key_of(t.bytes(text, k), &mut key);
                if listed(SPEECH_VERBS, &key) {
                    ends = false;
                    break;
                }
            }
            // A full stop before the name is the slip worth finding, so the
            // sentence still ends there.
            if stop && t.point[i] == 0x2E && t.end[i] - t.start[i] == 1 {
                ends = true;
            }
        }
        if ends {
            starts.push(j as u32);
        }
        i = j;
    }
    starts.push(n as u32);
    starts.dedup();
    if n == 0 {
        starts.clear();
        starts.push(0);
    }
    for w in 0..starts.len().saturating_sub(1) {
        for i in starts[w] as usize..starts[w + 1] as usize {
            if t.kind[i] == kind::WORD || t.kind[i] == kind::MIXED || t.kind[i] == kind::NUMBER || t.kind[i] == kind::FOREIGN {
                t.flags[i] |= flag::START;
                break;
            }
        }
    }
    t.sentences = starts;
}

#[cfg(test)]
mod tests {
    use super::*;

    fn words(text: &str) -> Vec<&str> {
        let t = tokenize(text.as_bytes());
        (0..t.len()).map(|i| &text[t.start[i] as usize..t.end[i] as usize]).collect()
    }
    fn sentences(text: &str) -> Vec<&str> {
        let t = tokenize(text.as_bytes());
        t.sentences
            .windows(2)
            .map(|w| &text[t.start[w[0] as usize] as usize..t.end[w[1] as usize - 1] as usize])
            .collect()
    }
    fn speech(text: &str) -> Vec<&str> {
        let t = tokenize(text.as_bytes());
        (0..t.len()).filter(|&i| t.has(i, flag::SPEECH) && t.is_word(i)).map(|i| &text[t.start[i] as usize..t.end[i] as usize]).collect()
    }

    #[test]
    fn words_keep_their_apostrophes() {
        assert_eq!(words("I don’t know, it's Tom's."), ["I", "don’t", "know", ",", "it's", "Tom's", "."]);
        assert_eq!(words("the dogs' bowls"), ["the", "dogs'", "bowls"]);
        assert_eq!(words("he was runnin’ late"), ["he", "was", "runnin’", "late"]);
        assert_eq!(words("’Twas the ’90s, get ’em"), ["’Twas", "the", "’90s", ",", "get", "’em"]);
        assert_eq!(words("‘The dogs’ bowls are here,’ he said."), ["‘", "The", "dogs’", "bowls", "are", "here", ",", "’", "he", "said", "."]);
    }

    #[test]
    fn numbers_links_and_codes() {
        assert_eq!(words("On 1,000.50 days, the 21st at 10am"), ["On", "1,000.50", "days", ",", "the", "21st", "at", "10am"]);
        let t = tokenize("Write to a.b@c.org or see https://x.io/a?b=1. B2B, twyne.app".as_bytes());
        let links: Vec<u8> = t.kind.iter().copied().filter(|&k| k == kind::LINK).collect();
        assert_eq!(links.len(), 3);
        assert_eq!(t.kind.iter().filter(|&&k| k == kind::MIXED).count(), 1);
        assert_eq!(words("wait... no -- yes?!"), ["wait", "...", "no", "--", "yes", "?", "!"]);
        assert_eq!(words("well-known"), ["well", "-", "known"]);
    }

    #[test]
    fn sentences_end_where_a_reader_ends_them() {
        assert_eq!(sentences("Mr. Vane left. He was late."), ["Mr. Vane left.", "He was late."]);
        assert_eq!(sentences("“Stop!” she said. “Now.”"), ["“Stop!” she said.", "“Now.”"]);
        assert_eq!(sentences("“Stop!” Mara said."), ["“Stop!” Mara said."]);
        assert_eq!(sentences("It was 3.5 miles... or more. J. R. Smith knew."), ["It was 3.5 miles... or more.", "J. R. Smith knew."]);
        assert_eq!(sentences("In the U.S. army. In the U.S. He left."), ["In the U.S. army.", "In the U.S.", "He left."]);
        assert_eq!(sentences("e.g. apples, etc. are fine. (Yes.) Really?"), ["e.g. apples, etc. are fine.", "(Yes.)", "Really?"]);
        assert_eq!(sentences(""), Vec::<&str>::new());
        assert_eq!(sentences("No end"), ["No end"]);
    }

    #[test]
    fn speech_is_what_somebody_says() {
        assert_eq!(speech("“Come in now,” he said."), ["Come", "in", "now"]);
        assert_eq!(speech("\"Come in now,\" he said, \"or not at all.\""), ["Come", "in", "now", "or", "not", "at", "all"]);
        assert_eq!(speech("‘It isn’t the dogs’ fault,’ he said."), ["It", "isn’t", "the", "dogs’", "fault"]);
        assert_eq!(speech("the so-called “expert” left"), Vec::<&str>::new());
        assert_eq!(speech("“He went on and on"), ["He", "went", "on", "and", "on"]);
    }

    #[test]
    fn capitals() {
        let t = tokenize(b"NASA sent iPhone and Mara");
        assert!(t.has(0, flag::CAPS) && t.has(0, flag::START));
        assert!(t.has(2, flag::INNER) && !t.has(2, flag::CAP));
        assert!(t.has(4, flag::CAP) && !t.has(4, flag::CAPS));
    }
}
