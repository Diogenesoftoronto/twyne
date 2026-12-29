//! One model of which word a place calls for, shared by every pair a slip apart.
//!
//! fit <folder> <seconds> [threads]
//!
//! How well a word suits a place is the product of two short rows of numbers: one
//! for the word, and one for the place, which is a sum over the words round it.
//! The rows are fitted so that where the texts use a word it beats each word it
//! could be a slip for. The lead of one over another is then how much likelier
//! the place is with the one than with the other.
//!
//! Reads `<folder>/{c4,wiki,gut}/uses.bin` and `rows.*`, `<folder>/words.txt` and
//! `<folder>/pairs.tsv` (typed, meant); writes `<folder>/kin.model`.

use corrector::confuse::PLACES;
use corrector::tags::COUNT;
use corrector::vectors::DIM;
use corrector::words::*;
use std::collections::HashMap;
use std::io::Write;

/// Numbers in a row, and in the wider row a place is worked out in first.
pub const D: usize = 48;
pub const WIDE: usize = 128;
pub const NEAR: usize = DIM + COUNT;
/// Inputs for a place: six neighbours, then the mean of the sentence.
pub const INPUTS: usize = PLACES * NEAR + DIM;
const USE: usize = 4 + PLACES * 4 + DIM;
const TEXTS: [&str; 3] = ["c4", "wiki", "gut"];

pub type Row = [f32; D];
pub type Broad = [f32; WIDE];

pub struct Uses {
    pub told: Vec<i8>,
    /// where each text's rows start
    first: [usize; 3],
    bytes: Vec<Vec<u8>>,
    /// for each word: (text, place in it), in an order that has nothing to do with the text's
    pub of: Vec<Vec<(u8, u32)>>,
}

impl Uses {
    pub fn load(folder: &str, words: usize) -> Self {
        let (mut told, mut first, mut bytes) = (Vec::new(), [0; 3], Vec::new());
        let mut of = vec![Vec::new(); words];
        for (t, name) in TEXTS.iter().enumerate() {
            let v = std::fs::read(format!("{folder}/{name}/rows.vector")).unwrap();
            let s = std::fs::read(format!("{folder}/{name}/rows.share")).unwrap();
            first[t] = told.len() / NEAR;
            for row in 0..v.len() / DIM {
                told.extend(v[row * DIM..row * DIM + DIM].iter().map(|b| *b as i8));
                told.extend(s[row * COUNT..row * COUNT + COUNT].iter().map(|b| *b as i8));
            }
            let u = std::fs::read(format!("{folder}/{name}/uses.bin")).unwrap();
            for k in 0..u.len() / USE {
                let w = u32::from_le_bytes(u[k * USE..k * USE + 4].try_into().unwrap());
                of[w as usize].push((t as u8, k as u32));
            }
            bytes.push(u);
        }
        for (w, list) in of.iter_mut().enumerate() {
            let mut d = Dice(w as u64 * 2654435761 + 7);
            for k in (1..list.len()).rev() {
                list.swap(k, d.next(k + 1));
            }
        }
        Uses { told, first, bytes, of }
    }
    /// The rows of the six neighbours of a use, and the mean of its sentence.
    pub fn place(&self, u: (u8, u32)) -> ([usize; PLACES], &[u8]) {
        let b = &self.bytes[u.0 as usize][u.1 as usize * USE..][..USE];
        let near = std::array::from_fn(|p| self.first[u.0 as usize] + u32::from_le_bytes(b[4 + p * 4..8 + p * 4].try_into().unwrap()) as usize);
        (near, &b[4 + PLACES * 4..])
    }
}

pub struct Dice(pub u64);
impl Dice {
    pub fn next(&mut self, n: usize) -> usize {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        ((self.0 >> 20) % n as u64) as usize
    }
}

pub struct Model {
    /// for each input, its broad row; what is added; and from the broad row to the narrow
    pub place: Vec<Broad>,
    pub base: Broad,
    pub fold: Vec<Row>,
    fold_moved: Vec<f32>,
    base_moved: f32,
    /// for each thing told about a word itself, its row; what the uses add to that; and how far ahead a word starts
    kind: Vec<Row>,
    own: Vec<Row>,
    pub start: Vec<f32>,
    /// how much each has moved
    place_moved: Vec<f32>,
    kind_moved: Vec<f32>,
    own_moved: Vec<f32>,
    /// what is told about each word itself: its vector and its tags
    pub self_told: Vec<i8>,
}

