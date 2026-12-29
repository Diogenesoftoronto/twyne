//! What a misspelled word was meant to be.
//!
//! Every word in the list is weighed by how easily a hand or an ear could turn
//! it into what was typed. The nearest few are then tried in the sentence: the
//! right one is of the right kind for the gap, and speaks of what the sentence
//! speaks of.

use crate::lexicon::*;
use crate::pack::*;
use crate::tagger::*;
use crate::tags::*;
use crate::vectors::*;
use crate::words::*;

/// What each kind of slip costs, and how much each kind of evidence counts.
/// Fitted by `corrector-tools tune` on misspellings found in open text.
#[derive(Clone, Copy, Debug)]
pub struct Costs {
    /// a letter left out
    pub missing: i32,
    /// a letter too many
    pub extra: i32,
    /// one letter for another, for no reason we can see
    pub change: i32,
    /// for one that sounds alike
    pub sound: i32,
    /// for one beside it on the keys
    pub beside: i32,
    pub swap: i32,
    pub double: i32,
    pub apostrophe: i32,
    /// f for ph, and ph for f
    pub ph: i32,
    /// more, when it is the first letter
    pub first: i32,
    pub cost: i32,
    pub usual: i32,
    pub usual_most: i32,
    pub split: i32,
}

pub const COSTS: Costs = Costs {
    missing: 16,
    extra: 28,
    change: 38,
    sound: 20,
    beside: 36,
    swap: 20,
    double: 10,
    apostrophe: 8,
    ph: 14,
    first: 14,
    cost: 12,
    usual: 5,
    usual_most: 160,
    split: 54,
};
/// The longest word that is looked up, and the longest it is held against.
const LONGEST: usize = 40;
const LONGEST_LISTED: usize = LONGEST + 7;
/// Further than any limit.
const FAR: i32 = 9999;

/// What changing one letter for another costs.
pub struct Hands {
    pub costs: Costs,
    /// by the sort of change
    change: [i32; 4],
}

const NEXT: [&str; 26] = [
    "qwsz", "vghn", "xdfv", "serfcx", "wsdr", "drtgvc", "ftyhbv", "gyujnb", "ujko", "huikmn", "jiolm", "kop", "njk", "bhjm",
    "iklp", "ol", "wa", "edft", "awedxz", "rfgy", "yhji", "cfgb", "qase", "zsdc", "tghu", "asx",
];
/// Letters that sound alike, or are heard alike.
const ALIKE: &str = "aeeiieeaaooaeooeiyyiouuockkccsscszzsdttdmnnmbppbfvvfgjjgqkkqaiiaeyyeauuaiuuieuuexssxwvvwlrrl";

const SOUND: u8 = 1;
const BESIDE: u8 = 2;
const OTHER_LETTER: u8 = 3;
/// How one letter is related to another, for every two.
const RELATED: [u8; 26 * 26] = related();

const fn related() -> [u8; 26 * 26] {
    let mut all = [OTHER_LETTER; 26 * 26];
    let mut a = 0;
    while a < 26 {
        let near = NEXT[a].as_bytes();
        let mut i = 0;
        while i < near.len() {
            all[a * 26 + (near[i] - b'a') as usize] = BESIDE;
            i += 1;
        }
        a += 1;
    }
    let alike = ALIKE.as_bytes();
    let mut i = 0;
    while i < alike.len() {
        all[(alike[i] - b'a') as usize * 26 + (alike[i + 1] - b'a') as usize] = SOUND;
        i += 2;
    }
    a = 0;
    while a < 26 {
        all[a * 27] = 0;
        a += 1;
    }
    all
}

impl Default for Hands {
    fn default() -> Self {
        Hands::new(COSTS)
    }
}

impl Hands {
    pub fn new(costs: Costs) -> Self {
        Hands { costs, change: [0, costs.sound, costs.beside, costs.change] }
    }

