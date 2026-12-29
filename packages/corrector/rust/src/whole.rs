//! The whole piece, read from what each paragraph left behind.
//!
//! A paragraph is read once and leaves a digest: its sentences, and the few
//! facts about it that only matter next to the others. The piece is judged from
//! the digests, so changing one paragraph means reading one paragraph.
//!
//! A digest is a head of eight numbers, then 20 bytes for each sentence, then 16
//! for each fact, then the words the facts name.

use crate::check::sort_by;
use crate::findings::*;
use crate::grammar::{is_form, show, usual, word};
use crate::lexicon::*;
use crate::pack::*;
use crate::scales::*;
use crate::sheet::*;
use crate::spell::log;
use crate::style::carries;
use crate::tags::*;
use crate::text::*;
use crate::tokens::*;

pub mod fact {
    /// A word that carries meaning: its plain form, and the form it has here.
    pub const WORD: u8 = 1;
    /// A name: the hash of its key.
    pub const NAME: u8 = 2;
    /// A quotation mark, or with the value 1 an apostrophe: 0 straight, 1 curly.
    pub const QUOTE: u8 = 3;
    /// A dash, by the way it is set.
    pub const DASH: u8 = 4;
    /// well-being: the hash of its letters, and the word as it is written.
    pub const JOINED: u8 = 5;
    /// well being: the same hash; the second number is where the first word ends.
    pub const APART: u8 = 6;
    /// A word with more than one right spelling: the family, and the one used.
    pub const SPELLING: u8 = 7;
    /// Speech that nothing closes.
    pub const UNCLOSED: u8 = 8;
}

const HEAD: usize = 32;
const SENTENCE: usize = 20;
const FACT: usize = 16;

/// How a fact stands.
const CAPITAL: u8 = 1;
const BEFORE_NOUN: u8 = 2;
/// the council: it stands by itself, and could have had a capital
const ALONE: u8 = 2;
const IN_SPEECH: u8 = 4;
const NOUN: u8 = 8;
/// organise, not organize
const WITH_S: u8 = 1;
const WITH_Z: u8 = 2;
/// How the words are dressed: with a capital, or all in capitals. What is put in
/// their place is dressed the same.
const RAISED: u8 = 16;
const SHOUTED: u8 = 32;

pub fn put32(out: &mut Vec<u8>, n: u32) {
    out.push(n as u8);
    out.push((n >> 8) as u8);
    out.push((n >> 16) as u8);
    out.push((n >> 24) as u8);
}
fn put16(out: &mut Vec<u8>, n: i32) {
    out.push(n as u8);
    out.push((n >> 8) as u8);
}

pub fn hash(key: &[u8]) -> u32 {
    let mut h = 2166136261u32;
    for &b in key {
        h = (h ^ b as u32).wrapping_mul(16777619);
    }
    h
}

struct Facts {
    bytes: Vec<u8>,
    strings: Vec<u8>,
    count: u32,
}

impl Facts {
    fn add(&mut self, sheet: &Sheet, kind: u8, how: u8, from: usize, to: usize, value: u32, second: u32) {
        self.at(kind, how | worn(sheet, from, to), sheet.t.start[from], sheet.t.end[to - 1], value, second);
    }
    fn at(&mut self, kind: u8, how: u8, from: u32, to: u32, value: u32, second: u32) {
        self.bytes.push(kind);
        self.bytes.push(how);
        put16(&mut self.bytes, (to - from).min(65535) as i32);
        put32(&mut self.bytes, from);
        put32(&mut self.bytes, value);
        put32(&mut self.bytes, second);
        self.count += 1;
    }
    /// Keep a word, and say where.
    fn keep(&mut self, word: &[u8]) -> u32 {
        let at = self.strings.len() as u32;
        self.strings.push(word.len().min(255) as u8);
        self.strings.extend_from_slice(&word[..word.len().min(255)]);
        at
    }
}

/// How the words from here to there are dressed.
fn worn(sheet: &Sheet, from: usize, to: usize) -> u8 {
    let t = &sheet.t;
    if !t.has(from, flag::CAP) {
        return 0;
    }
    let mut letters = 0;
    for i in from..to {
        if t.is_word(i) {
            let size = t.end[i] - t.start[i];
            letters += size;
            if !t.has(i, flag::CAPS) && !(size == 1 && t.has(i, flag::CAP)) {
                return RAISED;
            }
        }
    }
    if letters > 1 { SHOUTED } else { RAISED }
}

/// Dress a word as the ones it replaces were dressed.
fn dressed(how: u8, mut word: Vec<u8>) -> Vec<u8> {
    if how & SHOUTED != 0 {
        let mut out = Vec::with_capacity(word.len());
        let mut i = 0;
        while i < word.len() {
            let (c, n) = decode(&word, i);
            push_char(&mut out, upper(c));
            i += n;
        }
        return out;
    }
    if how & RAISED != 0 {
        raise(&mut word);
    }
    word
}

