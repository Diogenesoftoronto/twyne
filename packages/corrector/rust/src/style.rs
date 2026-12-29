//! The later passes: what is right already, and could be better.

use crate::case::{choices, kin};
use crate::findings::*;
use crate::grammar::{LINKS, opening_sound, show, thing, usual, word};
use crate::lexicon::*;
use crate::pack::*;
use crate::scales::*;
use crate::sheet::*;
use crate::tags::*;
use crate::tokens::*;
use crate::vectors::*;

pub fn run(desk: &mut Desk, sheet: &Sheet, out: &mut Vec<Finding>) {
    house(desk, sheet, out);
    if sheet.sort == sort::HEADING || sheet.sort == sort::VERSE || sheet.sort == sort::QUOTATION {
        return;
    }
    let sentences = sheet.t.sentences.len().saturating_sub(1);
    let mut passives = Vec::new();
    for s in 0..sentences {
        let (from, to) = (sheet.t.sentences[s] as usize, sheet.t.sentences[s + 1] as usize);
        passive(desk, sheet, from, to, out, &mut passives);
        there_is(desk, sheet, from, to, out);
        long(desk, sheet, from, to, out);
        hedges(desk, sheet, from, to, out);
    }
    // one passive is a choice; most of a paragraph is a habit
    if passives.len() >= 3 && passives.len() * 2 >= sentences {
        out.append(&mut passives);
    }
    same_start(desk, sheet, out);
    even(sheet, out);
    same_meaning(desk, sheet, out);
    echo(desk, sheet, out);
    exclaims(sheet, out);
}

fn gap_words(out: &mut Vec<u8>, more: &[u8]) {
    if !out.is_empty() && !more.is_empty() {
        out.push(b' ');
    }
    out.extend_from_slice(more);
}

/// Does a clause of its own start here: someone, and what they do?
fn clause(desk: &Desk, sheet: &Sheet, i: usize, to: usize) -> bool {
    if sheet.tagged(i, &[PRV, EX]) {
        return true;
    }
    if sheet.tag(i) == PRP {
        return is_finite(sheet.tag(i + 1)) || sheet.tag(i + 1) == RB && is_finite(sheet.tag(i + 2));
    }
    thing(desk, sheet, i, to).is_some_and(|t| t.to < to && is_finite(sheet.tag(t.to)))
}

// ---- was thrown by the boy ----

/// What can stand after `by` and does nothing itself: where, when, by what means.
const NOT_DOERS: &str = " river road door window side sea gate wall roadside wayside way end means virtue hand hands mail post phone telephone email car train bus boat ship air land name day night default law accident mistake chance surprise far then now reason itself themselves himself herself doing being using method methods process use light force nature order orders hour invitation request custom birth design definition choice contrast comparison ";

/// The verb a doer asks for: I am, he is, they are.
mod asks {
    pub const ME: u8 = 0;
    pub const ONE: u8 = 1;
    pub const MANY: u8 = 2;
    /// The words do not tell: the crew, the sheep.
    pub const UNSURE: u8 = 3;
}

/// Who does it, as the sentence would open with them, and where their words end.
struct Doer {
    words: Vec<u8>,
    to: usize,
    asks: u8,
}

/// By Monday, by the end of the week: a time does nothing either.
const WHEN: &str = " monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december spring summer autumn winter fall morning afternoon evening night dawn dusk sunrise sunset noon midnight day days week weeks month months hour hours minute minutes moment decade century age reign beginning end middle close christmas easter breakfast lunch dinner today tonight tomorrow yesterday ";

fn is_time(desk: &Desk, sheet: &Sheet, i: usize) -> bool {
    sheet.one_of(desk, i, WHEN) || desk.scales.of(TIME, &desk.words, sheet.r.row[i] as usize) > 420
}

/// Does the sentence say who does it? Not by the river, by midnight or by hand.
fn somebody(desk: &Desk, sheet: &Sheet, i: usize, to: usize) -> bool {
    if i >= to {
        return false;
    }
    if sheet.tag(i) == PRP {
        return !sheet.one_of(desk, i, NOT_DOERS);
    }
    match thing(desk, sheet, i, to) {
        Some(t) => !sheet.one_of(desk, t.head, NOT_DOERS) && !is_time(desk, sheet, t.head),
        // by those who came
        None => sheet.tagged(i, &[DT, PRPS, NNP, NNPS]),
    }
}

