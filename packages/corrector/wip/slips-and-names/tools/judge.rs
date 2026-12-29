//! judge <folder> <missed.tsv>   what the shared model catches on uses it never saw, and what it marks wrongly
//!
//! A bar is where the odds that the word is a slip pass a limit: how common each
//! word is, how easily the hand makes that slip, and the lead the place gives.

use crate::fit::*;
use corrector::tags::COUNT;
use corrector::vectors::DIM;
use std::collections::HashMap;

pub struct Fitted {
    pub place: Vec<Broad>,
    pub base: Broad,
    pub fold: Vec<Row>,
    pub word: Vec<Row>,
    pub start: Vec<f32>,
}

pub fn load(folder: &str) -> Fitted {
    let b = std::fs::read(format!("{folder}/kin.model")).unwrap();
    let mut at = 0;
    let mut get = || { at += 4; f32::from_le_bytes(b[at - 4..at].try_into().unwrap()) };
    assert!(get() as usize == D);
    let words = get() as usize;
    assert!(get() as usize == WIDE);
    let place = (0..INPUTS).map(|_| std::array::from_fn(|_| get())).collect();
    let base = std::array::from_fn(|_| get());
    let fold = (0..WIDE).map(|_| std::array::from_fn(|_| get())).collect();
    let (mut word, mut start) = (Vec::new(), Vec::new());
    for _ in 0..words {
        word.push(std::array::from_fn(|_| get()));
        start.push(get());
    }
    Fitted { place, base, fold, word, start }
}

impl Fitted {
    pub fn at(&self, uses: &Uses, u: (u8, u32)) -> Row {
        let (near, mean) = uses.place(u);
        let mut z = self.base;
        for p in 0..near.len() {
            for k in 0..NEAR {
                let x = uses.told[near[p] * NEAR + k];
                if x != 0 {
                    let r = &self.place[p * NEAR + k];
                    for d in 0..WIDE { z[d] += r[d] * x as f32 / 127.0; }
                }
            }
        }
        for k in 0..DIM {
            let r = &self.place[near.len() * NEAR + k];
            for d in 0..WIDE { z[d] += r[d] * mean[k] as i8 as f32 / 127.0; }
        }
        let mut h = [0f32; D];
        for k in 0..WIDE {
            if z[k] > 0.0 {
                for d in 0..D { h[d] += self.fold[k][d] * z[k]; }
            }
        }
        h
    }
    pub fn lead(&self, h: &Row, from: usize, to: usize) -> f32 {
        let mut s = self.start[to] - self.start[from];
        for d in 0..D { s += h[d] * (self.word[to][d] - self.word[from][d]); }
        s
    }
}

/// How far ahead the other word must be for even odds.
pub fn even(often: i32, other: i32, cost: i32) -> f32 {
    0.0693 * (often - other) as f32 + 7.82 + 0.166 * cost as f32
}

