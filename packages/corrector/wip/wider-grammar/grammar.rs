//! The second pass: what the shape of a sentence gives away.

use crate::findings::*;
use crate::lexicon::*;
use crate::pack::*;
use crate::scales::PERSON;
use crate::sheet::*;
use crate::tagger::CANNOT;
use crate::tags::*;
use crate::text::*;
use crate::tokens::*;

pub fn run(desk: &mut Desk, sheet: &Sheet, out: &mut Vec<Finding>) {
    for s in 0..sheet.t.sentences.len().saturating_sub(1) {
        let (from, to) = (sheet.t.sentences[s] as usize, sheet.t.sentences[s + 1] as usize);
        for i in from..to {
            if !sheet.t.is_word(i) {
                if sheet.bytes(i) == b"1" {
                    number(desk, sheet, from, i, to, out);
                }
                continue;
            }
            article(desk, sheet, i, to, out);
            number(desk, sheet, from, i, to, out);
            one_of(desk, sheet, from, i, to, out);
            after_modal(desk, sheet, from, i, to, out);
            after_please(desk, sheet, from, i, to, out);
            participle(desk, sheet, from, i, to, out);
            pronoun_verb(desk, sheet, from, i, to, out);
            belonging(desk, sheet, from, i, to, out);
            owning(desk, sheet, from, i, to, out);
            yours(desk, sheet, from, i, to, out);
            after_small(desk, sheet, i, to, out);
        }
        agreement(desk, sheet, from, to, out);
        asked(desk, sheet, from, to, out);
    }
}

// ---- small helpers ----

/// The words from one token to another, with one of them changed.
fn with(sheet: &Sheet, from: usize, to: usize, at: usize, word: &[u8]) -> Vec<u8> {
    let mut out = sheet.text[sheet.t.start[from] as usize..sheet.t.start[at] as usize].to_vec();
    let mut w = word.to_vec();
    like(sheet, at, at + 1, &mut w);
    out.extend_from_slice(&w);
    out.extend_from_slice(&sheet.text[sheet.t.end[at] as usize..sheet.t.end[to - 1] as usize]);
    out
}

pub fn show(desk: &Desk, word: u32) -> Vec<u8> {
    let mut out = Vec::new();
    if word != NONE {
        desk.book.lexicon.show(word, &mut out);
    }
    out
}

pub fn word(desk: &Desk, sheet: &Sheet, i: usize) -> u32 {
    if sheet.t.is_word(i) { sheet.found(desk, i).whole } else { NONE }
}

/// Can the word at `i` be this part of speech at all?
pub fn can_be(desk: &Desk, sheet: &Sheet, i: usize, tag: u8) -> bool {
    i < sheet.len() && desk.words.prior[sheet.r.row[i] as usize * WORDS + tag as usize] < CANNOT
}

/// Is this what the word often is? One use in fifty or more.
pub fn usual(desk: &Desk, sheet: &Sheet, i: usize, tag: u8) -> bool {
    i < sheet.len() && desk.words.prior[sheet.r.row[i] as usize * WORDS + tag as usize] < 66
}

fn adverb(desk: &Desk, sheet: &Sheet, i: usize) -> bool {
    sheet.t.is_word(i) && (sheet.tagged(i, &[RB, RBR]) || sheet.one_of(desk, i, " not never always also just even still only often ever already "))
}

/// Is `word` this form of some verb?
pub fn is_form(desk: &Desk, w: u32, form: usize) -> bool {
    if w == NONE {
        return false;
    }
    let lexicon = &desk.book.lexicon;
    // `plain` gives the usual one; a word can also be a plain verb itself
    let mut plain = lexicon.plain(w);
    for _ in 0..2 {
        if lexicon.is_verb(plain) {
            for dialect in 0..4 {
                if lexicon.verb(plain, form, dialect) == w {
                    return true;
                }
            }
        }
        plain = w;
    }
    false
}

const TROUBLED: &str = " bid cast cost cut hit hurt let put quit read rid set shed shut slit split spread thrust wed wet beat burst bust knit rent lay lie ";

// ---- a or an ----

pub const VOWEL: u8 = 1;
pub const CONSONANT: u8 = 2;

/// How a listed word begins when said aloud; 0 when we cannot be sure.
pub fn opening_of(desk: &Desk, w: u32) -> u8 {
    let known = desk.book.lexicon.opening(w);
    if known != 0 {
        return known;
    }
    let mut key = Vec::new();
    desk.book.lexicon.words.word(w, &mut key);
    match key[0] {
        b'a' | b'i' => VOWEL,
        b'e' | b'o' | b'u' | b'h' => 0,
        _ => CONSONANT,
    }
}

/// How token `i` begins when said aloud; 0 when we cannot be sure.
pub fn opening_sound(desk: &Desk, sheet: &Sheet, i: usize) -> u8 {
    let text = sheet.bytes(i);
    let t = &sheet.t;
    if t.kind[i] == kind::NUMBER {
        let mut digits = 0;
        while digits < text.len() && is_digit(text[digits] as u32) {
            digits += 1;
        }
        if digits == 0 {
            return 0;
        }
        if text[0] == b'8' {
            return VOWEL;
        }
        let teen = digits >= 2 && text[0] == b'1' && (text[1] == b'1' || text[1] == b'8');
        return if !teen || digits == 3 || digits > 5 {
            CONSONANT
        } else if digits == 2 || digits == 5 || text[1] == b'8' {
            VOWEL
        } else {
            0
        };
    }
    if t.kind[i] != kind::WORD {
        return 0;
    }
    let key = sheet.key(desk, i);
    let first = key[0];
    let f = sheet.found(desk, i);
    let spelt_out = t.has(i, flag::CAPS) || t.has(i, flag::DOTTED) || key.len() == 1;
    if spelt_out && (f.base == NONE || desk.book.lexicon.kinds(f.base) & kinds::WORD == 0 || key.len() <= 4) {
        return match first {
            b'a' | b'e' | b'i' | b'o' => VOWEL,
            b'f' | b'h' | b'l' | b'm' | b'n' | b'r' | b's' | b'x' if key.len() == 1 || t.has(i, flag::DOTTED) => VOWEL,
            b'f' | b'h' | b'l' | b'm' | b'n' | b'r' | b's' | b'x' | b'u' => 0,
            _ => CONSONANT,
        };
    }
    if f.base != NONE {
        let known = desk.book.lexicon.opening(f.base);
        if known != 0 {
            return known;
        }
    }
    match first {
        b'a' | b'i' => VOWEL,
        b'e' if key.len() > 1 && (key[1] == b'u' || key[1] == b'w') => CONSONANT,
        b'e' => VOWEL,
        b'o' if key.starts_with(b"one") || key.starts_with(b"oui") => 0,
        b'o' => VOWEL,
        b'u' | b'h' => 0,
        b'a'..=b'z' => CONSONANT,
        _ => 0,
    }
}

const SOFT_H: &str = " historic historical historically historian historians hotel hotels horrific habitual habitually heroic hallucination hysterical hereditary hypothesis hilarious herb herbal herbs homage humble hundred ";

fn article(desk: &Desk, sheet: &Sheet, i: usize, to: usize, out: &mut Vec<Finding>) {
    let key = sheet.key(desk, i);
    let has = if key == b"a" { CONSONANT } else if key == b"an" { VOWEL } else { return };
    let t = &sheet.t;
    if sheet.tag(i) != DT || t.has(i, flag::CAP) && !t.has(i, flag::START) || t.has(i, flag::DOTTED) {
        return;
    }
    let mut j = i + 1;
    if j < to && t.has(j, flag::OPENS) {
        j += 1;
    }
    if j >= to || t.gap[i + 1] == gap::NONE || i > 0 && t.gap[i] == gap::NONE || !matches!(t.kind[j], kind::WORD | kind::NUMBER) {
        return;
    }
    // the letter a, not the word
    if matches!(sheet.tag(j), VBZ | VBD | VBP | MD | CC | IN | TO | PRP | WDT | WP | PRV) {
        return;
    }
    let wants = opening_sound(desk, sheet, j);
    if wants == 0 || wants == has || listed(SOFT_H, sheet.key(desk, j)) {
        return;
    }
    // an a, an e: letters in a list, or a word the writer talks about
    if t.kind[j] == kind::WORD && sheet.key(desk, j).len() == 1 {
        return;
    }
    let mut f = sheet.finding(note::ARTICLE, i, i + 1, SURE);
    let mut fix = if wants == VOWEL { b"an".to_vec() } else { b"a".to_vec() };
    like(sheet, i, i + 1, &mut fix);
    f.args.push(sheet.bytes(i).to_vec());
    f.args.push(fix.clone());
    f.args.push(if wants == VOWEL { b"a vowel".to_vec() } else { b"a consonant".to_vec() });
    f.fixes.push(fix);
    f.group = sheet.key(desk, j).to_vec();
    out.push(f);
}

// ---- things and their names ----

#[derive(Clone, Copy)]
pub struct Thing {
    pub head: usize,
    pub to: usize,
    /// 1 one, 2 many, 0 we cannot say
    pub many: u8,
}

/// Words that may take either: the team is, the team are.
const EITHER: &str = " savings number lot lots plenty couple variety range handful majority minority rest half most all any some none more fewer part portion percent percentage fraction third quarter dozen hundred thousand million billion series species sheep fish deer aircraft offspring people police cattle staff team family crew group government committee company audience crowd public class pair data media criteria phenomena bacteria algae agenda politics economics mathematics maths physics ethics statistics athletics gymnastics acoustics linguistics news measles mumps means headquarters barracks works crossroads whereabouts proceeds goods remains thanks clergy enemy army navy nation party press jury board council band gang bunch flock herd majority kind sort type what which who whom that such youth folk poultry vermin gentry couple remainder bulk total set range host score both united states nations wages lens glass scissors trousers pants jeans cannon craft spacecraft bodyguard trio duo twain quartet militia infantry cavalry consortium insurance cast faculty leadership management personnel household congress parliament cabinet senate firm corps latter former following rest sports generation enough anything something nothing everything choir orchestra readership mankind humanity humankind electorate populace squad clan tribe mob congregation delegation battalion regiment brigade platoon garrison fleet peasantry nobility aristocracy laity thirds quarters halves fifths sixths sevenths eighths ninths tenths ";

/// Is this a noun whose plural is another word?
fn counted(desk: &Desk, w: u32) -> bool {
    let many = desk.book.lexicon.plural(w);
    many != NONE && many != w && !desk.book.lexicon.is(w, kinds::MASS)
}

pub fn thing(desk: &Desk, sheet: &Sheet, i: usize, to: usize) -> Option<Thing> {
    if i >= to || !sheet.t.is_word(i) && sheet.t.kind[i] != kind::NUMBER {
        return None;
    }
    if sheet.one_of(desk, i, " everyone everybody someone somebody anyone anybody nobody everything something anything nothing each ") && (i + 1 >= to || !sheet.tagged(i + 1, &[NN, NNS, JJ, NNP])) {
        // each fall, each spring: more likely the noun
        let named = sheet.one_of(desk, i, " each ") && usual(desk, sheet, i + 1, NN);
        return Some(Thing { head: i, to: i + 1, many: if named { 0 } else { 1 } });
    }
    if sheet.one_of(desk, i, " one neither either ") && i + 1 < to && sheet.one_of(desk, i + 1, " of ") {
        return Some(Thing { head: i, to: i + 1, many: 1 });
    }
    // having students, running water
    if sheet.tag(i) == VBG {
        return None;
    }
    let mut j = i;
    let mut unsure = false;
    let mut single = false;
    while j < to {
        let tag = sheet.tag(j);
        if j > i && sheet.t.gap[j] == gap::NONE || sheet.point(j) {
            break;
        }
        if is_noun(tag) {
            // to the last of a run of them
            while j + 1 < to && is_noun(sheet.tag(j + 1)) && sheet.t.is_word(j + 1) && sheet.t.gap[j + 1] == gap::SPACE {
                j += 1;
                unsure |= sheet.r.sure[j] < 90;
            }
            if j + 1 < to && sheet.tag(j + 1) == NPS {
                j += 2;
                continue;
            }
            // state-of-the-art, and names, which can be either
            if j + 1 < to && sheet.t.gap[j + 1] == gap::NONE && !sheet.t.is_word(j + 1) && sheet.is_point(j + 1, 0x2D) {
                return None;
            }
            let tag = sheet.tag(j);
            unsure |= sheet.r.sure[j] < 90 || tag == NNPS || listed(EITHER, sheet.key(desk, j));
            let w = word(desk, sheet, j);
            unsure |= tag != NNP && w == NONE;
            // the Magliozzis, UK TBMs; Frenchmen; and a plural nobody lists
            unsure |= tag == NNP && sheet.bytes(j).ends_with(b"s") || tag != NNS && sheet.key(desk, j).ends_with(b"men") || tag == NNS && w != NONE && desk.book.lexicon.singular(w) == NONE;
            if tag == NN && w != NONE && desk.book.lexicon.plural(w) == w || tag == NNS && w != NONE && desk.book.lexicon.singular(w) == w {
                unsure = true;
            }
            if tag == NNP && !sheet.t.has(j, flag::CAP) || tag != NNP && sheet.is_name(j) {
                unsure = true;
            }
            let many = if unsure { 0 } else if matches!(tag, NNS) && !single { 2 } else if tag == NNS { 0 } else { 1 };
            return Some(Thing { head: j, to: j + 1, many });
        }
        match tag {
            CD => unsure = true,
            // those sharing a habitus
            DT | PDT if j > i && sheet.tag(j - 1) == VBG => return None,
            DT | PDT => {
                if sheet.one_of(desk, j, " all both some any no half such ") {
                    unsure |= sheet.one_of(desk, j, " all some any half such ");
                }
                single |= sheet.one_of(desk, j, " a an each every another ");
            }
            PRPS | NPS | JJ | JJR | JJS | VBN | VBG | RB | RBR | RBS => {
                unsure |= sheet.one_of(desk, j, " few many several most more ");
            }
            _ => return None,
        }
        j += 1;
    }
    None
}

// ---- these book, a cars ----

const MANY: &str = " these those several many various numerous countless multiple two three four five six seven eight nine ten eleven twelve fifteen twenty ";
const ONE: &str = " a an this each every another one ";
/// Words for many that no *a* goes with: several reasons, not a several reasons.
const NO_ARTICLE: &str = " several various numerous multiple countless ";
/// Things that are counted by name: season one, level 1.
const LABELS: &str = " season part day chapter act book level phase step round week year number volume episode section stage game set room page scene line verse unit module lesson version grade class platform gate track plan option point item article rule question problem figure table leg half wave group team division zone area route type period month hour minute quarter tier exhibit category channel card match column row floor block cell world priority series ";
/// Nouns that measure: two foot tall, six year old, five dozen eggs.
const MEASURES: &str = " gazillion degree extent foot pound dozen hundred thousand million billion trillion zillion percent score head stone quid grand kind sort type inch mile year month week day hour minute metre meter dollar bit per half quarter gross ton tonne grade way ";
const COUNTERS: &str = " half few many hundred dozen couple thousand million billion two three four five six seven eight nine ten lot great good ";