const PART: f32 = 1.0 / 127.0;

fn setting(name: &str, usual: f32) -> f32 {
    std::env::var(name).ok().and_then(|x| x.parse().ok()).unwrap_or(usual)
}

#[target_feature(enable = "avx2,fma")]
unsafe fn add(to: &mut Row, from: &Row, by: f32) {
    for k in 0..D {
        to[k] += from[k] * by;
    }
}

#[target_feature(enable = "avx2,fma")]
unsafe fn add_broad(to: &mut Broad, from: &Broad, by: f32) {
    for k in 0..WIDE {
        to[k] += from[k] * by;
    }
}

#[target_feature(enable = "avx2,fma")]
unsafe fn dot(a: &Row, b: &Row) -> f32 {
    let mut s = [0f32; 8];
    for k in 0..D / 8 {
        for j in 0..8 {
            s[j] += a[k * 8 + j] * b[k * 8 + j];
        }
    }
    s.iter().sum()
}

impl Model {
    fn new(words: usize, self_told: Vec<i8>) -> Self {
        let mut d = Dice(11);
        let mut some = |n: usize, by: f32| -> Vec<Row> { (0..n).map(|_| std::array::from_fn(|_| (d.next(2001) as f32 / 1000.0 - 1.0) * by)).collect() };
        let kind = some(NEAR, 0.1);
        let own = some(words, 0.02);
        let fold = some(WIDE, 0.12);
        let mut d = Dice(23);
        Model {
            place: (0..INPUTS).map(|_| std::array::from_fn(|_| (d.next(2001) as f32 / 1000.0 - 1.0) * 0.1)).collect(),
            base: [0.1; WIDE],
            fold,
            fold_moved: vec![1e-2; WIDE],
            base_moved: 1e-2,
            kind,
            own,
            start: vec![0.0; words],
            place_moved: vec![1e-2; INPUTS],
            kind_moved: vec![1e-2; NEAR],
            own_moved: vec![1e-2; words],
            self_told,
        }
    }
    /// The whole row of a word.
    #[target_feature(enable = "avx2,fma")]
    pub unsafe fn word(&self, w: usize) -> Row {
        let mut u = self.own[w];
        for k in 0..NEAR {
            let x = self.self_told[w * NEAR + k];
            if x != 0 {
                unsafe { add(&mut u, &self.kind[k], x as f32 * PART) };
            }
        }
        u
    }
    #[target_feature(enable = "avx2,fma")]
    pub unsafe fn at(&self, uses: &Uses, u: (u8, u32)) -> (Broad, Row) {
        let (near, mean) = uses.place(u);
        let mut z = self.base;
        for p in 0..PLACES {
            let told = &uses.told[near[p] * NEAR..near[p] * NEAR + NEAR];
            for k in 0..NEAR {
                if told[k] != 0 {
                    unsafe { add_broad(&mut z, &self.place[p * NEAR + k], told[k] as f32 * PART) };
                }
            }
        }
        for k in 0..DIM {
            unsafe { add_broad(&mut z, &self.place[PLACES * NEAR + k], mean[k] as i8 as f32 * PART) };
        }
        let mut h = [0f32; D];
        for k in 0..WIDE {
            if z[k] > 0.0 {
                unsafe { add(&mut h, &self.fold[k], z[k]) };
            } else {
                z[k] = 0.0;
            }
        }
        (z, h)
    }
}

/// Threads write to the model as they please; a lost step does no harm.
struct Shared(*mut Model);
unsafe impl Send for Shared {}
unsafe impl Sync for Shared {}

pub fn told_of(book: &Book, words: &[String]) -> Vec<i8> {
    let mut table = Words::default();
    let mut out = Vec::new();
    for w in words {
        let row = table.row_for(book, w.as_bytes());
        out.extend(table.vector(row).iter().map(|v| *v as i8));
        out.extend(table.share[row * COUNT..row * COUNT + COUNT].iter().map(|b| *b as i8));
    }
    out
}

