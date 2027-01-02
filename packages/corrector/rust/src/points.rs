//! The third pass: points, spaces, and the marks round speech.

use crate::findings::*;
use crate::grammar::{is_form, show, word};
use crate::lexicon::*;
use crate::pack::*;
use crate::sheet::*;
use crate::tags::*;
use crate::text::*;
use crate::tokens::*;

const OPENING: u32 = 0x201C;
const CLOSING: u32 = 0x201D;

pub fn run(desk: &Desk, sheet: &Sheet, out: &mut Vec<Finding>) {
    spacing(sheet, out);
    doubled(desk, sheet, out);
    speech(desk, sheet, out);
    brackets(sheet, out);
    hyphen(desk, sheet, out);
    for s in 0..sheet.t.sentences.len().saturating_sub(1) {
        let (from, to) = (sheet.t.sentences[s] as usize, sheet.t.sentences[s + 1] as usize);
        question(desk, sheet, from, to, out);
        splice(desk, sheet, from, to, out);
        opening(desk, sheet, from, to, out);
        joining(desk, sheet, from, to, out);
        plural_apostrophe(desk, sheet, from, to, out);
    }
    full_stop(desk, sheet, out);
}

fn mark(c: u32) -> Vec<u8> {
    let mut out = Vec::new();
    push_char(&mut out, c);
    out
}

/// A finding over bytes, not tokens.
fn between(sheet: &Sheet, note: usize, from: u32, to: u32, sure: u8, fix: &[u8]) -> Finding {
    Finding { note, block: sheet.number, from, to, sure, fixes: vec![fix.to_vec()], ..Finding::default() }
}

fn hangs(c: u32) -> bool {
    matches!(c, 0x2C | 0x2E | 0x3B | 0x3A | 0x3F | 0x21 | 0x29 | 0x5D | 0x2026)
}

fn size(sheet: &Sheet, i: usize) -> u32 {
    if i < sheet.len() { sheet.t.end[i] - sheet.t.start[i] } else { 0 }
}

/// Does token `i` stand hard against the one before it?
fn glued(sheet: &Sheet, i: usize) -> bool {
    i > 0 && i < sheet.len() && sheet.t.gap[i] == gap::NONE
}

/// ... or …
fn is_ellipsis(sheet: &Sheet, i: usize) -> bool {
    sheet.is_point(i, 0x2026) || sheet.is_point(i, 0x2E) && size(sheet, i) > 2
}

// ---- :) ----

/// Where the smile that starts at `i` ends, or 0: eyes, a nose or none, and a mouth.
fn smile(sheet: &Sheet, i: usize) -> usize {
    let t = &sheet.t;
    if !sheet.point(i) || !matches!(t.point[i], 0x3A | 0x3B | 0x3D) || size(sheet, i) != 1 || !glued(sheet, i + 1) {
        return 0;
    }
    let mut mouth = i + 1;
    if sheet.is_point(mouth, 0x2D) && size(sheet, mouth) == 1 && glued(sheet, mouth + 1) {
        mouth += 1;
    }
    let shape = sheet.bytes(mouth);
    // as follows:(a) one
    let room = !glued(sheet, mouth + 1) || sheet.point(mouth + 1);
    let drawn = match t.point[mouth] {
        0x29 | 0x5D => true,
        0x28 | 0x5B | 0x2F | 0x5C | 0x7C => room,
        // :D and :DDD, but not drive C:D or the ratio a:p
        _ => room && !glued(sheet, i) && matches!(shape[0], b'D' | b'P' | b'p' | b'O' | b'o') && shape.iter().all(|b| *b == shape[0]),
    };
    if drawn { mouth + 1 } else { 0 }
}

/// Is `i` the mouth of a smile?
fn is_mouth(sheet: &Sheet, i: usize) -> bool {
    i > 0 && smile(sheet, i - 1) == i + 1 || i > 1 && smile(sheet, i - 2) == i + 1
}

/// (: is a smile as well, for some.
fn smiles_back(sheet: &Sheet, i: usize) -> bool {
    let eyes = if sheet.is_point(i + 1, 0x2D) { i + 2 } else { i + 1 };
    glued(sheet, i + 1) && glued(sheet, eyes) && (sheet.is_point(eyes, 0x3A) || sheet.is_point(eyes, 0x3B)) && !glued(sheet, eyes + 1)
}

fn spacing(sheet: &Sheet, out: &mut Vec<Finding>) {
    let t = &sheet.t;
    for i in 1..sheet.len() {
        let c = if sheet.point(i) { t.point[i] } else { 0 };
        // two spaces, but not a line break or a tab
        if t.gap[i] == gap::SPACES {
            let (from, to) = (t.end[i - 1], t.start[i]);
            if to - from <= 8 {
                let fix: &[u8] = if hangs(c) && smile(sheet, i) == 0 { b"" } else { b" " };
                let mut f = between(sheet, note::SPACES, from, to, LIKELY, fix);
                f.group = b"spaces".to_vec();
                out.push(f);
                continue;
            }
        }
        // a space before a mark that hangs on the word: never before . . . or :)
        if t.gap[i] == gap::SPACE && hangs(c) && t.end[i] - t.start[i] == 1 {
            // and never before :heart: or what a program says
            let smiles = smile(sheet, i) != 0 || c == 0x3A && glued(sheet, i + 1);
            let dots = c == 0x2E && (i + 1 < sheet.len() && t.gap[i + 1] == gap::NONE && t.kind[i + 1] != kind::POINT || sheet.is_point(i - 1, 0x2E) || i + 1 < sheet.len() && sheet.is_point(i + 1, 0x2E));
            let foreign = t.gap[i - 1] == gap::OTHER;
            if !smiles && !dots && !foreign && !sheet.point(i - 1) {
                let mut fix = mark(c);
                if i + 1 < sheet.len() && t.gap[i + 1] == gap::NONE && t.is_word(i + 1) {
                    fix.push(b' ');
                }
                let mut f = between(sheet, note::SPACE_BEFORE, t.end[i - 1], t.end[i], SURE, &fix);
                f.args.push(mark(c));
                f.group = mark(c);
                out.push(f);
                continue;
            }
        }
        // a word hard against the comma before it
        if t.gap[i] == gap::NONE && t.is_word(i) && i >= 2 && sheet.point(i - 1) && matches!(t.point[i - 1], 0x2C | 0x3B | 0x3F | 0x21) && t.end[i - 1] - t.start[i - 1] == 1 && t.is_word(i - 2) && t.gap[i - 1] == gap::NONE {
            // &amp;
            if i >= 3 && sheet.is_point(i - 3, 0x26) {
                continue;
            }
            let mut fix = mark(t.point[i - 1]);
            fix.push(b' ');
            let mut f = between(sheet, note::SPACE_AFTER, t.start[i - 1], t.start[i], SURE, &fix);
            f.args.push(mark(t.point[i - 1]));
            f.group = f.args[0].clone();
            out.push(f);
        }
    }
}

