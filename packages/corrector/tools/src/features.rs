//! What the engine sees at every labelled word, for fitting weights.
//!
//! features <folder> <tags>...: `rows.*`, one entry for each different word,
//! and `tokens.*`, one for each token, in sentence order.

use crate::tally::sentences;
use corrector::tagger::{Reading, shape_of};
use corrector::tags::*;
use corrector::text::decode;
use corrector::tokens::*;
use corrector::words::*;
use std::fs::File;
use std::io::{BufWriter, Write};

/// Put a labelled sentence back together as the engine's own tokens.
pub fn rebuild(row: &[(&[u8], u8, u8, u16, &str)]) -> (Vec<u8>, Tokens, Vec<u8>) {
    let mut text = Vec::new();
    let mut t = Tokens::default();
    let mut gold = Vec::new();
    for (i, (word, k, g, flags, tag)) in row.iter().enumerate() {
        if *g != gap::NONE && i > 0 {
            text.push(b' ');
        }
        t.start.push(text.len() as u32);
        text.extend_from_slice(word);
        t.end.push(text.len() as u32);
        t.kind.push(*k);
        t.gap.push(*g);
        t.flags.push(*flags);
        t.point.push(if *k == kind::POINT { decode(word, 0).0 } else { 0 });
        gold.push(NAMES.iter().position(|n| n == tag).unwrap() as u8);
    }
    t.sentences = vec![0, t.len() as u32];
    (text, t, gold)
}

pub fn run(args: &[String]) {
    let pack = std::fs::read(crate::pack::root().join("dist/english.pack")).unwrap();
    let book = Book::new(&pack);
    let mut words = Words::default();
    let folder = std::path::Path::new(&args[0]);
    std::fs::create_dir_all(folder).unwrap();
    let create = |name: &str| BufWriter::new(File::create(folder.join(name)).unwrap());
    let (mut rows, mut shapes, mut tags, mut firsts) = (create("tokens.row"), create("tokens.shape"), create("tokens.tag"), create("tokens.first"));
    let mut n = 0;
    for path in &args[1..] {
        sentences(path, |row| {
            let (text, t, gold) = rebuild(&row);
            let mut r = Reading::default();
            for i in 0..t.len() {
                let row = words.row(&book, &text, &t, i);
                r.row.push(row as u32);
                rows.write_all(&(row as u32).to_le_bytes()).unwrap();
            }
            for i in 0..t.len() {
                shapes.write_all(&shape_of(&t, &words, i, r.row[i] as usize).to_le_bytes()).unwrap();
                tags.write_all(&[gold[i]]).unwrap();
                firsts.write_all(&[(i == 0) as u8]).unwrap();
            }
            n += t.len();
        });
    }
    create("rows.vector").write_all(&words.vectors.iter().map(|&v| v.clamp(-127, 127) as i8 as u8).collect::<Vec<_>>()).unwrap();
    create("rows.share").write_all(&words.share).unwrap();
    create("rows.prior").write_all(&words.prior).unwrap();
    let mut keys = create("rows.key");
    for row in 0..words.len() {
        keys.write_all(words.key(row)).unwrap();
        keys.write_all(b"\n").unwrap();
    }
    eprintln!("{n} tokens, {} different", words.len());
}
