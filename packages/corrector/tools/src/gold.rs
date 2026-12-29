//! How the tagger does on text people labelled by hand.
//!
//! gold <file.conllu>: the English Web Treebank, used only to measure.

use corrector::tagger::*;
use corrector::tags::*;
use corrector::tokens::*;
use corrector::words::*;
use std::collections::HashMap;

fn merge(first: &str, second: &str) -> &'static str {
    match (first, second) {
        (_, "POS") => "NPS",
        (_, "RB") => NAMES.iter().find(|n| **n == first).copied().unwrap_or("NN"),
        ("VB" | "VBP", "PRP") => "MD",
        ("PRP" | "WP" | "WDT" | "WRB" | "EX" | "DT", _) => "PRV",
        _ => "NVC",
    }
}

pub fn run(args: &[String]) {
    let pack = std::fs::read(crate::pack::root().join("dist/english.pack")).unwrap();
    let book = Book::new(&pack);
    let tagger = Tagger::new(&pack);
    let mut words = Words::default();
    let text = std::fs::read_to_string(&args[0]).unwrap();
    let (mut n, mut right, mut cannot, mut sure_n, mut sure_right) = (0, 0, 0, 0, 0);
    let mut wrong: HashMap<(String, String), (u32, Vec<String>)> = HashMap::new();
    for block in text.split("\n\n") {
        let Some(line) = block.lines().find_map(|l| l.strip_prefix("# text = ")) else { continue };
        // where each gold token is
        let mut at = 0;
        let mut gold: Vec<(usize, usize, &str)> = Vec::new();
        let mut skip = 0;
        for l in block.lines().filter(|l| !l.starts_with('#')) {
            let f: Vec<&str> = l.split('\t').collect();
            if f.len() < 5 || f[0].contains('.') {
                continue;
            }
            if let Some((a, b)) = f[0].split_once('-') {
                let _ = (a, b);
                // the two parts follow, and spell the whole between them
                skip = 0;
                continue;
            }
            let _ = skip;
            let Some(found) = line[at..].find(f[1]) else { continue };
            if found > 3 {
                continue;
            }
            let s = at + found;
            gold.push((s, s + f[1].len(), f[4]));
            at = s + f[1].len();
        }
        let t = tokenize(line.as_bytes());
        let mut r = Reading::default();
        for i in 0..t.len() {
            r.row.push(words.row(&book, line.as_bytes(), &t, i) as u32);
        }
        for i in 0..t.len() {
            r.shape.push(shape_of(&t, &words, i, r.row[i] as usize));
        }
        r.tag = vec![0; t.len()];
        r.sure = vec![0; t.len()];
        for s in t.sentences.windows(2) {
            tagger.read(&words, &mut r, s[0] as usize, s[1] as usize);
        }
        for i in 0..t.len() {
            if t.kind[i] != kind::WORD {
                continue;
            }
            let (a, b) = (t.start[i] as usize, t.end[i] as usize);
            let here: Vec<&str> = gold.iter().filter(|g| g.0 >= a && g.1 <= b).map(|g| g.2).collect();
            let want = match here.as_slice() {
                [one] => *one,
                [first, second] => merge(first, second),
                _ => continue,
            };
            let Some(id) = NAMES.iter().position(|n| *n == want) else { continue };
            n += 1;
            let ok = r.tag[i] as usize == id;
            right += ok as u32;
            if r.sure[i] >= 128 {
                sure_n += 1;
                sure_right += ok as u32;
            }
            if !ok {
                if words.prior[r.row[i] as usize * WORDS + id] >= CANNOT {
                    cannot += 1;
                }
                let e = wrong.entry((want.to_string(), NAMES[r.tag[i] as usize].to_string())).or_default();
                e.0 += 1;
                if e.1.len() < 6 {
                    e.1.push(line[a..b].to_string());
                }
            }
        }
    }
    println!("{n} words, {:.2}% right; {:.1}% are sure, of which {:.2}% right; {cannot} could not have been", right as f64 * 100.0 / n as f64, sure_n as f64 * 100.0 / n as f64, sure_right as f64 * 100.0 / sure_n as f64);
    let mut list: Vec<_> = wrong.into_iter().collect();
    list.sort_by_key(|w| std::cmp::Reverse(w.1.0));
    for ((want, got), (k, some)) in list.iter().take(args.get(1).map_or(24, |n| n.parse().unwrap())) {
        println!("{k:4} {want} read as {got}: {}", some.join(", "));
    }
}