// ---- marks that say it twice ----

/// Shortened words that keep their point before another mark: “Bring pens, paper,
/// etc.,” he said. None of them is a word or a name as well.
const KEEPS: &str = " etc inc ltd co corp llc plc jr sr esq esqrs mr mrs ms dr prof messrs mme mlle bros dept govt assn vs viz ibid lb lbs oz ozs cwt ft yd yds hr hrs approx vol vols pp mss sgt capt lt cpl pvt ave blvd st feb apr aug sept oct nov dec tue tues thu thurs fri ";
/// And some that can be words too. A point after these says nothing either way.
const MAY_KEEP: &str = " ed eds edit cit do ib id op loc inst ult prox seq seqq sqq sq ff sp spp var chap chaps sect secs art par pt pts bk col cols fol foll lit lib tit pub gent mag misc mins circ rt tr introd pref app ser sess dist deg diam wt bu doz gal qt mi mo wk wks yr yrs rd ex ad sub con pro math doc exam exams incog esp illus comp cts ct cap caps abs str km kg cm mm ml mph rpm am pm cent anon orig temp diss idem ";

fn doubled(desk: &Desk, sheet: &Sheet, out: &mut Vec<Finding>) {
    let t = &sheet.t;
    let mut i = 0;
    while i < sheet.len() {
        let c = t.point[i];
        if two_points(desk, sheet, i, out) || !sheet.point(i) || !matches!(c, 0x2C | 0x3B | 0x2E) || !sheet.point(i + 1) || t.gap[i + 1] != gap::NONE || t.end[i] - t.start[i] != 1 {
            i += 1;
            continue;
        }
        let d = t.point[i + 1];
        // ,, or ;, or .. but not ... and not .”
        let mut end = i + 1;
        while end < sheet.len() && sheet.point(end) && t.gap[end] == gap::NONE && t.point[end] == c {
            end += 1;
        }
        if c == 0x2E && end - i >= 3 {
            i = end;
            continue;
        }
        if d == c || matches!((c, d), (0x2C, 0x2E) | (0x2C, 0x3B) | (0x3B, 0x2C) | (0x2C, 0x3F) | (0x2E, 0x2C)) && t.end[i + 1] - t.start[i + 1] == 1 && i > 0 && (c != 0x2E || !ends_clipped(desk, sheet, i)) {
            let last = if d == c { end } else { i + 2 };
            let keep = if d == c || c == 0x2E { c } else { d };
            let mut f = sheet.finding(note::DOUBLED_POINT, i, last, LIKELY);
            f.fixes.push(mark(if matches!((c, d), (0x2E, 0x2C)) { 0x2C } else { keep }));
            out.push(f);
            i = last;
            continue;
        }
        i += 1;
    }
}

/// etc., and Mr., are as they should be, and so are Henry VIII., p., vol. xi., 5 lb.,
/// and what is no word at all without its point: esp.,
fn ends_clipped(desk: &Desk, sheet: &Sheet, i: usize) -> bool {
    let word = i - 1;
    if !sheet.t.is_word(word) || size(sheet, word) == 1 || sheet.t.has(word, flag::DOTTED) || sheet.t.has(word, flag::CAP) {
        return true;
    }
    let known = sheet.found(desk, word).whole;
    // 6 in., but not: he came in., and she left
    let inches = word > 0 && sheet.t.kind[word - 1] == kind::NUMBER && sheet.one_of(desk, word, " in ");
    let chapter = sheet.key(desk, word).iter().all(|b| b"ivxlc".contains(b));
    inches || chapter || is_clipped(sheet.key(desk, word)) || sheet.one_of(desk, word, KEEPS) || sheet.one_of(desk, word, MAY_KEEP) || known == NONE || !desk.book.lexicon.is(known, kinds::WORD)
}

/// He left the house.. She stayed at home. Two points together are one too many, or
/// one too few when the sentence goes on.
fn two_points(desk: &Desk, sheet: &Sheet, i: usize, out: &mut Vec<Finding>) -> bool {
    let t = &sheet.t;
    if i == 0 || !sheet.is_point(i, 0x2E) || size(sheet, i) != 2 || !glued(sheet, i) {
        return false;
    }
    let closes = |k: usize| sheet.point(k) && (t.has(k, flag::CLOSES) || is_closing_bracket(t.point[k]));
    let mut next = i + 1;
    while glued(sheet, next) && closes(next) {
        next += 1;
    }
    // 0..9, a..z and ../ are for machines
    let word = |k: usize| t.is_word(k) && size(sheet, k) > 1;
    if sheet.point(i - 1) && !closes(i - 1) || glued(sheet, next) && !(next == i + 1 && word(i - 1) && word(next)) {
        return false;
    }
    let mut fixes = [b".".to_vec(), "…".as_bytes().to_vec()];
    if glued(sheet, next) {
        fixes[0].push(b' ');
        fixes[1].push(b' ');
    }
    // he waited.. and went on waiting
    if t.is_word(next) && !t.has(next, flag::CAP) && !sheet.one_of(desk, i - 1, KEEPS) {
        fixes.swap(0, 1);
    }
    let mut f = sheet.finding(note::DOUBLED_POINT, i, i + 1, LIKELY);
    f.fixes.extend(fixes);
    // some write them all the time, and may want to keep them all
    f.group = b"..".to_vec();
    out.push(f);
    true
}