/// What a paragraph leaves behind.
pub fn digest(desk: &Desk, sheet: &Sheet) -> Vec<u8> {
    let mut facts = Facts { bytes: Vec::new(), strings: Vec::new(), count: 0 };
    let mut sentences = Vec::new();
    let (mut words, mut speech, mut beats, mut count) = (0u32, 0u32, 0u32, 0u32);
    for i in 0..sheet.len() {
        if sheet.point(i) {
            point_facts(sheet, i, &mut facts);
            continue;
        }
        words += 1;
        speech += sheet.speech(i) as u32;
        if sheet.t.is_word(i) {
            beats += desk.book.lexicon.beats(sheet.found(desk, i).base).max(1);
            apostrophes(sheet, i, &mut facts);
            word_facts(desk, sheet, i, &mut facts);
        }
    }
    if sheet.sort == sort::PARAGRAPH {
        if let Some(i) = crate::points::unclosed_speech(sheet) {
            facts.add(sheet, fact::UNCLOSED, 0, i, i + 1, 0, 0);
        }
    }
    for s in 0..sheet.t.sentences.len().saturating_sub(1) {
        let (from, to) = (sheet.t.sentences[s] as usize, sheet.t.sentences[s + 1] as usize);
        if from < to {
            sentence(desk, sheet, from, to, &mut sentences);
            count += 1;
        }
    }
    let opens = !sheet.is_empty() && sheet.t.has(0, flag::OPENS);
    let mut out = Vec::with_capacity(HEAD + sentences.len() + facts.bytes.len() + facts.strings.len());
    for n in [HEAD as u32, words, speech, beats, count, facts.count, facts.strings.len() as u32, sheet.sort as u32 | (opens as u32) << 8] {
        put32(&mut out, n);
    }
    out.extend_from_slice(&sentences);
    out.extend_from_slice(&facts.bytes);
    out.extend_from_slice(&facts.strings);
    out
}

fn point_facts(sheet: &Sheet, i: usize, facts: &mut Facts) {
    let c = sheet.t.point[i];
    if c == 0x22 || c == 0x201C || c == 0x201D {
        facts.add(sheet, fact::QUOTE, (c != 0x22) as u8, i, i + 1, 0, 0);
        return;
    }
    if i == 0 || i + 1 >= sheet.len() || !sheet.t.is_word(i + 1) || sheet.point(i - 1) {
        return;
    }
    let (left, right) = (sheet.t.gap[i] == gap::SPACE, sheet.t.gap[i + 1] == gap::SPACE);
    let tight = sheet.t.gap[i] == gap::NONE && sheet.t.gap[i + 1] == gap::NONE;
    let one = sheet.t.end[i] - sheet.t.start[i];
    let how = match c {
        0x2014 if tight => 1,
        0x2014 if left && right => 2,
        0x2013 if left && right => 3,
        0x2D if one == 1 && left && right => 4,
        0x2D if one == 2 && (tight || left && right) => 5,
        _ => 0,
    };
    // the spaces round it belong to the dash
    if how > 0 {
        facts.at(fact::DASH, how, sheet.t.end[i - 1], sheet.t.start[i + 1], 0, 0);
    }
}

/// don't, don’t
fn apostrophes(sheet: &Sheet, i: usize, facts: &mut Facts) {
    let word = sheet.bytes(i);
    for k in 1..word.len() {
        let at = sheet.t.start[i] + k as u32;
        if word[k] == b'\'' {
            facts.at(fact::QUOTE, 0, at, at + 1, 1, 0);
        } else if word[k] == 0xE2 && k + 2 < word.len() && word[k + 1] == 0x80 && word[k + 2] == 0x99 {
            facts.at(fact::QUOTE, 1, at, at + 3, 1, 0);
        }
    }
}