    fn change(&self, a: u8, b: u8) -> i32 {
        if a == b {
            0
        } else if a.is_ascii_lowercase() && b.is_ascii_lowercase() {
            self.change[RELATED[(a - b'a') as usize * 26 + (b - b'a') as usize] as usize]
        } else {
            self.costs.change
        }
    }
}

/// A word from the list and what it cost to reach.
#[derive(Clone, Copy, Debug)]
pub struct Near {
    pub word: u32,
    pub cost: i32,
}

/// The rows of the reckoning: how far each start of a listed word is from each
/// start of the typed one. Words that share their start share its rows.
struct Rows<'a> {
    typed: &'a [u8],
    hands: &'a Hands,
    limit: i32,
    /// A row for no letters, then one for each letter of the word in hand; in it an
    /// entry for no letters, then one for each typed. What need not be reckoned is
    /// `FAR`.
    rows: Vec<i32>,
    /// For each row, one past its last entry within the limit.
    ends: [usize; LONGEST_LISTED + 1],
    word: Vec<u8>,
}

impl<'a> Rows<'a> {
    fn new(typed: &'a [u8], hands: &'a Hands, limit: i32) -> Self {
        let mut r = Rows { typed, hands, limit, rows: vec![0; (LONGEST_LISTED + 1) * (typed.len() + 1)], ends: [0; LONGEST_LISTED + 1], word: Vec::with_capacity(64) };
        for j in 1..r.width() {
            r.rows[j] = r.rows[j - 1] + r.extra(j);
        }
        while r.ends[0] < r.width() && r.rows[r.ends[0]] <= limit {
            r.ends[0] += 1;
        }
        r
    }

    fn width(&self) -> usize {
        self.typed.len() + 1
    }

    /// What typed letter `j` costs when it is one too many.
    fn extra(&self, j: usize) -> i32 {
        let k = &self.hands.costs;
        let t = self.typed[j - 1];
        if t == b'\'' {
            k.apostrophe
        } else if j > 1 && t == self.typed[j - 2] {
            k.double
        } else if j == 1 {
            k.extra + k.first
        } else {
            k.extra
        }
    }

    /// Reckon the row for the letter at `depth`, as far along as it can matter.
    /// Can a word that starts so still be within the limit?
    fn row(&mut self, depth: usize) -> bool {
        let w = self.width();
        let k = self.hands.costs;
        let c = self.word[depth];
        let before = if depth > 0 { self.word[depth - 1] } else { 0 };
        let (above, here) = (depth * w, (depth + 1) * w);
        // the listed word has a letter the typed one lacks
        let drop = if c == b'\'' {
            k.apostrophe
        } else if c == before {
            k.double
        } else if depth == 0 {
            k.missing + k.first
        } else {
            k.missing
        };
        // The rules below look back two entries and two rows at most. Past that, only
        // letters too many can still be within the limit, and only after one that is.
        let edge = self.ends[depth].max(if depth > 0 { self.ends[depth - 1] } else { 0 }) + 1;
        let mut left = self.rows[above] + drop;
        self.rows[here] = left;
        let mut end = (left <= self.limit) as usize;
        // a swap, or ph for f, is only seen with the next letter
        let mut waiting = false;
        let mut j = 1;
        while j < w && (j <= edge || left <= self.limit) {
            let t = self.typed[j - 1];
            let earlier = if j > 1 { self.typed[j - 2] } else { 0 };
            let mut change = self.hands.change(c, t);
            if change > 0 && (depth == 0 || j == 1) {
                change += k.first;
            }
            let mut best = (self.rows[above + j - 1] + change).min(self.rows[above + j] + drop).min(left + self.extra(j));
            if depth > 0 && j > 1 && c == earlier && before == t && c != t {
                best = best.min(self.rows[above - w + j - 2] + k.swap);
            }
            if j > 1 && c == b'f' && earlier == b'p' && t == b'h' {
                best = best.min(self.rows[above + j - 2] + k.ph);
            }
            if depth > 0 && t == b'f' && before == b'p' && c == b'h' {
                best = best.min(self.rows[above - w + j - 1] + k.ph);
            }
            waiting |= c == t && j > 1 && self.rows[above + j - 2] + k.swap <= self.limit || c == b'p' && t == b'f' && self.rows[above + j - 1] + k.ph <= self.limit;
            self.rows[here + j] = best;
            left = best;
            j += 1;
            if best <= self.limit {
                end = j;
            }
        }
        self.rows[here + j..here + w].fill(FAR);
        self.ends[depth + 1] = end;
        end > 0 || waiting
    }
}