// ---- “Go.” he said ----

const TAGS: &str = " said says asked asks replied replies cried cries whispered whispers shouted shouts answered answers muttered mutters murmured murmurs called calls added adds continued continues yelled yells screamed snapped sighed growled laughed exclaimed demanded insisted repeated agreed admitted announced declared began went explained told thought hissed groaned moaned sobbed stammered suggested warned wondered wonders enquired enquires inquired inquires queried smiled nodded shrugged grinned chuckled ";
const WHO: &str = " he she they i we it ";
/// Before these the speech ends in a question mark.
const ASKS: &str = " asked asks wondered wonders enquired enquires inquired inquires queried ";
/// These can do without the speech: “I like him.” She laughed.
const ALONE: &str = " laughed sighed began went continued continues agreed growled groaned moaned sobbed screamed cried cries smiled nodded shrugged grinned chuckled ";
/// These take a thing or a person as well: “The best man” called the police.
const TAKES: &str = " told called calls thought began went continued continues added adds repeated ";
/// And these nothing but words, so that a noun after them is the one who spoke.
const SPEAKS: &str = " said says replied replies cried cries whispered whispers shouted shouts muttered mutters murmured murmurs yelled yells screamed snapped sighed growled laughed exclaimed hissed groaned moaned sobbed stammered ";

fn speech(desk: &Desk, sheet: &Sheet, out: &mut Vec<Finding>) {
    let t = &sheet.t;
    for i in 1..sheet.len() {
        if !t.has(i, flag::CLOSES) || t.gap[i] != gap::NONE || i + 2 >= sheet.len() || t.gap[i + 1] != gap::SPACE {
            continue;
        }
        // who is speaking, and the word for it
        let who = sheet.one_of(desk, i + 1, WHO);
        let named = t.is_word(i + 1) && t.has(i + 1, flag::CAP) && !who;
        let verb = if sheet.one_of(desk, i + 1, TAGS) {
            i + 1
        } else if (who || named) && sheet.one_of(desk, i + 2, TAGS) {
            i + 2
        } else {
            continue;
        };
        // said Tom; and not: he told him, he called for, he thought of
        let after = if verb == i + 1 { speaker(desk, sheet, verb + 1) } else { None };
        if after.is_none() && verb + 1 < sheet.len() && sheet.one_of(desk, verb, TAKES) && !sheet.point(verb + 1) && !sheet.tagged(verb + 1, &[RB, IN, TO]) {
            continue;
        }
        let small_tag = !t.has(i + 1, flag::CAP);
        let raised = who && !small_tag && !sheet.one_of(desk, i + 1, " i ");
        let end = i - 1;
        let c = if sheet.point(end) { t.point[end] } else { 0 };
        // “It is late.” He said that he would go; “I like him.” She laughed: each a
        // sentence of its own
        let next = skip_adverbs(sheet, verb + 1);
        let ends = next >= sheet.len() || sheet.tag(next) == STOP;
        let alone = !small_tag && (!ends || sheet.one_of(desk, verb, ALONE));
        if c == 0x2E && size(sheet, end) == 1 {
            // “Bring pens, paper, etc.” he said
            let kept = end > 0 && sheet.one_of(desk, end - 1, KEEPS);
            if end == 0 || sheet.is_point(end - 1, 0x2E) || t.has(end - 1, flag::DOTTED) || alone || !small_tag && verb == i + 1 || kept && !is_tag(desk, sheet, i, verb, after) {
                continue;
            }
            let asked = sheet.one_of(desk, verb, ASKS) || speech_asks(desk, sheet, i);
            let mut f = sheet.finding(if asked { note::QUESTION } else { note::SAID_COMMA }, end, i + 1, if who && small_tag { SURE } else { LIKELY });
            let mut fix = if kept { b".".to_vec() } else { Vec::new() };
            fix.push(if asked { b'?' } else { b',' });
            fix.extend_from_slice(sheet.bytes(i));
            // the tag goes on with the sentence
            if raised {
                f.to = t.end[i + 1];
                fix.push(b' ');
                fix.extend_from_slice(&small(sheet.bytes(i + 1)));
            }
            f.fixes.push(fix);
            f.args.push(sheet.slice(i + 1, verb + 1).to_vec());
            f.group = if asked { b"question".to_vec() } else { b"said".to_vec() };
            out.push(f);
        } else if raised && (c == 0x2C || !alone && matches!(c, 0x21 | 0x3F)) {
            let mut f = sheet.finding(note::SAID_CAPITAL, i + 1, i + 2, if c == 0x2C { SURE } else { LIKELY });
            f.fixes.push(small(sheet.bytes(i + 1)));
            f.args.push(sheet.bytes(i + 1).to_vec());
            f.group = b"said".to_vec();
            out.push(f);
        } else if t.is_word(end) && !matches!(t.point[i], 0x27 | 0x2019) && !t.has(end, flag::TAIL) && starts_with_speech(sheet, i) && is_tag(desk, sheet, i, verb, after) {
            let mut f = sheet.finding(note::SAID_MISSING, end, i + 1, LIKELY);
            let mut fix = sheet.bytes(end).to_vec();
            // “Where to” asked Tom; “I like him” She laughed.
            fix.push(if sheet.one_of(desk, verb, ASKS) || speech_asks(desk, sheet, i) {
                b'?'
            } else if !small_tag && sheet.one_of(desk, verb, ALONE) {
                b'.'
            } else {
                b','
            });
            fix.extend_from_slice(sheet.bytes(i));
            f.fixes.push(fix);
            f.group = b"said".to_vec();
            out.push(f);
        }
    }
}