fn word_facts(desk: &Desk, sheet: &Sheet, i: usize, facts: &mut Facts) {
    let lexicon = &desk.book.lexicon;
    let f = sheet.found(desk, i);
    let said = if sheet.speech(i) { IN_SPEECH } else { 0 };
    let next = i + 1 < sheet.len() && sheet.t.is_word(i + 1) && sheet.t.gap[i + 1] == gap::SPACE;
    let named = |j: usize| sheet.t.has(j, flag::CAP);
    // a name in the middle of a sentence, or a word that nobody lists
    if sheet.is_name(i) && sheet.tagged(i, &[NNP, NNPS]) || f.base == NONE && sheet.t.has(i, flag::CAP) {
        let mut key = sheet.key(desk, i).to_vec();
        if key.ends_with(b"'s") {
            key.truncate(key.len() - 2);
        }
        let word = f.base != NONE && lexicon.is(f.base, kinds::WORD);
        if key.len() >= 3 && !word && !sheet.t.has(i, flag::CAPS) && !sheet.t.has(i, flag::DOTTED) {
            let mut shown = sheet.bytes(i);
            if key.len() < sheet.key(desk, i).len() {
                // Ailsa's: without the s, and without what stands before it
                let mut end = shown.len() - 2;
                while end > 0 && shown[end] & 0xC0 == 0x80 {
                    end -= 1;
                }
                shown = &shown[..end];
            }
            let at = facts.keep(shown);
            facts.add(sheet, fact::NAME, said | if f.base == NONE { 0 } else { CAPITAL }, i, i + 1, hash(&key), at);
            return;
        }
    }
    if f.whole == NONE {
        return;
    }
    let base = lexicon.plain(f.whole);
    let one = lexicon.singular(base);
    let base = if one != NONE { one } else { base };
    // the Council, the council: standing alone, not before or after a name, and not
    // part of more, as in the council of war, the war poem and the heat-ray. A
    // heading has capitals of its own
    let more = next && (named(i + 1) || is_noun(sheet.tag(i + 1)) || sheet.one_of(desk, i + 1, " of ")) || sheet.is_point(i + 1, 0x2D) && sheet.t.gap[i + 1] == gap::NONE;
    let mut alone = i > 0 && sheet.sort != sort::HEADING && sheet.one_of(desk, i - 1, " the this that my your his her its our their ") && !more && !sheet.t.has(i, flag::CAPS);
    // The Jazz History of the World: part of a longer name
    for j in i.saturating_sub(4)..i {
        alone &= !sheet.is_name(j);
    }
    if carries(desk, sheet, i) || alone && is_noun(sheet.tag(i)) {
        let noun = is_noun(sheet.tag(i));
        let capital = if sheet.is_name(i) && alone { CAPITAL } else { 0 };
        if capital != 0 || !sheet.is_name(i) {
            facts.add(sheet, fact::WORD, said | capital | if noun { NOUN } else { 0 } | if alone && noun { ALONE } else { 0 }, i, i + 1, base, f.whole);
        }
    }
    spelling_fact(desk, sheet, i, f.whole, facts);
    if sheet.is_name(i) {
        return;
    }
    let noun_after = |j: usize| j < sheet.len() && sheet.t.is_word(j) && sheet.t.gap[j] == gap::SPACE && is_noun(sheet.tag(j));
    // well-being; not Heat-Ray, which is a name, nor simp-ly, which is a word cut in two
    let half = |j: usize| lexicon.is(sheet.found(desk, j).whole, kinds::WORD) && (!named(j) || sheet.t.has(i, flag::CAPS) && sheet.t.has(j, flag::CAPS));
    if i + 2 < sheet.len() && sheet.is_point(i + 1, 0x2D) && sheet.t.gap[i + 1] == gap::NONE && sheet.t.gap[i + 2] == gap::NONE && sheet.t.is_word(i + 2) && half(i + 2) && !(i > 0 && sheet.is_point(i - 1, 0x2D)) && !(i + 3 < sheet.len() && sheet.is_point(i + 3, 0x2D)) {
        let mut key = sheet.key(desk, i).to_vec();
        key.extend_from_slice(sheet.key(desk, i + 2));
        let at = facts.keep(sheet.slice(i, i + 3));
        facts.add(sheet, fact::JOINED, if noun_after(i + 3) { BEFORE_NOUN } else { 0 }, i, i + 3, hash(&key), at);
    }
    // well being
    if next && !named(i + 1) && sheet.tagged(i, &[NN, JJ, VBG]) && sheet.tagged(i + 1, &[NN, NNS, VBG]) {
        let mut key = sheet.key(desk, i).to_vec();
        let cut = key.len() as u32;
        key.extend_from_slice(sheet.key(desk, i + 1));
        facts.add(sheet, fact::APART, if noun_after(i + 2) { BEFORE_NOUN } else { 0 }, i, i + 2, hash(&key), cut);
    }
}

/// What stands before -ise in words that have it for another reason: with a z
/// they are wrong, or another word. Advise, surprise and the rest have no z at all.
const NOT_ISE: &str = " adon appr bla cam compr dev disse exorc expert gourmand misadv prev ";

/// A word this dialect spells in two ways.
fn spelling_fact(desk: &Desk, sheet: &Sheet, i: usize, w: u32, facts: &mut Facts) {
    let lexicon = &desk.book.lexicon;
    let key = sheet.key(desk, i);
    // Mr Grey, the World Health Organisation: a name is spelled as it spells itself
    if lexicon.is(w, kinds::WORD) && (sheet.is_name(i) || sheet.tagged(i, &[NNP, NNPS])) {
        return;
    }
    // organise, organize; analysing is always so
    let mut how = 0;
    for (ending, n) in [("ise", 3), ("ised", 4), ("ises", 4), ("ising", 5), ("isation", 7), ("isations", 8)] {
        // the letter between is the s or the z
        if key.len() <= n + 2 || !key.ends_with(&ending.as_bytes()[2..]) || key[key.len() - n] != b'i' {
            continue;
        }
        let at = key.len() - n + 1;
        if listed(NOT_ISE, &key[..at - 1]) {
            break;
        }
        let mut other = key.to_vec();
        if key[at] == b's' {
            other[at] = b'z';
        } else if key[at] == b'z' {
            other[at] = b's';
        } else {
            continue;
        }
        let w2 = lexicon.find(&other);
        if w2 != NONE && lexicon.at_home(w, desk.dialect) != 0 && lexicon.at_home(w2, desk.dialect) != 0 {
            how = if key[at] == b's' { WITH_S } else { WITH_Z };
            facts.add(sheet, fact::SPELLING, how, i, i + 1, 0, w2);
        }
        break;
    }
    if how != 0 || lexicon.at_home(w, desk.dialect) != 2 {
        return;
    }
    // the other right way: grey where gray is usual
    let ours = lexicon.spelled(w, desk.dialect);
    if ours != NONE && ours != w {
        facts.add(sheet, fact::SPELLING, 0, i, i + 1, ours, w);
    }
}

