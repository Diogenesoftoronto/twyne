//! `data/rules.txt` and `data/slips.txt` into the pack.
//!
//! A rule is `code | pattern | fix / fix | argument ; argument`. In a pattern:
//!
//!   word   a|b   {go}         this word, one of these, any form of it
//!   <NN,NNS>   word/VB        a tag, a word with a tag
//!   ~chill   ~chill@60        a word near in meaning (by its vector)
//!   %name                     a set given earlier as `%name = a|b|c`
//!   <NN>-day|%crowd           a word with that tag, but none of these
//!   !x   x?   x*   _          not this, perhaps this, up to four, any word
//!   ,  .  \?  \!  -           a mark
//!   ^   $                     the sentence starts or ends here
//!   [ ]                       what is flagged; without them, all of it
//!
//! Alternatives may be of different kinds: `the|<NNP>|,|$`.
//!
//! In a fix `$2` is what the second step found and `$2:past` the same word in
//! another form; `~` takes the words out and `-` offers nothing. `knows & know` goes with the first
//! step that has as many alternatives: the first word with the first. A code may end in `?` (a thought), `!`
//! (sure) or `+` (say it of speech as well).

use crate::pack::*;
use corrector::findings::{note, pass};
use corrector::rules::{OWN, OWNS, RULE, STEP, ask, mark};
use corrector::tags::NAMES;
use corrector::text::is_letter;
use std::collections::{BTreeMap, HashMap};

const FORMS: [&str; 10] = ["plain", "s", "past", "done", "ing", "one", "many", "more", "most", "ly"];
const KINDS: [(&str, &str); 8] = [
    ("N", "NN,NNS,NNP,NNPS"),
    ("n", "NN,NNS"),
    ("V", "VB,VBD,VBG,VBN,VBP,VBZ"),
    ("F", "VBD,VBP,VBZ,MD,PRV,NVC"),
    ("J", "JJ,JJR,JJS"),
    ("R", "RB,RBR,RBS"),
    ("D", "DT,PRP$,NPS"),
    ("M", "MD,TO"),
];

/// Every form of each word, by its plain form.
pub fn forms() -> HashMap<String, Vec<String>> {
    let mut out: HashMap<String, Vec<String>> = HashMap::new();
    let text = read("fitted/forms.tsv").unwrap();
    for wanted in ["v", "n", "a"] {
        for line in lines(&text) {
            let f: Vec<&str> = line.split('\t').collect();
            if f[0] == wanted && !out.contains_key(f[1]) {
                out.insert(f[1].to_string(), f[1..].iter().filter(|w| !w.is_empty() && **w != "-").map(|w| w.to_string()).collect());
            }
        }
    }
    out
}

struct Step {
    ask: u32,
    not: bool,
    least: u32,
    most: u32,
    words: Vec<u32>,
    tags: u64,
    /// the mark, or how near in thousandths
    number: u32,
    near: Option<String>,
}

pub struct Book<'w> {
    words: &'w Words,
    forms: HashMap<String, Vec<String>>,
    sets: HashMap<String, Vec<String>>,
    errors: Vec<String>,
    rules: Vec<u8>,
    steps: Vec<u8>,
    runs: Vec<u8>,
    known: HashMap<Vec<u32>, u32>,
    hooks: Vec<(u32, u32)>,
    text: Vec<u8>,
    vectors: Vec<String>,
    pub count: usize,
}

fn u32s(numbers: impl IntoIterator<Item = u32>) -> Vec<u8> {
    numbers.into_iter().flat_map(u32::to_le_bytes).collect()
}

/// Cut at the bars that are not inside brackets.
fn alternatives(text: &str) -> Vec<&str> {
    let (mut out, mut depth, mut from) = (Vec::new(), 0, 0);
    for (i, c) in text.char_indices() {
        match c {
            '{' | '<' => depth += 1,
            '}' | '>' => depth -= 1,
            '|' if depth == 0 => {
                out.push(&text[from..i]);
                from = i + 1;
            }
            _ => {}
        }
    }
    out.push(&text[from..]);
    out
}