/// The one who spoke, after the word for it: said Tom, said Mr. Smith, said she, said
/// the old man.
#[derive(Clone, Copy)]
struct Speaker {
    /// The token after the last word of it.
    to: usize,
    /// Tom or she, and not the old man.
    named: bool,
    /// She, he, they: never the one who is told.
    who: bool,
}

fn speaker(desk: &Desk, sheet: &Sheet, i: usize) -> Option<Speaker> {
    if sheet.one_of(desk, i, " he she i we they ") {
        return Some(Speaker { to: i + 1, named: true, who: true });
    }
    // “The Times” said Monday
    if sheet.one_of(desk, i, " monday tuesday wednesday thursday friday saturday sunday ") {
        return None;
    }
    let named = sheet.is_name(i);
    let mut to = i;
    if named {
        loop {
            to += 1;
            // Mr. Smith, J. Smith, Tom and Mara, Mary-Ann
            let joined = sheet.one_of(desk, to, " and ")
                || sheet.is_point(to, 0x2E) && (size(sheet, to - 1) == 1 || is_clipped(sheet.key(desk, to - 1)))
                || sheet.is_point(to, 0x2D) && glued(sheet, to) && glued(sheet, to + 1);
            if joined && sheet.is_name(to + 1) {
                to += 1;
            } else if !sheet.is_name(to) {
                break;
            }
        }
        // Tom's mother
        if sheet.tag(to - 1) != NPS {
            return Some(Speaker { to, named, who: false });
        }
    } else if sheet.one_of(desk, i, " the a an his her my our their its your one another ") {
        to = i + 1;
    } else {
        return None;
    }
    let mut k = to;
    while k < to + 5 && sheet.tagged(k, &[JJ, JJR, JJS, CD, NN, NNS, NNP, NNPS, NPS, VBN, VBG]) {
        k += 1;
    }
    // the man smiling
    while k > to && !is_noun(sheet.tag(k - 1)) {
        k -= 1;
    }
    if k > to { Some(Speaker { to: k, named, who: false }) } else { None }
}

fn skip_adverbs(sheet: &Sheet, mut i: usize) -> usize {
    while sheet.tag(i) == RB {
        i += 1;
    }
    i
}

/// Do the words after the speech that closes at `i` say who spoke, and no more? The
/// tag ends there, or goes on with an adverb, a participle or a preposition. In “The
/// Times” said the report was wrong it is the paper that speaks.
fn is_tag(desk: &Desk, sheet: &Sheet, i: usize, verb: usize, after: Option<Speaker>) -> bool {
    let next = skip_adverbs(sheet, match after {
        Some(speaker) => speaker.to,
        None => verb + 1,
    });
    let ends = next >= sheet.len() || sheet.point(next) && !sheet.is_point(next, 0x2D);
    let words = title_words(desk, sheet, i);
    let Some(speaker) = after else {
        // “Go” he said; and “Tiny” Smith said he would, which is a name
        return verb > i + 1 && !is_finite(sheet.tag(next)) && (words == 0 || ends || sheet.one_of(desk, i + 1, WHO));
    };
    if sheet.t.has(verb, flag::CAP) || !speaker.who && sheet.one_of(desk, verb, TAKES) && !(speaker.named && (words == 0 || words == 1 && ends)) {
        return false;
    }
    // “Go” said Tom, “The Times” asked Tom
    if words > 0 && !speaker.who && !sheet.one_of(desk, verb, SPEAKS) && !(speaker.named && words == 1 && ends) {
        return false;
    }
    ends || goes_on(desk, sheet, next, words > 0)
}

/// How many words a title has that fills the marks which close at `i`: all but the
/// small ones have a capital. 0 for any other words; one alone may always be a title.
fn title_words(desk: &Desk, sheet: &Sheet, i: usize) -> usize {
    let t = &sheet.t;
    let mut n = 0;
    let mut k = i;
    let mut plain = false;
    while k > 0 && !t.has(k - 1, flag::OPENS) {
        k -= 1;
        if t.is_word(k) {
            plain |= !t.has(k, flag::CAP) && (n == 0 || !sheet.one_of(desk, k, " a an the and or of in on at to for with from by "));
            n += 1;
        }
    }
    if plain && n > 1 { 0 } else { n }
}

/// Can a tag go on with the words from `i`? `title` when what was said may be one.
fn goes_on(desk: &Desk, sheet: &Sheet, i: usize, title: bool) -> bool {
    let clause = |k: usize| sheet.tagged(k, &[WRB, WP, WDT, CC]) || sheet.one_of(desk, k, " as while because though although until ") || sheet.one_of(desk, k, " after before since ") && sheet.tag(k + 1) == PRP;
    if sheet.one_of(desk, i, " that if whether than ") || sheet.tag(i) == TO && sheet.tag(i + 1) == VB {
        return false;
    }
    if !sheet.tagged(i, &[IN, TO, VBG, VBN]) && (title || !clause(i)) {
        return false;
    }
    // the report on the war was wrong: but as he left is a clause of its own
    for k in i..sheet.len() {
        if sheet.point(k) && !sheet.is_point(k, 0x2D) || clause(k) {
            break;
        }
        if is_finite(sheet.tag(k)) {
            return false;
        }
    }
    true
}

/// Where the speech that closes at `i` opens.
fn opened_at(sheet: &Sheet, i: usize) -> Option<usize> {
    (0..i).rev().find(|&k| sheet.t.has(k, flag::OPENS))
}

/// Did the speech that ends at `i` open a sentence? A word in quotation marks in
/// the middle of one is not speech.
fn starts_with_speech(sheet: &Sheet, i: usize) -> bool {
    match opened_at(sheet, i) {
        Some(k) => i - k > 1 && (k == 0 || sheet.point(k - 1)),
        None => false,
    }
}

