//! The first pass: spelling, words written twice, capitals, and words written
//! for one another.

use crate::confuse::*;
use crate::findings::*;
use crate::lexicon::*;
use crate::pack::*;
use crate::sheet::*;
use crate::spell::*;
use crate::tagger::CANNOT;
use crate::tags::*;
use crate::text::*;
use crate::tokens::*;
use crate::vectors::*;
use crate::words::*;

/// Words that may well stand twice.
const AGAIN: &str = " so ha he hee hey now there many really far long great bye tut knock blah la na da ho hip hush yes oh ah wow well come wait never too much please etc ";
/// Words that stand twice without a thought: he had had enough; she gave her her coat.
const ALWAYS_AGAIN: &str = " that had her very no ";
/// Small words that can end one part of a sentence and open the next.
const MEETING: &str = " in on to for up out at by of about ";
const PREFIXES: &str = " un re non over under out mis pre anti counter super sub inter fore semi micro mega multi post mid co self ex pro neo pseudo quasi ultra hyper bi tri ";
const SUFFIXES: &str = " like less ness ish wise hood ship able fold ward wards most ful ism isms ist ists ";

/// Is this a word somebody made by the usual rules?
fn made(lexicon: &Lexicon, key: &[u8]) -> bool {
    let n = key.len();
    let known = |k: &[u8]| {
        let w = lexicon.find(k);
        w != NONE && k.len() >= 4 && lexicon.frequency(w) >= 62 && lexicon.is(w, kinds::WORD)
    };
    for cut in 2..n.saturating_sub(3) {
        if cut <= 7 && listed(PREFIXES, &key[..cut]) && known(&key[cut..]) {
            return true;
        }
        if n - cut <= 5 && listed(SUFFIXES, &key[cut..]) && known(&key[..cut]) {
            return true;
        }
    }
    // knoweth, goest, seemest
    if n > 5 && (key.ends_with(b"eth") || key.ends_with(b"est")) {
        let stem = &key[..n - 3];
        let mut with_e = stem.to_vec();
        with_e.push(b'e');
        for k in [stem, &with_e] {
            let w = lexicon.find(k);
            if w != NONE && lexicon.is_verb(w) {
                return true;
            }
        }
    }
    false
}

/// Small words that only English has.
const ENGLISH: &str = " the and of my his her with for from that this these those have had has your you she they them their its it were are been which would could should not but what when who how there than then our ";

/// Is token `i` in a run of words from some other language?
fn in_foreign_run(desk: &Desk, sheet: &Sheet, i: usize) -> bool {
    let lexicon = &desk.book.lexicon;
    let odd = |j: usize| {
        if !sheet.t.is_word(j) {
            return sheet.t.kind[j] == kind::FOREIGN;
        }
        let f = sheet.found(desk, j);
        if f.base == NONE { desk.slips.find(sheet.key(desk, j)) == NONE } else { lexicon.frequency(f.base) < 72 }
    };
    let (mut all, mut strange, mut english) = (0, 0, false);
    for j in i.saturating_sub(3)..(i + 4).min(sheet.len()) {
        if sheet.t.is_word(j) || sheet.t.kind[j] == kind::FOREIGN {
            all += 1;
            strange += odd(j) as usize;
            english |= sheet.one_of(desk, j, ENGLISH);
        }
    }
    if strange < 3 || strange * 2 <= all {
        return false;
    }
    // three misspelled words are not a language, unless they stand together
    let (mut a, mut b) = (i, i + 1);
    while a > 0 && odd(a - 1) {
        a -= 1;
    }
    while b < sheet.len() && odd(b) {
        b += 1;
    }
    !english || b - a >= 3
}