/// One element as several when its alternatives are of different kinds.
fn apart(element: &str) -> Vec<String> {
    let open = if element.len() > 1 && element.starts_with('[') { "[" } else { "" };
    let e = &element[open.len()..];
    let close = if e.len() > 1 && e.ends_with(']') { "]" } else { "" };
    let e = &e[..e.len() - close.len()];
    // `<NN>-day|week`: all of the list is what it may not be
    if e.len() < 2 || e.starts_with('!') || e.starts_with('<') && e.contains(">-") {
        return vec![element.to_string()];
    }
    let (body, tail) = match e.rfind('/') {
        Some(at) if !e[at..].contains('}') && !e[at..].contains('|') => e.split_at(at),
        _ => (e, ""),
    };
    let parts = alternatives(body);
    let word = |p: &&str| p.starts_with(['{', '%']) || p.chars().next().is_some_and(|c| is_letter(c as u32)) || p.starts_with('\'');
    let words: Vec<&str> = parts.iter().copied().filter(|p| word(&p)).collect();
    let others: Vec<&str> = parts.iter().copied().filter(|p| !word(&p)).collect();
    if others.is_empty() || parts.len() == 1 {
        return vec![element.to_string()];
    }
    let mut out: Vec<String> = others.iter().map(|o| format!("{open}{o}{close}")).collect();
    if !words.is_empty() {
        out.push(format!("{open}{}{tail}{close}", words.join("|")));
    }
    out
}

fn tag_set(text: &str) -> Option<u64> {
    let mut set = 0;
    for name in text.split(',') {
        if let Some((_, all)) = KINDS.iter().find(|k| k.0 == name) {
            set |= tag_set(all)?;
        } else {
            set |= 1 << NAMES.iter().position(|n| *n == name)?;
        }
    }
    Some(set)
}

impl<'w> Book<'w> {
    pub fn new(words: &'w Words) -> Self {
        Book {
            words,
            forms: forms(),
            sets: HashMap::new(),
            errors: Vec::new(),
            rules: Vec::new(),
            steps: Vec::new(),
            runs: Vec::new(),
            known: HashMap::new(),
            hooks: Vec::new(),
            text: Vec::new(),
            vectors: Vec::new(),
            count: 0,
        }
    }

    fn error(&mut self, line: &str, what: &str) {
        self.errors.push(format!("{what}: {line}"));
    }

    /// `a|{go}|%be` as a list of words.
    fn one_of(&mut self, text: &str, line: &str) -> Vec<String> {
        let mut out = Vec::new();
        for part in alternatives(text) {
            if let Some(name) = part.strip_prefix('%') {
                match self.sets.get(name) {
                    Some(set) => out.extend(set.iter().cloned()),
                    None => self.error(line, &format!("no set %{name}")),
                }
            } else if let Some(word) = part.strip_prefix('{').and_then(|p| p.strip_suffix('}')) {
                for word in word.split('|') {
                    match self.forms.get(word) {
                        Some(f) => out.extend(f.iter().cloned()),
                        None => self.error(line, &format!("no forms of {word}")),
                    }
                }
            } else if part.is_empty() {
                self.error(line, "an empty word");
            } else {
                out.push(part.to_string());
            }
        }
        out
    }

    fn ids(&mut self, list: &[String], line: &str) -> Vec<u32> {
        let mut out = Vec::new();
        for w in list {
            let id = |w: &str, more: u32| self.words.at.get(w).map(|id| id | more);
            match id(w, 0).or_else(|| id(w.strip_suffix("'s")?, OWNS)).or_else(|| id(w.strip_suffix('\'')?, OWN)) {
                Some(id) => out.push(id),
                None => self.error(line, &format!("{w} is not in the word list")),
            }
        }
        out.sort();
        out.dedup();
        out
    }

