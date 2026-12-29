/**
 * The first guess when a writer files words from the line: what kind of thing
 * they are, what to call it, and everything the text already says about it.
 * It has to be good enough to leave alone, and cheap to put right.
 */
import { nameOf, toldIn, type SceneView, type Story } from "./model";
import { findMentions, type StoryName } from "./names";
import { inSpeech, readInScene, speakerAt } from "./pencil";
import type { ChapterText } from "./text";
import { filedWhen, findWhen } from "./time";
import {
  said,
  type StoryItem,
  type StoryKind,
  type StoryWhen,
  type Telling,
  type TellingHow,
} from "./types";

export interface FilingInput {
  chapter: ChapterText;
  from: number;
  to: number;
  scene: SceneView | undefined;
  story: Story;
}

export interface Filing {
  kind: StoryKind;
  label: string;
  /** What the words themselves say about the item. */
  set: Partial<StoryItem>;
  telling: Pick<Telling, "how" | "who" | "by">;
  /** A calendar the words brought with them. */
  day1?: string;
}

/** A filed thing these words may be about once more. */
export interface Again {
  item: string;
  how: TellingHow;
}

const PAST =
  /\b(?:\w{2,}ed|went|came|took|left|met|saw|put|ran|told|gave|found|shut|stood|sat|cut|broke|struck|fell|rose|drew|kept|lost|sold|bought|wrote|hid|stole|burnt|shot|threw|drove|rode|swam|crept|slept|held|led|sent|spoke|bent|knelt|swore|tore|began|made|said)\b/i;
