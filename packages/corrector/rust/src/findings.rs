//! What was found, and how it is told.

use crate::pack::*;

/// The notes, in the order of `data/notes.txt`. The build checks they agree.
pub mod note {
    pub const SPELLING: usize = 0;
    pub const UNKNOWN: usize = 1;
    pub const TWICE: usize = 2;
    pub const CAPITAL: usize = 3;
    pub const CAPITAL_I: usize = 4;
    pub const SENTENCE_CAPITAL: usize = 5;
    pub const ONE_WORD: usize = 6;
    pub const TWO_WORDS: usize = 7;
    pub const APOSTROPHE: usize = 8;
    pub const CONFUSED: usize = 9;
    pub const SLIP: usize = 10;
    pub const EGGCORN: usize = 11;
    pub const ARTICLE: usize = 12;
    pub const AGREEMENT: usize = 13;
    pub const NUMBER: usize = 14;
    pub const AFTER_MODAL: usize = 15;
    pub const PARTICIPLE: usize = 16;
    pub const COULD_OF: usize = 17;
    pub const USED_TO: usize = 18;
    pub const PRONOUN: usize = 19;
    pub const COMPARE: usize = 20;
    pub const FEWER: usize = 21;
    pub const NEGATIVE: usize = 22;
    pub const PREPOSITION: usize = 23;
    pub const ADVERB: usize = 24;
    pub const MISSING_WORD: usize = 25;
    pub const WORD_FORM: usize = 26;
    pub const SPLICE: usize = 27;
    pub const OPENING_COMMA: usize = 28;
    pub const JOINING_COMMA: usize = 29;
    pub const SAID_COMMA: usize = 30;
    pub const SAID_MISSING: usize = 31;
    pub const SAID_CAPITAL: usize = 32;
    pub const SPACE_BEFORE: usize = 33;
    pub const SPACE_AFTER: usize = 34;
    pub const SPACES: usize = 35;
    pub const UNCLOSED: usize = 36;
    pub const UNOPENED: usize = 37;
    pub const QUESTION: usize = 38;
    pub const FULL_STOP: usize = 39;
    pub const DOUBLED_POINT: usize = 40;
    pub const HYPHEN: usize = 41;
    pub const HYPHEN_NUMBER: usize = 42;
    pub const NO_HYPHEN: usize = 43;
    pub const PLURAL_APOSTROPHE: usize = 44;
    pub const WORDY: usize = 45;
    pub const REDUNDANT: usize = 46;
    pub const FILLER: usize = 47;
    pub const PASSIVE: usize = 48;
    pub const HIDDEN_VERB: usize = 49;
    pub const THERE_IS: usize = 50;
    pub const LONG: usize = 51;
    pub const FILTER: usize = 52;
    pub const ECHO: usize = 53;
    pub const CLICHE: usize = 54;
    pub const VAGUE: usize = 55;
    pub const JARGON: usize = 56;
    pub const OVERUSED: usize = 57;
    pub const SAME_START: usize = 58;
    pub const SAME_MEANING: usize = 59;
    pub const REGISTER: usize = 60;
    pub const RHYTHM: usize = 61;
    pub const TENSE: usize = 62;
    pub const HEDGES: usize = 63;
    pub const EXCLAIMS: usize = 64;
    pub const OTHER_SPELLING: usize = 65;
    pub const MIXED_SPELLING: usize = 66;
    pub const MIXED_HYPHEN: usize = 67;
    pub const MIXED_CAPITAL: usize = 68;
    pub const NEAR_NAME: usize = 69;
    pub const MIXED_QUOTES: usize = 70;
    pub const MIXED_DASH: usize = 71;
    pub const DIGITS: usize = 72;
    pub const INCLUSIVE: usize = 73;
    pub const STRONGER: usize = 74;
    pub const BELONGING: usize = 75;
    pub const COLLOCATION: usize = 76;
    pub const CALENDAR: usize = 77;
    pub const COUNT: usize = 78;

    /// The codes, for the build to check against the file.
    pub const CODES: [&str; COUNT] = [
        "spelling", "unknown", "twice", "capital", "capital-i", "sentence-capital", "one-word", "two-words", "apostrophe",
        "confused", "slip", "eggcorn", "article", "agreement", "number", "after-modal", "participle", "could-of", "used-to",
        "pronoun", "compare", "fewer", "negative", "preposition", "adverb", "missing-word", "word-form", "splice",
        "opening-comma", "joining-comma", "said-comma", "said-missing", "said-capital", "space-before", "space-after",
        "spaces", "unclosed", "unopened", "question", "full-stop", "doubled-point", "hyphen", "hyphen-number", "no-hyphen",
        "plural-apostrophe", "wordy", "redundant", "filler", "passive", "hidden-verb", "there-is", "long", "filter", "echo",
        "cliche", "vague", "jargon", "overused", "same-start", "same-meaning", "register", "rhythm", "tense", "hedges",
        "exclaims", "other-spelling", "mixed-spelling", "mixed-hyphen", "mixed-capital", "near-name", "mixed-quotes",
        "mixed-dash", "digits", "inclusive", "stronger", "belonging", "collocation", "calendar",
    ];
}

/// The passes, in the order an editor makes them.
pub mod pass {
    pub const SLIPS: u8 = 0;
    pub const GRAMMAR: u8 = 1;
    pub const POINTS: u8 = 2;
    pub const TIGHTEN: u8 = 3;
    pub const WORDS: u8 = 4;
    pub const VOICE: u8 = 5;
    pub const HOUSE: u8 = 6;
    pub const NAMES: [&str; 7] = ["slips", "grammar", "points", "tighten", "words", "voice", "house"];
}

