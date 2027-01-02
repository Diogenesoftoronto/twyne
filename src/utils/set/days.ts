/** The day of the year a page gives, in its own words. */
import type { SetDay } from "./model";

const MONTHS =
  "january february march april may june july august september october november december".split(
    " ",
  );
const MONTH =
  "January|February|March|April|May|June|July|August|September|October|November|December";
const ORDINALS =
  "first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth twentieth twenty-first twenty-second twenty-third twenty-fourth twenty-fifth twenty-sixth twenty-seventh twenty-eighth twenty-ninth thirtieth thirty-first".split(
    " ",
  );
const ORDINAL = [...ORDINALS].sort((a, b) => b.length - a.length).join("|");

const FEASTS: [RegExp, SetDay][] = [
  [/\bChristmas Eve\b/, { month: 12, day: 24 }],
  [/\bBoxing Day\b/, { month: 12, day: 26 }],
  [/\bChristmas\b/, { month: 12, day: 25 }],
  [/\bNew Year[’']s Eve\b/, { month: 12, day: 31 }],
  [/\bNew Year[’']s(?: Day)?\b/, { month: 1, day: 1 }],
  [/\b(?:Halloween|Hallowe[’']en|All Hallows)\b/, { month: 10, day: 31 }],
  [/\b(?:midsummer|the longest day)\b/i, { month: 6, day: 21 }],
  [/\b(?:midwinter|the shortest day)\b/i, { month: 12, day: 21 }],
];
const SEASONS: Record<string, [SetDay, SetDay, SetDay]> = {
  winter: [
    { month: 12, day: 5 },
    { month: 1, day: 15 },
    { month: 2, day: 20 },
  ],
  spring: [
    { month: 3, day: 20 },
    { month: 4, day: 20 },
    { month: 5, day: 20 },
  ],
  summer: [
    { month: 6, day: 10 },
    { month: 7, day: 15 },
    { month: 8, day: 25 },
  ],
  autumn: [
    { month: 9, day: 20 },
    { month: 10, day: 15 },
    { month: 11, day: 15 },
  ],
};

const DATED: RegExp[] = [
  new RegExp(
    `\\b(${ORDINAL}|\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MONTH})\\b`,
  ),
  new RegExp(
    `\\b(${MONTH})\\s+(?:the\\s+)?(${ORDINAL}|\\d{1,2})(?:st|nd|rd|th)?\\b(?!:)`,
  ),
];
const ABOUT = new RegExp(
  `(?:\\b(early|late|mid|the middle of|the end of|the beginning of|the start of|the first week of|the last week of)[ -](?:in )?|\\b(?:in|that|this|last|one|a|of|since|until|by|late|cold|wet|dark|grey|gray)\\s+)(${MONTH})\\b`,
  "i",
);
// "May" and "March" also start sentences that are about neither.
const BARE =
  /\b(January|February|April|June|July|August|September|October|November|December)\b/;
const SEASON =
  /\b(?:(early|late|mid|deep|the middle of|the end of|the beginning of|the start of)[ -](?:in )?(?:the )?|(?:in|that|the|this|a|one|all)\s+)(winter|spring|summer|autumn|fall)\b(?!\s+(?:of|from|out|in(?:to)?)\b)/i;

function part(word: string | undefined): 0 | 1 | 2 {
  if (!word) return 1;
  if (/late|end|last/i.test(word)) return 2;
  return /early|beginning|start|first/i.test(word) ? 0 : 1;
}

/** Null when the words give no day. South of the line the seasons turn over. */
export function dayIn(text: string, latitude = 51.5): SetDay | null {
  for (const [pattern, day] of FEASTS) if (pattern.test(text)) return day;
  for (const [n, pattern] of DATED.entries()) {
    const match = pattern.exec(text);
    if (!match) continue;
    const [said, name] = n ? [match[2], match[1]] : [match[1], match[2]];
    const day = /^\d/.test(said) ? Number(said) : ORDINALS.indexOf(said) + 1;
    if (day >= 1 && day <= 31)
      return { month: MONTHS.indexOf(name.toLowerCase()) + 1, day };
  }
  const about = ABOUT.exec(text);
  if (about && /^\p{Lu}/u.test(about[2]))
    return {
      month: MONTHS.indexOf(about[2].toLowerCase()) + 1,
      day: [5, 15, 25][part(about[1])],
    };
  const bare = BARE.exec(text);
  if (bare)
    return { month: MONTHS.indexOf(bare[1].toLowerCase()) + 1, day: 15 };
  const season = SEASON.exec(text);
  if (!season) return null;
  // "the fall" and "the spring" are as often a drop and a coil.
  if (/fall|spring/i.test(season[2]) && /^(?:the|a|one|all)\b/i.test(season[0]))
    return null;
  const name = /fall/i.test(season[2]) ? "autumn" : season[2].toLowerCase();
  const day = SEASONS[name][part(season[1])];
  return latitude < 0 ? { ...day, month: ((day.month + 5) % 12) + 1 } : day;
}

/** The first day the scene gives. */
export function dayOnPage(
  texts: readonly string[],
  latitude?: number,
): SetDay | null {
  for (const text of texts) {
    const day = dayIn(text, latitude);
    if (day) return day;
  }
  return null;
}