pub fn run(args: &[String]) {
    let _ = COUNT;
    let folder = &args[0];
    let (words, pairs) = lists(folder);
    let uses = Uses::load(folder, words.len());
    let m = load(folder);
    let missed: HashMap<(String, String), f32> = std::fs::read_to_string(&args[1]).unwrap().lines().map(|l| { let f: Vec<&str> = l.split('\t').collect(); ((f[0].to_string(), f[1].to_string()), f[2].parse().unwrap()) }).collect();
    let lines: Vec<Vec<String>> = std::fs::read_to_string(format!("{folder}/pairs.tsv")).unwrap().lines().map(|l| l.split('\t').map(str::to_string).collect()).collect();
    let most = 400;
    // what each held-back use looks like, worked out once
    let places: Vec<Vec<(u8, Row)>> = std::thread::scope(|s| {
        let hands: Vec<_> = (0..3).map(|part| { let (uses, m) = (&uses, &m); s.spawn(move || {
            (part..uses.of.len()).step_by(3).map(|w| { let l = &uses.of[w]; l[..kept_back(l.len()).min(most)].iter().map(|&u| (u.0, m.at(uses, u))).collect::<Vec<_>>() }).collect::<Vec<_>>()
        }) }).collect();
        let mut parts: Vec<_> = hands.into_iter().map(|h| h.join().unwrap().into_iter()).collect();
        (0..uses.of.len()).map(|w| parts[w % 3].next().unwrap()).collect()
    });
    const LIMITS: [f32; 7] = [-6.0, -5.0, -4.0, -3.0, -2.0, -1.0, 0.0];
    let mut caught = [0f32; 7];
    let mut total = 0f32;
    let mut wrong = vec![[0f32; 7]; words.len()];
    let mut order: Vec<(f32, String)> = Vec::new();
    // is a lead what it says it is? among uses with a lead near x, how many are of the other word
    let mut near_lead: HashMap<i32, (f32, f32)> = HashMap::new();
    let mut inside = 0;
    for (n, &(a, b)) in pairs.iter().enumerate() {
        let (a, b) = (a as usize, b as usize);
        let f = &lines[n];
        let (fa, fb, cost): (i32, i32, i32) = (f[3].parse().unwrap(), f[4].parse().unwrap(), f[2].parse().unwrap());
        if uses.of[a].len() < 9 || uses.of[b].len() < 9 { continue; }
        inside += 1;
        let bar = even(fa, fb, cost);
        let right: Vec<f32> = places[a].iter().filter(|p| p.0 > 0).map(|p| m.lead(&p.1, a, b)).collect();
        let slip: Vec<f32> = places[b].iter().map(|p| m.lead(&p.1, a, b)).collect();
        for x in &right { near_lead.entry(x.floor() as i32).or_default().0 += 1.0 / right.len() as f32; }
        for x in &slip { near_lead.entry(x.floor() as i32).or_default().1 += 1.0 / slip.len() as f32; }
        let weight = missed.get(&(words[a].clone(), words[b].clone())).copied().unwrap_or(0.0);
        for (k, l) in LIMITS.iter().enumerate() {
            let hit = slip.iter().filter(|x| **x > bar + l).count() as f32 / slip.len() as f32;
            caught[k] += hit * weight;
            let bad = right.iter().filter(|x| **x > bar + l).count() as f32 / right.len().max(1) as f32;
            wrong[a][k] = (wrong[a][k] + bad).min(1.0);
            if k == 2 && weight > 0.0 { order.push((weight, format!("{}>{} {:.0}%", words[a], words[b], hit * 100.0))); }
        }
        total += weight;
    }
    println!("{inside} pairs; {total} missed sentences are of one of them");
    for (k, l) in LIMITS.iter().enumerate() {
        let mut each = 0f32;
        for (w, x) in wrong.iter().enumerate() { let f: f32 = often(&lines, &words[w], w, &pairs); each += x[k] * f; }
        println!("odds e^{l}: caught {:.1}% ({:.0} sentences), wrong marks in 1000 words {:.3}", 100.0 * caught[k] / total, caught[k], each * 1000.0);
    }
    let mut keys: Vec<_> = near_lead.into_iter().collect();
    keys.sort_by_key(|k| k.0);
    println!("lead: measured odds (log)  {}", keys.iter().filter(|k| k.1.0 > 0.0 && k.1.1 > 0.0 && k.0 % 2 == 0).map(|(k, (r, s))| format!("{k}: {:.1}", (s / r).ln())).collect::<Vec<_>>().join("  "));
    order.sort_by(|a, b| b.0.total_cmp(&a.0));
    println!("{}", order.iter().take(150).map(|o| o.1.clone()).collect::<Vec<_>>().join(", "));
}

fn often(lines: &[Vec<String>], _word: &str, w: usize, pairs: &[(u32, u32)]) -> f32 {
    // the share of all words; worked out from the first pair that has it
    thread_local!(static SHARE: std::cell::RefCell<HashMap<u32, f32>> = Default::default());
    SHARE.with(|s| {
        let mut s = s.borrow_mut();
        if s.is_empty() {
            for (n, p) in pairs.iter().enumerate() { s.entry(p.0).or_insert_with(|| 2f32.powf(lines[n][3].parse::<f32>().unwrap() / 10.0) / 247e6); }
        }
        s.get(&(w as u32)).copied().unwrap_or(0.0)
    })
}