pub fn lists(folder: &str) -> (Vec<String>, Vec<(u32, u32)>) {
    let words: Vec<String> = std::fs::read_to_string(format!("{folder}/words.txt")).unwrap().lines().map(str::to_string).collect();
    let number: HashMap<&str, u32> = words.iter().enumerate().map(|(n, w)| (w.as_str(), n as u32)).collect();
    let text = std::fs::read_to_string(format!("{folder}/pairs.tsv")).unwrap();
    let pairs = text.lines().map(|l| { let mut f = l.split('\t'); (number[f.next().unwrap()], number[f.next().unwrap()]) }).collect();
    (words, pairs)
}

/// How many of a word's uses are kept back.
pub fn kept_back(uses: usize) -> usize {
    (uses / 6).max(uses.min(1))
}

pub fn run(args: &[String]) {
    let (folder, seconds) = (&args[0], args[1].parse::<f32>().unwrap());
    let threads: u64 = args.get(2).map_or(3, |n| n.parse().unwrap());
    let pack = crate::say::pack();
    let book = Book::new(&pack);
    let (words, pairs) = lists(folder);
    let uses = Uses::load(folder, words.len());
    let mut model = Model::new(words.len(), told_of(&book, &words));
    let mut others: Vec<Vec<u32>> = vec![Vec::new(); words.len()];
    let enough = |w: u32| uses.of[w as usize].len() >= 9;
    for &(a, b) in &pairs {
        if enough(a) && enough(b) {
            others[a as usize].push(b);
            others[b as usize].push(a);
        }
    }
    let live: Vec<u32> = (0..words.len() as u32).filter(|w| !others[*w as usize].is_empty()).collect();
    println!("{} words, {} pairs, {} uses", live.len(), others.iter().map(Vec::len).sum::<usize>() / 2, uses.of.iter().map(Vec::len).sum::<usize>());
    let began = std::time::Instant::now();
    let shared = Shared(&mut model);
    let done: usize = std::thread::scope(|s| {
        let hands: Vec<_> = (0..threads)
            .map(|part| {
                let (shared, uses, others, live) = (&shared, &uses, &others, &live);
                s.spawn(move || unsafe { learn(shared, uses, others, live, part, began, seconds) })
            })
            .collect();
        hands.into_iter().map(|h| h.join().unwrap()).sum()
    });
    let (mut sum, mut count) = (0f64, 0f64);
    for &w in live.iter().step_by(3) {
        let list = &uses.of[w as usize];
        let mine = unsafe { model.word(w as usize) };
        for &u in &list[..kept_back(list.len()).min(12)] {
            let (_, h) = unsafe { model.at(&uses, u) };
            for &o in &others[w as usize] {
                let theirs = unsafe { model.word(o as usize) };
                let lead = unsafe { dot(&mine, &h) - dot(&theirs, &h) } + model.start[w as usize] - model.start[o as usize];
                sum += (1.0 + (-lead.clamp(-30.0, 30.0)).exp()).ln() as f64;
                count += 1.0;
            }
        }
    }
    println!("{} {done} uses learnt from in {:.0} s; loss on others {:.4}", std::env::var("NAME").unwrap_or_default(), began.elapsed().as_secs_f32(), sum / count);
    save(&std::env::var("OUT").unwrap_or(folder.to_string()), &model, words.len());
}