/// “Where are you going” he said: do the last words of the speech ask?
fn speech_asks(desk: &Desk, sheet: &Sheet, i: usize) -> bool {
    let Some(open) = opened_at(sheet, i) else { return false };
    let from = first_word(sheet, sheet.sentence(i).0.max(open + 1), i);
    asks(desk, sheet, from, last_word(sheet, from, i)) > 0
}

// ---- brackets and quotation marks ----

fn brackets(sheet: &Sheet, out: &mut Vec<Finding>) {
    let mut open: Vec<usize> = Vec::new();
    // the last smile, which may do for a bracket as well: (like this :)
    let mut smiled = 0;
    for i in 0..sheet.len() {
        if !sheet.point(i) {
            continue;
        }
        let c = sheet.t.point[i];
        if is_opening_bracket(c) {
            open.push(i);
        } else if is_closing_bracket(c) {
            if is_mouth(sheet, i) {
                smiled = i;
            } else if open.pop().is_none() && !counts(sheet, i) && !is_ellipsis(sheet, 0) {
                let mut f = sheet.finding(note::UNOPENED, i, i + 1, LIKELY);
                f.args.push(b"bracket".to_vec());
                f.fixes.push(Vec::new());
                out.push(f);
            }
        }
    }
    // a text that breaks off (like this one ...
    if sheet.is_empty() || is_ellipsis(sheet, sheet.len() - 1) {
        return;
    }
    for i in open {
        if i < smiled || is_mouth(sheet, i) || smiles_back(sheet, i) {
            continue;
        }
        let mut f = sheet.finding(note::UNCLOSED, i, i + 1, LIKELY);
        f.args.push(b"bracket".to_vec());
        out.push(f);
    }
}

/// Does the bracket at `i` stand alone, as in a), 100), iii) and 2b)?
fn counts(sheet: &Sheet, i: usize) -> bool {
    if i == 0 || sheet.point(i - 1) {
        return i > 0;
    }
    glued(sheet, i) && (i == 1 || is_count(sheet.bytes(i - 1)) && (!glued(sheet, i - 1) || sheet.point(i - 2)))
}

fn is_count(word: &[u8]) -> bool {
    let digits = word.iter().filter(|b| b.is_ascii_digit()).count();
    let small = |b: &u8| b | 0x20;
    match word.len() - digits {
        0 => digits <= 3,
        // c, 12a, b2
        1 => digits == 0 || digits <= 2 && word.iter().any(|b| (b'a'..=b'h').contains(&small(b))),
        // cc
        2 if digits == 0 && word[0] == word[1] => true,
        _ => word.iter().all(|b| matches!(small(b), b'i' | b'v' | b'x')),
    }
}

/// An opening speech mark that nothing closes. The next paragraph may go on with
/// the speech, so the whole piece decides.
pub fn unclosed_speech(sheet: &Sheet) -> Option<usize> {
    let mut open = None;
    for i in 0..sheet.len() {
        if !sheet.point(i) {
            continue;
        }
        if sheet.t.point[i] == OPENING {
            open = Some(i);
        } else if sheet.t.point[i] == CLOSING {
            open = None;
        }
    }
    open
}

// ---- newly-formed ----

fn hyphen(desk: &Desk, sheet: &Sheet, out: &mut Vec<Finding>) {
    let t = &sheet.t;
    for i in 1..sheet.len().saturating_sub(1) {
        if !sheet.is_point(i, 0x2D) || t.gap[i] != gap::NONE || t.gap[i + 1] != gap::NONE || !t.is_word(i - 1) || !t.is_word(i + 1) {
            continue;
        }
        let key = sheet.key(desk, i - 1);
        if key.len() < 5 || !key.ends_with(b"ly") || i >= 2 && t.gap[i - 1] == gap::NONE {
            continue;
        }
        let row = sheet.r.row[i - 1] as usize;
        let can = |tag: u8| desk.words.prior[row * WORDS + tag as usize] < 72;
        if can(JJ) || can(NN) || t.has(i - 1, flag::CAP) && !t.has(i - 1, flag::START) || !can(RB) || !matches!(sheet.tag(i + 1), VBN | JJ | VBG) {
            continue;
        }
        let mut f = sheet.finding(note::NO_HYPHEN, i - 1, i + 2, LIKELY);
        let mut fix = sheet.bytes(i - 1).to_vec();
        fix.push(b' ');
        fix.extend_from_slice(sheet.bytes(i + 1));
        f.fixes.push(fix);
        f.group = key.to_vec();
        out.push(f);
    }
}

// ---- does it ask? ----

const ASKING: &str = " do does did is are was were am can could will would shall should have has had don't doesn't didn't isn't aren't wasn't weren't can't couldn't won't wouldn't shouldn't haven't hasn't hadn't ";
const WHAT: &str = " what why how where when who which whose ";

fn last_word(sheet: &Sheet, from: usize, to: usize) -> usize {
    let mut i = to;
    while i > from && sheet.point(i - 1) {
        i -= 1;
    }
    i
}

fn question(desk: &Desk, sheet: &Sheet, from: usize, to: usize, out: &mut Vec<Finding>) {
    let a = first_word(sheet, from, to);
    let end = last_word(sheet, a, to);
    // a single full stop right after the last word, and not Co.? either; and a sentence
    // that starts with its first word: ... where the sea is cold.
    if end >= to || a > from && is_ellipsis(sheet, a - 1) || !sheet.is_point(end, 0x2E) || size(sheet, end) != 1 || end + 1 < to && is_stop(sheet.t.point[end + 1]) {
        return;
    }
    let sure = asks(desk, sheet, a, end);
    if sure == 0 {
        return;
    }
    let mut f = sheet.finding(note::QUESTION, end, end + 1, sure);
    // do you need pens, paper, etc.?
    f.fixes.push(if sheet.one_of(desk, end - 1, KEEPS) { b".?".to_vec() } else { b"?".to_vec() });
    f.group = b"question".to_vec();
    out.push(f);
}

