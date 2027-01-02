//! Writing the pack.

use corrector::pack::{BLOCK, VERSION};
use std::collections::HashMap;
use std::path::PathBuf;

pub fn root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).parent().unwrap().to_path_buf()
}

pub fn read(path: &str) -> Option<String> {
    std::fs::read_to_string(root().join(path)).ok()
}

/// The lines of one of our files that say something.
pub fn lines(text: &str) -> impl Iterator<Item = &str> {
    text.lines().filter(|l| !l.trim().is_empty() && !l.starts_with('#'))
}

pub struct Writer {
    pub sections: Vec<([u8; 4], Vec<u8>)>,
}

impl Writer {
    pub fn put(&mut self, name: &[u8; 4], bytes: Vec<u8>) {
        self.sections.push((*name, bytes));
    }
    pub fn finish(&self) -> Vec<u8> {
        let mut out = b"TWCR".to_vec();
        out.extend(VERSION.to_le_bytes());
        out.extend((self.sections.len() as u32).to_le_bytes());
        let mut at = 12 + self.sections.len() * 12;
        for (name, bytes) in &self.sections {
            out.extend(name);
            out.extend((at as u32).to_le_bytes());
            out.extend((bytes.len() as u32).to_le_bytes());
            at += bytes.len().next_multiple_of(4);
        }
        for (_, bytes) in &self.sections {
            out.extend(bytes);
            while out.len() % 4 != 0 {
                out.push(0);
            }
        }
        out
    }
}

/// A sorted list of words, sixteen to a block. See `corrector::pack::WordList`.
pub fn word_list(words: &[String]) -> Vec<u8> {
    let mut starts = Vec::new();
    let mut bytes: Vec<u8> = Vec::new();
    for (i, word) in words.iter().enumerate() {
        let w = word.as_bytes();
        assert!(w.len() < 256 && !w.is_empty(), "{word:?}");
        assert!(i == 0 || words[i - 1].as_bytes() < w, "{word:?} is out of order");
        if i % BLOCK == 0 {
            starts.extend((bytes.len() as u32).to_le_bytes());
            bytes.push(w.len() as u8);
            bytes.extend(w);
        } else {
            let before = words[i - 1].as_bytes();
            let keep = before.iter().zip(w).take_while(|(a, b)| a == b).count();
            bytes.push(keep as u8);
            bytes.push((w.len() - keep) as u8);
            bytes.extend(&w[keep..]);
        }
    }
    let mut out = (words.len() as u32).to_le_bytes().to_vec();
    out.extend(starts);
    out.extend(bytes);
    out
}

/// The word list as the tools use it.
pub struct Words {
    pub keys: Vec<String>,
    pub at: HashMap<String, u32>,
    pub rows: Vec<Vec<String>>,
}

pub fn words() -> Words {
    let text = read("fitted/lexicon.tsv").expect("fitted/lexicon.tsv: run fit/lexicon.py");
    let mut rows: Vec<Vec<String>> = text.lines().map(|l| l.split('\t').map(str::to_string).collect()).collect();
    rows.sort_by(|a, b| a[0].as_bytes().cmp(b[0].as_bytes()));
    let keys: Vec<String> = rows.iter().map(|r| r[0].clone()).collect();
    let at = keys.iter().enumerate().map(|(i, k)| (k.clone(), i as u32)).collect();
    Words { keys, at, rows }
}
