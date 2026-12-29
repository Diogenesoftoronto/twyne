/**
 * The tray: what the page mentions that could be set down on the plan.
 *
 * A thing gets here by being named with "the", "a", "his" and so on in front of
 * a noun the property store knows. People and named things come from the
 * shared list of names. Each keeps every place the page says it.
 */
import { findMentions, type StoryName } from "../story/names";
import type { PageLine } from "./page";
import type { SetPlan } from "./model";
import { kindOfNoun, SET_NOUNS, type Nouned } from "./pieces";

export interface Mention {
  line: number;
  from: number;
  to: number;
}

export interface TrayItem {
  key: string;
  kind: Nouned | "person" | "place";
  name: string;
  nameId?: string;
  /** "three chairs" is three. */
  count: number;
  mentions: Mention[];
}

export interface Phrase {
  from: number;
  to: number;
  /** The noun it turns on, in the singular where that is what it means. */
  head: string;
  adjectives: string[];
  /** Without its article. */
  name: string;
  count: number;
}

const COUNTS: Record<string, number> = {
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  both: 2,
};
const JOINING = new Set(
  "of and or to in on at with was were is are had has have from by for as into onto over under that which who when where while but than then not be been it its so if out up down off upon behind beside before after near against along across through towards toward around about like without within between beyond past".split(
    " ",
  ),
);
const NOUNS = `(?:${[...SET_NOUNS].sort((a, b) => b.length - a.length).join("|")})(?:e?s)?`;
const PHRASE = new RegExp(
  `(?<![\\p{L}’'-])(?:([Tt]he|[Aa]n?|[Hh]is|[Hh]er|[Tt]heir|[Mm]y|[Oo]ur|[Ii]ts|[Yy]our|[Tt]his|[Tt]hat|[Oo]ne|[Aa]nother|[Tt]wo|[Tt]hree|[Ff]our|[Ff]ive|[Ss]ix|[Bb]oth)|\\p{Lu}\\p{L}+['’]s)\\s+((?:\\p{Ll}[\\p{L}’'-]*,?\\s+){0,3}?)(${NOUNS})(?![\\p{L}’'-])`,
  "gu",
);
const NEXT_NOUN = new RegExp(`^\\s+(${NOUNS})(?![\\p{L}’'-])`, "u");
/** Nouns that mean something else before "of": the table of contents. */
const NOT_BEFORE_OF = new Set(
  "table range column stage bar post screen bed pool stream seat key keys platform organ well door window hatch trunk".split(
    " ",
  ),
);

const SAME: Record<string, string> = {
  doors: "door",
  doorway: "door",
  gateway: "gate",
  windows: "window",
  casement: "window",
  curtains: "curtain",
  drapes: "curtain",
  drape: "curtain",
  staircase: "stairs",
  stairway: "stairs",
  shelves: "shelf",
  bookshelves: "bookshelf",
  fireplace: "hearth",
  grate: "hearth",
  fire: "hearth",
  couch: "sofa",
  settee: "sofa",
  keys: "key",
};

export function headOf(noun: string): string {
  const word = noun.toLocaleLowerCase();
  if (SAME[word]) return SAME[word];
  if (word === "stairs" || word === "steps") return word;
  const single = word
    .replace(/ches$|shes$|xes$/, (end) => end.slice(0, -2))
    .replace(/(?<!s)s$/, "");
  return SAME[single] ?? (kindOfNoun(single) ? single : word);
}