pub fn run(desk: &mut Desk, sheet: &Sheet, out: &mut Vec<Finding>, names: &mut Vec<Vec<u8>>) {
    for s in 0..sheet.t.sentences.len().saturating_sub(1) {
        let (from, to) = (sheet.t.sentences[s] as usize, sheet.t.sentences[s + 1] as usize);
        for i in from..to {
            if !sheet.t.is_word(i) {
                ordinal(sheet, i, out);
                continue;
            }
            let f = sheet.found(desk, i);
            if f.base == NONE || desk.slips.find(sheet.key(desk, i)) != NONE {
                unknown(desk, sheet, from, to, i, out, names);
            } else {
                capitals(desk, sheet, i, f, out);
                if !twice(desk, sheet, i, out) {
                    confused(desk, sheet, from, to, i, f, out);
                }
            }
        }
    }
    sentence_capitals(desk, sheet, out);
}

/// 2th, 21th, 112nd.
fn ordinal(sheet: &Sheet, i: usize, out: &mut Vec<Finding>) {
    let text = sheet.bytes(i);
    let n = text.len();
    if sheet.t.kind[i] != kind::NUMBER || n < 3 || !matches!(&text[n - 2..], b"st" | b"nd" | b"rd" | b"th") {
        return;
    }
    let mut k = 0;
    while k < n - 2 {
        if !is_digit(text[k] as u32) && text[k] != b',' {
            return;
        }
        k += 1;
    }
    let teen = n >= 4 && text[n - 4] == b'1';
    let end: &[u8] = match text[n - 3] {
        b'1' if !teen => b"st",
        b'2' if !teen => b"nd",
        b'3' if !teen => b"rd",
        _ => b"th",
    };
    if &text[n - 2..] == end {
        return;
    }
    let mut fix = text[..n - 2].to_vec();
    fix.extend_from_slice(end);
    let mut f = sheet.finding(note::WORD_FORM, i, i + 1, SURE);
    f.args.push(text.to_vec());
    f.args.push(fix.clone());
    f.fixes.push(fix);
    f.group = text.to_vec();
    out.push(f);
}

/// A word in small letters without its apostrophes.
fn only_letters(word: &[u8]) -> Vec<u8> {
    let mut key = Vec::new();
    key_of(word, &mut key);
    key.retain(|b| *b != b'\'');
    key
}

