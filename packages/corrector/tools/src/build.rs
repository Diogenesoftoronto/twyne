//! `data/` and `fitted/` into `dist/english.pack`.

use crate::pack::*;
use crate::rulebook;
use corrector::lexicon::kinds;
use corrector::pack::NONE;
use corrector::scales::SCALES;
use corrector::vectors::{DIM, LENGTH};

fn u32s(numbers: impl IntoIterator<Item = u32>) -> Vec<u8> {
    numbers.into_iter().flat_map(u32::to_le_bytes).collect()
}

fn lexicon(w: &mut Writer) -> Words {
    let words = words();
    let n = words.keys.len();
    let find = |k: &str| -> u32 { if k.is_empty() || k == "-" { NONE } else { words.at.get(k).copied().unwrap_or(NONE) } };

    // forms.tsv: kind, plain form, the others
    let mut verbs: Vec<[u32; 5]> = Vec::new();
    let mut nouns: Vec<[u32; 2]> = Vec::new();
    let mut adjectives: Vec<[u32; 3]> = Vec::new();
    let mut plain: Vec<u32> = (0..n as u32).collect();
    let mut mass = vec![false; n];
    for line in lines(&read("fitted/forms.tsv").unwrap_or_default()) {
        let f: Vec<&str> = line.split('\t').collect();
        let ids: Vec<u32> = f[1..].iter().map(|k| find(k)).collect();
        if ids[0] == NONE {
            continue;
        }
        match f[0] {
            "v" => verbs.push([ids[0], ids[1], ids[2], ids[3], ids[4]]),
            "n" => nouns.push([ids[0], ids[1]]),
            "a" => adjectives.push([ids[0], ids[1], ids[2]]),
            "m" => mass[ids[0] as usize] = true,
            // the form, then the word it is a form of
            "p" if ids[1] != NONE => plain[ids[0] as usize] = ids[1],
            _ => {}
        }
    }
    verbs.sort_by_key(|v| v[0]);
    nouns.sort_by_key(|v| v[0]);
    let mut plurals: Vec<[u32; 2]> = nouns.iter().map(|v| [v[1], v[0]]).collect();
    plurals.sort();
    adjectives.sort();

    let fitted = std::fs::read(root().join("fitted/profiles.bin")).unwrap_or_default();
    if !fitted.is_empty() {
        assert_eq!(number(&fitted, 0), n, "the word list has changed: run fit/profiles.py");
    }

    let mut entries = Vec::with_capacity(n * 8);
    let mut shown_index = Vec::new();
    let mut shown = Vec::new();
    let mut far = Vec::new();
    for (i, row) in words.rows.iter().enumerate() {
        let mut k = 0;
        for c in row[3].chars() {
            k |= match c {
                'w' => kinds::WORD,
                'n' => kinds::NAME,
                'a' => kinds::SHORT,
                'c' => kinds::JOINED,
                'r' => kinds::RARE,
                't' => kinds::SEEN,
                'q' => kinds::QUIET,
                _ => panic!("{row:?}"),
            };
        }
        if mass[i] {
            k |= kinds::MASS;
        }
        if !row[1].is_empty() {
            k |= kinds::SHOWN;
            shown_index.push((i as u32, shown.len() as u32));
            shown.push(row[1].len() as u8);
            shown.extend(row[1].bytes());
        }
        let level: u8 = row[2].bytes().enumerate().map(|(d, b)| (b - b'0') << (d * 2)).sum();
        let sound = row[5].as_str();
        let digits = sound.trim_end_matches(['v', 'c']);
        let mut s: u8 = digits.parse::<u8>().unwrap_or(0).min(15);
        s |= if sound.ends_with('v') { 16 } else if sound.ends_with('c') { 32 } else { 0 };
        let back = i as i32 - plain[i] as i32;
        let back = if (-127..=127).contains(&back) {
            back as i8
        } else {
            far.push(i as u32);
            far.push(plain[i]);
            -128
        };
        entries.extend(if fitted.is_empty() { [0, 0] } else { [fitted[8 + i * 2], fitted[9 + i * 2]] });
        entries.extend((k as u16).to_le_bytes());
        entries.push(row[4].parse::<u8>().unwrap());
        entries.push(level);
        entries.push(s);
        entries.push(back as u8);
    }
    let mut show = u32s([shown_index.len() as u32]);
    let table = 4 + shown_index.len() * 8;
    for (word, at) in &shown_index {
        show.extend(u32s([*word, table as u32 + at]));
    }
    show.extend(shown);

    // spellings.tsv: a word, then the same word in each dialect
    let mut spellings: Vec<[u32; 5]> = Vec::new();
    for line in lines(&read("fitted/spellings.tsv").unwrap_or_default()) {
        let ids: Vec<u32> = line.split('\t').map(|k| find(k)).collect();
        if ids[0] != NONE {
            spellings.push([ids[0], ids[1], ids[2], ids[3], ids[4]]);
        }
    }
    spellings.sort();

    w.put(b"WORD", word_list(&words.keys));
    w.put(b"ENTR", entries);
    w.put(b"SHOW", show);
    w.put(b"FARL", u32s(far));
    w.put(b"VERB", u32s(verbs.into_iter().flatten()));
    w.put(b"NOUN", u32s(nouns.into_iter().flatten()));
    w.put(b"PLUR", u32s(plurals.into_iter().flatten()));
    w.put(b"ADJS", u32s(adjectives.into_iter().flatten()));
    w.put(b"SPEL", u32s(spellings.into_iter().flatten()));
    words
}

