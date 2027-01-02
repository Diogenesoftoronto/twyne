//! How often each word was labelled with each part of speech.
//!
//! tally <out.tsv> <tags>...: `key<TAB>ending<TAB>TAG:n TAG:n`. Unknown words
//! are tallied by the ends of their letters, as `~tion`.

use corrector::lexicon::{Lexicon, clitic};
use corrector::pack::NONE;
use corrector::text::key_of;
use corrector::tokens::{flag, kind};
use std::collections::{BTreeMap, HashMap};
use std::io::Write;

/// The labelled sentences of a file: (word, kind, gap, flags, tag).
pub fn sentences(path: &str, mut each: impl FnMut(Vec<(&[u8], u8, u8, u16, &str)>)) {
    let text = std::fs::read(path).unwrap();
    for line in text.split(|b| *b == b'\n') {
        let mut row = Vec::new();
        for item in line.split(|b| *b == 0x1f) {
            let mut parts = item.split(|b| *b == b'\t');
            let (Some(word), Some(marks), Some(tag)) = (parts.next(), parts.next(), parts.next()) else { continue };
            let marks: Vec<u32> = std::str::from_utf8(marks).unwrap().split(':').map(|n| n.parse().unwrap()).collect();
            row.push((word, marks[0] as u8, marks[1] as u8, marks[2] as u16, std::str::from_utf8(tag).unwrap()));
        }
        if !row.is_empty() {
            each(row);
        }
    }
}

pub fn run(args: &[String]) {
    let pack = std::fs::read(crate::pack::root().join("dist/english.pack")).unwrap();
    let lexicon = Lexicon::new(&pack);
    let mut all: HashMap<(String, u8), BTreeMap<String, u32>> = HashMap::new();
    let mut key = Vec::new();
    let mut out_word = Vec::new();
    let (mut words, mut unknown) = (0u64, 0u64);
    for path in &args[1..] {
        sentences(path, |row| {
            for (word, k, _, flags, tag) in row {
                if k != kind::WORD {
                    continue;
                }
                words += 1;
                key_of(word, &mut key);
                let mut found = lexicon.look_up(&key);
                if found.whole == NONE && flags & flag::DOTTED != 0 {
                    let bare: Vec<u8> = key.iter().copied().filter(|b| *b != b'.').collect();
                    found = lexicon.look_up(&bare);
                }
                if found.base == NONE {
                    unknown += 1;
                }
                let name = if found.base != NONE {
                    lexicon.words.word(if found.whole != NONE { found.whole } else { found.base }, &mut out_word);
                    String::from_utf8_lossy(&out_word).into_owned()
                } else {
                    let text = String::from_utf8_lossy(&key).into_owned();
                    let n = text.chars().count();
                    let class = if flags & flag::CAP != 0 && flags & flag::START == 0 { "^" } else { "~" };
                    for size in 1..=4.min(n) {
                        let end: String = text.chars().skip(n - size).collect();
                        *all.entry((format!("{class}{end}"), 0)).or_default().entry(tag.to_string()).or_default() += 1;
                    }
                    continue;
                };
                let ending = if found.whole != NONE { clitic::NONE } else { found.ending };
                *all.entry((name, ending)).or_default().entry(tag.to_string()).or_default() += 1;
            }
        });
    }
    eprintln!("{words} words, {unknown} unknown ({:.2}%)", unknown as f64 * 100.0 / words as f64);
    let mut rows: Vec<_> = all.into_iter().collect();
    rows.sort_by(|a, b| a.0.cmp(&b.0));
    let mut out = std::io::BufWriter::new(std::fs::File::create(&args[0]).unwrap());
    for ((word, ending), tags) in rows {
        let list: Vec<String> = tags.iter().map(|(t, n)| format!("{t}:{n}")).collect();
        writeln!(out, "{word}\t{ending}\t{}", list.join(" ")).unwrap();
    }
}
