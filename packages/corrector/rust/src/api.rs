//! The outside of the corrector: bytes in, bytes out, nothing kept between.
//!
//! Every call names the pack and carries what it needs. Numbers are 32 bits,
//! little end first; text is its length and then its bytes.

use crate::case::*;
use crate::check;
use crate::findings::*;
use crate::pack::*;
use crate::scales::*;
use crate::sheet::*;
use crate::whole::*;

/// Reads a request from its start.
pub struct Request<'r> {
    pub bytes: &'r [u8],
    pub at: usize,
}

impl<'r> Request<'r> {
    pub fn number(&mut self) -> u32 {
        if self.at + 4 > self.bytes.len() {
            return 0;
        }
        self.at += 4;
        u32_at(self.bytes, self.at - 4)
    }
    pub fn text(&mut self) -> &'r [u8] {
        let n = self.number() as usize;
        let from = self.at.min(self.bytes.len());
        let to = (from + n).min(self.bytes.len());
        self.at = to;
        &self.bytes[from..to]
    }
    /// The dialect, and the words and names that are never wrong.
    pub fn desk<'p>(&mut self, pack: &'p [u8]) -> Desk<'p> {
        let mut desk = Desk::new(pack, self.number().min(3) as u8);
        for _ in 0..self.number() {
            desk.kept.push(self.text().to_vec());
        }
        desk
    }
}

fn list(out: &mut Vec<u8>, found: &[Finding], notes: &Notes) {
    out.extend_from_slice(b"\"findings\":[");
    for (i, f) in found.iter().enumerate() {
        if i > 0 {
            out.push(b',');
        }
        write(f, notes, out);
    }
    out.push(b']');
}

fn text(out: &mut Vec<u8>, name: &str, value: &[u8]) {
    out.push(b'"');
    out.extend_from_slice(name.as_bytes());
    out.extend_from_slice(b"\":\"");
    escape(value, out);
    out.push(b'"');
}

fn signed(out: &mut Vec<u8>, name: &str, n: i32) {
    out.push(b'"');
    out.extend_from_slice(name.as_bytes());
    out.extend_from_slice(b"\":");
    if n < 0 {
        out.push(b'-');
    }
    number(n.unsigned_abs(), out);
}

/// Read paragraphs. In: dialect, kept words, then for each paragraph its number,
/// its sort and its text. Out: JSON with its length, then the digest of each.
pub fn read(pack: &[u8], request: &[u8]) -> Vec<u8> {
    let mut r = Request { bytes: request, at: 0 };
    let mut desk = r.desk(pack);
    let mut found = Vec::new();
    let mut names = Vec::new();
    let mut digests = Vec::new();
    for _ in 0..r.number() {
        let number = r.number();
        let sort = r.number() as u8;
        let text = r.text();
        let sheet = desk.read(text, sort, number);
        check::paragraph(&mut desk, &sheet, &mut found, &mut names);
        let d = digest(&desk, &sheet);
        put32(&mut digests, d.len() as u32);
        digests.extend_from_slice(&d);
    }
    let mut json = b"{".to_vec();
    list(&mut json, &found, &desk.notes);
    json.extend_from_slice(b",\"names\":[");
    for (i, name) in names.iter().enumerate() {
        if i > 0 {
            json.push(b',');
        }
        json.push(b'"');
        escape(name, &mut json);
        json.push(b'"');
    }
    json.extend_from_slice(b"]}");
    let mut out = Vec::with_capacity(json.len() + digests.len() + 4);
    put32(&mut out, json.len() as u32);
    out.extend_from_slice(&json);
    out.extend_from_slice(&digests);
    out
}

