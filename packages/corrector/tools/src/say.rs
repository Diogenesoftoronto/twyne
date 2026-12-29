//! Reading texts with the corrector, to look at what it says.
//!
//! say <text or file> [dialect]        every finding, in place
//! census <words> <text>... [--code=x] findings by note in so many words, with examples

use corrector::check;
use corrector::findings::*;
use corrector::sheet::*;
use std::collections::BTreeMap;

fn desk(pack: &[u8], dialect: u8) -> Desk<'_> {
    Desk::new(pack, dialect)
}

pub fn pack() -> Vec<u8> {
    std::fs::read(crate::pack::root().join("dist/english.pack")).unwrap()
}

fn show(text: &str, f: &Finding, desk: &Desk) -> String {
    let (from, to) = (f.from as usize, f.to as usize);
    let wide = std::env::args().find_map(|a| a.strip_prefix("--left=").map(|n| n.parse().unwrap())).unwrap_or(45);
    let left: String = text[..from].chars().rev().take(wide).collect::<Vec<_>>().into_iter().rev().collect();
    let right: String = text[to..].chars().take(35).collect();
    let mut line = Vec::new();
    fill(desk.notes.part(f.note, 3), &f.args, &mut line);
    let fixes: Vec<String> = f.fixes.iter().map(|x| if x.is_empty() { "~".into() } else { String::from_utf8_lossy(x).into_owned() }).collect();
    format!(
        "{}{} {left}[{}]{right} -> {} | {}",
        note::CODES[f.note],
        ["", "?", "", "!"][f.sure as usize],
        &text[from..to],
        fixes.join(" / "),
        String::from_utf8_lossy(&line)
    )
}

pub fn run(args: &[String]) {
    let pack = pack();
    let dialect = args.get(1).map_or(0, |d| d.parse().unwrap());
    let mut desk = desk(&pack, dialect);
    let text = std::fs::read_to_string(&args[0]).unwrap_or_else(|_| args[0].clone());
    for (n, line) in text.lines().filter(|l| !l.trim().is_empty()).enumerate() {
        let sheet = desk.read(line.as_bytes(), sort::PARAGRAPH, n as u32);
        let mut out = Vec::new();
        check::paragraph(&mut desk, &sheet, &mut out, &mut Vec::new());
        println!("{line}");
        for f in &out {
            println!("    {}", show(line, f, &desk));
        }
    }
}

/// The words of a line, each with its part of speech and how sure that is.
pub fn tags(args: &[String]) {
    let pack = pack();
    let mut desk = desk(&pack, 0);
    let sheet = desk.read(args[0].as_bytes(), sort::PARAGRAPH, 0);
    let words: Vec<String> = (0..sheet.len())
        .map(|i| format!("{}/{}:{}", String::from_utf8_lossy(sheet.bytes(i)), corrector::tags::NAMES[sheet.tag(i) as usize], sheet.r.sure[i]))
        .collect();
    println!("{}", words.join(" "));
}