fn sentence(desk: &Desk, sheet: &Sheet, from: usize, to: usize, out: &mut Vec<u8>) {
    let (mut manner, mut warmth, mut sight, mut n, mut past, mut present, mut said) = (0, 0, 0, 0, 0, 0, 0);
    // whether any verb of the telling is in the past, or in the present
    let (mut was, mut is) = (false, false);
    for i in from..to {
        said += (sheet.speech(i) && !sheet.point(i)) as usize;
        if carries(desk, sheet, i) && !sheet.is_name(i) {
            let v = desk.words.vector(sheet.r.row[i] as usize);
            manner += desk.scales.place(MANNER, v);
            warmth += desk.scales.place(WARMTH, v);
            sight += desk.scales.place(SIGHT, v);
            n += 1;
        }
        if sheet.speech(i) {
            continue;
        }
        // she put, they lay: it could be either
        let old = sheet.tag(i) == VBD && !usual(desk, sheet, i, VBP);
        let new = matches!(sheet.tag(i), VBZ | VBP) && !usual(desk, sheet, i, VBD) && !is_form(desk, word(desk, sheet, i), form::PAST);
        was |= sheet.tag(i) == VBD || sheet.one_of(desk, i, " could would might ");
        is |= new;
        // he went, he goes: only where a person or a thing does it, told by the writer
        if i > from && (sheet.tagged(i - 1, &[NNP]) || sheet.one_of(desk, i - 1, " he she they it ")) {
            past += old as i32;
            // she wet her lips: in the present it would be wets
            present += (new && (sheet.tag(i) == VBZ || sheet.one_of(desk, i - 1, " they "))) as i32;
        }
    }
    // he knew that water boils, it seems there were: neither for sure
    let tense = if past > 0 && !is { 1 } else if present > 0 && !was { 2 } else { 0 };
    let a = first_word(sheet, from, to).min(to - 1);
    let words = sheet.words(from, to);
    put32(out, sheet.t.start[a]);
    put32(out, sheet.t.end[to - 1]);
    put16(out, words as i32);
    put16(out, n);
    let by = n.max(1);
    put16(out, manner / by);
    put16(out, warmth / by);
    put16(out, sight / by);
    out.push(tense);
    out.push((said * 2 > words) as u8);
}

// ---- the piece ----

/// One paragraph's digest.
#[derive(Clone, Copy)]
pub struct Part<'d> {
    pub block: u32,
    pub bytes: &'d [u8],
}

impl Part<'_> {
    fn head(&self, n: usize) -> u32 {
        u32_at(self.bytes, n * 4)
    }
    fn sentences(&self) -> usize {
        self.head(4) as usize
    }
    fn facts(&self) -> usize {
        self.head(5) as usize
    }
    fn sentence(&self, s: usize) -> usize {
        HEAD + s * SENTENCE
    }
    fn fact(&self, f: usize) -> usize {
        HEAD + self.sentences() * SENTENCE + f * FACT
    }
    fn string(&self, at: u32) -> &[u8] {
        let at = self.fact(self.facts()) + at as usize;
        &self.bytes[at + 1..at + 1 + self.bytes[at] as usize]
    }
}

/// A fact, with where it came from.
#[derive(Clone, Copy)]
struct Seen {
    part: u32,
    kind: u8,
    how: u8,
    from: u32,
    to: u32,
    value: u32,
    second: u32,
}

/// What can be counted in the piece.
#[derive(Default, Clone, Debug)]
pub struct Figures {
    pub words: u32,
    pub speech: u32,
    pub beats: u32,
    pub sentences: u32,
    /// Hundredths of a word.
    pub mean: u32,
    pub spread: u32,
    pub manner: i32,
    pub warmth: i32,
    pub sight: i32,
    /// 1 past, 2 present, 0 neither for sure.
    pub tense: u32,
    /// How far one word's place between plain and formal strays in this piece.
    pub strays: u32,
}