/// The one who does it, if the sentence could open with them: him as he, the boy.
fn doer(desk: &Desk, sheet: &Sheet, i: usize, to: usize) -> Option<Doer> {
    let pairs: [(&str, &str, u8); 6] =
        [(" me ", "I", asks::ME), (" him ", "he", asks::ONE), (" her ", "she", asks::ONE), (" us ", "we", asks::MANY), (" them ", "they", asks::MANY), (" you ", "you", asks::MANY)];
    if sheet.tag(i) == PRP || sheet.one_of(desk, i, " her ") && (i + 1 >= to || sheet.point(i + 1)) {
        for (object, subject, asks) in pairs {
            if sheet.one_of(desk, i, object) {
                return Some(Doer { words: subject.as_bytes().to_vec(), to: i + 1, asks });
            }
        }
        return None;
    }
    let t = thing(desk, sheet, i, to)?;
    if !sheet.tagged(i, &[DT, PRPS, NNP]) || sheet.one_of(desk, i, " a an ") && t.many != 1 || sheet.one_of(desk, t.head, " mr mrs ms dr ") {
        return None;
    }
    // the king of France
    let end = if t.to + 1 < to && sheet.one_of(desk, t.to, " of ") { thing(desk, sheet, t.to + 1, to)?.to } else { t.to };
    let asks = match t.many {
        1 => asks::ONE,
        2 => asks::MANY,
        _ => asks::UNSURE,
    };
    Some(Doer { words: sheet.slice(i, end).to_vec(), to: end, asks })
}

/// Is that all there is of the doer? Not in `the boy, who`, `Waters and others`
/// or `the man in the moon`: what comes next would hang from the wrong word.
fn ends_there(desk: &Desk, sheet: &Sheet, i: usize, to: usize) -> bool {
    if i >= to || sheet.tag(i) == STOP {
        return true;
    }
    let n = if sheet.tag(i) == COMMA { i + 1 } else { i };
    if sheet.one_of(desk, n, " when while until before after because since although though during yesterday today tonight ") {
        // shot by a guard while escaping: the guard would escape
        return !sheet.tagged(n + 1, &[VBG, VBN]);
    }
    if sheet.one_of(desk, n, " as ") {
        return clause(desk, sheet, n + 1, to);
    }
    if n > i {
        return sheet.one_of(desk, n, " but yet so ") || sheet.one_of(desk, n, " and ") && clause(desk, sheet, n + 1, to);
    }
    // on Monday, at six, last week
    let at = |i: usize| i < to && (sheet.tag(i) == CD || thing(desk, sheet, i, to).is_some_and(|t| is_time(desk, sheet, t.head)));
    sheet.one_of(desk, i, " in on at last this next ") && at(i + 1)
}

/// The one it is done to as the sentence would end with: he, him.
fn done_to(desk: &Desk, sheet: &Sheet, a: usize, to: usize) -> Vec<u8> {
    let pairs: [(&str, &str); 6] = [(" i ", "me"), (" he ", "him"), (" she ", "her"), (" we ", "us"), (" they ", "them"), (" it ", "it")];
    if to == a + 1 {
        for (subject, object) in pairs {
            if sheet.one_of(desk, a, subject) {
                return object.as_bytes().to_vec();
            }
        }
    }
    let text = sheet.slice(a, to);
    // the ships lose their capital; French ships do not
    let common = desk.book.lexicon.is(word(desk, sheet, a), kinds::WORD) && !sheet.one_of(desk, a, " french polish welsh scotch dutch ") && !sheet.t.has(a, flag::CAPS) && !sheet.tagged(a, &[NNP, NNPS]);
    if sheet.t.has(a, flag::START) && common { small(text) } else { text.to_vec() }
}

/// Can what stands between the helper and the verb stand before the verb too?
/// It was often seen, they often saw it; but not `it was well said`.
fn goes_before(desk: &Desk, sheet: &Sheet, from: usize, to: usize) -> bool {
    for i in from..to {
        let how = sheet.key(desk, i).ends_with(b"ly") && !sheet.one_of(desk, i, " badly highly early only ");
        if !how && !sheet.one_of(desk, i, " often always soon once twice also again still already almost just now then later seldom ever ") {
            return false;
        }
    }
    true
}

fn passive(desk: &Desk, sheet: &Sheet, from: usize, to: usize, out: &mut Vec<Finding>, quiet: &mut Vec<Finding>) {
    let mut i = from;
    while i + 1 < to {
        let be = i;
        i += 1;
        if !sheet.one_of(desk, be, " is are am was were be been being ") || sheet.speech(be) {
            continue;
        }
        let mut v = be + 1;
        while v < to && v < be + 4 && sheet.tag(v) == RB && !sheet.one_of(desk, v, " not never ") {
            v += 1;
        }
        if v >= to || sheet.tag(v) != VBN || sheet.r.sure[v] < 100 || !sheet.t.is_word(v) || usual(desk, sheet, v, JJ) && !(v + 1 < to && sheet.one_of(desk, v + 1, " by ")) {
            continue;
        }
        let w = word(desk, sheet, v);
        if w == NONE || !desk.book.lexicon.is_verb(desk.book.lexicon.plain(w)) || sheet.one_of(desk, v, " been gone done born supposed used located based called known named made entitled titled ") {
            continue;
        }
        // the helpers before it: has been, will be, is being
        let mut first = be;
        while first > from && first + 3 > be && (sheet.tag(first - 1) == MD || sheet.one_of(desk, first - 1, " have has had is are am was were be been ")) {
            first -= 1;
        }
        i = v + 1;
        let mut f = sheet.finding(note::PASSIVE, first, v + 1, PERHAPS);
        f.group = b"passive".to_vec();
        if !sheet.one_of(desk, v + 1, " by ") || !somebody(desk, sheet, v + 2, to) {
            quiet.push(f);
            continue;
        }
        // it says who: worth a word only where it could begin with them
        if let Some((a, b, better)) = active(desk, sheet, from, to, first, be, v) {
            if !better.is_empty() {
                f.from = sheet.t.start[a];
                f.to = sheet.t.end[b - 1];
                f.fixes.push(better);
                f.sure = LIKELY;
            }
            out.push(f);
        }
    }
}