fn unknown(desk: &mut Desk, sheet: &Sheet, from: usize, to: usize, i: usize, out: &mut Vec<Finding>, names: &mut Vec<Vec<u8>>) {
    let t = &sheet.t;
    let row = sheet.r.row[i] as usize;
    let key = desk.words.key(row).to_vec();
    let (stem, _) = split_ending(&key);
    if desk.is_kept(&key) || desk.is_kept(&key[..stem]) || t.has(i, flag::DOTTED) || t.has(i, flag::INNER) {
        return;
    }
    // an', 'em, th': the apostrophe says that the letters were left out on purpose
    if key[0] == b'\'' || key[key.len() - 1] == b'\'' {
        return;
    }
    // t'kettle: how the North says the
    let clipped = key.starts_with(b"t'") && desk.book.lexicon.look_up(&key[2..]).base != NONE;
    if clipped && sheet.speech(i) {
        return;
    }
    let letters = {
        let (mut n, mut k) = (0, 0);
        while k < key.len() {
            k += decode(&key, k).1;
            n += 1;
        }
        n
    };
    if letters < 2 || letters > 38 {
        return;
    }
    let hyphened = (i > 0 && t.gap[i] == gap::NONE && sheet.is_point(i - 1, 0x2D)) || (i + 1 < sheet.len() && t.gap[i + 1] == gap::NONE && sheet.is_point(i + 1, 0x2D));
    if hyphened && (letters <= 3 || listed(PREFIXES, &key)) {
        return;
    }
    if t.has(i, flag::CAPS) && letters <= 5 {
        return;
    }
    let plain_letters = key.iter().all(|b| *b < 0x80);
    // A capital in the middle of a sentence: a name, unless it is a slip for one
    // we know.
    let name = sheet.is_name(i) && !t.has(i, flag::CAPS);
    if name {
        let stem = key[..stem].to_vec();
        if letters >= 5 && plain_letters {
            let mut close = Vec::new();
            near(&desk.book.lexicon, &desk.hands, &stem, 22, &mut close);
            let lexicon = &desk.book.lexicon;
            let mut best = Near { word: NONE, cost: 99 };
            for n in close {
                if lexicon.is(n.word, kinds::NAME) && !lexicon.is(n.word, kinds::SEEN | kinds::QUIET) && lexicon.frequency(n.word) >= 105 && n.cost < best.cost {
                    best = n;
                }
            }
            if best.word != NONE {
                let mut fix = Vec::new();
                lexicon.show(best.word, &mut fix);
                fix.extend_from_slice(&key[stem.len()..]);
                let mut f = sheet.finding(note::SPELLING, i, i + 1, PERHAPS);
                f.args.push(sheet.bytes(i).to_vec());
                curl(sheet, &mut fix);
                f.fixes.push(fix);
                f.group = key;
                out.push(f);
                return;
            }
        }
        if !names.contains(&stem) {
            names.push(stem);
        }
        return;
    }
    if made(&desk.book.lexicon, &key) || in_foreign_run(desk, sheet, i) {
        return;
    }
    let listed_slip = desk.slips.find(&key);
    let mut fixes: Vec<Vec<u8>> = Vec::new();
    let mut sure = LIKELY;
    if listed_slip != NONE {
        // `from, size` of the right spelling
        let at = u32_at(desk.slip_fixes, listed_slip as usize * 4) as usize;
        let size = desk.slip_fixes[at] as usize;
        fixes.push(desk.slip_fixes[at + 1..at + 1 + size].to_vec());
        sure = SURE;
    } else {
        let about = mean(&desk.words, &sheet.r, from, to, i);
        let place = Place { reading: &sheet.r, from, to, at: i };
        let list = guess(&desk.book, &desk.gap, &desk.hands, &mut desk.words, &key, Some(&place), &about, desk.dialect, t.has(i, flag::CAP), 5);
        if let Some(first) = list.first() {
            sure = if first.score > 330 && list.get(1).is_none_or(|g| g.score < first.score - 60) { SURE } else { LIKELY };
        }
        if clipped {
            fixes.push(key[2..].to_vec());
            sure = LIKELY;
        }
        for g in list {
            if fixes.len() < 5 && !fixes.contains(&g.text) {
                fixes.push(g.text);
            }
        }
    }
    if sheet.speech(i) {
        sure = sure.min(LIKELY);
        if fixes.is_empty() {
            return;
        }
    }
    // A capital that opens the sentence may be a name's.
    if t.has(i, flag::CAP) && fixes.is_empty() {
        return;
    }
    let mut f = sheet.finding(if fixes.is_empty() { note::UNKNOWN } else { note::SPELLING }, i, i + 1, if fixes.is_empty() { PERHAPS } else { sure });
    f.args.push(sheet.bytes(i).to_vec());
    for mut fix in fixes {
        like(sheet, i, i + 1, &mut fix);
        f.fixes.push(fix);
    }
    if f.fixes.first().is_some_and(|x| x.contains(&b' ')) {
        f.note = note::TWO_WORDS;
    }
    // didnt: nothing is wrong but the mark
    if f.fixes.first().is_some_and(|x| x.len() > key.len() && only_letters(x) == key) {
        f.note = note::APOSTROPHE;
    }
    f.group = key;
    out.push(f);
}

/// Names and initials of two or three letters that hardly mean anything else.
const SHORT_NAMES: &str = " uk tv dvd cd usa eu fbi cia pdf url bbc nhs gps dna rna css xml sql faq hiv tom bob ben sam tim jim joe dan ann ian amy eve leo mia zoe kim ron ted meg liz sue ";