/// Do the words from `a` to `end` ask, by their order? Then how sure that is, or 0.
fn asks(desk: &Desk, sheet: &Sheet, a: usize, end: usize) -> u8 {
    if end <= a + 2 {
        return 0;
    }
    let mut verb = a;
    let what = sheet.one_of(desk, a, WHAT);
    if what {
        verb = a + 1;
        // how many people do; what time is
        while verb < a + 4 && verb < end && sheet.tagged(verb, &[JJ, RB, NN, NNS]) && !sheet.one_of(desk, verb, ASKING) {
            verb += 1;
        }
    }
    if verb + 1 >= end || !sheet.one_of(desk, verb, ASKING) {
        return 0;
    }
    let after = verb + 1;
    let subject = sheet.one_of(desk, after, " i you he she it we they there this that these those ");
    if !subject && !(what && sheet.tagged(after, &[DT, PRPS, NNP])) {
        return 0;
    }
    // do it now, have that one, had it for years, do not go, don't you worry
    if !what && (sheet.one_of(desk, verb, " do have had ") && sheet.one_of(desk, after, " it that this these those ") || sheet.one_of(desk, verb, " don't ") && sheet.one_of(desk, after + 1, " worry dare ever forget go let think you ")) {
        return 0;
    }
    // which is a pity; would that we could, would he had stayed; will Tom
    if !subject && sheet.one_of(desk, a, " which ") && sheet.one_of(desk, verb, " is are was were has have had ") || sheet.one_of(desk, verb, " would ") && (sheet.one_of(desk, after, " that ") || sheet.one_of(desk, after + 1, " had were ")) || sheet.one_of(desk, verb, " will ") && !subject {
        return 0;
    }
    // had he known, were I you, should you need help: a condition, if more follows
    let condition = !what && sheet.one_of(desk, verb, " had hadn't were weren't should shouldn't ");
    let supposed = sheet.one_of(desk, verb, " were ") && sheet.one_of(desk, after, " i he she it ") || sheet.one_of(desk, verb, " should ") && sheet.one_of(desk, after, " you that this these those ");
    if condition && (supposed || main_clause(desk, sheet, verb, end)) {
        return 0;
    }
    // what is more, what it was: more than one verb with a tense says it is a clause
    let mut finite = 0;
    for i in a..end {
        if sheet.point(i) && sheet.tag(i) != COMMA && !sheet.is_point(i, 0x2D) || sheet.speech(i) != sheet.speech(a) {
            return 0;
        }
        // did I but know; would you return, we could; do you know, I like it
        if sheet.tag(i) == COMMA && (condition || i == after + 2 && sheet.one_of(desk, verb, " do ") || sheet.one_of(desk, verb, " did would could should ")) || i == after + 1 && sheet.one_of(desk, i, " but ") {
            return 0;
        }
    }
    let helped = !sheet.one_of(desk, verb, " is are was were isn't aren't wasn't weren't have has had haven't hasn't hadn't ");
    for i in after..end {
        // where did you put it: the plain form, though it could be the past
        let plain = helped && i > after && i < after + 3 && is_form(desk, word(desk, sheet, i), form::PLAIN);
        if is_finite(sheet.tag(i)) && !plain {
            finite += 1;
        }
        if sheet.tag(i) == COMMA && what {
            return 0;
        }
    }
    if what && finite > 0 {
        return 0;
    }
    if what || finite > 0 || condition { LIKELY } else { SURE }
}

/// Should you need help call me; had he known he would have come: after the clause
/// that `verb` opens, does another begin?
fn main_clause(desk: &Desk, sheet: &Sheet, verb: usize, end: usize) -> bool {
    // when he comes: a clause below has a verb of its own
    let mut below = 0;
    let mut helps = sheet.one_of(desk, verb, " should shouldn't ");
    for i in verb + 2..end {
        let tag = sheet.tag(i);
        let bare = tag == VB || helps && i < verb + 4 && is_form(desk, word(desk, sheet, i), form::PLAIN) && is_verb(tag);
        if sheet.tagged(i, &[WDT, WP, WRB]) || sheet.one_of(desk, i, " that if because as while until before after since though although whether ") {
            below += 1;
        } else if bare {
            // we should leave, and go home
            if !helps && !sheet.tagged(i - 1, &[TO, CC, RB]) {
                return true;
            }
            helps = false;
        } else if is_finite(tag) {
            if below == 0 {
                return true;
            }
            below -= 1;
        } else if sheet.one_of(desk, i, " please ") {
            return true;
        }
    }
    false
}

// ---- commas between clauses ----

const UNDER: &str = " if when because although while as since after before once until unless whereas though whenever wherever whatever however whoever whether that which who whom whose where why how what than like so either neither not lest given provided supposing ";
const THINKS: &str = " said says say think thinks thought know knows knew believe believed feel feels felt suppose guess guessed hope hoped mean means meant see saw hear heard imagine swear swore bet wish wished told tell asked replied cried whispered answered seems seemed appears appeared remember understand fear feared ";

/// Someone who does something, right here: he goes, the dog barked.
fn clause(desk: &Desk, sheet: &Sheet, i: usize, to: usize) -> usize {
    if i + 1 >= to || !sheet.t.is_word(i) {
        return 0;
    }
    let mut j = i;
    if sheet.one_of(desk, i, " i he she it we they you this that there ") && sheet.tagged(i, &[PRP, DT, EX]) {
        j += 1;
    } else if sheet.tagged(i, &[PRV]) {
        return i + 1;
    } else if sheet.tagged(i, &[DT, PRPS]) {
        j += 1;
        while j < to && j < i + 5 && sheet.tagged(j, &[JJ, NN, NNS, NNP]) && sheet.t.is_word(j) {
            j += 1;
        }
        if j == i + 1 || !is_noun(sheet.tag(j - 1)) {
            return 0;
        }
    } else {
        return 0;
    }
    while j < to && j < i + 7 && sheet.tag(j) == RB {
        j += 1;
    }
    if j >= to || !sheet.t.is_word(j) || !is_finite(sheet.tag(j)) {
        return 0;
    }
    // her shadow distorted on the blind: it may be no verb of its own
    if sheet.tag(j) == VBD && sheet.r.sure[j] < 450 && !sheet.tagged(i, &[PRP]) && desk.words.prior[sheet.r.row[j] as usize * WORDS + VBN as usize] < 80 {
        return 0;
    }
    j + 1
}

