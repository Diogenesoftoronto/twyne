/**
 * What a sentence says is so: who sees whom, how many steps, which side the
 * door is on, whether it is shut.
 *
 * Found by rule, and cautious on purpose. A sentence that is a guess, a
 * memory, a condition or speech claims nothing, and a pronoun that could be
 * two people is left alone. Missing a claim costs the writer nothing; a false
 * one costs their trust.
 */
import { findMentions, type StoryName } from "../story/names";
import type { BodyPart } from "./build";
import type { Voice } from "./hear";
import type { Leaf, Pose, Pronoun, SetPlan } from "./model";
import type { PageLine } from "./page";
import { meantBy, phrasesIn } from "./tray";

export interface Cast {
  names: readonly StoryName[];
  says: ReadonlyMap<string, Pronoun>;
  /** Everybody who could be meant in this scene. */
  people: ReadonlySet<string>;
  plan: SetPlan;
}

export interface Ref {
  from: number;
  to: number;
  id: string | null;
  person: boolean;
  /** Names can be either; a pronoun says which it is. */
  role: "subject" | "object" | "any";
  part?: BodyPart;
  /** Nobody in the scene is known to be called this yet. */
  asks?: Pronoun;
}

interface Said {
  line: number;
  from: number;
  to: number;
}

export type Claim = Said &
  (
    | { kind: "sees"; who: Ref; what: Ref }
    | { kind: "unseen"; who: Ref; what: Ref }
    | { kind: "hears"; who: Ref; what: Ref; voice: Voice; words: boolean }
    | { kind: "unheard"; who: Ref; what: Ref }
    | { kind: "reaches"; who: Ref; what: Ref }
    | { kind: "distance"; who: Ref; what: Ref; steps?: number; metres?: number }
    | { kind: "crossed"; who: Ref; steps: number }
    | {
        kind: "side";
        who: Ref;
        what: Ref;
        side: "left" | "right" | "behind" | "front";
      }
    | {
        kind: "at";
        who: Ref;
        what: Ref;
        near: number;
        pose?: Pose;
        moves: boolean;
      }
    | { kind: "sun in eyes"; who: Ref }
    | { kind: "sun on"; what: Ref }
    | { kind: "hour"; hour: PageHour }
    | { kind: "leaf"; what: Ref; leaf: Leaf }
  );

/* ── Who is meant ───────────────────────────────────────────────── */

const PRONOUNS: Record<
  string,
  { says: Pronoun; role: "subject" | "object" | "owner" }
> = {
  he: { says: "he", role: "subject" },
  him: { says: "he", role: "object" },
  his: { says: "he", role: "owner" },
  she: { says: "she", role: "subject" },
  her: { says: "she", role: "object" },
  they: { says: "they", role: "subject" },
  them: { says: "they", role: "object" },
  their: { says: "they", role: "owner" },
  i: { says: "I", role: "subject" },
  me: { says: "I", role: "object" },
  my: { says: "I", role: "owner" },
};
const PRONOUN =
  /(?<![\p{L}’'])(?:[Hh]e|[Hh]im|[Hh]is|[Ss]he|[Hh]er|[Tt]hey|[Tt]hem|[Tt]heir|I|[Mm]e|[Mm]y)(?![\p{L}])(?!['’](?!s\b)\p{L})/gu;

const PARTS: Record<string, BodyPart> = Object.fromEntries(
  (
    [
      [
        "hands",
        "hand hands finger fingers fist fists palm palms wrist wrists arm arms sleeve sleeves elbow",
      ],
      [
        "head",
        "face eyes eye mouth lips hair head cheek cheeks smile expression ear ears brow gaze",
      ],
      ["chest", "chest back shoulder shoulders neck throat coat collar"],
      [
        "legs",
        "foot feet knee knees boot boots shoe shoes leg legs ankle ankles",
      ],
    ] as const
  ).flatMap(([part, nouns]) => nouns.split(" ").map((noun) => [noun, part])),
);

/** After "her": what shows the word stands for a person, not for an owner. */
const NOT_OWNED =
  /^(?:\s*(?:$|[.,;:!?)—–])|\s+(?:in|on|at|to|from|by|with|and|as|but|or|for|through|across|over|into|onto|out|up|down|away|back|again|now|then|there|here|behind|beside|before|after|under|near|toward|towards|against|along|past|where|when|while|until|cross|go|leave|turn|come|stand|sit|walk|run|reach|take|move|open|close|shut|lift|put|smile|look|fall|kneel|lean|wait|watch|pull|push|pick|drop|step|enter|\p{Ll}+(?:ing|ly))(?!\p{L}))/u;