/// `The ball was thrown by the boy` as `The boy threw the ball`: from, to, and
/// the words. There are none where the verb would ask whether the doer is one
/// or many, and the doer does not tell.
fn active(desk: &Desk, sheet: &Sheet, from: usize, to: usize, first: usize, be: usize, v: usize) -> Option<(usize, usize, Vec<u8>)> {
    let a = first_word(sheet, from, to);
    if sheet.tag(a) == EX {
        return None;
    }
    // all that stands before the verb must be the one it is done to
    let mut whole = if sheet.tag(a) == PRP { a + 1 } else { thing(desk, sheet, a, first)?.to };
    // a youth of divine aspect
    if whole + 1 < first && sheet.one_of(desk, whole, " of ") {
        whole = thing(desk, sheet, whole + 1, first)?.to;
    }
    let who = doer(desk, sheet, v + 2, to)?;
    if whole != first || !goes_before(desk, sheet, be + 1, v) || !ends_there(desk, sheet, who.to, to) {
        return None;
    }
    let lexicon = &desk.book.lexicon;
    let done = word(desk, sheet, v);
    let base = lexicon.plain(done);
    // founded is no form of find, nor hated of hat
    let key = sheet.key(desk, v);
    let other = if key.ends_with(b"ed") { lexicon.find(&key[..key.len() - 1]) } else { NONE };
    if !(0..4).any(|d| lexicon.verb(base, form::DONE, d) == done) || other != base && lexicon.is_verb(other) {
        return None;
    }
    let pick = |me: &'static str, one: &'static str, many: &'static str| -> &'static [u8] {
        match who.asks {
            asks::ME => me.as_bytes(),
            asks::ONE => one.as_bytes(),
            _ => many.as_bytes(),
        }
    };
    let past = sheet.one_of(desk, first, " was were ");
    let now = sheet.one_of(desk, first, " is are am ");
    // the helper that stays, the form of the verb, and whether they ask how many
    let (helper, form, asked): (&[u8], usize, bool) = if first == be && past {
        (b"", form::PAST, false)
    } else if first == be && now {
        (b"", if who.asks == asks::ONE { form::S } else { form::PLAIN }, true)
    } else if first + 1 == be && sheet.one_of(desk, be, " being ") && (past || now) {
        (if past { pick("was", "was", "were") } else { pick("am", "is", "are") }, form::ING, true)
    } else if first + 1 == be && sheet.one_of(desk, be, " been ") && sheet.one_of(desk, first, " had ") {
        (b"had", form::DONE, false)
    } else if first + 1 == be && sheet.one_of(desk, be, " been ") && sheet.one_of(desk, first, " have has ") {
        (pick("have", "has", "have"), form::DONE, true)
    } else if first + 2 == be && sheet.one_of(desk, be, " been ") && sheet.tag(first) == MD && sheet.one_of(desk, first + 1, " have ") {
        // will have been thrown
        (sheet.slice(first, be), form::DONE, false)
    } else if first + 1 == be && sheet.one_of(desk, be, " be ") && sheet.tag(first) == MD {
        (sheet.bytes(first), form::PLAIN, false)
    } else {
        return None;
    };
    if asked && who.asks == asks::UNSURE {
        return Some((a, who.to, Vec::new()));
    }
    let act = lexicon.verb(base, form, desk.dialect);
    if act == NONE {
        return None;
    }
    let mut line = who.words;
    gap_words(&mut line, helper);
    // how it was done stays before the verb
    if v > be + 1 {
        gap_words(&mut line, sheet.slice(be + 1, v));
    }
    gap_words(&mut line, &show(desk, act));
    gap_words(&mut line, &done_to(desk, sheet, a, first));
    if sheet.t.has(a, flag::CAP) {
        raise(&mut line);
    }
    curl(sheet, &mut line);
    Some((a, who.to, line))
}

// ---- there are three letters that ----

/// Doing that is only being so: a law containing, clauses dealing with.
const STANDING: &str = " dealing containing concerning regarding relating leading belonging consisting including having being bearing showing depicting describing explaining providing requiring affecting involving resembling indicating suggesting representing connecting linking covering remaining existing pertaining corresponding wanting needing meaning seeming knowing saying stating extending ";