/// How sure we are.
pub const PERHAPS: u8 = 1;
pub const LIKELY: u8 = 2;
pub const SURE: u8 = 3;

#[derive(Default, Clone, Debug)]
pub struct Finding {
    pub note: usize,
    pub block: u32,
    /// Bytes of the block.
    pub from: u32,
    pub to: u32,
    /// Fill the gaps in the note.
    pub args: Vec<Vec<u8>>,
    /// What could stand there instead, best first. An empty one takes it out.
    pub fixes: Vec<Vec<u8>>,
    pub sure: u8,
    /// Findings with the same group are the same matter.
    pub group: Vec<u8>,
}

/// `count`, then for each note where it starts, then its five parts, each with a
/// two-byte length: code, pass, title, line, why.
#[derive(Clone, Copy)]
pub struct Notes<'p> {
    bytes: &'p [u8],
}

impl<'p> Notes<'p> {
    pub fn new(pack: &'p [u8]) -> Self {
        Notes { bytes: section(pack, b"NOTE") }
    }
    pub fn count(&self) -> usize {
        if self.bytes.len() < 4 { 0 } else { u32_at(self.bytes, 0) as usize }
    }
    pub fn part(&self, note: usize, part: usize) -> &'p [u8] {
        if note >= self.count() {
            return &[];
        }
        let mut at = u32_at(self.bytes, 4 + note * 4) as usize;
        for _ in 0..part {
            at += 2 + u16_at(self.bytes, at) as usize;
        }
        &self.bytes[at + 2..at + 2 + u16_at(self.bytes, at) as usize]
    }
    pub fn pass(&self, note: usize) -> u8 {
        let name = self.part(note, 1);
        for p in 0..pass::NAMES.len() {
            if pass::NAMES[p].as_bytes() == name {
                return p as u8;
            }
        }
        0
    }
}

/// Text for JSON, without the quotation marks round it.
pub fn escape(text: &[u8], out: &mut Vec<u8>) {
    for &b in text {
        match b {
            b'"' => out.extend_from_slice(b"\\\""),
            b'\\' => out.extend_from_slice(b"\\\\"),
            0..=0x1F => {
                let hex = b"0123456789abcdef";
                out.extend_from_slice(b"\\u00");
                out.push(hex[(b >> 4) as usize]);
                out.push(hex[(b & 15) as usize]);
            }
            _ => out.push(b),
        }
    }
}

/// A note's line with its gaps filled.
pub fn fill(line: &[u8], args: &[Vec<u8>], out: &mut Vec<u8>) {
    let mut i = 0;
    while i < line.len() {
        if line[i] == b'{' && i + 2 < line.len() && line[i + 2] == b'}' {
            let n = (line[i + 1] - b'0') as usize;
            if n < args.len() {
                escape(&args[n], out);
            }
            i += 3;
        } else {
            escape(&line[i..i + 1], out);
            i += 1;
        }
    }
}

pub fn number(n: u32, out: &mut Vec<u8>) {
    if n >= 10 {
        number(n / 10, out);
    }
    out.push(b'0' + (n % 10) as u8);
}

pub fn digits(n: usize) -> Vec<u8> {
    let mut out = Vec::new();
    number(n as u32, &mut out);
    out
}

/// One finding as JSON.
pub fn write(f: &Finding, notes: &Notes, out: &mut Vec<u8>) {
    out.extend_from_slice(b"{\"block\":");
    number(f.block, out);
    out.extend_from_slice(b",\"from\":");
    number(f.from, out);
    out.extend_from_slice(b",\"to\":");
    number(f.to, out);
    out.extend_from_slice(b",\"code\":\"");
    out.extend_from_slice(notes.part(f.note, 0));
    out.extend_from_slice(b"\",\"pass\":\"");
    out.extend_from_slice(notes.part(f.note, 1));
    out.extend_from_slice(b"\",\"title\":\"");
    escape(notes.part(f.note, 2), out);
    out.extend_from_slice(b"\",\"say\":\"");
    fill(notes.part(f.note, 3), &f.args, out);
    out.extend_from_slice(b"\",\"why\":\"");
    fill(notes.part(f.note, 4), &f.args, out);
    out.extend_from_slice(b"\",\"sure\":");
    number(f.sure as u32, out);
    out.extend_from_slice(b",\"group\":\"");
    out.extend_from_slice(notes.part(f.note, 0));
    if !f.group.is_empty() {
        out.push(b':');
        escape(&f.group, out);
    }
    out.extend_from_slice(b"\",\"fixes\":[");
    for (i, fix) in f.fixes.iter().enumerate() {
        if i > 0 {
            out.push(b',');
        }
        out.push(b'"');
        escape(fix, out);
        out.push(b'"');
    }
    out.extend_from_slice(b"]}");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn json_is_escaped_and_filled() {
        let mut out = Vec::new();
        fill("*{0}* or \"{1}\"".as_bytes(), &[b"a\\b".to_vec(), "é".into()], &mut out);
        assert_eq!(String::from_utf8(out).unwrap(), "*a\\\\b* or \\\"é\\\"");
        let mut out = Vec::new();
        number(1205, &mut out);
        assert_eq!(out, b"1205");
    }
}
