//! cut <text> <lines> [every nth line, from]: the corrector on sentences cut short, cut open and shuffled.
//!
//! A writer's paragraph is unfinished most of the time. Nothing in it may stop the reading.

use corrector::check;
use corrector::sheet::*;
use std::collections::BTreeMap;
use std::sync::{Arc, Mutex};

pub fn run(args: &[String]) {
    let pack: &'static [u8] = Box::leak(crate::say::pack().into_boxed_slice());
    let text = std::fs::read_to_string(&args[0]).unwrap();
    let most: usize = args[1].parse().unwrap();
    let (step, first): (usize, usize) = (args.get(2).map_or(1, |n| n.parse().unwrap()), args.get(3).map_or(0, |n| n.parse().unwrap()));
    let seen: Arc<Mutex<BTreeMap<String, (usize, String)>>> = Arc::default();
    let now = Arc::new(Mutex::new(String::new()));
    let (s, n) = (seen.clone(), now.clone());
    std::panic::set_hook(Box::new(move |info| {
        let place = info.location().map_or(String::new(), |l| format!("{}:{}", l.file().rsplit('/').next().unwrap(), l.line()));
        let mut seen = s.lock().unwrap();
        let text = n.lock().unwrap().clone();
        let e = seen.entry(place).or_insert((0, text.clone()));
        e.0 += 1;
        if text.len() < e.1.len() {
            e.1 = text;
        }
    }));
    let mut read = 0usize;
    let mut desk = Desk::new(pack, 0);
    let mut seed = 7u32;
    let mut read_one = |desk: &mut Desk<'static>, text: &str| {
        *now.lock().unwrap() = text.to_string();
        read += 1;
        let done = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            let sheet = desk.read(text.as_bytes(), (read % 5) as u8, 0);
            let mut out = Vec::new();
            check::paragraph(desk, &sheet, &mut out, &mut Vec::new());
            let _ = corrector::whole::digest(desk, &sheet);
            for f in &out {
                assert!(f.from <= f.to && f.to as usize <= text.len() && text.is_char_boundary(f.from as usize) && text.is_char_boundary(f.to as usize), "a finding out of place");
                for x in &f.fixes {
                    assert!(std::str::from_utf8(x).is_ok(), "a fix that is no text");
                }
            }
        }));
        if done.is_err() {
            *desk = Desk::new(pack, 0);
        }
    };
    for line in text.lines().filter(|l| l.len() > 20 && l.len() < 400).skip(first).step_by(step).take(most) {
        let cuts: Vec<usize> = line.char_indices().filter(|(_, c)| *c == ' ').map(|(i, _)| i).collect();
        read_one(&mut desk, line);
        for &c in &cuts {
            read_one(&mut desk, &line[..c]);
            read_one(&mut desk, &line[c..]);
        }
        // words left out, and words in a new order
        let words: Vec<&str> = line.split(' ').collect();
        for _ in 0..4 {
            let mut next = || {
                seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
                (seed >> 8) as usize % words.len()
            };
            let (a, b) = (next(), next());
            let mut w = words.clone();
            w.swap(a, b);
            read_one(&mut desk, &w.join(" "));
            w.remove(a);
            read_one(&mut desk, &w.join(" "));
        }
    }
    let _ = std::panic::take_hook();
    println!("{read} readings, {} places where it stopped", seen.lock().unwrap().len());
    let places = seen.lock().unwrap().clone();
    for (place, (n, text)) in &places {
        println!("  {place} {n} times: {text:?}");
    }
}