const people = (cast: Cast) =>
  cast.names.filter(
    (name) => name.kind === "person" && cast.people.has(name.id),
  );

const SUBJECT = /^(?:she|he|they)$/;
const SELF = /(?<!\p{L})(him|her|them)sel(?:f|ves)(?!\p{L})/giu;

/** What the page calls people, where it is plain. Anything less is asked. */
export function saysOnPage(
  lines: readonly PageLine[],
  names: readonly StoryName[],
): Map<string, Pronoun> {
  const persons = names.filter((name) => name.kind === "person");
  const says = new Map<string, Pronoun>();
  const tally = new Map<string, Record<string, number>>();
  const vote = (id: string, pronoun: Pronoun, worth: number) => {
    const counts = tally.get(id) ?? {};
    counts[pronoun] = (counts[pronoun] ?? 0) + worth;
    tally.set(id, counts);
  };
  const settle = () => {
    for (const [id, counts] of tally) {
      const total = Object.values(counts).reduce((sum, n) => sum + n, 0);
      const [most, n] = Object.entries(counts).sort((p, q) => q[1] - p[1])[0];
      if (n >= 2 && n / total >= 0.75) says.set(id, most as Pronoun);
    }
  };
  const named = lines.map((line) => findMentions(line.narration, persons));
  // First what one sentence says of the only person it names.
  lines.forEach(({ narration }, n) => {
    const [first] = named[n];
    if (!first || new Set(named[n].map((each) => each.id)).size > 1) return;
    for (const [, who] of narration.matchAll(SELF))
      vote(first.id, PRONOUNS[who.toLowerCase()].says, 4);
    for (const found of narration.matchAll(PRONOUN)) {
      const word = found[0].toLowerCase();
      const { says: pronoun } = PRONOUNS[word];
      if (pronoun === "I" || found.index < first.to) continue;
      const before = narration.slice(first.to, found.index);
      // "with her coat still buttoned", "sat down, and he did not look up".
      if (/\b(?:with|in|on|off|into) $/i.test(before))
        vote(first.id, pronoun, 2);
      else if (
        SUBJECT.test(word) &&
        /(?:,|\band|\bbut) (?:then )?$/i.test(before)
      )
        vote(first.id, pronoun, 2);
    }
  });
  settle();
  // Then the sentences after it, unless somebody else here is called that.
  const taken = new Set(says.values());
  let last: string | null = null;
  let since = 0;
  lines.forEach(({ narration }, n) => {
    const ids = new Set(named[n].map((mention) => mention.id));
    if (ids.size > 1) last = null;
    else if (ids.size === 1) [last, since] = [named[n][0].id, 0];
    if (!last || since++ >= 4 || says.has(last)) return;
    for (const found of narration.matchAll(PRONOUN)) {
      const { says: pronoun } = PRONOUNS[found[0].toLowerCase()];
      if (pronoun === "I" || taken.has(pronoun)) continue;
      if (named[n].length && found.index < named[n][0].from) continue;
      vote(last, pronoun, 1);
    }
  });
  settle();
  return says;
}

function whoIs(
  lines: readonly PageLine[],
  n: number,
  offset: number,
  says: Pronoun,
  cast: Cast,
  not?: string | null,
): Pick<Ref, "id" | "asks"> {
  const everyone = people(cast);
  const fitting = new Set(
    everyone
      .filter(({ id }) => id !== not && cast.says.get(id) === says)
      .map(({ id }) => id),
  );
  if (says === "I")
    return fitting.size === 1
      ? { id: [...fitting][0] }
      : { id: null, asks: "I" };
  let unknown = false;
  for (let back = n; back >= Math.max(0, n - 12); back--) {
    const here = findMentions(lines[back].narration, everyone).filter(
      (mention) => mention.id !== not && (back < n || mention.to <= offset),
    );
    const fits = new Set(
      here.map(({ id }) => id).filter((id) => fitting.has(id)),
    );
    if (fits.size === 1) return { id: [...fits][0] };
    if (fits.size > 1) return { id: null };
    unknown ||= here.some(({ id }) => !cast.says.has(id));
  }
  if (fitting.size === 1) return { id: [...fitting][0] };
  return !fitting.size && unknown ? { id: null, asks: says } : { id: null };
}

