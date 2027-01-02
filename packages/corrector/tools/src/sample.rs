//! Paragraphs from the texts with the engine's own words marked off, for
//! labelling. Two lines each: the paragraph, then `start:end:kind:gap:flags`
//! for every token with `|` before the first of a sentence.

use corrector::tokens::tokenize;
use std::io::Write;

/// sample <out> <words> <seed> <text>
pub fn run(args: &[String]) {
    let want: usize = args[1].parse().unwrap();
    let seed: u64 = args[2].parse().unwrap();
    let text = std::fs::read(&args[3]).unwrap();
    let average = 110; // bytes for each word we keep looking for, spread over the text
    let every = (text.len() / (want * average / 18)).max(1) as u64;
    let mut out = std::io::BufWriter::new(std::fs::File::create(&args[0]).unwrap());
    let mut got = 0;
    let mut state = seed;
    for line in text.split(|b| *b == b'\n') {
        state = state.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        if (state >> 33) % every != 0 || line.is_empty() {
            continue;
        }
        let t = tokenize(line);
        out.write_all(line).unwrap();
        out.write_all(b"\n").unwrap();
        let mut s = 0;
        for i in 0..t.len() {
            if s < t.sentences.len() && t.sentences[s] as usize == i {
                write!(out, "|").unwrap();
                s += 1;
            }
            write!(out, "{}:{}:{}:{}:{} ", t.start[i], t.end[i], t.kind[i], t.gap[i], t.flags[i]).unwrap();
        }
        out.write_all(b"\n").unwrap();
        got += t.len();
        if got >= want {
            break;
        }
    }
    eprintln!("{got} tokens, one paragraph in {every}");
}