    fn step(&mut self, text: &str, line: &str) -> Option<Step> {
        let mut s = Step { ask: ask::ANY, not: false, least: 1, most: 1, words: vec![], tags: 0, number: 0, near: None };
        let mut t = text;
        if t.len() > 1 && t.starts_with('!') {
            s.not = true;
            t = &t[1..];
        }
        if t.len() > 1 && !t.starts_with('\\') {
            if let Some(r) = t.strip_suffix('?') {
                (s.least, t) = (0, r);
            } else if let Some(r) = t.strip_suffix('*') {
                (s.least, s.most, t) = (0, 4, r);
            }
        }
        if t == "_" {
            return Some(s);
        }
        if let Some(r) = t.strip_prefix('~') {
            let (word, near) = r.split_once('@').unwrap_or((r, "55"));
            s.ask = ask::NEAR;
            s.number = near.parse::<u32>().ok()? * 10;
            s.near = Some(word.to_string());
            return Some(s);
        }
        let point = t.strip_prefix('\\').unwrap_or(t);
        let mut chars = point.chars();
        if let (Some(c), None) = (chars.next(), chars.next())
            && !is_letter(c as u32)
        {
            s.ask = ask::POINT;
            s.number = c as u32;
            return Some(s);
        }
        if let Some(r) = t.strip_prefix('<') {
            let (tags, but) = match r.split_once(">-") {
                Some((tags, but)) => (tags, Some(but)),
                None => (r.strip_suffix('>')?, None),
            };
            s.ask = ask::TAGS;
            s.tags = tag_set(tags)?;
            if let Some(but) = but {
                s.ask = ask::BUT;
                let list = self.one_of(but, line);
                s.words = self.ids(&list, line);
            }
            return Some(s);
        }
        let (word, tags) = t.split_once('/').map_or((t, None), |(a, b)| (a, Some(b)));
        s.ask = ask::WORDS;
        if let Some(tags) = tags {
            s.ask = ask::BOTH;
            s.tags = tag_set(tags)?;
        }
        let list = self.one_of(word, line);
        s.words = self.ids(&list, line);
        Some(s)
    }

    fn template(&mut self, text: &str, steps: usize, line: &str) -> Vec<u8> {
        let mut out = Vec::new();
        if text == "~" {
            return out;
        }
        let bytes = text.as_bytes();
        let mut i = 0;
        while i < bytes.len() {
            if bytes[i] != b'$' {
                out.push(bytes[i]);
                i += 1;
                continue;
            }
            let digits = text[i + 1..].bytes().take_while(u8::is_ascii_digit).count();
            let n: usize = text[i + 1..i + 1 + digits].parse().unwrap_or(0);
            if n == 0 || n > steps {
                self.error(line, "no such step");
                return out;
            }
            i += 1 + digits;
            if bytes.get(i) == Some(&b':') {
                let size = text[i + 1..].bytes().take_while(u8::is_ascii_lowercase).count();
                let name = &text[i + 1..i + 1 + size];
                let Some(form) = FORMS.iter().position(|f| *f == name) else {
                    self.error(line, &format!("no form {name}"));
                    return out;
                };
                out.extend([2, n as u8 - 1, form as u8]);
                i += 1 + size;
            } else {
                out.extend([1, n as u8 - 1]);
            }
        }
        out
    }

    fn templates(&mut self, list: Vec<&str>, steps: usize, line: &str) -> [u32; 2] {
        let at = self.text.len() as u32;
        let n = list.len() as u32;
        for t in list {
            let bytes = self.template(t.trim(), steps, line);
            assert!(bytes.len() < 256, "too long: {line}");
            self.text.push(bytes.len() as u8);
            self.text.extend(bytes);
        }
        [at, n]
    }

    pub fn read(&mut self, text: &str) {
        for line in lines(text) {
            if let Some((name, list)) = line.split_once(" = ")
                && let Some(name) = name.strip_prefix('%')
            {
                let mut set = Vec::new();
                for part in list.split_whitespace() {
                    set.extend(self.one_of(part, line));
                }
                self.ids(&set, line);
                self.sets.insert(name.to_string(), set);
                continue;
            }
            let parts: Vec<&str> = line.split(" | ").map(str::trim).collect();
            if parts.len() < 2 || parts.len() > 4 {
                self.error(line, "not a rule");
                continue;
            }
            for (pattern, rest) in self.paired(line, &parts) {
                let mut patterns = vec![Vec::new()];
                for element in pattern.split_whitespace() {
                    let kinds = apart(element);
                    patterns = patterns.iter().flat_map(|p| kinds.iter().map(move |k| [p.clone(), vec![k.clone()]].concat())).collect();
                }
                let parts: Vec<&str> = [parts[0], &pattern].into_iter().chain(rest.iter().map(String::as_str)).collect();
                for found in patterns {
                    // `^` among other alternatives is no step, so what follows it is counted one lower
                    let less = found[0] == "^" && !pattern.starts_with("^ ");
                    let fewer: Vec<String> = parts.iter().map(|p| (2..10).fold(p.to_string(), |p, n| p.replace(&format!("${n}"), &format!("${}", n - 1)))).collect();
                    let fewer: Vec<&str> = fewer.iter().map(String::as_str).collect();
                    self.rule(line, if less { &fewer } else { &parts }, &found);
                }
            }
        }
    }