/// Every listed word within `limit` of the typed one.
pub fn near(lexicon: &Lexicon, hands: &Hands, typed: &[u8], limit: i32, out: &mut Vec<Near>) {
    out.clear();
    if typed.is_empty() || typed.len() > LONGEST {
        return;
    }
    let plain = typed.iter().all(|b| *b < 0x80);
    let mut r = Rows::new(typed, hands, limit);
    // `good` letters of the word in hand have rows; past `dead` nothing can help
    let mut good = 0usize;
    let mut dead = usize::MAX;
    let blocks = lexicon.words.count.div_ceil(BLOCK);
    // no more letters than could all have been left out
    let longest = (typed.len() + (limit / hands.costs.apostrophe.min(hands.costs.double)) as usize).min(LONGEST_LISTED);
    for block in 0..blocks {
        // the next block starts with the same dead letters, so all of this one does
        if dead != usize::MAX && block + 1 < blocks {
            let (bytes, at) = lexicon.words.block(block + 1);
            if bytes[at] as usize > dead && bytes[at + 1..at + 2 + dead] == r.word[..dead + 1] {
                continue;
            }
        }
        let (bytes, mut at) = lexicon.words.block(block);
        let end = lexicon.words.count.min((block + 1) * BLOCK);
        for i in block * BLOCK..end {
            // `r.word` is the last word that was reckoned; those passed over since
            // share its dead letters, so what this one keeps of them it keeps of it
            let (mut keep, mut size, mut from) = (bytes[at] as usize, bytes[at + 1] as usize, at + 2);
            if i % BLOCK == 0 {
                (keep, size, from) = (0, keep, at + 1);
                while keep < size && keep < r.word.len() && bytes[from + keep] == r.word[keep] {
                    keep += 1;
                }
                (size, from) = (size - keep, from + keep);
            }
            at = from + size;
            if keep > dead {
                continue;
            }
            r.word.truncate(keep);
            r.word.extend_from_slice(&bytes[from..from + size]);
            good = good.min(keep);
            dead = usize::MAX;
            let n = r.word.len();
            // Too long, but its start may still serve the next word: reckon only what fits.
            let stop = n.min(longest);
            while good < stop {
                if !r.row(good) {
                    dead = good;
                    break;
                }
                good += 1;
            }
            if n > longest {
                continue;
            }
            if dead != usize::MAX {
                continue;
            }
            let cost = r.rows[n * r.width() + typed.len()];
            if cost <= limit && cost > 0 && (!plain || r.word.iter().all(|b| *b < 0x80)) {
                out.push(Near { word: i as u32, cost });
            }
        }
    }
}

/// What kind of word a gap calls for.
#[derive(Clone, Copy)]
pub struct Gap<'p> {
    weights: &'p [u8],
}

const SIDES: usize = 4;
const GAP_ROW: usize = SIDES * TELLS + 1;

impl<'p> Gap<'p> {
    pub fn new(pack: &'p [u8]) -> Self {
        Gap { weights: section(pack, b"GAPW") }
    }