fn has_verb(sheet: &Sheet, from: usize, to: usize) -> bool {
    for i in from..to {
        if is_finite(sheet.tag(i)) {
            return true;
        }
    }
    false
}

fn splice(desk: &Desk, sheet: &Sheet, from: usize, to: usize, out: &mut Vec<Finding>) {
    let a = first_word(sheet, from, to);
    let mut commas = 0;
    for i in a..to {
        if sheet.tag(i) == COMMA {
            commas += 1;
        }
    }
    // three or more short ones make a list: I came, I saw, I conquered
    if commas == 0 || commas > 2 || a >= to || sheet.speech(a) {
        return;
    }
    // the sooner it is done, the better I shall like it
    if sheet.one_of(desk, a, " the ") && sheet.tagged(a + 1, &[JJR, RBR]) || sheet.one_of(desk, a, UNDER) || sheet.tagged(a, &[VBG, VBN, IN, TO, WRB, WP, WDT, UH, VB]) || sheet.sort == sort::VERSE {
        return;
    }
    let first = clause(desk, sheet, a, to);
    if first == 0 {
        return;
    }
    for i in first + 1..to.saturating_sub(3) {
        if sheet.tag(i) != COMMA {
            // the clause ends at any other mark
            if sheet.point(i) && !sheet.is_point(i, 0x2D) || sheet.t.is_word(i) && sheet.one_of(desk, i, UNDER) && commas > 1 {
                return;
            }
            continue;
        }
        // it was late, however, we went
        let however = sheet.one_of(desk, i + 1, " however therefore moreover furthermore nevertheless consequently ") && sheet.tag(i + 2) == COMMA;
        let b = if however { i + 3 } else { i + 1 };
        let second = clause(desk, sheet, b, to);
        if second == 0 || sheet.tagged(i - 1, &[IN, TO, CC, DT, PRPS]) {
            return;
        }
        // the effect, I must say, was fine; and a list: he ran, he fell, and he got up
        let remark = sheet.one_of(desk, b, " i i'm i'd i'll ") && (b + 1..(b + 4).min(to)).any(|k| listed(THINKS, sheet.key(desk, k)) || sheet.one_of(desk, k, " assuming warn dare admit confess "));
        if remark || commas > 1 && !however {
            return;
        }
        let (left, right) = (sheet.words(a, i), sheet.words(b, to));
        if left < 3 || right < 3 || !however && left + right < 7 {
            return;
        }
        // I think, he said, you know: a remark; and: isn't it, does he
        if listed(THINKS, sheet.key(desk, second - 1)) || listed(THINKS, sheet.key(desk, first - 1)) && !however || sheet.one_of(desk, b, " that this there ") && !sheet.tagged(b, &[DT, EX]) {
            return;
        }
        // in the middle, a clause under another: the man who came, he said
        let mut under = false;
        for k in first..i {
            under |= sheet.tag(k) == CC && sheet.tagged(k + 1, &[IN, VBG, WRB, RB]);
            under |= sheet.tagged(k, &[WDT, WP, WRB]) || sheet.one_of(desk, k, " if when because although while unless until though whether that ");
        }
        if under || i + 1 < to && sheet.speech(i) != sheet.speech(i + 1) {
            return;
        }
        let mut f = sheet.finding(note::SPLICE, i, i + 1, if however { LIKELY } else { PERHAPS });
        f.fixes.push(b";".to_vec());
        if !however {
            // a full stop, and the next word takes a capital
            f.to = sheet.t.end[b];
            let mut next = sheet.bytes(b).to_vec();
            let mut semi = b"; ".to_vec();
            semi.extend_from_slice(&next);
            f.fixes[0] = semi;
            crate::lexicon::raise(&mut next);
            let mut stop = b". ".to_vec();
            stop.extend_from_slice(&next);
            f.fixes.push(stop);
            let mut and = b", and ".to_vec();
            and.extend_from_slice(sheet.bytes(b));
            f.fixes.push(and);
        }
        f.group = b"splice".to_vec();
        out.push(f);
        return;
    }
}

/// When he came we left.
fn opening(desk: &Desk, sheet: &Sheet, from: usize, to: usize, out: &mut Vec<Finding>) {
    let a = first_word(sheet, from, to);
    if a + 5 >= to || !sheet.one_of(desk, a, " if when because although while since after before once until unless whereas though whenever as ") || !sheet.tagged(a, &[IN, WRB, RB]) {
        return;
    }
    let first = clause(desk, sheet, a + 1, to);
    if first == 0 || listed(THINKS, sheet.key(desk, first - 1)) {
        return;
    }
    for i in first..to.min(first + 14) {
        // a point, or anything that could start a clause of its own, and we cannot say
        if sheet.point(i) || sheet.tagged(i, &[WDT, WP, WRB, CC, MD]) || sheet.one_of(desk, i, " that than as if because when before after until since though while so like ") {
            return;
        }
        if i == first && is_verb(sheet.tag(i)) {
            continue;
        }
        if sheet.one_of(desk, i, " i he she we they ") && i + 1 < to {
            let second = clause(desk, sheet, i, to);
            if second == 0 || is_verb(sheet.tag(i - 1)) && listed(THINKS, sheet.key(desk, i - 1)) || sheet.tagged(i - 1, &[IN, TO, DT, JJ, RB]) && sheet.tag(i - 1) != RB {
                return;
            }
            // the thing he wanted: the noun before may own the clause
            if is_noun(sheet.tag(i - 1)) && i + 2 < to && !sheet.tagged(second.min(to - 1), &[VB, VBN, VBG, DT, PRP, TO, IN, JJ, PRPS]) {
                return;
            }
            let mut f = sheet.finding(note::OPENING_COMMA, i - 1, i, if is_noun(sheet.tag(i - 1)) { PERHAPS } else { LIKELY });
            let mut fix = sheet.bytes(i - 1).to_vec();
            fix.push(b',');
            f.fixes.push(fix);
            f.group = b"opening".to_vec();
            out.push(f);
            return;
        }
    }
}

