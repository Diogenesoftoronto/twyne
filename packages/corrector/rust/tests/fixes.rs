//! What the fixes of the style pass and of the whole piece do to a text: each may
//! take out the words its note is about, and no other. Then what those notes must
//! see, and what they must leave alone.
//!
//! `CORRECTOR_TEXT=file` reads a longer text too, a paragraph on each line.

use corrector::check;
use corrector::findings::*;
use corrector::sheet::*;
use corrector::whole::*;
use std::path::{Path, PathBuf};

const DIALECTS: [&str; 4] = ["us", "gb", "ca", "au"];

fn root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("..")
}

fn pack() -> Vec<u8> {
    std::fs::read(root().join("dist/english.pack")).expect("dist/english.pack: build it with tools first")
}

fn read(name: &str) -> String {
    std::fs::read_to_string(root().join("conformance").join(name)).unwrap()
}

/// Its words in small letters, without marks and spaces.
fn words(text: &str) -> Vec<String> {
    text.to_lowercase().split(|c: char| !c.is_alphanumeric() && c != '\'' && c != '’').filter(|w| w.contains(char::is_alphanumeric)).map(str::to_string).collect()
}

/// The words of `a` that `b` does not have.
fn without(a: &[String], b: &[String]) -> Vec<String> {
    let mut left = b.to_vec();
    let mut out = Vec::new();
    for w in a {
        match left.iter().position(|x| x == w) {
            Some(i) => _ = left.remove(i),
            None => out.push(w.clone()),
        }
    }
    out
}

/// The text with the fix put in as the app does it: a fix that only takes words
/// out takes one space with them.
fn put(text: &str, f: &Finding, fix: &str) -> String {
    let (mut from, mut to) = (f.from as usize, f.to as usize);
    if fix.is_empty() {
        let (before, after) = (text[..from].chars().next_back(), text[to..].chars().next());
        if after.is_some_and(char::is_whitespace) && before.is_none_or(|c| c.is_whitespace() || "“‘\"'([".contains(c)) {
            to += after.unwrap().len_utf8();
        } else if before.is_some_and(char::is_whitespace) {
            from -= before.unwrap().len_utf8();
        }
    }
    format!("{}{fix}{}", &text[..from], &text[to..])
}

/// What is wrong with a fix, if anything is.
fn fault(text: &str, f: &Finding, fix: &str) -> Option<String> {
    let was = words(&text[f.from as usize..f.to as usize]);
    let is = words(fix);
    let (mut gone, mut come) = (without(&was, &is), without(&is, &was));
    let mut drop = |list: &str| {
        for side in [&mut gone, &mut come] {
            side.retain(|w| !list.split(' ').any(|x| x == w));
        }
    };
    let letters = |text: &str| text.to_lowercase().replace(['-', ' '], "");
    let right = match f.note {
        // one hedge, and an article that has to follow suit
        note::HEDGES => {
            drop("a an");
            come.is_empty() && gone.len() <= 1 && gone.iter().all(|w| "perhaps maybe possibly probably presumably seemingly apparently somewhat rather fairly arguably supposedly".split(' ').any(|x| x == w))
        }
        note::THERE_IS => {
            drop("there is are was were that which who some");
            gone.is_empty() && come.is_empty()
        }
        note::LONG => {
            drop("and");
            gone.is_empty() && come.is_empty()
        }
        // the verb changes its form, and a pronoun its case
        note::PASSIVE => {
            drop("is are am was were be been being by have has had i he she we they me him her us them");
            gone.len() == 1 && come.len() == 1 || gone.is_empty() && come.is_empty()
        }
        note::ECHO => gone.len() <= 1 && !come.is_empty(),
        note::OTHER_SPELLING | note::MIXED_SPELLING | note::DIGITS | note::NEAR_NAME => gone.len() == 1 && come.len() == 1,
        note::MIXED_HYPHEN | note::MIXED_CAPITAL => letters(&text[f.from as usize..f.to as usize]) == letters(fix),
        note::MIXED_QUOTES | note::MIXED_DASH | note::EXCLAIMS => was.is_empty() && is.is_empty(),
        _ => return Some("a fix of a note that this test does not know".into()),
    };
    let after = put(text, f, fix);
    let count = |text: &str| [",,", " ,", ", .", ",.", "  "].iter().map(|p| text.matches(p).count()).sum::<usize>();
    if !right {
        Some(format!("takes {gone:?} and gives {come:?}"))
    } else if count(&after) > count(text) {
        Some("leaves marks or spaces that belong to nothing".into())
    } else {
        None
    }
}