/// Stretches of time and other nouns that start a phrase of their own.
const SPANS: &str = " seconds minutes moments hours days nights weeks months years decades centuries generations miles feet inches yards metres meters steps things people dollars pounds euros cents degrees ";

fn number(desk: &Desk, sheet: &Sheet, from: usize, i: usize, to: usize, out: &mut Vec<Finding>) {
    let key = sheet.key(desk, i);
    let numeral = sheet.bytes(i) == b"1";
    let many = listed(MANY, key);
    if !many && !numeral && !listed(ONE, key) {
        return;
    }
    if !sheet.tagged(i, &[DT, CD, JJ]) || sheet.t.has(i, flag::CAP) && !sheet.t.has(i, flag::START) {
        return;
    }
    // level 1 students, one hopes, this one looks: only where nothing else makes sense of it
    if (numeral || key == b"one") && i > from && !(is_verb(sheet.tag(i - 1)) || sheet.tagged(i - 1, &[IN, TO, CC, RB])) {
        return;
    }
    // one on one classes; one hundred and one dollars
    if (numeral || key == b"one") && (i > from + 1 && (sheet.one_of(desk, i - 2, " one ") || sheet.bytes(i - 2) == b"1") || i > from && sheet.one_of(desk, i - 1, " and ")) {
        return;
    }
    let mut j = i + 1;
    while j < to && j < i + 4 && sheet.t.is_word(j) && sheet.t.gap[j] == gap::SPACE && sheet.tagged(j, &[JJ, JJR, JJS, VBN]) {
        if listed(COUNTERS, sheet.key(desk, j)) {
            return;
        }
        j += 1;
    }
    // a tax problems, but not: a mistake students make, a stroke days later
    if (key == b"a" || key == b"an") && j + 1 < to && sheet.tag(j) == NN && sheet.tag(j + 1) == NNS && sheet.t.gap[j + 1] == gap::SPACE && sheet.r.sure[j] >= 128 && !listed(COUNTERS, sheet.key(desk, j)) && !listed(EITHER, sheet.key(desk, j)) && !listed(MEASURES, sheet.key(desk, j)) {
        if j > i + 1 || is_form(desk, word(desk, sheet, j + 1), form::S) || listed(SPANS, sheet.key(desk, j + 1)) || !(sheet.tagged(j + 2, &[STOP, COMMA, WDT, PRP])) {
            return;
        }
        j += 1;
    }
    // a priori reasons
    if !many && sheet.one_of(desk, i + 1, " priori posteriori la cappella capella ") || key == b"each" && sheet.tag(i + 1) == VBN {
        return;
    }
    // the two fight; two hundredth anniversary; the top ten list
    let verb = can_be(desk, sheet, j, VB) || can_be(desk, sheet, j, VBD);
    if sheet.tag(i) == CD && (verb && i + 1 == j && i > 0 && sheet.tagged(i - 1, &[DT, PRPS]) || sheet.key(desk, i + 1).ends_with(b"th") || i > 0 && sheet.one_of(desk, i - 1, " top ")) || sheet.tag(j + 1) == CLOSE {
        return;
    }
    // many elderly experience
    let verb = if key == b"many" { usual(desk, sheet, j, VB) || usual(desk, sheet, j, VBP) || usual(desk, sheet, j, VBD) } else { verb };
    if key == b"many" && verb && !sheet.tagged(j + 1, &[STOP, IN, VBP, VBZ, MD]) {
        return;
    }
    // many claim, many to many; and many wine and food fairs
    if many && !listed(" these those ", key) && (i + 1 == j && verb || sheet.tagged(j + 1, &[CC, COMMA]) || i > 0 && sheet.one_of(desk, i - 1, " to ")) && !listed(" two three four five six seven eight nine ten several ", key) {
        return;
    }
    if j >= to || !sheet.t.is_word(j) || sheet.t.gap[j] != gap::SPACE || sheet.r.sure[j] < 128 {
        return;
    }
    // a five pointed star
    if many && j > i + 1 && sheet.tag(i) == CD && sheet.key(desk, i + 1).ends_with(b"ed") {
        return;
    }
    // the noun must end the phrase
    if j + 1 < to {
        let next = sheet.tag(j + 1);
        if is_noun(next) || matches!(next, JJ | CD | NPS | VBG | VBN | DASH | FW) || sheet.t.is_word(j + 1) && (sheet.t.gap[j + 1] == gap::NONE || usual(desk, sheet, j + 1, NN) || usual(desk, sheet, j + 1, NNS)) {
            return;
        }
        // these lead to the hall
        if listed(" these those ", key) && usual(desk, sheet, j, VBP) && !is_finite(next) && next != STOP {
            return;
        }
    }
    let w = word(desk, sheet, j);
    if w == NONE {
        return;
    }
    let lexicon = &desk.book.lexicon;
    let head = sheet.key(desk, j);
    let mut f;
    if many {
        if sheet.tag(j) != NN || listed(MEASURES, head) || listed(EITHER, head) || lexicon.singular(w) != NONE {
            return;
        }
        f = sheet.finding(note::NUMBER, i, j + 1, LIKELY);
        if lexicon.is(w, kinds::MASS) {
            // these advice
            if !listed(" these those ", key) {
                return;
            }
            let one: &[u8] = if key == b"these" { b"this" } else { b"that" };
            f.fixes.push(with(sheet, i, j + 1, i, one));
        } else {
            if !counted(desk, w) || lexicon.frequency(lexicon.plural(w)) < 60 {
                return;
            }
            f.fixes.push(with(sheet, i, j + 1, j, &show(desk, lexicon.plural(w))));
            if key == b"these" || key == b"those" {
                let one: &[u8] = if key == b"these" { b"this" } else { b"that" };
                f.fixes.push(with(sheet, i, j + 1, i, one));
            }
        }
    } else {
        let one = lexicon.singular(w);
        if sheet.tag(j) != NNS || one == NONE || one == w || listed(EITHER, head) || lexicon.frequency(one) < 90 {
            return;
        }
        // this means, each works: more likely a verb; and a glasses case
        if (key == b"this" || key == b"each") && can_be(desk, sheet, j, VBZ) || key == b"one" && usual(desk, sheet, j, VBZ) || can_be(desk, sheet, j, NN) && desk.words.prior[sheet.r.row[j] as usize * WORDS + NN as usize] < 48 {
            return;
        }
        f = sheet.finding(note::NUMBER, i, j + 1, LIKELY);
        if key == b"this" {
            f.fixes.push(with(sheet, i, j + 1, i, b"these"));
        }
        // a several reasons: the words without *a* are all it can be
        let several = (i + 1..j).any(|k| sheet.one_of(desk, k, NO_ARTICLE));
        if !several {
            f.fixes.push(with(sheet, i, j + 1, j, &show(desk, one)));
        }
        if (key == b"a" || key == b"an") && !sheet.t.has(i, flag::START) {
            f.fixes.push(sheet.slice(i + 1, j + 1).to_vec());
        }
        if f.fixes.is_empty() {
            return;
        }
    }
    f.args.push(sheet.bytes(i).to_vec());
    f.args.push(sheet.bytes(j).to_vec());
    f.group = head.to_vec();
    out.push(f);
}

/// One of the best book.
fn one_of(desk: &Desk, sheet: &Sheet, from: usize, i: usize, to: usize, out: &mut Vec<Finding>) {
    if !sheet.one_of(desk, i, " one ") || i + 3 >= to || !sheet.one_of(desk, i + 1, " of ") || !sheet.one_of(desk, i + 2, " the my your his her its our their these those ") {
        return;
    }
    // season one of the show
    if i > from && sheet.one_of(desk, i - 1, LABELS) {
        return;
    }
    let mut j = i + 3;
    while j < to && j < i + 7 && sheet.t.is_word(j) && sheet.tagged(j, &[JJ, JJR, JJS, RB, RBS, VBN]) {
        j += 1;
    }
    if j >= to || sheet.tag(j) != NN || sheet.r.sure[j] < 128 || sheet.t.gap[j] != gap::SPACE {
        return;
    }
    if j + 1 < to && (is_noun(sheet.tag(j + 1)) || matches!(sheet.tag(j + 1), NPS | JJ | VBG | DASH | CC) || sheet.t.gap[j + 1] == gap::NONE && !matches!(sheet.tag(j + 1), STOP | COMMA)) {
        return;
    }
    let w = word(desk, sheet, j);
    if w == NONE || !counted(desk, w) || listed(EITHER, sheet.key(desk, j)) || listed(MEASURES, sheet.key(desk, j)) || desk.book.lexicon.singular(w) != NONE {
        return;
    }
    let fix = show(desk, desk.book.lexicon.plural(w));
    let mut f = sheet.finding(note::NUMBER, j, j + 1, LIKELY);
    f.fixes.push(with(sheet, j, j + 1, j, &fix));
    f.args.push(b"one of".to_vec());
    f.args.push(sheet.bytes(j).to_vec());
    f.group = sheet.key(desk, j).to_vec();
    out.push(f);
}

// ---- can goes, didn't went ----

const DO_NOT: &str = " don't doesn't didn't ";
const PERSONS: &str = " he she it they we you i ";
/// What makes a clause of its own out of the words that follow: what he does helps.
const OPENERS: &str = " what whatever all everything anything something nothing that which who how way as best than whoever whichever ";
/// Words that go on with `to` and a plain verb.
const TRIES: &str = " want wants wanted wanting like likes liked have has had need needs needed try tries tried trying begin begins began beginning seem seems seemed happen happens happened decide decides decided learn learned manage manages managed fail fails failed refuse refuses refused expect expects expected continue continues continued tend tends tended intend intends intended forget forgets forgot able unable supposed ready willing eager about allowed forced asked hoping how start starts started plan plans planned hope hopes hoped agree agreed attempt attempts attempted hesitate hesitated hard easy difficult keen anxious glad likely unlikely reluctant free ";
/// Participles that start a phrase of their own: do what you can given the time.
const LOOSE: &str = " speaking given granted provided providing considering including regarding concerning excluding following depending according assuming supposing judging barring using starting beginning during ";
/// Forms better known as another word, and the verbs they come from.
const HIDDEN: [(&[u8], &[u8]); 8] = [(b"means", b"mean"), (b"saw", b"see"), (b"found", b"find"), (b"fell", b"fall"), (b"felt", b"feel"), (b"rose", b"rise"), (b"bore", b"bear"), (b"dove", b"dive")];
/// Things that are filled and carried: the oil can, not what oil is able to do.
const CANS: &str = " garbage trash rubbish tin oil water beer soda paint gas petrol watering spray ";

/// The verb a form belongs to, also where the lexicon knows it better as something else: lives is a
/// form of live and hoped of hope, not of life and hop.
fn verb_of(desk: &Desk, w: u32) -> u32 {
    let lexicon = &desk.book.lexicon;
    let mut key = Vec::new();
    if w == NONE {
        return NONE;
    }
    lexicon.words.word(w, &mut key);
    for (past, plain) in HIDDEN {
        if key == past {
            return lexicon.find(plain);
        }
    }
    for (end, form) in [(&b"s"[..], form::S), (b"ed", form::PAST), (b"ing", form::ING)] {
        if !key.ends_with(end) || key.len() < end.len() + 3 {
            continue;
        }
        let stem = &key[..key.len() - end.len()];
        let with_e = [stem, b"e"].concat();
        // hoping is from hope, as hop would double its last letter; singing is from sing, not singe
        let vowel = |k: usize| b"aeiou".contains(&stem[stem.len() - k]);
        let doubles = !vowel(1) && vowel(2) && !vowel(3);
        let tries: [&[u8]; 2] = if form == form::S { [stem, stem] } else if doubles { [&with_e, stem] } else { [stem, &with_e] };
        for plain in tries {
            let verb = lexicon.find(plain);
            if verb != NONE && lexicon.verb(verb, form, desk.dialect) == w {
                return verb;
            }
        }
    }
    lexicon.plain(w)
}

/// Is this the form that goes with he, she and it?
fn goes(desk: &Desk, w: u32) -> bool {
    let lexicon = &desk.book.lexicon;
    is_form(desk, w, form::S) || w != NONE && lexicon.verb(verb_of(desk, w), form::S, desk.dialect) == w
}

/// Is the word at `j` a past form better known as something else?
fn hidden(desk: &Desk, sheet: &Sheet, j: usize) -> bool {
    HIDDEN.iter().any(|h| h.0 == sheet.key(desk, j))
}

/// Does one of these words stand among the few before `i`?
fn lately(desk: &Desk, sheet: &Sheet, from: usize, i: usize, back: usize, list: &str) -> bool {
    for k in i.saturating_sub(back).max(from)..i {
        if sheet.one_of(desk, k, list) {
            return true;
        }
    }
    false
}

/// Does one of these words stand between the last mark before `i` and `i`?
fn since_mark(desk: &Desk, sheet: &Sheet, from: usize, i: usize, list: &str) -> bool {
    let mut k = i;
    while k > from && !sheet.tagged(k - 1, &[COMMA, STOP, COLON, DASH]) {
        k -= 1;
        if sheet.one_of(desk, k, list) {
            return true;
        }
    }
    false
}

/// Could a noun not be what stands at `j`, going by what comes next?
fn acts(desk: &Desk, sheet: &Sheet, j: usize, to: usize) -> bool {
    j + 1 >= to || sheet.tagged(j + 1, &[DT, PRP, PRPS, TO, RB, STOP, COMMA, CD]) || sheet.one_of(desk, j + 1, " me him her us them it ")
}

/// Is there a plain verb after `j` in the same clause, other than after *to*?
fn plain_later(sheet: &Sheet, j: usize, to: usize) -> bool {
    for k in j + 1..to {
        match sheet.tag(k) {
            VB | VBP if sheet.tag(k - 1) != TO => return true,
            STOP | COMMA | WP | WRB | WDT => return false,
            _ => {}
        }
    }
    false
}