/// Judge the piece. In: dialect, kept words, then each paragraph's number and
/// digest, in order. Out: JSON.
pub fn judge(pack: &[u8], request: &[u8]) -> Vec<u8> {
    let mut r = Request { bytes: request, at: 0 };
    let desk = r.desk(pack);
    let mut parts = Vec::new();
    for _ in 0..r.number() {
        let block = r.number();
        let bytes = r.text();
        if bytes.len() >= 32 {
            parts.push(Part { block, bytes });
        }
    }
    let mut found = Vec::new();
    let g = whole(&desk, &parts, &mut found);
    let mut out = b"{".to_vec();
    list(&mut out, &found, &desk.notes);
    out.extend_from_slice(b",\"figures\":{");
    let all: [(&str, i32); 11] = [
        ("words", g.words as i32),
        ("speech", g.speech as i32),
        ("beats", g.beats as i32),
        ("sentences", g.sentences as i32),
        ("mean", g.mean as i32),
        ("spread", g.spread as i32),
        ("manner", g.manner),
        ("warmth", g.warmth),
        ("sight", g.sight),
        ("tense", g.tense as i32),
        ("strays", g.strays as i32),
    ];
    for (i, (name, n)) in all.iter().enumerate() {
        if i > 0 {
            out.push(b',');
        }
        signed(&mut out, name, *n);
    }
    out.extend_from_slice(b"}}");
    out
}

/// Open the type case. In: dialect, kept words, the sort of paragraph, the byte
/// the word is at, how many to give, and the text. Out: JSON.
pub fn words(pack: &[u8], request: &[u8]) -> Vec<u8> {
    let mut r = Request { bytes: request, at: 0 };
    let mut desk = r.desk(pack);
    let sort = r.number() as u8;
    let at = r.number();
    let most = r.number() as usize;
    let bytes = r.text();
    let sheet = desk.read(bytes, sort, 0);
    let mut i = 0;
    while i < sheet.len() && (sheet.t.end[i] < at || sheet.t.end[i] == at && i + 1 < sheet.len() && sheet.t.start[i + 1] == at && !sheet.t.is_word(i)) {
        i += 1;
    }
    if i >= sheet.len() || sheet.t.start[i] > at || !sheet.t.is_word(i) {
        return b"{\"choices\":[]}".to_vec();
    }
    let mut out = b"{".to_vec();
    text(&mut out, "word", sheet.bytes(i));
    out.push(b',');
    signed(&mut out, "from", sheet.t.start[i] as i32);
    out.push(b',');
    signed(&mut out, "to", sheet.t.end[i] as i32);
    out.push(b',');
    let v = *desk.words.vector(sheet.r.row[i] as usize);
    signed(&mut out, "manner", desk.scales.place(MANNER, &v));
    out.push(b',');
    signed(&mut out, "warmth", desk.scales.place(WARMTH, &v));
    out.push(b',');
    signed(&mut out, "sight", desk.scales.place(SIGHT, &v));
    out.extend_from_slice(b",\"choices\":[");
    for (k, c) in choices(&mut desk, &sheet, i, most).iter().enumerate() {
        out.extend_from_slice(if k > 0 { b",{" } else { b"{" as &[u8] });
        text(&mut out, "word", &c.word);
        out.push(b',');
        text(&mut out, "kin", kin::NAMES[c.kin as usize].as_bytes());
        out.push(b',');
        signed(&mut out, "from", c.from as i32);
        out.push(b',');
        text(&mut out, "fix", &c.fix);
        for (name, n) in [("manner", c.manner), ("warmth", c.warmth), ("sight", c.sight), ("suits", c.suits)] {
            out.push(b',');
            signed(&mut out, name, n);
        }
        out.push(b'}');
    }
    out.extend_from_slice(b"]}");
    out
}

/// Every note there is, for the page that lists them. Out: JSON.
pub fn notes(pack: &[u8]) -> Vec<u8> {
    let notes = Notes::new(pack);
    let mut out = b"[".to_vec();
    for n in 0..notes.count() {
        out.extend_from_slice(if n > 0 { b",{" } else { b"{" as &[u8] });
        for (part, name) in ["code", "pass", "title", "say", "why"].iter().enumerate() {
            if part > 0 {
                out.push(b',');
            }
            text(&mut out, name, notes.part(n, part));
        }
        out.push(b'}');
    }
    out.push(b']');
    out
}