/// Every fix of these findings that takes too much, or leaves something behind.
fn faults(texts: &[&str], found: &[Finding], out: &mut Vec<String>) {
    for f in found {
        let text = texts[f.block as usize];
        for fix in &f.fixes {
            let fix = String::from_utf8(fix.clone()).unwrap();
            if let Some(why) = fault(text, f, &fix) {
                let code = note::CODES[f.note];
                out.push(format!("{code} [{}] -> “{fix}” {why}\n    {text}\n    {}", &text[f.from as usize..f.to as usize], put(text, f, &fix)));
            }
        }
    }
}

/// A piece read by the style pass alone, then judged as a whole.
fn judged(desk: &mut Desk, texts: &[&str], sorts: &[u8]) -> (Vec<Finding>, Vec<Finding>, Figures) {
    let mut own = Vec::new();
    let mut digests = Vec::new();
    for (i, text) in texts.iter().enumerate() {
        let sheet = desk.read(text.as_bytes(), sorts.get(i).copied().unwrap_or(sort::PARAGRAPH), i as u32);
        let first = own.len();
        corrector::style::run(desk, &sheet, &mut own);
        own[first..].iter_mut().for_each(|f| f.block = i as u32);
        digests.push(digest(desk, &sheet));
    }
    let parts: Vec<Part> = digests.iter().enumerate().map(|(i, bytes)| Part { block: i as u32, bytes }).collect();
    let mut found = Vec::new();
    let figures = whole(desk, &parts, &mut found);
    (own, found, figures)
}

#[test]
fn a_fix_takes_out_only_what_its_note_is_about() {
    let pack = pack();
    let mut pieces: Vec<Vec<String>> = Vec::new();
    for line in read("cases.txt").lines().filter(|l| !l.starts_with('#')) {
        if let Some(text) = line.split(" | ").nth(1) {
            pieces.push(vec![text.trim_end_matches(" |").replace(['[', ']'], "")]);
        }
    }
    for piece in read("passages.txt").split("\n\n") {
        pieces.push(piece.lines().filter(|l| !l.trim().is_empty() && !l.starts_with('#')).map(str::to_string).collect());
    }
    if let Ok(file) = std::env::var("CORRECTOR_TEXT") {
        let text = std::fs::read_to_string(&file).unwrap();
        let lines: Vec<String> = text.lines().filter(|l| !l.trim().is_empty()).map(str::to_string).collect();
        pieces.extend(lines.chunks(60).map(<[String]>::to_vec));
    }
    let mut wrong = Vec::new();
    let mut fixes = 0;
    for dialect in 0..4 {
        let mut desk = Desk::new(&pack, dialect);
        for piece in &pieces {
            let texts: Vec<&str> = piece.iter().map(String::as_str).collect();
            let (own, found, _) = judged(&mut desk, &texts, &[]);
            faults(&texts, &own, &mut wrong);
            faults(&texts, &found, &mut wrong);
            fixes += own.iter().chain(&found).map(|f| f.fixes.len()).sum::<usize>();
        }
    }
    assert!(fixes > 200, "only {fixes} fixes were tried");
    assert!(wrong.is_empty(), "{} of {fixes} fixes:\n{}", wrong.len(), wrong.iter().take(40).cloned().collect::<Vec<_>>().join("\n"));
}