/// Whom a question is about, and where the verb should be: did [the bell] ring.
fn whom(desk: &Desk, sheet: &Sheet, from: usize, i: usize, to: usize, does: bool) -> (u8, usize) {
    let j = i + 1;
    // the one who did it was
    if i > from + 1 && sheet.one_of(desk, i - 1, " that which who ") && !sheet.point(i - 2) || i > from && sheet.one_of(desk, i - 1, " whoever whatever whichever ") {
        return (0, j);
    }
    if sheet.one_of(desk, j, PERSONS) {
        return (1, j + 1);
    }
    if does && sheet.one_of(desk, j, " this that these those ") && sheet.tagged(j + 1, &[VBZ, VBD]) {
        return (1, j + 1);
    }
    // can the dog barks: only where a question mark says that it is one
    if !does && !(i..to).any(|k| sheet.is_point(k, 0x3F)) {
        return (0, j);
    }
    let Some(who) = thing(desk, sheet, j, to) else { return (0, j) };
    // how does the lock works: the last noun is the verb
    let head = who.head;
    let taken = head > j && sheet.tag(head) == NNS && (is_noun(sheet.tag(head - 1)) || sheet.one_of(desk, head - 1, " this that it "));
    if taken && usual(desk, sheet, head, VBZ) && goes(desk, word(desk, sheet, head)) && acts(desk, sheet, head, to) && !plain_later(sheet, head, to) {
        return (2, head);
    }
    (2, who.to)
}

/// Does the word at `k` go on with *to* and a plain verb? Want, able, wanted me.
fn wants_to(desk: &Desk, sheet: &Sheet, from: usize, k: usize) -> bool {
    sheet.one_of(desk, k, TRIES) && !is_noun(sheet.tag(k)) || k > from && sheet.one_of(desk, k, " me you him her us them ") && sheet.one_of(desk, k - 1, " want wants wanted ask asks asked help helps helped tell tells told allow allows allowed ")
}

fn after_modal(desk: &Desk, sheet: &Sheet, from: usize, i: usize, to: usize, out: &mut Vec<Finding>) {
    let key = sheet.key(desk, i);
    let tag = sheet.tag(i);
    let tries = key == b"to" && i > from && wants_to(desk, sheet, from, i - 1);
    let mut negative = listed(DO_NOT, key);
    let plain_to = key == b"to" && (tag == TO || tries);
    let modal = tag == MD || tag == PRV && key.ends_with(b"'ll") || key == b"cannot";
    let does = !negative && listed(" do does did ", key);
    if !modal && !negative && !plain_to && !does || tag == MD && (sheet.r.sure[i] < 60 || sheet.is_name(i)) {
        return;
    }
    // did he went, what can I doing, how does the lock works
    let opens = i == from || !sheet.t.is_word(i - 1) || sheet.tagged(i - 1, &[WRB, WP, WDT, CC]);
    let (mut asks, mut j) = (0, i + 1);
    if opens && !plain_to && i + 2 < to {
        (asks, j) = whom(desk, sheet, from, i, to, does || negative);
        // would he had stayed: an old wish, and not a question
        if asks == 1 && key == b"would" && sheet.one_of(desk, j, " had were only ") {
            return;
        }
    }
    // that does sounds good
    let this = i > from && sheet.one_of(desk, i - 1, " this that it ") && (i - 1 == from || sheet.t.has(i - 1, flag::START));
    let subject = asks > 0 || this || i > from && sheet.tagged(i - 1, &[PRP, NN, NNS, NNP, EX]);
    let first = j;
    let mut not = false;
    while j < to && j < first + 3 && (adverb(desk, sheet, j) || !plain_to && sheet.one_of(desk, j, " please ")) {
        // he did so; than you would by going; could of won
        if sheet.one_of(desk, j, " so by of ") {
            return;
        }
        not |= sheet.one_of(desk, j, " not never ");
        j += 1;
    }
    negative |= does && not;
    if does && !subject && !negative {
        return;
    }
    // those that did not required more
    if negative && i > from + 1 && sheet.tagged(j, &[VBD, VBN]) && sheet.one_of(desk, i - 1, " that who which ") && sheet.one_of(desk, i - 2, " those ones some all people ") {
        return;
    }
    if j >= to || !sheet.t.is_word(j) || sheet.t.gap[j] != gap::SPACE || sheet.t.has(j, flag::CAP) {
        return;
    }
    let w = word(desk, sheet, j);
    if w == NONE {
        return;
    }
    let lexicon = &desk.book.lexicon;
    let plain = verb_of(desk, w);
    if plain == w || !lexicon.is_verb(plain) {
        return;
    }
    // did not found, did you saw: one can found and saw things too, but hardly there
    if lexicon.is_verb(w) && !(hidden(desk, sheet, j) && (negative || not || asks == 1)) {
        return;
    }
    // he must needs go; what he refers to is; a will is
    let verb = sheet.key(desk, j);
    let being = listed(" is was were are has had did does ", verb);
    if verb == b"needs" || being && (plain_to && !tries || does && !negative && asks == 0) {
        return;
    }
    // her will was; the oil can leaks; this can holds two; all I can is
    let before = i > from && (sheet.tagged(i - 1, &[DT, PRPS, JJ, NPS, IN]) || sheet.one_of(desk, i - 1, " her "));
    if modal && asks == 0 && (being && (i == from || before || lately(desk, sheet, from, i, 12, " what whatever all everything best worst least most ")) || key == b"can" && (before || i > from && sheet.one_of(desk, i - 1, CANS))) {
        return;
    }
    let tag = sheet.tag(j);
    let sure = sheet.r.sure[j];
    let s_form = goes(desk, w);
    let past = lexicon.verb(plain, form::PAST, desk.dialect) == w || is_form(desk, w, form::PAST) || is_form(desk, w, form::DONE);
    let object = j + 1 < to && sheet.tagged(j + 1, &[DT, PRP, PRPS]);
    // did your brother has done his homework: the wrong helper, not the wrong form
    let next = if adverb(desk, sheet, j + 1) { sheet.tag(j + 2) } else { sheet.tag(j + 1) };
    if !modal && asks > 0 && first == j && j > i + 1 && (listed(" is are was were ", verb) || listed(" has had ", verb) && next == VBN) {
        let mut fix = verb.to_vec();
        fix.push(b' ');
        fix.extend_from_slice(sheet.slice(i + 1, j));
        like(sheet, i, i + 1, &mut fix);
        let mut f = sheet.finding(note::WORD_FORM, i, j + 1, LIKELY);
        f.args.push(sheet.slice(i, j + 1).to_vec());
        f.args.push(fix.clone());
        f.fixes.push(fix);
        f.group = verb.to_vec();
        out.push(f);
        return;
    }
    let mut level = SURE;
    let wrong = if plain_to {
        level = LIKELY;
        // from right to left; the dances he was asked to
        if verb == b"left" && !tries || sheet.tag(j) == NNS && !object && sheet.one_of(desk, i - 1, " have has had asked about ") {
            return;
        }
        // used to lived, but not: they were used to lived-in rooms
        let used = i > from && sheet.one_of(desk, i - 1, " used ") && !lately(desk, sheet, from, i - 1, 2, " be been being is are was were am get gets got getting i'm he's she's it's we're you're they're become became ");
        // to went, to has: never to works, to broken
        tag == VBD && sure > 64 && !can_be(desk, sheet, j, JJ) && !can_be(desk, sheet, j, NN)
            || tag == VBZ && !can_be(desk, sheet, j, NNS)
            // to sent a letter
            || past && object && matches!(tag, VBD | VBN | VB) && !usual(desk, sheet, j, JJ)
            || tag == VB && past
            || tries && s_form && matches!(tag, VBZ | NNS) && acts(desk, sheet, j, to)
            || (tries || used) && past && matches!(tag, VBD | VBN)
            || tries && tag == VBG && !sheet.one_of(desk, i - 1, " like likes liked how about me you him her us them ")
    } else if does && !negative {
        // what he does works, the work she does helps
        let named = i >= from + 2 && sheet.tag(i - 1) == PRP && is_noun(sheet.tag(i - 2));
        let later = plain_later(sheet, j, to);
        // she does exercises
        let does_it = asks > 0 || !can_be(desk, sheet, j, NNS) || j + 1 < to && sheet.tagged(j + 1, &[JJ, PRP]);
        let ends = j + 1 >= to || sheet.tagged(j + 1, &[STOP, COMMA, DT, PRP, PRPS]) || asks == 1 && sheet.tagged(j + 1, &[WRB, RB]);
        !later
            && (does_it && (asks > 0 || this || !named && !lately(desk, sheet, from, i, 10, OPENERS)) && (tag == VBZ || tag == VBD && (asks < 2 || !is_noun(next)) && (sure > 150 || past_only(desk, w)) || asks > 0 && tag == VBN && (done_only(desk, w) || ends))
                // why do you soldiers act so
                || asks > 0 && s_form && tag == NNS && acts(desk, sheet, j, to) && sheet.tag(j + 1) != COMMA && !sheet.one_of(desk, j - 1, " you we ")
                || asks == 1 && tag == VBG && !listed(LOOSE, verb) && acts(desk, sheet, j, to))
    } else {
        // they will left, you can seen; but not: the will left by him, do what you can given the time
        let ends = j + 1 >= to || !is_noun(sheet.tag(j + 1));
        let firm = negative || subject && sheet.r.sure[i] > 160 && !lately(desk, sheet, from, i, 6, OPENERS);
        // can the old man seen here walk: a noun may bring words of its own
        if asks == 2 && !negative {
            !plain_later(sheet, j, to) && (tag == VBZ || matches!(tag, VBD | VBN) && past_only(desk, w))
        } else {
            matches!(tag, VBD | VBZ) && !listed(LOOSE, verb)
                || tag == VBN && !listed(LOOSE, verb) && (negative || ends && sheet.r.sure[i] > 160)
                || tag == VBG && firm && (negative || !listed(LOOSE, verb) || asks == 1 && object)
                // they will left: the place calls for a plain form
                || matches!(tag, VB | VBP) && past
                || tag == NNS && s_form && firm && acts(desk, sheet, j, to)
        }
    };
    if !wrong {
        return;
    }
    if matches!(tag, VBG | NNS) || asks == 2 {
        level = LIKELY;
    }
    let mut fix = show(desk, plain);
    like(sheet, j, j + 1, &mut fix);
    let mut f = sheet.finding(note::AFTER_MODAL, j, j + 1, level);
    f.args.push(sheet.bytes(i).to_vec());
    f.args.push(fix.clone());
    f.fixes.push(fix);
    f.group = sheet.key(desk, j).to_vec();
    out.push(f);
}

/// Please sent the letter.
fn after_please(desk: &Desk, sheet: &Sheet, from: usize, i: usize, to: usize, out: &mut Vec<Finding>) {
    if sheet.key(desk, i) != b"please" || i > from && !sheet.point(i - 1) && sheet.tag(i - 1) != CC || i + 1 >= to || sheet.t.gap[i + 1] != gap::SPACE || sheet.t.has(i + 1, flag::CAP) {
        return;
    }
    let j = i + 1;
    let w = word(desk, sheet, j);
    if w == NONE || desk.book.lexicon.is_verb(w) || listed(LOOSE, sheet.key(desk, j)) || sheet.one_of(desk, j, " is was are were has had did does ") {
        return;
    }
    let plain = verb_of(desk, w);
    if plain == w || !desk.book.lexicon.is_verb(plain) || !sheet.tagged(j, &[VBD, VBN, VBZ, NNS]) || !acts(desk, sheet, j, to) || plain_later(sheet, j, to) {
        return;
    }
    if sheet.tag(j) == NNS && !is_form(desk, w, form::S) {
        return;
    }
    let mut fix = show(desk, plain);
    like(sheet, j, j + 1, &mut fix);
    let mut f = sheet.finding(note::AFTER_MODAL, j, j + 1, LIKELY);
    f.args.push(sheet.bytes(i).to_vec());
    f.args.push(fix.clone());
    f.fixes.push(fix);
    f.group = sheet.key(desk, j).to_vec();
    out.push(f);
}

// ---- have went, was wrote, I seen ----

/// A past form that is not also the participle: went, saw, ate.
fn past_only(desk: &Desk, w: u32) -> bool {
    is_form(desk, w, form::PAST) && !is_form(desk, w, form::DONE) && !is_form(desk, w, form::PLAIN)
}
/// A participle that is not also the past form: gone, seen, eaten.
fn done_only(desk: &Desk, w: u32) -> bool {
    is_form(desk, w, form::DONE) && !is_form(desk, w, form::PAST) && !is_form(desk, w, form::PLAIN)
}

const HAVE: &str = " have has had having haven't hasn't hadn't i've you've we've they've could've would've should've might've must've who've ";
/// Only ever a helper here.
const HAVE_NOT: &str = " haven't hasn't hadn't i've you've we've they've could've would've should've might've must've who've ";
const BE: &str = " was were is are be been being isn't aren't wasn't weren't am i'm we're they're you're ";
const IS: &str = " is are was were am isn't aren't wasn't weren't i'm we're they're you're ";
/// Doing words that are things too, and stand bare after *have* and *be*: we have work, he is king.
const LONE: &str = " access age air anger author be bed bias birth blood body bond bone book boss brain brand bread breakfast cable captain care case cash cause censor chair chance charge charm class clerk coal code color colour comfort command concern conflict contact content control cook copy copyright corn court credit crown culture damage dawn debate default delay design dimension discipline dog drug dust earth effect end evidence experience eye face fashion father favour favor fear field fire fish fool foot force frost fuel function gall game gang gas glass glory grace grade ground group hand harm head heat hold honey honor honour hope host husband ice impact influence interest iron issue jam joy judge keel labor labour lack land level look lord love lunch machine man manufacture mark market marvel master matter merit metal milk mind minister mother motion mud murder need nerve network noise notice number object occasion oil output pain panic paper pardon part party patent peer people pilot pity place point poison police pour power practice praise press pressure prey price pride progress project proof provision purpose queen queer rain rank reason record reference regard rent research respect rest result return revenge risk romance room root ruin salt sand school seed sense service sex shame ship shore side sight silence sin size skin skipper slave sleep smoke snow sorrow source space speed spin spirit sport spring staff stage stand state stock stomach stone storm stress structure stuff style sugar summer sun support surface suspect table tailor task taste tax team thread thunder time tongue torture touch trade traffic trash treasure trouble trust tutor type value veto voice wall war waste water wave web weight wind wine winter witness wonder word work worry ";
/// What nobody has done to them: they are going, not they are gone.
const DOING: &str = " go come sing sleep live have do try agree talk speak walk run sit stand lie wait stay laugh smile cry die arrive work play rain snow dance swim happen think feel sound seem look listen travel belong depend enjoy ";
/// What goes on in the mind, and so has no *-ing*: I know, not I'm knowing.
const KNOWING: &str = " know agree disagree think believe want need like love hate hope understand see hear feel mean suppose guess wish remember forget prefer doubt appreciate ";
/// What a sentence can be about that is itself something to do: the trick is keep still.
const CLEFTS: &str = " what whatever all thing things best first second third last next line reaction only trick idea plan rule key secret answer advice solution step goal aim job choice option to do does did done let make made help than don't doesn't didn't and or that which who rather better how why where when if whether ";

