//! Web and mail addresses in running words, found the way the web editor finds
//! them: `fixtures/editor/links-web-reference.json` records its answers. The
//! grammar is linkify's, as a small state machine over classes of characters.

use std::{collections::HashSet, ops::Range, sync::LazyLock};

use super::{
    Mark, MarkKind, NodeKind, OBJECT_REPLACEMENT_CHARACTER, RichDocument, RunContent,
    code_block::words,
    transaction::{mark_range, unlink_range},
};

/// Every ending a bare address may have. Written by `capture-typing-web.ts`.
static ENDINGS: LazyLock<HashSet<&'static str>> = LazyLock::new(|| {
    include_str!("../../assets/editor/top-level-domains.txt")
        .lines()
        .collect()
});

const BRACKETS: [(char, char); 8] = [
    ('{', '}'),
    ('[', ']'),
    ('(', ')'),
    ('<', '>'),
    ('（', '）'),
    ('「', '」'),
    ('『', '』'),
    ('＜', '＞'),
];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Class {
    /// Letters, digits and pictures that may stand in a domain name.
    Name,
    Number,
    Ending,
    /// `mailto` and `file`, which need no slashes.
    Scheme,
    SlashScheme,
    Localhost,
    /// Signs an address may hold but not end with, such as a comma.
    Inner(char),
    /// Other signs, which an address may end with.
    Sign(char),
    Outside,
}

impl Class {
    fn is_name(self) -> bool {
        matches!(
            self,
            Self::Name
                | Self::Number
                | Self::Ending
                | Self::Scheme
                | Self::SlashScheme
                | Self::Localhost
        )
    }

    /// Part of what may come before the @ of a mail address.
    fn is_local(self) -> bool {
        match self {
            Self::Sign(sign) => sign != '@',
            Self::Inner(sign) => matches!(sign, '\'' | '{' | '}' | '%' | '?'),
            _ => false,
        }
    }
}

#[derive(Debug)]
struct Token {
    range: Range<usize>,
    class: Class,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum State {
    Start,
    Local,
    LocalDot,
    LocalAt,
    Domain,
    DomainDot,
    DomainHyphen,
    /// A complete bare address.
    DomainEnding,
    DomainColon,
    DomainPort,
    MailDomain,
    MailDot,
    MailHyphen,
    Mail,
    Scheme,
    SchemeColon,
    SlashScheme,
    SlashSchemeColon,
    SlashSchemeSlash,
    Prefix,
    Address,
    AddressInner,
    Open(usize),
    OpenAccepts(usize),
    OpenInner(usize),
}

impl State {
    fn is_mail(self) -> bool {
        self == Self::Mail
    }

    fn accepts(self) -> bool {
        matches!(
            self,
            Self::Mail
                | Self::DomainEnding
                | Self::DomainPort
                | Self::Address
                | Self::OpenAccepts(_)
        )
    }