/// In `cases.txt`, `# not hedges` says that the lines below it, down to the next
/// line that opens with #, get no such note.
#[test]
fn what_style_must_leave_alone() {
    let pack = pack();
    let source = read("cases.txt");
    let mut desks: Vec<Desk> = (0..4).map(|d| Desk::new(&pack, d)).collect();
    let (mut code, mut tried, mut wrong) = ("", 0, Vec::new());
    for line in source.lines() {
        if let Some(rest) = line.strip_prefix('#') {
            code = rest.strip_prefix(" not ").map_or("", str::trim);
            assert!(code.is_empty() || note::CODES.contains(&code), "no such note: {code}");
            continue;
        }
        let Some((left, text)) = line.split_once(" | ") else { continue };
        if code.is_empty() {
            continue;
        }
        let dialect = left.split(' ').next().and_then(|d| DIALECTS.iter().position(|x| *x == d)).unwrap_or(0);
        let desk = &mut desks[dialect];
        let sheet = desk.read(text.as_bytes(), sort::PARAGRAPH, 0);
        let mut found = Vec::new();
        check::paragraph(desk, &sheet, &mut found, &mut Vec::new());
        tried += 1;
        for f in found.iter().filter(|f| note::CODES[f.note] == code) {
            wrong.push(format!("{code} [{}] in: {text}", &text[f.from as usize..f.to as usize]));
        }
    }
    assert!(tried > 20, "only {tried} lines were read");
    assert!(wrong.is_empty(), "{} of {tried}:\n{}", wrong.len(), wrong.join("\n"));
}

/// What the whole piece is told, as `code [the words] fix`. A line that opens
/// with # is a heading.
fn told(dialect: u8, lines: &[&str]) -> Vec<String> {
    let pack = pack();
    let mut desk = Desk::new(&pack, dialect);
    let sorts: Vec<u8> = lines.iter().map(|l| if l.starts_with("# ") { sort::HEADING } else { sort::PARAGRAPH }).collect();
    let texts: Vec<&str> = lines.iter().map(|l| l.trim_start_matches("# ")).collect();
    let (_, found, _) = judged(&mut desk, &texts, &sorts);
    let mut wrong = Vec::new();
    faults(&texts, &found, &mut wrong);
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
    found
        .iter()
        .map(|f| format!("{} [{}] {}", note::CODES[f.note], &texts[f.block as usize][f.from as usize..f.to as usize], f.fixes.first().map_or(String::new(), |x| String::from_utf8(x.clone()).unwrap())))
        .collect()
}

#[test]
fn ise_and_ize_are_kept_to_one() {
    let found = told(
        1,
        &[
            "Organise the tents first, and see that they do not leak.",
            "They had to organize the food. We recognized the cook, and the cook realized it.",
            // these have an s, or a z, for another reason
            "They advised us to exercise. It was a surprise to see the size of the prize. She would seize it, and he would revise his promise.",
            "He was apprised of it, and it comprised three expertises. The priest exorcised Blaise, who devises tents in Devizes.",
        ],
    );
    assert_eq!(found, ["mixed-spelling [Organise] Organize"]);
    // one way of writing them, kept to, is no matter
    assert_eq!(told(1, &["They organised it and realised why.", "The size of the prize was a surprise. We seized it."]), [""; 0]);
    // a name spells itself
    assert_eq!(told(1, &["They organized it and realized why.", "She wrote to the World Health Organisation."]), [""; 0]);
}

#[test]
fn a_fix_for_the_whole_piece_keeps_the_capitals() {
    let tea = ["Tea-cup in hand, she left.", "The teacup broke. She bought a teacup, and another teacup."];
    assert_eq!(told(0, &tea), ["mixed-hyphen [Tea-cup] Teacup"]);
    let tea = ["TEACUP BROKEN BY A CAT", "The tea-cup was blue. She broke the tea-cup, and then she bought a tea-cup."];
    assert_eq!(told(0, &tea), ["mixed-hyphen [TEACUP] TEA-CUP"]);
    let mould = ["Realise what you did. We realize it now, and she realizes it, and they recognized it."];
    assert_eq!(told(1, &mould), ["mixed-spelling [Realise] Realize"]);
    // half a name is no word with a hyphen, and nor is a word cut at the end of a line
    assert_eq!(told(0, &["The Heat-Ray burned. A heat ray is a ray of heat. The heat ray burned."]), [""; 0]);
    assert_eq!(told(0, &["She was simp-ly tired. It was simply late. He simply left."]), [""; 0]);
}