/// He wanted to go but she said no.
fn joining(desk: &Desk, sheet: &Sheet, from: usize, to: usize, out: &mut Vec<Finding>) {
    let a = first_word(sheet, from, to);
    let first = clause(desk, sheet, a, to);
    if first == 0 {
        return;
    }
    for i in first..to.saturating_sub(4) {
        if sheet.point(i) || sheet.tagged(i, &[WDT, WP, WRB]) || sheet.one_of(desk, i, " if that because when than ") {
            return;
        }
        if !sheet.one_of(desk, i, " but so yet and ") || sheet.tag(i) != CC && !sheet.one_of(desk, i, " so ") {
            continue;
        }
        if !sheet.one_of(desk, i + 1, " i he she it we they there ") || clause(desk, sheet, i + 1, to) == 0 {
            continue;
        }
        let and = sheet.one_of(desk, i, " and ");
        if sheet.words(a, i) < if and { 8 } else { 5 } || sheet.words(i + 1, to) < if and { 6 } else { 4 } {
            return;
        }
        // so he could: so that
        if sheet.one_of(desk, i, " so ") && sheet.one_of(desk, i + 2, " can could would will might may ") {
            return;
        }
        let mut f = sheet.finding(note::JOINING_COMMA, i - 1, i, PERHAPS);
        let mut fix = sheet.bytes(i - 1).to_vec();
        fix.push(b',');
        f.fixes.push(fix);
        f.args.push(sheet.bytes(i).to_vec());
        f.group = sheet.key(desk, i).to_vec();
        out.push(f);
        return;
    }
}

// ---- apple's and pears ----

fn plural_apostrophe(desk: &Desk, sheet: &Sheet, from: usize, to: usize, out: &mut Vec<Finding>) {
    for i in from..to {
        if !sheet.t.is_word(i) || !sheet.tagged(i, &[NPS, NVC]) || i + 1 >= to {
            continue;
        }
        let lexicon = &desk.book.lexicon;
        let key = sheet.key(desk, i);
        if !key.ends_with(b"'s") || sheet.t.has(i, flag::CAP) {
            continue;
        }
        // it's and let's are words of their own; apple's is known for the company
        let whole = sheet.found(desk, i).whole;
        let base = lexicon.find(&key[..key.len() - 2]);
        if base == NONE || whole != NONE && !lexicon.is(whole, kinds::NAME) || !lexicon.is(base, kinds::WORD) {
            continue;
        }
        let many = lexicon.plural(base);
        // it want's
        if i > from && sheet.t.gap[i] == gap::SPACE && lexicon.is_verb(base) && sheet.one_of(desk, i - 1, " he she it who which just also ") && !sheet.one_of(desk, i, " one's other's ") && sheet.tagged(i + 1, &[DT, PRP, PRPS, TO, IN, RB, VB, JJ, STOP, COMMA]) {
            let mut fix = show(desk, lexicon.verb(base, form::S, desk.dialect));
            if fix.is_empty() {
                continue;
            }
            like(sheet, i, i + 1, &mut fix);
            let mut x = sheet.finding(note::PLURAL_APOSTROPHE, i, i + 1, LIKELY);
            x.args.push(sheet.bytes(i).to_vec());
            x.fixes.push(fix);
            x.group = sheet.key(desk, i).to_vec();
            out.push(x);
            continue;
        }
        // two t's
        if sheet.t.end[i] - sheet.t.start[i] < 5 {
            continue;
        }
        if many == NONE || many == base || sheet.one_of(desk, i, " people's children's men's women's ") {
            continue;
        }
        // the dog's are barking; three book's on the table
        let counted = i > from && (sheet.tag(i - 1) == CD || sheet.one_of(desk, i - 1, " many several these those few different various some all both ")) && sheet.tagged(i + 1, &[STOP, COMMA, IN, CC, VBP, VBD, MD, TO, WDT, WP, RB, DT, PRP]);
        let plural = sheet.one_of(desk, i + 1, " are were have aren't weren't haven't ");
        if !counted && !plural {
            continue;
        }
        let mut fix = Vec::new();
        desk.book.lexicon.show(many, &mut fix);
        like(sheet, i, i + 1, &mut fix);
        let mut x = sheet.finding(note::PLURAL_APOSTROPHE, i, i + 1, if counted { LIKELY } else { PERHAPS });
        x.fixes.push(fix);
        x.args.push(sheet.bytes(i).to_vec());
        x.group = sheet.key(desk, i).to_vec();
        out.push(x);
    }
}

// ---- the last stop ----

fn full_stop(desk: &Desk, sheet: &Sheet, out: &mut Vec<Finding>) {
    if sheet.sort != sort::PARAGRAPH || sheet.len() < 6 {
        return;
    }
    let last = sheet.len() - 1;
    let n = sheet.t.sentences.len();
    let from = sheet.t.sentences[n - 2] as usize;
    if !sheet.t.is_word(last) || is_mouth(sheet, last) || sheet.t.has(last, flag::DOTTED) || !has_verb(sheet, from, last) || sheet.words(from, last + 1) < 5 || sheet.one_of(desk, last, " and or but the a an of to in with for from by ") {
        return;
    }
    let mut f = sheet.finding(note::FULL_STOP, last, last + 1, if n > 2 { LIKELY } else { PERHAPS });
    let mut fix = sheet.bytes(last).to_vec();
    fix.push(b'.');
    f.fixes.push(fix);
    f.group = b"stop".to_vec();
    out.push(f);
}