fn capitals(desk: &Desk, sheet: &Sheet, i: usize, f: Found, out: &mut Vec<Finding>) {
    let t = &sheet.t;
    if t.has(i, flag::CAP | flag::INNER) || sheet.sort == sort::VERSE {
        return;
    }
    let key = sheet.key(desk, i);
    if t.has(i, flag::DOTTED) {
        return;
    }
    if listed(" i i'm i'll i've i'd ", key) {
        // i) and i. are ways to count
        let alone = |j: usize| sheet.t.is_word(j) && sheet.key(desk, j).len() == 1 && sheet.key(desk, j) != b"a";
        if t.gap[i] == gap::NONE && i > 0 && !sheet.t.has(i, flag::START) || i >= 2 && alone(i - 2) || i + 2 < sheet.len() && alone(i + 2) {
            return;
        }
        let counted = i + 1 < sheet.len() && t.gap[i + 1] == gap::NONE && (sheet.is_point(i + 1, 0x29) || (sheet.is_point(i + 1, 0x2E) && i == 0));
        if counted || in_foreign_run(desk, sheet, i) {
            return;
        }
        let mut x = sheet.finding(note::CAPITAL_I, i, i + 1, SURE);
        let mut fix = sheet.bytes(i).to_vec();
        fix[0] = b'I';
        x.fixes.push(fix);
        out.push(x);
        return;
    }
    let lexicon = &desk.book.lexicon;
    let k = lexicon.kinds(f.base);
    if k & (kinds::WORD | kinds::NAME) != kinds::NAME || k & (kinds::SEEN | kinds::RARE | kinds::QUIET) != 0 || lexicon.frequency(f.base) < 88 || desk.is_kept(key) {
        return;
    }
    if in_foreign_run(desk, sheet, i) {
        return;
    }
    let mut fix = Vec::new();
    lexicon.show(f.base, &mut fix);
    if fix.iter().all(|b| !b.is_ascii_uppercase()) {
        return;
    }
    // et al, le foie, ab workouts: short ones are too often something else
    if key.len() < 4 && !listed(SHORT_NAMES, key) {
        return;
    }
    fix.extend_from_slice(&key[if f.whole == NONE { split_ending(key).0 } else { key.len() }..]);
    curl(sheet, &mut fix);
    let mut x = sheet.finding(note::CAPITAL, i, i + 1, LIKELY);
    x.args.push(fix.clone());
    x.fixes.push(fix);
    x.group = key.to_vec();
    out.push(x);
}

fn sentence_capitals(desk: &Desk, sheet: &Sheet, out: &mut Vec<Finding>) {
    let t = &sheet.t;
    if sheet.sort != sort::PARAGRAPH && sheet.sort != sort::QUOTATION {
        return;
    }
    for i in 2..sheet.len() {
        if !t.is_word(i) || t.has(i, flag::CAP | flag::INNER) || t.gap[i] == gap::NONE || !t.is_word(i - 2) {
            continue;
        }
        let stop = sheet.point(i - 1) && matches!(t.point[i - 1], 0x2E | 0x3F | 0x21) && t.end[i - 1] - t.start[i - 1] == 1 && t.gap[i - 1] == gap::NONE;
        if !stop || t.has(i - 2, flag::DOTTED) {
            continue;
        }
        let full = t.point[i - 1] == 0x2E;
        let last = sheet.key(desk, i - 2);
        if full && (last.len() < 3 || is_clipped(last) || sheet.found(desk, i - 2).base == NONE) {
            continue;
        }
        // Oh! what a morning. Henry III. was dead.
        if t.has(i - 2, flag::CAPS) || !full && (sheet.tag(i - 2) == UH || i < 5) {
            continue;
        }
        // “Stop!” she said, and words such as iPhone, are as they should be.
        if !full && (sheet.speech(i - 2) != sheet.speech(i) || !sheet.speech(i)) {
            continue;
        }
        if desk.book.lexicon.is(sheet.found(desk, i).whole, kinds::SHOWN) {
            continue;
        }
        let mut f = sheet.finding(note::SENTENCE_CAPITAL, i, i + 1, LIKELY);
        let mut fix = sheet.bytes(i).to_vec();
        raise(&mut fix);
        f.fixes.push(fix);
        out.push(f);
    }
}