#[target_feature(enable = "avx2,fma")]
unsafe fn learn(shared: &Shared, uses: &Uses, others: &[Vec<u32>], live: &[u32], part: u64, began: std::time::Instant, seconds: f32) -> usize {
    let m = unsafe { &mut *shared.0 };
    let mut d = Dice(part * 7919 + 12345);
    let (own_step, kind_step, place_step, pull) = (setting("OWN", 0.2), setting("KIND", 0.1), setting("PLACE", 0.04), setting("PULL", 0.02));
    let fold_step = setting("FOLD", 0.05);
    let (mut n, mut loss, mut speed, mut told_at) = (0usize, 0.7f32, 1.0f32, 0.0);
    loop {
        if n % 256 == 0 {
            let t = began.elapsed().as_secs_f32();
            if t > seconds {
                break;
            }
            speed = (1.0 - t / seconds).max(0.02);
            if part == 0 && t > told_at {
                println!("  {t:.0} s: {n} uses, loss {loss:.4}");
                told_at += seconds / 6.0;
            }
        }
        n += 1;
        let w = live[d.next(live.len())] as usize;
        let list = &uses.of[w];
        let back = kept_back(list.len());
        let u = list[back + d.next(list.len() - back)];
        unsafe {
            let (z, h) = m.at(uses, u);
            let mine = m.word(w);
            let mut turn = [0f32; D];
            let mut all = 0f32;
            let mut told = [0f32; NEAR];
            for &o in &others[w] {
                let o = o as usize;
                let theirs = m.word(o);
                let mut apart = mine;
                add(&mut apart, &theirs, -1.0);
                let lead = dot(&apart, &h) + m.start[w] - m.start[o];
                let g = 1.0 / (1.0 + lead.clamp(-30.0, 30.0).exp());
                loss += (-(1.0 - g).max(1e-9).ln() - loss) * 1e-4;
                if g < 1e-3 {
                    continue;
                }
                add(&mut turn, &apart, g);
                all += g;
                // the other word: less of this place
                m.own_moved[o] += g * g;
                let step = own_step * speed / m.own_moved[o].sqrt();
                add(&mut m.own[o], &h, -g * step);
                let slack = 1.0 - pull * step;
                for x in &mut m.own[o] {
                    *x *= slack;
                }
                m.start[o] -= g * step;
                for k in 0..NEAR {
                    told[k] += g * (m.self_told[w * NEAR + k] as f32 - m.self_told[o * NEAR + k] as f32) * PART;
                }
            }
            if all == 0.0 {
                continue;
            }
            m.own_moved[w] += all * all;
            let step = own_step * speed / m.own_moved[w].sqrt();
            add(&mut m.own[w], &h, all * step);
            let slack = 1.0 - pull * step;
            for x in &mut m.own[w] {
                *x *= slack;
            }
            m.start[w] += all * step;
            for k in 0..NEAR {
                if told[k] != 0.0 {
                    m.kind_moved[k] += told[k] * told[k];
                    let by = told[k] * kind_step * speed / m.kind_moved[k].sqrt();
                    add(&mut m.kind[k], &h, by);
                }
            }
            // back through the fold and the bend
            let mut back_to = [0f32; WIDE];
            let turn_size = dot(&turn, &turn);
            let mut size = 0f32;
            for k in 0..WIDE {
                if z[k] > 0.0 {
                    back_to[k] = dot(&m.fold[k], &turn);
                    size += back_to[k] * back_to[k];
                    m.fold_moved[k] += z[k] * z[k] * turn_size / D as f32;
                    add(&mut m.fold[k], &turn, z[k] * fold_step * speed / m.fold_moved[k].sqrt());
                }
            }
            let turn = back_to;
            let size = size * D as f32 / WIDE as f32;
            m.base_moved += size / D as f32;
            let by = place_step * speed / m.base_moved.sqrt();
            for k in 0..WIDE {
                m.base[k] += turn[k] * by;
            }
            let (near, mean) = uses.place(u);
            for p in 0..PLACES {
                let row = &uses.told[near[p] * NEAR..near[p] * NEAR + NEAR];
                for k in 0..NEAR {
                    if row[k] != 0 {
                        let x = row[k] as f32 * PART;
                        let at = p * NEAR + k;
                        m.place_moved[at] += x * x * size / D as f32;
                        add_broad(&mut m.place[at], &turn, x * place_step * speed / m.place_moved[at].sqrt());
                    }
                }
            }
            for k in 0..DIM {
                let x = mean[k] as i8 as f32 * PART;
                let at = PLACES * NEAR + k;
                m.place_moved[at] += x * x * size / D as f32;
                add_broad(&mut m.place[at], &turn, x * place_step * speed / m.place_moved[at].sqrt());
            }
        }
    }
    n
}

fn save(folder: &str, m: &Model, words: usize) {
    let mut out = std::io::BufWriter::new(std::fs::File::create(format!("{folder}/kin.model")).unwrap());
    let mut put = |x: f32| out.write_all(&x.to_le_bytes()).unwrap();
    put(D as f32);
    put(words as f32);
    put(WIDE as f32);
    for r in &m.place {
        r.iter().for_each(|x| put(*x));
    }
    m.base.iter().for_each(|x| put(*x));
    for r in &m.fold {
        r.iter().for_each(|x| put(*x));
    }
    for w in 0..words {
        unsafe { m.word(w) }.iter().for_each(|x| put(*x));
        put(m.start[w]);
    }
}
