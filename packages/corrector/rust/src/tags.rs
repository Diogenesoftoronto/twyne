//! Parts of speech.

/// Tags a word can have. The rest are points, and are never in doubt.
pub const WORDS: usize = 36;
pub const COUNT: usize = 44;

pub const CC: u8 = 0;
pub const CD: u8 = 1;
pub const DT: u8 = 2;
pub const EX: u8 = 3;
pub const FW: u8 = 4;
pub const IN: u8 = 5;
pub const JJ: u8 = 6;
pub const JJR: u8 = 7;
pub const JJS: u8 = 8;
pub const MD: u8 = 9;
pub const NN: u8 = 10;
pub const NNP: u8 = 11;
pub const NNPS: u8 = 12;
pub const NNS: u8 = 13;
pub const PDT: u8 = 14;
pub const PRP: u8 = 15;
/// my, your, his
pub const PRPS: u8 = 16;
pub const RB: u8 = 17;
pub const RBR: u8 = 18;
pub const RBS: u8 = 19;
pub const RP: u8 = 20;
pub const TO: u8 = 21;
pub const UH: u8 = 22;
pub const VB: u8 = 23;
pub const VBD: u8 = 24;
pub const VBG: u8 = 25;
pub const VBN: u8 = 26;
pub const VBP: u8 = 27;
pub const VBZ: u8 = 28;
pub const WDT: u8 = 29;
pub const WP: u8 = 30;
/// whose
pub const WPS: u8 = 31;
pub const WRB: u8 = 32;
/// Tom's, belonging to
pub const NPS: u8 = 33;
/// he's, they'll, who'd
pub const PRV: u8 = 34;
/// Tom's, for Tom is
pub const NVC: u8 = 35;
pub const STOP: u8 = 36;
pub const COMMA: u8 = 37;
pub const DASH: u8 = 38;
pub const COLON: u8 = 39;
pub const OPEN: u8 = 40;
pub const CLOSE: u8 = 41;
pub const BRACKET: u8 = 42;
pub const OTHER: u8 = 43;

/// The names, in order, for the rule files and for looking at things.
pub const NAMES: [&str; COUNT] = [
    "CC", "CD", "DT", "EX", "FW", "IN", "JJ", "JJR", "JJS", "MD", "NN", "NNP", "NNPS", "NNS", "PDT", "PRP", "PRP$", "RB",
    "RBR", "RBS", "RP", "TO", "UH", "VB", "VBD", "VBG", "VBN", "VBP", "VBZ", "WDT", "WP", "WP$", "WRB", "NPS", "PRV", "NVC",
    "STOP", "COMMA", "DASH", "COLON", "OPEN", "CLOSE", "BRACKET", "OTHER",
];