#[test]
fn a_word_is_a_name_only_where_it_stands_alone() {
    let council = "The council met on Monday, and the council was late. We asked the council, and the council said no.";
    assert_eq!(told(0, &[council, "We asked the Council again."]), ["mixed-capital [Council] council"]);
    for name in ["We asked the Council of Elders.", "We read the Council paper.", "We met a Council.", "We saw the Council-house."] {
        assert_eq!(told(0, &[council, name]), [""; 0], "{name}");
    }
    assert_eq!(told(0, &[council, "# The Council"]), [""; 0]);
}

#[test]
fn a_tense_is_told_only_where_it_is_sure() {
    let past = ["He went to the door. He opened it. She called him. He turned round. She laughed.", "He came back. She sat down. They talked. He ate the bread. She drank the tea."];
    let with = |line: &'static str| told(0, &[past[0], past[1], line]);
    let seen = "He walks to the window. She came too. He smiled. They went home.";
    assert_eq!(with(seen), ["tense [He walks to the window.] "]);
    for line in [
        "It seems there were three of them. She smiled. He laughed. They went home.",
        "Then she wet her lips and spoke. He listened. She smiled. They went home.",
        "He knew that water boils. She smiled. He laughed. They went home.",
        "“He walks,” she said. He smiled. She laughed. They went home.",
    ] {
        assert_eq!(with(line), [""; 0], "{line}");
    }
}

#[test]
fn a_word_is_leaned_on_by_all_its_forms() {
    // among the sentences and the short pieces, some three thousand words
    let (cases, pieces) = (read("cases.txt"), read("passages.txt"));
    let mut lines: Vec<&str> = cases.lines().filter(|l| !l.starts_with('#')).filter_map(|l| l.split(" | ").nth(1)).collect();
    lines.extend(pieces.lines().filter(|l| !l.trim().is_empty() && !l.starts_with('#')));
    lines.extend([
        "He kept the key. She was keeping the lamp. Nobody keeps a gull. They kept the boat. It kept the rain out.",
        "He smirked. She smirked at him. A gull was smirking. They smirked. He smirks too much.",
        "“Is it late?” he asked. “Is it far?” she asked. “Who knows?” he asked. “Do you?” she asked. “Are we lost?” he asked. “Are we?” she asked.",
    ]);
    let found: Vec<String> = told(1, &lines).into_iter().filter(|f| f.starts_with("overused")).collect();
    assert!(found.iter().any(|f| f == "overused [smirking] "), "{found:?}");
    for word in ["kept", "keeping", "asked"] {
        assert!(!found.iter().any(|f| *f == format!("overused [{word}] ")), "{word}: {found:?}");
    }
}

#[test]
fn a_heading_moves_none_of_the_figures() {
    let pack = pack();
    let mut desk = Desk::new(&pack, 0);
    let plain = [
        "The dog ran down the hill and got wet in the pond.",
        "Mum put the pot on the fire and cut the bread.",
        "The boys threw mud at the old barn all day.",
        "He sat by the gate and ate a big red plum.",
        "The cat slept on the warm step in the sun.",
        "She took the wet coat and hung it on a hook.",
    ];
    let mut with = vec!["Subsequent administrative considerations regarding institutional procurement obligations"];
    with.extend(plain);
    let (_, _, a) = judged(&mut desk, &plain, &[]);
    let (_, _, b) = judged(&mut desk, &with, &[sort::HEADING]);
    assert_eq!((a.sentences, a.mean, a.spread, a.manner, a.warmth, a.sight, a.strays), (b.sentences, b.mean, b.spread, b.manner, b.warmth, b.sight, b.strays));
}