    /// `is|are fond of | likes & like` as two rules.
    fn paired(&mut self, line: &str, parts: &[&str]) -> Vec<(String, Vec<String>)> {
        let rest: Vec<String> = parts[2..].iter().map(|p| p.to_string()).collect();
        let Some(n) = parts[2..].iter().flat_map(|p| p.split([';', '/'])).map(|p| p.split(" & ").count()).find(|n| *n > 1) else {
            return vec![(parts[1].to_string(), rest)];
        };
        let elements: Vec<&str> = parts[1].split_whitespace().collect();
        let bare = |e: &str| e.trim_start_matches('[').trim_end_matches(']').to_string();
        let fits: Vec<usize> = (0..elements.len()).filter(|&i| !elements[i].starts_with('<') && alternatives(&bare(elements[i])).len() == n).collect();
        // what is flagged is what changes
        let open = elements.iter().position(|e| e.len() > 1 && e.starts_with('[')).unwrap_or(0);
        let close = elements.iter().position(|e| e.len() > 1 && e.ends_with(']')).unwrap_or(elements.len());
        let Some(&which) = fits.iter().find(|&&i| (open..=close).contains(&i)).or(fits.first()) else {
            self.error(line, "nothing goes with the &");
            return vec![];
        };
        let whole = bare(elements[which]);
        (0..n)
            .map(|i| {
                let mut pattern: Vec<String> = elements.iter().map(|e| e.to_string()).collect();
                pattern[which] = elements[which].replace(&whole, alternatives(&whole)[i]);
                let one = |p: &str, by: &str| {
                    p.split(by).map(|x| x.split(" & ").collect::<Vec<_>>()).map(|x| x[i.min(x.len() - 1)].trim().to_string()).collect::<Vec<_>>().join(by)
                };
                (pattern.join(" "), rest.iter().enumerate().map(|(k, p)| one(p, if k == 0 { " / " } else { " ; " })).collect())
            })
            .collect()
    }