/// Do two parts of a sentence meet between the same words? The town he lived in in
/// 1990; when I saw it it was gone; what it is is a mess.
fn parts_meet(desk: &Desk, sheet: &Sheet, i: usize) -> bool {
    let key = sheet.key(desk, i);
    if i < 2 || !sheet.t.is_word(i - 2) && sheet.t.kind[i - 2] != kind::NUMBER {
        return false;
    }
    let after_verb = is_verb(sheet.tag(i - 2));
    if listed(MEETING, key) {
        // 29 in in circumference
        return after_verb || sheet.t.kind[i - 2] == kind::NUMBER;
    }
    if listed(" it you ", key) {
        return after_verb || listed(MEETING, sheet.key(desk, i - 2));
    }
    let (from, _) = sheet.sentence(i);
    listed(" is was do does did ", key) && (from..i - 1).any(|j| sheet.tagged(j, &[WP, WRB, WDT]))
}

fn twice(desk: &Desk, sheet: &Sheet, i: usize, out: &mut Vec<Finding>) -> bool {
    let t = &sheet.t;
    if i == 0 || !t.is_word(i - 1) || t.gap[i] == gap::NONE || sheet.r.row[i] == sheet.r.row[i - 1] && sheet.is_name(i) && sheet.is_name(i - 1) {
        return false;
    }
    let key = sheet.key(desk, i);
    if key != sheet.key(desk, i - 1) || key.len() == 1 && !listed(" a i ", key) || listed(ALWAYS_AGAIN, key) {
        return false;
    }
    // the The Nation; Vulpes vulpes; OR or NOT
    if t.has(i, flag::CAP) && !t.has(i - 1, flag::CAP) || !t.has(i, flag::CAP) && sheet.is_name(i - 1) || t.has(i, flag::CAPS) != t.has(i - 1, flag::CAPS) {
        return false;
    }
    let again = listed(AGAIN, key);
    let small = again || listed(MEETING, key) || sheet.tag(i) == CD;
    // a sit-in in April; in in-depth talks; one one-hundredth
    let glued = |j: usize| j < sheet.len() && t.gap[j] == gap::NONE && sheet.is_point(j, 0x2D);
    if small && (glued(i + 1) || i > 1 && t.gap[i - 1] == gap::NONE && sheet.is_point(i - 2, 0x2D)) {
        return false;
    }
    if in_foreign_run(desk, sheet, i) {
        return false;
    }
    let sure = if !again {
        if parts_meet(desk, sheet, i) { PERHAPS } else { SURE }
    } else if sheet.speech(i) {
        return false;
    } else {
        PERHAPS
    };
    let mut f = sheet.finding(note::TWICE, i - 1, i + 1, sure);
    f.args.push(sheet.bytes(i).to_vec());
    f.fixes.push(sheet.bytes(i - 1).to_vec());
    f.group = key.to_vec();
    out.push(f);
    true
}

/// `count`, then where each set's note starts, then the notes.
fn set_note<'p>(sets: &'p [u8], set: usize) -> &'p [u8] {
    if sets.len() < 4 || set >= u32_at(sets, 0) as usize {
        return &[];
    }
    let at = u32_at(sets, 4 + set * 4) as usize;
    let size = u16_at(sets, at) as usize;
    &sets[at + 2..at + 2 + size]
}

/// What the set that holds both words says about them, if one does.
pub fn told_apart<'p>(desk: &Desk<'p>, written: u32, meant: u32) -> &'p [u8] {
    let c = desk.confusables;
    let first = c.first(written);
    if first == NONE || meant == NONE {
        return b"";
    }
    let mut at = first as usize;
    while at < c.count() && c.field(at, 0) == written {
        let base = c.field(at, 4) - c.field(at, 2);
        for other in 0..c.field(at, 3) {
            if c_word(&c, (base + other) as usize) == meant {
                return set_note(desk.sets, c.field(at, 1) as usize);
            }
        }
        at += 1;
    }
    b""
}