fn number(b: &[u8], at: usize) -> usize {
    u32::from_le_bytes(b[at..at + 4].try_into().unwrap()) as usize
}

fn vectors(w: &mut Writer) {
    let Ok(bytes) = std::fs::read(root().join("fitted/vectors.bin")) else { return };
    let (first, later, dim) = (number(&bytes, 0), number(&bytes, 4), number(&bytes, 8));
    let rows = first + later;
    let text = read("fitted/pieces.txt").unwrap();
    let (a, b) = text.split_once("\n\n").unwrap();
    let list = |t: &str| t.lines().map(str::to_string).collect::<Vec<_>>();
    let (a, b) = (list(a), list(b));
    assert_eq!((a.len(), b.len(), dim), (first, later, corrector::vectors::DIM));
    w.put(b"PIEC", word_list(&a));
    w.put(b"PIEL", word_list(&b));
    w.put(b"VWGT", bytes[12..12 + rows].to_vec());
    w.put(b"VROW", bytes[12 + rows..].to_vec());
}

/// Word profiles, and the classes for words nobody listed.
fn profiles(w: &mut Writer) {
    let Ok(bytes) = std::fs::read(root().join("fitted/profiles.bin")) else { return };
    let (n, count) = (number(&bytes, 0), number(&bytes, 4));
    let table = bytes[8 + n * 2..].to_vec();
    assert_eq!(table.len(), count * corrector::tags::WORDS);
    w.put(b"PROF", table);
    let mut ends: Vec<(String, u32)> = Vec::new();
    let mut special = Vec::new();
    for line in read("fitted/unknown.tsv").unwrap().lines() {
        let (k, id) = line.split_once('\t').unwrap();
        let id: u32 = id.parse().unwrap();
        if k.starts_with('=') { special.push(id) } else { ends.push((k.to_string(), id)) }
    }
    ends.sort_by(|a, b| a.0.as_bytes().cmp(b.0.as_bytes()));
    ends.dedup_by(|a, b| a.0 == b.0);
    w.put(b"ENDS", word_list(&ends.iter().map(|e| e.0.clone()).collect::<Vec<_>>()));
    w.put(b"ENDP", u32s(ends.iter().map(|e| e.1)));
    w.put(b"KNDP", u32s(special));
    // 127 p for each step of -12 log2 p
    w.put(b"PROB", (0..256).map(|l| (127.0 * 2f64.powf(-(l as f64) / 12.0)).round() as u8).collect());
}

fn tagger(w: &mut Writer) {
    let Ok(bytes) = std::fs::read(root().join("fitted/tagger.bin")) else { return };
    let weights = corrector::tags::WORDS * corrector::tagger::WEIGHTS * 2;
    assert_eq!(bytes.len(), weights + corrector::tags::COUNT * corrector::tags::COUNT * 2);
    w.put(b"TAGW", bytes[..weights].to_vec());
    w.put(b"TAGF", bytes[weights..].to_vec());
}