fn participle(desk: &Desk, sheet: &Sheet, from: usize, i: usize, to: usize, out: &mut Vec<Finding>) {
    let key = sheet.key(desk, i);
    let would = sheet.tag(i) == PRV && key.ends_with(b"'d");
    let have = listed(HAVE, key) || would;
    let be = listed(BE, key);
    if !have && !be {
        return;
    }
    let mut j = i + 1;
    // have you seen; but not: I would have you know
    let opens = i == from || !sheet.t.is_word(i - 1) || sheet.tagged(i - 1, &[WRB, WP, WDT, CC]);
    let asks = have && !would && opens && sheet.one_of(desk, j, PERSONS);
    while j < to && j < i + 4 && (adverb(desk, sheet, j) || asks && j == i + 1) {
        // it is over then go
        if sheet.one_of(desk, j, " so then enough well too ") {
            return;
        }
        j += 1;
    }
    if j >= to || !sheet.t.is_word(j) || sheet.t.gap[j] != gap::SPACE || sheet.t.has(j, flag::CAP) {
        return;
    }
    let w = word(desk, sheet, j);
    if w == NONE {
        return;
    }
    let verb = sheet.key(desk, j);
    // the money she had went
    if have && i >= from + 2 && sheet.tag(i - 1) == PRP && is_noun(sheet.tag(i - 2)) {
        return;
    }
    // all that he had went to her; what it was became clear; a being, the must have toy
    let opened = lately(desk, sheet, from, i, 4, OPENERS) && !(asks && !lately(desk, sheet, from, i, 4, " that which who as than way "));
    if opened || key == b"being" && is_noun(sheet.tag(i)) || i >= from + 2 && sheet.one_of(desk, i - 1, " must ") && sheet.tag(i - 2) == DT {
        return;
    }
    // proved and shaved are as good as proven and shaven
    if listed(" was were proved showed swelled mowed sewed sowed shaved sheared strewed hewed ", verb) || be && (listed(" broke woke shook wore bore ", verb) || verb == b"did" && key != b"been") {
        return;
    }
    let next = sheet.tag(j + 1);
    // had saw marks, a rose
    let past = if hidden(desk, sheet, j) {
        have && !is_noun(next) && !listed(" found felt ", verb) && (verb != b"dove" && verb != b"rose" || sheet.tag(j) != NN)
    } else {
        past_only(desk, w) && matches!(sheet.tag(j), VBD | VBN | VB | VBP)
    };
    let found = if past {
        wrong_past(desk, sheet, i, j, have)
    } else if would {
        None
    } else if have {
        wrong_after_have(desk, sheet, from, i, j, to)
    } else {
        wrong_after_be(desk, sheet, from, i, j, to)
    };
    let Some((whole, level, mut fixes)) = found else { return };
    if fixes.is_empty() || fixes[0].is_empty() {
        return;
    }
    for fix in fixes.iter_mut() {
        like(sheet, whole, j + 1, fix);
    }
    let mut f = sheet.finding(if whole == j { note::PARTICIPLE } else { note::WORD_FORM }, whole, j + 1, level);
    f.args.push(sheet.bytes(i).to_vec());
    f.args.push(fixes[0].clone());
    f.fixes = fixes;
    f.group = verb.to_vec();
    out.push(f);
}

/// Where a correction starts, how sure it is, and what it offers.
type Mended = Option<(usize, u8, Vec<Vec<u8>>)>;

/// Does a space or a mark that ends something follow the word at `j`?
fn loose_end(sheet: &Sheet, j: usize, to: usize) -> bool {
    j + 1 >= to || sheet.t.gap[j + 1] != gap::NONE || sheet.tagged(j + 1, &[STOP, COMMA, CLOSE, COLON, BRACKET])
}

/// Has went, was wrote.
fn wrong_past(desk: &Desk, sheet: &Sheet, i: usize, j: usize, have: bool) -> Mended {
    let w = word(desk, sheet, j);
    let done = desk.book.lexicon.verb(verb_of(desk, w), form::DONE, desk.dialect);
    if done == NONE || done == w {
        return None;
    }
    // he'd took: he had taken, or he would take
    let mut fixes = vec![show(desk, done)];
    if sheet.tag(i) == PRV {
        fixes.push(show(desk, verb_of(desk, w)));
    }
    Some((j, if have { SURE } else { LIKELY }, fixes))
}

/// Has change, have you see, has making.
fn wrong_after_have(desk: &Desk, sheet: &Sheet, from: usize, i: usize, j: usize, to: usize) -> Mended {
    let w = word(desk, sheet, j);
    let lexicon = &desk.book.lexicon;
    let (key, verb, tag) = (sheet.key(desk, i), sheet.key(desk, j), sheet.tag(j));
    let object = j + 1 < to && sheet.tagged(j + 1, &[DT, PRP, PRPS]);
    if is_form(desk, w, form::PLAIN) && !is_form(desk, w, form::DONE) && lexicon.is_verb(w) && matches!(tag, VB | VBP | NN) {
        // had better go; do you have see it; the ones they have work fine
        if key == b"having" || lately(desk, sheet, from, j, 5, " to do does did done let make made help than don't doesn't didn't and or better best rather sooner ") && !listed(HAVE_NOT, key) || listed(" do be have let need help make better ", verb) || usual(desk, sheet, j, JJ) {
            return None;
        }
        // we have contact; but: we have contact you, it has often rain
        let done = sheet.one_of(desk, j - 1, " already often never just recently finally ever ");
        if listed(LONE, verb) && !done && !sheet.one_of(desk, j + 1, " me him us them you it ") {
            return None;
        }
        // has repair shops; have play time; have change for the bus; have write access
        let next = sheet.tag(j + 1);
        let noun = usual(desk, sheet, j, NN);
        if noun && (is_noun(next) || is_verb(next) || matches!(next, JJ | DASH | CC | NPS | FW | OTHER) || sheet.t.has(j + 1, flag::CAP) || sheet.one_of(desk, j + 1, " of for enough up ")) || verb == b"write" && is_noun(next) || !loose_end(sheet, j, to) {
            return None;
        }
        // a thing that is hardly ever a verb: they have dog
        if tag == NN && !usual(desk, sheet, j, VB) {
            return None;
        }
        return Some((j, LIKELY, vec![show(desk, lexicon.verb(w, form::DONE, desk.dialect))]));
    }
    let plain = lexicon.plain(w);
    if tag == VBG && lexicon.is_verb(plain) && !listed(" given granted provided providing considering including regarding concerning excluding following depending according ", verb) {
        // has making the
        let done = lexicon.verb(plain, form::DONE, desk.dialect);
        let who = i > from && sheet.tagged(i - 1, &[PRP, NNP, NN, NNS]);
        if done == NONE || !listed(HAVE_NOT, key) && (!object || !who || lately(desk, sheet, from, i, 12, " how what which who that do does did ")) {
            return None;
        }
        let mut been = b"been ".to_vec();
        been.extend_from_slice(&show(desk, w));
        return Some((j, LIKELY, vec![been, show(desk, done)]));
    }
    None
}

/// Was bake, can be use, they are sing, it is seems.
fn wrong_after_be(desk: &Desk, sheet: &Sheet, from: usize, i: usize, j: usize, to: usize) -> Mended {
    let w = word(desk, sheet, j);
    let lexicon = &desk.book.lexicon;
    let (key, verb, tag) = (sheet.key(desk, i), sheet.key(desk, j), sheet.tag(j));
    let is = listed(IS, key);
    let person = listed(" i'm we're they're you're ", key) || i > from && sheet.one_of(desk, i - 1, " i we they you he she ");
    let subject = person || i > from && sheet.tagged(i - 1, &[PRP, NN, NNS, NNP, WP]);
    if is_form(desk, w, form::PLAIN) && !is_form(desk, w, form::DONE) && lexicon.is_verb(w) && matches!(tag, VB | VBP | NN) {
        let by = sheet.one_of(desk, j + 1, " by ");
        let next = sheet.tag(j + 1);
        // my name is Grant; be love, be cause for; hoist by his own petard
        if listed(" do be have let need help make meet hoist ", verb) && !(verb == b"have" && person) || usual(desk, sheet, j, JJ) || listed(LONE, verb) || !loose_end(sheet, j, to) {
            return None;
        }
        // a follow up, a start up
        if !is && usual(desk, sheet, j, NN) && sheet.one_of(desk, j + 1, " up out off down over ") {
            return None;
        }
        // a noun more often than not: it must look like something done
        let row = sheet.r.row[j] as usize * WORDS;
        let verbal = desk.words.prior[row + VB as usize] <= desk.words.prior[row + NN as usize] + 12;
        if tag == NN && !(verbal && (by || !is && matches!(next, STOP | COMMA | TO | RB))) {
            return None;
        }
        if tag != NN && usual(desk, sheet, j, NN) && is_noun(next) && !by {
            return None;
        }
        // the trick is keep still; all he did was run
        if is && (!subject || sheet.r.sure[j] < 60 && !by && usual(desk, sheet, j, NN) || since_mark(desk, sheet, from, i, CLEFTS) || sheet.one_of(desk, j - 1, " out in up down off here there over on back away ")) {
            return None;
        }
        if !is && lately(desk, sheet, from, i, 4, CLEFTS) && !by && !lately(desk, sheet, from, i, 3, " to can could will would may might must should shall has have had ") {
            return None;
        }
        let done = show(desk, lexicon.verb(w, form::DONE, desk.dialect));
        let ing = show(desk, lexicon.verb(w, form::ING, desk.dialect));
        // they are sing; I am have a good time; but: he was kill
        let doing = !by && (listed(DOING, verb) || is && person && j + 1 < to && sheet.tagged(j + 1, &[DT, PRPS, PRP, NN, NNS]));
        if is && listed(" am i'm ", key) && !by {
            // I'm have written
            if verb == b"have" && next == VBN {
                return Some((i, LIKELY, vec![b"I have".to_vec()]));
            }
            // I am agree
            let (mut going, mut gone) = (sheet.slice(i, j).to_vec(), sheet.slice(i, j).to_vec());
            going.push(b' ');
            going.extend_from_slice(&ing);
            gone.push(b' ');
            gone.extend_from_slice(&done);
            let mut fixes = Vec::new();
            if listed(KNOWING, verb) {
                // I totally agree
                let mut plain = if key == b"i'm" { b"I ".to_vec() } else { Vec::new() };
                if j > i + 1 {
                    plain.extend_from_slice(sheet.slice(i + 1, j));
                    plain.push(b' ');
                }
                plain.extend_from_slice(&show(desk, w));
                fixes.push(plain);
            }
            fixes.push(going);
            if !listed(DOING, verb) {
                fixes.push(gone);
            }
            return Some((i, LIKELY, fixes));
        }
        let fixes = if doing { vec![ing, done] } else if is { vec![done, ing] } else { vec![done] };
        return Some((j, LIKELY, fixes));
    }
    if listed(" is are was were ", key) && tag == VBZ && subject && is_form(desk, w, form::S) && !is_form(desk, w, form::PLAIN) && !listed(" is was has does ", verb) {
        // it is seems
        if sheet.r.sure[j] < 90 || sheet.one_of(desk, j - 1, " as ") || lately(desk, sheet, from, i, 12, " what whatever that which who where wherever how when whoever why ") {
            return None;
        }
        let mut was = sheet.slice(i, j).to_vec();
        was.push(b' ');
        was.extend_from_slice(&show(desk, lexicon.verb(lexicon.plain(w), form::DONE, desk.dialect)));
        return Some((i, LIKELY, vec![show(desk, w), was]));
    }
    None
}

const HELPERS: &str = " have has had having haven't hasn't hadn't be is are was were been being am isn't aren't wasn't weren't do does did don't doesn't didn't can could will would shall should may might must can't couldn't cannot won't wouldn't shouldn't mustn't let lets make makes made help helps helped see saw watch watched hear heard feel felt i've you've we've they've he's she's it's i'd he'd she'd we'd they'd you'd that's there's who's who've to ";

/// Verbs that go on with a clause of its own: I hope it works, but not: I saw it work.
const THINKS: &str = " think thinks thought hope hopes hoped know knows knew believe believes believed say says said guess suppose assume assumed mean means imagine realize realized realise realised pretend fear feared swear bet doubt sure afraid glad sorry certain ";

/// Is `i` the subject of what follows, and not what an earlier verb acts on?
fn opens_clause(desk: &Desk, sheet: &Sheet, from: usize, i: usize) -> bool {
    if i == from || sheet.t.has(i, flag::START) {
        return true;
    }
    if sheet.point(i - 1) || sheet.one_of(desk, i - 1, THINKS) && !is_noun(sheet.tag(i - 1)) {
        return true;
    }
    // he and she go
    if sheet.one_of(desk, i - 1, " and or nor than as ") {
        return i - 1 == from && sheet.one_of(desk, from, " as ");
    }
    // the last few words must not call for a plain form: did he go, let it fall
    for k in i.saturating_sub(3).max(from)..i {
        if listed(HELPERS, sheet.key(desk, k)) && !sheet.point(k) {
            return false;
        }
    }
    sheet.tagged(i - 1, &[IN, CC, WRB, WDT, WP, RB]) && !sheet.one_of(desk, i - 1, LINKS) && !sheet.one_of(desk, i - 1, " like beside besides near past ")
}

/// Is the word at `j` a plain verb here? *VB* and *VBP* are for ever in doubt between themselves.
fn plain_verb(desk: &Desk, sheet: &Sheet, j: usize) -> bool {
    sheet.tagged(j, &[VB, VBP]) && is_form(desk, word(desk, sheet, j), form::PLAIN) && (sheet.r.sure[j] > 40 || !can_be_else(desk, sheet, j))
}

/// Is the word at `j` often something other than a plain verb?
fn can_be_else(desk: &Desk, sheet: &Sheet, j: usize) -> bool {
    [NN, JJ, RB, IN, VBD, VBN, NNS, NNP].iter().any(|&tag| usual(desk, sheet, j, tag))
}

/// Verbs of today: if he come is an old way to say it, and if he want is not.
const MODERN: &str = " want need like look work open use start stop run try play help click ";
const IFS: &str = " if though although whether unless until till before ";
/// Words after which somebody is to do a thing, and may not have done it: they insist that he stay.
const WISHES: &str = " wish wished wishes lest suggest suggested suggests suggesting suggestion recommend recommended recommends recommending recommendation demand demanded demands demanding insist insisted insists insisting request requested requests requesting require required requires requirement ask asked asks asking propose proposed proposes proposing proposal urge urged urges order ordered orders command commanded condition conditions pray prayed prayer beg begged decree rule ruled stipulate stipulated important essential necessary vital crucial imperative desirable advisable rather prefer preferred let ";
/// The same, but only right before *that*: it is good that a man remember.
const FITTING: &str = " good better best fit fitting proper right meet such ";