fn there_is(desk: &Desk, sheet: &Sheet, from: usize, to: usize, out: &mut Vec<Finding>) {
    let a = first_word(sheet, from, to);
    if a + 4 >= to || !sheet.one_of(desk, a, " there ") || !sheet.one_of(desk, a + 1, " is are was were ") || sheet.speech(a) {
        return;
    }
    let n = a + 2;
    // nor does a sentence begin with a figure
    if sheet.one_of(desk, n, " no nothing not never the this that everything everybody everyone all any every each both such ") || !sheet.t.is_word(n) || !sheet.tagged(n, &[DT, CD, JJ, NNS, NN]) {
        return;
    }
    let Some(t) = thing(desk, sheet, n, to) else { return };
    if t.to + 1 >= to {
        return;
    }
    let mut line = sheet.slice(n, t.to).to_vec();
    // people who, without a word for how many
    let bare = sheet.tag(t.head) == NNS && !sheet.tagged(n, &[DT, CD]) && !sheet.one_of(desk, n, " many several few more most other numerous various countless ");
    if sheet.one_of(desk, t.to, " that which who ") && sheet.tagged(t.to + 1, &[VBD, VBP, VBZ, MD]) {
        // there is a battle worth fighting is not any battle
        if sheet.one_of(desk, a + 1, " is ") && sheet.one_of(desk, n, " a an ") {
            return;
        }
        if bare {
            let mut some = b"some".to_vec();
            gap_words(&mut some, &line);
            line = some;
        }
        raise(&mut line);
        let mut f = sheet.finding(note::THERE_IS, a, t.to + 1, LIKELY);
        f.fixes.push(line);
        f.group = b"there".to_vec();
        out.push(f);
    } else if sheet.tag(t.to) == VBG && sheet.r.sure[t.to] > 128 && sheet.t.gap[t.to] == gap::SPACE && !bare && !sheet.one_of(desk, t.to, STANDING) {
        raise(&mut line);
        gap_words(&mut line, sheet.bytes(a + 1));
        let mut f = sheet.finding(note::THERE_IS, a, t.to, PERHAPS);
        f.fixes.push(line);
        f.group = b"there".to_vec();
        out.push(f);
    }
}

// ---- too long for one breath ----

const BREATH: usize = 40;
/// What a clause hangs from: with one of these before it, it is no sentence.
const HANGS: &str = " if when whenever while although though because since as unless until till after before where wherever whether once whereas how what who whom whose which that than whatever whoever however and or nor but lest ";

fn long(desk: &Desk, sheet: &Sheet, from: usize, to: usize, out: &mut Vec<Finding>) {
    // a semicolon or a colon lets the reader breathe: the longest stretch between
    let (mut a, mut b, mut words, mut start) = (from, from, 0, from);
    for i in from..to {
        if sheet.is_point(i, 0x3B) || sheet.is_point(i, 0x3A) || i + 1 == to {
            let n = sheet.words(start, i + 1);
            if n > words {
                (a, b, words) = (start, i + 1, n);
            }
            start = i + 1;
        }
    }
    if words <= BREATH {
        return;
    }
    // where it could be two: nearest the middle, with a clause on either side
    let (mut best, mut far, mut before) = (0, words, 0);
    // whether a clause has been met that hangs from nothing, whether anything is
    // done since the last comma (Danes, Poles, and Swedes were), and how many
    // brackets are open
    let (mut whole, mut act, mut open) = (false, false, 0);
    for i in a..b {
        open += sheet.is_point(i, 0x28) as i32 - sheet.is_point(i, 0x29) as i32;
        if !sheet.point(i) {
            before += 1;
            act |= is_verb(sheet.tag(i)) || is_finite(sheet.tag(i));
            // And he went: the and it opens with is no hook to hang from
            let hangs = i > a && sheet.one_of(desk, i - 1, HANGS) && !(i == a + 1 && sheet.one_of(desk, a, " and or nor but "));
            whole = whole || !hangs && clause(desk, sheet, i, b);
            continue;
        }
        if sheet.tag(i) != COMMA {
            continue;
        }
        let off = if before * 2 > words { before * 2 - words } else { words - before * 2 };
        if whole && act && open <= 0 && before >= 8 && words - before >= 8 && off < far && !sheet.speech(i) && sheet.one_of(desk, i + 1, " and but so ") && clause(desk, sheet, i + 2, b) {
            best = i;
            far = off;
        }
        act = false;
    }
    let mut f;
    if best > 0 {
        // but and so keep their place: they say how the two hang together
        let n = if sheet.one_of(desk, best + 1, " and ") { best + 2 } else { best + 1 };
        f = sheet.finding(note::LONG, best, n + 1, PERHAPS);
        let mut next = sheet.bytes(n).to_vec();
        raise(&mut next);
        let mut fix = b". ".to_vec();
        fix.extend_from_slice(&next);
        f.fixes.push(fix);
    } else {
        f = sheet.finding(note::LONG, b - 1, b, PERHAPS);
    }
    f.args.push(digits(words));
    f.group = b"long".to_vec();
    out.push(f);
}

// ---- perhaps it might seem ----

