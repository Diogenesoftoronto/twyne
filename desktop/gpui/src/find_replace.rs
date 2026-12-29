//! Find and replace: the pattern a writer asks for, where it occurs in a
//! document, and what each occurrence becomes.
//!
//! The contract is the web editor's (`src/utils/find-replace.ts` and its
//! Tiptap extension): the same three options, the same idea of a whole word,
//! and ECMAScript patterns, so a pattern a writer keeps works in both. Literal
//! searches use the linear-time `regex` engine. Only a writer's own pattern
//! runs on `regress`, which reads JavaScript's syntax and therefore backtracks.

use std::{
    ops::Range,
    sync::LazyLock,
    time::{Duration, Instant},
};

use crate::editor::{Node, NodeData, NodeKind, RichDocument, TextOffset};

/// A pattern may be polynomial over a long manuscript. Past this budget the
/// search stops with a message instead of holding the writing surface.
const PATTERN_BUDGET: Duration = Duration::from_millis(1_500);

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct FindQuery {
    pub search: String,
    pub case_sensitive: bool,
    pub whole_word: bool,
    pub regex: bool,
}

impl FindQuery {
    pub fn literal(search: impl Into<String>) -> Self {
        Self {
            search: search.into(),
            ..Self::default()
        }
    }
}

/// A compiled query. An empty query compiles to nothing at all, which is not
/// an error; a malformed one keeps its message for the field that caused it.
pub struct FindPattern {
    engine: Engine,
}

enum Engine {
    Literal {
        pattern: regex::Regex,
        whole_word: bool,
    },
    Script(regress::Regex),
}

struct Occurrence {
    range: Range<usize>,
    groups: Vec<Option<Range<usize>>>,
    names: Vec<(String, Option<Range<usize>>)>,
}

impl FindPattern {
    pub fn compile(query: &FindQuery) -> Result<Option<Self>, String> {
        if query.search.is_empty() {
            return Ok(None);
        }
        let engine = if query.regex {
            let source = if query.whole_word {
                format!(
                    r"(?<![\p{{L}}\p{{N}}_])(?:{})(?![\p{{L}}\p{{N}}_])",
                    query.search
                )
            } else {
                query.search.clone()
            };
            let flags = if query.case_sensitive { "u" } else { "iu" };
            Engine::Script(
                regress::Regex::with_flags(&source, flags)
                    .map_err(|error| format!("Invalid regular expression: {error}"))?,
            )
        } else {
            Engine::Literal {
                pattern: regex::RegexBuilder::new(&regex::escape(&query.search))
                    .case_insensitive(!query.case_sensitive)
                    .build()
                    .map_err(|_| "This search is too long.".to_string())?,
                whole_word: query.whole_word,
            }
        };
        Ok(Some(Self { engine }))
    }

    /// Every non-overlapping match in reading order, as UTF-8 byte ranges. A
    /// writer's pattern may match nothing between two characters; those empty
    /// matches are reported here and ignored by the document search.
    pub fn matches(&self, text: &str) -> Vec<Range<usize>> {
        self.occurrences(text)
            .into_iter()
            .map(|occurrence| occurrence.range)
            .collect()
    }

    fn occurrences(&self, text: &str) -> Vec<Occurrence> {
        match &self.engine {
            Engine::Literal {
                pattern,
                whole_word,
            } => {
                let mut result = Vec::new();
                let mut from = 0;
                while let Some(found) = pattern.find_at(text, from) {
                    if *whole_word && !stands_alone(text, &found.range()) {
                        // The rejected occurrence may hide a valid one that
                        // starts inside it, so step a single character on.
                        from = found.start()
                            + text[found.start()..]
                                .chars()
                                .next()
                                .map_or(1, char::len_utf8);
                        continue;
                    }
                    from = found.end();
                    result.push(Occurrence {
                        range: found.range(),
                        groups: Vec::new(),
                        names: Vec::new(),
                    });
                }
                result
            }
            Engine::Script(pattern) => pattern
                .find_iter(text)
                .map(|found| Occurrence {
                    range: found.range(),
                    groups: found.groups().skip(1).collect(),
                    names: found
                        .named_groups()
                        .map(|(name, range)| (name.to_string(), range))
                        .collect(),
                })
                .collect(),
        }
    }

    /// A literal replacement is inserted exactly as typed. A writer's pattern
    /// expands `$&`, `$1` and `$<name>` as JavaScript does.
    fn replacement(&self, text: &str, occurrence: &Occurrence, template: &str) -> String {
        match &self.engine {
            Engine::Literal { .. } => template.to_string(),
            Engine::Script(_) => expand(text, occurrence, template),
        }
    }
}