/// Does a wish or a doubt stand before `i`, so that the verb may keep its plain form?
fn wished(desk: &Desk, sheet: &Sheet, from: usize, i: usize) -> bool {
    (from..i).any(|k| sheet.one_of(desk, k, WISHES) || sheet.one_of(desk, k, IFS) || sheet.one_of(desk, k, " that "))
}

/// The same for the verb at `j`, which has no *-s*: that he go, if he come, when thou art.
fn may_wish(desk: &Desk, sheet: &Sheet, from: usize, i: usize, j: usize) -> bool {
    (from..i).any(|k| sheet.one_of(desk, k, WISHES) || sheet.one_of(desk, k, " thou ") || sheet.one_of(desk, k, FITTING) && sheet.one_of(desk, k + 1, " that "))
        || !sheet.one_of(desk, j, MODERN) && (from..i).any(|k| sheet.one_of(desk, k, IFS))
}

fn pronoun_verb(desk: &Desk, sheet: &Sheet, from: usize, i: usize, to: usize, out: &mut Vec<Finding>) {
    let key = sheet.key(desk, i);
    // this mean that: only at the start, with something to act on; that sound like a plan
    let this = i == first_word(sheet, from, to) && listed(" this that ", key) && i + 2 < to && usual(desk, sheet, i + 1, VB) && !sheet.one_of(desk, i + 1, " do have be ") && (plain_verb(desk, sheet, i + 1) || sheet.tag(i + 1) == NN && !goes_on(desk, sheet, i + 2, to)) && (sheet.tagged(i + 2, &[DT, PRP, PRPS, TO]) || sheet.one_of(desk, i + 2, " that like good great right very so "));
    let one = this || listed(" he she it ", key);
    let many = listed(" we they you ", key);
    let me = key == b"i";
    if !one && !many && !me || i > from && sheet.t.gap[i] == gap::NONE && !sheet.tagged(i - 1, &[OPEN, BRACKET, DASH, COMMA, STOP]) {
        return;
    }
    let mut j = i + 1;
    // she had better go, as speech has it: she better go
    while j < to && j < i + 3 && adverb(desk, sheet, j) && !sheet.one_of(desk, j, " not cannot better best ") {
        j += 1;
    }
    if j >= to || !sheet.t.is_word(j) || sheet.t.gap[j] != gap::SPACE || !opens_clause(desk, sheet, from, i) {
        return;
    }
    let w = word(desk, sheet, j);
    if w == NONE {
        return;
    }
    let lexicon = &desk.book.lexicon;
    let verb = sheet.key(desk, j);
    let tag = sheet.tag(j);
    // I seen, he done
    if done_only(desk, w) && matches!(tag, VBN | VBD) && !listed(" born worn ", verb) && !(i > from && sheet.one_of(desk, i - 1, " before after behind beneath around above below beyond over under near past than with ")) {
        let plain = lexicon.plain(w);
        let past = show(desk, lexicon.verb(plain, form::PAST, desk.dialect));
        let mut f = sheet.finding(note::PARTICIPLE, j, j + 1, if key == b"it" || key == b"you" { LIKELY } else { SURE });
        f.args.push(sheet.bytes(i).to_vec());
        f.args.push(past.clone());
        f.fixes.push(past);
        let mut have = if one { b"has ".to_vec() } else { b"have ".to_vec() };
        have.extend_from_slice(verb);
        f.fixes.push(have);
        f.group = verb.to_vec();
        out.push(f);
        return;
    }
    if listed(" was were is are am be been don't doesn't isn't aren't wasn't weren't hasn't haven't ", verb) {
        return; // the patterns see to these
    }
    let mut fix = Vec::new();
    // it always rain in April: a noun cannot follow *he* or *it*
    let noun = one && !this && tag == NN && usual(desk, sheet, j, VB) && (j + 1 >= to || sheet.tagged(j + 1, &[IN, TO, DT, PRP, PRPS, STOP, COMMA, RB]));
    if one && (this || noun || plain_verb(desk, sheet, j)) && is_form(desk, w, form::PLAIN) {
        // he put, he read: the past looks the same
        if is_form(desk, w, form::PAST) || listed(TROUBLED, verb) || may_wish(desk, sheet, from, i, j) {
            return;
        }
        if listed(" need dare ", verb) || usual(desk, sheet, j, RB) && sheet.r.sure[j] < 100 || j + 1 < to && sheet.one_of(desk, j + 1, " not ") {
            return;
        }
        fix = show(desk, lexicon.verb(w, form::S, desk.dialect));
    } else if (many || me) && tag == VBZ && sheet.r.sure[j] > 40 && is_form(desk, w, form::S) && !is_form(desk, w, form::PLAIN) {
        fix = show(desk, lexicon.plain(w));
    }
    if fix.is_empty() {
        return;
    }
    let mut f = sheet.finding(note::AGREEMENT, j, j + 1, if key == b"it" || key == b"you" { LIKELY } else { SURE });
    f.args.push(sheet.bytes(i).to_vec());
    f.args.push(fix.clone());
    f.fixes.push(fix);
    f.group = verb.to_vec();
    out.push(f);
}

// ---- the list of items are ----

/// 1 for is and goes, 2 for are and go, 0 for a verb that fits both.
fn verb_number(desk: &Desk, sheet: &Sheet, j: usize) -> u8 {
    let key = sheet.key(desk, j);
    if listed(" is was has does isn't wasn't hasn't doesn't ", key) {
        return if sheet.tagged(j, &[VBZ, VBD, VBP]) { 1 } else { 0 };
    }
    if listed(" are were have do aren't weren't haven't don't ", key) {
        return if sheet.tagged(j, &[VBP, VBD, VBZ]) { 2 } else { 0 };
    }
    let w = word(desk, sheet, j);
    // peace be with you; an add-in
    if sheet.t.has(j, flag::CAP) || w == NONE || is_form(desk, w, form::PAST) || listed(TROUBLED, key) || key == b"be" || j + 1 < sheet.len() && sheet.t.gap[j + 1] == gap::NONE && sheet.is_point(j + 1, 0x2D) {
        return 0;
    }
    let sure = sheet.r.sure[j];
    match sheet.tag(j) {
        VBZ if (sure >= 100 || !usual(desk, sheet, j, NNS)) && goes(desk, w) => 1,
        VBP | VB if (sure >= 160 || !can_be_else(desk, sheet, j)) && is_form(desk, w, form::PLAIN) => 2,
        _ => 0,
    }
}

/// Who or what the clause from `i` is about, and how many where the noun alone can tell.
fn about(desk: &Desk, sheet: &Sheet, i: usize, to: usize) -> Option<Thing> {
    if sheet.one_of(desk, i, " thou thee ") {
        return None;
    }
    // both of them, many of the men; these three
    if sheet.one_of(desk, i, " both many several few some most all ") && sheet.one_of(desk, i + 1, " of ") {
        if sheet.one_of(desk, i + 2, " them us you ") {
            return Some(Thing { head: i, to: i + 3, many: 2 });
        }
        let of = thing(desk, sheet, i + 2, to)?;
        return Some(Thing { head: i, to: of.to, many: if sheet.tag(of.head) == NNS && of.many == 2 { 2 } else { 0 } });
    }
    if sheet.one_of(desk, i, " these those the ") && sheet.one_of(desk, i + 1, " two three four five six seven eight nine ten ") && sheet.tag(i + 2) == VBZ {
        return Some(Thing { head: i + 1, to: i + 2, many: 2 });
    }
    // then adding more members: it is the adding that does it
    let mut k = i;
    while k < to && adverb(desk, sheet, k) {
        k += 1;
    }
    if k > i && k < to && sheet.tag(k) == VBG {
        return None;
    }
    let mut who = thing(desk, sheet, i, to)?;
    // Peter walk to school: the second is no noun
    if who.head == i + 1 && sheet.tag(i) == NNP && person(desk, sheet, i) && acts_as_verb(desk, sheet, i, i + 1, to) {
        return Some(Thing { head: i, to: i + 1, many: 1 });
    }
    if who.head == i && sheet.one_of(desk, who.to, " else ") {
        who.to += 1;
    }
    let head = sheet.key(desk, who.head);
    if who.many != 0 || sheet.tag(who.head) != NNS || (i..who.head).any(|k| sheet.one_of(desk, k, " a an each every another one this that half no ")) || sheet.t.has(who.head, flag::CAP) && !sheet.t.has(who.head, flag::START) {
        return Some(who);
    }
    // many people, two boys, the gardens
    let w = word(desk, sheet, who.head);
    let plain = who.head > i && sheet.tagged(who.head - 1, &[DT, PRPS, CD, JJ, JJS, JJR, NPS]) || sheet.r.sure[who.head] >= 90;
    if head == b"people" || plain && !listed(EITHER, head) && !listed(SPANS, head) && w != NONE && counted(desk, desk.book.lexicon.singular(w)) {
        who.many = 2;
    }
    Some(who)
}

/// The verb as the other number wants it.
fn other_number(desk: &Desk, sheet: &Sheet, j: usize) -> Vec<u8> {
    let key = sheet.key(desk, j);
    let pairs: [(&[u8], &[u8]); 8] = [
        (b"is", b"are"),
        (b"was", b"were"),
        (b"has", b"have"),
        (b"does", b"do"),
        (b"isn't", b"aren't"),
        (b"wasn't", b"weren't"),
        (b"hasn't", b"haven't"),
        (b"doesn't", b"don't"),
    ];
    for (a, b) in pairs {
        if key == a {
            return b.to_vec();
        }
        if key == b {
            return a.to_vec();
        }
    }
    let w = word(desk, sheet, j);
    if goes(desk, w) && !is_form(desk, w, form::PLAIN) { show(desk, verb_of(desk, w)) } else { show(desk, desk.book.lexicon.verb(w, form::S, desk.dialect)) }
}

pub const LINKS: &str = " of in on at with for from by near under over behind beside about between among against during without within along through into onto across around inside outside above below beyond to ";
const STARTS: &str = " if when because although while since that where whether unless until before after though but so ";

fn agreement(desk: &Desk, sheet: &Sheet, from: usize, to: usize, out: &mut Vec<Finding>) {
    for s in from..to {
        // the man who have
        if s > from && sheet.tagged(s, &[WP, WDT]) && sheet.one_of(desk, s, " who which that ") {
            relative(desk, sheet, from, s, to, out);
            continue;
        }
        // where a clause may begin
        let after_and = s > from + 4 && sheet.one_of(desk, s - 1, " and ") && sheet.tag(s - 2) == COMMA && said(sheet, from, s - 2);
        // after a comma: In spring, the leaves; but not a list, or a name's other name
        let opening = first_word(sheet, from, to);
        // older, wealthier people are more of what came before
        let after_comma = s > from + 1 && sheet.tag(s - 1) == COMMA && !(sheet.tagged(s, &[JJ, JJR, JJS]) && sheet.tagged(s - 2, &[JJ, JJR, JJS])) && (said(sheet, from, s - 1) || sheet.tagged(opening, &[IN, WRB, RB, TO, VBN]) && (opening..s - 1).all(|k| sheet.tag(k) != COMMA));
        let begins = s == first_word(sheet, from, to)
            || after_and
            || after_comma
            // after the fall of the empire: not a clause at all
            // so many people, so great a man: no clause either
            // everybody but the king has
            || s > from && !(sheet.one_of(desk, s - 1, " so ") && sheet.tagged(s, &[JJ, RB])) && !(sheet.one_of(desk, s - 1, " but ") && lately(desk, sheet, from, s - 1, 4, " everyone everybody everything anyone anybody anything nobody nothing none no all any ")) && !(s > opening + 1 && sheet.tag(s - 2) != COMMA && sheet.one_of(desk, s - 1, " after before until since ")) && ( sheet.t.is_word(s - 1) && listed(STARTS, sheet.key(desk, s - 1)) && sheet.tagged(s - 1, &[IN, WRB, CC, WDT, RB]));
        if !begins || !sheet.t.is_word(s) || sheet.speech(s) && s > from && !sheet.speech(s - 1) && s != first_word(sheet, from, to) {
            continue;
        }
        // there is books, here is the keys
        if s + 2 < to && (sheet.tag(s) == EX || sheet.one_of(desk, s, " here ")) {
            there(desk, sheet, s, to, out);
            continue;
        }
        // she and her brother
        let first = if sheet.one_of(desk, s, " he she you they we ") && sheet.one_of(desk, s + 1, " and ") { Some(Thing { head: s, to: s + 1, many: 0 }) } else { about(desk, sheet, s, to) };
        let Some(first) = first else { continue };
        let name = sheet.tag(first.head) == NNP;
        // the king and the queen is
        if sheet.one_of(desk, first.to, " and ") {
            both(desk, sheet, s, first, to, out);
            continue;
        }
        if first.many == 0 {
            continue;
        }
        // two years afterwards was the end of it
        if sheet.one_of(desk, first.to, " afterwards afterward later ago earlier before after since hence ") {
            continue;
        }
        // Tom like the sea, my brother work here: a noun or a small word may be the verb
        let guessed = first.many == 1 && verb_number(desk, sheet, first.to) == 0 && acts_as_verb(desk, sheet, first.head, first.to, to);
        let end = if guessed { Some(first.to) } else { phrase_end(desk, sheet, first.to, to) };
        let Some(mut p) = end else { continue };
        if sheet.one_of(desk, p, " and ") {
            continue;
        }
        while p < to && adverb(desk, sheet, p) && !sheet.one_of(desk, p, " not cannot ") {
            p += 1;
        }
        if p >= to || !sheet.t.is_word(p) || sheet.t.gap[p] != gap::SPACE || sheet.one_of(desk, first.head, " cannot ") {
            continue;
        }
        let has = if guessed { 2 } else { verb_number(desk, sheet, p) };
        if has == 0 || has == first.many {
            continue;
        }
        let verb = sheet.key(desk, p);
        // so great confidence have I
        if has == 2 && sheet.one_of(desk, p + 1, " i we they you he she ") {
            continue;
        }
        // if the king were; that the man go
        if has == 2 && (verb == b"were" || !listed(" are have do don't aren't haven't ", verb)) && (if verb == b"were" { wished(desk, sheet, from, s) } else { may_wish(desk, sheet, from, s, p) } || listed(WISHES, sheet.key(desk, s))) {
            continue;
        }
        // God have mercy on us
        if has == 2 && sheet.one_of(desk, first.head, " god lord heaven heavens christ jesus allah devil deuce fortune ") {
            continue;
        }
        // the dogs barks: only when nothing else could be the verb
        let common = listed(" is was has does isn't wasn't hasn't doesn't are were have do aren't weren't haven't don't ", verb);
        // anybody want a beer? everyone listen up! before the match add salt; the next day repeat it
        if has == 2 && !common && not_said(desk, sheet, from, s, first, to) {
            continue;
        }
        // Raw Materials draws on this: a title
        if has == 1 && (s..first.to).any(|k| k > opening && sheet.t.has(k, flag::CAP) && sheet.tag(k) != NNP) {
            continue;
        }
        let next = sheet.tag(p + 1);
        if !common && p + 1 < to {
            // the boys needs help, but not: the windows updates page, the boys fights began, skills needs analysis
            if is_verb(next) || next == MD || is_noun(next) && !(has == 1 && sheet.r.sure[p] >= 200 && sheet.tagged(s, &[DT, PRPS, CD])) {
                continue;
            }
            // the results of the test shows: only where it can hardly be a noun
            if first.to != p && !adverb(desk, sheet, p - 1) && (sheet.r.sure[p] < 200 || sheet.r.sure[p] < 320 && usual(desk, sheet, p, if has == 1 { NNS } else { NN }) && !sheet.tagged(p + 1, &[DT, PRP, PRPS])) {
                continue;
            }
        }
        // to begin with a name is a guess: Smith have
        if name && !common && (has == 1 || first.head > s + 1 || !person(desk, sheet, first.head) || first.head == s && desk.book.lexicon.is(sheet.found(desk, s).base, kinds::WORD) && sheet.r.sure[s] < 1000 && !guessed_name(desk, sheet, s)) {
            continue;
        }
        let mut fix = other_number(desk, sheet, p);
        if fix.is_empty() {
            continue;
        }
        like(sheet, p, p + 1, &mut fix);
        let near = first.to == p;
        // the band are, the firm have: many people say it so
        // and Jobs was, Woods has: a word that opens a sentence may be a name
        let level = if name && has == 2 && common || has == 1 && first.head == s && s == opening && sheet.t.has(s, flag::CAP) { PERHAPS } else if common && near && sheet.r.sure[first.head] > 200 { SURE } else { LIKELY };
        let mut f = sheet.finding(note::AGREEMENT, p, p + 1, level);
        f.args.push(sheet.slice(s, first.to).to_vec());
        f.args.push(fix.clone());
        f.fixes.push(fix);
        f.group = sheet.key(desk, first.head).to_vec();
        out.push(f);
    }
}