/// What holds back: these can be taken out.
const DOUBTS: &str = " perhaps maybe possibly probably presumably seemingly apparently somewhat rather fairly arguably supposedly ";
/// These hold back too, but only beside one of those: it might rain, it may snow
/// and it could be fine are three things that can happen.
const SEEMS: &str = " seems seemed seem appears appeared appear might may could ";

/// Does the word at `i` hold back what the sentence says? Not in rather than, I
/// had rather, or could not possibly.
fn doubts(desk: &Desk, sheet: &Sheet, i: usize, to: usize) -> bool {
    if sheet.is_name(i) || !sheet.one_of(desk, i, DOUBTS) {
        return false;
    }
    let after = |list: &str| i > 0 && sheet.one_of(desk, i - 1, list);
    if sheet.one_of(desk, i, " rather ") {
        return !after(" had would or but much i'd you'd he'd she'd we'd they'd ") && !(i + 1..to).any(|k| sheet.one_of(desk, k, " than "));
    }
    !(sheet.one_of(desk, i, " possibly ") && after(" not cannot can can't couldn't could "))
}

/// Take the word at `i` out of its sentence, and nothing but that word: which
/// tokens to change, and into what. None where the rest would not hold together.
fn lifted(desk: &Desk, sheet: &Sheet, i: usize, from: usize, to: usize) -> Option<(usize, usize, Vec<u8>)> {
    let t = &sheet.t;
    let comma = |k: usize| k < to && sheet.tag(k) == COMMA;
    let gone = Vec::new();
    if i > from && comma(i - 1) {
        // it was, perhaps, the best; if so, perhaps, he came
        return if comma(i + 1) {
            Some((i - 1, i + 2, if clause(desk, sheet, i + 2, to) { b",".to_vec() } else { gone }))
        } else if i + 1 >= to || sheet.tag(i + 1) == STOP {
            Some((i - 1, i + 1, gone))
        } else if t.is_word(i + 1) {
            Some((i, i + 1, gone))
        } else {
            None
        };
    }
    if i == from || sheet.point(i - 1) {
        // it opens the sentence, or what a dash or a mark of speech sets off: the
        // word after it steps into its place
        let n = if comma(i + 1) { i + 2 } else { i + 1 };
        if n >= to || !t.is_word(n) || sheet.is_point(i.max(1) - 1, 0x2D) {
            return None;
        }
        if !t.has(i, flag::CAP) && n == i + 1 && t.gap[i] != gap::NONE {
            return Some((i, i + 1, gone));
        }
        let mut next = sheet.bytes(n).to_vec();
        if t.has(i, flag::CAP) {
            raise(&mut next);
        }
        return Some((i, n + 1, next));
    }
    // more probably, and perhaps so: the word before it needs one after
    if sheet.one_of(desk, i - 1, " very quite most more less so too as how no ") {
        return None;
    }
    if !t.is_word(i + 1) {
        let ends = i + 1 >= to || sheet.tagged(i + 1, &[COMMA, STOP]);
        return if ends && !sheet.one_of(desk, i - 1, " just only not or and but nor if that ") { Some((i, i + 1, gone)) } else { None };
    }
    if !sheet.one_of(desk, i - 1, " a an ") {
        return Some((i, i + 1, gone));
    }
    // a rather old man, an old man
    let sound = opening_sound(desk, sheet, i + 1);
    if sound == 0 {
        return None;
    }
    if (sound == 1) == sheet.one_of(desk, i - 1, " an ") {
        return Some((i, i + 1, gone));
    }
    let mut article = if sound == 1 { b"an".to_vec() } else { b"a".to_vec() };
    if t.has(i - 1, flag::CAP) {
        raise(&mut article);
    }
    Some((i - 1, i + 1, article))
}

fn hedges(desk: &Desk, sheet: &Sheet, from: usize, to: usize, out: &mut Vec<Finding>) {
    let mut met = 0;
    let (mut last, mut best) = (None, None);
    for i in from..to {
        if doubts(desk, sheet, i, to) {
            last = Some(i);
            best = lifted(desk, sheet, i, from, to).or(best);
        } else if !sheet.one_of(desk, i, SEEMS) || sheet.is_name(i) {
            continue;
        }
        met += 1;
    }
    let Some(last) = last else { return };
    if met < 3 || sheet.words(from, to) > met * 12 {
        return;
    }
    let (a, b) = best.as_ref().map_or((last, last + 1), |x| (x.0, x.1));
    let mut f = sheet.finding(note::HEDGES, a, b, PERHAPS);
    if let Some((_, _, fix)) = best {
        f.fixes.push(fix);
    }
    f.args.push(digits(met));
    out.push(f);
}