pub fn whole(desk: &Desk, parts: &[Part], out: &mut Vec<Finding>) -> Figures {
    let mut seen: Vec<Seen> = Vec::new();
    for (p, part) in parts.iter().enumerate() {
        for f in 0..part.facts() {
            let at = part.fact(f);
            let d = part.bytes;
            let from = u32_at(d, at + 4);
            seen.push(Seen { part: p as u32, kind: d[at], how: d[at + 1], from, to: from + u16_at(d, at + 2), value: u32_at(d, at + 8), second: u32_at(d, at + 12) });
        }
    }
    // by kind, then by what they name; the order in the piece stays
    sort_by(&mut seen, |a, b| if a.kind != b.kind { a.kind < b.kind } else { a.value < b.value });
    let figures = figures(parts);
    let mut names: Vec<(usize, usize)> = Vec::new();
    let mut leaned: Vec<(i32, usize, usize)> = Vec::new();
    let mut i = 0;
    while i < seen.len() {
        let mut j = i + 1;
        while j < seen.len() && seen[j].kind == seen[i].kind && seen[j].value == seen[i].value {
            j += 1;
        }
        match seen[i].kind {
            fact::WORD => {
                let by = leans(desk, &seen[i..j], figures.words);
                if by > 0 {
                    leaned.push((by, i, j));
                }
                capitals(desk, parts, &seen[i..j], out);
            }
            fact::NAME => names.push((i, j)),
            fact::QUOTE => quotes(parts, &seen[i..j], out),
            fact::JOINED => hyphens(desk, parts, &seen, i, j, out),
            fact::SPELLING => spellings(desk, parts, &seen[i..j], out),
            fact::UNCLOSED => unclosed(parts, &seen[i..j], out),
            _ => {}
        }
        i = j;
    }
    dashes(parts, &seen, out);
    near_names(desk, parts, &seen, &names, out);
    // the words leaned on most
    sort_by(&mut leaned, |a, b| a.0 > b.0);
    for &(_, a, b) in leaned.iter().take(8) {
        let word = show(desk, seen[a].value);
        let mut times = 0;
        for s in &seen[a..b] {
            times += (s.how & (IN_SPEECH | NOUN | CAPITAL) == 0) as usize;
        }
        for s in &seen[a..b] {
            if s.how & (IN_SPEECH | NOUN | CAPITAL) != 0 {
                continue;
            }
            let mut f = finding(parts, s, note::OVERUSED, PERHAPS);
            f.args.push(word.clone());
            f.args.push(digits(times));
            f.group = word.clone();
            out.push(f);
        }
    }
    manner(parts, &figures, out);
    tense(parts, &figures, out);
    figures
}

fn finding(parts: &[Part], s: &Seen, note: usize, sure: u8) -> Finding {
    Finding { note, block: parts[s.part as usize].block, from: s.from, to: s.to, sure, ..Finding::default() }
}

/// 2 to the power of 0.0, 0.1 and so on, 1024 times.
const TENTHS: [i64; 10] = [1024, 1097, 1176, 1261, 1351, 1448, 1552, 1664, 1783, 1911];

/// How far beyond its usual rate a word is used, in tenths of a doubling, or 0.
/// What the piece is about is no fault: nouns do not count.
fn leans(desk: &Desk, list: &[Seen], words: u32) -> i32 {
    let mut n = 0;
    for s in list {
        n += (s.how & (IN_SPEECH | NOUN | CAPITAL) == 0) as i64;
    }
    // he asked, she answered: nobody hears them
    if n < 5 || words < 300 || listed(" say ask answer reply tell ", &show(desk, list[0].value)) {
        return 0;
    }
    // come, came and coming are counted as one here, so their usual rates add up
    let mut often = 0;
    let mut forms: Vec<u32> = Vec::new();
    for s in list {
        if !forms.contains(&s.second) {
            forms.push(s.second);
            let f = desk.book.lexicon.frequency(s.second);
            often += TENTHS[f as usize % 10] << (f / 10);
        }
    }
    // log2 of the rate here, against log2 of the usual rate
    let here = (log(n) - log(words as i64)) * 10 / 64;
    let usual = (log(often) - 640) * 10 / 64 - 280;
    let over = here - usual;
    if over >= 25 { over + log(n) * 10 / 64 } else { 0 }
}

/// Keep to what is done most; ask about the rest.
fn capitals(desk: &Desk, parts: &[Part], list: &[Seen], out: &mut Vec<Finding>) {
    let (mut high, mut low) = (0, 0);
    for s in list {
        if s.how & CAPITAL != 0 {
            high += 1;
        } else if s.how & ALONE != 0 {
            low += 1;
        }
    }
    if high == 0 || low == 0 || high + low < 4 || high.max(low) < high.min(low) * 3 {
        return;
    }
    let capital = high > low;
    for s in list {
        if (s.how & CAPITAL != 0) == capital || s.how & (CAPITAL | ALONE) == 0 {
            continue;
        }
        let mut here = show(desk, s.second);
        let mut there = here.clone();
        raise(if capital { &mut there } else { &mut here });
        let mut f = finding(parts, s, note::MIXED_CAPITAL, PERHAPS);
        f.fixes.push(there.clone());
        f.group = show(desk, s.value);
        f.args.push(here);
        f.args.push(there);
        out.push(f);
    }
}