fn gap(w: &mut Writer) {
    if let Ok(bytes) = std::fs::read(root().join("fitted/gap.bin")) {
        w.put(b"GAPW", bytes);
    }
}

/// The scales of meaning, from the words that stand at either end of them.
fn scales(w: &mut Writer) {
    let pack = w.finish();
    let vectors = corrector::vectors::Vectors::new(&pack);
    let text = std::fs::read_to_string(root().join("data/anchors.txt")).unwrap();
    let pole = |name: &str| -> Vec<f64> {
        let line = text.lines().find_map(|l| l.strip_prefix(name)?.strip_prefix(':')).unwrap_or_else(|| panic!("no {name} in anchors.txt"));
        let mut sum = vec![0f64; DIM];
        let words: Vec<&str> = line.split_whitespace().collect();
        for word in &words {
            for (s, x) in sum.iter_mut().zip(vectors.of(word.as_bytes())) {
                *s += x as f64 / words.len() as f64;
            }
        }
        sum
    };
    let mut bytes = Vec::new();
    for (from, to) in [("plain", "formal"), ("cool", "warm"), ("unseen", "seen"), ("", "person"), ("", "time")] {
        let mut way = pole(to);
        if !from.is_empty() {
            for (w, x) in way.iter_mut().zip(pole(from)) {
                *w -= x;
            }
        }
        let size = way.iter().map(|x| x * x).sum::<f64>().sqrt();
        for x in way {
            bytes.extend_from_slice(&((x / size * LENGTH as f64).round() as i16).to_le_bytes());
        }
    }
    assert_eq!(bytes.len(), SCALES * DIM * 2);
    w.put(b"ANCH", bytes);
}

/// The type case: for each word and part of speech, the words that could stand
/// in its place, three bytes each.
fn case(w: &mut Writer, words: &Words) {
    let Some(text) = read("fitted/synonyms.tsv") else { return };
    let mut all: Vec<(u32, Vec<u8>)> = Vec::new();
    for line in lines(&text) {
        let f: Vec<&str> = line.split('\t').collect();
        let part = "nvar".find(f[1]).unwrap() as u32;
        let mut list = Vec::new();
        for other in f[2].split(' ') {
            let both = words.at[&other[1..]] << 2 | (other.as_bytes()[0] - b'0') as u32;
            list.extend_from_slice(&both.to_le_bytes()[..3]);
        }
        list.insert(0, (list.len() / 3) as u8);
        all.push((words.at[f[0]] * 4 + part, list));
    }
    all.sort();
    let mut out = u32s([all.len() as u32]);
    let mut at = 0;
    for (key, list) in &all {
        out.extend(u32s([*key, at]));
        at += list.len() as u32;
    }
    out.extend(all.iter().flat_map(|a| a.1.iter().copied()));
    w.put(b"CASE", out);
}

pub fn run() {
    let mut w = Writer { sections: Vec::new() };
    let words = lexicon(&mut w);
    profiles(&mut w);
    vectors(&mut w);
    scales(&mut w);
    tagger(&mut w);
    gap(&mut w);
    case(&mut w, &words);
    rulebook::notes(&mut w);
    rulebook::slips(&mut w, &words);
    rulebook::confusables(&mut w, &words);
    let mut book = rulebook::Book::new(&words);
    let mut files: Vec<_> = std::fs::read_dir(root().join("data/rules")).unwrap().map(|f| f.unwrap().path()).collect();
    files.sort();
    for file in files {
        book.read(&std::fs::read_to_string(file).unwrap());
    }
    let rules = book.count;
    let so_far = w.finish();
    book.put(&mut w, |word| {
        let v = corrector::vectors::Vectors::new(&so_far).of(word.as_bytes());
        v.iter().map(|&x| x as i8 as u8).collect()
    });
    let pack = w.finish();
    let path = root().join("dist/english.pack");
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(&path, &pack).unwrap();
    for (name, bytes) in &w.sections {
        eprint!("{} {}  ", String::from_utf8_lossy(name), bytes.len());
    }
    eprintln!("\n{} words, {rules} rules, {} bytes", words.keys.len(), pack.len());
}