    /// The share of each tag at token `i`, in 4096ths, judged by its neighbours.
    pub fn calls_for(&self, words: &Words, r: &Reading, from: usize, to: usize, i: usize) -> [i32; WORDS] {
        let mut score = [0i32; WORDS];
        if self.weights.is_empty() {
            return [4096 / WORDS as i32; WORDS];
        }
        for t in 0..WORDS {
            let base = t * GAP_ROW * 2;
            let mut sum = 0i32;
            for side in 0..SIDES {
                let w = if side < 2 { side } else { side + 1 };
                let at = base + side * TELLS * 2;
                let j = i + w;
                let (row, shape) = if j < from + 2 || j >= to + 2 { (EDGE, 0) } else { (r.row[j - 2] as usize, r.shape[j - 2]) };
                for k in 0..DIM {
                    sum += i16_at(self.weights, at + k * 2) * words.vectors[row * DIM + k];
                }
                for k in 0..COUNT {
                    let s = words.share[row * COUNT + k];
                    if s != 0 {
                        sum += i16_at(self.weights, at + (DIM + k) * 2) * s as i32;
                    }
                }
                for k in 0..SHAPES {
                    if shape >> k & 1 != 0 {
                        sum += i16_at(self.weights, at + (DIM + COUNT + k) * 2) * 127;
                    }
                }
            }
            score[t] = (sum >> 11) + i16_at(self.weights, base + (GAP_ROW - 1) * 2);
        }
        shares(&score)
    }

    /// How common a tag is anywhere, in 64ths of a bit.
    pub fn common(&self, tag: usize) -> i32 {
        i16_at(self.weights, WORDS * GAP_ROW * 2 + tag * 2)
    }

    /// How much better than chance a word suits the gap, in 64ths of a bit.
    pub fn suits(&self, words: &Words, calls: &[i32; WORDS], row: usize) -> i32 {
        if self.weights.is_empty() {
            return 0;
        }
        // sum over tags of p(tag | word) p(tag | gap) / p(tag)
        let mut sum = 0i64;
        for t in 0..WORDS {
            let p = words.share[row * COUNT + t] as i64;
            if p > 0 && calls[t] > 0 {
                sum += p * calls[t] as i64 * 64 / power(self.common(t)) as i64;
            }
        }
        // 127 x 64 is chance itself
        log(sum.max(1)) - log(127 * 64)
    }
}

/// 4096 times two to the power n/64, for n up to nought.
pub fn power(n: i32) -> i32 {
    // sixteen steps to the bit are plenty here
    const STEPS: [i32; 16] = [4096, 3922, 3756, 3597, 3444, 3298, 3158, 3025, 2896, 2774, 2656, 2543, 2435, 2332, 2233, 2139];
    let n = (-n).max(0) / 4;
    let whole = n / 16;
    if whole > 11 { 1 } else { (STEPS[(n % 16) as usize] >> whole).max(1) }
}

/// 64 times the base-two logarithm of a whole number.
pub fn log(n: i64) -> i32 {
    if n <= 1 {
        return 0;
    }
    let mut whole = 0;
    let mut m = n;
    while m > 1 {
        m >>= 1;
        whole += 1;
    }
    // the fraction, by squaring
    let mut x = if whole >= 15 { n >> (whole - 15) } else { n << (15 - whole) };
    let mut part = 0;
    for _ in 0..6 {
        x = x * x >> 15;
        part *= 2;
        if x >= 65536 {
            x >>= 1;
            part += 1;
        }
    }
    whole * 64 + part
}

/// Scores in 64ths of a bit into shares of 4096.
fn shares(score: &[i32; WORDS]) -> [i32; WORDS] {
    let mut top = i32::MIN;
    for t in 0..WORDS {
        top = top.max(score[t]);
    }
    let mut out = [0i32; WORDS];
    let mut sum = 0i64;
    for t in 0..WORDS {
        out[t] = if top - score[t] > 700 { 0 } else { power(score[t] - top) };
        sum += out[t] as i64;
    }
    for t in 0..WORDS {
        out[t] = (out[t] as i64 * 4096 / sum) as i32;
    }
    out
}

/// A correction, and how good it is: higher is better.
#[derive(Clone, Debug)]
pub struct Guess {
    pub text: Vec<u8>,
    pub word: u32,
    pub score: i32,
}

/// Where the typed word stands, for trying others in its place.
pub struct Place<'a> {
    pub reading: &'a Reading,
    pub from: usize,
    pub to: usize,
    pub at: usize,
}