fn quotes(parts: &[Part], list: &[Seen], out: &mut Vec<Finding>) {
    let mut curly = 0;
    for s in list {
        curly += (s.how == 1) as usize;
    }
    let straight = list.len() - curly;
    if curly == 0 || straight == 0 {
        return;
    }
    // the straight ones are set right unless nearly all are straight
    let to_curly = curly * 4 >= straight;
    for s in list {
        if (s.how == 1) == to_curly {
            continue;
        }
        let mut f = finding(parts, s, note::MIXED_QUOTES, LIKELY);
        if s.value == 1 {
            f.fixes.push(if to_curly { "’".into() } else { b"'".to_vec() });
        } else if to_curly {
            f.fixes.push(if opens(parts, s) { "“".into() } else { "”".into() });
        } else {
            f.fixes.push(b"\"".to_vec());
        }
        f.group = b"quotes".to_vec();
        out.push(f);
    }
}

/// Every second mark of a paragraph closes what the one before it opened.
fn opens(parts: &[Part], s: &Seen) -> bool {
    let part = &parts[s.part as usize];
    let mut n = 0;
    for f in 0..part.facts() {
        let at = part.fact(f);
        if part.bytes[at] == fact::QUOTE && u32_at(part.bytes, at + 8) == 0 {
            if u32_at(part.bytes, at + 4) == s.from {
                break;
            }
            n += 1;
        }
    }
    n % 2 == 0
}

const DASHES: [&str; 6] = ["", "—", " — ", " – ", " - ", "--"];

fn dashes(parts: &[Part], seen: &[Seen], out: &mut Vec<Finding>) {
    let mut count = [0usize; 6];
    for s in seen {
        if s.kind == fact::DASH {
            count[s.how as usize] += 1;
        }
    }
    // a typed hyphen or two is no house's way of setting a dash
    let mut most = 1;
    for h in 2..4 {
        if count[h] > count[most] {
            most = h;
        }
    }
    let all: usize = count.iter().sum();
    // one way of typing them, kept to, is a way too
    if all == count[most] || count[most] == 0 && (count[4] == 0 || count[5] == 0) {
        return;
    }
    for s in seen {
        if s.kind != fact::DASH || s.how as usize == most {
            continue;
        }
        let mut f = finding(parts, s, note::MIXED_DASH, if s.how >= 4 { LIKELY } else { PERHAPS });
        f.fixes.push(DASHES[most].as_bytes().to_vec());
        f.group = b"dash".to_vec();
        out.push(f);
    }
}

/// tea-cup, tea cup, teacup
fn hyphens(desk: &Desk, parts: &[Part], seen: &[Seen], i: usize, j: usize, out: &mut Vec<Finding>) {
    let value = seen[i].value;
    let written = parts[seen[i].part as usize].string(seen[i].second);
    let mut cut = 0;
    while cut < written.len() && written[cut] != b'-' {
        cut += 1;
    }
    // the words themselves, in each of the three ways
    let mut hyphen = Vec::new();
    for &b in written {
        hyphen.push(b.to_ascii_lowercase());
    }
    let mut open = hyphen.clone();
    let mut closed = hyphen.clone();
    if cut < written.len() {
        open[cut] = b' ';
        closed.remove(cut);
    }
    for how in [0, BEFORE_NOUN] {
        // the same place in the sentence: a long-term plan, in the long term
        let mut with: Vec<usize> = Vec::new();
        let mut without: Vec<usize> = Vec::new();
        for k in i..j {
            if seen[k].how & BEFORE_NOUN == how {
                with.push(k);
            }
        }
        let mut k = find(seen, fact::APART, value);
        while k < seen.len() && seen[k].kind == fact::APART && seen[k].value == value {
            if seen[k].how & BEFORE_NOUN == how && seen[k].second as usize == cut {
                without.push(k);
            }
            k += 1;
        }
        keep_to_one(parts, seen, &with, &without, &hyphen, &open, out);
    }
    let w = desk.book.lexicon.find(&closed);
    if w == NONE {
        return;
    }
    let base = desk.book.lexicon.plain(w);
    let one = desk.book.lexicon.singular(base);
    let mut whole: Vec<usize> = Vec::new();
    let mut k = find(seen, fact::WORD, if one != NONE { one } else { base });
    while k < seen.len() && seen[k].kind == fact::WORD && seen[k].value == if one != NONE { one } else { base } {
        if seen[k].second == w {
            whole.push(k);
        }
        k += 1;
    }
    let mut with: Vec<usize> = Vec::new();
    for k in i..j {
        with.push(k);
    }
    keep_to_one(parts, seen, &with, &whole, &hyphen, &closed, out);
}

fn keep_to_one(parts: &[Part], seen: &[Seen], a: &[usize], b: &[usize], first: &[u8], second: &[u8], out: &mut Vec<Finding>) {
    if a.is_empty() || b.is_empty() {
        return;
    }
    let (few, here, there) = if a.len() <= b.len() { (a, first, second) } else { (b, second, first) };
    for &k in few {
        let mut f = finding(parts, &seen[k], note::MIXED_HYPHEN, PERHAPS);
        f.args.push(here.to_vec());
        f.args.push(there.to_vec());
        f.fixes.push(dressed(seen[k].how, there.to_vec()));
        f.group = first.to_vec();
        out.push(f);
    }
}