    fn rule(&mut self, line: &str, parts: &[&str], elements: &[String]) {
        let code = parts[0].trim_end_matches(['?', '!', '+']);
        let Some(id) = note::CODES.iter().position(|c| *c == code) else {
            return self.error(line, "no such note");
        };
        let mut flags = mark::NOT_NAMES;
        if parts[0].contains('?') {
            flags |= mark::PERHAPS;
        }
        if parts[0].contains('!') {
            flags |= mark::SURE;
        }
        if !parts[0].contains('+') && quiet(code) {
            flags |= mark::QUIET;
        }
        let mut steps: Vec<Step> = Vec::new();
        let mut span = (usize::MAX, usize::MAX);
        for (n, element) in elements.iter().enumerate() {
            let element = &element.as_str();
            if *element == "^" && n == 0 {
                flags |= mark::START;
                continue;
            }
            if *element == "$" && n == elements.len() - 1 {
                flags |= mark::END;
                continue;
            }
            let mut e = *element;
            if e.len() > 1 && e.starts_with('[') {
                e = &e[1..];
                span.0 = steps.len();
            }
            let closes = e.len() > 1 && e.ends_with(']');
            if closes {
                e = &e[..e.len() - 1];
            }
            let Some(step) = self.step(e, line) else {
                return self.error(line, &format!("cannot read {element}"));
            };
            if closes {
                span.1 = steps.len();
            }
            steps.push(step);
        }
        if span == (usize::MAX, usize::MAX) {
            span = (0, steps.len() - 1);
        }
        if span.0 > span.1 || span.1 >= steps.len() {
            return self.error(line, "the brackets do not match");
        }
        // hang it from its rarest word
        let mut hook: Option<(usize, f64)> = None;
        for (n, s) in steps.iter().enumerate() {
            if matches!(s.ask, ask::WORDS | ask::BOTH) && !s.not && s.least == 1 {
                let often: f64 = s.words.iter().map(|w| 2f64.powf(self.words.rows[(*w & (OWN - 1)) as usize][4].parse::<f64>().unwrap() / 10.0)).sum();
                if hook.is_none_or(|h| often < h.1) {
                    hook = Some((n, often));
                }
            }
            if s.least != 1 || s.most != 1 {
                break;
            }
        }
        let Some((hook, _)) = hook else {
            return self.error(line, "nothing to hang it from");
        };
        let rule = self.count as u32;
        for w in &steps[hook].words {
            self.hooks.push((*w, rule));
        }
        let first = (self.steps.len() / STEP) as u32;
        let n = steps.len();
        for s in steps {
            let (mut at, mut count) = (s.number, 0);
            if let Some(word) = &s.near {
                count = s.number;
                at = match self.vectors.iter().position(|v| v == word) {
                    Some(at) => at,
                    None => {
                        self.vectors.push(word.clone());
                        self.vectors.len() - 1
                    }
                } as u32;
            } else if !s.words.is_empty() {
                count = s.words.len() as u32;
                at = match self.known.get(&s.words) {
                    Some(at) => *at,
                    None => {
                        let at = (self.runs.len() / 4) as u32;
                        self.runs.extend(u32s(s.words.iter().copied()));
                        self.known.insert(s.words.clone(), at);
                        at
                    }
                };
            }
            self.steps.extend(u32s([s.ask | (s.not as u32) << 8 | s.least << 16 | s.most << 24, at, count, s.tags as u32, (s.tags >> 32) as u32]));
        }
        let fixes = parts.get(2).filter(|f| !f.is_empty() && **f != "-").map_or(vec![], |f| f.split(" / ").collect());
        let args = parts.get(3).filter(|f| !f.is_empty()).map_or(vec![], |f| f.split(" ; ").collect());
        let fixes = self.templates(fixes, n, line);
        let args = self.templates(args, n, line);
        for x in [id as u16, n as u16] {
            self.rules.extend(x.to_le_bytes());
        }
        self.rules.extend(first.to_le_bytes());
        for x in [hook as u16, span.0 as u16, span.1 as u16, flags as u16] {
            self.rules.extend(x.to_le_bytes());
        }
        self.rules.extend(u32s([fixes[0], fixes[1], args[0], args[1]]));
        assert_eq!(self.rules.len() % RULE, 0);
        self.count += 1;
    }

    /// `vector` gives the numbers for a word in the pack so far.
    pub fn put(mut self, w: &mut Writer, vector: impl Fn(&str) -> Vec<u8>) {
        if !self.errors.is_empty() {
            for e in &self.errors {
                eprintln!("{e}");
            }
            panic!("{} mistakes in the rules", self.errors.len());
        }
        self.hooks.sort();
        w.put(b"RULE", self.rules);
        w.put(b"RSTP", self.steps);
        w.put(b"RWRD", self.runs);
        w.put(b"RHOK", u32s(self.hooks.into_iter().flat_map(|h| [h.0, h.1])));
        w.put(b"RTXT", self.text);
        w.put(b"RVEC", self.vectors.iter().flat_map(|v| vector(v)).collect());
    }
}

fn quiet(code: &str) -> bool {
    let text = read("data/notes.txt").unwrap();
    let pass = lines(&text).map(|l| l.split(" | ").collect::<Vec<_>>()).find(|l| l[0] == code).unwrap()[1].to_string();
    [pass::NAMES[pass::TIGHTEN as usize], pass::NAMES[pass::WORDS as usize], pass::NAMES[pass::VOICE as usize]].contains(&pass.as_str())
}