fn is_word(character: char) -> bool {
    static WORD: LazyLock<regex::Regex> =
        LazyLock::new(|| regex::Regex::new(r"^[\p{L}\p{N}_]$").expect("static word class"));
    character == '_' || WORD.is_match(character.encode_utf8(&mut [0; 4]))
}

fn stands_alone(text: &str, range: &Range<usize>) -> bool {
    !text[..range.start].chars().next_back().is_some_and(is_word)
        && !text[range.end..].chars().next().is_some_and(is_word)
}

/// ECMAScript `GetSubstitution` over one occurrence. The web applies it to the
/// matched text alone, so the text before and after the match is empty here.
fn expand(text: &str, occurrence: &Occurrence, template: &str) -> String {
    let slice = |range: &Option<Range<usize>>| {
        range
            .as_ref()
            .map_or("", |range| &text[range.start..range.end])
    };
    let count = occurrence.groups.len();
    let mut output = String::with_capacity(template.len());
    let mut rest = template;
    while let Some(at) = rest.find('$') {
        output.push_str(&rest[..at]);
        let tail = &rest[at + 1..];
        let mut characters = tail.chars();
        match characters.next() {
            Some('$') => {
                output.push('$');
                rest = &tail[1..];
            }
            Some('&') => {
                output.push_str(&text[occurrence.range.clone()]);
                rest = &tail[1..];
            }
            Some('`' | '\'') => rest = &tail[1..],
            Some(first) if first.is_ascii_digit() => {
                let one = first.to_digit(10).expect("ascii digit") as usize;
                let two = characters
                    .next()
                    .and_then(|second| second.to_digit(10))
                    .map(|second| one * 10 + second as usize);
                if let Some(index) = two.filter(|index| (1..=count).contains(index)) {
                    output.push_str(slice(&occurrence.groups[index - 1]));
                    rest = &tail[2..];
                } else if (1..=count).contains(&one) {
                    output.push_str(slice(&occurrence.groups[one - 1]));
                    rest = &tail[1..];
                } else {
                    output.push('$');
                    rest = tail;
                }
            }
            Some('<') if !occurrence.names.is_empty() && tail.contains('>') => {
                let end = tail.find('>').expect("closing bracket");
                let name = &tail[1..end];
                if let Some((_, range)) = occurrence
                    .names
                    .iter()
                    .find(|(candidate, _)| candidate == name)
                {
                    output.push_str(slice(range));
                }
                rest = &tail[end + 1..];
            }
            _ => {
                output.push('$');
                rest = tail;
            }
        }
    }
    output.push_str(rest);
    output
}

/// One occurrence in the manuscript, in the editor's scalar offsets.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FoundReplacement {
    pub range: Range<TextOffset>,
    pub text: String,
}

/// Every selectable occurrence. A phrase may cross bold, links or margin
/// anchors, but never a paragraph, a line break, or a note, equation or other
/// object: a writer could not select those as one ordinary phrase.
pub fn find_in_document(
    document: &RichDocument,
    query: &FindQuery,
) -> Result<Vec<Range<TextOffset>>, String> {
    let mut matches = Vec::new();
    walk(document, query, |_, _, _, range| matches.push(range))?;
    Ok(matches)
}

/// The same occurrences with what each would become.
pub fn replacements_in_document(
    document: &RichDocument,
    query: &FindQuery,
    template: &str,
) -> Result<Vec<FoundReplacement>, String> {
    let mut result = Vec::new();
    walk(document, query, |pattern, text, occurrence, range| {
        result.push(FoundReplacement {
            range,
            text: pattern.replacement(text, occurrence, template),
        });
    })?;
    Ok(result)
}

/// The same occurrences of a plain string, in UTF-8 bytes, for the Markdown
/// notebook editor that older drafts still open in.
pub fn replacements_in_text(
    text: &str,
    query: &FindQuery,
    template: &str,
) -> Result<Vec<FoundReplacement>, String> {
    let Some(pattern) = FindPattern::compile(query)? else {
        return Ok(Vec::new());
    };
    Ok(pattern
        .occurrences(text)
        .into_iter()
        .filter(|occurrence| !occurrence.range.is_empty())
        .map(|occurrence| FoundReplacement {
            text: pattern.replacement(text, &occurrence, template),
            range: occurrence.range,
        })
        .collect())
}