const LAWLIKE =
  /\b(?:must(?: not|n[’']t)?|may not|cannot|forbidden|not allowed|the law|the rules?|by custom|whoever|unless|no one may|nobody may)\b/i;
const GENERAL =
  /\b(?:always|never|only|every|nobody|no one|anyone|each|once .+ (?:has|have|is|are))\b/i;
const FEATURE =
  /\b(eyes|hair|hands?|voice|beard|moustache|scar|limp|accent|height|age|teeth|nose|skin|mother|father|brother|sister|wife|husband|son|daughter|name|job|trade)\b/i;
const HANDED = /\b(left|right)-handed\b/i;
const AGED =
  /\b(?:aged |was |is )?((?:\d{1,3}|(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:-\w+)?|\w+teen|ten|eleven|twelve))(?: |-)years?(?: |-)old\b/i;

const clean = (words: string) =>
  words
    .replace(/\s+/g, " ")
    .replace(/^[\s“”"'‘’(.,;:–—-]+|[\s“”"(.,;:–—-]+$/g, "")
    .trim();
const upper = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);

/** A name for a filed thing: its first clause, short enough to read at a glance. */
export function shortLabel(words: string, limit = 52): string {
  let line = clean(words);
  const clause =
    /^(.{8,}?)(?:[,;:.!?]["”’]*(?= )| (?:that|which|who|when|where|because|while) )/.exec(
      line,
    );
  if (clause?.[1].includes(" ")) line = clause[1];
  if (line.length > limit) {
    const cut = line.slice(0, limit);
    line = `${cut.slice(0, Math.max(cut.lastIndexOf(" "), 20))}…`;
  }
  return upper(line);
}

const firstOf = (name: string) =>
  /^(?:mrs?|ms|miss|dr|constable|inspector|captain|sir|lady|lord|the)\b/i.test(
    name,
  )
    ? name
    : name.split(" ")[0];

/** Time in these words, or the scene's own. */
function timeOf(
  words: string,
  scene: SceneView | undefined,
  story: Story,
  word = false,
): { when?: StoryWhen; day1?: string } {
  const [found] = findWhen(words);
  const own = scene?.note?.when;
  if (!found) return own && !word ? { when: { ...own } } : {};
  return filedWhen(readInScene(story, scene, found.text, word));
}

function factIn(words: string): { aspect?: string; value?: string } {
  const handed = HANDED.exec(words);
  if (handed)
    return { aspect: "hand", value: `${handed[1].toLowerCase()}-handed` };
  const aged = AGED.exec(words);
  if (aged) return { aspect: "age", value: aged[1].toLowerCase() };
  const feature = FEATURE.exec(words);
  if (!feature) return {};
  const aspect = feature[1].toLowerCase();
  // "Mrs Pell's grey eyes", "her long, dark hair"
  const before = words.slice(0, feature.index).trim();
  const after = words.slice(feature.index + feature[0].length);
  const described =
    /(?:[’']s|\b(?:his|her|their|with|had|has|the|a|an)) ((?:[\w-]+,? ){1,3})$/i.exec(
      `${before} `,
    );
  const said = /^ (?:was|were|is|are) (?:an? )?([\w-]+(?:,? [\w-]+)?)/i.exec(
    after,
  );
  const value = (described?.[1] ?? said?.[1])
    ?.replace(/,/g, "")
    .trim()
    .toLowerCase();
  return { aspect, value };
}

export function kindOf(input: FilingInput): StoryKind {
  const { chapter, from, to, story } = input;
  const words = chapter.text.slice(from, to);
  const names = [...story.names.values()];
  const people = findMentions(words, names).filter(
    (m) => story.names.get(m.id)?.kind === "person",
  );
  const count = clean(words).split(" ").length;
  const spoken = inSpeech(chapter.text, from) || /^[“"]/.test(words.trim());

  if (LAWLIKE.test(words) && count > 3) return "law";
  if (
    GENERAL.test(words) &&
    !people.length &&
    count > 4 &&
    !/\bI\b/.test(words)
  )
    return "law";
  if (spoken && count > 2 && /\b(?:I|we|he|she|they|me|my|our)\b/i.test(words))
    return "claim";
  if (
    HANDED.test(words) ||
    AGED.test(words) ||
    (FEATURE.test(words) &&
      count < 12 &&
      (/[’']s\b|\b(?:his|her|their)\b/i.test(words) || people.length > 0) &&
      !!factIn(words).value)
  )
    return "fact";
  if (spoken && count > 3) return "claim";
  if (
    count > 2 &&
    PAST.test(words) &&
    (people.length > 0 || /\b(?:he|she|they|I|we)\b/i.test(words))
  )
    return "happening";
  return "clue";
}

/** Everything the slip needs to file these words as one kind of thing. */
export function filingAs(kind: StoryKind, input: FilingInput): Filing {
  const { chapter, from, to, scene, story } = input;
  const words = chapter.text.slice(from, to);
  const line = chapter.text.slice(
    chapter.text.lastIndexOf("\n", from - 1) + 1,
    to,
  );
  const names = [...story.names.values()];
  const ids = (text: string, of: StoryName["kind"]) => [
    ...new Set(
      findMentions(text, names)
        .filter((m) => story.names.get(m.id)?.kind === of)
        .map((m) => m.id),
    ),
  ];
  const people = ids(words, "person");
  // "She put it in her glove": whoever the paragraph named last.
  const meant = people.length
    ? people
    : /\b(?:he|she|they|his|her|their)\b/i.test(words)
      ? ids(line, "person").slice(-1)
      : [];
  const place = ids(words, "place")[0];

  switch (kind) {
    case "happening": {
      const { when, day1 } = timeOf(words, scene, story);
      return {
        kind,
        label: shortLabel(words),
        set: said({
          who: meant.length ? meant : undefined,
          where: place ?? scene?.place,
          when,
        }),
        telling: { how: "shows" },
        day1,
      };
    }
    case "claim": {
      const speaker = speakerAt(chapter.text, from, names);
      const others = people.filter((id) => id !== speaker);
      const { when, day1 } = timeOf(words, scene, story, true);
      const hearers = (scene?.present ?? []).filter((id) => id !== speaker);
      return {
        kind,
        label: speaker
          ? `${firstOf(nameOf(story, speaker))}: ${shortLabel(words, 40)}`
          : shortLabel(words),
        set: said({
          speaker,
          who:
            speaker && (place || when)
              ? [speaker, ...(/\bwe\b|\band I\b/i.test(words) ? others : [])]
              : undefined,
          where: place,
          when,
        }),
        telling: said({
          how: "says" as const,
          who: hearers.length ? hearers : undefined,
          by: hearers.length ? ("told" as const) : undefined,
        }),
        day1,
      };
    }
    case "fact":
      return {
        kind,
        label: shortLabel(words),
        set: said({ about: meant[0] ?? place, ...factIn(words) }),
        telling: { how: "shows" },
      };
    case "law":
      return {
        kind,
        label: shortLabel(words),
        set: said({
          limits: clean(words).length > 52 ? clean(words) : undefined,
        }),
        telling: { how: "shows" },
      };
    default:
      return {
        kind: "clue",
        label: shortLabel(words),
        set: {},
        telling: { how: "shows" },
      };
  }
}

export const guessFiling = (input: FilingInput): Filing =>
  filingAs(kindOf(input), input);

/** What there is to say of each kind of thing, beside its name. */
const FIELDS: Record<StoryKind, readonly (keyof StoryItem)[]> = {
  happening: [
    "who",
    "saw",
    "where",
    "when",
    "causes",
    "chance",
    "under",
    "excused",
    "bears",
  ],
  clue: ["from", "misleads", "bears"],
  claim: [
    "speaker",
    "who",
    "saw",
    "where",
    "when",
    "truth",
    "against",
    "bears",
  ],
  fact: ["about", "aspect", "value", "bears"],
  law: ["allows", "cost", "limits", "except", "only"],
};
const HOWS: Record<StoryKind, readonly TellingHow[]> = {
  happening: ["shows", "hints", "says", "hides", "pays", "uses"],
  clue: ["shows", "hints", "says", "pays", "uses"],
  claim: ["says", "hints", "pays", "uses"],
  fact: ["shows", "hints", "says", "uses"],
  law: ["shows", "says", "uses", "breaks"],
};
/** What a passage can do with a thing of this kind. */
export const howsFor = (kind: StoryKind): readonly TellingHow[] => HOWS[kind];

const same = (a: unknown, b: unknown) => {
  const plain = (x: unknown) =>
    x && typeof x === "object" && !Array.isArray(x)
      ? JSON.stringify(x, Object.keys(x).sort())
      : JSON.stringify(x);
  return plain(a) === plain(b);
};

/**
 * The same words as another kind of thing: guessed afresh, but whatever the
 * writer has put there stays, or was taken out stays out. `own` carries it past
 * kinds that have no room for it, so that trying them all loses nothing.
 */
export function refiled(
  item: StoryItem,
  telling: string,
  kind: StoryKind,
  input: FilingInput,
  own: Partial<StoryItem> = {},
): { item: StoryItem; own: Partial<StoryItem>; day1?: string } {
  const was = filingAs(item.kind, input);
  const now = filingAs(kind, input);
  const kept: Partial<StoryItem> = { ...own };
  const guessed: Partial<StoryItem> = { ...was.set, label: was.label };
  for (const key of ["label", ...FIELDS[item.kind]] as const) {
    // Carried here, and left alone since.
    if (key in own && same(item[key], own[key])) continue;
    if (same(item[key], guessed[key])) delete kept[key];
    else Object.assign(kept, { [key]: item[key] });
  }
  // What each passage does with it, by the writer rather than for want of a word.
  const does = item.tellings.map((t) => {
    const before = own.tellings?.find((x) => x.id === t.id)?.how;
    const given = t.id === telling ? was.telling.how : HOWS[item.kind][0];
    return before && !HOWS[item.kind].includes(before) && t.how === given
      ? before
      : t.how;
  });
  kept.tellings = item.tellings.map((t, i) => ({ ...t, how: does[i] }));
  const set: Partial<StoryItem> = { ...now.set };
  for (const key of FIELDS[kind])
    if (key in kept) Object.assign(set, { [key]: kept[key] });
  const { id, note, createdAt } = item;
  return {
    own: kept,
    day1: now.day1,
    item: said({
      ...set,
      id,
      kind,
      note,
      createdAt,
      label: kept.label ?? now.label,
      tellings: item.tellings.map((t, i) => {
        const how = does[i];
        const stays = HOWS[kind].includes(how);
        if (t.id !== telling) return { ...t, how: stays ? how : HOWS[kind][0] };
        return said({
          ...t,
          how: stays && how !== was.telling.how ? how : now.telling.how,
          ...(same(t.who, was.telling.who) ? { who: now.telling.who } : {}),
          ...(t.by === was.telling.by ? { by: now.telling.by } : {}),
        });
      }),
      updatedAt: Date.now(),
    }),
  };
}

/* ── The same thing again ──────────────────────────────────────────────── */

const COMMON = new Set(
  "about above after again against also another around away back because been before behind being below between both came come could does done down each even ever every first from gave goes gone have having here hers herself himself into itself just knew know last left less like little long made make many more most much must near never next nobody none nothing once only other over quite said same seen shall she should some something still such take than that their them then there these they thing this those though three through told took under until upon used very want wanted well went were what when where which while whole will with without would your his her him its was the and for not but had has you all out one two who how why any our own".split(
    " ",
  ),
);
const stem = (word: string) =>
  word.length > 4 ? word.replace(/(?:ing|ed|es|s|ly)$/, "") : word;
const contents = (text: string) =>
  new Set(
    [...text.toLowerCase().matchAll(/[\p{L}\p{N}]{3,}/gu)]
      .map((m) => m[0])
      .filter((word) => !COMMON.has(word))
      .map(stem),
  );

/** Filed things that share these words, the likeliest first. */
export function filedBefore(input: FilingInput, most = 3): Again[] {
  const { chapter, from, to, story } = input;
  const words = contents(chapter.text.slice(from, to));
  if (!words.size) return [];
  const namesOnly = new Set(
    [...story.names.values()].flatMap((n) => [
      ...contents([n.name, ...n.aliases].join(" ")),
    ]),
  );
  const here = story.scenes.find(
    (s) =>
      story.chapters[s.chapter].folio === chapter.folio &&
      from >= s.from &&
      from < s.to,
  );
  const shared = new Map<string, number>();
  for (const item of story.items.values())
    for (const word of contents(item.label))
      shared.set(word, (shared.get(word) ?? 0) + 1);
  const scored = [...story.items.values()].flatMap((item) => {
    const label = contents(item.label);
    const quoted = new Set(
      item.tellings.flatMap((t) => [...contents(t.anchor.quote)]),
    );
    let score = 0;
    // A shared name says little; a word only this thing is called by says a lot.
    for (const word of words)
      if (label.has(word))
        score += (namesOnly.has(word) ? 0.3 : 1.5) / shared.get(word)!;
      else if (quoted.has(word)) score += namesOnly.has(word) ? 0.1 : 0.4;
    if (score < 1) return [];
    const told = toldIn(story, item.id);
    const earlier = told.some(
      (t) =>
        here &&
        t.scene >= 0 &&
        t.scene < here.index &&
        t.telling.how !== "pays",
    );
    const how: TellingHow =
      item.kind === "clue" || (item.kind === "claim" && item.truth !== "true")
        ? earlier && !told.some((t) => t.telling.how === "pays")
          ? "pays"
          : item.kind === "claim"
            ? "says"
            : "hints"
        : item.kind === "law"
          ? "uses"
          : "shows";
    return [{ item: item.id, how, score }];
  });
  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, most)
    .map(({ item, how }) => ({ item, how }));
}
