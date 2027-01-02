//! How often the speller's first guess is the word that was meant.
//!
//! typos <pairs.tsv>: `typed<TAB>meant<TAB>how often`, measured without a
//! sentence around the word.

use corrector::spell::*;
use corrector::vectors::ZERO;
use corrector::words::*;

pub fn run(args: &[String]) {
    let pack = std::fs::read(crate::pack::root().join("dist/english.pack")).unwrap();
    let book = Book::new(&pack);
    let gap = Gap::new(&pack);
    let hands = Hands::default();
    let text = std::fs::read_to_string(&args[0]).unwrap();
    let rows: Vec<(String, String, f64)> = text
        .lines()
        .map(|l| {
            let f: Vec<&str> = l.split('\t').collect();
            (f[0].to_string(), f[1].to_string(), f[2].parse().unwrap())
        })
        .collect();
    let started = std::time::Instant::now();
    let threads = 4;
    let parts: Vec<Vec<(usize, usize)>> = std::thread::scope(|s| {
        let runs: Vec<_> = (0..threads)
            .map(|n| {
                let (book, gap, hands, rows) = (&book, &gap, &hands, &rows);
                s.spawn(move || {
                    let mut words = Words::default();
                    let mut out = Vec::new();
                    for (i, (typed, meant, _)) in rows.iter().enumerate() {
                        if i % threads != n {
                            continue;
                        }
                        let list = guess(book, gap, hands, &mut words, typed.as_bytes(), None, &ZERO, 0, false, 5);
                        let at = list.iter().position(|g| g.text.eq_ignore_ascii_case(meant.as_bytes())).unwrap_or(9);
                        out.push((i, at));
                    }
                    out
                })
            })
            .collect();
        runs.into_iter().map(|r| r.join().unwrap()).collect()
    });
    let (mut first, mut five, mut n, mut wf, mut w5, mut wn) = (0, 0, 0, 0.0, 0.0, 0.0);
    let mut missed = Vec::new();
    for (i, at) in parts.into_iter().flatten() {
        let w = rows[i].2;
        n += 1;
        wn += w;
        if at == 0 {
            first += 1;
            wf += w;
        } else {
            missed.push((w as u64, i, at));
        }
        if at < 5 {
            five += 1;
            w5 += w;
        }
    }
    println!(
        "{n} misspellings: first guess right {:.1}% ({:.1}% by use), in five {:.1}% ({:.1}%); {:.2} ms each",
        first as f64 * 100.0 / n as f64,
        wf * 100.0 / wn,
        five as f64 * 100.0 / n as f64,
        w5 * 100.0 / wn,
        started.elapsed().as_secs_f64() * 1000.0 * threads as f64 / n as f64
    );
    missed.sort();
    missed.reverse();
    let mut words = Words::default();
    for (w, i, at) in missed.iter().take(args.get(1).map_or(0, |n| n.parse().unwrap())) {
        let list = guess(&book, &gap, &hands, &mut words, rows[*i].0.as_bytes(), None, &ZERO, 0, false, 5);
        let said: Vec<String> = list.iter().map(|g| format!("{}:{}", String::from_utf8_lossy(&g.text), g.score)).collect();
        println!("{w} {} > {} ({at}): {}", rows[*i].0, rows[*i].1, said.join(" "));
    }
}

/// tune <pairs.tsv>: walk the costs towards the best first guesses.
pub fn tune(args: &[String]) {
    let pack = std::fs::read(crate::pack::root().join("dist/english.pack")).unwrap();
    let book = Book::new(&pack);
    let gap = Gap::new(&pack);
    let text = std::fs::read_to_string(&args[0]).unwrap();
    let rows: Vec<(String, String, f64)> = text
        .lines()
        .map(|l| {
            let f: Vec<&str> = l.split('\t').collect();
            (f[0].to_string(), f[1].to_string(), f[2].parse::<f64>().unwrap().sqrt())
        })
        .collect();
    let measure = |c: Costs| -> f64 {
        let hands = Hands::new(c);
        let next = std::sync::atomic::AtomicUsize::new(0);
        let total: f64 = std::thread::scope(|s| {
            let runs: Vec<_> = (0..6)
                .map(|_| {
                    s.spawn(|| {
                        let mut words = Words::default();
                        let mut sum = 0.0;
                        loop {
                            let i = next.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                            // every other one, so that the rest can check it
                            if i * 2 >= rows.len() {
                                break sum;
                            }
                            let (typed, meant, w) = &rows[i * 2];
                            let list = guess(&book, &gap, &hands, &mut words, typed.as_bytes(), None, &ZERO, 0, false, 5);
                            if let Some(at) = list.iter().position(|g| g.text.eq_ignore_ascii_case(meant.as_bytes())) {
                                sum += w * if at == 0 { 1.0 } else { 0.25 };
                            }
                        }
                    })
                })
                .collect();
            runs.into_iter().map(|r| r.join().unwrap()).sum()
        });
        total / rows.iter().step_by(2).map(|r| r.2).sum::<f64>()
    };
    let mut best = COSTS;
    let mut top = measure(best);
    println!("{top:.4}");
    let started = std::time::Instant::now();
    let fields: [(&str, fn(&mut Costs) -> &mut i32, i32); 12] = [
        ("missing", |c| &mut c.missing, 4),
        ("usual_most", |c| &mut c.usual_most, 12),
        ("cost", |c| &mut c.cost, 1),
        ("extra", |c| &mut c.extra, 4),
        ("sound", |c| &mut c.sound, 3),
        ("change", |c| &mut c.change, 4),
        ("beside", |c| &mut c.beside, 4),
        ("swap", |c| &mut c.swap, 3),
        ("double", |c| &mut c.double, 2),
        ("first", |c| &mut c.first, 4),
        ("split", |c| &mut c.split, 4),
        ("apostrophe", |c| &mut c.apostrophe, 2),
    ];
    'all: for _ in 0..3 {
        let before = top;
        for (name, field, step) in fields {
            for way in [step, -step] {
                loop {
                    if started.elapsed().as_secs() > 100 {
                        break 'all;
                    }
                    let mut c = best;
                    *field(&mut c) += way;
                    if *field(&mut c) < 2 {
                        break;
                    }
                    let got = measure(c);
                    if got <= top + 0.0002 {
                        break;
                    }
                    (best, top) = (c, got);
                    println!("{top:.4} {name} {}", field(&mut c));
                }
            }
        }
        if top - before < 0.0005 {
            break;
        }
    }
    println!("{best:?}");
}