/// The first fact of this kind and value.
fn find(seen: &[Seen], kind: u8, value: u32) -> usize {
    let (mut low, mut high) = (0, seen.len());
    while low < high {
        let mid = (low + high) / 2;
        if seen[mid].kind < kind || seen[mid].kind == kind && seen[mid].value < value {
            low = mid + 1;
        } else {
            high = mid;
        }
    }
    low
}

fn spellings(desk: &Desk, parts: &[Part], list: &[Seen], out: &mut Vec<Finding>) {
    if list[0].value != 0 {
        return other_way(desk, parts, list, out);
    }
    // organise here and realize there
    let mut z = 0;
    for s in list {
        z += (s.how & WITH_Z != 0) as usize;
    }
    let with_s = list.len() - z;
    if z == 0 || with_s == 0 {
        return;
    }
    let few = if z < with_s || z == with_s && desk.dialect != 0 { WITH_Z } else { WITH_S };
    for s in list {
        if s.how & few == 0 {
            continue;
        }
        let there = dressed(s.how, show(desk, s.second));
        let mut f = finding(parts, s, note::MIXED_SPELLING, LIKELY);
        f.args.push(if few == WITH_Z { b"-ize".to_vec() } else { b"-ise".to_vec() });
        f.args.push(if few == WITH_Z { b"-ise".to_vec() } else { b"-ize".to_vec() });
        f.fixes.push(there);
        f.group = b"ise".to_vec();
        out.push(f);
    }
}

/// grey in a piece that has gray too
fn other_way(desk: &Desk, parts: &[Part], list: &[Seen], out: &mut Vec<Finding>) {
    // the usual spelling is no fact of its own: look for it among the words
    let ours = list[0].value;
    let mut usual = 0;
    for part in parts {
        for f in 0..part.facts() {
            let at = part.fact(f);
            usual += (part.bytes[at] == fact::WORD && u32_at(part.bytes, at + 12) == ours) as usize;
        }
    }
    if usual == 0 {
        return;
    }
    for s in list {
        let mut f = finding(parts, s, note::MIXED_SPELLING, LIKELY);
        f.args.push(show(desk, s.second));
        f.args.push(show(desk, ours));
        f.fixes.push(dressed(s.how, show(desk, ours)));
        f.group = show(desk, ours);
        out.push(f);
    }
}

/// Speech may run on into the next paragraph, which then opens with a mark too.
fn unclosed(parts: &[Part], list: &[Seen], out: &mut Vec<Finding>) {
    for s in list {
        let mut next = s.part as usize + 1;
        while next < parts.len() && parts[next].head(1) == 0 {
            next += 1;
        }
        if next < parts.len() && parts[next].head(7) >> 8 == 1 {
            continue;
        }
        let mut f = finding(parts, s, note::UNCLOSED, LIKELY);
        f.args.push(b"quotation".to_vec());
        f.group = b"speech".to_vec();
        out.push(f);
    }
}

// ---- names a letter apart ----

/// Letters to add, drop, change or swap to get from one name to the other, when
/// that is one; 2 when it is more.
fn apart(a: &[u8], b: &[u8]) -> usize {
    let (a, b) = if a.len() > b.len() { (b, a) } else { (a, b) };
    if b.len() - a.len() > 1 {
        return 2;
    }
    let mut i = 0;
    while i < a.len() && a[i] == b[i] {
        i += 1;
    }
    if a.len() == b.len() {
        if i == a.len() {
            return 0;
        }
        if a[i + 1..] == b[i + 1..] || i + 1 < a.len() && a[i] == b[i + 1] && a[i + 1] == b[i] && a[i + 2..] == b[i + 2..] {
            return 1;
        }
        return 2;
    }
    if a[i..] == b[i + 1..] { 1 } else { 2 }
}

fn near_names(desk: &Desk, parts: &[Part], seen: &[Seen], names: &[(usize, usize)], out: &mut Vec<Finding>) {
    let shown = |n: &(usize, usize)| parts[seen[n.0].part as usize].string(seen[n.0].second);
    for few in names {
        let many = few.1 - few.0;
        let name = shown(few);
        let mut key = Vec::new();
        key_of(name, &mut key);
        if many > 2 || key.len() < 4 || desk.is_kept(&key) {
            continue;
        }
        let known = seen[few.0].how & CAPITAL != 0;
        for other in names {
            let n = other.1 - other.0;
            if n < many * 3 || n < if known { 5 } else { 3 } {
                continue;
            }
            let there = shown(other);
            let mut theirs = Vec::new();
            key_of(there, &mut theirs);
            // the Smiths, a Smith; and two names that both exist
            if apart(&key, &theirs) != 1 || key.ends_with(b"s") != theirs.ends_with(b"s") && key.len() != theirs.len() || known && (key[0] != theirs[0] || key.last() != theirs.last()) {
                continue;
            }
            for s in &seen[few.0..few.1] {
                let mut f = finding(parts, s, note::NEAR_NAME, if known { PERHAPS } else { LIKELY });
                f.to = f.from + name.len() as u32;
                f.args.push(name.to_vec());
                f.args.push(there.to_vec());
                f.fixes.push(there.to_vec());
                f.group = key.clone();
                out.push(f);
            }
            break;
        }
    }
}

