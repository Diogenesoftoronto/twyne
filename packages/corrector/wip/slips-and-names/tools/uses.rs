//! Where the texts use each word that a slip could turn into another.
//!
//! uses <folder> <most of each word> <words.txt> <text>
//!
//! `uses.bin`, for each use: which word (4 bytes), the rows of the three words
//! before and after (4 each), and the mean of the sentence's vectors (96).
//! `rows.vector` and `rows.share`: what is told of each row. Every third line of
//! the text is passed over: the bars are set on those.

use corrector::confuse::{mean, neighbours};
use corrector::tagger::Reading;
use corrector::tokens::*;
use corrector::words::*;
use std::collections::HashMap;
use std::io::{BufWriter, Write};

/// The words of a line, roughly: runs of letters and apostrophes.
fn rough(line: &[u8], mut each: impl FnMut(&[u8])) {
    let mut word = Vec::with_capacity(24);
    let mut i = 0;
    while i <= line.len() {
        let b = if i < line.len() { line[i] } else { b' ' };
        if b.is_ascii_alphabetic() || b == b'\'' {
            word.push(b.to_ascii_lowercase());
        } else if b == 0xE2 && line.get(i + 1) == Some(&0x80) && line.get(i + 2) == Some(&0x99) {
            word.push(b'\'');
            i += 2;
        } else if !word.is_empty() {
            each(&word);
            word.clear();
        }
        i += 1;
    }
}

pub fn run(args: &[String]) {
    let pack = crate::say::pack();
    let book = Book::new(&pack);
    let most: u32 = args[1].parse().unwrap();
    let list = std::fs::read_to_string(&args[2]).unwrap();
    let wanted: HashMap<Vec<u8>, u32> = list.lines().enumerate().map(|(n, w)| (w.as_bytes().to_vec(), n as u32)).collect();
    let mut left = vec![most; wanted.len()];
    let folder = std::path::Path::new(&args[0]);
    std::fs::create_dir_all(folder).unwrap();
    let mut out = BufWriter::new(std::fs::File::create(folder.join("uses.bin")).unwrap());
    let mut words = Words::default();
    let mut key = Vec::new();
    let mut total = 0usize;
    let text = std::fs::read(&args[3]).unwrap();
    let started = std::time::Instant::now();
    let mut read = 0usize;
    // a stride through the text, so that a word's uses come from all of it
    let lines: Vec<&[u8]> = text.split(|b| *b == b'\n').collect();
    const STEPS: usize = 32;
    'all: for step in 0..STEPS {
        let mut n = step;
        while n < lines.len() {
            let line = lines[n];
            let held = n % 3 == 0;
            n += STEPS;
            if held {
                continue;
            }
            read += line.len();
            let mut any = false;
            rough(line, |w| any |= !any && wanted.get(w).is_some_and(|&k| left[k as usize] > 0));
            if !any {
                continue;
            }
            if started.elapsed().as_secs() > 100 {
                break 'all;
            }
            let t = tokenize(line);
            let mut hits: Vec<(usize, u32)> = Vec::new();
            for i in 0..t.len() {
                if t.kind[i] == kind::WORD && !t.has(i, flag::CAPS) && (!t.has(i, flag::CAP) || t.has(i, flag::START)) {
                    corrector::text::key_of(t.bytes(line, i), &mut key);
                    if let Some(&k) = wanted.get(&key) {
                        if left[k as usize] > 0 {
                            hits.push((i, k));
                        }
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
            for (i, k) in hits {
                let s = t.sentences.partition_point(|&s| s as usize <= i) - 1;
                let (from, to) = (t.sentences[s] as usize, t.sentences[s + 1] as usize);
                if to - from < 4 || to - from > 80 || left[k as usize] == 0 {
                    continue;
                }
                left[k as usize] -= 1;
                out.write_all(&k.to_le_bytes()).unwrap();
                for row in neighbours(&r, from, to, i) {
                    out.write_all(&row.to_le_bytes()).unwrap();
                }
                out.write_all(&mean(&words, &r, from, to, i).map(|v| v as i8 as u8)).unwrap();
                total += 1;
            }
        }
    }
    let create = |name: &str| BufWriter::new(std::fs::File::create(folder.join(name)).unwrap());
    create("rows.vector").write_all(&words.vectors.iter().map(|&v| v as i8 as u8).collect::<Vec<_>>()).unwrap();
    create("rows.share").write_all(&words.share).unwrap();
    println!("{}: {total} uses, {} different words, {} of {} MB read in {} s", args[3], words.len(), read >> 20, text.len() >> 20, started.elapsed().as_secs());
}
