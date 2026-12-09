// Each bracket marks one authored correction in the local demonstration manuscript.
export const standards = {
  grey: ["gray", "House spelling", "Field letters use American spelling."],
  towards: [
    "toward",
    "Directional terms",
    "Use the shorter form throughout this edition.",
  ],
  amongst: [
    "among",
    "Prepositions",
    "Use the plain form in field observations.",
  ],
  "in order to": [
    "to",
    "Word economy",
    "The infinitive already tells the reader why.",
  ],
  "mid-day": ["midday", "Compounds", "Write the time of day as one word."],
  metres: [
    "meters",
    "Units",
    "Use the publication’s spelling for metric units.",
  ],
  "per cent": [
    "percent",
    "Percentages",
    "Spell the unit as one word in running text.",
  ],
  "at the present time": [
    "now",
    "Time expressions",
    "Use a single word for the present moment.",
  ],
  colour: [
    "color",
    "Color terms",
    "Match the spelling in the accompanying plates.",
  ],
  "a.m.": ["am", "Clock style", "Omit periods in the field log’s time labels."],
} as const;
export type Term = keyof typeof standards;
export type QueueView = { by: "section" } | { by: "rule"; term?: Term };
export const sections = [
  [
    "First light",
    "At six [a.m.] the river lay flat beneath the wire.",
    "A [grey] heron stood at the bend.",
    "We edged [towards] the old gauge house.",
    "The brass plate sat two [metres] above the mud.",
    "I knelt [in order to] read the lowest notch.",
    "A snail had settled [amongst] the stamped figures.",
  ],
  [
    "The ferry slip",
    "The first ferry arrived at seven [a.m.] with the tide.",
    "A rope trailed [amongst] the reeds at its stern.",
    "Only ten [per cent] of the landing was dry.",
    "The pilot steered [towards] a strip of shingle.",
    "Her coat was the [colour] of a ripe plum.",
    "She expected the lower steps to show by [mid-day].",
  ],
  [
    "Gauge house",
    "Inside, the [grey] walls held last winter’s damp.",
    "A hand-drawn scale ran three [metres] up the door.",
    "The keeper turned a mirror [in order to] throw light inside.",
    "The flood mark was visible [at the present time].",
    "Its [colour] had deepened since our last visit.",
    "Humidity stood at eighty [per cent].",
  ],
  [
    "The reed beds",
    "By [mid-day] the wind had found the reeds.",
    "Ripples travelled [towards] the bank in pairs.",
    "We laid a string ten [metres] along the waterline.",
    "Small shells collected [amongst] the knots.",
    "I held the page flat [in order to] trace one.",
    "The shell left a [grey] crescent on the paper.",
  ],
  [
    "Survey stakes",
    "A stake set at five [a.m.] had almost disappeared.",
    "Its tip showed a little [colour] above the silt.",
    "We counted forty [per cent] fewer stakes on this bank.",
    "The current runs faster here [at the present time].",
    "Two sticks leaned [towards] the channel.",
    "We stepped back [in order to] see them against the sky.",
  ],
  [
    "Under the bridge",
    "At [mid-day] the bridge threw a narrow shadow.",
    "The arch rose eight [metres] above our boat.",
    "A [grey] feather caught on the oarlock.",
    "Someone had tied a bell [amongst] the iron struts.",
    "Its [colour] matched the rust on the bolts.",
    "It hangs silent [at the present time].",
  ],
  [
    "The upper bank",
    "The recorder had started at four [a.m.] sharp.",
    "Its needle swung [towards] the red line as a train passed.",
    "We cut the gain by twenty [per cent].",
    "I waited [in order to] hear the birds again.",
    "A thrush called from [amongst] the willows.",
    "It was scarcely five [metres] away.",
  ],
  [
    "Last crossing",
    "The [mid-day] figures were still chalked on the pier.",
    "A [grey] cloud folded over the western bank.",
    "The last patch of [colour] faded from the water.",
    "The pilot turned [towards] the house lights.",
    "Only five [per cent] of the sky remained clear.",
    "The old lamp is our only landmark [at the present time].",
  ],
];
export const findings = sections
  .flatMap(([section, ...lines], page) =>
    lines.map((line) => {
      const match = /^(.*?)\[([^\]]+)\](.*)$/.exec(line);
      if (!match || !Object.hasOwn(standards, match[2]))
        throw new Error("Invalid sample passage: " + line);
      const term = match[2] as Term;
      return {
        section,
        page,
        lead: match[1],
        term,
        tail: match[3],
        standard: standards[term],
      };
    }),
  )
  .map((f, id) => ({ ...f, id }));
export const longProofCount = findings.length;

export type RuleWording = Partial<Record<Term, string>>;
export type AppliedCopy = Partial<Record<number, string>>;
export interface BatchDraft {
  active: Term;
  ids: number[];
  reviewed: Term[];
  wording: RuleWording;
  from: "note" | "queue";
}

export function preferredWording(term: Term, rules: RuleWording) {
  return rules[term] ?? standards[term][0];
}

export function validWording(term: Term, value: string) {
  return value.trim().length > 0 && value.trim() !== term;
}

const sampleRuleKey = "twyne:sample:river-survey:wording:";
export function readSampleRules(): RuleWording {
  const result: RuleWording = {};
  try {
    for (const term of Object.keys(standards) as Term[]) {
      const saved = localStorage.getItem(sampleRuleKey + term);
      if (saved && validWording(term, saved)) result[term] = saved.trim();
    }
  } catch {
    /* The sample also works in memory when storage is unavailable. */
  }
  return result;
}
export function saveSampleRule(term: Term, value: string) {
  try {
    localStorage.setItem(sampleRuleKey + term, value);
    return true;
  } catch {
    return false;
  }
}