fn confused(desk: &mut Desk, sheet: &Sheet, from: usize, to: usize, i: usize, f: Found, out: &mut Vec<Finding>) {
    if f.whole == NONE || to - from < 3 || sheet.is_name(i) || sheet.t.has(i, flag::CAPS) {
        return;
    }
    let first = desk.confusables.first(f.whole);
    if first == NONE || desk.is_kept(sheet.key(desk, i)) {
        return;
    }
    let t = &sheet.t;
    let glued = |j: usize| j < sheet.len() && t.gap[j] == gap::NONE && sheet.is_point(j, 0x2D);
    if glued(i + 1) || (i > 0 && glued(i - 1) && t.gap[i] == gap::NONE) {
        return;
    }
    let near = neighbours(&sheet.r, from, to, i);
    let about = mean(&desk.words, &sheet.r, from, to, i);
    let c = desk.confusables;
    let mut best = (0, NONE, 0usize);
    let mut at = first as usize;
    while at < c.count() && c.field(at, 0) == f.whole {
        let (set, member, count, row) = (c.field(at, 1) as usize, c.field(at, 2) as usize, c.field(at, 3) as usize, c.field(at, 4) as usize);
        at += 1;
        let base = row - member;
        let own = c.score(row, &desk.words, &near, &about);
        for other in 0..count {
            if other == member {
                continue;
            }
            let margin = c.margin(set, member, other);
            if margin >= 32767 {
                continue;
            }
            let lead = c.score(base + other, &desk.words, &near, &about) - own;
            if lead > margin && lead - margin > best.0 {
                best = (lead - margin, (base + other) as u32, set);
            }
        }
    }
    if best.1 == NONE {
        return;
    }
    let word = c_word(&c, best.1 as usize);
    let mut fix = Vec::new();
    desk.book.lexicon.show(word, &mut fix);
    if !still_reads(desk, sheet, from, to, i, &fix) {
        return;
    }
    // of you're is never right; as you're meeting them is
    if fix.contains(&b'\'') && i > from && sheet.one_of(desk, i - 1, " of in on with from by at into under over through upon within against between inside across beneath behind above around beyond near toward towards ")
        || desk.words.key(sheet.r.row[i] as usize).contains(&b'\'') && sheet.tagged(i + 1, &[VBG, VBN, DT, IN, TO, PRP, PRPS])
    {
        return;
    }
    like(sheet, i, i + 1, &mut fix);
    let why = set_note(desk.sets, best.2);
    let mut x = sheet.finding(if why.is_empty() { note::SLIP } else { note::CONFUSED }, i, i + 1, if best.0 > 160 { SURE } else { LIKELY });
    x.args.push(sheet.bytes(i).to_vec());
    x.args.push(fix.clone());
    x.args.push(why.to_vec());
    x.fixes.push(fix.clone());
    x.group = desk.words.key(sheet.r.row[i] as usize).to_vec();
    out.push(x);
}

/// Which word a weight row belongs to.
fn c_word(c: &Confusables, row: usize) -> u32 {
    for at in 0..c.count() {
        if c.field(at, 4) as usize == row {
            return c.field(at, 0);
        }
    }
    NONE
}

/// The sentence must read at least as well with the other word in it: the two
/// words either side of it, and the kind of word each could be.
fn still_reads(desk: &mut Desk, sheet: &Sheet, from: usize, to: usize, i: usize, other: &[u8]) -> bool {
    let calls = desk.gap.calls_for(&desk.words, &sheet.r, from, to, i);
    let mut key = Vec::new();
    key_of(other, &mut key);
    let theirs = desk.words.row_for(&desk.book, &key);
    let ours = sheet.r.row[i] as usize;
    desk.gap.suits(&desk.words, &calls, theirs) > desk.gap.suits(&desk.words, &calls, ours) - 40
}

/// The kinds of word a row can be, for looking at.
pub fn could_be(words: &Words, row: usize, tag: u8) -> bool {
    words.prior[row * WORDS + tag as usize] < CANNOT
}

/// How near in meaning two rows are, in thousandths.
pub fn nearness(words: &Words, a: usize, b: usize) -> i32 {
    alike(words.vector(a), words.vector(b))
}