pub fn census(args: &[String]) {
    let pack = pack();
    let most: usize = args[0].parse().unwrap();
    let wanted: Option<&str> = args.iter().find_map(|a| a.strip_prefix("--code="));
    let examples: usize = args.iter().find_map(|a| a.strip_prefix("--show=")).map_or(4, |n| n.parse().unwrap());
    let dialect: u8 = args.iter().find_map(|a| a.strip_prefix("--dialect=")).map_or(0, |n| n.parse().unwrap());
    let sure: u8 = args.iter().find_map(|a| a.strip_prefix("--sure=")).map_or(1, |n| n.parse().unwrap());
    let files: Vec<&String> = args[1..].iter().filter(|a| !a.starts_with("--")).collect();
    let results: Vec<_> = std::thread::scope(|s| {
        let hands: Vec<_> = files
            .iter()
            .map(|file| {
                let pack = &pack;
                s.spawn(move || {
                    let text = std::fs::read_to_string(file).unwrap();
                    let lines: Vec<&str> = text.lines().filter(|l| l.split_whitespace().count() > 12).collect();
                    let mut desk = desk(pack, dialect);
                    let (mut words, mut at, step) = (0, 0, (lines.len() / (most / 60).max(1)).max(1));
                    let mut found: Vec<(usize, u8, String, String)> = Vec::new();
                    let started = std::time::Instant::now();
                    while at < lines.len() && words < most && started.elapsed().as_secs() < 55 {
                        let line = lines[at];
                        at += step;
                        words += line.split_whitespace().count();
                        let sheet = desk.read(line.as_bytes(), sort::PARAGRAPH, 0);
                        let mut out = Vec::new();
                        check::paragraph(&mut desk, &sheet, &mut out, &mut Vec::new());
                        for f in &out {
                            if f.sure < sure {
                                continue;
                            }
                            let code = note::CODES[f.note];
                            if wanted.is_none_or(|w| w.split(',').any(|w| w == code)) {
                                found.push((f.note, f.sure, String::from_utf8_lossy(&f.group).into_owned(), show(line, f, &desk)));
                            }
                        }
                        if desk.words.len() > 200_000 {
                            desk.words = Default::default();
                        }
                    }
                    (words, started.elapsed().as_millis(), found)
                })
            })
            .collect();
        hands.into_iter().map(|h| h.join().unwrap()).collect()
    });
    let words: usize = results.iter().map(|r| r.0).sum();
    for (file, r) in files.iter().zip(&results) {
        println!("{file}: {} words in {} ms, {} findings", r.0, r.1, r.2.len());
    }
    let mut by: BTreeMap<usize, Vec<&(usize, u8, String, String)>> = BTreeMap::new();
    for f in results.iter().flat_map(|r| &r.2) {
        by.entry(f.0).or_default().push(f);
    }
    for (n, list) in by {
        let sure = list.iter().filter(|f| f.1 == 3).count();
        println!("\n## {}: {} ({:.2} in 1000 words, {sure} sure)", note::CODES[n], list.len(), list.len() as f64 * 1000.0 / words as f64);
        let mut groups: BTreeMap<&str, usize> = BTreeMap::new();
        for f in &list {
            *groups.entry(&f.2).or_default() += 1;
        }
        let mut top: Vec<_> = groups.into_iter().collect();
        top.sort_by_key(|g| std::cmp::Reverse(g.1));
        if top[0].1 > 1 {
            println!("   often: {}", top.iter().take(14).filter(|g| g.1 > 1).map(|g| format!("{} {}", g.0, g.1)).collect::<Vec<_>>().join(", "));
        }
        for i in 0..examples.min(list.len()) {
            println!("   {}", list[i * list.len() / examples.min(list.len())].3);
        }
    }
}

/// piece <file> [dialect] [paragraphs]: a whole piece, a paragraph to a line.
pub fn piece(args: &[String]) {
    let pack = pack();
    let mut desk = desk(&pack, args.get(1).map_or(0, |d| d.parse().unwrap()));
    let most = args.get(2).map_or(usize::MAX, |n| n.parse().unwrap());
    let text = std::fs::read_to_string(&args[0]).unwrap();
    let lines: Vec<&str> = text.lines().filter(|l| !l.trim().is_empty()).take(most).collect();
    let started = std::time::Instant::now();
    let digests: Vec<Vec<u8>> = lines
        .iter()
        .enumerate()
        .map(|(n, line)| {
            let sheet = desk.read(line.as_bytes(), sort::PARAGRAPH, n as u32);
            corrector::whole::digest(&desk, &sheet)
        })
        .collect();
    let read = started.elapsed().as_millis();
    let parts: Vec<_> = digests.iter().enumerate().map(|(n, d)| corrector::whole::Part { block: n as u32, bytes: d }).collect();
    let started = std::time::Instant::now();
    let mut out = Vec::new();
    let figures = corrector::whole::whole(&desk, &parts, &mut out);
    println!("{} paragraphs read in {read} ms, judged in {} ms from {} bytes\n{figures:?}", lines.len(), started.elapsed().as_millis(), digests.iter().map(|d| d.len()).sum::<usize>());
    let mut by: BTreeMap<(usize, String), Vec<&Finding>> = BTreeMap::new();
    for f in &out {
        by.entry((f.note, String::from_utf8_lossy(&f.group).into_owned())).or_default().push(f);
    }
    for (_, list) in by {
        println!("{} x {}", list.len(), show(lines[list[0].block as usize], list[0], &desk).chars().take(330).collect::<String>());
        if let Some(f) = list.get(1) {
            println!("      {}", show(lines[f.block as usize], f, &desk).chars().take(330).collect::<String>());
        }
    }
}