/** Every mention of something that could stand on a set. */
export function phrasesIn(text: string): Phrase[] {
  const found: Phrase[] = [];
  PHRASE.lastIndex = 0;
  for (let match = PHRASE.exec(text); match; match = PHRASE.exec(text)) {
    const [all, determiner = "", between] = match;
    let noun = match[3];
    let to = match.index + all.length;
    // "the window seat" turns on the seat.
    for (
      let next = NEXT_NOUN.exec(text.slice(to));
      next;
      next = NEXT_NOUN.exec(text.slice(to))
    ) {
      noun = next[1];
      to += next[0].length;
    }
    const words = between
      .toLocaleLowerCase()
      .split(/[\s,]+/)
      .filter(Boolean);
    if (words.some((word) => JOINING.has(word))) {
      // "the man by the table": start again from the article nearer the noun.
      PHRASE.lastIndex = match.index + 1;
      continue;
    }
    PHRASE.lastIndex = to;
    const head = headOf(noun);
    if (
      /^\s+of\b/u.test(text.slice(to)) &&
      NOT_BEFORE_OF.has(noun.toLocaleLowerCase())
    )
      continue;
    // "the two chairs" is two of them, and they are called chairs.
    const counted = COUNTS[words[0]] ? words[0] : "";
    const start = counted
      ? match.index +
        all.toLocaleLowerCase().indexOf(counted, determiner.length) +
        counted.length
      : determiner
        ? match.index + determiner.length
        : match.index + all.indexOf(" ");
    const name = text.slice(start, to).trim().replace(/\s+/gu, " ");
    const plural = head !== noun.toLocaleLowerCase() && /s$/.test(noun);
    found.push({
      from: match.index,
      to,
      head,
      adjectives: name
        .toLocaleLowerCase()
        .split(/[\s,]+/)
        .slice(0, -1),
      name,
      count: plural
        ? (COUNTS[counted || determiner.toLocaleLowerCase()] ?? 1)
        : 1,
    });
  }
  return found;
}

const agree = (a: readonly string[], b: readonly string[]): boolean =>
  !a.length || !b.length || a.some((word) => b.includes(word));

/** Everything on this page that could be put on the set, in the order it comes. */
export function trayOf(
  lines: readonly PageLine[],
  names: readonly StoryName[],
): TrayItem[] {
  const items = new Map<
    string,
    TrayItem & { head: string; adjectives: string[] }
  >();
  const byId = new Map(names.map((name) => [name.id, name]));
  lines.forEach((line, n) => {
    const named = findMentions(line.text, names);
    for (const { id, from, to } of named) {
      const name = byId.get(id)!;
      const known = items.get(id);
      if (known) known.mentions.push({ line: n, from, to });
      else
        items.set(id, {
          key: id,
          kind: name.kind,
          name: name.name,
          nameId: id,
          count: 1,
          mentions: [{ line: n, from, to }],
          head: "",
          adjectives: [],
        });
    }
    for (const phrase of phrasesIn(line.text)) {
      if (
        named.some(
          (m) =>
            m.from < phrase.to && m.to > phrase.from && m.from !== phrase.from,
        )
      )
        continue;
      const kind = kindOfNoun(phrase.head);
      if (!kind) continue;
      const at = { line: n, from: phrase.from, to: phrase.to };
      const same = [...items.values()]
        .reverse()
        .find(
          (item) =>
            item.head === phrase.head &&
            agree(item.adjectives, phrase.adjectives),
        );
      if (same) {
        same.mentions.push(at);
        same.count = Math.max(same.count, phrase.count);
        if (!same.adjectives.length && phrase.adjectives.length) {
          same.adjectives = phrase.adjectives;
          same.name = phrase.name;
        }
      } else {
        const key = `${kind}:${[...phrase.adjectives, phrase.head].join("-")}`;
        items.set(key, {
          key,
          kind,
          name: phrase.count > 1 ? phrase.head : phrase.name,
          count: phrase.count,
          mentions: [at],
          head: phrase.head,
          adjectives: phrase.adjectives,
        });
      }
    }
  });
  return [...items.values()].map(
    ({ key, kind, name, nameId, count, mentions }) => ({
      key,
      kind,
      name,
      ...(nameId ? { nameId } : {}),
      count,
      mentions,
    }),
  );
}

/** The things on a plan that these words could mean, best first. */
export function meantBy(
  plan: SetPlan,
  phrase: Pick<Phrase, "head" | "adjectives">,
): string[] {
  return [...plan.openings, ...plan.pieces]
    .flatMap((item) => {
      const words = item.name
        .toLocaleLowerCase()
        .split(/[^\p{L}-]+/u)
        .filter(Boolean);
      const head = headOf(words[words.length - 1] ?? "");
      const own = words.slice(0, -1);
      if (head !== phrase.head) return [];
      if (!agree(own, phrase.adjectives)) return [];
      const score = phrase.adjectives.filter((word) =>
        own.includes(word),
      ).length;
      return [{ id: item.id, score }];
    })
    .sort((p, q) => q.score - p.score)
    .map(({ id }) => id);
}

/** Does the plan already carry this? */
export function onPlan(plan: SetPlan, item: TrayItem): string[] {
  const words = item.name
    .toLocaleLowerCase()
    .split(/[\s,]+/)
    .filter(Boolean);
  return item.nameId
    ? plan.pieces
        .filter((piece) => piece.id === item.nameId || piece.name === item.name)
        .map((piece) => piece.id)
    : meantBy(plan, {
        head: headOf(words[words.length - 1] ?? ""),
        adjectives: words.slice(0, -1),
      });
}