/// The notes, checked against the order the crate knows them by.
pub fn notes(w: &mut Writer) {
    let text = read("data/notes.txt").unwrap();
    let list: Vec<Vec<&str>> = lines(&text).map(|l| l.split(" | ").map(str::trim).collect()).collect();
    assert_eq!(list.len(), note::COUNT, "data/notes.txt and findings.rs disagree");
    let mut starts = Vec::new();
    let mut bytes = Vec::new();
    for (i, n) in list.iter().enumerate() {
        assert_eq!(n[0], note::CODES[i], "data/notes.txt and findings.rs disagree");
        assert_eq!(n.len(), 5, "{n:?}");
        assert!(pass::NAMES.contains(&n[1]), "{n:?}");
        starts.push((4 + list.len() * 4 + bytes.len()) as u32);
        for part in n {
            bytes.extend((part.len() as u16).to_le_bytes());
            bytes.extend(part.bytes());
        }
    }
    let mut out = u32s([list.len() as u32]);
    out.extend(u32s(starts));
    out.extend(bytes);
    w.put(b"NOTE", out);
}

/// Mistakes no guess would mend: `alot`, `hisself`, `goed`.
pub fn slips(w: &mut Writer, words: &Words) {
    let text = read("data/slips.txt").unwrap();
    let mut list = BTreeMap::new();
    for line in lines(&text) {
        let (wrong, right) = line.split_once(" | ").unwrap_or_else(|| panic!("{line}"));
        let (wrong, known) = wrong.strip_prefix('!').map_or((wrong, false), |w| (w, true));
        assert_eq!(words.at.contains_key(wrong), known, "{wrong}: a `!` goes with words that are in the list");
        assert!(list.insert(wrong.trim().to_string(), right.trim().to_string()).is_none(), "{wrong} is there twice");
    }
    let keys: Vec<String> = list.keys().cloned().collect();
    let mut starts = Vec::new();
    let mut bytes = Vec::new();
    for right in list.values() {
        starts.push((list.len() * 4 + bytes.len()) as u32);
        bytes.push(right.len() as u8);
        bytes.extend(right.bytes());
    }
    let mut out = u32s(starts);
    out.extend(bytes);
    w.put(b"SLIP", word_list(&keys));
    w.put(b"SLPF", out);
}

/// The sets of words written for one another, with the weights fitted for them.
pub fn confusables(w: &mut Writer, words: &Words) {
    let sets = crate::contexts::sets();
    let mut notes = Vec::new();
    let mut starts = Vec::new();
    for (_, _, why) in &sets {
        starts.push((4 + sets.len() * 4 + notes.len()) as u32);
        notes.extend((why.len() as u16).to_le_bytes());
        notes.extend(why.bytes());
    }
    let mut out = u32s([sets.len() as u32]);
    out.extend(u32s(starts));
    out.extend(notes);
    w.put(b"CNFN", out);
    let Ok(bytes) = std::fs::read(root().join("fitted/confuse.bin")) else { return };
    let kept = read("fitted/confuse.txt").unwrap();
    let kept: Vec<&str> = kept.lines().collect();
    let count = u32::from_le_bytes(bytes[..4].try_into().unwrap()) as usize;
    if count != sets.len() || kept.len() != sets.len() {
        eprintln!("the sets have changed: run fit/confuse.py. Left out for now.");
        return;
    }
    let mut index: Vec<[u32; 5]> = Vec::new();
    let mut row = 0;
    for (s, (_, list, _)) in sets.iter().enumerate() {
        if kept[s].is_empty() {
            continue;
        }
        assert_eq!(kept[s], list.join(" "));
        for (m, word) in list.iter().enumerate() {
            index.push([words.at[word], s as u32, m as u32, list.len() as u32, row + m as u32]);
        }
        row += list.len() as u32;
    }
    index.sort();
    let weights = 8 + sets.len() * 32;
    assert_eq!(bytes.len() - weights, row as usize * corrector::confuse::ROW);
    w.put(b"CNFI", u32s(index.into_iter().flatten()));
    w.put(b"CNFM", bytes[8..weights].to_vec());
    w.put(b"CNFW", bytes[weights..].to_vec());
}
