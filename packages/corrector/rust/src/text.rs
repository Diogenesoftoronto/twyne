//! Characters. The corrector reads UTF-8 bytes and knows letters by range, not
//! by a Unicode table, so that this engine and the Blood one agree exactly.

/// The code point at `i` and how many bytes it takes. Broken bytes read as
/// U+FFFD, one at a time.
pub fn decode(text: &[u8], i: usize) -> (u32, usize) {
    let a = text[i] as u32;
    if a < 0x80 {
        return (a, 1);
    }
    let next = |k: usize| -> u32 {
        match text.get(i + k) {
            Some(&b) if b & 0xC0 == 0x80 => (b & 0x3F) as u32,
            _ => u32::MAX,
        }
    };
    if (0xC2..0xE0).contains(&a) {
        let b = next(1);
        if b != u32::MAX {
            return ((a & 0x1F) << 6 | b, 2);
        }
    } else if (0xE0..0xF0).contains(&a) {
        let (b, c) = (next(1), next(2));
        if b != u32::MAX && c != u32::MAX {
            return ((a & 0x0F) << 12 | b << 6 | c, 3);
        }
    } else if (0xF0..0xF5).contains(&a) {
        let (b, c, d) = (next(1), next(2), next(3));
        if b != u32::MAX && c != u32::MAX && d != u32::MAX {
            return ((a & 0x07) << 18 | b << 12 | c << 6 | d, 4);
        }
    }
    (0xFFFD, 1)
}

/// The code point that ends just before `i`, or 0 at the start.
pub fn decode_before(text: &[u8], i: usize) -> u32 {
    if i == 0 {
        return 0;
    }
    let mut at = i - 1;
    while at > 0 && i - at < 4 && text[at] & 0xC0 == 0x80 {
        at -= 1;
    }
    decode(text, at).0
}

pub fn push_char(out: &mut Vec<u8>, c: u32) {
    if c < 0x80 {
        out.push(c as u8);
    } else if c < 0x800 {
        out.push(0xC0 | (c >> 6) as u8);
        out.push(0x80 | (c & 0x3F) as u8);
    } else if c < 0x10000 {
        out.push(0xE0 | (c >> 12) as u8);
        out.push(0x80 | (c >> 6 & 0x3F) as u8);
        out.push(0x80 | (c & 0x3F) as u8);
    } else {
        out.push(0xF0 | (c >> 18) as u8);
        out.push(0x80 | (c >> 12 & 0x3F) as u8);
        out.push(0x80 | (c >> 6 & 0x3F) as u8);
        out.push(0x80 | (c & 0x3F) as u8);
    }
}

pub fn is_space(c: u32) -> bool {
    matches!(c, 0x20 | 0x09 | 0x0A | 0x0B | 0x0C | 0x0D | 0xA0 | 0x1680 | 0x202F | 0x205F | 0x3000)
        || (0x2000..=0x200B).contains(&c)
}

pub fn is_digit(c: u32) -> bool {
    (0x30..=0x39).contains(&c)
}

/// Latin letters: the ones English spelling is about, with their accents.
pub fn is_latin(c: u32) -> bool {
    (0x61..=0x7A).contains(&c)
        || (0x41..=0x5A).contains(&c)
        || ((0xC0..=0x24F).contains(&c) && c != 0xD7 && c != 0xF7)
        || (0x1E00..=0x1EFF).contains(&c)
        || (0xFB00..=0xFB06).contains(&c)
        || (0x300..=0x36F).contains(&c)
}

/// Letters of other scripts. A word with one of these is left alone.
pub fn is_foreign(c: u32) -> bool {
    (0x370..=0x1DFF).contains(&c) && c != 0x1680
        || (0x1F00..=0x1FFF).contains(&c)
        || (0x3040..=0xD7A3).contains(&c)
        || (0xF900..=0xFDFF).contains(&c) && !(0xFB00..=0xFB06).contains(&c)
        || (0xFE70..=0xFEFC).contains(&c)
        || (0x10000..=0x1EFFF).contains(&c)
        || (0x20000..=0x323AF).contains(&c)
}

pub fn is_letter(c: u32) -> bool {
    is_latin(c) || is_foreign(c)
}

/// ' and the two curly single quotes, all of which people type as apostrophes.
pub fn is_apostrophe(c: u32) -> bool {
    matches!(c, 0x27 | 0x2019 | 0x2018 | 0x2BC)
}