/// Is a plain verb after `who` no statement but a question, an order, or an old wish?
fn not_said(desk: &Desk, sheet: &Sheet, from: usize, s: usize, who: Thing, to: usize) -> bool {
    let opening = first_word(sheet, from, to);
    let ends = |mark: u32| (s..to).any(|k| sheet.is_point(k, mark));
    if s == opening && (ends(0x3F) || ends(0x21)) || sheet.tag(who.head) == NNP && (ends(0x21) || sheet.speech(who.head)) {
        return true;
    }
    if s == opening && who.to == who.head + 1 && sheet.one_of(desk, who.head, " everyone everybody someone somebody ") && !sheet.one_of(desk, who.to, KNOWING) {
        return true;
    }
    s > from && sheet.one_of(desk, s - 1, " before after until since ") || sheet.one_of(desk, who.head, " day night morning afternoon evening week month year moment minute second hour time ")
}

/// Tom, Mary: a name that is not a word as well.
fn guessed_name(desk: &Desk, sheet: &Sheet, i: usize) -> bool {
    !usual(desk, sheet, i, NN) && !usual(desk, sheet, i, JJ) && !usual(desk, sheet, i, VB)
}

/// Does the word at `i` name a person, going by the company it keeps?
fn person(desk: &Desk, sheet: &Sheet, i: usize) -> bool {
    desk.scales.of(PERSON, &desk.words, sheet.r.row[i] as usize) >= 95
}

/// Can only the word at `p` be the verb of the clause, whatever the tagger thinks? Peter walk to school.
fn acts_as_verb(desk: &Desk, sheet: &Sheet, who: usize, p: usize, to: usize) -> bool {
    let w = word(desk, sheet, p);
    let like = sheet.one_of(desk, p, " like ");
    // its working like a charm; a heroine like that is
    if like && (sheet.key(desk, who).ends_with(b"ing") || sheet.one_of(desk, p + 1, " that this ")) {
        return false;
    }
    if w == NONE || sheet.one_of(desk, p, " be ") || sheet.t.has(p, flag::CAP) || !(like || sheet.tagged(p, &[NN, VB, VBP]) && usual(desk, sheet, p, VB)) || is_form(desk, w, form::PAST) || !is_form(desk, w, form::PLAIN) || goes_on(desk, sheet, p + 1, to) {
        return false;
    }
    // his brother work in a bank; the milk drink in the glass
    person(desk, sheet, who) && (sheet.tagged(p + 1, &[DT, PRP, PRPS]) || !like && sheet.tagged(p + 1, &[IN, TO, RB]))
}

/// Is there a verb with a tense between the last break before `end` and `end`?
fn said(sheet: &Sheet, from: usize, end: usize) -> bool {
    let mut k = end;
    while k > from && !sheet.tagged(k - 1, &[COMMA, COLON, DASH]) {
        k -= 1;
        if is_finite(sheet.tag(k)) {
            return true;
        }
    }
    false
}

/// Past what hangs on a thing: of the men, in it.
fn phrase_end(desk: &Desk, sheet: &Sheet, mut p: usize, to: usize) -> Option<usize> {
    while p + 1 < to && sheet.t.is_word(p) && (listed(LINKS, sheet.key(desk, p)) || sheet.one_of(desk, p, " like ")) && sheet.tagged(p, &[IN, TO, RP]) {
        // of the men; of him
        if sheet.tag(p + 1) == PRP {
            p += 2;
            continue;
        }
        p = thing(desk, sheet, p + 1, to)?.to;
    }
    Some(p)
}

/// My mother and my father was; Tom and Mary lives; my brother and I was.
fn both(desk: &Desk, sheet: &Sheet, s: usize, first: Thing, to: usize, out: &mut Vec<Finding>) {
    let and = first.to;
    // one of two: a thing with its own small word, or somebody
    let owned = |i: usize| sheet.tagged(i, &[DT, PRPS]) && !sheet.one_of(desk, i, " each every either neither no any this that ");
    let somebody = |i: usize| sheet.tag(i) == NNP && person(desk, sheet, i) || sheet.one_of(desk, i, " he she they you we ");
    // the cloud burst and the doom was: the first is a clause of its own; between Tom and Mary is
    if !(first.head == s && somebody(s) || owned(s)) || first.head > s + 1 && is_form(desk, word(desk, sheet, first.head), form::PAST) || s > 0 && sheet.one_of(desk, s - 1, " between ") {
        return;
    }
    let second = if sheet.one_of(desk, and + 1, " i he she they you we me him ") { Some(Thing { head: and + 1, to: and + 2, many: 0 }) } else { about(desk, sheet, and + 1, to) };
    let Some(second) = second else { return };
    let lone = second.head == and + 1 && (somebody(second.head) || sheet.one_of(desk, second.head, " i me him "));
    if !owned(and + 1) && !lone || sheet.one_of(desk, second.head, " name names ") {
        return;
    }
    let mut p = second.to;
    while p < to && p < second.to + 2 && adverb(desk, sheet, p) {
        p += 1;
    }
    if p + 1 >= to || sheet.t.gap[p] != gap::SPACE {
        return;
    }
    let common = sheet.one_of(desk, p, " is was has isn't wasn't hasn't doesn't ");
    // she came and he was: a pronoun may begin a clause of its own
    if sheet.one_of(desk, second.head, " he she ") && first.head > s && !person(desk, sheet, first.head) {
        return;
    }
    let goes = sheet.tag(p) == VBZ && goes(desk, word(desk, sheet, p)) && !sheet.t.has(p, flag::CAP);
    if if common { sheet.r.sure[p] < 128 } else { !goes || is_noun(sheet.tag(p + 1)) || is_verb(sheet.tag(p + 1)) || sheet.one_of(desk, p + 1, " of ") } {
        return;
    }
    let mut fix = other_number(desk, sheet, p);
    if fix.is_empty() {
        return;
    }
    like(sheet, p, p + 1, &mut fix);
    let mut f = sheet.finding(note::AGREEMENT, p, p + 1, LIKELY);
    f.args.push(sheet.slice(s, p).to_vec());
    f.args.push(fix.clone());
    f.fixes.push(fix);
    f.group = b"both".to_vec();
    out.push(f);
}

/// Does dogs sleep? Where is my keys?
fn asked(desk: &Desk, sheet: &Sheet, from: usize, to: usize, out: &mut Vec<Finding>) {
    let first = first_word(sheet, from, to);
    let mut i = first;
    let what = sheet.t.is_word(i.min(to - 1)) && i + 1 < to && sheet.tagged(i, &[WRB, WP]) && sheet.one_of(desk, i, " what why how where when who ");
    if what {
        i += 1;
    }
    if i + 2 >= to || !sheet.one_of(desk, i, " do does don't doesn't have has haven't hasn't is are was were isn't aren't wasn't weren't ") {
        return;
    }
    // is there any seats left?
    if sheet.one_of(desk, i + 1, " there ") {
        there(desk, sheet, i + 1, to, out);
        return;
    }
    let key = sheet.key(desk, i);
    let mut asks = false;
    for k in i..to {
        asks |= sheet.is_point(k, 0x3F);
    }
    let does = listed(" do does don't doesn't ", key);
    let has = listed(" have has haven't hasn't ", key);
    // have the car washed; were the king here
    if !asks && !(does && what) && key != b"does" && key != b"doesn't" {
        return;
    }
    let one = listed(" does doesn't has hasn't is isn't was wasn't ", key);
    let mut many = 0;
    let mut p = i + 1;
    if sheet.one_of(desk, p, " anyone anybody someone somebody everyone everybody nobody anything something nothing everything he she it ") {
        many = 1;
        p += 1;
    } else if sheet.one_of(desk, p, " they we you ") {
        many = 2;
        p += 1;
    } else if let Some(who) = thing(desk, sheet, p, to) {
        // do Crested Geckos need: a plural, for all its capital
        if sheet.tag(who.head) == NNP && sheet.bytes(who.head).ends_with(b"s") {
            return;
        }
        many = who.many;
        // does the lock works: `after_modal` has it
        if does && sheet.tag(who.head) == NNS && who.to < to && sheet.point(who.to) {
            return;
        }
        match phrase_end(desk, sheet, who.to, to) {
            Some(end) => p = end,
            None => return,
        }
    }
    if many == 0 || (many == 1) == one || p >= to {
        return;
    }
    while p < to && adverb(desk, sheet, p) {
        p += 1;
    }
    let next = sheet.tag(p.min(to - 1));
    let fits = if does {
        next == VB || next == VBP
    } else if has {
        // has the boys lived here: the tagger may take it for the past
        matches!(next, VBN | VBD) || sheet.one_of(desk, p, " left found lost ")
    } else {
        what && next == STOP || matches!(next, VBG | VBN | JJ | IN | DT | RB)
    };
    if !fits || sheet.speech(i) != sheet.speech(p.min(to - 1)) {
        return;
    }
    let mut fix = other_number(desk, sheet, i);
    if fix.is_empty() {
        fix = match key {
            b"do" => b"does".to_vec(),
            b"does" => b"do".to_vec(),
            b"don't" => b"doesn't".to_vec(),
            b"doesn't" => b"don't".to_vec(),
            _ => return,
        };
    }
    like(sheet, i, i + 1, &mut fix);
    let mut f = sheet.finding(note::AGREEMENT, i, i + 1, LIKELY);
    f.args.push(sheet.slice(i + 1, p).to_vec());
    f.args.push(fix.clone());
    f.fixes.push(fix);
    f.group = b"asked".to_vec();
    out.push(f);
}

/// Nouns that say what somebody thinks: the claim that repeat orders are up.
const TOLD: &str = " fact idea claim belief news report reports view notion evidence rumour rumours rumor rumors theory argument assumption proof sign signs chance hope hopes fear fears knowledge feeling impression conclusion statement doubt doubts speculation suggestion thought ";

fn relative(desk: &Desk, sheet: &Sheet, from: usize, s: usize, to: usize, out: &mut Vec<Finding>) {
    let mut p = s + 1;
    while p < to && adverb(desk, sheet, p) {
        p += 1;
    }
    if p >= to || !sheet.t.is_word(p) || sheet.t.gap[p] != gap::SPACE {
        return;
    }
    let verb = sheet.key(desk, p);
    let common = listed(" is was has does isn't wasn't hasn't doesn't are were have do aren't weren't haven't don't ", verb);
    if sheet.tag(s - 1) == COMMA || !common && (sheet.r.sure[s] < 100 || p + 1 < to && (is_verb(sheet.tag(p + 1)) || sheet.tag(p + 1) == MD)) {
        return;
    }
    let mut has = verb_number(desk, sheet, p);
    // tools that works, a dog that bark all night: nothing but a verb can stand there
    if has == 0 && (p + 1 >= to || sheet.tagged(p + 1, &[STOP, COMMA, DT, PRP, PRPS, TO, IN, RB])) {
        let w = word(desk, sheet, p);
        if sheet.tag(p) == NNS && usual(desk, sheet, p, VBZ) && goes(desk, w) {
            has = 1;
        } else if sheet.tagged(p, &[NN, VB, VBP]) && usual(desk, sheet, p, VB) && is_form(desk, w, form::PLAIN) && !is_form(desk, w, form::PAST) && !sheet.t.has(p, flag::CAP) {
            has = 2;
        }
    }
    let head = s - 1;
    if has == 0 || !matches!(sheet.tag(head), NN | NNS) || sheet.r.sure[head] < 128 {
        return;
    }
    // the whole phrase, from its first word: and nothing it could belong to before that
    let mut a = head;
    while a > from && (matches!(sheet.tag(a - 1), DT | PRPS | JJ | JJR | JJS | NN | NNP | NNPS | NPS | CD | RB | VBN) && sheet.t.is_word(a - 1)) {
        a -= 1;
    }
    // large-capitalization stocks; produced today; which is that
    if a > from && sheet.t.gap[a] == gap::NONE && sheet.is_point(a - 1, 0x2D) || sheet.one_of(desk, head, " today yesterday tomorrow tonight day days way ways time times bucks ") || sheet.one_of(desk, p + 1, " that why how what where when because ") {
        return;
    }
    // the house in the hills that needs paint; but: we look for people who knows
    let of_verb = a > from + 1 && sheet.tag(a - 1) == IN && !sheet.one_of(desk, a - 1, " as ") && (sheet.tagged(a - 2, &[VB, VBP, VBZ, VBD]) || sheet.tag(a - 2) == JJ);
    if a > from && !of_verb && (sheet.tagged(a - 1, &[IN, CC, COMMA, TO]) || sheet.one_of(desk, a - 1, " it ")) {
        return;
    }
    // a wish to see things that lasts; the claim that repeat orders are up
    if !common && (a > from && sheet.tag(a - 1) == VBG || sheet.one_of(desk, head, TOLD) && sheet.one_of(desk, s, " that ")) {
        return;
    }
    // the only one of the men who has: said both ways
    if sheet.one_of(desk, a, " the these those my our ") || a > from && sheet.one_of(desk, a - 1, " of ") {
        if lately(desk, sheet, from, a + 1, 6, " one ") {
            return;
        }
    }
    let Some(what) = about(desk, sheet, a, s) else { return };
    if what.head != head || what.many == 0 || what.many == has || verb == b"were" && what.many == 1 {
        return;
    }
    // it comes into play which adds: a noun with nothing before it may be part of what is done
    if has == 2 && !common && a == head && a > from {
        return;
    }
    // it raises the levels, which means more work: people leave out the comma
    if has == 1 && sheet.one_of(desk, s, " which ") && (!common || of_verb) && a > first_word(sheet, from, to) && !sheet.one_of(desk, a - 1, IS) {
        return;
    }
    let mut fix = other_number(desk, sheet, p);
    if fix.is_empty() {
        return;
    }
    like(sheet, p, p + 1, &mut fix);
    let mut f = sheet.finding(note::AGREEMENT, p, p + 1, LIKELY);
    f.args.push(sheet.slice(a, s).to_vec());
    f.args.push(fix.clone());
    f.fixes.push(fix);
    f.group = sheet.key(desk, head).to_vec();
    out.push(f);
}

