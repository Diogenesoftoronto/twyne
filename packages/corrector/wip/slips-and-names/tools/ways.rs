//! How the texts write each of a list of names and phrases.
//!
//! ways <units.txt> <out.tsv> <text>
//!
//! A unit is one to six words in small letters with a space between them, without
//! apostrophes; hyphens count as spaces. For each unit: every way it is written
//! that comes up at least twice, and how often: `unit  way  count`. A sentence in
//! which most words have capitals is passed over.

use corrector::tokens::*;
use std::collections::HashMap;
use std::io::Write;

/// A word as the units have it.
fn plain(word: &[u8], out: &mut Vec<u8>) {
    corrector::text::key_of(word, out);
    out.retain(|b| *b != b'\'');
}

pub fn run(args: &[String]) {
    let list = std::fs::read_to_string(&args[0]).unwrap();
    // the most words of any unit that starts with this one
    let mut most: HashMap<Vec<u8>, usize> = HashMap::new();
    let mut number: HashMap<Vec<u8>, u32> = HashMap::new();
    for line in list.lines() {
        let n = line.split(' ').count();
        let first = line.split(' ').next().unwrap().as_bytes().to_vec();
        let m = most.entry(first).or_default();
        *m = (*m).max(n);
        let next = number.len() as u32;
        number.entry(line.as_bytes().to_vec()).or_insert(next);
    }
    let mut names = vec![Vec::new(); number.len()];
    for (k, n) in &number {
        names[*n as usize] = k.clone();
    }
    let text = std::fs::read(&args[2]).unwrap();
    let lines: Vec<&[u8]> = text.split(|b| *b == b'\n').collect();
    let began = std::time::Instant::now();
    let mut ways: Vec<HashMap<Vec<u8>, u32>> = vec![HashMap::new(); number.len()];
    let mut read = 0usize;
    const STEPS: usize = 16;
    'all: for step in 0..STEPS {
        for n in (step..lines.len()).step_by(STEPS) {
            let line = lines[n];
            if n % 64 == 0 && began.elapsed().as_secs() > 150 {
                break 'all;
            }
            read += line.len();
            let t = tokenize(line);
            let mut keys: Vec<Vec<u8>> = Vec::with_capacity(t.len());
            for i in 0..t.len() {
                let mut key = Vec::new();
                if t.kind[i] == kind::WORD {
                    plain(t.bytes(line, i), &mut key);
                }
                keys.push(key);
            }
            for s in 0..t.sentences.len().saturating_sub(1) {
                let (from, to) = (t.sentences[s] as usize, t.sentences[s + 1] as usize);
                let words = (from..to).filter(|&i| t.kind[i] == kind::WORD).count();
                let raised = (from..to).filter(|&i| t.kind[i] == kind::WORD && t.has(i, flag::CAP)).count();
                if words > 4 && raised * 2 > words {
                    continue;
                }
                for i in from..to {
                    let Some(&m) = most.get(&keys[i]) else { continue };
                    if keys[i].is_empty() || i > 0 && t.gap[i] == gap::NONE && t.kind[i - 1] == kind::POINT && t.point[i - 1] == 0x2D {
                        continue;
                    }
                    let mut unit = keys[i].clone();
                    let mut j = i;
                    let mut n = 1;
                    loop {
                        if let Some(&k) = number.get(&unit) {
                            let glued = j + 1 < to && t.gap[j + 1] == gap::NONE && t.kind[j + 1] == kind::POINT && t.point[j + 1] == 0x2D;
                            if !glued {
                                // only a capital the start of the sentence does not explain can tell
                                let mut way = Vec::new();
                                if t.has(i, flag::START) {
                                    way.push(b'^');
                                }
                                way.extend_from_slice(&line[t.start[i] as usize..t.end[j] as usize]);
                                *ways[k as usize].entry(way).or_default() += 1;
                            }
                        }
                        if n == m {
                            break;
                        }
                        // the next word, over a hyphen or a space
                        let mut next = j + 1;
                        if next + 1 < to && t.kind[next] == kind::POINT && t.point[next] == 0x2D && t.gap[next] == gap::NONE && t.gap[next + 1] == gap::NONE {
                            next += 1;
                        }
                        if next >= to || keys[next].is_empty() {
                            break;
                        }
                        unit.push(b' ');
                        unit.extend_from_slice(&keys[next]);
                        j = next;
                        n += 1;
                    }
                }
            }
        }
    }
    let mut out = std::io::BufWriter::new(std::fs::File::create(&args[1]).unwrap());
    let mut seen = 0;
    for (k, w) in ways.iter().enumerate() {
        let mut list: Vec<_> = w.iter().filter(|x| *x.1 > 1).collect();
        list.sort_by(|a, b| b.1.cmp(a.1).then(a.0.cmp(b.0)));
        seen += !list.is_empty() as usize;
        for (way, n) in list.iter().take(12) {
            writeln!(out, "{}\t{}\t{n}", String::from_utf8_lossy(&names[k]), String::from_utf8_lossy(way).replace(['\t', '\n'], " ")).unwrap();
        }
    }
    println!("{}: {} of {} MB in {} s; {seen} of {} units seen", args[2], read >> 20, text.len() >> 20, began.elapsed().as_secs(), number.len());
}