fn exclaims(sheet: &Sheet, out: &mut Vec<Finding>) {
    let mut met: Vec<usize> = Vec::new();
    for i in 0..sheet.len() {
        if !sheet.is_point(i, 0x21) {
            continue;
        }
        met.push(i);
        let n = met.len();
        if n >= 3 && sheet.words(met[n - 3], i) < 40 {
            let mut f = sheet.finding(note::EXCLAIMS, i, i + 1, PERHAPS);
            // "Stop!" he said, O Love! an old man: the sentence goes on
            let end = sheet.sentence(i).1;
            let mut next = i + 1;
            while next < end && sheet.tag(next) == CLOSE {
                next += 1;
            }
            if !sheet.point(i.max(1) - 1) && (next >= end || sheet.t.is_word(next)) {
                f.fixes.push(if next >= end { b".".to_vec() } else { b",".to_vec() });
            }
            f.args.push(digits(n));
            out.push(f);
            return;
        }
    }
}

// ---- the same again ----

fn same_start(desk: &Desk, sheet: &Sheet, out: &mut Vec<Finding>) {
    let sentences = sheet.t.sentences.len().saturating_sub(1);
    let mut run = 1;
    let mut last = NONE;
    for s in 0..=sentences {
        let mut row = NONE;
        let mut a = 0;
        if s < sentences {
            let (from, to) = (sheet.t.sentences[s] as usize, sheet.t.sentences[s + 1] as usize);
            a = first_word(sheet, from, to);
            if a < to && sheet.t.is_word(a) && !sheet.speech(a) {
                row = sheet.r.row[a];
            }
        }
        if row != NONE && row == last {
            run += 1;
            // the third of them is where it begins to be heard; the and a are quieter
            let heard = if sheet.one_of(desk, a, " the a an ") { 4 } else { 3 };
            if run == heard {
                let mut f = sheet.finding(note::SAME_START, a, a + 1, PERHAPS);
                f.group = sheet.key(desk, a).to_vec();
                f.args.push(digits(run));
                f.args.push(sheet.bytes(a).to_vec());
                out.push(f);
            } else if run > heard {
                let k = out.len() - 1;
                out[k].args[0] = digits(run);
            }
        } else {
            run = 1;
        }
        last = row;
    }
}

/// Sentence after sentence of the same length.
fn even(sheet: &Sheet, out: &mut Vec<Finding>) {
    let sentences = sheet.t.sentences.len().saturating_sub(1);
    let mut lengths = Vec::new();
    for s in 0..sentences {
        let (from, to) = (sheet.t.sentences[s] as usize, sheet.t.sentences[s + 1] as usize);
        // speech keeps its own time
        lengths.push(if sheet.speech(first_word(sheet, from, to).min(to - 1)) { 0 } else { sheet.words(from, to) });
    }
    let mut a = 0;
    while a < sentences {
        let (mut least, mut most, mut all, mut b) = (lengths[a], lengths[a], 0, a);
        while b < sentences && lengths[b] >= 5 {
            let (low, high) = (least.min(lengths[b]), most.max(lengths[b]));
            if high - low > 3 {
                break;
            }
            least = low;
            most = high;
            all += lengths[b];
            b += 1;
        }
        if b >= a + 5 {
            let mut f = sheet.finding(note::RHYTHM, sheet.t.sentences[a] as usize, sheet.t.sentences[b] as usize, PERHAPS);
            f.args.push(digits(b - a));
            f.args.push(digits(all / (b - a)));
            out.push(f);
            a = b;
        } else {
            a += 1;
        }
    }
}

/// Is this a word that carries meaning?
pub fn carries(desk: &Desk, sheet: &Sheet, i: usize) -> bool {
    if !sheet.t.is_word(i) || !(is_noun(sheet.tag(i)) || is_verb(sheet.tag(i)) || sheet.tagged(i, &[JJ, JJR, JJS, RB])) {
        return false;
    }
    let f = sheet.found(desk, i);
    f.base == NONE || desk.book.lexicon.frequency(f.base) < 200
}

/// Words this near are ways of saying the same.
const SAME: i32 = 550;

/// Like is held against like: 1 a thing, 2 an act, 4 how a thing is, 8 how an act
/// is done. A participle can be an act or how a thing is.
fn class_of(tag: u8) -> u8 {
    match tag {
        VBN | VBG => 6,
        JJ | JJR | JJS => 4,
        RB => 8,
        _ if is_noun(tag) => 1,
        _ if is_verb(tag) => 2,
        _ => 0,
    }
}