/// How far to look for a word of this length.
pub fn reach(letters: usize) -> i32 {
    match letters {
        0..=2 => 34,
        3 => 46,
        4..=5 => 58,
        6..=8 => 72,
        _ => 84,
    }
}

/// The best few guesses for `typed`, best first.
#[allow(clippy::too_many_arguments)]
pub fn guess(book: &Book, gap: &Gap, hands: &Hands, words: &mut Words, typed: &[u8], place: Option<&Place>, about: &Vector, dialect: u8, capital: bool, most: usize) -> Vec<Guess> {
    let lexicon = &book.lexicon;
    let k = hands.costs;
    let mut found = Vec::new();
    near(lexicon, hands, typed, reach(typed.len()), &mut found);
    let mut list: Vec<Guess> = Vec::new();
    for n in &found {
        let kinds = lexicon.kinds(n.word);
        if kinds & kinds::QUIET != 0 || kinds & (kinds::WORD | kinds::NAME) == 0 {
            continue;
        }
        let mut word = n.word;
        let mut cost = n.cost;
        if lexicon.at_home(word, dialect) == 0 {
            let here = lexicon.spelled(word, dialect);
            if here == NONE {
                continue;
            }
            word = here;
            cost += 2;
        }
        let mut score = lexicon.frequency(word).min(k.usual_most) * k.usual - cost * k.cost;
        if kinds & kinds::WORD == 0 && !capital {
            score -= 240;
        }
        if kinds & kinds::RARE != 0 {
            score -= 60;
        }
        if kinds & kinds::SEEN != 0 {
            score -= 120;
        }
        push_best(&mut list, Guess { text: Vec::new(), word, score }, 16);
    }
    if let Some(p) = place {
        let calls = gap.calls_for(words, p.reading, p.from, p.to, p.at);
        let mut key = Vec::new();
        for g in &mut list {
            lexicon.words.word(g.word, &mut key);
            let row = words.row_for(book, &key);
            g.score += gap.suits(words, &calls, row).clamp(-260, 200);
            g.score += alike(words.vector(row), about) / 4;
        }
    }
    for g in &mut list {
        lexicon.show(g.word, &mut g.text);
    }
    // two words run together
    for cut in 1..typed.len() {
        let (a, b) = (lexicon.find(&typed[..cut]), lexicon.find(&typed[cut..]));
        if a == NONE || b == NONE {
            continue;
        }
        let least = lexicon.frequency(a).min(lexicon.frequency(b));
        let short = cut.min(typed.len() - cut);
        if least < 95 || (short == 1 && !matches!(typed[if cut == 1 { 0 } else { cut }], b'a' | b'i')) || (short == 2 && least < 130) {
            continue;
        }
        let mut text = typed[..cut].to_vec();
        text.push(b' ');
        text.extend_from_slice(&typed[cut..]);
        push_best(&mut list, Guess { text, word: NONE, score: least.min(k.usual_most) * k.usual - k.split * k.cost }, 16);
    }
    list.sort_by(|a, b| b.score.cmp(&a.score).then(a.word.cmp(&b.word)));
    let best = list.first().map_or(0, |g| g.score);
    list.retain(|g| g.score > best - 420);
    list.truncate(most);
    list
}

fn push_best(list: &mut Vec<Guess>, g: Guess, most: usize) {
    for other in list.iter_mut() {
        if g.word != NONE && other.word == g.word {
            if g.score > other.score {
                *other = g;
            }
            return;
        }
    }
    if list.len() < most {
        list.push(g);
        return;
    }
    let mut worst = 0;
    for i in 1..list.len() {
        if list[i].score < list[worst].score {
            worst = i;
        }
    }
    if g.score > list[worst].score {
        list[worst] = g;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn logarithms_and_powers() {
        assert_eq!(log(1), 0);
        assert_eq!(log(2), 64);
        assert_eq!(log(1024), 640);
        assert!((log(1000) - 638).abs() <= 1, "{}", log(1000));
        assert_eq!(power(0), 4096);
        assert_eq!(power(-64), 2048);
        assert!((power(-32) - 2896).abs() < 2);
    }
}
