//! Words one slip away from each other.
//!
//! kin <out.tsv> [limit]
//!
//! For each listed word somebody may have typed, the commoner words it may have
//! been meant for: typed, meant, what the slip costs, and how often each is used.

use corrector::lexicon::*;
use corrector::pack::NONE;
use corrector::spell::*;
use std::io::Write;

pub fn run(args: &[String]) {
    let pack = crate::say::pack();
    let lexicon = Lexicon::new(&pack);
    let limit: i32 = args.get(1).map_or(38, |n| n.parse().unwrap());
    let count = lexicon.words.count as u32;
    let typed: Vec<u32> = (0..count)
        .filter(|&w| {
            let k = lexicon.kinds(w);
            k & kinds::WORD != 0 && lexicon.frequency(w) >= 20
        })
        .collect();
    let parts: Vec<Vec<String>> = std::thread::scope(|s| {
        let hands: Vec<_> = (0..3)
            .map(|part| {
                let typed = &typed;
                s.spawn(move || {
                    let (hands, mut near_by, mut out) = (Hands::default(), Vec::new(), Vec::new());
                    let (mut key, mut other) = (Vec::new(), Vec::new());
                    for &w in typed.iter().skip(part).step_by(3) {
                        lexicon.words.word(w, &mut key);
                        if key.iter().any(|b| *b >= 0x80) {
                            continue;
                        }
                        near(&lexicon, &hands, &key, limit, &mut near_by);
                        for n in &near_by {
                            let k = lexicon.kinds(n.word);
                            if k & kinds::WORD == 0 || k & (kinds::QUIET | kinds::RARE) != 0 || lexicon.frequency(n.word) < 90 {
                                continue;
                            }
                            lexicon.words.word(n.word, &mut other);
                            let same = lexicon.plain(w) == lexicon.plain(n.word) && w != n.word;
                            let spelled = (0..4).any(|d| lexicon.spelled(w, d) == n.word || lexicon.spelled(n.word, d) == w && lexicon.spelled(n.word, d) != NONE);
                            out.push(format!(
                                "{}\t{}\t{}\t{}\t{}\t{}{}",
                                String::from_utf8_lossy(&key), String::from_utf8_lossy(&other), n.cost, lexicon.frequency(w), lexicon.frequency(n.word),
                                if same { "f" } else { "" }, if spelled { "s" } else { "" }
                            ));
                        }
                    }
                    out
                })
            })
            .collect();
        hands.into_iter().map(|h| h.join().unwrap()).collect()
    });
    let mut out = std::io::BufWriter::new(std::fs::File::create(&args[0]).unwrap());
    let mut n = 0;
    for line in parts.iter().flatten() {
        writeln!(out, "{line}").unwrap();
        n += 1;
    }
    println!("{} words typed, {n} pairs", typed.len());
}