/// keys <file>: how far each sentence of a piece stands from the rest.
pub fn keys(args: &[String]) {
    let pack = pack();
    let mut desk = desk(&pack, 0);
    let text = std::fs::read_to_string(&args[0]).unwrap();
    for line in text.lines().filter(|l| !l.trim().is_empty()) {
        let sheet = desk.read(line.as_bytes(), sort::PARAGRAPH, 0);
        for s in 0..sheet.t.sentences.len() - 1 {
            let (from, to) = (sheet.t.sentences[s] as usize, sheet.t.sentences[s + 1] as usize);
            let (mut n, mut sum, mut square) = (0i64, 0i64, 0i64);
            for i in from..to {
                if corrector::style::carries(&desk, &sheet, i) && !sheet.is_name(i) && !sheet.speech(i) {
                    let x = desk.scales.of(corrector::scales::MANNER, &desk.words, sheet.r.row[i] as usize) as i64;
                    n += 1;
                    sum += x;
                    square += x * x;
                }
            }
            if n > 0 {
                println!("{n}\t{}\t{}\t{}", sum / n, square / n, String::from_utf8_lossy(sheet.slice(from, to)));
            }
        }
    }
}

fn put(out: &mut Vec<u8>, n: u32) {
    out.extend_from_slice(&n.to_le_bytes());
}

/// case <word> <sentence>: what the type case holds for it there.
pub fn case(args: &[String]) {
    let pack = pack();
    let mut request = Vec::new();
    let at = args[1].find(&args[0]).unwrap() as u32;
    for n in [0, 0, 0, at, 20, args[1].len() as u32] {
        put(&mut request, n);
    }
    request.extend_from_slice(args[1].as_bytes());
    let started = std::time::Instant::now();
    let out = corrector::api::words(&pack, &request);
    println!("{} us", started.elapsed().as_micros());
    println!("{}", String::from_utf8(out).unwrap().replace("},", "},\n"));
}

/// mark <file.jsonl> <out.jsonl> [dialect]: the findings for the "text" of each line.
pub fn mark(args: &[String]) {
    let pack = pack();
    let mut desk = desk(&pack, args.get(2).map_or(0, |d| d.parse().unwrap()));
    let text = std::fs::read_to_string(&args[0]).unwrap();
    let mut out = String::new();
    let started = std::time::Instant::now();
    for line in text.lines() {
        let line = json_text(line);
        let sheet = desk.read(line.as_bytes(), sort::PARAGRAPH, 0);
        let mut found = Vec::new();
        check::paragraph(&mut desk, &sheet, &mut found, &mut Vec::new());
        let list: Vec<String> = found
            .iter()
            .map(|f| {
                let mut json = Vec::new();
                write(f, &desk.notes, &mut json);
                String::from_utf8(json).unwrap()
            })
            .collect();
        out += &format!("[{}]\n", list.join(","));
    }
    std::fs::write(&args[1], out).unwrap();
    println!("{} ms", started.elapsed().as_millis());
}

/// The value of "text" in a line of JSON.
fn json_text(line: &str) -> String {
    let at = line.find("\"text\": \"").unwrap() + 9;
    let mut out = String::new();
    let mut chars = line[at..].chars();
    while let Some(c) = chars.next() {
        match c {
            '"' => break,
            '\\' => match chars.next().unwrap() {
                'n' => out.push('\n'),
                't' => out.push('\t'),
                'u' => {
                    let hex: String = chars.by_ref().take(4).collect();
                    out.push(char::from_u32(u32::from_str_radix(&hex, 16).unwrap()).unwrap_or('?'));
                }
                c => out.push(c),
            },
            c => out.push(c),
        }
    }
    out
}