fn walk(
    document: &RichDocument,
    query: &FindQuery,
    mut found: impl FnMut(&FindPattern, &str, &Occurrence, Range<TextOffset>),
) -> Result<(), String> {
    let Some(pattern) = FindPattern::compile(query)? else {
        return Ok(());
    };
    let started = Instant::now();
    let mut late = false;
    each_text_run(document, |text, start| {
        if late {
            return;
        }
        // Occurrences are ordered, so one forward count converts them all.
        let mut byte = 0;
        let mut scalar = start;
        for occurrence in pattern.occurrences(text) {
            if occurrence.range.is_empty() {
                continue;
            }
            scalar += text[byte..occurrence.range.start].chars().count();
            let from = scalar;
            scalar += text[occurrence.range.clone()].chars().count();
            byte = occurrence.range.end;
            found(&pattern, text, &occurrence, from..scalar);
        }
        late = matches!(pattern.engine, Engine::Script(_)) && started.elapsed() > PATTERN_BUDGET;
    });
    if late {
        Err("This pattern takes too long on a manuscript of this length.".into())
    } else {
        Ok(())
    }
}

/// Contiguous manuscript text inside one text block, with its first offset.
fn each_text_run(document: &RichDocument, mut visit: impl FnMut(&str, TextOffset)) {
    struct Run {
        text: String,
        start: TextOffset,
    }
    impl Run {
        fn flush(&mut self, visit: &mut impl FnMut(&str, TextOffset)) {
            if !self.text.is_empty() {
                visit(&self.text, self.start);
                self.text.clear();
            }
        }
    }
    fn descend(
        nodes: &[Node],
        start: TextOffset,
        in_block: bool,
        run: &mut Run,
        visit: &mut impl FnMut(&str, TextOffset),
    ) {
        let mut cursor = start;
        for node in nodes {
            match node.data() {
                NodeData::Text(text) if in_block => {
                    if run.text.is_empty() {
                        run.start = cursor;
                    }
                    run.text.push_str(text);
                }
                NodeData::Text(_) | NodeData::Comment(_) => {}
                NodeData::Element(element) => {
                    if element.kind.is_atom() || element.kind == NodeKind::HardBreak {
                        run.flush(visit);
                    } else if element.kind != NodeKind::NonContent {
                        let block = element.is_text_block;
                        descend(&element.children, cursor, in_block || block, run, visit);
                        if block {
                            run.flush(visit);
                        }
                    }
                }
            }
            cursor += node.projection_len();
        }
    }
    let mut run = Run {
        text: String::new(),
        start: 0,
    };
    descend(document.nodes(), 0, false, &mut run, &mut visit);
    run.flush(&mut visit);
}

/// The first match at or after a position; the search wraps to the beginning.
pub fn next_match(matches: &[Range<TextOffset>], position: TextOffset) -> Option<usize> {
    matches
        .iter()
        .position(|found| found.start >= position)
        .or_else(|| (!matches.is_empty()).then_some(0))
}

