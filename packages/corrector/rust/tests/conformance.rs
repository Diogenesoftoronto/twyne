//! The sentences of `conformance/cases.txt`, which both versions are held to.

use corrector::check;
use corrector::findings::*;
use corrector::sheet::*;
use std::path::Path;

struct Case {
    line: usize,
    dialect: u8,
    code: String,
    text: String,
    from: usize,
    to: usize,
    fix: Option<String>,
}

fn cases(source: &str) -> Vec<Case> {
    let mut out = Vec::new();
    for (n, line) in source.lines().enumerate() {
        if line.trim().is_empty() || line.starts_with('#') {
            continue;
        }
        let parts: Vec<&str> = line.split(" | ").collect();
        let (dialect, code) = match parts[0].split_once(' ') {
            Some((d, code)) => (["us", "gb", "ca", "au"].iter().position(|x| *x == d).unwrap() as u8, code),
            None => (0, parts[0]),
        };
        let text = parts.get(1).copied().unwrap_or_default();
        let text = text.strip_suffix(" |").unwrap_or(text);
        let (from, to) = match (text.find('['), text.find(']')) {
            (Some(a), Some(b)) if code != "ok" => (a, b - 1),
            _ => (0, 0),
        };
        let fix = parts.get(2).map(|f| f.trim()).filter(|f| !f.is_empty()).map(|f| if f == "~" { String::new() } else { f.to_string() });
        let text = if code == "ok" { text.to_string() } else { text.replacen('[', "", 1).replacen(']', "", 1) };
        out.push(Case { line: n + 1, dialect, code: code.trim().to_string(), text, from, to, fix });
    }
    out
}

#[test]
fn every_case_is_read_as_it_should_be() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("..");
    let pack = std::fs::read(root.join("dist/english.pack")).expect("dist/english.pack: build it with tools first");
    let source = std::fs::read_to_string(root.join("conformance/cases.txt")).unwrap();
    let mut wrong = Vec::new();
    let all = cases(&source);
    for dialect in 0..4 {
        let mut desk = Desk::new(&pack, dialect);
        for case in all.iter().filter(|c| c.dialect == dialect) {
            let sheet = desk.read(case.text.as_bytes(), sort::PARAGRAPH, 0);
            let mut found = Vec::new();
            check::paragraph(&mut desk, &sheet, &mut found, &mut Vec::new());
            let told: Vec<String> = found
                .iter()
                .map(|f| {
                    let fix = f.fixes.first().map(|x| String::from_utf8_lossy(x).into_owned()).unwrap_or_default();
                    format!("{} [{}] {}", note::CODES[f.note], &case.text[f.from as usize..f.to as usize], fix)
                })
                .collect();
            let right = if case.code == "ok" {
                found.iter().all(|f| desk.notes.pass(f.note) > pass::POINTS)
            } else {
                found.iter().any(|f| {
                    note::CODES[f.note] == case.code
                        && f.from as usize == case.from
                        && f.to as usize == case.to
                        && case.fix.as_ref().is_none_or(|fix| f.fixes.first().is_some_and(|x| x == fix.as_bytes()))
                })
            };
            if !right {
                wrong.push(format!("line {}: {} | {}\n        {}", case.line, case.code, case.text, told.join("; ")));
            }
        }
    }
    assert!(wrong.is_empty(), "{} of {} cases:\n{}", wrong.len(), all.len(), wrong.join("\n"));
}