/// Does the second stretch say nothing the first did not? Every word that carries
/// meaning must have a near neighbour of its own sort there, and most of them must
/// not be the same words over again. The rarer a word, the more it counts.
fn nothing_new(desk: &Desk, sheet: &Sheet, a: usize, from: usize, to: usize) -> bool {
    // a question asks for something new, and what follows one answers it
    if (a..to).any(|i| sheet.is_point(i, 0x3F)) {
        return false;
    }
    let lexicon = &desk.book.lexicon;
    let (mut all, mut near, mut same, mut words, mut how) = (0, 0, 0, 0, false);
    for i in from..to {
        // a number, a name, not and more: that is something new
        if matches!(sheet.t.kind[i], kind::NUMBER | kind::MIXED) || sheet.is_name(i) || sheet.one_of(desk, i, " not no never ") || sheet.key(desk, i).ends_with(b"n't") || sheet.tagged(i, &[JJR, JJS]) {
            return false;
        }
        let base = if sheet.t.is_word(i) { sheet.found(desk, i).base } else { NONE };
        let p = lexicon.plain(base);
        // being, having and doing tell nothing yet
        if !carries(desk, sheet, i) || lexicon.frequency(p) >= 190 {
            continue;
        }
        let class = class_of(sheet.tag(i));
        let v = desk.words.vector(sheet.r.row[i] as usize);
        let mut best = 0;
        for j in a..from {
            if !sheet.t.is_word(j) || class_of(sheet.tag(j)) & class == 0 {
                continue;
            }
            let q = lexicon.plain(sheet.found(desk, j).base);
            let n = if sheet.r.row[i] == sheet.r.row[j] || p != NONE && p == q { 1000 } else { alike(v, desk.words.vector(sheet.r.row[j] as usize)) };
            best = best.max(n);
        }
        if best < SAME {
            return false;
        }
        let weight = 256 - lexicon.frequency(base).clamp(60, 230);
        all += weight;
        near += best * weight;
        same += if best == 1000 { weight } else { 0 };
        words += 1;
        how = class & 4 != 0;
    }
    // she was angry; she was furious
    if words == 1 {
        return how && same == 0 && sheet.words(from, to) <= 8;
    }
    words >= 2 && near >= all * 620 && same * 2 <= all
}

fn same_meaning(desk: &Desk, sheet: &Sheet, out: &mut Vec<Finding>) {
    let sentences = sheet.t.sentences.len().saturating_sub(1);
    for s in 1..sentences {
        let (from, to) = (sheet.t.sentences[s] as usize, sheet.t.sentences[s + 1] as usize);
        let before = sheet.t.sentences[s - 1] as usize;
        let a = first_word(sheet, from, to);
        if a >= to || sheet.speech(a) || sheet.words(from, to) > sheet.words(before, from) * 2 + 2 || !nothing_new(desk, sheet, before, from, to) {
            continue;
        }
        let mut f = sheet.finding(note::SAME_MEANING, a, to, PERHAPS);
        f.group = b"said".to_vec();
        out.push(f);
    }
}

// ---- echoes ----

/// Said twice on purpose, or for want of another.
const PAIRED: &str = " sometimes partly often here there half other others once ";

/// Is this half of a word with a hyphen?
fn joined(sheet: &Sheet, i: usize) -> bool {
    let t = &sheet.t;
    i > 0 && sheet.is_point(i - 1, 0x2D) && t.gap[i] == gap::NONE || i + 1 < sheet.len() && sheet.is_point(i + 1, 0x2D) && t.gap[i + 1] == gap::NONE
}

fn echo(desk: &mut Desk, sheet: &Sheet, out: &mut Vec<Finding>) {
    let n = sheet.len();
    // the plain form of each word that could ring
    let mut plain: Vec<u32> = Vec::with_capacity(n);
    for i in 0..n {
        let mut p = NONE;
        if sheet.t.is_word(i) && !sheet.t.has(i, flag::CAP) && (is_noun(sheet.tag(i)) || is_verb(sheet.tag(i)) || sheet.tagged(i, &[JJ, RB])) {
            let f = sheet.found(desk, i);
            if f.whole != NONE && desk.book.lexicon.is(f.whole, kinds::WORD) {
                let base = desk.book.lexicon.plain(f.whole);
                let one = desk.book.lexicon.singular(base);
                let base = if one != NONE { one } else { base };
                if desk.book.lexicon.frequency(base) < 160 && sheet.t.end[i] - sheet.t.start[i] >= 4 {
                    p = base;
                }
            }
        }
        plain.push(p);
    }
    for i in 0..n {
        if plain[i] == NONE {
            continue;
        }
        // how often in the paragraph: three times and more is what it is about
        let (mut count, mut before) = (0, NONE);
        for j in 0..n {
            if plain[j] == plain[i] {
                count += 1;
                if j < i {
                    before = j as u32;
                }
            }
        }
        if count != 2 || before == NONE {
            continue;
        }
        let j = before as usize;
        let apart = sheet.words(j, i);
        // half of poison-bags is no word of its own
        if joined(sheet, i) || joined(sheet, j) || sheet.one_of(desk, i, PAIRED) {
            continue;
        }
        // the rope . . . the rope: the same thing named again
        let mut d = i;
        let mut counted = false;
        while d > 0 && d + 3 > i && sheet.tagged(d - 1, &[JJ, NN, CD]) {
            d -= 1;
            counted |= sheet.tag(d) == CD;
        }
        let noun = is_noun(sheet.tag(i));
        // and four inches . . . six inches: a measure has no other word
        if noun && (counted || apart > 14 || d > 0 && (sheet.tag(d - 1) == PRPS || sheet.one_of(desk, d - 1, " the this that these those each every another "))) {
            continue;
        }
        // round and round
        if apart > 24 || apart < 3 || sheet.speech(j) != sheet.speech(i) {
            continue;
        }
        // on purpose: word for word, or the same place in two halves
        let same = |a: usize, b: usize| a < n && b < n && sheet.r.row[a] == sheet.r.row[b] && sheet.t.is_word(a);
        if j > 0 && same(j - 1, i - 1) && !sheet.tagged(i - 1, &[DT, PRPS, IN]) || same(j + 1, i + 1) && !sheet.one_of(desk, i + 1, LINKS) {
            continue;
        }
        let mut f = sheet.finding(note::ECHO, i, i + 1, PERHAPS);
        f.args.push(sheet.bytes(i).to_vec());
        f.args.push(digits(apart));
        f.group = show(desk, plain[i]);
        for c in choices(desk, sheet, i, 16) {
            // only what a reader would take for the same: not kale for bread
            let near = match c.kin {
                kin::SAME => 400,
                kin::KIND => 440,
                _ => continue,
            };
            if f.fixes.len() < 3 && c.from == sheet.t.start[i] && c.near >= near && c.often >= 80 {
                f.fixes.push(c.fix);
            }
        }
        out.push(f);
    }
}