// ---- the voice ----

fn figures(parts: &[Part]) -> Figures {
    let mut g = Figures::default();
    let (mut long, mut square, mut manner, mut warmth, mut sight, mut n) = (0i64, 0i64, 0i64, 0i64, 0i64, 0i64);
    let (mut past, mut present) = (0, 0);
    for part in parts {
        g.words += part.head(1);
        g.speech += part.head(2);
        g.beats += part.head(3);
        if part.head(7) & 255 == sort::HEADING as u32 {
            continue;
        }
        g.sentences += part.head(4);
        for s in 0..part.sentences() {
            let at = part.sentence(s);
            let d = part.bytes;
            let words = u16_at(d, at + 8) as i64;
            long += words;
            square += words * words;
            let k = u16_at(d, at + 10) as i64;
            if d[at + 19] == 0 {
                manner += i16_at(d, at + 12) as i64 * k;
                warmth += i16_at(d, at + 14) as i64 * k;
                sight += i16_at(d, at + 16) as i64 * k;
                n += k;
                past += (d[at + 18] == 1) as u32;
                present += (d[at + 18] == 2) as u32;
            }
        }
    }
    let count = g.sentences.max(1) as i64;
    g.mean = (long * 100 / count) as u32;
    let varies = square * 10000 / count - (long * 100 / count) * (long * 100 / count);
    g.spread = crate::vectors::root(varies) as u32;
    g.manner = (manner / n.max(1)) as i32;
    g.warmth = (warmth / n.max(1)) as i32;
    g.sight = (sight / n.max(1)) as i32;
    // a sentence of n words strays by this over the root of n
    let (mut wide, mut all) = (0i64, 0i64);
    for part in parts {
        if part.head(7) & 255 == sort::HEADING as u32 {
            continue;
        }
        for s in 0..part.sentences() {
            let at = part.sentence(s);
            let k = u16_at(part.bytes, at + 10) as i64;
            if k >= 5 && part.bytes[at + 19] == 0 {
                let off = (i16_at(part.bytes, at + 12) - g.manner) as i64;
                wide += off * off * k;
                all += 1;
            }
        }
    }
    g.strays = crate::vectors::root(wide / all.max(1)) as u32;
    if past + present >= 8 {
        g.tense = if past >= present * 4 { 1 } else if present >= past * 4 { 2 } else { 0 };
    }
    g
}

fn manner(parts: &[Part], g: &Figures, out: &mut Vec<Finding>) {
    if g.sentences < 12 {
        return;
    }
    for part in parts {
        if part.head(7) & 255 != sort::PARAGRAPH as u32 {
            continue;
        }
        for s in 0..part.sentences() {
            let at = part.sentence(s);
            let d = part.bytes;
            let n = u16_at(d, at + 10) as i64;
            if n < 5 || d[at + 19] != 0 {
                continue;
            }
            let off = (i16_at(d, at + 12) - g.manner) as i64;
            // three times as far as sentences of its length go in this piece
            if off.abs() * crate::vectors::root(n * 10000) < g.strays.max(100) as i64 * 300 || off.abs() < 80 {
                continue;
            }
            let mut f = Finding { note: note::REGISTER, block: part.block, from: u32_at(d, at), to: u32_at(d, at + 4), sure: PERHAPS, ..Finding::default() };
            f.args.push(if off > 0 { b"more formal".to_vec() } else { b"plainer".to_vec() });
            f.group = b"register".to_vec();
            out.push(f);
        }
    }
}

fn tense(parts: &[Part], g: &Figures, out: &mut Vec<Finding>) {
    if g.tense == 0 {
        return;
    }
    let told: &[u8] = if g.tense == 1 { b"past" } else { b"present" };
    let this: &[u8] = if g.tense == 1 { b"present" } else { b"past" };
    for part in parts {
        if part.head(7) & 255 != sort::PARAGRAPH as u32 {
            continue;
        }
        // a whole paragraph in the other tense is meant
        let (mut with, mut against) = (0, 0);
        for s in 0..part.sentences() {
            let t = part.bytes[part.sentence(s) + 18] as u32;
            with += (t == g.tense) as u32;
            against += (t != 0 && t != g.tense) as u32;
        }
        if against == 0 || against * 2 > with {
            continue;
        }
        for s in 0..part.sentences() {
            let at = part.sentence(s);
            let t = part.bytes[at + 18] as u32;
            if t == 0 || t == g.tense || part.bytes[at + 19] != 0 {
                continue;
            }
            let mut f = Finding { note: note::TENSE, block: part.block, from: u32_at(part.bytes, at), to: u32_at(part.bytes, at + 4), sure: PERHAPS, ..Finding::default() };
            f.args.push(told.to_vec());
            f.args.push(this.to_vec());
            f.group = b"tense".to_vec();
            out.push(f);
        }
    }
}