const DOES =
  "said|says|asked|asks|replied|answered|whispered|murmured|shouted|called|cried|told|thought|knew|wondered|looked|turned|stood|sat|walked|went|came|crossed|leaned|knelt|waited|watched|saw|heard|smiled|laughed|nodded|sighed|took|put|held|reached|opened|closed|shut|stepped|was|had|did|could|would|felt|wanted|stared|glanced|shrugged|paused|ran|moved|pulled|pushed|picked|kept|found|began|tried|lifted";
const NAME =
  "(?:(?:Mr|Mrs|Ms|Mx|Dr|Father|Sister|Aunt|Uncle|Captain|Sergeant|Inspector)\\.?\\s+)?\\p{Lu}\\p{Ll}+(?:[-’']\\p{Lu}\\p{Ll}+)?(?:\\s\\p{Lu}\\p{Ll}+)?";
const DOING = new RegExp(
  `(?<![\\p{L}’'])(${NAME})(?:\\s(?:\\p{Ll}+ly|never|still|only|just|then))?\\s(?:${DOES})(?!\\p{L})`,
  "gu",
);
const SAID_BY = new RegExp(
  `(?:said|asked|replied|answered|whispered|murmured|shouted|called|cried)\\s(${NAME})(?![\\p{L}])`,
  "gu",
);
const NOT_NAMES = new Set(
  "He She They It I We You The A An His Her Their This That These Those There Here What Who When Where Why How And But Or So If Then Now Nobody Everybody Somebody Everyone Someone Nothing Everything Something Outside Inside Behind Above Below Beyond Monday Tuesday Wednesday Thursday Friday Saturday Sunday January February March April May June July August September October November December Yesterday Today Tomorrow Tonight God Perhaps Maybe Only Both Neither Each Another Not No Yes All One Two Three Even Still Later Once Never Always Rain Snow Sleet Hail Wind Fog Mist Frost Ice Water Fire Smoke Steam Dust Ash Mud Blood Sweat Tears Light Sunlight Moonlight Daylight Darkness Shadow Shadows Sun Heat Cold Thunder Lightning Clouds Stars Waves Leaves Silence Noise Music Laughter Voices Footsteps Traffic Night Morning Afternoon Evening Dawn Dusk Winter Summer Spring Autumn Fall Time Minutes Hours Days Weeks Months Years People Men Women Children Boys Girls Friends Strangers Neighbours Neighbors Passengers Soldiers Birds Gulls Crows Dogs Cats Flies Cars Boats Trains Money Work Food Bread Tea Coffee Wine Life Death Love Fear Grief Hope Anger Hunger Sleep Paint Paper Glass Coal Wood Iron".split(
    " ",
  ),
);

/** People the page seems to have that nobody has put on the list yet. */
export function likelyPeople(
  lines: readonly PageLine[],
  names: readonly StoryName[],
): { name: string; mentions: Mention[] }[] {
  const found = new Set<string>();
  for (const { narration } of lines)
    for (const pattern of [DOING, SAID_BY])
      for (const [, name] of narration.matchAll(pattern)) {
        const words = name.split(/\s+/);
        if (NOT_NAMES.has(words[0]) || kindOfNoun(words[words.length - 1]))
          continue;
        found.add(name);
      }
  const known = names.flatMap((name) => [name.name, ...name.aliases]);
  // A word the page also writes small is a word, not a name.
  const words = new Set(
    lines.flatMap((line) => line.text.match(/(?<!\p{L})\p{Ll}\p{L}+/gu) ?? []),
  );
  return [...found]
    .filter((name) => !words.has(name.toLocaleLowerCase()))
    .filter(
      (name) =>
        !known.some((form) => form === name || form.split(" ").includes(name)),
    )
    .filter(
      (name) =>
        ![...found].some(
          (other) => other !== name && other.split(" ").includes(name),
        ),
    )
    .map((name) => ({
      name,
      mentions: lines.flatMap((line, n) =>
        findMentions(line.text, [
          { id: name, kind: "person", name, aliases: [], updatedAt: 0 },
        ]).map(({ from, to }) => ({ line: n, from, to })),
      ),
    }));
}