pub fn lower(c: u32) -> u32 {
    if (0x41..=0x5A).contains(&c) || ((0xC0..=0xDE).contains(&c) && c != 0xD7) {
        return c + 0x20;
    }
    if c == 0x178 {
        return 0xFF;
    }
    // Latin Extended-A and -B come in pairs, capital first; which parity is the
    // capital changes twice along the way.
    if (0x139..=0x148).contains(&c) || (0x179..=0x17E).contains(&c) {
        return if c & 1 == 1 { c + 1 } else { c };
    }
    if (0x100..=0x177).contains(&c) && c != 0x130 && c != 0x131 && c != 0x138 {
        return c | 1;
    }
    if (0x1E00..=0x1EFF).contains(&c) && !(0x1E96..=0x1E9F).contains(&c) {
        return c | 1;
    }
    c
}

pub fn is_upper(c: u32) -> bool {
    lower(c) != c
}

pub fn upper(c: u32) -> u32 {
    if (0x61..=0x7A).contains(&c) || ((0xE0..=0xFE).contains(&c) && c != 0xF7) {
        return c - 0x20;
    }
    c
}

/// The plain letter under an accent, for the two alphabets English borrows
/// from. Everything else is returned as it is.
pub fn plain(c: u32) -> u32 {
    let p = match c {
        0xE0..=0xE5 | 0x101 | 0x103 | 0x105 | 0x1CE => b'a',
        0xE7 | 0x107 | 0x109 | 0x10B | 0x10D => b'c',
        0xF0 | 0x10F | 0x111 => b'd',
        0xE8..=0xEB | 0x113 | 0x115 | 0x117 | 0x119 | 0x11B => b'e',
        0x11D | 0x11F | 0x121 | 0x123 => b'g',
        0x125 | 0x127 => b'h',
        0xEC..=0xEF | 0x129 | 0x12B | 0x12D | 0x12F | 0x131 => b'i',
        0x135 => b'j',
        0x137 => b'k',
        0x13A | 0x13C | 0x13E | 0x140 | 0x142 => b'l',
        0xF1 | 0x144 | 0x146 | 0x148 => b'n',
        0xF2..=0xF6 | 0xF8 | 0x14D | 0x14F | 0x151 => b'o',
        0x155 | 0x157 | 0x159 => b'r',
        0x15B | 0x15D | 0x15F | 0x161 => b's',
        0x163 | 0x165 | 0x167 => b't',
        0xF9..=0xFC | 0x169 | 0x16B | 0x16D | 0x16F | 0x171 | 0x173 => b'u',
        0x175 => b'w',
        0xFD | 0xFF | 0x177 => b'y',
        0x17A | 0x17C | 0x17E => b'z',
        _ => return c,
    };
    p as u32
}

/// How a word is looked up: lower case, with one kind of apostrophe.
pub fn key_of(word: &[u8], out: &mut Vec<u8>) {
    out.clear();
    let mut i = 0;
    while i < word.len() {
        let (c, n) = decode(word, i);
        i += n;
        if is_apostrophe(c) {
            out.push(b'\'');
        } else if c != 0xAD {
            push_char(out, lower(c));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodes_what_it_encodes() {
        for c in ['a', 'é', '’', '—', '漢', '😀'] {
            let mut bytes = Vec::new();
            push_char(&mut bytes, c as u32);
            assert_eq!(bytes, c.to_string().as_bytes());
            assert_eq!(decode(&bytes, 0), (c as u32, bytes.len()));
            assert_eq!(decode_before(&bytes, bytes.len()), c as u32);
        }
        assert_eq!(decode(&[0xE2, 0x80], 0), (0xFFFD, 1));
        assert_eq!(decode(&[0xFF], 0), (0xFFFD, 1));
        assert_eq!(decode_before(b"", 0), 0);
    }

    #[test]
    fn lower_case_agrees_with_the_standard_library_for_latin() {
        for c in (0x41..=0x17E).chain(0x1E00..=0x1E95).chain(0x1EA0..=0x1EFF) {
            let ch = char::from_u32(c).unwrap();
            if !ch.is_alphabetic() || c == 0x130 {
                continue;
            }
            assert_eq!(lower(c), ch.to_lowercase().next().unwrap() as u32, "{ch}");
        }
    }

    #[test]
    fn keys_fold_case_and_apostrophes() {
        let mut key = Vec::new();
        key_of("Don’t".as_bytes(), &mut key);
        assert_eq!(key, b"don't");
        key_of("CAFÉ".as_bytes(), &mut key);
        assert_eq!(key, "café".as_bytes());
        key_of("co\u{AD}operate".as_bytes(), &mut key);
        assert_eq!(key, b"cooperate");
    }
}
