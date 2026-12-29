//! trial <folder> <text> <odds> <seconds>   what the fitted model marks on lines it never saw

use crate::fit::*;
use crate::judge::{even, load};
use corrector::confuse::{PLACES, mean, neighbours};
use corrector::tagger::Reading;
use corrector::tags::COUNT;
use corrector::tokens::*;
use corrector::vectors::DIM;
use corrector::words::*;
use std::collections::HashMap;

pub fn run(args: &[String]) {
    let pack = crate::say::pack();
    let folder = &args[0];
    let limit: f32 = args[2].parse().unwrap();
    let seconds: u64 = args[3].parse().unwrap();
    let (words, pairs) = lists(folder);
    let lines: Vec<Vec<String>> = std::fs::read_to_string(format!("{folder}/pairs.tsv")).unwrap().lines().map(|l| l.split('\t').map(str::to_string).collect()).collect();
    let m = load(folder);
    let mut of: HashMap<Vec<u8>, Vec<(usize, usize, f32)>> = HashMap::new();
    for (n, p) in pairs.iter().enumerate() {
        let f = &lines[n];
        let bar = even(f[3].parse().unwrap(), f[4].parse().unwrap(), f[2].parse().unwrap());
        of.entry(words[p.0 as usize].clone().into_bytes()).or_default().push((p.0 as usize, p.1 as usize, bar));
    }
    let book = Book::new(&pack);
    let text = std::fs::read(&args[1]).unwrap();
    let all: Vec<&[u8]> = text.split(|b| *b == b'\n').collect();
    let began = std::time::Instant::now();
    let results: Vec<(usize, Vec<(f32, String)>)> = std::thread::scope(|s| {
        let hands: Vec<_> = (0..3usize).map(|part| { let (all, of, book, m, words) = (&all, &of, &book, &m, &words); s.spawn(move || {
            let mut table = Words::default();
            let (mut count, mut out, mut key) = (0, Vec::new(), Vec::new());
            let stride = 3 * 31;
            let mut n = part * 3;
            let mut round = 0;
            while round < 31 {
                if n >= all.len() { round += 1; n = part * 3 + round * 9; continue; }
                let line = all[n];
                n += stride * 3;
                if began.elapsed().as_secs() > seconds { break; }
                let t = tokenize(line);
                count += (0..t.len()).filter(|&i| t.is_word(i)).count();
                let mut r = Reading::default();
                for i in 0..t.len() { r.row.push(table.row(book, line, &t, i) as u32); }
                for sn in 0..t.sentences.len().saturating_sub(1) {
                    let (from, to) = (t.sentences[sn] as usize, t.sentences[sn + 1] as usize);
                    if to - from < 4 { continue; }
                    for i in from..to {
                        if !t.is_word(i) || t.has(i, flag::CAPS) || t.has(i, flag::CAP) && !t.has(i, flag::START) { continue; }
                        corrector::text::key_of(t.bytes(line, i), &mut key);
                        let Some(list) = of.get(&key) else { continue };
                        let glued = |j: usize| j < t.len() && t.gap[j] == gap::NONE && t.kind[j] == kind::POINT && t.point[j] == 0x2D;
                        if glued(i + 1) || i > 0 && glued(i - 1) && t.gap[i] == gap::NONE { continue; }
                        let near = neighbours(&r, from, to, i);
                        let about = mean(&table, &r, from, to, i);
                        let mut z = m.base;
                        for p in 0..PLACES {
                            let row = near[p] as usize;
                            for k in 0..DIM { let x = table.vectors[row * DIM + k]; if x != 0 { for d in 0..WIDE { z[d] += m.place[p * NEAR + k][d] * x as f32 / 127.0; } } }
                            for k in 0..COUNT { let x = table.share[row * COUNT + k]; if x != 0 { for d in 0..WIDE { z[d] += m.place[p * NEAR + DIM + k][d] * x as f32 / 127.0; } } }
                        }
                        for k in 0..DIM { for d in 0..WIDE { z[d] += m.place[PLACES * NEAR + k][d] * about[k] as f32 / 127.0; } }
                        let mut h = [0f32; D];
                        for k in 0..WIDE { if z[k] > 0.0 { for d in 0..D { h[d] += m.fold[k][d] * z[k]; } } }
                        let mut best = (limit, 0);
                        for &(a, b, bar) in list { let l = m.lead(&h, a, b) - bar; if l > best.0 { best = (l, b); } }
                        if best.1 > 0 {
                            let (a, b) = (t.start[i] as usize, t.end[i] as usize);
                            let left = String::from_utf8_lossy(&line[a.saturating_sub(60)..a]).into_owned();
                            let right = String::from_utf8_lossy(&line[b..(b + 45).min(line.len())]).into_owned();
                            out.push((best.0, format!("{:5.1} {left}[{}>{}]{right}", best.0, String::from_utf8_lossy(&line[a..b]), words[best.1])));
                        }
                    }
                }
                if table.len() > 200_000 { table = Words::default(); }
            }
            (count, out)
        }) }).collect();
        hands.into_iter().map(|h| h.join().unwrap()).collect()
    });
    let count: usize = results.iter().map(|r| r.0).sum();
    let mut out: Vec<_> = results.into_iter().flat_map(|r| r.1).collect();
    out.sort_by(|a, b| b.0.total_cmp(&a.0));
    println!("{}: {count} words, {} marks, {:.3} in 1000 words", args[1], out.len(), out.len() as f32 * 1000.0 / count as f32);
    let show: usize = args.get(4).map_or(60, |n| n.parse().unwrap());
    for k in 0..show.min(out.len()) { println!("{}", out[k * out.len() / show.min(out.len())].1); }
}