    fn next(self, class: Class) -> Option<Self> {
        use Class::{Ending, Inner, Localhost, Number, Outside, Scheme, Sign, SlashScheme};
        let name = class.is_name();
        let hyphen = class == Sign('-');
        let dot = class == Inner('.');
        let at = class == Sign('@');
        let colon = class == Inner(':');
        let slash = class == Sign('/');
        let query = class == Inner('?');
        Some(match self {
            Self::Start => match class {
                Scheme => Self::Scheme,
                SlashScheme => Self::SlashScheme,
                Localhost => Self::DomainEnding,
                Sign('~') => Self::Local,
                _ if name => Self::Domain,
                _ => return None,
            },
            Self::Local if at => Self::LocalAt,
            Self::Local if dot => Self::LocalDot,
            Self::Local | Self::LocalDot if name || class.is_local() => Self::Local,
            Self::LocalAt if class == Localhost => Self::Mail,
            Self::LocalAt if name => Self::MailDomain,
            Self::Scheme if colon => Self::SchemeColon,
            Self::SlashScheme if colon => Self::SlashSchemeColon,
            Self::Scheme | Self::SlashScheme | Self::Domain | Self::DomainEnding if at => {
                Self::LocalAt
            }
            Self::Scheme | Self::SlashScheme | Self::Domain | Self::DomainEnding if dot => {
                Self::DomainDot
            }
            Self::Scheme
            | Self::SlashScheme
            | Self::Domain
            | Self::DomainEnding
            | Self::DomainHyphen
                if hyphen =>
            {
                Self::DomainHyphen
            }
            Self::DomainEnding if colon => Self::DomainColon,
            Self::DomainEnding | Self::DomainPort if slash || class == Sign('#') => Self::Address,
            Self::DomainEnding | Self::DomainPort if query => Self::AddressInner,
            Self::DomainDot if class == Ending => Self::DomainEnding,
            Self::Scheme
            | Self::SlashScheme
            | Self::Domain
            | Self::DomainDot
            | Self::DomainHyphen
            | Self::DomainEnding
                if name =>
            {
                Self::Domain
            }
            Self::Domain | Self::DomainDot | Self::DomainEnding if class.is_local() => Self::Local,
            Self::DomainColon if class == Number => Self::DomainPort,
            Self::MailDot if class == Ending => Self::Mail,
            Self::MailDomain | Self::MailDot | Self::MailHyphen | Self::Mail if name => {
                Self::MailDomain
            }
            Self::MailDomain | Self::Mail if dot => Self::MailDot,
            Self::MailDomain | Self::Mail | Self::MailHyphen if hyphen => Self::MailHyphen,
            Self::SchemeColon if name || slash || query => Self::Address,
            Self::SlashSchemeColon if slash => Self::SlashSchemeSlash,
            Self::SlashSchemeSlash if slash => Self::Prefix,
            Self::Prefix if name || matches!(class, Sign(_) | Inner('%')) => Self::Address,
            Self::Address | Self::AddressInner => match class {
                Outside => return None,
                Inner(sign) => match BRACKETS.iter().position(|(open, _)| *open == sign) {
                    Some(pair) => Self::Open(pair),
                    None => Self::AddressInner,
                },
                _ => Self::Address,
            },
            Self::Open(pair) | Self::OpenAccepts(pair) | Self::OpenInner(pair) => match class {
                Outside => return None,
                Inner(sign) if sign == BRACKETS[pair].1 => Self::Address,
                Inner(_) => Self::OpenInner(pair),
                _ => Self::OpenAccepts(pair),
            },
            _ => return None,
        })
    }
}

/// What the web counts as white space around an address. Closing quotation
/// marks, dashes and the ellipsis lie in this range and end one too.
fn is_blank(character: char) -> bool {
    matches!(
        character,
        '\0'..=' '
            | '\u{a0}'
            | '\u{1680}'
            | '\u{180e}'
            | '\u{2000}'..='\u{2029}'
            | '\u{205f}'
            | '\u{3000}'
    )
}

fn is_picture(character: char) -> bool {
    matches!(character, '\u{1f300}'..='\u{1faff}' | '\u{2600}'..='\u{27bf}')
}

/// Letters and digits group into words; every other character stands alone.
fn tokens(text: &str) -> Vec<Token> {
    let mut found = Vec::new();
    let mut rest = text.char_indices().peekable();
    while let Some((start, first)) = rest.next() {
        let mut end = start + first.len_utf8();
        let mut take = |accepts: &dyn Fn(char) -> bool| {
            let mut taken = 0;
            while let Some((index, character)) = rest.next_if(|(_, next)| accepts(*next)) {
                end = index + character.len_utf8();
                taken += 1;
            }
            taken
        };
        let class = if first.is_ascii_digit() {
            take(&|next| next.is_ascii_digit());
            let letters = take(&|next| next.is_ascii_alphanumeric());
            if letters > 0 {
                Class::Name
            } else if take(&|next| next.is_alphabetic()) > 0 {
                take(&|next| !next.is_ascii_alphabetic() && next.is_alphanumeric());
                Class::Name
            } else {
                Class::Number
            }
        } else if first.is_ascii_alphabetic() {
            take(&|next| next.is_ascii_alphabetic());
            if take(&|next| next.is_ascii_alphanumeric()) > 0 {
                Class::Name
            } else {
                match text[start..end].to_ascii_lowercase().as_str() {
                    "mailto" | "file" => Class::Scheme,
                    "http" | "https" | "ftp" | "ftps" => Class::SlashScheme,
                    "localhost" => Class::Localhost,
                    word if ENDINGS.contains(word) => Class::Ending,
                    _ => Class::Name,
                }
            }
        } else if first.is_alphabetic() {
            take(&|next| !next.is_ascii() && next.is_alphabetic());
            if take(&|next| !next.is_ascii_alphabetic() && next.is_alphanumeric()) > 0 {
                Class::Name
            } else if ENDINGS.contains(&text[start..end]) {
                Class::Ending
            } else {
                Class::Name
            }
        } else if is_picture(first) {
            take(&|next| is_picture(next) || matches!(next, '\u{fe0f}' | '\u{200d}'));
            Class::Name
        } else if first.is_whitespace()
            || matches!(first, '\u{feff}' | '・' | OBJECT_REPLACEMENT_CHARACTER)
        {
            Class::Outside
        } else if matches!(first, '\'' | ':' | ',' | '.' | '!' | '%' | '?' | '"' | ';')
            || BRACKETS
                .iter()
                .any(|(open, close)| first == *open || first == *close)
        {
            Class::Inner(first)
        } else {
            Class::Sign(first)
        };
        found.push(Token {
            range: start..end,
            class,
        });
    }
    found
}

/// A part of the text, with where it leads when it is an address.
#[derive(Debug, PartialEq, Eq)]
pub(super) struct Part {
    pub(super) range: Range<usize>,
    pub(super) href: Option<String>,
}

/// The text cut into addresses and the words between them, in byte ranges.
pub(super) fn parts(text: &str) -> Vec<Part> {
    let tokens = tokens(text);
    let mut parts: Vec<Part> = Vec::new();
    let mut plain: Option<Range<usize>> = None;
    let mut cursor = 0;
    while cursor < tokens.len() {
        let mut state = State::Start;
        let mut accepted = None;
        for (index, token) in tokens.iter().enumerate().skip(cursor) {
            let Some(next) = state.next(token.class) else {
                break;
            };
            state = next;
            if state.accepts() {
                accepted = Some((index, state));
            }
        }
        let start = tokens[cursor].range.start;
        let Some((last, state)) = accepted else {
            let end = tokens[cursor].range.end;
            plain = Some(plain.map_or(start, |plain| plain.start)..end);
            cursor += 1;
            continue;
        };
        if let Some(range) = plain.take() {
            parts.push(Part { range, href: None });
        }
        let range = start..tokens[last].range.end;
        let value = &text[range.clone()];
        // A name and a colon at the start already say how to open it.
        let schemed = last > cursor
            && tokens[cursor].class != Class::Localhost
            && tokens[cursor + 1].class == Class::Inner(':');
        let href = if state.is_mail() {
            format!("mailto:{value}")
        } else if schemed {
            value.to_string()
        } else {
            format!("http://{value}")
        };
        parts.push(Part {
            range,
            href: Some(href),
        });
        cursor = last + 1;
    }
    if let Some(range) = plain {
        parts.push(Part { range, href: None });
    }
    parts
}

/// Whether an address found in text becomes a link by itself. Bare numbers and
/// single names do not.
fn links_itself(address: &str) -> bool {
    let scheme = address.split_once(':').filter(|(name, _)| {
        name.starts_with(|first: char| first.is_ascii_alphabetic())
            && name
                .chars()
                .all(|next| next.is_ascii_alphanumeric() || matches!(next, '+' | '.' | '-'))
    });
    if scheme.is_some_and(|(_, rest)| rest.starts_with("//") || !address.contains('@')) {
        return true;
    }
    let host = address.rsplit('@').next().unwrap_or(address);
    let host = host.split(['/', '?', '#', ':']).next().unwrap_or(host);
    let numbers: Vec<_> = host.split('.').collect();
    let is_number = numbers.len() == 4
        && numbers
            .iter()
            .all(|part| (1..=3).contains(&part.len()) && part.bytes().all(|b| b.is_ascii_digit()));
    host.contains('.') && !is_number
}

/// Whether an address is of a kind the system can open. Others stay words.
pub(super) fn can_open(href: &str) -> bool {
    let schemes = [
        "http", "https", "ftp", "ftps", "mailto", "tel", "callto", "sms", "xmpp",
    ];
    href.split_once(':')
        .is_some_and(|(scheme, _)| schemes.contains(&scheme.to_ascii_lowercase().as_str()))
}

/// The address a whole word is, alone or in round or square brackets.
fn address_in(word: &str) -> Option<Part> {
    let mut parts = parts(word);
    let index = match parts.as_slice() {
        [_] => 0,
        [open, _, close] => {
            let around = [&word[open.range.clone()], &word[close.range.clone()]].concat();
            matches!(around.as_str(), "()" | "[]").then_some(1)?
        }
        _ => return None,
    };
    let part = parts.swap_remove(index);
    (part.href.is_some() && links_itself(&word[part.range.clone()])).then_some(part)
}

/// Text that is one address and nothing else.
pub(super) fn whole_address(text: &str) -> Option<String> {
    let mut parts = parts(text);
    if parts.len() != 1 || !links_itself(text) {
        return None;
    }
    parts.pop()?.href
}

/// Link the word that ends at `end`, when it is an address and stands in
/// ordinary words without a link of its own.
pub(super) fn link_word_before(document: &RichDocument, end: usize) -> Option<RichDocument> {
    let block = document.block_at(end)?;
    if block.start >= end || block.node.as_element()?.kind == NodeKind::CodeBlock {
        return None;
    }
    let text: Vec<char> = document
        .text_in_range(block.start..end)
        .ok()?
        .chars()
        .map(|character| match character {
            OBJECT_REPLACEMENT_CHARACTER => ' ',
            character => character,
        })
        .collect();
    let last = text.iter().rposition(|character| !is_blank(*character))?;
    let first = text[..last]
        .iter()
        .rposition(|character| is_blank(*character))
        .map_or(0, |blank| blank + 1);
    let word: String = text[first..=last].iter().collect();
    let part = address_in(&word)?;
    let offset = |byte: usize| block.start + first + word[..byte].chars().count();
    link(
        document,
        offset(part.range.start)..offset(part.range.end),
        part.href?,
    )
}

/// Link every address in words that were just pasted.
pub(super) fn link_addresses(document: &RichDocument, range: Range<usize>) -> Option<RichDocument> {
    let mut linked = None;
    for block in document.blocks_in_range(range.clone()) {
        if block.kind.is_atom() || block.kind == NodeKind::CodeBlock {
            continue;
        }
        let start = block.range.start.max(range.start);
        let end = block.range.end.min(range.end);
        if start >= end {
            continue;
        }
        let Ok(text) = document.text_in_range(start..end) else {
            continue;
        };
        let offset = |byte: usize| start + text[..byte].chars().count();
        for part in parts(&text) {
            let Some(href) = part
                .href
                .filter(|_| links_itself(&text[part.range.clone()]))
            else {
                continue;
            };
            let place = offset(part.range.start)..offset(part.range.end);
            if let Some(next) = link(linked.as_ref().unwrap_or(document), place, href) {
                linked = Some(next);
            }
        }
    }
    linked
}

fn link(document: &RichDocument, range: Range<usize>, href: String) -> Option<RichDocument> {
    let taken = marks_in(document, &range)
        .iter()
        .any(|mark| matches!(mark.kind(), MarkKind::Link | MarkKind::Code));
    (!taken).then(|| mark_range(document, &range, Mark::Link { href }))
}

fn marks_in(document: &RichDocument, range: &Range<usize>) -> Vec<Mark> {
    let Some(block) = document.block_at(range.start) else {
        return Vec::new();
    };
    let Some(element) = block.node.as_element() else {
        return Vec::new();
    };
    let mut cursor = block.start;
    let mut marks = Vec::new();
    for word in words(element) {
        let end = cursor + word.len();
        if cursor < range.end && end > range.start {
            marks.extend(word.marks());
        }
        cursor = end;
    }
    marks
}

/// White space typed at the end of a link does not belong to it.
pub(super) fn unlink_space(
    document: &RichDocument,
    typed: &str,
    caret: usize,
) -> Option<RichDocument> {
    let blanks = trailing_space(typed);
    if blanks == 0 {
        return None;
    }
    let block = document.block_at(caret)?;
    let mut cursor = block.start;
    let mut inside = None;
    let mut goes_on = None;
    for word in words(block.node.as_element()?) {
        let end = cursor + word.len();
        let href = matches!(word.content, RunContent::Text(_))
            .then(|| link_of(&word.marks()))
            .flatten();
        if cursor < caret && end >= caret {
            inside = href.clone();
        }
        if cursor <= caret && end > caret {
            goes_on = href;
        }
        cursor = end;
    }
    let href = inside?;
    (goes_on.as_ref() != Some(&href)).then(|| unlink_range(document, &(caret - blanks..caret)))
}

fn link_of(marks: &[Mark]) -> Option<String> {
    marks.iter().find_map(|mark| match mark {
        Mark::Link { href } => Some(href.clone()),
        _ => None,
    })
}

/// How many characters of white space a text ends with.
pub(super) fn trailing_space(text: &str) -> usize {
    text.chars()
        .rev()
        .take_while(|next| is_blank(*next))
        .count()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[derive(serde::Deserialize)]
    struct Reference {
        addresses: Vec<Address>,
        passages: Vec<Passage>,
    }

    #[derive(serde::Deserialize)]
    struct Address {
        word: String,
        parts: Vec<(String, String)>,
    }

    #[derive(serde::Deserialize)]
    struct Passage {
        text: String,
        links: Vec<(String, String)>,
    }

    #[test]
    fn addresses_are_cut_out_of_words_as_the_web_editor_cuts_them() {
        let reference: Reference = serde_json::from_str(include_str!(
            "../../fixtures/editor/links-web-reference.json"
        ))
        .unwrap();
        let found = |text: &str| -> Vec<(String, String)> {
            parts(text)
                .into_iter()
                .map(|part| (text[part.range].to_string(), part.href.unwrap_or_default()))
                .collect()
        };
        let wrong: Vec<_> = reference
            .addresses
            .iter()
            .filter(|address| found(&address.word) != address.parts)
            .map(|address| {
                format!(
                    "{}\n  web    {:?}\n  native {:?}",
                    address.word,
                    address.parts,
                    found(&address.word)
                )
            })
            .collect();
        assert!(wrong.is_empty(), "{}", wrong.join("\n"));
        for passage in &reference.passages {
            let links: Vec<_> = found(&passage.text)
                .into_iter()
                .filter(|(_, href)| !href.is_empty())
                .collect();
            assert_eq!(links, passage.links, "{}", passage.text);
        }
    }
}
