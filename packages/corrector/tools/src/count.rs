//! How often each word is written, and with which capitals.
//!
//! The corpora are one paragraph per line. A word is counted in small letters,
//! with a capital inside a sentence, with a capital at the start of one, and in
//! capitals throughout, for each corpus.

use corrector::text::key_of;
use corrector::tokens::{flag, kind, tokenize};
use std::collections::HashMap;
use std::io::Write;

const THREADS: usize = 5;

type Counts = HashMap<Vec<u8>, [u32; 4]>;

fn count(text: &[u8]) -> (Counts, u64) {
    let mut counts = Counts::new();
    let mut key = Vec::new();
    let mut words = 0;
    for line in text.split(|b| *b == b'\n') {
        let t = tokenize(line);
        for i in 0..t.len() {
            if t.kind[i] != kind::WORD {
                continue;
            }
            words += 1;
            key_of(t.bytes(line, i), &mut key);
            let f = t.flags[i];
            let class = if f & flag::CAPS != 0 {
                3
            } else if f & flag::CAP == 0 {
                0
            } else if f & flag::START != 0 {
                2
            } else {
                1
            };
            if let Some(c) = counts.get_mut(&key) {
                c[class] += 1;
            } else {
                let mut c = [0; 4];
                c[class] = 1;
                counts.insert(key.clone(), c);
            }
        }
    }
    (counts, words)
}

pub fn run(args: &[String]) {
    let mut all: HashMap<Vec<u8>, Vec<[u32; 4]>> = HashMap::new();
    let names: Vec<(&str, &str)> = args[1..].iter().map(|a| a.split_once('=').unwrap()).collect();
    for (at, (name, path)) in names.iter().enumerate() {
        let text = std::fs::read(path).unwrap();
        let size = text.len() / (THREADS * 4) + 1;
        let mut cuts = vec![0];
        while *cuts.last().unwrap() < text.len() {
            let mut end = (cuts.last().unwrap() + size).min(text.len());
            while end < text.len() && text[end - 1] != b'\n' {
                end += 1;
            }
            cuts.push(end);
        }
        let next = std::sync::atomic::AtomicUsize::new(0);
        let parts: Vec<(Counts, u64)> = std::thread::scope(|s| {
            let runs: Vec<_> = (0..THREADS)
                .map(|_| {
                    s.spawn(|| {
                        let mut mine = Counts::new();
                        let mut words = 0;
                        loop {
                            let i = next.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                            if i + 1 >= cuts.len() {
                                break (mine, words);
                            }
                            let (part, n) = count(&text[cuts[i]..cuts[i + 1]]);
                            words += n;
                            for (k, c) in part {
                                let m = mine.entry(k).or_insert([0; 4]);
                                for j in 0..4 {
                                    m[j] += c[j];
                                }
                            }
                        }
                    })
                })
                .collect();
            runs.into_iter().map(|r| r.join().unwrap()).collect()
        });
        let mut words = 0;
        for (part, n) in parts {
            words += n;
            for (k, c) in part {
                let row = all.entry(k).or_insert_with(|| vec![[0; 4]; names.len()]);
                for j in 0..4 {
                    row[at][j] += c[j];
                }
            }
        }
        eprintln!("{name}: {words} words, {} different so far", all.len());
    }
    let mut rows: Vec<_> = all
        .into_iter()
        .map(|(k, c)| (c.iter().flatten().map(|&n| n as u64).sum::<u64>(), k, c))
        .filter(|(n, _, _)| *n >= 3)
        .collect();
    rows.sort_by(|a, b| b.0.cmp(&a.0).then(a.1.cmp(&b.1)));
    let mut out = std::io::BufWriter::new(std::fs::File::create(&args[0]).unwrap());
    for (_, k, c) in &rows {
        out.write_all(k).unwrap();
        for n in c.iter().flatten() {
            write!(out, "\t{n}").unwrap();
        }
        out.write_all(b"\n").unwrap();
    }
    eprintln!("{} words written", rows.len());
}