/// The last match ending at or before a position; it wraps to the end.
pub fn previous_match(matches: &[Range<TextOffset>], position: TextOffset) -> Option<usize> {
    matches
        .iter()
        .rposition(|found| found.end <= position)
        .or_else(|| matches.len().checked_sub(1))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn texts(text: &str, query: &FindQuery) -> Vec<String> {
        FindPattern::compile(query)
            .unwrap()
            .map(|pattern| pattern.matches(text))
            .unwrap_or_default()
            .into_iter()
            .map(|range| text[range].to_string())
            .collect()
    }

    fn regex(search: &str) -> FindQuery {
        FindQuery {
            regex: true,
            ..FindQuery::literal(search)
        }
    }

    #[test]
    fn literal_search_ignores_case_and_never_reads_pattern_syntax() {
        let query = FindQuery::literal("a.b");
        assert_eq!(texts("A.B axb a.b", &query), ["A.B", "a.b"]);
        assert_eq!(
            texts(
                "A.B a.b",
                &FindQuery {
                    case_sensitive: true,
                    ..query
                }
            ),
            ["a.b"]
        );
        assert_eq!(texts("Élan élan", &FindQuery::literal("ÉLAN")).len(), 2);
        assert!(
            FindPattern::compile(&FindQuery::default())
                .unwrap()
                .is_none()
        );
    }

    #[test]
    fn a_whole_word_respects_letters_digits_and_underscores_in_any_script() {
        let word = |search: &str| FindQuery {
            whole_word: true,
            ..FindQuery::literal(search)
        };
        assert_eq!(texts("cat concat cat's cat_2 (cat)", &word("cat")).len(), 3);
        assert_eq!(texts("été étés l'été", &word("été")).len(), 2);
        // "a a" at 1 is inside a word; the occurrence hidden by it still counts.
        assert_eq!(texts("aa a a", &word("a a")), ["a a"]);
        assert_eq!(
            texts(
                "cat concat",
                &FindQuery {
                    regex: true,
                    ..word("c.t")
                }
            ),
            ["cat"]
        );
    }

    #[test]
    fn a_writers_pattern_reads_javascript_syntax_and_reports_its_own_errors() {
        assert_eq!(
            texts("Mr. Darcy and Darcy", &regex(r"(?<=Mr\. )Darcy")),
            ["Darcy"]
        );
        assert_eq!(texts("the the cat", &regex(r"\b(\w+) \1\b")), ["the the"]);
        // An empty match advances instead of hanging.
        assert_eq!(texts("a😀b", &regex("x*")).len(), 4);
        let error = FindPattern::compile(&regex("(unclosed"))
            .err()
            .expect("an error the writer can read");
        assert!(error.starts_with("Invalid regular expression: "));
    }

    #[test]
    fn a_phrase_crosses_marks_and_stops_at_breaks_objects_and_paragraphs() {
        let document = RichDocument::from_html(
            "<p>One <strong>quick</strong> <em>fox</em>, a quick<br>fox, a quick<sup data-type=\"endnote\" data-endnote-text=\"quick fox\"></sup> fox</p><ul><li><p>quick fox</p></li></ul><p>quick</p><p>fox</p>",
        )
        .unwrap();
        let matches = find_in_document(&document, &FindQuery::literal("quick fox")).unwrap();
        let found = matches
            .iter()
            .map(|range| document.text_in_range(range.clone()).unwrap())
            .collect::<Vec<_>>();
        assert_eq!(found, ["quick fox", "quick fox"]);
        assert_eq!(matches[0], 4..13);
    }

    #[test]
    fn document_offsets_are_scalars_beyond_the_basic_plane() {
        let document = RichDocument::from_html("<p>🦊🦊 fox</p><p>é fox fox</p>").unwrap();
        assert_eq!(
            find_in_document(&document, &FindQuery::literal("fox")).unwrap(),
            vec![3..6, 9..12, 13..16]
        );
    }

    #[test]
    fn literal_replacements_keep_dollars_and_patterns_expand_them() {
        let document = RichDocument::from_html("<p>Ada Lovelace</p>").unwrap();
        let literal =
            replacements_in_document(&document, &FindQuery::literal("Ada"), "$1 & $&").unwrap();
        assert_eq!(literal[0].text, "$1 & $&");
        let query = regex(r"(?<first>\w+) (?<last>\w+)");
        for (template, expected) in [
            ("$2, $1", "Lovelace, Ada"),
            ("$<last> $<first>", "Lovelace Ada"),
            ("[$&]", "[Ada Lovelace]"),
            ("$$1 $3 $0 $10", "$1 $3 $0 Ada0"),
            ("$<none>.", "."),
            ("cost $", "cost $"),
        ] {
            let result = replacements_in_document(&document, &query, template).unwrap();
            assert_eq!(result[0].text, expected, "{template}");
        }
    }

    #[test]
    fn a_replacement_may_depend_on_the_words_around_the_match() {
        // The web re-tests the matched words on their own, so a pattern that
        // looks at its surroundings replaces nothing there. Here it works.
        let document = RichDocument::from_html("<p>Mr. Darcy met Darcy</p>").unwrap();
        let result =
            replacements_in_document(&document, &regex(r"(?<=Mr\. )(\w+)"), "$1son").unwrap();
        assert_eq!(result.len(), 1);
        assert_eq!(result[0].text, "Darcyson");
    }

    #[test]
    fn navigation_wraps_in_both_directions() {
        let matches = vec![2..4, 8..10, 20..22];
        assert_eq!(next_match(&matches, 0), Some(0));
        assert_eq!(next_match(&matches, 4), Some(1));
        assert_eq!(next_match(&matches, 21), Some(0));
        assert_eq!(previous_match(&matches, 9), Some(0));
        assert_eq!(previous_match(&matches, 1), Some(2));
        assert_eq!(next_match(&[], 0), None);
        assert_eq!(previous_match(&[], 0), None);
    }

    #[test]
    fn a_long_manuscript_is_searched_between_two_frames() {
        let paragraph = "The quick brown fox jumps over the lazy dog. ".repeat(12);
        let html = format!("<p>{paragraph}</p>").repeat(1_000);
        let document = RichDocument::from_html(&html).unwrap();
        let started = Instant::now();
        let matches = find_in_document(&document, &FindQuery::literal("fox")).unwrap();
        assert_eq!(matches.len(), 12_000);
        // Generous for a loaded machine and an unoptimised build.
        assert!(started.elapsed() < Duration::from_secs(4));
    }
}