/// There is two books; here is the keys; is there any seats?
fn there(desk: &Desk, sheet: &Sheet, s: usize, to: usize, out: &mut Vec<Finding>) {
    let turned = s > 0 && sheet.one_of(desk, s - 1, " is was isn't wasn't are were aren't weren't ") && sheet.one_of(desk, s, " there ");
    let p = if turned { s - 1 } else { s + 1 };
    if !sheet.one_of(desk, p, " is was isn't wasn't are were aren't weren't ") {
        return;
    }
    let has = verb_number(desk, sheet, p);
    let mut j = p.max(s) + 1;
    while j < to && adverb(desk, sheet, j) {
        j += 1;
    }
    let (from, _) = sheet.sentence(s);
    if has == 2 && (sheet.one_of(desk, j, " enough no any some more such plenty ") || sheet.one_of(desk, p, " were weren't ") && wished(desk, sheet, from, s)) {
        return;
    }
    let Some(mut what) = thing(desk, sheet, j, to) else { return };
    // here is the way in: only a plain noun
    if sheet.one_of(desk, s, " here ") && (what.many != 2 || has != 1 || sheet.r.sure[what.head] < 200) {
        return;
    }
    // some books, 2 books, a lot of books: the noun alone decides
    if has == 1 && what.many == 0 {
        if sheet.one_of(desk, what.head, " lot lots couple plenty ") && sheet.one_of(desk, what.to, " of ") {
            what = match thing(desk, sheet, what.to + 1, to) {
                Some(of) => of,
                None => return,
            };
        }
        let w = word(desk, sheet, what.head);
        let some = sheet.tagged(j, &[CD]) && !sheet.one_of(desk, j, " one ") && sheet.bytes(j) != b"1" || sheet.one_of(desk, j, " some any no many several few such other more ");
        if some && sheet.tag(what.head) == NNS && sheet.r.sure[what.head] >= 90 && w != NONE && counted(desk, desk.book.lexicon.singular(w)) && !listed(EITHER, sheet.key(desk, what.head)) && !listed(SPANS, sheet.key(desk, what.head)) {
            what.many = 2;
        }
    }
    if has == 0 || what.many == 0 || what.many == has {
        return;
    }
    // a pen and two books
    if what.to < to && (matches!(sheet.tag(what.to), CC | COMMA) || sheet.one_of(desk, what.to, " and or ")) {
        return;
    }
    // there are circle outside: the noun, not the verb
    let head = word(desk, sheet, what.head);
    if has == 2 && !sheet.tagged(j, &[DT, PRPS, NPS, CD]) && head != NONE && counted(desk, head) {
        let fix = with(sheet, what.head, what.head + 1, what.head, &show(desk, desk.book.lexicon.plural(head)));
        let mut f = sheet.finding(note::NUMBER, what.head, what.head + 1, LIKELY);
        f.args.push(sheet.bytes(p).to_vec());
        f.args.push(sheet.bytes(what.head).to_vec());
        f.fixes.push(fix);
        f.group = sheet.key(desk, what.head).to_vec();
        out.push(f);
        return;
    }
    let mut fix = other_number(desk, sheet, p);
    like(sheet, p, p + 1, &mut fix);
    let mut f = sheet.finding(note::AGREEMENT, p, p + 1, LIKELY);
    f.args.push(sheet.slice(j, what.to).to_vec());
    f.args.push(fix.clone());
    f.fixes.push(fix);
    f.group = b"there".to_vec();
    out.push(f);
}

// ---- my parents house ----

/// People and animals, whose plurals so often want an apostrophe.
const OWNERS: &str = " mothers fathers parents brothers sisters sons daughters friends neighbours neighbors teachers students doctors nurses kings queens princes girls boys childs mans womans mens womens childrens peoples dogs cats horses birds players writers authors readers owners workers drivers ladies babies wives husbands uncles aunts cousins grandmothers grandfathers grandparents soldiers sailors farmers bosses lawyers clients customers patients artists singers visitors guests kids ";
/// Verbs that take someone and then something: he sent the workers food.
const GIVING: &str = " give send tell show bring buy offer pay teach lend owe hand feed serve make read ask cost save get pass grant deny earn win write sell sing cook pour promise throw toss assign award allow charge envy forgive spare wish deal ";
const TIMES: &str = " todays yesterdays tomorrows tonights mondays tuesdays wednesdays thursdays fridays saturdays sundays ";

/// Is the word at `i` some form of one of these verbs?
fn does(desk: &Desk, sheet: &Sheet, i: usize, list: &str) -> bool {
    let w = word(desk, sheet, i);
    w != NONE && is_verb(sheet.tag(i)) && listed(list, &show(desk, desk.book.lexicon.plain(w)))
}

fn belonging(desk: &Desk, sheet: &Sheet, from: usize, i: usize, to: usize, out: &mut Vec<Finding>) {
    let key = sheet.key(desk, i);
    let time = listed(TIMES, key);
    if !time && !listed(OWNERS, key) || i + 1 >= to || !sheet.t.is_word(i + 1) || sheet.t.gap[i + 1] != gap::SPACE {
        return;
    }
    if !is_noun(sheet.tag(i + 1)) || sheet.r.sure[i + 1] < 64 && !time || sheet.one_of(desk, i + 1, " anything something nothing everything everyone rea ") {
        return;
    }
    if !time {
        // the girls love, the boys play, his guests diving: could it be what they do?
        let acts = |tag: u8| usual(desk, sheet, i + 1, tag);
        if acts(VBP) || acts(VB) || acts(VBD) || acts(IN) || acts(RB) || sheet.is_name(i + 1) {
            return;
        }
        if is_form(desk, word(desk, sheet, i + 1), form::ING) && !sheet.one_of(desk, i + 1, " wedding clothing building meeting ") {
            return;
        }
        // I saw my parents yesterday
        if sheet.one_of(desk, i + 1, " yesterday today tonight tomorrow downtown ") {
            return;
        }
        if i == 0 || !sheet.tagged(i - 1, &[DT, PRPS, JJ, NPS, IN, VB, VBD, VBG, VBN, VBP, VBZ]) {
            return;
        }
        // he sent the workers food
        let mut a = i;
        while a > from && a + 4 > i && sheet.tagged(a - 1, &[DT, PRPS, JJ, CD, VBN]) {
            a -= 1;
        }
        if a > from && does(desk, sheet, a - 1, GIVING) {
            return;
        }
    }
    let mut f = sheet.finding(note::BELONGING, i, i + 1, LIKELY);
    let written = sheet.bytes(i);
    let stem = &written[..written.len() - 1];
    let mut one = stem.to_vec();
    one.extend_from_slice(b"'s");
    let mut many = written.to_vec();
    many.push(b'\'');
    curl(sheet, &mut one);
    curl(sheet, &mut many);
    // ladies': the plural only
    let base = desk.book.lexicon.find(&key[..key.len() - 1]);
    if base != NONE && desk.book.lexicon.is(base, kinds::WORD | kinds::NAME) || time {
        f.fixes.push(one);
    }
    if !time && !listed(" mans womans mens womens childrens peoples childs ", key) {
        f.fixes.push(many);
    }
    if f.fixes.is_empty() {
        return;
    }
    f.args.push(written.to_vec());
    f.args.push(f.fixes[0].clone());
    f.group = key.to_vec();
    out.push(f);
}

// ---- its or it's, your or you're ----

/// The word that owns, and the one with a verb in it.
const PAIRS: [(&[u8], &[u8]); 4] = [(b"its", b"it's"), (b"your", b"you're"), (b"their", b"they're"), (b"whose", b"who's")];
/// Words after which a clause begins, and a clause wants a verb.
const CLAUSE: &str = " if that when because think thinks thought know knows knew hope hopes but so and since until unless maybe perhaps while though although whether says said sure glad sorry mean means guess wow oh yes no hey what why how where once plus even trust believe believes afraid bet wish suppose assume confirm say tell ok okay well now like as than ah yeah imagine notice soon then ";
/// Doing words that are hardly ever a thing one has.
const ACTING: &str = " going working coming getting doing making happening saying raining snowing looking trying using having being showing asking taking giving moving telling thinking kidding joking talking sending starting sitting waiting wondering killing driving leaving behaving enjoying eating selling suggesting staying planning running turning becoming acting freezing bothering missing lying standing ";
/// Words that can stand for a thing by themselves: its own, your best, their dead.
const ALONE: &str = " own best worst first last next other others former latter only elder eldest youngest dear beloved favourite favorite equal opposite very same rich poor dead living wounded young old elderly sick blind faithful all ";
/// Verbs that go on with a clause: I think it's summer.
const SAYING: &str = " think thinks thought thinking know knows knew knowing known believe believes believed believing hope hopes hoped hoping guess guessed suppose supposed assume assumed imagine imagined feel feels felt hear heard mean means meant say says said saying suggest suggests suggested claim claims claimed argue argued insist insisted swear swears swore bet wish wished pretend pretended fear feared worry worried doubt doubted realise realised realize realized discover discovered learn learned learnt understand understood forget forgot admit admitted agree agreed explain explained tell tells told promise promised reckon reckoned figure figured decide decided conclude concluded note noted mention mentioned add adds added reply replied answer answered warn warned confirm confirmed deny denied complain complained declare declared ensure see sees saw seen find finds found show shows showed shown prove proves proved proven remember remembers remembered notice noticed check be is are was were been being isn't aren't wasn't weren't seem seems seemed look looks looked appear appears appeared become became ";
/// Nouns that stand bare after *it's*: it's time, it's part of the plan.
const BARE: &str = " time day night morning evening noon midnight dawn dusk bedtime lunchtime dinnertime summer winter spring autumn fall christmas easter game part kind sort type proof home church school work love war lunch dinner breakfast tea tradition fact law plan step number way fun business luck fate karma history nonsense rubbish crap bullshit common mission case man woman king boss family toast party show crunch closing opening standard page chapter level phase stage round week year month season hunting something nothing anything everything anybody somebody nobody everybody anyone someone everyone people things hours days weeks months years minutes seconds ages centuries decades cause ";
/// Words that judge what comes after: it's good people are here.
const JUDGING: &str = " good nice great bad sad true funny possible likely odd strange clear obvious important lucky better best amazing weird sure unlikely wonderful terrible normal rare ";
/// Things that belong to something.
const PARTS: &str = " name names eyes eye tail face head shape size colour color wings origin origins meaning value purpose contents effects effect nest nature owner surface state title position roof ";
const PLACING: &str = " of in on with from by for at into under over through upon within without against between inside across beneath behind above around beyond near to toward towards during alongside amid amidst among amongst onto via per despite throughout about ";

/// Does a clause begin at `i`, going by what stands before it?
fn begins(desk: &Desk, sheet: &Sheet, from: usize, i: usize) -> bool {
    i == from || sheet.t.has(i, flag::START) || sheet.point(i - 1) || sheet.one_of(desk, i - 1, CLAUSE) || is_noun(sheet.tag(i - 1))
}

/// Does a verb with a tense come before the clause is out?
fn goes_on(desk: &Desk, sheet: &Sheet, p: usize, to: usize) -> bool {
    for k in p..to {
        let tag = sheet.tag(k);
        if tag >= STOP || matches!(tag, WRB | WP | WDT) || sheet.one_of(desk, k, " because if when that than while as before after since though although but and or so until unless ") {
            return false;
        }
        if is_finite(tag) {
            return true;
        }
    }
    false
}

struct Phrase {
    /// 0 no noun in it, 1 a noun ends it, 2 we cannot say
    noun: u8,
    to: usize,
}

/// The words from `i` that could hang together before a noun, and the noun.
fn phrase(desk: &Desk, sheet: &Sheet, i: usize, to: usize) -> Phrase {
    let mut j = i;
    while j < to && (sheet.t.is_word(j) || sheet.t.kind[j] == kind::NUMBER) && sheet.t.gap[j] == gap::SPACE {
        let tag = sheet.tag(j);
        if sheet.one_of(desk, j, " not been got gone become ") || matches!(tag, NN | VBG) && sheet.one_of(desk, j, ACTING) && !is_noun(sheet.tag(j + 1)) {
            return Phrase { noun: 0, to: if sheet.one_of(desk, j, ACTING) { j + 1 } else { j } };
        }
        if is_noun(tag) {
            while j + 1 < to && is_noun(sheet.tag(j + 1)) && sheet.t.is_word(j + 1) && sheet.t.gap[j + 1] == gap::SPACE {
                j += 1;
            }
            // its half-hearted, its Mary's
            let glued = j + 1 < to && sheet.t.gap[j + 1] == gap::NONE && !sheet.tagged(j + 1, &[STOP, COMMA, CLOSE, COLON, BRACKET]);
            return Phrase { noun: if glued { 2 } else { 1 }, to: j + 1 };
        }
        if !matches!(tag, JJ | JJR | JJS | RB | RBR | RBS | CD | VBN | VBG) {
            break;
        }
        j += 1;
        // big, bold, and bright; big, bold letters
        let comma = sheet.tag(j) == COMMA;
        let and = if comma { j + 1 } else { j };
        let next = if sheet.tag(and) == CC { and + 1 } else { and };
        if next > j && sheet.tagged(next, &[JJ, JJR, JJS, VBN, VBG, RB, RBR]) {
            j = next;
        } else if comma && (is_noun(sheet.tag(j + 1)) || sheet.tagged(j + 1, &[CD, FW, DASH, OTHER])) {
            return Phrase { noun: 2, to: j };
        }
    }
    // its powerful outside lawyers; your local IT support
    if j < to && (sheet.t.has(j, flag::CAPS) || sheet.one_of(desk, j, " outside inside above below after off over under down up near then ") && is_noun(sheet.tag(j + 1))) {
        return Phrase { noun: 2, to: j };
    }
    let ends = j >= to || matches!(sheet.tag(j), STOP | COMMA | IN | TO | DT | PRP | PRPS | CC | WRB | WP | WDT | MD | RP | VB | VBP | VBZ | VBD | UH | EX);
    Phrase { noun: if ends { 0 } else { 2 }, to: j }
}