/** Everybody and everything on the plan this sentence names. */
export function refsIn(
  lines: readonly PageLine[],
  n: number,
  cast: Cast,
): Ref[] {
  const text = lines[n].narration;
  const refs: Ref[] = [];
  const part = (after: number): { part: BodyPart; to: number } | null => {
    const found =
      /^\s+(?:(?:left|right|own|two|both|\p{Ll}+(?:ed|y))\s+)?(\p{Ll}+)/u.exec(
        text.slice(after),
      );
    const which = found && PARTS[found[1]];
    return which ? { part: which, to: after + found[0].length } : null;
  };
  for (const { id, from, to } of findMentions(text, people(cast))) {
    const owned = /^['’]s?(?!\p{L})/u.exec(text.slice(to));
    if (!owned) refs.push({ from, to, id, person: true, role: "any" });
    else {
      const of = part(to + owned[0].length);
      if (of)
        refs.push({
          from,
          to: of.to,
          id,
          person: true,
          role: "object",
          part: of.part,
        });
    }
  }
  for (const found of text.matchAll(PRONOUN)) {
    const { says, role } = PRONOUNS[found[0].toLowerCase()];
    const from = found.index;
    const to = from + found[0].length;
    if (refs.some((ref) => from < ref.to && to > ref.from)) continue;
    const who = whoIs(lines, n, from, says, cast);
    const of = role === "owner" || says === "she" ? part(to) : null;
    if (of && role !== "subject")
      refs.push({
        from,
        to: of.to,
        person: true,
        role: "object",
        part: of.part,
        ...who,
      });
    else if (role === "subject")
      refs.push({ from, to, person: true, role, ...who });
    else if (
      role === "object" &&
      (found[0].toLowerCase() !== "her" || NOT_OWNED.test(text.slice(to)))
    )
      refs.push({ from, to, person: true, role, ...who });
  }
  for (const phrase of phrasesIn(text)) {
    if (
      refs.some(
        (ref) =>
          phrase.from < ref.to && phrase.to > ref.from && ref.to >= phrase.to,
      )
    )
      continue;
    const meant = meantBy(cast.plan, phrase);
    if (meant.length)
      refs.push({
        from: phrase.from,
        to: phrase.to,
        // Two doors and only "the door": no telling, unless one was named better.
        id: meant.length === 1 || phrase.adjectives.length ? meant[0] : null,
        person: false,
        role: "any",
      });
  }
  for (const name of cast.names) {
    if (name.kind !== "thing") continue;
    const piece = cast.plan.pieces.find((item) => item.name === name.name);
    if (!piece) continue;
    for (const { from, to } of findMentions(text, [name]))
      if (!refs.some((ref) => from < ref.to && to > ref.from))
        refs.push({ from, to, id: piece.id, person: false, role: "any" });
  }
  return refs.sort((p, q) => p.from - q.from);
}

/* ── Clauses ────────────────────────────────────────────────────── */

const HELPERS =
  /^(?:could|can|had|has|have|was|were|is|are|am|just|then|still|only|now|also|even|almost|already|always|at|last|once|\p{Ll}+ly)$/u;
const JOINS =
  /(?:^|[,;:—–]|(?<!\p{L})(?:and|but|then|as|when|while|where|until|before|after|because|so|that|or))$/iu;
/** Not something that is so: a guess, a wish, a memory, or a denial. */
const SUPPOSED =
  /(?<!\p{L})(?:if|whether|unless|would|might|may|should|must have|as though|as if|imagined|remembered|dreamed|wished|hoped|supposed|pretended|wondered|used to|had once)(?!\p{L})/iu;
const DENIED = /(?<!\p{L})(?:never|not)(?!\p{L})|n[’']t(?!\p{L})/iu;

function subjectOf(
  refs: readonly Ref[],
  text: string,
  verb: number,
): Ref | null {
  let head = text.slice(0, verb).trimEnd();
  for (;;) {
    const word = /[\p{L}’'-]+$/u.exec(head);
    if (!word || !HELPERS.test(word[0].toLowerCase())) break;
    head = head.slice(0, word.index).trimEnd();
  }
  const able = refs.filter(
    (ref) => ref.person && !ref.part && ref.role !== "object",
  );
  const direct = able.find((ref) => ref.to === head.length);
  if (direct) return direct;
  if (!JOINS.test(head)) return null;
  return (
    able
      .filter(
        (ref) =>
          ref.to <= head.length &&
          (ref.role === "subject" ||
            JOINS.test(text.slice(0, ref.from).trimEnd())),
      )
      .pop() ?? null
  );
}

function clauseEnd(text: string, from: number): number {
  const stop = /[.;:!?—–]|,|\s(?:and|but|while|because|until|so)\s/u.exec(
    text.slice(from),
  );
  return stop ? from + stop.index : text.length;
}

function objectOf(
  refs: readonly Ref[],
  text: string,
  after: number,
  { reach = 5, thing = false }: { reach?: number; thing?: boolean } = {},
): Ref | null {
  const end = clauseEnd(text, after);
  const next = refs.find((ref) => ref.from >= after);
  if (!next || next.from > end || next.role === "subject") return null;
  if (thing && next.person) return null;
  return text.slice(after, next.from).split(/\s+/).filter(Boolean).length <=
    reach
    ? next
    : null;
}

/** "he saw her": the second can never be the first. */
function notHim(
  ref: Ref,
  subject: Ref,
  lines: readonly PageLine[],
  n: number,
  cast: Cast,
): Ref | null {
  if (ref.id === null || ref.id !== subject.id) return ref;
  const word =
    /^\p{L}+/u.exec(lines[n].narration.slice(ref.from))?.[0].toLowerCase() ??
    "";
  const pronoun = PRONOUNS[word];
  // "She raised her hand": her own.
  if (!pronoun || ref.part) return null;
  const other = whoIs(lines, n, ref.from, pronoun.says, cast, subject.id);
  return other.id ? { ...ref, ...other } : null;
}

/* ── Numbers and hours ──────────────────────────────────────────── */

const NUMBER_WORDS =
  "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty".split(
    " ",
  );
const NUMBER = `(?:\\d+(?:\\.\\d+)?|half a dozen|a dozen|a couple of|${NUMBER_WORDS.slice(1).join("|")}|thirty|forty|fifty|a hundred|a)`;

function number(text: string): number {
  const word = text.toLowerCase().trim();
  if (/^\d/.test(word)) return Number(word);
  const fixed: Record<string, number> = {
    "half a dozen": 6,
    "a dozen": 12,
    "a couple of": 2,
    thirty: 30,
    forty: 40,
    fifty: 50,
    "a hundred": 100,
    a: 1,
  };
  return fixed[word] ?? NUMBER_WORDS.indexOf(word);
}

const METRES: Record<string, number> = {
  foot: 0.3048,
  feet: 0.3048,
  yard: 0.9144,
  metre: 1,
  meter: 1,
};

export interface PageHour {
  /** The words, as the page has them. */
  label: string;
  /** Minutes after midnight, or the part of the day it names. */
  at?: number;
  part?:
    | "dawn"
    | "morning"
    | "noon"
    | "afternoon"
    | "evening"
    | "dusk"
    | "night"
    | "midnight";
}

const TIMES = NUMBER_WORDS.slice(1, 13).join("|");
const PARTS_OF_DAY: Record<string, PageHour["part"]> = {
  dawn: "dawn",
  daybreak: "dawn",
  sunrise: "dawn",
  morning: "morning",
  noon: "noon",
  midday: "noon",
  afternoon: "afternoon",
  evening: "evening",
  dusk: "dusk",
  twilight: "dusk",
  sunset: "dusk",
  nightfall: "dusk",
  night: "night",
  midnight: "midnight",
};
const DAYPART = Object.keys(PARTS_OF_DAY).join("|");
const MINUTES: Record<string, number> = {
  five: 5,
  ten: 10,
  quarter: 15,
  twenty: 20,
  "twenty-five": 25,
  half: 30,
};
/** "in the afternoon", "at night": which twelve hours it was. */
const HALF =
  /^\s*(?:,\s*)?(?:in the (morning|afternoon|evening)|at (night))(?!\p{L})/iu;
const HOURS: RegExp[] = [
  new RegExp(
    `(?<![\\p{L}-])(twenty-five|twenty|five|ten|quarter|half|\\d{1,2})(?:\\s+minutes)?\\s+(past|after|to|before)\\s+(${TIMES}|\\d{1,2})(?![\\p{L}\\d])(?!\\s+(?:minutes|hours|days|weeks|months|years|men|women|people|met(?:re|er)s|feet|yards|miles|inches|times|pounds|pages)\\b)`,
    "giu",
  ),
  new RegExp(`(?<!\\p{L})(${TIMES}|\\d{1,2})\\s+o[’']clock(?!\\p{L})`, "giu"),
  /(?<![\d:.])(\d{1,2})[:.](\d{2})(?:\s?([ap])\.?m\.?)?(?![\d:])/giu,
  /(?<![\d:.])(\d{1,2})\s?([ap])\.?m\.?(?!\p{L})/giu,
];
const DAY_WORDS: RegExp[] = [
  new RegExp(
    `(?<!\\p{L})(?:it was|was|it is)\\s+(?:nearly|almost|just|just after|past|still|already|only|early|late|now|about|a little after|a little before)?\\s*(?:the\\s+)?(?:early |late |middle of the )?(${DAYPART})(?!\\p{L})`,
    "giu",
  ),
  new RegExp(
    `(?<!\\p{L})(?:at|by|before|until)\\s+(dawn|daybreak|sunrise|noon|midday|dusk|twilight|sunset|nightfall|midnight)(?!\\p{L})`,
    "giu",
  ),
  new RegExp(
    `(?<!\\p{L})(?:[Tt]he|[Tt]hat|[Tt]his)\\s+(?:early |late |cold |grey |gray |warm |low )?(${DAYPART})\\s+(?:sun|sunlight|light|sky|air|heat|chill|had come|came|fell)(?!\\p{L})`,
    "gu",
  ),
];

/** The hours this sentence gives, in its own words. */
export function hoursIn(
  text: string,
): (PageHour & { from: number; to: number })[] {
  const found: (PageHour & { from: number; to: number })[] = [];
  const put = (match: RegExpMatchArray, hour: Omit<PageHour, "label">) => {
    const [from, to] = [match.index!, match.index! + match[0].length];
    if (!found.some((other) => from < other.to && to > other.from))
      found.push({ from, to, label: match[0], ...hour });
  };
  const value = (word: string) => number(word) % 12;
  // Without a word for the half of the day, the nearer twelve hours are meant.
  const clock = (match: RegExpMatchArray, at: number) => {
    const half = HALF.exec(text.slice(match.index! + match[0].length));
    if (!half) return put(match, { at });
    const after = half[1]?.toLowerCase();
    const late = half[2] ? at >= 300 : after !== "morning";
    put(match, { at: at + (late ? 720 : 0) + 1440 });
  };
  for (const match of text.matchAll(HOURS[0])) {
    const by = MINUTES[match[1].toLowerCase()] ?? Number(match[1]);
    if (by > 59 || value(match[3]) !== value(match[3])) continue;
    const way = /to|before/i.test(match[2]) ? -by : by;
    clock(match, (value(match[3]) * 60 + way + 720) % 720);
  }
  for (const match of text.matchAll(HOURS[1]))
    clock(match, value(match[1]) * 60);
  for (const match of text.matchAll(HOURS[2])) {
    const [hour, minutes] = [Number(match[1]), Number(match[2])];
    if (hour > 23 || minutes > 59) continue;
    const half = match[3]?.toLowerCase();
    put(match, {
      at: half
        ? (hour % 12) * 60 + minutes + (half === "p" ? 720 : 0) + 1440
        : hour * 60 +
          minutes +
          (hour > 12 || match[1].startsWith("0") ? 1440 : 0),
    });
  }
  for (const match of text.matchAll(HOURS[3]))
    put(match, {
      at:
        (Number(match[1]) % 12) * 60 +
        (match[2].toLowerCase() === "p" ? 720 : 0) +
        1440,
    });
  for (const pattern of DAY_WORDS)
    for (const match of text.matchAll(pattern))
      put(match, { part: PARTS_OF_DAY[match[1].toLowerCase()] });
  return found.sort((p, q) => p.from - q.from);
}

/* ── The claims ─────────────────────────────────────────────────── */

const word = (body: string) =>
  new RegExp(`(?<!\\p{L})(?:${body})(?!\\p{L})`, "giu");

const SEES = word(
  "saw|sees|(?:could|can) (?:just |still |clearly |now )?see|(?:was|were) able to see|watched|watches|(?:was|were) watching|noticed|spotted|glimpsed|caught sight of|(?:looked|was looking|were looking|stared|was staring|glanced|gazed|peered) (?:up |down |over |across |back |straight |out )?at|met",
);
const CANNOT_SEE = word(
  "(?:could|can) not (?:quite |even |yet )?(?:see|make out)|(?:could|ca)n[’']t (?:quite |even |yet )?(?:see|make out)|cannot (?:see|make out)",
);
const HEARS = word(
  "heard|hears|(?:could|can) (?:just |still |clearly |now )?hear|overheard|(?:listened|was listening) to",
);
const CANNOT_HEAR = word(
  "(?:could|can) not (?:quite |even )?hear|(?:could|ca)n[’']t (?:quite |even )?hear|cannot hear",
);
const SAYS_TO = word(
  "(whispered|murmured|muttered|breathed) (?:\\p{Ll}+ly )?(?:to|at)",
);
const TOUCHES = word(
  "touched|touches|took|takes|grabbed|gripped|seized|clutched|held|kissed|hugged|embraced|stroked|patted|slapped|punched|struck|picked up|(?:laid|put|rested) (?:a|his|her|their|my|one) (?:hand|arm|palm|fingers) (?:on|against|round|around|over)|reached (?:out )?for|leaned (?:on|against)",
);
const AT = word(
  "(stood|sat|knelt|lay|leaned|waited|crouched|slept|stopped|paused|stayed|hovered|(?:was|were) (?:standing|sitting|kneeling|lying|waiting|leaning)|was|were)(?: (?:up|down|back|still|there|alone|motionless|now|already|quietly))? (at|by|beside|near|next to|close to|in|on|under|against|in front of|before|behind)",
);
const TO = word(
  "(crossed|went|walked|moved|came|stepped|ran|hurried|returned|strode|limped|padded|retreated|backed|rushed|slipped|drifted|made (?:his|her|their|my) way)(?: (?:back|over|across|quickly|slowly|quietly|straight|out|up|down|away))* (to|as far as)",
);
const DOOR_NOUN = "(?:doors?|doorway|gate|window|hatch|shutters?)";
const DOOR_IS = new RegExp(
  `(?<!\\p{L})${DOOR_NOUN} (?:was|were|stood|hung|is|lay) (?:\\p{Ll}+ly |wide |still |half )?(open|ajar|shut|closed|locked|bolted)(?!\\p{L})`,
  "gu",
);
const DOOR_GOES = new RegExp(
  `(?<!\\p{L})${DOOR_NOUN} (?:\\p{Ll}+ly )?(opened|swung open|closed|shut|slammed|swung shut|clicked shut)(?!\\p{L})`,
  "gu",
);
const OPENS_DOOR = word("(opened|shut|closed|locked|bolted|slammed|unlatched)");
const LEAF: Record<string, Leaf> = {
  open: "open",
  opened: "open",
  unlatched: "open",
  "swung open": "open",
  ajar: "ajar",
};
const leafWord = (text: string): Leaf => LEAF[text.toLowerCase()] ?? "shut";

const POSES: [RegExp, Pose][] = [
  [/^(?:sat|w\w+ sitting)$/i, "sitting"],
  [/^(?:knelt|crouched|w\w+ kneeling)$/i, "kneeling"],
  [/^(?:lay|slept|w\w+ lying)$/i, "lying"],
];

function voiceIn(text: string): Voice {
  if (/whisper|breath/i.test(text)) return "whisper";
  if (/murmur|mutter|mumbl/i.test(text)) return "murmur";
  if (/footstep|steps\b/i.test(text)) return "step";
  if (/shout|scream|yell|\bcall/i.test(text)) return "shout";
  return "talk";
}

/** What this sentence claims about the place and the people in it. */
export function claimsIn(
  lines: readonly PageLine[],
  n: number,
  cast: Cast,
): Claim[] {
  const line = lines[n];
  if (!line) return [];
  const text = line.narration;
  const refs = refsIn(lines, n, cast);
  const claims: Claim[] = [];
  /** Said to be so. What denies something itself may follow another denial. */
  const real = (at: number, denies = false): boolean => {
    const start = Math.max(
      0,
      ...[..."—;:"].map((mark) => text.lastIndexOf(mark, at - 1) + 1),
    );
    const before = text.slice(start, at);
    return !SUPPOSED.test(before) && (denies || !DENIED.test(before));
  };
  const span = (from: number, to: number) => ({ line: n, from, to });
  const pair = (match: RegExpMatchArray, denies = false) => {
    const from = match.index!;
    const to = from + match[0].length;
    if (!real(from, denies)) return null;
    const who = subjectOf(refs, text, from);
    const found = objectOf(refs, text, to);
    const what = who && found && notHim(found, who, lines, n, cast);
    if (!who || !what) return null;
    return {
      who,
      what,
      from: Math.min(who.from, from),
      to: what.to,
      verb: match[0],
    };
  };

  for (const match of text.matchAll(CANNOT_SEE)) {
    const found = pair(match, true);
    if (found)
      claims.push({
        kind: "unseen",
        ...span(found.from, found.to),
        who: found.who,
        what: found.what,
      });
  }
  for (const match of text.matchAll(SEES)) {
    const found = pair(match);
    if (!found) continue;
    // "met her eyes", and not "met her at the station".
    if (
      /^met$/i.test(match[0]) &&
      !/(?:gaze|eyes?)$/i.test(text.slice(found.what.from, found.what.to))
    )
      continue;
    // A face in the glass is a reflection, and not a line across the room.
    if (/^\s+in the (?:mirror|glass|window)/u.test(text.slice(found.to)))
      continue;
    claims.push({
      kind: "sees",
      ...span(found.from, found.to),
      who: found.who,
      what: found.what,
    });
  }
  for (const match of text.matchAll(
    /(?<!\p{L})(?:hidden from|out of sight of)(?!\p{L})/giu,
  )) {
    const from = match.index;
    const what = refs.filter((ref) => ref.to <= from).pop();
    const who = objectOf(refs, text, from + match[0].length);
    if (what && who?.person && who.id !== what.id && real(from))
      claims.push({ kind: "unseen", ...span(what.from, who.to), who, what });
  }
  for (const match of text.matchAll(CANNOT_HEAR)) {
    const found = pair(match, true);
    if (found?.what.person)
      claims.push({
        kind: "unheard",
        ...span(found.from, found.to),
        who: found.who,
        what: found.what,
      });
  }
  for (const match of text.matchAll(HEARS)) {
    const found = pair(match);
    if (!found) continue;
    const heard = text.slice(found.from, clauseEnd(text, found.to));
    claims.push({
      kind: "hears",
      ...span(found.from, found.to),
      who: found.who,
      what: found.what,
      voice: voiceIn(heard),
      words: /overheard|listen/i.test(found.verb),
    });
  }
  for (const match of text.matchAll(SAYS_TO)) {
    const found = pair(match);
    if (found?.what.person)
      claims.push({
        kind: "hears",
        ...span(found.from, found.to),
        who: found.what,
        what: found.who,
        voice: voiceIn(match[1]),
        words: true,
      });
  }
  for (const match of text.matchAll(TOUCHES)) {
    const found = pair(match);
    if (
      found &&
      !(
        found.what.part === "head" &&
        /gaze|smile|expression/.test(text.slice(found.what.from, found.what.to))
      )
    )
      claims.push({
        kind: "reaches",
        ...span(found.from, found.to),
        who: found.who,
        what: found.what,
      });
  }

  const units = "(steps?|paces?|strides?|feet|foot|yards?|met(?:re|er)s?)";
  const far = new RegExp(
    `(?<!\\p{L})(${NUMBER})\\s+(?:\\p{Ll}+\\s+)?${units}(?!\\p{L})`,
    "giu",
  );
  for (const match of text.matchAll(far)) {
    const [all, amount, unit] = match;
    const from = match.index;
    if (!real(from)) continue;
    const count = number(amount);
    const stepped = /^(?:step|pace|stride)/i.test(unit);
    if (count <= 0 || (count === 1 && stepped)) continue;
    const by = METRES[unit.toLowerCase().replace(/(?<!fee)s$/, "")];
    const measure = stepped
      ? { steps: /^stride/i.test(unit) ? count * 1.25 : count }
      : { metres: count * (by ?? 1) };
    const rest = text.slice(from + all.length);
    const before = refs.filter((ref) => ref.to <= from);
    const across = /(?:crossed|walked|across|covered)[^.;]*\bin\s*$/iu.test(
      text.slice(0, from),
    );
    const joined =
      /^\s+(?:away\s+)?(?:from|to|towards?|short of|behind)\s+/iu.exec(rest);
    if (across && stepped) {
      const who = [...before].reverse().find((ref) => ref.person && !ref.part);
      if (who)
        claims.push({
          kind: "crossed",
          ...span(who.from, from + all.length),
          who,
          steps: measure.steps!,
        });
    } else if (joined) {
      const what = objectOf(refs, text, from + all.length + joined[0].length, {
        reach: 1,
      });
      const who = [...before]
        .reverse()
        .find((ref) => ref.id !== what?.id && !ref.part);
      if (what && who)
        claims.push({
          kind: "distance",
          ...span(who.from, what.to),
          who,
          what,
          ...measure,
        });
    } else if (/^\s+(?:away|off)(?!\p{L})/iu.test(rest)) {
      const [other, who] = [...before]
        .reverse()
        .filter((ref, i, all) => all.findIndex((r) => r.id === ref.id) === i);
      if (other && who)
        claims.push({
          kind: "distance",
          ...span(who.from, from + all.length),
          who,
          what: other,
          ...measure,
        });
    }
  }

  const sides =
    /(?<!\p{L})(?:on|to|at)\s+(his|her|their|my|\p{Lu}\p{L}+['’]s)\s+(left|right)(?!\s+(?:hand|arm|foot|eye|side of|shoulder|leg|knee|cheek))(?!\p{L})|(?<!\p{L})(behind|in front of)\s+(him|her|them|me|\p{Lu}\p{L}+)(?!['’\p{L}])/giu;
  for (const match of text.matchAll(sides)) {
    const from = match.index;
    const to = from + match[0].length;
    if (!real(from)) continue;
    const owner = match[1] ?? match[4];
    const ownerAt =
      from +
      match[0]
        .toLowerCase()
        .indexOf(owner.toLowerCase(), match[1] ? 2 : match[3].length);
    const pronoun = PRONOUNS[owner.toLowerCase()];
    const who: Ref | undefined = pronoun
      ? {
          from: ownerAt,
          to: ownerAt + owner.length,
          person: true,
          role: "object",
          ...whoIs(lines, n, from, pronoun.says, cast),
        }
      : (refs.find((ref) => ref.person && ref.from === ownerAt) ??
        findMentions(text, people(cast))
          .filter((mention) => mention.from === ownerAt)
          .map(
            (mention): Ref => ({ ...mention, person: true, role: "object" }),
          )[0]);
    if (!who) continue;
    const near = refs.filter(
      (ref) => !ref.person || (ref.id !== who.id && !ref.part),
    );
    const before = near.filter((ref) => ref.to <= from).pop();
    const after = near.find((ref) => ref.from >= to);
    const opens = !text.slice(0, from).trim();
    const what = opens
      ? after
      : before && from - before.to < 26
        ? before
        : undefined;
    if (!what || (opens && what.from - to > 24)) continue;
    const side = match[2]
      ? (match[2].toLowerCase() as "left" | "right")
      : /^behind/i.test(match[3])
        ? "behind"
        : "front";
    claims.push({
      kind: "side",
      ...span(Math.min(from, what.from), Math.max(to, what.to)),
      who,
      what,
      side,
    });
  }

  for (const [pattern, moves] of [
    [AT, false],
    [TO, true],
  ] as const)
    for (const match of text.matchAll(pattern)) {
      const from = match.index;
      const to = from + match[0].length;
      if (!real(from)) continue;
      const who = subjectOf(refs, text, from);
      const what = objectOf(refs, text, to, { reach: 1 });
      if (!who || !what || what.part || what.id === who.id) continue;
      // "in front of" and "behind" somebody is a side, and has been read.
      if (what.person && /front|behind/.test(match[2])) continue;
      const pose = POSES.find(([is]) => is.test(match[1]))?.[1];
      claims.push({
        kind: "at",
        ...span(who.from, what.to),
        who,
        what,
        near: /near|front|behind|before|close/.test(match[2]) ? 2 : 1.1,
        ...(pose ? { pose } : {}),
        moves,
      });
    }

  for (const match of text.matchAll(
    /(?<!\p{L})[Ss]un(?:light|shine)?(?!\p{L})[^.;]*?\b(?:in|into)\s+(his|her|their|my|\p{Lu}\p{L}+['’]s)\s+(?:face|eyes)/gu,
  )) {
    const who = refs.find(
      (ref) =>
        ref.person &&
        ref.part === "head" &&
        ref.to === match.index + match[0].length,
    );
    if (who && real(match.index))
      claims.push({ kind: "sun in eyes", ...span(match.index, who.to), who });
  }
  for (const match of text.matchAll(
    /(?<!\p{L})[Ss]un(?:light|shine)?\s+(?:\p{Ll}+ly\s+)?(?:fell|lay|came|poured|streamed|slanted|spilled|spread|shone|struck|caught|warmed|reached|crept)\s+(?:\p{Ll}+ly\s+)?(?:(?:in )?(?:across|on|onto|over|through|at|into|along|by)\s+)?/gu,
  )) {
    const what = objectOf(refs, text, match.index + match[0].length, {
      reach: 1,
    });
    if (what && !what.part && real(match.index))
      claims.push({ kind: "sun on", ...span(match.index, what.to), what });
  }
  for (const hour of hoursIn(text))
    if (real(hour.from))
      claims.push({ kind: "hour", ...span(hour.from, hour.to), hour });

  const doorAt = (at: number) =>
    refs.find(
      (ref) =>
        !ref.person &&
        ref.from <= at &&
        ref.to >= at &&
        cast.plan.openings.some((o) => o.id === ref.id),
    );
  for (const pattern of [DOOR_IS, DOOR_GOES])
    for (const match of text.matchAll(pattern)) {
      const what = doorAt(match.index + 1);
      if (what && real(match.index))
        claims.push({
          kind: "leaf",
          ...span(what.from, match.index + match[0].length),
          what,
          leaf: leafWord(match[1]),
        });
    }
  for (const match of text.matchAll(OPENS_DOOR)) {
    const to = match.index + match[0].length;
    const what = objectOf(refs, text, to, { reach: 0, thing: true });
    if (
      !what ||
      !doorAt(what.to) ||
      !real(match.index) ||
      !subjectOf(refs, text, match.index)
    )
      continue;
    claims.push({
      kind: "leaf",
      ...span(match.index, what.to),
      what,
      leaf: leafWord(match[1]),
    });
  }
  return claims;
}
