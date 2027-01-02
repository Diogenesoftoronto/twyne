//! Where the texts use each word that is written for another.
//!
//! contexts <folder> <number of the text> <most of each word> <text>
//!
//! `contexts.bin`, for each use: which set (2 bytes), which of its words (1),
//! which text (1), the rows of the three words before and after (4 each), and
//! the mean of the sentence's vectors (96). `rows.*` as for `features`.

use crate::pack::lines;
use corrector::confuse::{mean, neighbours};
use corrector::tagger::Reading;
use corrector::tokens::*;
use corrector::words::*;
use std::collections::HashMap;
use std::io::{BufWriter, Write};

/// (is it a slip of the finger, the words, the note)
pub fn sets() -> Vec<(bool, Vec<String>, String)> {
    let text = crate::pack::read("data/confusables.txt").unwrap();
    let mut out: Vec<(bool, Vec<String>, String)> = Vec::new();
    for line in lines(&text) {
        let (words, note) = line.split_once(" | ").unwrap_or((line, ""));
        let slip = words.starts_with("~ ");
        let words: Vec<String> = words.trim_start_matches("~ ").trim_start_matches("! ").split_whitespace().map(str::to_string).collect();
        let mut key = words.clone();
        key.sort();
        if out.iter().any(|s| {
            let mut k = s.1.clone();
            k.sort();
            k == key
        }) {
            continue;
        }
        out.push((slip, words, note.trim().to_string()));
    }
    out
}

pub fn run(args: &[String]) {
    let pack = std::fs::read(crate::pack::root().join("dist/english.pack")).unwrap();
    let book = Book::new(&pack);
    let which: u8 = args[1].parse().unwrap();
    let most: usize = args[2].parse().unwrap();
    let sets = sets();
    let mut at: HashMap<Vec<u8>, Vec<(u16, u8)>> = HashMap::new();
    for (s, (_, words, _)) in sets.iter().enumerate() {
        for (c, w) in words.iter().enumerate() {
            assert!(book.lexicon.find(w.as_bytes()) != corrector::pack::NONE, "{w} is not in the word list");
            at.entry(w.clone().into_bytes()).or_default().push((s as u16, c as u8));
        }
    }
    let folder = std::path::Path::new(&args[0]);
    std::fs::create_dir_all(folder).unwrap();
    let mut out = BufWriter::new(std::fs::File::create(folder.join("contexts.bin")).unwrap());
    let mut words = Words::default();
    let mut got: HashMap<Vec<u8>, usize> = HashMap::new();
    let mut key = Vec::new();
    let mut total = 0usize;
    {
        let text = std::fs::read(&args[3]).unwrap();
        let started = std::time::Instant::now();
        for line in text.split(|b| *b == b'\n') {
            if started.elapsed().as_secs() > 170 {
                break;
            }
            let t = tokenize(line);
            let mut hits: Vec<(usize, Vec<u8>)> = Vec::new();
            for i in 0..t.len() {
                if t.kind[i] == kind::WORD {
                    corrector::text::key_of(t.bytes(line, i), &mut key);
                    if at.contains_key(&key) && got.get(&key).copied().unwrap_or(0) < most {
                        hits.push((i, key.clone()));
                    }
                }
            }
            if hits.is_empty() {
                continue;
            }
            let mut r = Reading::default();
            for i in 0..t.len() {
                r.row.push(words.row(&book, line, &t, i) as u32);
            }
            for (i, key) in hits {
                let s = t.sentences.partition_point(|&s| s as usize <= i) - 1;
                let (from, to) = (t.sentences[s] as usize, t.sentences[s + 1] as usize);
                if to - from < 4 || to - from > 80 {
                    continue;
                }
                *got.entry(key.clone()).or_default() += 1;
                let near = neighbours(&r, from, to, i);
                let m = mean(&words, &r, from, to, i);
                for &(s, c) in &at[&key] {
                    out.write_all(&s.to_le_bytes()).unwrap();
                    out.write_all(&[c, which]).unwrap();
                    for row in near {
                        out.write_all(&row.to_le_bytes()).unwrap();
                    }
                    out.write_all(&m.map(|v| v as i8 as u8)).unwrap();
                    total += 1;
                }
            }
        }
    }
    let create = |name: &str| BufWriter::new(std::fs::File::create(folder.join(name)).unwrap());
    create("rows.vector").write_all(&words.vectors.iter().map(|&v| v as i8 as u8).collect::<Vec<_>>()).unwrap();
    create("rows.share").write_all(&words.share).unwrap();
    let mut few: Vec<_> = at.keys().map(|k| (got.get(k).copied().unwrap_or(0), String::from_utf8_lossy(k).into_owned())).filter(|x| x.0 < 600).collect();
    few.sort();
    eprintln!("{total} uses in {} sets, {} different words; seldom: {few:?}", sets.len(), words.len());
}