/// How sure we are that *its* wants to be *it's*: nothing follows for it to own.
fn wants_verb(desk: &Desk, sheet: &Sheet, from: usize, i: usize, to: usize) -> u8 {
    let next = sheet.tag(i + 1);
    // its no-nonsense style
    if i + 2 < to && sheet.t.gap[i + 2] == gap::NONE && sheet.is_point(i + 2, 0x2D) {
        return 0;
    }
    let begins = begins(desk, sheet, from, i);
    let its = sheet.one_of(desk, i, " its ");
    if sheet.one_of(desk, i + 1, " all both half each ") {
        return if begins && !sheet.tagged(i + 2, &[STOP, COMMA]) && !goes_on(desk, sheet, i + 2, to) { LIKELY } else { 0 };
    }
    if matches!(next, DT | PRP | PRPS | EX) {
        // its every corner; I wonder whose these are; your A record
        let fits = sheet.one_of(desk, i + 1, " every either neither ") || sheet.one_of(desk, i, " whose ") && sheet.one_of(desk, i + 1, " this that these those ");
        return if fits || sheet.is_name(i + 1) { 0 } else { SURE };
    }
    if sheet.one_of(desk, i + 1, " not ") {
        // your not knowing is a pity
        let doing = sheet.tagged(i + 2, &[VBG, VBN]);
        let joined = i > from && sheet.one_of(desk, i - 1, " and ");
        return if !doing { SURE } else if begins && !joined && sheet.one_of(desk, i + 2, ACTING) && !goes_on(desk, sheet, i + 2, to) { LIKELY } else { 0 };
    }
    if its && matches!(next, WRB | WP | WDT) {
        return LIKELY;
    }
    if (its || sheet.one_of(desk, i, " whose ")) && sheet.one_of(desk, i + 1, " been had got ") {
        return LIKELY;
    }
    if matches!(next, IN | RP | TO) || sheet.one_of(desk, i + 1, " like ") {
        if sheet.tagged(i + 2, &[DT, PRP, PRPS]) {
            return LIKELY;
        }
        // your in and out breaths
        if sheet.tag(i + 2) == CC {
            return 0;
        }
        let place = sheet.one_of(desk, i + 1, " in on at under out of with from for about because off up like by over down back ");
        return if place && begins && !goes_on(desk, sheet, i + 1, to) { LIKELY } else { 0 };
    }
    let p = phrase(desk, sheet, i + 1, to);
    if p.noun != 0 || p.to == i + 1 {
        return 0;
    }
    for k in i + 1..p.to {
        // at its finest
        if sheet.one_of(desk, k, ALONE) || sheet.tag(k) == JJS || sheet.one_of(desk, k, " second third ") || sheet.tag(k) == JJ && sheet.key(desk, k).ends_with(b"th") {
            return 0;
        }
    }
    let last = p.to - 1;
    let w = word(desk, sheet, last);
    // its more than forty members
    if sheet.one_of(desk, p.to, " than ") && sheet.tagged(p.to + 1, &[CD]) {
        return 0;
    }
    if w == NONE || sheet.tag(last) == CD || sheet.is_name(last) {
        return 0;
    }
    let acting = sheet.tagged(last, &[VBG, NN]);
    // its being, he says, is to be perceived
    if sheet.one_of(desk, last, " being ") && sheet.tag(p.to) == COMMA {
        return 0;
    }
    // its being late annoyed me; the engine and its working
    if acting || usual(desk, sheet, last, NN) || usual(desk, sheet, last, NNS) || sheet.one_of(desk, last, " due ") {
        let joined = acting && i > from && sheet.one_of(desk, i - 1, " and or ");
        return if begins && !joined && !goes_on(desk, sheet, p.to, to) { LIKELY } else { 0 };
    }
    if begins { LIKELY } else { 0 }
}

/// How sure we are that *it's* wants to be *its*: a thing follows with nothing before it.
fn wants_owner(desk: &Desk, sheet: &Sheet, from: usize, i: usize, to: usize) -> u8 {
    let p = phrase(desk, sheet, i + 1, to);
    let after = sheet.tag(p.to);
    if p.noun != 1 || matches!(after, WP | WDT | WPS) || sheet.one_of(desk, p.to, " that who which ") {
        return 0;
    }
    let head = p.to - 1;
    let w = word(desk, sheet, head);
    if !sheet.tagged(head, &[NN, NNS]) || w == NONE || sheet.r.sure[head] < 60 {
        return 0;
    }
    let mut bare = listed(BARE, sheet.key(desk, head));
    let mut judging = false;
    for k in i + 1..head {
        if sheet.tag(k) == COMMA {
            return 0;
        }
        bare |= listed(BARE, sheet.key(desk, k)) || sheet.tag(k) == CD || is_noun(sheet.tag(k)) && sheet.is_name(k);
        judging |= listed(JUDGING, sheet.key(desk, k));
    }
    // it's money you're after: the verb has its own subject
    let done = is_finite(after) && !matches!(after, PRV | NVC) && (after != VBD || sheet.one_of(desk, p.to, " was were had did ") || sheet.r.sure[p.to] > 150 && !sheet.tagged(p.to + 1, &[IN, TO, RP, STOP, COMMA]));
    // who's turn is it, who's banana this is
    if sheet.one_of(desk, i, " who's ") {
        return if !bare && (done || sheet.tagged(p.to, &[PRP, DT])) { LIKELY } else { 0 };
    }
    // it's tail is long; but not: it's good people care
    if done && !bare && !judging && begins(desk, sheet, from, i) {
        return LIKELY;
    }
    if i == from || sheet.point(i - 1) {
        return 0;
    }
    let one = sheet.tag(head) == NN && counted(desk, w) && !bare;
    let ends = p.to >= to || sheet.tagged(p.to, &[STOP, COMMA]);
    if sheet.one_of(desk, i - 1, " as than like ") {
        // such as it's title; as good as it's worst part; but not: as soon as it's light
        let such = i > from + 1 && sheet.one_of(desk, i - 2, " such ");
        let plain = !sheet.one_of(desk, i - 1, " as ") || sheet.tag(i + 1) == JJS;
        return if !judging && (such && !bare || one && ends && plain) { LIKELY } else { 0 };
    }
    if sheet.one_of(desk, i - 1, PLACING) && sheet.tagged(i - 1, &[IN, TO, RP]) {
        return if sheet.one_of(desk, i - 1, " for about ") && (bare || judging) { 0 } else { LIKELY };
    }
    // wears out it's welcome
    let verb = if i > from + 1 && sheet.tag(i - 1) == RP { i - 2 } else { i - 1 };
    if is_verb(sheet.tag(verb)) {
        if sheet.one_of(desk, verb, SAYING) {
            let part = sheet.one_of(desk, head, PARTS) && sheet.one_of(desk, verb, " see sees saw seen remember forget forgot know notice show shows find found is are was were ");
            return if part && one && ends && !judging { LIKELY } else { 0 };
        }
        // calm down it's just rain
        return if bare || judging || sheet.tag(i + 1) == RB { 0 } else { LIKELY };
    }
    0
}

fn owning(desk: &Desk, sheet: &Sheet, from: usize, i: usize, to: usize, out: &mut Vec<Finding>) {
    let key = sheet.key(desk, i);
    let mut other: &[u8] = b"";
    let mut owns = false;
    for (a, b) in PAIRS {
        if key == a {
            other = b;
            owns = true;
        } else if key == b {
            other = a;
        }
    }
    if other.is_empty() || i + 1 >= to || sheet.t.gap[i + 1] != gap::SPACE || !(sheet.t.is_word(i + 1) || sheet.t.kind[i + 1] == kind::NUMBER) || sheet.t.has(i, flag::CAPS) {
        return;
    }
    let level = if owns { wants_verb(desk, sheet, from, i, to) } else { wants_owner(desk, sheet, from, i, to) };
    if level == 0 {
        return;
    }
    // I was their to help
    if key == b"their" && i > from && sheet.one_of(desk, i - 1, " is are was were be been isn't aren't wasn't weren't over right out up down in ") {
        other = b"there";
    }
    let mut fix = other.to_vec();
    like(sheet, i, i + 1, &mut fix);
    let why = crate::slips::told_apart(desk, word(desk, sheet, i), desk.book.lexicon.find(other));
    let mut f = sheet.finding(if why.is_empty() { note::SLIP } else { note::CONFUSED }, i, i + 1, level);
    f.args.push(sheet.bytes(i).to_vec());
    f.args.push(fix.clone());
    f.args.push(why.to_vec());
    f.fixes.push(fix);
    f.group = key.to_vec();
    out.push(f);
}

/// Whom we speak to, and when: you guys, for you today.
const FOLK: &str = " guys guy people folks folk boys boy girls girl men man women woman kids kid students friends friend ladies gentlemen children fellows fellow lot bunch two all both one sir madam mate bastard bastards idiot idiots fool fools dear darling love mom mum mama dad daddy honey sweetie baby bro buddy doctor doc professor captain boss today tonight tomorrow yesterday monday tuesday wednesday thursday friday saturday sunday morning evening night noon afternoon week year month day end part half first something nothing anything everything someone somebody way bit much more most thing things time times till ";

/// For you help, on you desk; you friend will know.
fn yours(desk: &Desk, sheet: &Sheet, from: usize, i: usize, to: usize, out: &mut Vec<Finding>) {
    if !sheet.one_of(desk, i, " you ") || sheet.t.has(i, flag::CAPS) || !sheet.tagged(i + 1, &[NN, NNS, JJ, JJR]) || sheet.is_name(i + 1) || sheet.t.gap[i + 1] != gap::SPACE {
        return;
    }
    let p = phrase(desk, sheet, i + 1, to);
    let head = p.to - 1;
    if p.noun != 1 || !sheet.tagged(head, &[NN, NNS]) || sheet.r.sure[head] < 100 || word(desk, sheet, head) == NONE {
        return;
    }
    for k in i + 1..p.to {
        if sheet.one_of(desk, k, FOLK) || sheet.t.has(k, flag::CAPS) {
            return;
        }
    }
    // you work; you clean houses
    if can_be(desk, sheet, i + 1, VB) || can_be(desk, sheet, i + 1, VBP) || can_be(desk, sheet, i + 1, RB) {
        return;
    }
    let key = sheet.key(desk, head);
    if sheet.tag(head) == NNS && (key.ends_with(b"ers") || key.ends_with(b"ors") || key.ends_with(b"ists") || key.ends_with(b"ians") || key.ends_with(b"men")) {
        return;
    }
    let ends = p.to >= to || sheet.tagged(p.to, &[STOP, COMMA, CC, IN, TO]);
    let start = i == from || sheet.t.has(i, flag::START);
    // I am sending to you copies; I share with you information
    let one = sheet.tag(head) == NN && counted(desk, word(desk, sheet, head));
    let placed = !start && ends && (sheet.one_of(desk, i - 1, " of for on from in at about by into near under over through behind against ") || one && sheet.one_of(desk, i - 1, " to with "));
    let first = i > from && (i - 1 == from || sheet.t.has(i - 1, flag::START)) && sheet.one_of(desk, i - 1, " did does do didn't doesn't don't will would can could should has have is are was were ");
    if !(placed || start && matches!(sheet.tag(p.to), MD | VBZ) || first && sheet.tagged(p.to, &[VB, VBP, VBN, VBG])) {
        return;
    }
    let mut fix = b"your".to_vec();
    like(sheet, i, i + 1, &mut fix);
    let mut f = sheet.finding(note::SLIP, i, i + 1, LIKELY);
    f.args.push(sheet.bytes(i).to_vec());
    f.args.push(fix.clone());
    f.fixes.push(fix);
    f.group = b"you".to_vec();
    out.push(f);
}

/// Good at sing, instead of go: after these words a verb takes -ing.
fn after_small(desk: &Desk, sheet: &Sheet, i: usize, to: usize, out: &mut Vec<Finding>) {
    if i == 0 || !sheet.one_of(desk, i - 1, " of at in without by about ") || sheet.tag(i - 1) != IN || !sheet.tagged(i, &[VB, VBP, NN]) || sheet.t.gap[i] != gap::SPACE || sheet.t.has(i, flag::CAP) || sheet.speech(i) != sheet.speech(i - 1) {
        return;
    }
    let w = word(desk, sheet, i);
    let lexicon = &desk.book.lexicon;
    if w == NONE || !lexicon.is_verb(w) || !is_form(desk, w, form::PLAIN) || lexicon.frequency(w) < 100 || sheet.one_of(desk, i, " will might must can may need dare ") {
        return;
    }
    // of help, in need, by hand; by and by, in absentia
    for tag in [NN, NNS, NNP, JJ, RB, IN, UH, CD, DT] {
        if usual(desk, sheet, i, tag) {
            return;
        }
    }
    if i + 1 < to && !sheet.tagged(i + 1, &[STOP, COMMA, DT, PRP, PRPS, TO, IN, RB, NNS, RP, JJ]) || sheet.one_of(desk, i, " let go come say do ") && !sheet.tagged(i + 1, &[DT, PRP, PRPS, TO]) {
        return;
    }
    let fix = show(desk, lexicon.verb(w, form::ING, desk.dialect));
    if fix.is_empty() {
        return;
    }
    let mut f = sheet.finding(note::WORD_FORM, i, i + 1, LIKELY);
    f.args.push(sheet.bytes(i).to_vec());
    f.args.push(fix.clone());
    f.fixes.push(fix);
    f.group = sheet.key(desk, i).to_vec();
    out.push(f);
}