// ---- the house ----

const SPELLINGS: [&str; 4] = ["American", "British", "Canadian", "Australian"];
const NUMBERS: [&str; 10] = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
const LABELS: &str = " chapter page pages section figure fig table number no step part volume vol act scene verse line lines room route highway version grade type class phase level day week unit article item question season episode series book round stage tier zone lesson exercise example case rule tip option channel at to and or of by times plus minus ";

fn house(desk: &Desk, sheet: &Sheet, out: &mut Vec<Finding>) {
    for i in 0..sheet.len() {
        if sheet.t.is_word(i) {
            let f = sheet.found(desk, i);
            if f.base == NONE || sheet.is_name(i) || desk.book.lexicon.at_home(f.base, desk.dialect) != 0 {
                continue;
            }
            let ours = desk.book.lexicon.spelled(f.base, desk.dialect);
            if ours == NONE || ours == f.base || desk.is_kept(sheet.key(desk, i)) {
                continue;
            }
            // whose spelling is it?
            let mut theirs = 0;
            for d in 0..4 {
                if d as u8 != desk.dialect && desk.book.lexicon.at_home(f.base, d as u8) == 1 {
                    theirs = d;
                    break;
                }
            }
            let mut fix = show(desk, ours);
            if f.ending == clitic::DROPPED_G {
                // organisin': the g stays dropped
                fix.pop();
                fix.push(b'\'');
            } else if f.ending != clitic::NONE {
                // colour's: the ending stays as it was written
                let whole = sheet.key(desk, i);
                fix.extend_from_slice(&whole[split_ending(whole).0..]);
            }
            like(sheet, i, i + 1, &mut fix);
            let mut x = sheet.finding(note::OTHER_SPELLING, i, i + 1, LIKELY);
            x.args.push(sheet.bytes(i).to_vec());
            x.args.push(fix.clone());
            x.args.push(SPELLINGS[theirs].as_bytes().to_vec());
            x.args.push(SPELLINGS[desk.dialect as usize].as_bytes().to_vec());
            x.fixes.push(fix);
            x.group = sheet.key(desk, i).to_vec();
            out.push(x);
        } else if sheet.t.kind[i] == kind::NUMBER && sheet.t.end[i] - sheet.t.start[i] == 1 && sheet.sort == sort::PARAGRAPH {
            small_number(desk, sheet, i, out);
        }
    }
}

/// 3 men, three men.
fn small_number(desk: &Desk, sheet: &Sheet, i: usize, out: &mut Vec<Finding>) {
    let n = (sheet.bytes(i)[0] - b'0') as usize;
    if n == 0 || i + 1 >= sheet.len() || sheet.t.gap[i + 1] != gap::SPACE || !sheet.t.is_word(i + 1) || i > 0 && (sheet.t.gap[i] == gap::NONE && !sheet.t.has(i - 1, flag::OPENS) || sheet.one_of(desk, i - 1, LABELS)) {
        return;
    }
    // Windows 8 tablets
    if i > 0 && (sheet.is_name(i - 1) || sheet.tagged(i - 1, &[NNP, NNPS])) {
        return;
    }
    if !sheet.tagged(i + 1, &[NNS, NN, JJ]) || sheet.t.has(i + 1, flag::CAP) || sheet.t.end[i + 1] - sheet.t.start[i + 1] < 3 || sheet.one_of(desk, i + 1, " and out per min mins sec secs hrs lbs ") {
        return;
    }
    // among other numbers it is a figure
    for j in 0..sheet.len() {
        if j != i && matches!(sheet.t.kind[j], kind::NUMBER | kind::MIXED) {
            return;
        }
    }
    let mut fix = NUMBERS[n].as_bytes().to_vec();
    if sheet.t.has(i, flag::START) {
        raise(&mut fix);
    }
    let mut f = sheet.finding(note::DIGITS, i, i + 1, PERHAPS);
    f.args.push(sheet.bytes(i).to_vec());
    f.args.push(fix.clone());
    f.fixes.push(fix);
    f.group = b"digits".to_vec();
    out.push(f);
}
